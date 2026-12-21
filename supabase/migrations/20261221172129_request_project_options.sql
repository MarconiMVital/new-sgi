-- A escolha versionada usa o próprio catálogo autorizado e preserva o formato do seletor original.
create function sgi.request_project_options(provider uuid, person uuid, payload jsonb)
returns jsonb language sql volatile security definer set search_path='' as $$
  with selected as materialized (
    select sgi.catalog_command(provider,person,'selectors.projects',null,
      payload || jsonb_build_object('purpose','request'),null) as items
  )
  select coalesce(jsonb_agg(item || jsonb_build_object('revision',p.revision) order by position),'[]'::jsonb)
    from selected cross join lateral jsonb_array_elements(items) with ordinality as s(item,position)
    join sgi.projects p on p.id=(item->>'id')::uuid
    join sgi.session_scope(provider,person) sc on sc.org_id=p.org_id
$$;
revoke all on function sgi.request_project_options(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function sgi.request_project_options(uuid,uuid,jsonb) to sgi_auth_broker;
