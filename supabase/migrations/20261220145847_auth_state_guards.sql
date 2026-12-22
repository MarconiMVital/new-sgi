-- Conferir novamente a autorização quando o Auth efetivamente grava a nova credencial.
-- Uma suspensão entre a chamada HTTPS e o commit precisa interromper essa gravação.
alter table sgi.auth_challenges add column save_started_at timestamptz;
create function sgi.guard_password_save() returns trigger language plpgsql security definer set search_path='' as $$
declare h sgi.auth_challenges;
begin
 if new.encrypted_password is not distinct from old.encrypted_password then return new; end if;
 select * into h from sgi.auth_challenges where subject=new.id and not password_changed
   and save_started_at>now()-interval '10 min' order by save_started_at desc limit 1;
 if not found then return new; end if;
 perform sgi.lock_auth_context(h.subject,h.org_id);
 select * into h from sgi.auth_challenges where id=h.id for update;
 if h.state<>'saving' or h.grant_until is null or h.grant_until<=clock_timestamp()
   or not sgi.challenge_eligible(h) or not sgi.provider_valid(h.provider_session_id,new.id) then
   raise exception 'Autorização para alterar a senha expirada' using errcode='42501';
 end if;
 return new;
end $$;
create trigger sgi_check_password_save before update of encrypted_password on auth.users for each row execute function sgi.guard_password_save();
create function sgi.clear_completed_challenge() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.state in ('invalid','used') then
   new.vault:=null; new.verifier:=null; new.grant_digest:=null; new.grant_until:=null;
 end if;
 return new;
end $$;
create trigger discard_finished_challenge before update of state on sgi.auth_challenges for each row execute function sgi.clear_completed_challenge();
-- Após interrupção do worker, reconciliar o OTP já emitido sem repetir o envio externo.
create function sgi.reconcile_auth_deliveries() returns void language plpgsql security definer set search_path='' as $$
declare job uuid;
begin
 for job in select d.id from sgi.auth_deliveries d join sgi.auth_challenges h on h.id=d.challenge_id
   where d.state='sending' and h.sent_at<now()-interval '45 seconds'
 loop perform public.sgi_finish_auth_delivery(job,'uncertain',null); end loop;
end $$;
select cron.schedule('sgi-auth-reconciliation','* * * * *','select sgi.reconcile_auth_deliveries()');
revoke all on function sgi.guard_password_save(),sgi.clear_completed_challenge(),sgi.reconcile_auth_deliveries() from public,anon,authenticated;


create or replace function sgi.expire_auth_state() returns void language plpgsql security definer set search_path='' as $$
begin
 update sgi.sessions set revoked_at=now(),vault=null where revoked_at is null and
 (activity_at<=now()-interval '30 minutes' or issued_at<=now()-interval '12 hours');
 update sgi.auth_challenges set state='invalid',vault=null,verifier=null,grant_digest=null
 where state not in ('invalid','used') and greatest(expires_at,coalesce(grant_until,expires_at))<now()-interval '1 min';
 perform sgi.reconcile_auth_deliveries();
 delete from sgi.auth_limits where since<now()-interval '1 day';
 delete from sgi.auth_deliveries where created_at<now()-interval '1 day';
 delete from sgi.auth_challenges where created_at<now()-interval '1 day';
end $$;
