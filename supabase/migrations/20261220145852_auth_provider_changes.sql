-- As credenciais gerenciadas pelo SGI só podem ser alteradas pelo Auth após o grant.
-- Intervenções administrativas diretas no banco continuam sujeitas à revogação e auditoria.
create or replace function sgi.guard_password_save() returns trigger language plpgsql security definer set search_path='' as $$
declare h sgi.auth_challenges;
begin
 if new.encrypted_password is not distinct from old.encrypted_password then return new; end if;
 select * into h from sgi.auth_challenges where subject=new.id and not password_changed
   and save_started_at>now()-interval '10 min' order by save_started_at desc limit 1;
 if not found then
   if session_user not in ('postgres','supabase_admin') and exists(select from sgi.identities i where i.subject=new.id) then
     raise exception 'Definição de senha exige um grant vigente' using errcode='42501';
   end if;
   return new;
 end if;
 perform sgi.lock_auth_context(h.subject,h.org_id);
 select * into h from sgi.auth_challenges where id=h.id for update;
 if h.state<>'saving' or h.grant_until is null or h.grant_until<=clock_timestamp()
   or not sgi.challenge_eligible(h) or not sgi.provider_valid(h.provider_session_id,new.id) then
   raise exception 'Autorização para alterar a senha expirada' using errcode='42501';
 end if;
 return new;
end $$;
create function sgi.keep_login_identity() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if lower(new.email) is distinct from lower(old.email) and session_user not in ('postgres','supabase_admin')
   and exists(select from sgi.identities i where i.subject=new.id) then
   raise exception 'A troca de identidade exige um novo vínculo' using errcode='42501';
 end if;
 return new;
end $$;
create trigger sgi_keep_login_identity before update of email on auth.users for each row execute function sgi.keep_login_identity();
revoke all on function sgi.keep_login_identity() from public,anon,authenticated;
