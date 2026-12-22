-- A reabilitação do vínculo ou a devolução da função exige novo login.
create function sgi.revoke_account_access(company uuid,account uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 update sgi.sessions set revoked_at=clock_timestamp(),vault=null where org_id=company and account_id=account and revoked_at is null;
 update sgi.auth_challenges set state='invalid' where org_id=company and account_id=account and state not in ('invalid','used');
end $$;
create function sgi.account_access_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (old.login_enabled and not new.login_enabled) or (old.state='active' and new.state<>'active') or
    (old.verified_at is not null and new.verified_at is null) or old.subject<>new.subject or old.employee_id<>new.employee_id then
   perform sgi.revoke_account_access(old.org_id,old.id);
 end if;
 return new;
end $$;
create trigger revoke_changed_account before update on sgi.accounts for each row execute function sgi.account_access_changed();
create function sgi.authority_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then perform sgi.revoke_account_access(old.org_id,old.account_id);return old;end if;
 perform sgi.revoke_account_access(new.org_id,new.account_id);
 return new;
end $$;
create trigger revoke_changed_authority after insert or delete on sgi.authority_assignments for each row execute function sgi.authority_changed();
create function sgi.platform_access_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' or not new.enabled then
   update sgi.sessions set revoked_at=clock_timestamp(),vault=null where subject=old.subject and role='platform' and revoked_at is null;
   update sgi.auth_challenges set state='invalid' where subject=old.subject and purpose='platform_login' and state not in ('used','invalid');
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger revoke_changed_platform after update of enabled or delete on sgi.platform_principals for each row execute function sgi.platform_access_changed();

create or replace function sgi.challenge_eligible(h sgi.auth_challenges) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from sgi.identity_target(h.subject,h.org_id) t join auth.users u on u.id=t.subject
 where (u.banned_until is null or u.banned_until<=statement_timestamp())
 and t.enabled and not t.suspended and t.credential_version=h.credential_version
 and t.generation is not distinct from h.generation and t.account_id is not distinct from h.account_id
 and case h.purpose when 'activate' then t.state='pending' when 'recover' then t.state='active'
 when 'admin_login' then t.state='active' and t.role='admin' and sgi.provider_valid(h.provider_session_id,t.subject)
 else t.state='active' and t.role='platform' and sgi.provider_valid(h.provider_session_id,t.subject) end);
$$;
revoke all on function sgi.revoke_account_access(uuid,uuid),sgi.account_access_changed(),sgi.authority_changed(),
 sgi.platform_access_changed() from public,anon,authenticated;
