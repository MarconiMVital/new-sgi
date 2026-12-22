-- A chave JSON representa um UUID. A revisão deve ser comparada pela identidade do projeto.
create or replace function sgi.bind_catalog_projects(company uuid, project_ids uuid[], expected_revisions jsonb default '{}')
returns setof sgi.projects language plpgsql security invoker set search_path='' as $$
declare
  selected sgi.projects;
  matched int := 0;
  revisions jsonb;
  duplicate_keys boolean;
begin
  if project_ids is null or array_position(project_ids,null) is not null or
      jsonb_typeof(expected_revisions) is distinct from 'object' or
      exists(select from jsonb_each(expected_revisions) r where jsonb_typeof(r.value)<>'number'
        or r.value::text !~ '^[1-9][0-9]{0,15}$' or not (r.key::uuid = any(project_ids))) or
      cardinality(project_ids)<>(select count(distinct id) from unnest(project_ids) id) then
    raise exception 'VALIDATION_FAILED';
  end if;

  select coalesce(jsonb_object_agg((r.key::uuid)::text,r.value),'{}'::jsonb),
    count(*)<>count(distinct r.key::uuid)
    into revisions,duplicate_keys from jsonb_each(expected_revisions) r;
  if duplicate_keys then raise exception 'VALIDATION_FAILED'; end if;

  for selected in select * from sgi.projects p where p.org_id=company and p.id=any(project_ids)
    order by p.id for update
  loop
    matched := matched + 1;
    if revisions ? selected.id::text and (revisions->>selected.id::text)::bigint<>selected.revision then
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
