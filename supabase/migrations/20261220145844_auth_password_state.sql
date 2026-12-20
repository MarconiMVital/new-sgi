-- O provedor pode criar uma credencial interna aleatória. A conclusão da definição
-- de senha pelo titular é distinta da existência de um hash em auth.users.
alter table sgi.identities add column password_established boolean not null default false;
update sgi.identities i set password_established=true from auth.users u where u.id=i.subject
 and u.email_confirmed_at is not null and coalesce(u.encrypted_password,'')<>''
 and (exists(select from sgi.accounts a where a.subject=i.subject and a.state='active')
 or exists(select from sgi.platform_principals p where p.subject=i.subject));
create function sgi.initialize_credential_state() returns trigger language plpgsql security definer set search_path='' as $$
begin
 select u.email_confirmed_at is not null and coalesce(u.encrypted_password,'')<>'' into new.password_established
 from auth.users u where u.id=new.subject;
 return new;
end $$;
create trigger credential_state before insert on sgi.identities for each row execute function sgi.initialize_credential_state();
revoke all on function sgi.initialize_credential_state() from public,anon,authenticated;
create or replace function sgi.auth_target(code text, address text, platform boolean)
returns table(subject uuid,account_id uuid,org_id uuid,generation bigint,credential_version bigint,
  role text, state text, enabled boolean, suspended boolean, has_password boolean, email text)
language sql stable security definer set search_path='' as $$
 select i.subject,a.id,c.id,c.generation,i.credential_version,
   case when aa.account_id is null then 'member' else 'admin' end,a.state,a.login_enabled,
   c.status='suspended',i.password_established,u.email::text
 from sgi.identities i join auth.users u on u.id=i.subject join sgi.accounts a on a.subject=i.subject
 join sgi.companies c on c.id=a.org_id left join sgi.authority_assignments aa on (aa.org_id,aa.account_id)=(a.org_id,a.id)
 where not platform and c.company_code=code and lower(u.email)=lower(address)
 union all
 select i.subject,null::uuid,null::uuid,null::bigint,i.credential_version,'platform','active',
   p.enabled and u.email_confirmed_at is not null,false,i.password_established,u.email::text
 from sgi.identities i join auth.users u on u.id=i.subject join sgi.platform_principals p on p.subject=i.subject
 where platform and lower(u.email)=lower(address);
$$;

create or replace function sgi.password_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.encrypted_password is distinct from old.encrypted_password then
   update sgi.identities i set credential_version=credential_version+1,
     password_established=coalesce(new.encrypted_password,'')<>''
     where subject=new.id and (i.password_established or exists(select from sgi.auth_challenges h where h.subject=new.id and h.state='saving')
       or (new.email_confirmed_at is not null and not exists(select from sgi.auth_challenges h where h.subject=new.id and h.state='checking')));
   if found then
     update sgi.sessions set revoked_at=clock_timestamp(),vault=null where subject=new.id and revoked_at is null;
     update sgi.auth_challenges set state='invalid',vault=null,verifier=null,grant_digest=null
       where subject=new.id and state not in ('used','invalid','saving');
     update sgi.auth_challenges set password_changed=true where subject=new.id and state='saving';
     insert into sgi.auth_audit(event,actor) values('identity.password_changed',new.id);
   end if;
 end if;
 return new;
end $$;
