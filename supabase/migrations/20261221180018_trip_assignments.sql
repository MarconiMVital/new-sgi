-- Amplia a atribuição já gravada no commit da SPEC 12, incluindo o histórico pré-partida.
alter table sgi.transport_assignments
  drop constraint transport_assignments_transport_check,
  drop constraint transport_assignments_check,
  alter column vehicle_id drop not null,
  add column replaces_id uuid,
  add column reason text,
  add column effective_at timestamptz,
  add column superseded_before_use boolean not null default false,
  add unique (org_id,request_id,stage,id),
  add foreign key (org_id,request_id,stage,replaces_id) references sgi.transport_assignments(org_id,request_id,stage,id),
  add check (transport in ('company_vehicle','rental','bus','requester_vehicle') and (transport='company_vehicle')=(vehicle_id is not null)),
  add check (num_nonnulls(replaces_id,reason,effective_at) in (0,3) and btrim(reason)<>'' and effective_at<=valid_from),
  add check (case when superseded_before_use then valid_until is not null and valid_until=valid_from
       else valid_until is null or valid_until>valid_from end);
create unique index trip_assignment_successor on sgi.transport_assignments(org_id,replaces_id) where replaces_id is not null;
create index trip_assignment_vehicle on sgi.transport_assignments(org_id,vehicle_id,request_id) where vehicle_id is not null;

alter table sgi.requests
  add column extended_until date,
  add column final_date date,
  add column finalized_by uuid,
  add column finalized_at timestamptz,
  add column effective_end date generated always as (coalesce(final_date,extended_until,return_date)) stored,
  add foreign key (org_id,finalized_by) references sgi.accounts(org_id,id),
  add check (num_nonnulls(final_date,finalized_by,finalized_at) in (0,3)),
  add check (extended_until>=departure_date and final_date>=departure_date);
create index trip_end_lookup on sgi.requests(org_id,effective_end) where state='approved';

create table sgi.usage_entries (
  org_id uuid not null, request_id uuid not null, vehicle_id uuid not null, day date not null, project_id uuid not null,
  km numeric(12,3) not null check (km>=0 and km<1000000000),
  primary key (org_id,request_id,vehicle_id,day,project_id),
  foreign key (org_id,request_id,project_id) references sgi.request_projects(org_id,request_id,project_id),
  foreign key (org_id,vehicle_id) references sgi.vehicles(org_id,id)
);
create index trip_usage_vehicle_day on sgi.usage_entries(org_id,vehicle_id,day);
create table sgi.trip_events (
  org_id uuid not null, request_id uuid not null, revision bigint not null,
  operation text not null check (operation in ('trips.replace','trips.usage','trips.extend','trips.finish')),
  actor_id uuid not null, actor_name text not null, at timestamptz not null default clock_timestamp(),
  changes jsonb not null check (jsonb_typeof(changes)='object'),
  primary key (org_id,request_id,revision),
  foreign key (org_id,request_id) references sgi.requests(org_id,id),
  foreign key (org_id,actor_id) references sgi.accounts(org_id,id)
);
alter table sgi.usage_entries enable row level security;
alter table sgi.trip_events enable row level security;
revoke all on sgi.usage_entries,sgi.trip_events from public,anon,authenticated,service_role,sgi_auth_broker;

create function sgi.trip_midnight(day date) returns timestamptz language sql immutable strict
set search_path='' as $$ select day::timestamp at time zone 'America/Sao_Paulo' $$;

create function sgi.trip_status(departure timestamptz,end_day date,as_of timestamptz) returns text
language sql immutable set search_path='' as $$
  select case when as_of<departure then 'scheduled' when as_of>=sgi.trip_midnight(end_day+1) then 'ended' else 'in_progress' end
$$;
create function sgi.trip_review_period(state text,departure date,forecast date) returns daterange
language sql immutable set search_path='' as $$
  select case when state in ('pending','returned') then daterange(departure,coalesce(forecast,departure),'[]') else 'empty'::daterange end
$$;

-- O limite do trecho é o menor entre o fim por substituição e o fim da viagem.
create function sgi.trip_interval(start_at timestamptz,until_at timestamptz,end_day date) returns tstzrange
language sql immutable set search_path='' as $$
  select case when stop_at<=start_at then 'empty'::tstzrange else tstzrange(start_at,stop_at,'[)') end
  from (select least(until_at,sgi.trip_midnight(end_day+1)) as stop_at) bounds
$$;
create function sgi.trip_vehicle_reserved(company uuid,vehicle uuid,as_of timestamptz,only_request uuid default null)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select from sgi.transport_assignments t join sgi.requests r on (r.org_id,r.id)=(t.org_id,t.request_id)
    where t.org_id=company and t.vehicle_id=vehicle and r.state='approved'
      and (only_request is null or t.request_id=only_request)
      and sgi.trip_interval(t.valid_from,t.valid_until,r.effective_end) && tstzrange(as_of,null,'[)'))
$$;
create view sgi.module_open_trips with(security_invoker=true) as
  select org_id from sgi.requests where state='approved'
    and (effective_end is null or effective_end>=(statement_timestamp() at time zone 'America/Sao_Paulo')::date);
revoke all on sgi.module_open_trips from public,anon,authenticated,service_role,sgi_auth_broker;
revoke all on function sgi.trip_midnight(date),sgi.trip_status(timestamptz,date,timestamptz),
  sgi.trip_review_period(text,date,date),sgi.trip_interval(timestamptz,timestamptz,date),
  sgi.trip_vehicle_reserved(uuid,uuid,timestamptz,uuid) from public,anon,authenticated,service_role,sgi_auth_broker;

create or replace function sgi.request_approve(provider uuid,person uuid,company uuid,actor uuid,target uuid,body jsonb,direct boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare stages text[]; assignments jsonb:=body->'assignments'; reviews jsonb:=body->'reviewed_allowances';
  item jsonb; review_key text:=case when direct then 'employee_id' else 'allowance_id' end;
  start_at timestamptz; amount bigint; vehicle uuid;
begin
  if jsonb_typeof(assignments) is distinct from 'array' or jsonb_typeof(reviews) is distinct from 'array' then raise exception 'VALIDATION_FAILED'; end if;
  select case when n.same_vehicle then array['common'] else array['execution','transfer'] end,
    (r.departure_date+r.departure_time) at time zone 'America/Sao_Paulo' into strict stages,start_at
    from sgi.requests r join sgi.request_needs n on (n.org_id,n.request_id)=(r.org_id,r.id) where (r.org_id,r.id)=(company,target);
  if stages is distinct from array(select a->>'stage' from jsonb_array_elements(assignments) a order by 1) then raise exception 'VALIDATION_FAILED'; end if;
  for item in select value from jsonb_array_elements(assignments) order by value->>'vehicle_id' loop
    if jsonb_typeof(item)<>'object' or item-array['stage','transport','vehicle_id']<>'{}' or coalesce(item->>'transport','') not in ('company_vehicle','rental','bus','requester_vehicle')
      or (item->>'transport'='company_vehicle')<>(item->>'vehicle_id' is not null) then raise exception 'VALIDATION_FAILED'; end if;
    vehicle:=case when item->>'transport'='company_vehicle' then sgi.active_transport_vehicle(provider,person,(item->>'vehicle_id')::uuid) end;
    insert into sgi.transport_assignments(org_id,request_id,transport,vehicle_id,stage,valid_from,actor_id)
      values(company,target,item->>'transport',vehicle,item->>'stage',start_at,actor);
  end loop;
  if jsonb_array_length(reviews)<>(select count(*) from sgi.allowances where (org_id,request_id)=(company,target))
    or jsonb_array_length(reviews)<>(select count(distinct (a->>review_key)::uuid) from jsonb_array_elements(reviews) a)
    then raise exception 'VALIDATION_FAILED'; end if;
  for item in select value from jsonb_array_elements(reviews) loop
    if jsonb_typeof(item)<>'object' or item-array[review_key,'reviewed_cents']<>'{}'
      or coalesce(item->>'reviewed_cents','') !~ '^[1-9][0-9]{0,18}$' then raise exception 'VALIDATION_FAILED'; end if;
    amount:=(item->>'reviewed_cents')::bigint;
    update sgi.allowances a set reviewed_cents=amount,finance_state='awaiting_finance' where (a.org_id,a.request_id)=(company,target)
      and (case when direct then a.employee_id else a.id end)=(item->>review_key)::uuid;
    if not found then raise exception 'VALIDATION_FAILED'; end if;
  end loop;
end $$;

-- O leitor já implantado exige placa em toda escolha. A fotografia complementar
-- permite registrar também as escolhas sem frota sem mudar o JSON dos leitores antigos.
alter table sgi.request_events add column transport_snapshot jsonb check (jsonb_typeof(transport_snapshot)='array');
create function sgi.trip_choices(company uuid,target uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('stage',t.stage,'transport',t.transport,'vehicle_id',t.vehicle_id,
    'plate',v.plate,'make',v.make,'model',v.model) order by t.stage desc),'[]')
  from sgi.transport_assignments t left join sgi.vehicles v on (v.org_id,v.id)=(t.org_id,t.vehicle_id)
  where (t.org_id,t.request_id)=(company,target) and t.valid_until is null
$$;
create function sgi.freeze_trip_choices() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  new.transport_snapshot:=sgi.trip_choices(new.org_id,new.request_id);
  return new;
end $$;
create trigger freeze_trip_choices before insert on sgi.request_events for each row
  when (new.event in ('approved','direct_created')) execute function sgi.freeze_trip_choices();

create function sgi.request_detail_v2(provider uuid,person uuid,target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare detail jsonb; company uuid; events jsonb; observed bigint;
begin
  -- O pedido e a leitura enriquecida precisam pertencer à mesma revisão.
  company:=sgi.require_session_capability(provider,person,'logistics');
  detail:=sgi.request_command(provider,person,'requests.get',target,'{}',null);
  select r.revision into strict observed from sgi.requests r where (r.org_id,r.id)=(company,target) for share;
  if observed<>(detail->>'revision')::bigint then
    detail:=sgi.request_command(provider,person,'requests.get',target,'{}',null);
  end if;
  select coalesce(jsonb_agg(case when ev.transport_snapshot is null then item else
      jsonb_set(item,'{snapshot,assignments}',ev.transport_snapshot) end order by ev.revision),'[]')
    into events from jsonb_array_elements(detail->'events') item join sgi.request_events ev
    on (ev.org_id,ev.request_id,ev.revision)=(company,target,(item->>'revision')::bigint);
  return detail || jsonb_build_object('assignments',sgi.trip_choices(company,target),'events',events);
end $$;
revoke all on function sgi.trip_choices(uuid,uuid),sgi.freeze_trip_choices(),sgi.request_detail_v2(uuid,uuid,uuid)
  from public,anon,authenticated,service_role,sgi_auth_broker;
grant execute on function sgi.request_detail_v2(uuid,uuid,uuid) to sgi_auth_broker;
