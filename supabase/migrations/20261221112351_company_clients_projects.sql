-- O UUID identifica o cadastro. O código externo só é único dentro de seu cliente.
create table sgi.clients (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references sgi.companies,
  name text not null check (length(btrim(name)) between 1 and 200),
  revision bigint not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (org_id,id)
);

create table sgi.projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references sgi.companies,
  code text not null check (length(btrim(code)) between 1 and 80),
  normalized_code text collate "C" generated always as (upper(btrim(code))) stored,
  label text not null check (length(btrim(label)) between 1 and 200),
  is_internal boolean not null,
  client_id uuid,
  first_used_at timestamptz,
  revision bigint not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (org_id,id),
  foreign key (org_id,client_id) references sgi.clients(org_id,id),
  check (is_internal = (client_id is null))
);
create unique index project_client_code on sgi.projects(org_id,client_id,normalized_code) where not is_internal;
create unique index project_internal_code on sgi.projects(org_id,normalized_code) where is_internal;
create index project_code_page on sgi.projects(org_id,normalized_code,id);

alter table sgi.clients enable row level security;
alter table sgi.projects enable row level security;
revoke all on sgi.clients,sgi.projects from public,anon,authenticated,sgi_auth_broker;
create trigger revision_client before update on sgi.clients for each row execute function sgi.touch_revision();
create trigger revision_project before update on sgi.projects for each row execute function sgi.touch_revision();

create function sgi.guard_project_use() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if old.first_used_at is not null and
    (new.client_id,new.is_internal,new.first_used_at) is distinct from
    (old.client_id,old.is_internal,old.first_used_at) then
    raise exception 'PROJECT_IN_USE';
  end if;
  return new;
end $$;
create trigger protect_project_use before update on sgi.projects for each row execute function sgi.guard_project_use();

-- Chamada pelo produtor, após autorizar o recurso, na transação da associação.
-- Retorna os registros relidos sob lock. Revisões opcionais correspondem à seleção apresentada.
create function sgi.bind_catalog_projects(company uuid, project_ids uuid[], expected_revisions jsonb default '{}')
returns setof sgi.projects language plpgsql security invoker set search_path='' as $$
declare
  selected sgi.projects;
  matched int := 0;
begin
  if project_ids is null or array_position(project_ids,null) is not null or
      jsonb_typeof(expected_revisions) is distinct from 'object' or
      exists(select from jsonb_each(expected_revisions) r where jsonb_typeof(r.value)<>'number'
        or r.value::text !~ '^[1-9][0-9]{0,15}$' or not (r.key::uuid = any(project_ids))) or
      cardinality(project_ids)<>(select count(distinct id) from unnest(project_ids) id) then
    raise exception 'VALIDATION_FAILED';
  end if;
  for selected in select * from sgi.projects p where p.org_id=company and p.id=any(project_ids)
    order by p.id for update
  loop
    matched := matched + 1;
    if expected_revisions ? selected.id::text and
        (expected_revisions->>selected.id::text)::bigint<>selected.revision then
      raise exception 'STALE_REVISION';
    end if;
    if selected.first_used_at is null then
      update sgi.projects set first_used_at=clock_timestamp() where org_id=company and id=selected.id
        returning * into selected;
    end if;
    return next selected;
  end loop;
  if matched<>cardinality(project_ids) then raise exception 'NOT_FOUND'; end if;
end $$;
revoke all on function sgi.guard_project_use(),sgi.bind_catalog_projects(uuid,uuid[],jsonb)
  from public,anon,authenticated,sgi_auth_broker;
