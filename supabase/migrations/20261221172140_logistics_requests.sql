-- A solicitação guarda a versão vigente. Cada ação conserva a fotografia completa em request_events.
create table sgi.requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references sgi.companies,
  requester_id uuid not null, created_by uuid not null, unit_id uuid not null,
  kind text not null check(kind='people'),
  creation_mode text not null check(creation_mode in ('submitted','direct')),
  state text not null check(state in ('pending','returned','approved','rejected')),
  revision bigint not null default 1 check(revision>0),
  origin text not null references sgi.municipalities(ibge_code),
  destination text not null references sgi.municipalities(ibge_code),
  departure_date date not null, departure_time time not null, return_date date,
  notes text, legacy_without_project boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique(org_id,id),
  foreign key(org_id,requester_id) references sgi.accounts(org_id,id),
  foreign key(org_id,created_by) references sgi.accounts(org_id,id),
  foreign key(org_id,unit_id) references sgi.units(org_id,id),
  check(return_date is null or return_date>=departure_date),
  check(creation_mode<>'direct' or state='approved')
);
create index request_owner_list on sgi.requests(org_id,requester_id,id);
create index request_date_filter on sgi.requests(org_id,departure_date,id);
create index request_state_filter on sgi.requests(org_id,state,id);

create table sgi.request_needs (
  org_id uuid not null, request_id uuid not null,
  same_vehicle boolean not null, mobilized boolean not null,
  type_kind text generated always as ('vehicle_type'::text) stored,
  common_type text, transfer_type text, execution_type text,
  needs_lodging boolean not null, lodging_type text, needs_allowance boolean not null,
  primary key(org_id,request_id),
  foreign key(org_id,request_id) references sgi.requests(org_id,id),
  foreign key(org_id,type_kind,common_type) references sgi.vehicle_catalog_entries(org_id,kind,code),
  foreign key(org_id,type_kind,transfer_type) references sgi.vehicle_catalog_entries(org_id,kind,code),
  foreign key(org_id,type_kind,execution_type) references sgi.vehicle_catalog_entries(org_id,kind,code),
  check(same_vehicle=(common_type is not null) and same_vehicle=(transfer_type is null) and same_vehicle=(execution_type is null)),
  check(needs_lodging=(lodging_type is not null) and lodging_type in ('hotel','other'))
);
create table sgi.request_projects (
  org_id uuid not null, request_id uuid not null, project_id uuid not null,
  primary key(org_id,request_id,project_id),
  foreign key(org_id,request_id) references sgi.requests(org_id,id),
  foreign key(org_id,project_id) references sgi.projects(org_id,id)
);
create table sgi.participants (
  org_id uuid not null, request_id uuid not null, employee_id uuid not null,
  primary key(org_id,request_id,employee_id),
  foreign key(org_id,request_id) references sgi.requests(org_id,id),
  foreign key(org_id,employee_id) references sgi.employees(org_id,id)
);
create table sgi.allowances (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, request_id uuid not null, employee_id uuid not null,
  requested_cents bigint not null check(requested_cents>0),
  reviewed_cents bigint check(reviewed_cents>0), final_cents bigint check(final_cents>0),
  finance_state text check(finance_state='awaiting_finance'), settlement_state text not null default 'not_required' check(settlement_state='not_required'),
  unique(org_id,id), unique(org_id,request_id,employee_id),
  foreign key(org_id,request_id,employee_id) references sgi.participants(org_id,request_id,employee_id),
  check((finance_state is null)=(reviewed_cents is null)), check(final_cents is null)
);
create table sgi.transport_assignments (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, request_id uuid not null,
  transport text not null check(transport='company_vehicle'), vehicle_id uuid not null,
  stage text not null check(stage in ('common','transfer','execution')),
  valid_from timestamptz not null, valid_until timestamptz,
  actor_id uuid not null, recorded_at timestamptz not null default clock_timestamp(),
  unique(org_id,id),
  foreign key(org_id,request_id) references sgi.requests(org_id,id),
  foreign key(org_id,vehicle_id) references sgi.vehicles(org_id,id),
  foreign key(org_id,actor_id) references sgi.accounts(org_id,id),
  check(valid_until is null or valid_from<valid_until),
  exclude using gist(request_id with =,stage with =,tstzrange(valid_from,valid_until,'[)') with &&)
);
create table sgi.request_events (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, request_id uuid not null,
  revision bigint not null check(revision>0),
  event text not null check(event in ('submitted','direct_created','resubmitted','returned','rejected','approved')),
  actor_id uuid not null, actor_name text not null, at timestamptz not null default clock_timestamp(), reason text,
  snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
  unique(org_id,id), unique(org_id,request_id,revision),
  foreign key(org_id,request_id) references sgi.requests(org_id,id),
  foreign key(org_id,actor_id) references sgi.accounts(org_id,id),
  check((event in ('returned','rejected'))=(reason is not null)), check(btrim(reason)<>'')
);

alter table sgi.requests enable row level security;
alter table sgi.request_needs enable row level security;
alter table sgi.request_projects enable row level security;
alter table sgi.participants enable row level security;
alter table sgi.allowances enable row level security;
alter table sgi.transport_assignments enable row level security;
alter table sgi.request_events enable row level security;
revoke all on sgi.requests,sgi.request_needs,sgi.request_projects,sgi.participants,sgi.allowances,sgi.transport_assignments,sgi.request_events
  from public,anon,authenticated,sgi_auth_broker,service_role;

create view sgi.module_open_requests with(security_invoker=true) as
select org_id from sgi.requests where state in ('pending','returned');
create view sgi.request_summaries with(security_invoker=true) as
select r.org_id,r.id,r.requester_id,r.revision,r.state,r.creation_mode,r.origin,r.destination,
  o.name||' / '||o.uf as origin_label,d.name||' / '||d.uf as destination_label,
  r.departure_date,to_char(r.departure_time,'HH24:MI') as departure_time,r.return_date,
  e.name as requester_name,u.name as unit_name,
  case when exists(select from sgi.allowances a where (a.org_id,a.request_id)=(r.org_id,r.id) and a.finance_state='awaiting_finance') then 'awaiting_finance'
       when exists(select from sgi.allowances a where (a.org_id,a.request_id)=(r.org_id,r.id)) then 'not_submitted'
       else 'none' end as finance_state
from sgi.requests r join sgi.municipalities o on o.ibge_code=r.origin join sgi.municipalities d on d.ibge_code=r.destination
join sgi.accounts a on (a.org_id,a.id)=(r.org_id,r.requester_id) join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
join sgi.units u on (u.org_id,u.id)=(r.org_id,r.unit_id);
revoke all on sgi.module_open_requests,sgi.request_summaries from public,anon,authenticated,sgi_auth_broker,service_role;

create function sgi.request_snapshot(company uuid,target uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select (to_jsonb(s)-'org_id') || jsonb_build_object(
   'created_by',r.created_by,'created_by_name',e.name,'unit_id',r.unit_id,'legacy_without_project',r.legacy_without_project,
   'common_type_label',ct.label,'transfer_type_label',tt.label,'execution_type_label',et.label,
   'notes',r.notes,'projects',coalesce((select jsonb_agg(to_jsonb(p)-array['org_id','normalized_code','first_used_at'] order by p.code,p.id)
      from sgi.request_projects rp join sgi.catalog_projects p on (p.org_id,p.id)=(rp.org_id,rp.project_id)
      where (rp.org_id,rp.request_id)=($1,$2)),'[]'::jsonb),
   'participants',coalesce((select jsonb_agg(jsonb_build_object('employee_id',p.employee_id,'label',pe.name) order by pe.name,p.employee_id)
      from sgi.participants p join sgi.employees pe on (pe.org_id,pe.id)=(p.org_id,p.employee_id)
      where (p.org_id,p.request_id)=($1,$2)),'[]'::jsonb),
   'allowances',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'employee_id',a.employee_id,'requested_cents',a.requested_cents::text,
       'reviewed_cents',a.reviewed_cents::text,'finance_state',a.finance_state) order by a.employee_id)
       from sgi.allowances a where (a.org_id,a.request_id)=($1,$2)),'[]'::jsonb),
   'assignments',coalesce((select jsonb_agg(jsonb_build_object('stage',t.stage,'transport',t.transport,'vehicle_id',t.vehicle_id,
        'plate',v.plate,'make',v.make,'model',v.model) order by t.stage desc)
        from sgi.transport_assignments t join sgi.vehicles v on (v.org_id,v.id)=(t.org_id,t.vehicle_id)
        where (t.org_id,t.request_id)=($1,$2) and t.valid_until is null),'[]'::jsonb)
 ) || (to_jsonb(n)-array['org_id','request_id','type_kind'])
 from sgi.requests r join sgi.request_summaries s on (s.org_id,s.id)=(r.org_id,r.id)
 join sgi.request_needs n on (n.org_id,n.request_id)=(r.org_id,r.id)
 left join sgi.vehicle_catalog_entries ct on (ct.org_id,ct.kind,ct.code)=(n.org_id,n.type_kind,n.common_type)
 left join sgi.vehicle_catalog_entries tt on (tt.org_id,tt.kind,tt.code)=(n.org_id,n.type_kind,n.transfer_type)
 left join sgi.vehicle_catalog_entries et on (et.org_id,et.kind,et.code)=(n.org_id,n.type_kind,n.execution_type)
 join sgi.accounts a on (a.org_id,a.id)=(r.org_id,r.created_by)
 join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id) where (r.org_id,r.id)=($1,$2)
$$;
revoke all on function sgi.request_snapshot(uuid,uuid) from public,anon,authenticated,sgi_auth_broker,service_role;
