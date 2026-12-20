-- A fila guarda IDs. Os segredos e a URL de invocação são configurados no Vault do ambiente.
select pgmq.create('sgi_auth_codes');
create function sgi.enqueue_auth_delivery() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pgmq.send('sgi_auth_codes',jsonb_build_object('job',new.id));
 return new;
end $$;
create trigger queue_auth_delivery after insert on sgi.auth_deliveries for each row execute function sgi.enqueue_auth_delivery();

drop function public.sgi_claim_auth_delivery(uuid,text);
create function public.sgi_claim_auth_delivery(job uuid, digest text)
returns table(email text, purpose text) language plpgsql security definer set search_path='' as $$
declare h sgi.auth_challenges;
begin
 select c.* into h from sgi.auth_challenges c join sgi.auth_deliveries d on d.challenge_id=c.id
 where d.id=job and d.state='pending' for update of c,d;
 if not found then return; end if;
 if h.state<>'sending' or h.expires_at<=clock_timestamp() or not sgi.challenge_eligible(h) then
   update sgi.auth_deliveries set state='cancelled' where id=job; return;
 end if;
 update sgi.auth_challenges set verifier=case when h.purpose in ('admin_login','platform_login') then digest end where id=h.id;
 update sgi.auth_deliveries set state='sending' where id=job;
 return query select t.email,h.purpose from sgi.identity_target(h.subject,h.org_id) t;
end $$;
create function public.sgi_read_auth_jobs()
returns table(message bigint, job uuid) language sql security definer set search_path='' as $$
 select m.msg_id,(m.message->>'job')::uuid from pgmq.read('sgi_auth_codes',45,8) m;
$$;
create function public.sgi_ack_auth_job(message bigint) returns boolean language sql security definer set search_path='' as $$
 select pgmq.archive('sgi_auth_codes',message);
$$;
-- Uma alteração do OTP nativo posterior ao envio invalida a tentativa local que o originou.
create function sgi.native_reference(person uuid, started timestamptz) returns text
language sql stable security definer set search_path='' as $$
 select encode(sha256(convert_to(t.token_hash,'UTF8')),'hex') from auth.one_time_tokens t
 where t.user_id=person and t.token_type::text in ('confirmation_token','recovery_token')
 and t.updated_at>=started order by t.updated_at desc limit 1;
$$;
create function sgi.native_current(h sgi.auth_challenges) returns boolean language sql stable security definer set search_path='' as $$
 select h.purpose in ('admin_login','platform_login') or (h.verifier is not null and h.verifier=sgi.native_reference(h.subject,h.sent_at));
$$;
create or replace function public.sgi_finish_auth_delivery(job uuid,outcome text,reference text) returns void
language plpgsql security definer set search_path='' as $$
declare challenge uuid;
begin
 if outcome is null or outcome not in ('accepted','failed','uncertain') then raise exception 'Resultado inválido'; end if;
 update sgi.auth_deliveries set state=outcome,provider_ref=reference where id=job and state='sending'
 returning challenge_id into challenge;
 update sgi.auth_challenges h set state=case when outcome in ('accepted','uncertain') then 'ready' else 'invalid' end,
 verifier=case when purpose in ('activate','recover') then sgi.native_reference(h.subject,h.sent_at) else verifier end
 where id=challenge and state='sending';
end $$;
revoke all on function public.sgi_claim_auth_delivery(uuid,text),public.sgi_read_auth_jobs(),public.sgi_ack_auth_job(bigint)
 from public,anon,authenticated;
grant execute on function public.sgi_claim_auth_delivery(uuid,text),public.sgi_read_auth_jobs(),public.sgi_ack_auth_job(bigint)
 to service_role;
revoke all on function sgi.native_reference(uuid,timestamptz),sgi.native_current(sgi.auth_challenges),
 sgi.enqueue_auth_delivery() from public,anon,authenticated;
grant execute on function sgi.native_current(sgi.auth_challenges) to sgi_auth_broker;

create function sgi.wake_auth_worker() returns void language plpgsql security definer set search_path='' as $$
declare endpoint text; secret text;
begin
 if not exists(select from pgmq.q_sgi_auth_codes where vt<=now()) then return; end if;
 select decrypted_secret into endpoint from vault.decrypted_secrets where name='sgi_auth_function_url';
 select decrypted_secret into secret from vault.decrypted_secrets where name='sgi_job_secret';
 if endpoint is not null and length(secret)>=32 then
   perform net.http_post(url:=endpoint,body:='{}',headers:=jsonb_build_object('Content-Type','application/json','x-sgi-job-secret',secret),timeout_milliseconds:=15000);
 end if;
end $$;
revoke all on function sgi.wake_auth_worker() from public,anon,authenticated;
select cron.schedule('sgi-auth-deliveries','5 seconds','select sgi.wake_auth_worker()');
create function sgi.expire_auth_state() returns void language plpgsql security definer set search_path='' as $$
begin
 update sgi.sessions set revoked_at=now(),vault=null where revoked_at is null and
 (activity_at<=now()-interval '30 minutes' or issued_at<=now()-interval '12 hours');
 update sgi.auth_challenges set state='invalid',vault=null,verifier=null,grant_digest=null
 where state not in ('invalid','used') and greatest(expires_at,coalesce(grant_until,expires_at))<now()-interval '1 min';
 update sgi.auth_deliveries set state='uncertain' where state='sending' and created_at<now()-interval '2 min';
 delete from sgi.auth_limits where since<now()-interval '1 day';
 delete from sgi.auth_deliveries where created_at<now()-interval '1 day';
 delete from sgi.auth_challenges where created_at<now()-interval '1 day';
end $$;
revoke all on function sgi.expire_auth_state() from public,anon,authenticated;
select cron.schedule('sgi-expire-auth-state','*/5 * * * *','select sgi.expire_auth_state()');
