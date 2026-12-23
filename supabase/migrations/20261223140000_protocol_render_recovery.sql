-- O recibo da operação não depende do job transitório, removido após confirmação do PDF.
create table sgi.protocol_render_recoveries (
  command_key uuid primary key,
  protocol_id uuid not null references sgi.protocols(id),
  reason text not null check(reason in ('storage_restored','renderer_restored','worker_restored')),
  operator_name name not null default session_user,
  exhausted_attempts integer not null check(exhausted_attempts=6),
  recovered_at timestamptz not null default clock_timestamp()
);
create index protocol_render_recoveries_history on sgi.protocol_render_recoveries(protocol_id,recovered_at desc);
alter table sgi.protocol_render_recoveries enable row level security;

create view sgi.protocol_render_inventory with(security_invoker=true) as
select p.org_id,p.id as protocol_id,p.revision,p.issued_at,j.attempts,j.available_at,
  case when p.document_id is not null then 'rendered'
    when not sgi.protocol_render_allowed(p.id) then 'ineligible'
    when j.protocol_id is null then 'missing_job'
    when j.lease is not null and j.available_at>clock_timestamp() then 'leased'
    when j.attempts=6 then 'exhausted'
    when j.available_at>clock_timestamp() then 'scheduled'
    else 'ready' end as state,
  (select max(h.recovered_at) from sgi.protocol_render_recoveries h where h.protocol_id=p.id) as last_recovery_at
from sgi.protocols p left join sgi.protocol_render_jobs j on j.protocol_id=p.id;

create function sgi.retry_protocol_render(target uuid,reason_code text,command_id uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare receipt sgi.protocol_render_recoveries; p sgi.protocols; job sgi.protocol_render_jobs; company sgi.companies;
begin
  if target is null or command_id is null or reason_code is null
    or reason_code not in ('storage_restored','renderer_restored','worker_restored') then raise exception 'INVALID_INPUT'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sgi.protocol.render.retry.'||command_id::text,0));
  -- Mesma ordem do término do render: job, empresa, protocolo. A linha e o lease são
  -- reavaliados depois de esperar um claim ou uma confirmação concorrente.
  select j.* into job from sgi.protocol_render_jobs j where j.protocol_id=target for update;
  select c.* into company from sgi.protocols x join sgi.companies c on c.id=x.org_id where x.id=target for share of c;
  if not found then raise exception 'NOT_FOUND'; end if;
  select x.* into strict p from sgi.protocols x where x.id=target for share;
  if company.status<>'active' or company.generation<>p.generation then raise exception 'STATE_CONFLICT'; end if;

  select h.* into receipt from sgi.protocol_render_recoveries h where h.command_key=command_id;
  if found then
    if (receipt.protocol_id,receipt.reason) is distinct from (target,reason_code) then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    -- O mesmo recibo nunca reabre o lote, mesmo depois de nova falha ou da conclusão.
    return;
  end if;
  if p.document_id is not null or job.protocol_id is null or job.attempts<>6 or job.available_at>clock_timestamp()
    or not sgi.protocol_render_allowed(target) then raise exception 'STATE_CONFLICT'; end if;
  update sgi.protocol_render_jobs set attempts=0,lease=null,available_at=clock_timestamp() where protocol_id=target;
  insert into sgi.protocol_render_recoveries(command_key,protocol_id,reason,exhausted_attempts)
    values(command_id,target,reason_code,job.attempts);
end $$;
revoke all on sgi.protocol_render_recoveries,sgi.protocol_render_inventory from public,anon,authenticated,sgi_auth_broker,service_role;
revoke all on function sgi.retry_protocol_render(uuid,text,uuid) from public,anon,authenticated,sgi_auth_broker,service_role;
