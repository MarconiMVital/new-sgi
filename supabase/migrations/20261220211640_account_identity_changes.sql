-- Sessões e entregas preservam o subject usado na época da emissão.
alter table sgi.sessions drop constraint sessions_org_id_account_id_subject_fkey,
  add foreign key (org_id,account_id) references sgi.accounts(org_id,id);
alter table sgi.auth_challenges drop constraint auth_challenges_org_id_account_id_subject_fkey,
  add foreign key (org_id,account_id) references sgi.accounts(org_id,id),
  drop constraint auth_challenges_purpose_check,
  add check (purpose in ('activate','recover','admin_login','platform_login','change_login'));
alter table sgi.platform_deliveries drop constraint platform_deliveries_org_id_account_id_subject_fkey,
  add foreign key (org_id,account_id) references sgi.accounts(org_id,id);

create table sgi.account_identity_changes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  account_id uuid not null,
  previous_subject uuid not null references sgi.identities(subject),
  target_email_key text not null,
  new_subject uuid references sgi.identities(subject),
  requested_by uuid not null,
  requested_subject uuid not null references sgi.identities(subject),
  requested_session uuid not null,
  generation bigint not null,
  account_revision bigint not null,
  command_key uuid not null,
  state text not null default 'pending_verification' check (state in
    ('pending_verification','pending_password','confirmed','expired','conflict','invalidated','failed')),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp() + interval '10 minutes',
  verified_at timestamptz,
  finished_at timestamptz,
  unique(org_id,account_id,id),
  foreign key (org_id,account_id) references sgi.accounts(org_id,id),
  foreign key (org_id,requested_by) references sgi.accounts(org_id,id)
);
create unique index account_one_open_change on sgi.account_identity_changes(org_id,account_id)
  where state in ('pending_verification','pending_password');
create index account_changes_history on sgi.account_identity_changes(org_id,account_id,created_at desc,id);
create index open_changes_by_requester on sgi.account_identity_changes(org_id,requested_by)
  where state in ('pending_verification','pending_password');
create index account_changes_target on sgi.account_identity_changes(org_id,target_email_key)
  where state in ('pending_verification','pending_password');
alter table sgi.account_identity_changes enable row level security;
revoke all on sgi.account_identity_changes from public, anon, authenticated, sgi_auth_broker;
alter table sgi.auth_challenges add column change_id uuid,
  add foreign key (org_id,account_id,change_id) references sgi.account_identity_changes(org_id,account_id,id),
  add check ((purpose='change_login')=(change_id is not null)),
  add check (change_id is null or (org_id is not null and account_id is not null));
create index challenges_by_change on sgi.auth_challenges(change_id) where change_id is not null;
alter table sgi.auth_deliveries add column reconciliation_attempts int not null default 0,
  add column last_checked_at timestamptz;

-- As referências novas precisam corresponder ao vínculo atual. Referências históricas nunca são remapeadas.
create function sgi.check_account_subject() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='auth_challenges' then
    if new.purpose='change_login' then
      if not exists(select from sgi.account_identity_changes x where x.id=new.change_id
        and (x.org_id,x.account_id)=(new.org_id,new.account_id)
        and (new.subject is null or x.new_subject=new.subject)) then raise exception 'STATE_CONFLICT'; end if;
      return new;
    end if;
  end if;
  if new.subject is not null and new.account_id is not null and not exists(
    select from sgi.accounts a where (a.org_id,a.id,a.subject)=(new.org_id,new.account_id,new.subject) for share
  ) then raise exception 'STATE_CONFLICT'; end if;
  return new;
end $$;
create trigger check_session_subject before insert or update of org_id,account_id,subject on sgi.sessions
  for each row execute function sgi.check_account_subject();
create trigger check_challenge_subject before insert or update of org_id,account_id,subject,change_id,purpose on sgi.auth_challenges
  for each row execute function sgi.check_account_subject();
create trigger check_platform_delivery_subject before insert or update of org_id,account_id,subject on sgi.platform_deliveries
  for each row execute function sgi.check_account_subject();

create or replace function sgi.session_scope(provider uuid, person uuid)
returns table(context uuid, org_id uuid, company_name text, employee_name text, unit_id uuid, role text)
language sql stable security definer set search_path='' as $$
 select s.id,s.org_id,c.name,e.name,e.unit_id,s.role from sgi.sessions s
 join lateral sgi.identity_target(s.subject,s.org_id) t on true
 left join sgi.companies c on c.id=s.org_id
 left join sgi.accounts a on (a.org_id,a.id)=(s.org_id,s.account_id)
 left join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
 where s.provider_session_id=provider and s.subject=person and s.revoked_at is null
 and s.activity_at>statement_timestamp()-interval '30 min' and s.issued_at>statement_timestamp()-interval '12 h'
 and t.account_id is not distinct from s.account_id and t.role=s.role and t.enabled and not t.suspended and t.state='active'
 and t.generation is not distinct from s.generation and t.credential_version=s.credential_version
 and not exists(select from sgi.auth_challenges h where h.subject=person and h.state='saving')
 and sgi.provider_valid(provider,person);
$$;

create function sgi.change_mask(address text) returns text language sql immutable strict set search_path='' as $$
  select left(address,1)||'•••@'||split_part(address,'@',2)
$$;

create or replace function sgi.account_change_summary(company uuid, account uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('state',case when x.state in ('pending_verification','pending_password')
    and x.expires_at<=statement_timestamp() then 'expired' else x.state end,'target_masked',sgi.change_mask(x.target_email_key))
  from sgi.account_identity_changes x where x.org_id=company and x.account_id=account
  order by x.created_at desc,x.id desc limit 1
$$;

-- Um pedido confirmado mantém a conta, suas associações, as autorias e o cadastro corporativo.
create function sgi.change_valid(x sgi.account_identity_changes) returns boolean
language sql stable security invoker set search_path='' as $$
  select x.state in ('pending_verification','pending_password') and x.expires_at>statement_timestamp()
    and exists(select from sgi.accounts a join sgi.companies c on c.id=a.org_id
      where (a.org_id,a.id,a.subject,a.revision)=(x.org_id,x.account_id,x.previous_subject,x.account_revision)
        and a.state='active' and a.login_enabled and a.verified_at is not null and c.status='active' and c.generation=x.generation)
    and exists(select from sgi.accounts a join sgi.authority_assignments p on (p.org_id,p.account_id)=(a.org_id,a.id)
      where (a.org_id,a.id,a.subject)=(x.org_id,x.requested_by,x.requested_subject) and p.kind='company_admin'
        and a.state='active' and a.login_enabled and a.verified_at is not null)
    and not exists(select from sgi.accounts a join auth.users u on u.id=a.subject
      where a.org_id=x.org_id and lower(u.email)=x.target_email_key)
$$;

-- A entrega assíncrona tem a sessão administrativa que reservou a operação.
-- A verificação já entregue é concluída pelo próprio titular.
create function sgi.change_send_allowed(x sgi.account_identity_changes) returns boolean
language sql stable security invoker set search_path='' as $$
  select sgi.change_valid(x) and exists(select from sgi.session_scope(x.requested_session,x.requested_subject) sc
    where sc.org_id=x.org_id and sc.role='admin')
$$;

create or replace function sgi.enqueue_auth_delivery() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform pgmq.send('sgi_auth_codes',jsonb_build_object('job',new.id,'kind',
    case when exists(select from sgi.auth_challenges where id=new.challenge_id and change_id is not null)
      then 'change_login' else 'code' end));
  return new;
end $$;

create function sgi.queue_change_challenge(x sgi.account_identity_changes) returns void language plpgsql security invoker set search_path='' as $$
declare attempt uuid:=gen_random_uuid();
begin
  insert into sgi.auth_challenges(id,purpose,org_id,account_id,generation,state,change_id,expires_at,rate_key)
    values(attempt,'change_login',x.org_id,x.account_id,x.generation,'sending',x.id,x.expires_at,'change_login/'||x.account_id);
  insert into sgi.auth_deliveries(id,challenge_id) values(attempt,attempt);
end $$;

create function sgi.require_change_quota(company uuid,account uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare first_send timestamptz; sent bigint;
begin
  select count(*),min(h.created_at) into sent,first_send from sgi.auth_challenges h
    where h.org_id=company and h.account_id=account and h.purpose='change_login'
      and h.created_at>clock_timestamp()-interval '1 hour';
  if sent>=3 then
    raise exception 'RATE_LIMITED' using detail=greatest(1,ceil(extract(epoch from first_send+interval '1 hour'-clock_timestamp()))::int)::text;
  end if;
end $$;

create function sgi.request_identity_change(provider uuid,person uuid,target uuid,payload jsonb,command_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare admin_ctx record; a sgi.accounts; x sgi.account_identity_changes; receipt sgi.command_receipts;
  address text:=lower(btrim(payload->>'email')); fingerprint bytea; answer jsonb;
begin
  select * into strict admin_ctx from sgi.account_admin(provider,person,true);
  if command_key is null or jsonb_typeof(payload)<>'object' or payload-array['email','revision']<>'{}'::jsonb
    or address is null or length(address)>254 or address!~'^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    or jsonb_typeof(payload->'revision') is distinct from 'number' or payload->>'revision'!~'^[1-9][0-9]{0,15}$'
    then raise exception 'VALIDATION_FAILED'; end if;
  select * into a from sgi.accounts where (org_id,id)=(admin_ctx.org_id,target) for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  fingerprint:=sha256(convert_to(jsonb_build_array(target,payload)::text,'UTF8'));
  select * into receipt from sgi.command_receipts r where (r.org_id,r.actor_id,r.operation,r.command_key)=
    (a.org_id,admin_ctx.account_id,'accounts.change_login',request_identity_change.command_key);
  if found then
    if receipt.input_digest<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return receipt.result;
  end if;
  if a.revision<>(payload->>'revision')::bigint then raise exception 'STALE_REVISION'; end if;
  if a.state<>'active' or not a.login_enabled or a.verified_at is null then raise exception 'STATE_CONFLICT'; end if;
  if exists(select from auth.users u join sgi.accounts other on other.subject=u.id
    where other.org_id=a.org_id and lower(u.email)=address) then raise exception 'ACCOUNT_LINKED'; end if;
  update sgi.account_identity_changes existing set state='expired' where existing.org_id=a.org_id and existing.account_id=a.id
    and existing.state in ('pending_verification','pending_password') and existing.expires_at<=clock_timestamp();
  if exists(select from sgi.account_identity_changes existing where (existing.org_id,existing.account_id)=(a.org_id,a.id)
    and existing.state in ('pending_verification','pending_password')) then raise exception 'STATE_CONFLICT'; end if;
  perform sgi.require_change_quota(a.org_id,a.id);
  insert into sgi.account_identity_changes(org_id,account_id,previous_subject,target_email_key,requested_by,requested_subject,requested_session,
    generation,account_revision,command_key)
    select a.org_id,a.id,a.subject,address,admin_ctx.account_id,person,provider,c.generation,a.revision,request_identity_change.command_key
      from sgi.companies c where c.id=a.org_id returning * into x;
  perform sgi.queue_change_challenge(x);
  answer:=jsonb_build_object('state',x.state,'revision',a.revision,'target_masked',sgi.change_mask(address));
  insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
    values(a.org_id,admin_ctx.account_id,'account.change_requested',a.id,a.revision,request_identity_change.command_key,
      jsonb_build_object('change_id',x.id,'previous_subject',a.subject));
  insert into sgi.command_receipts(org_id,actor_id,operation,command_key,input_digest,result)
    values(a.org_id,admin_ctx.account_id,'accounts.change_login',request_identity_change.command_key,fingerprint,answer);
  return answer;
end $$;

create function sgi.invalidate_account_changes() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then
    update sgi.account_identity_changes x set state='invalidated' where (x.org_id,x.requested_by)=(old.org_id,old.account_id)
      and x.state in ('pending_verification','pending_password');
    return old;
  end if;
  if tg_op='UPDATE' then
    if old.subject<>new.subject or not new.login_enabled or new.state<>'active' or new.verified_at is null then
      update sgi.account_identity_changes x set state='invalidated' where (x.org_id,x.requested_by)=(new.org_id,new.id)
        and x.state in ('pending_verification','pending_password');
    end if;
    update sgi.account_identity_changes x set state='invalidated' where (x.org_id,x.account_id)=(new.org_id,new.id)
      and x.account_revision<>new.revision and x.state in ('pending_verification','pending_password');
  end if;
  update sgi.account_identity_changes x set state='conflict' from auth.users u
    where u.id=new.subject and x.org_id=new.org_id and x.target_email_key=lower(u.email)
      and x.state in ('pending_verification','pending_password');
  return new;
end $$;
create trigger invalidate_account_changes after insert or update on sgi.accounts
for each row execute function sgi.invalidate_account_changes();

create trigger invalidate_changes_by_admin after delete on sgi.authority_assignments
for each row execute function sgi.invalidate_account_changes();

create function public.sgi_change_destination(job uuid) returns table(email text,known boolean)
language sql stable security definer set search_path='' as $$
  select x.target_email_key,exists(select from auth.users u where lower(u.email)=x.target_email_key)
    from sgi.auth_challenges h join sgi.account_identity_changes x on x.id=h.change_id
    join sgi.auth_deliveries d on d.challenge_id=h.id where h.id=job and d.state='pending'
    and x.state='pending_verification' and sgi.change_send_allowed(x)
$$;

create function public.sgi_claim_change_code(job uuid,handle_stamp text) returns table(email text,subject uuid,native_kind text)
language plpgsql security definer set search_path='' as $$
declare x sgi.account_identity_changes; who uuid; confirmed boolean; version bigint;
begin
  if handle_stamp is null or handle_stamp!~'^[0-9a-f]{64}$' then raise exception 'INVALID_INPUT'; end if;
  select c.* into x from sgi.auth_challenges h join sgi.account_identity_changes c on c.id=h.change_id where h.id=job;
  if not found then return; end if;
  select u.id,u.email_confirmed_at is not null into who,confirmed from auth.users u where lower(u.email)=x.target_email_key
    and (u.banned_until is null or u.banned_until<=statement_timestamp());
  if who is null then return; end if;
  perform 1 from sgi.companies where id=x.org_id for share;
  insert into sgi.identities(subject) values(who) on conflict do nothing;
  perform sgi.lock_auth_context(who,x.org_id);
  select * into x from sgi.account_identity_changes c where c.id=x.id for update;
  if not sgi.change_send_allowed(x) or x.state<>'pending_verification' then return; end if;
  perform 1 from sgi.auth_challenges h join sgi.auth_deliveries d on d.challenge_id=h.id
    where h.id=job and h.state='sending' and d.state='pending' for update of h,d;
  if not found then return; end if;
  if exists(select from sgi.auth_challenges h where h.subject=who and h.id<>job and
    ((h.state in ('sending','checking','saving','grant') and greatest(h.expires_at,h.grant_until)>clock_timestamp())
     or (h.state not in ('invalid','used') and h.sent_at>clock_timestamp()-interval '60 seconds'))) then
    -- Não substituir uma prova de outra finalidade ainda em uso. O Admin vê o término e pode tentar depois.
    update sgi.account_identity_changes set state='conflict' where id=x.id;
    update sgi.auth_deliveries set state='cancelled' where id=job;
    update sgi.auth_challenges set state='invalid' where id=job;
    return;
  end if;
  update sgi.auth_challenges h set state='invalid',handle_digest=null where h.subject=who and h.id<>job
    and h.state in ('sending','ready','uncertain');
  select i.credential_version into version from sgi.identities i where i.subject=who;
  native_kind:=case when confirmed then 'magiclink' else 'signup' end;
  update sgi.account_identity_changes set new_subject=who,expires_at=clock_timestamp()+interval '10 minutes' where id=x.id
    returning * into x;
  update sgi.auth_challenges h set subject=who,credential_version=version,handle_digest=handle_stamp,
    native_kind=sgi_claim_change_code.native_kind,sent_at=clock_timestamp(),expires_at=x.expires_at where h.id=job;
  update sgi.auth_deliveries set state='sending' where id=job;
  email:=x.target_email_key; subject:=who;
  return next;
end $$;

create function public.sgi_prepare_change_mail(job uuid,person uuid,token_stamp text) returns boolean
language plpgsql security definer set search_path='' as $$
declare c sgi.auth_challenges;
begin
  select * into c from sgi.auth_challenges h where h.id=job and h.purpose='change_login' and h.subject=person
    and h.state='sending' and h.verifier is null for update;
  if not found or token_stamp is null or token_stamp is distinct from sgi.native_stamp(c)
    or not sgi.challenge_eligible(c) or not exists(select from sgi.account_identity_changes x where x.id=c.change_id
      and sgi.change_send_allowed(x)) then return false; end if;
  update sgi.auth_challenges set verifier=token_stamp where id=job;
  return true;
end $$;

create function public.sgi_finish_change_mail(job uuid,outcome text,reference text) returns void
language plpgsql security definer set search_path='' as $$
declare c sgi.auth_challenges;
begin
  if outcome is null or outcome not in ('accepted','failed','uncertain') then raise exception 'INVALID_INPUT'; end if;
  select * into c from sgi.auth_challenges h where h.id=job and h.purpose='change_login' for update;
  if not found then return; end if;
  update sgi.auth_deliveries d set state=outcome,provider_ref=coalesce(reference,d.provider_ref) where d.id=job
    and (d.state='sending' or (outcome='failed' and d.state='pending') or (d.state='uncertain' and outcome='accepted'));
  if not found then return; end if;
  update sgi.auth_challenges h set state=case when outcome<>'failed' and h.verifier is not null then 'ready' else 'invalid' end
    where h.id=job and h.state='sending';
  if outcome='failed' then
    update sgi.account_identity_changes set state='failed' where id=c.change_id and state='pending_verification';
  end if;
end $$;

create function public.sgi_change_mail_uncertain(job uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from sgi.auth_deliveries d join sgi.auth_challenges h on h.id=d.challenge_id
    where d.id=job and d.state='uncertain' and h.purpose='change_login')
$$;

create or replace function sgi.reconcile_auth_deliveries() returns void language plpgsql security definer set search_path='' as $$
declare item record;
begin
  for item in select d.id,h.purpose,h.verifier from sgi.auth_deliveries d join sgi.auth_challenges h on h.id=d.challenge_id
    where d.state='sending' and h.sent_at<now()-interval '45 seconds'
  loop
    if item.purpose='change_login' then
      perform public.sgi_finish_change_mail(item.id,case when item.verifier is null then 'failed' else 'uncertain' end,null);
    else perform public.sgi_finish_auth_delivery(item.id,'uncertain',null); end if;
  end loop;
  for item in update sgi.auth_deliveries d set reconciliation_attempts=reconciliation_attempts+1,last_checked_at=clock_timestamp()
    from sgi.auth_challenges h where h.id=d.challenge_id and h.purpose='change_login' and d.state='uncertain'
      and d.reconciliation_attempts<3 and (d.last_checked_at is null or d.last_checked_at<now()-interval '1 minute')
    returning d.id
  loop perform pgmq.send('sgi_auth_codes',jsonb_build_object('kind','reconcile_change_login','job',item.id)); end loop;
  update sgi.account_identity_changes x set state=case when expires_at<=clock_timestamp() then 'expired' else 'invalidated' end
    where x.state in ('pending_verification','pending_password') and not sgi.change_valid(x);
end $$;

create function sgi.finish_change_state() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if old.state in ('pending_verification','pending_password') and new.state not in ('pending_verification','pending_password') then
    new.finished_at:=clock_timestamp();
  end if;
  return new;
end $$;
create trigger finish_change_state before update of state on sgi.account_identity_changes
  for each row execute function sgi.finish_change_state();

-- O sujeito da prova ainda não possui a conta da empresa. As demais finalidades continuam
-- usando o vínculo operacional e a sessão da senha como exigido pela SPEC 02.
alter function sgi.challenge_eligible(sgi.auth_challenges) rename to existing_challenge_eligible;
revoke all on function sgi.existing_challenge_eligible(sgi.auth_challenges) from public,anon,authenticated,sgi_auth_broker;
create function sgi.challenge_eligible(h sgi.auth_challenges) returns boolean
language sql stable security definer set search_path='' as $$
  select case when h.purpose<>'change_login' then sgi.existing_challenge_eligible(h) else exists(
    select from sgi.account_identity_changes x join sgi.identities i on i.subject=x.new_subject
      join auth.users u on u.id=i.subject and lower(u.email)=x.target_email_key
    where (x.id,x.org_id,x.account_id,x.generation,x.new_subject)=(h.change_id,h.org_id,h.account_id,h.generation,h.subject)
      and sgi.change_valid(x) and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and i.credential_version=h.credential_version
      and (h.state<>'saving' or h.password_changed or not i.password_established)
  ) end
$$;

create or replace function sgi.password_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.encrypted_password is distinct from old.encrypted_password then
   -- A primeira senha de um destino ainda sem credencial não é uma recuperação.
   -- Outras contas conservam suas sessões e sua versão da credencial.
   if exists(select from sgi.auth_challenges h where h.subject=new.id and h.purpose='change_login'
     and h.state='saving' and not h.password_changed) then
     update sgi.identities set password_established=true where subject=new.id and not password_established;
     if not found then raise exception 'A primeira senha já foi estabelecida' using errcode='42501'; end if;
     update sgi.auth_challenges set password_changed=true where subject=new.id and purpose='change_login' and state='saving';
     insert into sgi.auth_audit(event,actor) values('identity.password_established',new.id);
     return new;
   end if;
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

create function sgi.change_target(attempt uuid) returns table(email text,has_password boolean)
language sql stable security definer set search_path='' as $$
  select x.target_email_key,i.password_established from sgi.auth_challenges h
    join sgi.account_identity_changes x on x.id=h.change_id
    join sgi.identities i on i.subject=x.new_subject where h.id=attempt and sgi.challenge_eligible(h)
$$;

create function sgi.complete_identity_change(attempt uuid,provider uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare c sgi.auth_challenges; x sgi.account_identity_changes; resulting_revision bigint;
begin
  select * into c from sgi.auth_challenges where id=attempt and purpose='change_login';
  if not found then return false; end if;
  perform sgi.lock_auth_context(c.subject,c.org_id);
  select * into c from sgi.auth_challenges where id=attempt for update;
  select * into x from sgi.account_identity_changes where id=c.change_id for update;
  perform 1 from sgi.accounts where (org_id,id)=(x.org_id,x.account_id) for update;
  if not sgi.challenge_eligible(c) or not sgi.provider_valid(provider,c.subject)
     or not exists(select from sgi.identities i where i.subject=c.subject and i.password_established)
     or not ((c.state='checking' and c.expires_at>clock_timestamp() and c.verifier is not null and sgi.native_stamp(c) is null)
       or (c.state='saving' and c.password_changed and provider=c.provider_session_id and c.grant_until>clock_timestamp()))
    then return false; end if;
  update sgi.account_identity_changes set state='confirmed',verified_at=clock_timestamp() where id=x.id;
  update sgi.auth_challenges set state='used' where id=c.id;
  update sgi.accounts set subject=c.subject, verified_at=clock_timestamp()
    where (org_id,id,subject,revision)=(x.org_id,x.account_id,x.previous_subject,x.account_revision)
    returning revision into resulting_revision;
  if not found then raise exception 'STATE_CONFLICT'; end if;
  insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
    values(x.org_id,x.account_id,'account.change_confirmed',x.account_id,resulting_revision,x.command_key,
      jsonb_build_object('change_id',x.id,'requested_by',x.requested_by,'previous_subject',x.previous_subject,'new_subject',c.subject));
  return true;
end $$;

create function sgi.begin_change_password(attempt uuid,provider uuid,grant_stamp text,encrypted_store text) returns boolean
language plpgsql security definer set search_path='' as $$
declare c sgi.auth_challenges; deadline timestamptz:=clock_timestamp()+interval '5 minutes';
begin
  select * into c from sgi.auth_challenges where id=attempt and purpose='change_login' for update;
  if not found or c.state<>'checking' or c.expires_at<=clock_timestamp() or c.verifier is null or sgi.native_stamp(c) is not null
    or not sgi.challenge_eligible(c) or not sgi.provider_valid(provider,c.subject)
    or exists(select from sgi.identities i where i.subject=c.subject and i.password_established) then return false; end if;
  update sgi.account_identity_changes set state='pending_password',expires_at=deadline where id=c.change_id and state='pending_verification';
  if not found then return false; end if;
  update sgi.auth_challenges set state='grant',grant_digest=grant_stamp,grant_until=deadline,
    vault=encrypted_store,provider_session_id=provider where id=c.id;
  return true;
end $$;

create function sgi.resend_change_challenge(attempt uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare c sgi.auth_challenges; x sgi.account_identity_changes;
begin
  select * into c from sgi.auth_challenges where id=attempt and purpose='change_login' for update;
  if not found or not (c.state='ready' or (c.state='invalid' and c.attempts=5)) or c.sent_at>clock_timestamp()-interval '60 seconds'
     or not sgi.challenge_eligible(c) or not exists(select from sgi.auth_deliveries where id=c.id and state='accepted')
    then return false; end if;
  select * into x from sgi.account_identity_changes where id=c.change_id for update;
  if not sgi.change_send_allowed(x) then return false; end if;
  perform sgi.require_change_quota(x.org_id,x.account_id);
  update sgi.auth_challenges set state='invalid',handle_digest=null where id=c.id;
  update sgi.account_identity_changes set expires_at=clock_timestamp()+interval '10 minutes' where id=x.id
    returning * into x;
  perform sgi.queue_change_challenge(x);
  return true;
end $$;

revoke all on function sgi.check_account_subject(),sgi.change_mask(text),sgi.account_change_summary(uuid,uuid),
  sgi.change_valid(sgi.account_identity_changes),sgi.change_send_allowed(sgi.account_identity_changes),sgi.queue_change_challenge(sgi.account_identity_changes),
  sgi.invalidate_account_changes(),sgi.finish_change_state(),sgi.require_change_quota(uuid,uuid),sgi.request_identity_change(uuid,uuid,uuid,jsonb,uuid),
  sgi.challenge_eligible(sgi.auth_challenges),sgi.change_target(uuid),sgi.complete_identity_change(uuid,uuid),
  sgi.begin_change_password(uuid,uuid,text,text),sgi.resend_change_challenge(uuid),
  public.sgi_change_destination(uuid),public.sgi_claim_change_code(uuid,text),public.sgi_prepare_change_mail(uuid,uuid,text),
  public.sgi_finish_change_mail(uuid,text,text),public.sgi_change_mail_uncertain(uuid)
from public,anon,authenticated,sgi_auth_broker;
grant execute on function sgi.request_identity_change(uuid,uuid,uuid,jsonb,uuid),sgi.challenge_eligible(sgi.auth_challenges),
  sgi.change_target(uuid),sgi.complete_identity_change(uuid,uuid),sgi.begin_change_password(uuid,uuid,text,text),
  sgi.resend_change_challenge(uuid) to sgi_auth_broker;
grant execute on function public.sgi_change_destination(uuid),public.sgi_claim_change_code(uuid,text),
  public.sgi_prepare_change_mail(uuid,uuid,text),public.sgi_finish_change_mail(uuid,text,text),public.sgi_change_mail_uncertain(uuid)
to service_role;
