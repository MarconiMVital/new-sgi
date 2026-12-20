-- O Auth não cria usuários via OTP. Uma identidade provisionada e ainda não confirmada
-- recebe o código do template de confirmação, sem habilitar o signup público.
alter table sgi.auth_challenges add column native_kind text check(native_kind in ('signup','magiclink','recovery'));
drop function public.sgi_claim_auth_delivery(uuid,text);
create function public.sgi_claim_auth_delivery(job uuid,digest text)
returns table(email text,purpose text,native_kind text) language plpgsql security definer set search_path='' as $$
declare h sgi.auth_challenges; kind text;
begin
 select c.* into h from sgi.auth_challenges c join sgi.auth_deliveries d on d.challenge_id=c.id
 where d.id=job and d.state='pending' for update of c,d;
 if not found then return; end if;
 if h.state<>'sending' or h.expires_at<=clock_timestamp() or not sgi.challenge_eligible(h) then
   update sgi.auth_deliveries set state='cancelled' where id=job; return;
 end if;
 select case when h.purpose='recover' then 'recovery' when h.purpose='activate' then
   case when u.email_confirmed_at is null then 'signup' else 'magiclink' end end into kind
 from auth.users u where u.id=h.subject;
 update sgi.auth_challenges set verifier=case when kind is null then digest end,native_kind=kind,
   sent_at=clock_timestamp(),expires_at=clock_timestamp()+interval '10 min' where id=h.id;
 update sgi.auth_deliveries set state='sending' where id=job;
 return query select t.email,h.purpose,kind from sgi.identity_target(h.subject,h.org_id) t;
end $$;
create function sgi.native_stamp(h sgi.auth_challenges) returns text
language sql stable security definer set search_path='' as $$
 select encode(sha256(convert_to(t.token_hash,'UTF8')),'hex') from auth.one_time_tokens t
 where t.user_id=h.subject and t.updated_at>=h.sent_at
 and t.token_type::text=case h.native_kind when 'signup' then 'confirmation_token' else 'recovery_token' end;
$$;
create or replace function sgi.native_current(h sgi.auth_challenges) returns boolean
language sql stable security definer set search_path='' as $$
 select h.purpose in ('admin_login','platform_login') or (h.verifier is not null and h.verifier=sgi.native_stamp(h));
$$;
create or replace function public.sgi_finish_auth_delivery(job uuid,outcome text,reference text) returns void
language plpgsql security definer set search_path='' as $$
declare challenge uuid;
begin
 if outcome is null or outcome not in ('accepted','failed','uncertain') then raise exception 'Resultado inválido'; end if;
 update sgi.auth_deliveries set state=outcome,provider_ref=reference where id=job and state='sending' returning challenge_id into challenge;
 update sgi.auth_challenges h set state=case when outcome in ('accepted','uncertain') then 'ready' else 'invalid' end,
 verifier=case when native_kind is not null then sgi.native_stamp(h) else verifier end where id=challenge and state='sending';
end $$;
drop function sgi.native_reference(uuid,timestamptz);
revoke all on function sgi.native_stamp(sgi.auth_challenges),public.sgi_claim_auth_delivery(uuid,text) from public,anon,authenticated;
grant execute on function public.sgi_claim_auth_delivery(uuid,text) to service_role;
