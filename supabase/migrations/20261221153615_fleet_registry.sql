-- Os índices de exclusão também arbitram duas conexões que gravam a mesma vigência.
create extension if not exists btree_gist with schema extensions;
create function sgi.normalize_plate(raw_plate text) returns text language sql immutable strict
  set search_path='' as $$ select upper(regexp_replace(raw_plate collate "C",'[[:space:]-]','','g')) $$;
revoke all on function sgi.normalize_plate(text) from public,anon,authenticated,sgi_auth_broker;

create table sgi.vehicles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references sgi.companies,
  plate text not null check(length(plate) between 1 and 40),
  normalized_plate text collate "C" generated always as (sgi.normalize_plate(plate)) stored not null check(normalized_plate<>''),
  make text check(length(btrim(make)) between 1 and 200),
  model text check(length(btrim(model)) between 1 and 200),
  unit_id uuid not null,
  municipality text references sgi.municipalities(ibge_code),
  ownership text not null, ownership_label text not null,
  vehicle_type text, vehicle_type_label text,
  ownership_kind text generated always as ('ownership'::text) stored,
  type_kind text generated always as ('vehicle_type'::text) stored,
  revision bigint not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz, deleted_by uuid, deletion_reason text,
  unique(org_id,id),
  foreign key(org_id,deleted_by) references sgi.accounts(org_id,id),
  foreign key(org_id,unit_id) references sgi.units(org_id,id),
  foreign key(org_id,ownership_kind,ownership) references sgi.vehicle_catalog_entries(org_id,kind,code),
  foreign key(org_id,type_kind,vehicle_type) references sgi.vehicle_catalog_entries(org_id,kind,code),
  check((vehicle_type is null)=(vehicle_type_label is null)),
  check(num_nonnulls(deleted_at,deleted_by,deletion_reason) in (0,3) and length(btrim(deletion_reason))>0)
);
create unique index fleet_active_plate on sgi.vehicles(org_id,normalized_plate) where deleted_at is null;
create index fleet_unit on sgi.vehicles(org_id,unit_id) where deleted_at is null;
create trigger revision_vehicle before update on sgi.vehicles for each row execute function sgi.touch_revision();

create table sgi.vehicle_history (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, vehicle_id uuid not null,
  plate text not null, normalized_plate text collate "C" generated always as (sgi.normalize_plate(plate)) stored,
  unit_id uuid not null, unit_name text not null, municipality text references sgi.municipalities(ibge_code),
  ownership text not null, ownership_label text not null, vehicle_type text, vehicle_type_label text,
  make text, model text,
  effective_at timestamptz not null, valid_until timestamptz,
  foreign key(org_id,unit_id) references sgi.units(org_id,id),
  foreign key(org_id,vehicle_id) references sgi.vehicles(org_id,id),
  check(valid_until is null or effective_at<valid_until),
  exclude using gist (org_id with =, normalized_plate with =, tstzrange(effective_at,valid_until,'[)') with &&),
  exclude using gist (vehicle_id with =, tstzrange(effective_at,valid_until,'[)') with &&)
);
create index vehicle_history_order on sgi.vehicle_history(org_id,vehicle_id,effective_at desc);

create table sgi.vehicle_projects (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, vehicle_id uuid not null, project_id uuid not null,
  valid_from date not null, valid_to date,
  foreign key(org_id,vehicle_id) references sgi.vehicles(org_id,id),
  foreign key(org_id,project_id) references sgi.projects(org_id,id),
  check(valid_to is null or valid_from<=valid_to),
  exclude using gist (vehicle_id with =, project_id with =, daterange(valid_from,valid_to,'[]') with &&)
);
create index fleet_project_filter on sgi.vehicle_projects(org_id,project_id,vehicle_id);
alter table sgi.vehicles enable row level security;
alter table sgi.vehicle_history enable row level security;
alter table sgi.vehicle_projects enable row level security;
revoke all on sgi.vehicles,sgi.vehicle_history,sgi.vehicle_projects from public,anon,authenticated,sgi_auth_broker,service_role;

create view sgi.fleet_records with(security_invoker=true) as
select v.org_id,v.id,v.revision,v.plate,v.make,v.model,v.unit_id,u.name as unit_name,v.municipality,
  (m.name || ' / ' || m.uf) as municipality_name,v.ownership,v.ownership_label,v.vehicle_type,v.vehicle_type_label
from sgi.vehicles v join sgi.units u on (u.org_id,u.id)=(v.org_id,v.unit_id)
left join sgi.municipalities m on m.ibge_code=v.municipality where v.deleted_at is null;
create view sgi.fleet_project_links with(security_invoker=true) as
select l.org_id,l.vehicle_id,l.id,l.project_id,p.code,p.label,p.client_id,p.client_name,p.is_internal,l.valid_from,l.valid_to
from sgi.vehicle_projects l join sgi.catalog_projects p on (p.org_id,p.id)=(l.org_id,l.project_id);
revoke all on sgi.fleet_records,sgi.fleet_project_links from public,anon,authenticated,sgi_auth_broker,service_role;

-- Contrato privado para resolver a identidade histórica no instante informado pela fonte.
create function sgi.historical_vehicle_by_plate(company uuid,plate text,at_time timestamptz) returns uuid
language sql stable strict security invoker set search_path='' as $$
  select h.vehicle_id from sgi.vehicle_history h where h.org_id=$1 and h.normalized_plate=sgi.normalize_plate($2)
    and tstzrange(h.effective_at,h.valid_until,'[)') @> $3
$$;
revoke all on function sgi.historical_vehicle_by_plate(uuid,text,timestamptz) from public,anon,authenticated,sgi_auth_broker,service_role;
