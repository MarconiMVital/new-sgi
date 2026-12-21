-- A verba guarda o ponteiro vigente; cada prestação permanece imutável, inclusive após complemento.
create table sgi.allowance_settlements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, allowance_id uuid not null, sequence integer not null check(sequence>0),
  revision bigint not null, previous_id uuid, usage_source_id uuid not null,
  authorized_cents bigint not null check(authorized_cents>0),
  used_cents bigint not null check(used_cents>=0 and used_cents<=authorized_cents),
  returned_cents bigint check(returned_cents>=0 and returned_cents<=authorized_cents-used_cents),
  return_note text check(return_note is null or returned_cents is not null),
  recorded_by uuid not null, author_name text not null, recorded_at timestamptz not null default clock_timestamp(),
  departure_date date not null, project_ids uuid[] not null,
  unique(org_id,allowance_id,id), unique(org_id,allowance_id,revision), unique(org_id,allowance_id,sequence),
  check((sequence=1)=(previous_id is null)),
  foreign key(org_id,allowance_id) references sgi.allowances(org_id,id),
  foreign key(org_id,allowance_id,previous_id) references sgi.allowance_settlements(org_id,allowance_id,id),
  foreign key(org_id,allowance_id,usage_source_id) references sgi.allowance_settlements(org_id,allowance_id,id),
  foreign key(org_id,recorded_by) references sgi.accounts(org_id,id)
);
alter table sgi.allowances add column current_settlement_id uuid,
  add foreign key(org_id,id,current_settlement_id) references sgi.allowance_settlements(org_id,allowance_id,id),
  drop constraint allowance_decision_state,
  add constraint allowance_decision_state check (
    case
      when finance_state is null or finance_state='awaiting_finance' then final_cents is null and settlement_state='not_required'
      when finance_state='rejected' then approval_event_id is not null and final_cents is null and settlement_state='not_required'
      when finance_state in ('approved','adjusted') then approval_event_id is not null and final_cents is not null
        and settlement_state in ('pending','recorded') and (finance_state='adjusted' or final_cents=reviewed_cents)
      else false
    end and (settlement_state='recorded')=(current_settlement_id is not null)
  );
-- Recibo financeiro durável, inclusive da confirmação sem alteração. O descarte do cache de comandos não perde a intenção.
create table sgi.settlement_commands (
  org_id uuid not null, actor_id uuid not null, command_key uuid not null, allowance_id uuid not null,
  settlement_id uuid not null, input_digest bytea not null, result jsonb not null,
  primary key(org_id,actor_id,command_key),
  foreign key(org_id,actor_id) references sgi.accounts(org_id,id),
  foreign key(org_id,allowance_id,settlement_id) references sgi.allowance_settlements(org_id,allowance_id,id)
);
alter table sgi.allowance_settlements enable row level security;
alter table sgi.settlement_commands enable row level security;
create view sgi.module_open_settlements with(security_invoker=true) as
select org_id from sgi.allowances where settlement_state='pending';
create index allowance_open_settlements on sgi.allowances(org_id,id) where settlement_state='pending';

-- A identidade de uso sobrevive à revisão puramente informativa da devolução.
create view sgi.settlement_cost_sources with(security_invoker=true) as
select a.org_id,a.request_id,a.id as allowance_id,s.usage_source_id,s.departure_date,s.project_ids,s.used_cents
from sgi.allowances a join sgi.allowance_settlements s on (s.org_id,s.allowance_id,s.id)=(a.org_id,a.id,a.current_settlement_id);
create view sgi.settlement_usage_corrections with(security_invoker=true) as
select s.org_id,s.allowance_id,p.usage_source_id as previous_usage_source_id,s.usage_source_id,
  p.used_cents as previous_used_cents,s.used_cents,s.departure_date,s.project_ids,s.recorded_at
from sgi.allowance_settlements s join sgi.allowance_settlements p on (p.org_id,p.allowance_id,p.id)=(s.org_id,s.allowance_id,s.previous_id)
where s.used_cents<>p.used_cents;

create view sgi.settlement_options with(security_invoker=true) as
select a.org_id,a.id,a.request_id,a.revision,e.name as employee_name,r.departure_date,a.settlement_state,
  a.final_cents::text as final_cents,(a.final_cents+coalesce((select sum(s.amount_cents) from sgi.allowance_supplements s
    where (s.org_id,s.allowance_id)=(a.org_id,a.id)),0))::text as authorized_cents,
  s.used_cents::text,s.returned_cents::text
from sgi.allowances a join sgi.requests r on (r.org_id,r.id)=(a.org_id,a.request_id)
join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
left join sgi.allowance_settlements s on (s.org_id,s.allowance_id,s.id)=(a.org_id,a.id,a.current_settlement_id)
where r.state='approved' and a.approval_event_id is not null and a.finance_state in ('approved','adjusted');

revoke all on sgi.allowance_settlements,sgi.settlement_commands,sgi.module_open_settlements,sgi.settlement_cost_sources,
  sgi.settlement_usage_corrections,sgi.settlement_options from public,anon,authenticated,service_role,sgi_auth_broker;
