-- O consumidor só solicita prévia quando o fluxo precisa dela. A chave antecipada
-- permite conciliar a gravação externa sem publicar uma prévia incompleta.
alter table sgi.files add column preview_destination text not null unique default gen_random_uuid()::text;
alter table sgi.files add check(preview_key is null or
  (preview_key=preview_destination and state='linked' and preview_type='image/png'));
alter table sgi.file_jobs drop constraint file_jobs_operation_check,
  add check(operation in ('inspect','purge','purge_staging','preview')),
  add column requester_session uuid, add column requester_subject uuid,
  add check((operation='preview')=(requester_session is not null) and (requester_session is null)=(requester_subject is null));

create function sgi.request_file_preview(provider uuid,person uuid,file_id uuid) returns text
language plpgsql security invoker set search_path='' as $$
declare f sgi.files; company uuid;
begin
  select c.id into company from sgi.session_scope(provider,person) sc join sgi.companies c on c.id=sc.org_id for share of c;
  select * into f from sgi.files where id=file_id and org_id=company for update;
  if not found or f.state<>'linked' or f.origin<>'upload' or f.media_type not in ('image/png','image/jpeg') then raise exception 'NOT_FOUND'; end if;
  perform sgi.authorize_file(provider,person,company,f.purpose,f.parent_id,false);
  if f.preview_key is not null then return 'ready'; end if;
  insert into sgi.file_jobs(file_id,operation,requester_session,requester_subject)
    values(f.id,'preview',provider,person) on conflict on constraint file_jobs_pkey do nothing;
  return 'pending';
end $$;

create or replace function public.sgi_file_job_authorized(file_id uuid,lease_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare j sgi.file_jobs; f sgi.files;
begin
  select * into f from sgi.files where id=$1;
  select * into j from sgi.file_jobs q where q.file_id=$1 and q.lease=$2 and q.available_at>clock_timestamp();
  if not found then return false; end if;
  if j.operation='inspect' then return sgi.file_inspection_allowed(f); end if;
  if j.operation<>'preview' or f.state<>'linked' or f.origin<>'upload' or f.preview_key is not null
    or f.media_type not in ('image/png','image/jpeg') then return false; end if;
  perform sgi.authorize_file(j.requester_session,j.requester_subject,f.org_id,f.purpose,f.parent_id,false);
  return true;
exception when raise_exception or no_data_found then return false;
end $$;

create or replace function public.sgi_claim_file_job() returns jsonb
language plpgsql security definer set search_path='' as $$
declare job jsonb; preview text;
begin
  job:=sgi.sgi_claim_file_job();
  if job is null then return null; end if;
  if job->>'operation' in ('inspect','preview') and not public.sgi_file_job_authorized((job->>'id')::uuid,(job->>'lease')::uuid) then
    if job->>'operation'='preview' then
      -- A solicitação do leitor perdeu a autorização. Outro leitor válido pode pedir novamente.
      delete from sgi.file_jobs where lease=(job->>'lease')::uuid;
    else
      perform sgi.sgi_finish_file_job((job->>'id')::uuid,(job->>'lease')::uuid,'retry',null,null,null);
    end if;
    return null;
  end if;
  select f.preview_destination into strict preview from sgi.files f where f.id=(job->>'id')::uuid;
  return job||jsonb_build_object('preview_key',preview);
end $$;

create or replace function public.sgi_finish_file_job(file_id uuid,lease_id uuid,outcome text,measured_digest text,measured_size bigint,error_code text)
returns boolean language plpgsql security definer set search_path='' as $$
declare f sgi.files; j sgi.file_jobs;
begin
  if outcome='preview_ready' then
    select * into f from sgi.files where id=file_id for update;
    select * into j from sgi.file_jobs q where q.file_id=$1 and q.lease=$2 and q.operation='preview' for update;
    if not found or not public.sgi_file_job_authorized(file_id,lease_id) then return false; end if;
    if f.digest is distinct from measured_digest or measured_size is null or measured_size not between 1 and 10000000
      or not exists(select from storage.objects o where o.bucket_id='sgi-documents' and o.name=f.preview_destination
        and (o.metadata->>'size')::bigint=measured_size and o.metadata->>'mimetype'='image/png') then return false; end if;
    update sgi.files set preview_key=preview_destination,preview_size=measured_size,preview_type='image/png' where id=f.id;
    delete from sgi.file_jobs where lease=lease_id;
    return true;
  end if;
  if outcome in ('clean','unsafe','invalid') and not public.sgi_file_job_authorized(file_id,lease_id) then
    perform sgi.sgi_finish_file_job(file_id,lease_id,'retry',null,null,null);
    return false;
  end if;
  return sgi.sgi_finish_file_job(file_id,lease_id,outcome,measured_digest,measured_size,error_code);
end $$;
revoke all on function sgi.request_file_preview(uuid,uuid,uuid) from public,anon,authenticated,sgi_auth_broker;

-- O produtor adquire primeiro o lock da empresa, depois o da reserva, e então as
-- referências do pai, na mesma ordem usada na conclusão e no cancelamento.
create or replace function sgi.bind_reserved_file(provider uuid,person uuid,file_id uuid,kind text,parent uuid,handle_digest text,command_key uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare f sgi.files; company uuid; account uuid;
begin
  if parent is null or command_key is null then raise exception 'INVALID_INPUT'; end if;
  select sc.org_id into company from sgi.session_scope(provider,person) sc join sgi.companies c on c.id=sc.org_id for share of c;
  select * into f from sgi.files where org_id=company and id=file_id for update;
  if not found or f.purpose is distinct from kind or f.origin<>'upload'
    or f.draft_handle_digest is distinct from handle_digest then raise exception 'NOT_FOUND'; end if;
  account:=sgi.authorize_file(provider,person,company,kind,parent,true);
  if f.reserved_by is distinct from account then raise exception 'NOT_FOUND'; end if;
  if f.requested_parent is not null and f.requested_parent<>parent then raise exception 'STATE_CONFLICT'; end if;
  if f.state='linked' and f.parent_id=parent then return f.id; end if;
  if f.state<>'approved' or f.expires_at<=clock_timestamp() then raise exception 'STATE_CONFLICT'; end if;
  update sgi.files set state='linked',parent_id=parent where id=f.id;
  insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
    values(company,account,'files.bind',f.id,1,command_key,jsonb_build_object('parent_id',parent,'purpose',kind));
  return f.id;
end $$;

-- Retomada restrita do operador após recuperação do scanner, sempre na validade.
create table sgi.file_inspection_resumptions (
  id bigint generated always as identity primary key,
  file_id uuid not null references sgi.files,
  resumed_at timestamptz not null default clock_timestamp(),
  operator_name name not null default session_user,
  reason text not null check(reason in ('scanner_restored','storage_restored'))
);
alter table sgi.file_inspection_resumptions enable row level security;
revoke all on sgi.file_inspection_resumptions from public,anon,authenticated,sgi_auth_broker,service_role;
create function sgi.retry_file_inspection(target uuid,reason text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare f sgi.files;
begin
  if reason is null or reason not in ('scanner_restored','storage_restored') then raise exception 'INVALID_INPUT'; end if;
  select * into f from sgi.files where id=target for update;
  if not found or f.state<>'pending' or f.expires_at<=clock_timestamp() or f.preservation_reason is not null
    or not sgi.file_inspection_allowed(f) then return false; end if;
  update sgi.file_jobs set attempts=0,available_at=clock_timestamp()
    where file_id=f.id and operation='inspect' and lease is null and attempts>0;
  if not found then return false; end if;
  insert into sgi.file_inspection_resumptions(file_id,reason) values(target,reason);
  return true;
end $$;
revoke all on function sgi.retry_file_inspection(uuid,text) from public,anon,authenticated,sgi_auth_broker,service_role;

-- A guarda indica um arquivo e uma obrigação; obrigações independentes coexistem.
-- Cada revisão conserva o fundamento anterior. O último encerramento libera o descarte.
create table sgi.file_hold_events (
  id bigint generated always as identity primary key,
  file_id uuid not null references sgi.files,
  hold_id uuid not null,
  action text not null check(action in ('hold','review','release')),
  basis text not null check(length(btrim(basis)) between 1 and 512),
  operator_name name not null default session_user,
  recorded_at timestamptz not null default clock_timestamp()
);
create index file_hold_history on sgi.file_hold_events(file_id,hold_id,id desc);
alter table sgi.file_hold_events enable row level security;
revoke all on sgi.file_hold_events from public,anon,authenticated,sgi_auth_broker,service_role;
create function sgi.record_file_hold(target uuid,obligation uuid,operation text,reason text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare f sgi.files; previous sgi.file_hold_events; active_reason text;
begin
  if obligation is null or operation is null or operation not in ('hold','review','release')
    or reason is null or length(btrim(reason)) not between 1 and 512 then raise exception 'INVALID_INPUT'; end if;
  select * into f from sgi.files where id=target for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if f.purge_started_at is not null then raise exception 'STATE_CONFLICT'; end if;
  select * into previous from sgi.file_hold_events where (file_id,hold_id)=(target,obligation) order by id desc limit 1;
  if previous.action=operation and previous.basis=btrim(reason) then return false; end if;
  if (previous.id is null and operation<>'hold') or (previous.id is not null and operation='hold') or previous.action='release'
    then raise exception 'STATE_CONFLICT'; end if;
  insert into sgi.file_hold_events(file_id,hold_id,action,basis) values(target,obligation,operation,btrim(reason));
  select x.basis into active_reason from (
    select distinct on(h.hold_id) h.hold_id,h.id,h.action,h.basis from sgi.file_hold_events h
      where h.file_id=target order by h.hold_id,h.id desc
  ) x where x.action<>'release' order by x.id desc limit 1;
  update sgi.files set preservation_reason=active_reason where id=target;
  return true;
end $$;
revoke all on function sgi.record_file_hold(uuid,uuid,text,text) from public,anon,authenticated,sgi_auth_broker,service_role;
