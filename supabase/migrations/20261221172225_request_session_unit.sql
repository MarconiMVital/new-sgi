-- Rótulo somente da unidade da sessão interna corrente, usado no cabeçalho da solicitação.
create function sgi.session_unit_name(provider uuid, person uuid) returns text
language sql stable security definer set search_path='' as $$
 select u.name from sgi.session_scope(provider,person) sc
 join sgi.units u on (u.org_id,u.id)=(sc.org_id,sc.unit_id)
 where sc.role in ('member','admin')
$$;
revoke all on function sgi.session_unit_name(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function sgi.session_unit_name(uuid,uuid) to sgi_auth_broker;
