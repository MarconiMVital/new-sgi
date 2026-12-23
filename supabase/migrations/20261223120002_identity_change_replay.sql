-- A autorização é reavaliada a cada chamada. A chave da intenção fica no histórico
-- da troca, inclusive após 24 horas e após o expurgo dos recibos ordinários.
create index identity_changes_by_command on sgi.account_identity_changes(org_id,requested_by,command_key);

create or replace function sgi.request_identity_change(provider uuid,person uuid,target uuid,payload jsonb,command_key uuid)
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
    if receipt.created_at<=clock_timestamp()-interval '24 hours' then raise exception 'STATE_CONFLICT'; end if;
    return receipt.result;
  end if;
  if exists(select from sgi.account_identity_changes old
    where (old.org_id,old.requested_by,old.command_key)=(a.org_id,admin_ctx.account_id,request_identity_change.command_key))
    then raise exception 'STATE_CONFLICT'; end if;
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

create or replace function sgi.account_delivery_command(provider uuid, person uuid, op text, target uuid,
  payload jsonb, command_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare scope record; operation_name text; allowed boolean;
begin
  select * into strict scope from sgi.account_admin(provider,person,true);
  if op is null or op not in ('create','change') or command_key is null then raise exception 'INVALID_INPUT'; end if;
  operation_name := case op when 'create' then 'accounts.create' else 'accounts.change_login' end;
  if op='change' and exists(select from sgi.account_identity_changes x
    where (x.org_id,x.requested_by,x.command_key)=(scope.org_id,scope.account_id,account_delivery_command.command_key))
    then return sgi.request_identity_change(provider,person,target,payload,command_key); end if;
  if not exists (
    select from sgi.command_receipts r where (r.org_id,r.actor_id,r.operation,r.command_key)=
      (scope.org_id,scope.account_id,operation_name,account_delivery_command.command_key)
      and r.created_at>clock_timestamp()-interval '24 hours'
  ) then
    select encode(sha256(convert_to(lower(btrim(payload->>'email')),'UTF8')),'hex')=any(p.digests)
      into allowed from sgi.account_recipient_policy p where p.singleton and p.valid_until>clock_timestamp();
    if allowed is null then raise exception 'DEPENDENCY_UNAVAILABLE'; end if;
    if not allowed then raise exception 'RECIPIENT_NOT_ALLOWED'; end if;
  end if;
  if op='change' then return sgi.request_identity_change(provider,person,target,payload,command_key); end if;
  return sgi.account_command(provider,person,op,target,payload,command_key);
end $$;

