begin;
set local plpgsql.check_asserts=on;
do $$
begin
  assert not has_table_privilege('service_role','sgi.request_notice_templates','select');
  assert not has_table_privilege('sgi_auth_broker','sgi.request_notice_templates','insert');
  assert has_function_privilege('service_role','public.sgi_request_notice_templates()','execute');
  assert not has_function_privilege('authenticated','public.sgi_request_notice_templates()','execute');
  assert not has_function_privilege('anon','public.sgi_request_notice_templates()','execute');
  assert not has_function_privilege('sgi_auth_broker','public.sgi_request_notice_templates()','execute');
  begin
    insert into sgi.request_notice_templates values ('returned',42,'aviso.aprovar.v1')
      on conflict(event_kind) do update set template_version=excluded.template_version;
    raise exception 'Modelo incompatível aceito';
  exception when check_violation then null;
  end;
  insert into sgi.request_notice_templates values ('returned',42,'aviso.corrigir.v2')
    on conflict(event_kind) do update set template_id=excluded.template_id,template_version=excluded.template_version;
  assert exists(select from public.sgi_request_notice_templates() where event_kind='returned' and template_id=42 and template_version='aviso.corrigir.v2');
end $$;
rollback;
