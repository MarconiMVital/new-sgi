-- A cobertura de hoje considera apenas atribuições que já começaram.
-- Dias passados conservam a regra de interseção com o dia civil completo.
create or replace function sgi.trip_covers_day(trip sgi.requests,vehicle uuid,day date) returns boolean
language sql stable security invoker set search_path='' as $$
  select day<=(statement_timestamp() at time zone 'America/Sao_Paulo')::date and exists(
    select from sgi.transport_assignments t where (t.org_id,t.request_id,t.vehicle_id)=(trip.org_id,trip.id,vehicle)
      and t.valid_from<=statement_timestamp()
      and sgi.trip_interval(t.valid_from,t.valid_until,trip.effective_end)
        && tstzrange(sgi.trip_midnight(day),sgi.trip_midnight(day+1),'[)'))
$$;

-- A pessoa com apenas trip.usage encontra as viagens elegíveis sem ler o pedido completo.
create function sgi.trip_options(provider uuid,person uuid,input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare company uuid; actor uuid; review boolean; manage_usage boolean;
  maximum int; cursor_id uuid; result jsonb;
begin
  if jsonb_typeof(input) is distinct from 'object' or input-array['limit','after']<>'{}'
    then raise exception 'INVALID_INPUT'; end if;
  maximum:=coalesce((input->>'limit')::int,26);
  cursor_id:=(input->>'after')::uuid;
  if maximum not between 1 and 101 then raise exception 'INVALID_INPUT'; end if;

  company:=sgi.require_session_capability(provider,person,'logistics');
  select s.account_id into strict actor from sgi.sessions s
    join sgi.session_scope(provider,person) sc on sc.context=s.id where sc.org_id=company;
  perform from sgi.groups g where g.org_id=company and g.exclusive_lead for share;
  if sgi.current_lead(company) is distinct from actor then raise exception 'ACTION_FORBIDDEN'; end if;
  review:=sgi.permission_allows(provider,person,'request.review',company);
  manage_usage:=sgi.permission_allows(provider,person,'trip.usage',company);
  if not (review or manage_usage) then raise exception 'ACTION_FORBIDDEN'; end if;

  with eligible as materialized (
    select r.id,r.departure_date,r.origin,r.destination from sgi.requests r
    where r.org_id=company and r.state='approved' and (review or exists(
      select from sgi.transport_assignments t where (t.org_id,t.request_id)=(r.org_id,r.id)
        and t.vehicle_id is not null and t.valid_from<=statement_timestamp()
        and not isempty(sgi.trip_interval(t.valid_from,t.valid_until,r.effective_end))))
  ), page as (
    select * from eligible where cursor_id is null or id>cursor_id order by id limit maximum
  )
  select jsonb_build_object('total',(select count(*) from eligible),'items',coalesce(jsonb_agg(
    jsonb_build_object('id',p.id,'departure_date',p.departure_date,'origin_label',o.name||' / '||o.uf,
      'destination_label',d.name||' / '||d.uf,'can_review',review,'can_use',manage_usage) order by p.id),'[]'))
    into result from page p join sgi.municipalities o on o.ibge_code=p.origin join sgi.municipalities d on d.ibge_code=p.destination;
  return result;
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_INPUT';
end $$;
revoke all on function sgi.trip_options(uuid,uuid,jsonb) from public,anon,authenticated,sgi_auth_broker,service_role;
grant execute on function sgi.trip_options(uuid,uuid,jsonb) to sgi_auth_broker;
