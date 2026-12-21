-- A avaliação fica ligada à aprovação congelada da viagem. A revisão da verba é independente da revisão do transporte.
alter table sgi.request_events add unique(org_id,request_id,id);
alter table sgi.allowances
  drop constraint allowances_final_cents_check1,
  drop constraint allowances_finance_state_check,
  drop constraint allowances_settlement_state_check,
  add column approval_event_id uuid,
  add column revision bigint not null default 1 check(revision>0),
  add unique(org_id,request_id,id,approval_event_id),
  add foreign key(org_id,request_id,approval_event_id) references sgi.request_events(org_id,request_id,id),
  add constraint allowance_decision_state check (
    case
      when finance_state is null or finance_state='awaiting_finance' then final_cents is null and settlement_state='not_required'
      when finance_state='rejected' then approval_event_id is not null and final_cents is null and settlement_state='not_required'
      when finance_state in ('approved','adjusted') then approval_event_id is not null and final_cents is not null
        and settlement_state='pending' and (finance_state='adjusted' or final_cents=reviewed_cents)
      else false
    end
  );

-- Somente a aprovação única que contém a mesma verba e os mesmos valores autoriza uma decisão.
-- Uma associação antiga inconclusiva continua pendente até conciliação, sem gerar eventos históricos.
create function sgi.anchor_allowances(approval sgi.request_events) returns void
language sql security invoker set search_path='' as $$
  update sgi.allowances a set approval_event_id=approval.id
  where (a.org_id,a.request_id)=(approval.org_id,approval.request_id)
    and a.finance_state='awaiting_finance' and a.approval_event_id is null
    and exists(select from jsonb_array_elements(approval.snapshot->'allowances') entry
      where entry->>'id'=a.id::text and entry->>'employee_id'=a.employee_id::text
        and entry->>'requested_cents'=a.requested_cents::text and entry->>'reviewed_cents'=a.reviewed_cents::text)
    and not exists(select from sgi.request_events other where (other.org_id,other.request_id)=(approval.org_id,approval.request_id)
      and other.event in ('approved','direct_created') and other.id<>approval.id)
$$;
select sgi.anchor_allowances(e) from sgi.request_events e where e.event in ('approved','direct_created');
create function sgi.anchor_approved_request() returns trigger language plpgsql security invoker set search_path='' as $$
begin perform sgi.anchor_allowances(new); return new; end $$;
create trigger anchor_approved_request after insert on sgi.request_events for each row
  when (new.event in ('approved','direct_created')) execute function sgi.anchor_approved_request();

create table sgi.allowance_events (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, request_id uuid not null,
  allowance_id uuid not null, approval_event_id uuid not null, revision bigint not null check(revision>1),
  actor_id uuid not null, actor_name text not null, at timestamptz not null default clock_timestamp(),
  decision text not null check(decision in ('approve','adjust','reject')), amount_cents bigint check(amount_cents>0),
  reason text check(reason is null or btrim(reason)<>''),
  command_key uuid not null, input_digest bytea not null,
  unique(org_id,id), unique(org_id,allowance_id,approval_event_id), unique(org_id,actor_id,command_key),
  foreign key(org_id,request_id,allowance_id,approval_event_id) references sgi.allowances(org_id,request_id,id,approval_event_id),
  foreign key(org_id,actor_id) references sgi.accounts(org_id,id),
  check((decision='reject')=(amount_cents is null)), check(decision='approve' or reason is not null)
);
create table sgi.allowance_supplements (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, allowance_id uuid not null,
  amount_cents bigint not null check(amount_cents>0), authorized_by uuid not null, author_name text not null,
  authorized_at timestamptz not null default clock_timestamp(), revision bigint not null check(revision>1),
  command_key uuid not null, input_digest bytea not null,
  unique(org_id,id), unique(org_id,allowance_id,revision), unique(org_id,authorized_by,command_key),
  foreign key(org_id,allowance_id) references sgi.allowances(org_id,id),
  foreign key(org_id,authorized_by) references sgi.accounts(org_id,id)
);
alter table sgi.allowance_events enable row level security;
alter table sgi.allowance_supplements enable row level security;
create index allowance_queue_state on sgi.allowances(org_id,finance_state,id) where finance_state is not null;
create view sgi.module_open_decisions with(security_invoker=true) as
 select a.org_id from sgi.allowances a join sgi.requests r on (r.org_id,r.id)=(a.org_id,a.request_id)
 where r.state='approved' and a.finance_state='awaiting_finance';
revoke all on sgi.allowance_events,sgi.allowance_supplements,sgi.module_open_decisions
  from public,anon,authenticated,service_role,sgi_auth_broker;
revoke all on function sgi.anchor_allowances(sgi.request_events),sgi.anchor_approved_request()
  from public,anon,authenticated,service_role,sgi_auth_broker;
