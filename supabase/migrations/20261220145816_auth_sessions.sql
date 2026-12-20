-- O broker não é proprietário das tabelas, nem pode ignorar RLS. A credencial de
-- conexão é provisionada separadamente, em um papel de login membro deste papel.
create role sgi_auth_broker nologin nobypassrls;
grant usage on schema sgi to sgi_auth_broker;

create table sgi.companies (
  id uuid primary key default gen_random_uuid(),
  company_code text unique not null check (company_code ~ '^[A-Z0-9]{3,12}$'),
  name text not null,
  status text not null default 'active' check (status in ('active','suspended')),
  generation bigint not null default 1 check (generation > 0)
);
create table sgi.units (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references sgi.companies,
  name text not null,
  unique (org_id,id)
);
create table sgi.employees (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references sgi.companies,
  unit_id uuid not null,
  name text not null,
  unique (org_id,id),
  foreign key (org_id,unit_id) references sgi.units(org_id,id)
);
create table sgi.identities (
  subject uuid primary key references auth.users(id),
  credential_version bigint not null default 1
);
create table sgi.accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references sgi.companies,
  employee_id uuid not null,
  subject uuid not null references sgi.identities,
  state text not null default 'pending' check (state in ('pending','active','inactive')),
  verified_at timestamptz,
  login_enabled boolean not null default true,
  unique (org_id,id), unique (org_id,subject), unique (org_id,employee_id),
  unique (org_id,id,subject),
  check (state <> 'active' or verified_at is not null),
  foreign key (org_id,employee_id) references sgi.employees(org_id,id)
);
create table sgi.authority_assignments (
  org_id uuid not null, account_id uuid not null, kind text not null check(kind='company_admin'),
  primary key(org_id,account_id,kind),
  foreign key (org_id,account_id) references sgi.accounts(org_id,id)
);
create table sgi.platform_principals (
  subject uuid primary key references sgi.identities,
  enabled boolean not null default true
);
create table sgi.sessions (
  id uuid primary key default gen_random_uuid(),
  handle_digest text unique not null, provider_session_id uuid unique not null,
  subject uuid not null references sgi.identities, org_id uuid, account_id uuid, generation bigint,
  role text not null check(role in ('member','admin','platform')),
  credential_version bigint not null, otp_verified_at timestamptz,
  issued_at timestamptz not null default clock_timestamp(),
  activity_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz, vault text, refresh_lease uuid, refresh_until timestamptz,
  foreign key (org_id,account_id,subject) references sgi.accounts(org_id,id,subject),
  check ((role='platform' and org_id is null and account_id is null and generation is null)
      or (role<>'platform' and org_id is not null and account_id is not null and generation is not null)),
  check (role='member' or otp_verified_at is not null)
);
create index sessions_by_subject on sgi.sessions(subject);
create index sessions_by_org on sgi.sessions(org_id) where revoked_at is null;
create table sgi.auth_challenges (
  id uuid primary key default gen_random_uuid(), handle_digest text unique not null,
  purpose text not null check(purpose in ('activate','recover','admin_login','platform_login')),
  subject uuid references sgi.identities, org_id uuid, account_id uuid,
  generation bigint, credential_version bigint,
  state text not null check(state in ('sending','ready','checking','grant','saving','used','invalid','uncertain')),
  created_at timestamptz not null default clock_timestamp(),
  sent_at timestamptz not null default clock_timestamp(), expires_at timestamptz not null,
  attempts int not null default 0 check (attempts between 0 and 5),
  verifier text, vault text, grant_digest text unique, grant_until timestamptz,
  provider_session_id uuid, password_changed boolean not null default false,
  foreign key (org_id,account_id,subject) references sgi.accounts(org_id,id,subject),
  check (subject is null or purpose='platform_login' or (org_id is not null and account_id is not null))
);
create index challenges_by_subject on sgi.auth_challenges(subject);
create table sgi.auth_deliveries (
  id uuid primary key default gen_random_uuid(), challenge_id uuid unique not null references sgi.auth_challenges,
  state text not null default 'pending' check(state in ('pending','sending','accepted','failed','uncertain','cancelled')),
  provider_ref text, created_at timestamptz not null default clock_timestamp()
);
create table sgi.auth_limits (
  key text primary key, since timestamptz not null default now(), attempts int not null
);
create table sgi.auth_audit (
  id bigint generated always as identity primary key,
  event text not null, org_id uuid, actor uuid, occurred_at timestamptz not null default clock_timestamp()
);
do $$
declare t text;
begin
  foreach t in array array['companies','units','employees','identities','accounts','authority_assignments',
    'platform_principals','sessions','auth_challenges','auth_deliveries','auth_limits','auth_audit']
  loop execute format('alter table sgi.%I enable row level security', t); end loop;
  foreach t in array array['sessions','auth_challenges','auth_deliveries','auth_limits']
  loop
    execute format('create policy broker_private on sgi.%I to sgi_auth_broker using (true) with check (true)',t);
    execute format('grant select,insert,update on sgi.%I to sgi_auth_broker',t);
  end loop;
end $$;

-- Contexto de pré-sessão. A senha e o e-mail continuam pertencendo ao provedor.
create function sgi.auth_target(code text, address text, platform boolean)
returns table(subject uuid,account_id uuid,org_id uuid,generation bigint,credential_version bigint,
  role text, state text, enabled boolean, suspended boolean, has_password boolean, email text)
language sql stable security definer set search_path='' as $$
 select i.subject,a.id,c.id,c.generation,i.credential_version,
   case when aa.account_id is null then 'member' else 'admin' end,a.state,a.login_enabled,
   c.status='suspended',coalesce(u.encrypted_password,'')<>'',u.email::text
 from sgi.identities i join auth.users u on u.id=i.subject join sgi.accounts a on a.subject=i.subject
 join sgi.companies c on c.id=a.org_id left join sgi.authority_assignments aa on (aa.org_id,aa.account_id)=(a.org_id,a.id)
 where not platform and c.company_code=code and lower(u.email)=lower(address)
 union all
 select i.subject,null::uuid,null::uuid,null::bigint,i.credential_version,'platform','active',
   p.enabled and u.email_confirmed_at is not null,false,coalesce(u.encrypted_password,'')<>'',u.email::text
 from sgi.identities i join auth.users u on u.id=i.subject join sgi.platform_principals p on p.subject=i.subject
 where platform and lower(u.email)=lower(address);
$$;

create function sgi.identity_target(target uuid, company uuid)
returns table(subject uuid,account_id uuid,org_id uuid,generation bigint,credential_version bigint,
  role text, state text, enabled boolean, suspended boolean, has_password boolean, email text)
language sql stable security definer set search_path='' as $$
 select t.* from auth.users u left join sgi.companies c on c.id=company
 cross join lateral sgi.auth_target(c.company_code,u.email,company is null) t
 where u.id=target and t.subject=target and t.org_id is not distinct from company;
$$;
create function sgi.challenge_eligible(h sgi.auth_challenges) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from sgi.identity_target(h.subject,h.org_id) t where t.enabled and not t.suspended
 and t.credential_version=h.credential_version and t.generation is not distinct from h.generation
 and t.account_id is not distinct from h.account_id
 and case h.purpose when 'activate' then t.state='pending' when 'recover' then t.state='active'
 when 'admin_login' then t.state='active' and t.role='admin' else t.state='active' and t.role='platform' end);
$$;
create function sgi.lock_auth_context(target uuid, company uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if company is not null then perform 1 from sgi.companies where id=company for share; end if;
 perform 1 from sgi.identities where subject=target for update;
end $$;

create function sgi.provider_valid(provider uuid, person uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from auth.sessions s join auth.users u on u.id=s.user_id
 where s.id=provider and u.id=person and u.email_confirmed_at is not null
 and (s.not_after is null or s.not_after>statement_timestamp())
 and (u.banned_until is null or u.banned_until<=statement_timestamp()));
$$;
create function sgi.session_scope(provider uuid, person uuid)
returns table(context uuid, org_id uuid, company_name text, employee_name text, unit_id uuid, role text)
language sql stable security definer set search_path='' as $$
 select s.id,s.org_id,c.name,e.name,e.unit_id,s.role from sgi.sessions s
 join lateral sgi.identity_target(s.subject,s.org_id) t on true
 left join sgi.companies c on c.id=s.org_id
 left join sgi.accounts a on (a.org_id,a.id)=(s.org_id,s.account_id)
 left join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
 where s.provider_session_id=provider and s.subject=person and s.revoked_at is null
 and s.activity_at>statement_timestamp()-interval '30 min' and s.issued_at>statement_timestamp()-interval '12 h'
 and t.role=s.role and t.enabled and not t.suspended and t.state='active'
 and t.generation is not distinct from s.generation and t.credential_version=s.credential_version
 and not exists(select from sgi.auth_challenges h where h.subject=person and h.state='saving')
 and sgi.provider_valid(provider,person);
$$;
create function public.sgi_me()
returns table(context uuid, org_id uuid, company_name text, employee_name text, unit_id uuid, role text)
language sql stable security definer set search_path='' as $$
 select * from sgi.session_scope((auth.jwt()->>'session_id')::uuid,auth.uid());
$$;
revoke all on function public.sgi_me() from public,anon,authenticated;
grant execute on function public.sgi_me() to authenticated;
create policy own_company on sgi.companies for select to authenticated using (id in (select org_id from public.sgi_me()));
create policy own_unit on sgi.units for select to authenticated using ((org_id,id) in (select org_id,unit_id from public.sgi_me()));

create function sgi.admit_session(handle text, provider uuid, person uuid, company uuid, epoch bigint,
  version bigint, encrypted_store text, proof uuid)
returns text language plpgsql security definer set search_path='' as $$
declare target record;
begin
 perform sgi.lock_auth_context(person,company);
 select * into target from sgi.identity_target(person,company);
 if not found or not target.enabled or target.suspended or target.state<>'active'
   or target.generation is distinct from epoch or target.credential_version<>version
   or not sgi.provider_valid(provider,person)
   or exists(select from sgi.auth_challenges h where h.subject=person and h.state='saving')
 then return null; end if;
 if target.role<>'member' then
   update sgi.auth_challenges h set state='used',vault=null,verifier=null where h.id=proof
     and h.state='checking' and h.expires_at>clock_timestamp() and h.subject=person
     and h.provider_session_id=provider and h.org_id is not distinct from company
     and h.purpose=case target.role when 'admin' then 'admin_login' else 'platform_login' end
     and sgi.challenge_eligible(h);
   if not found then return null; end if;
 elsif proof is not null then return null;
 end if;
 insert into sgi.sessions(handle_digest,provider_session_id,subject,org_id,account_id,generation,
   role,credential_version,vault,otp_verified_at)
 values(handle,provider,person,company,target.account_id,epoch,target.role,version,encrypted_store,
   case when proof is not null then clock_timestamp() end);
 insert into sgi.auth_audit(event,org_id,actor) values('session.admitted',company,person);
 return target.role;
end $$;

create function sgi.activate_account(challenge uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare h sgi.auth_challenges;
begin
 select * into h from sgi.auth_challenges where id=challenge;
 perform sgi.lock_auth_context(h.subject,h.org_id);
 select * into h from sgi.auth_challenges where id=challenge for update;
 if h.purpose is distinct from 'activate' or h.state not in ('checking','saving') then return false; end if;
 if h.state='checking' and (not sgi.challenge_eligible(h) or h.expires_at<=clock_timestamp()) then return false; end if;
 if h.state='saving' and not h.password_changed then return false; end if;
 if not exists(select from sgi.identity_target(h.subject,h.org_id) t where
     t.account_id=h.account_id and t.enabled and not t.suspended and t.state='pending'
     and t.generation=h.generation and t.has_password) then return false; end if;
 update sgi.accounts set state='active',verified_at=clock_timestamp() where id=h.account_id;
 update sgi.auth_challenges set state='used',vault=null,grant_digest=null where id=h.id;
 insert into sgi.auth_audit(event,org_id,actor) values('account.verified',h.org_id,h.subject);
 return true;
end $$;

-- Todas as mudanças de senha do provedor revogam no mesmo commit, inclusive fora do front.
create function sgi.password_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.encrypted_password is distinct from old.encrypted_password then
   update sgi.identities set credential_version=credential_version+1 where subject=new.id;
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
create trigger sgi_password_change after update of encrypted_password on auth.users
 for each row execute function sgi.password_changed();

create function sgi.set_company_status(actor_session uuid, person uuid, target uuid, suspend boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare previous text;
begin
 select status into previous from sgi.companies where id=target for update;
 if not found then return false; end if;
 if not exists(select from sgi.session_scope(actor_session,person) s where s.role='platform') then return false; end if;
 if previous=(case when suspend then 'active' else 'suspended' end) then
   update sgi.companies set status=case when suspend then 'suspended' else 'active' end,
     generation=generation+case when suspend then 1 else 0 end where id=target;
   if suspend then
     update sgi.sessions set revoked_at=clock_timestamp(),vault=null where org_id=target and revoked_at is null;
     update sgi.auth_challenges set state='invalid',vault=null,grant_digest=null,verifier=null
       where org_id=target and state not in ('used','invalid');
   end if;
   insert into sgi.auth_audit(event,org_id,actor) values(case when suspend then 'company.suspended' else 'company.reactivated' end,target,person);
 end if;
 return true;
end $$;

-- O worker recebe somente o ID. O verificador, nunca o código em claro, sobrevive ao envio.
create function public.sgi_claim_auth_delivery(job uuid, digest text) returns text
language plpgsql security definer set search_path='' as $$
declare h sgi.auth_challenges; address text;
begin
 select c.* into h from sgi.auth_challenges c join sgi.auth_deliveries d on d.challenge_id=c.id
 where d.id=job and d.state='pending' for update of c,d;
 if not found then return null; end if;
 if h.state<>'sending' or h.expires_at<=clock_timestamp() or not sgi.challenge_eligible(h) then
   update sgi.auth_deliveries set state='cancelled' where id=job; return null;
 end if;
 select t.email into address from sgi.identity_target(h.subject,h.org_id) t;
 update sgi.auth_challenges set verifier=digest where id=h.id;
 update sgi.auth_deliveries set state='sending' where id=job;
 return address;
end $$;
create function public.sgi_finish_auth_delivery(job uuid,outcome text,reference text) returns void
language plpgsql security definer set search_path='' as $$
declare challenge uuid;
begin
 if outcome not in ('accepted','failed','uncertain') then raise exception 'Resultado inválido'; end if;
 update sgi.auth_deliveries set state=outcome,provider_ref=reference where id=job and state='sending'
 returning challenge_id into challenge;
 update sgi.auth_challenges set state=case when outcome in ('accepted','uncertain') then 'ready' else 'invalid' end
 where id=challenge and state='sending';
end $$;
revoke all on function public.sgi_claim_auth_delivery(uuid,text),public.sgi_finish_auth_delivery(uuid,text,text) from public,anon,authenticated;
grant execute on function public.sgi_claim_auth_delivery(uuid,text),public.sgi_finish_auth_delivery(uuid,text,text) to service_role;

-- Nenhum comando de admissão ou cofre fica disponível às sessões de navegador.
revoke all on all functions in schema sgi from public,anon,authenticated;
grant execute on function sgi.auth_target(text,text,boolean),sgi.identity_target(uuid,uuid),
 sgi.challenge_eligible(sgi.auth_challenges),sgi.lock_auth_context(uuid,uuid),
 sgi.provider_valid(uuid,uuid),sgi.session_scope(uuid,uuid),sgi.activate_account(uuid),
 sgi.admit_session(text,uuid,uuid,uuid,bigint,bigint,text,uuid),
 sgi.set_company_status(uuid,uuid,uuid,boolean) to sgi_auth_broker;
