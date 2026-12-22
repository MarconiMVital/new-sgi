-- O Supabase Auth emite todos os OTPs. A sessão da senha continua obrigatória
-- para a empresa ou plataforma que originou o desafio administrativo.
drop function public.sgi_claim_auth_delivery(uuid, text);

create function public.sgi_claim_auth_delivery(job uuid)
returns table(email text, native_kind text)
language plpgsql security definer set search_path = '' as $$
declare
  challenge sgi.auth_challenges;
  kind text;
begin
  select h.* into challenge
    from sgi.auth_challenges h join sgi.auth_deliveries d on d.challenge_id = h.id
    where d.id = job and d.state = 'pending' for update of h, d;
  if not found then return; end if;
  if challenge.state <> 'sending' or challenge.expires_at <= clock_timestamp()
     or not sgi.challenge_eligible(challenge) then
    update sgi.auth_deliveries set state = 'cancelled' where id = job;
    return;
  end if;

  select case
    when challenge.purpose = 'recover' then 'recovery'
    when challenge.purpose = 'activate' and u.email_confirmed_at is null then 'signup'
    else 'magiclink'
  end into strict kind from auth.users u where u.id = challenge.subject;

  update sgi.auth_challenges set native_kind = kind, verifier = null,
    sent_at = clock_timestamp(), expires_at = clock_timestamp() + interval '10 min'
    where id = challenge.id;
  update sgi.auth_deliveries set state = 'sending' where id = job;
  return query select t.email, kind from sgi.identity_target(challenge.subject, challenge.org_id) t;
end $$;

revoke all on function public.sgi_claim_auth_delivery(uuid) from public, anon, authenticated;
grant execute on function public.sgi_claim_auth_delivery(uuid) to service_role;

create or replace function sgi.native_current(h sgi.auth_challenges) returns boolean
language sql stable security definer set search_path = '' as $$
  select h.native_kind is not null and h.verifier is not null and h.verifier = sgi.native_stamp(h);
$$;

-- Desafios administrativos antigos já emitidos exigem uma nova solicitação.
-- As entregas pendentes e as sessões já admitidas preservam o seu estado.
update sgi.auth_challenges set state = 'invalid'
  where purpose in ('admin_login', 'platform_login') and native_kind is null
    and state in ('sending', 'ready', 'checking') and verifier is not null;

create or replace function sgi.admit_session(handle text, provider uuid, person uuid, company uuid,
  epoch bigint, version bigint, encrypted_store text, proof uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare target record;
begin
  perform sgi.lock_auth_context(person, company);
  select * into target from sgi.identity_target(person, company);
  if not found or not target.enabled or target.suspended or target.state <> 'active'
     or target.generation is distinct from epoch or target.credential_version <> version
     or not sgi.provider_valid(provider, person)
     or exists(select from sgi.auth_challenges h where h.subject = person and h.state = 'saving')
  then return null; end if;
  if target.role <> 'member' then
    update sgi.auth_challenges h set state = 'used', vault = null, verifier = null
      where h.id = proof and h.state = 'checking' and h.expires_at > clock_timestamp()
        and h.subject = person and h.provider_session_id = provider
        and h.org_id is not distinct from company
        and h.purpose = case target.role when 'admin' then 'admin_login' else 'platform_login' end
        and h.native_kind = 'magiclink' and h.verifier is not null and sgi.native_stamp(h) is null
        and sgi.challenge_eligible(h);
    if not found then return null; end if;
  elsif proof is not null then return null;
  end if;
  insert into sgi.sessions(handle_digest, provider_session_id, subject, org_id, account_id,
    generation, role, credential_version, vault, otp_verified_at)
    values(handle, provider, person, company, target.account_id, epoch, target.role, version,
      encrypted_store, case when proof is not null then clock_timestamp() end);
  insert into sgi.auth_audit(event, org_id, actor) values('session.admitted', company, person);
  return target.role;
end $$;
