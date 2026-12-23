-- A ficha antiga e a leitura de conteúdo mantêm seus contratos próprios.
create function sgi.fleet_edit_v2(provider uuid,person uuid,target uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare detail jsonb; company uuid; series jsonb;
begin
  detail:=sgi.fleet_command(provider,person,'vehicles.edit',target,'{}',null);
  company:=sgi.require_session_capability(provider,person,'vehicle_registry');
  select coalesce(jsonb_agg(to_jsonb(current) order by current.name,current.document_id),'[]') into series
  from (select distinct on (d.document_id) d.document_id,d.kind,d.name,d.reference_year,d.version
    from sgi.vehicle_documents d where (d.org_id,d.vehicle_id)=(company,target)
    order by d.document_id,d.version desc) current;
  return detail||jsonb_build_object('document_series',series);
end $$;
revoke all on function sgi.fleet_edit_v2(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function sgi.fleet_edit_v2(uuid,uuid,uuid) to sgi_auth_broker;
