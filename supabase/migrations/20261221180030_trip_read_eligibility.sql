-- A entrada direta por UUID e a consulta paginada aplicam a mesma regra ao direito de lançar km.
create or replace function sgi.trip_usage_eligible(trip sgi.requests) returns boolean
language sql stable security invoker set search_path='' as $$
  select trip.state='approved' and exists(select from sgi.transport_assignments t
    where (t.org_id,t.request_id)=(trip.org_id,trip.id) and t.vehicle_id is not null
      and t.valid_from<=statement_timestamp()
      and not isempty(sgi.trip_interval(t.valid_from,t.valid_until,trip.effective_end)))
$$;
revoke all on function sgi.trip_usage_eligible(sgi.requests) from public,anon,authenticated,sgi_auth_broker,service_role;

create or replace function sgi.trip_options(provider uuid,person uuid,input jsonb) returns jsonb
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

  with candidates as materialized (
    select r.id,r.departure_date,r.origin,r.destination,manage_usage and sgi.trip_usage_eligible(r) as can_use
      from sgi.requests r where r.org_id=company and r.state='approved'
  ), eligible as materialized (
    select * from candidates where review or can_use
  ), page as (
    select * from eligible where cursor_id is null or id>cursor_id order by id limit maximum
  )
  select jsonb_build_object('total',(select count(*) from eligible),'items',coalesce(jsonb_agg(
    jsonb_build_object('id',p.id,'departure_date',p.departure_date,'origin_label',o.name||' / '||o.uf,
      'destination_label',d.name||' / '||d.uf,'can_review',review,'can_use',p.can_use) order by p.id),'[]'))
    into result from page p join sgi.municipalities o on o.ibge_code=p.origin join sgi.municipalities d on d.ibge_code=p.destination;
  return result;
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_INPUT';
end $$;

create or replace function sgi.trip_command(provider uuid,person uuid,operation text,target uuid,input jsonb,command_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare company uuid; actor uuid; actor_label text; actor_unit uuid; trip sgi.requests; writing boolean:=operation<>'trips.get';
  lead boolean; review boolean; manage_usage boolean; read_org boolean; read_self boolean; saved sgi.command_receipts;
  fingerprint bytea; changes jsonb; result jsonb;
begin
  if operation is null or operation not in ('trips.get','trips.replace','trips.usage','trips.extend','trips.finish')
    or target is null or jsonb_typeof(input) is distinct from 'object' or writing<>(command_key is not null)
    then raise exception 'INVALID_INPUT'; end if;
  company:=sgi.require_session_capability(provider,person,'logistics');
  select s.account_id,e.name,e.unit_id into strict actor,actor_label,actor_unit from sgi.session_scope(provider,person) sc
    join sgi.sessions s on s.id=sc.context join sgi.accounts a on (a.org_id,a.id)=(s.org_id,s.account_id)
    join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    where sc.org_id=company for share of a,e;
  perform from sgi.groups g where g.org_id=company and g.exclusive_lead for share;
  lead:=sgi.current_lead(company) is not distinct from actor;
  review:=lead and sgi.permission_allows(provider,person,'request.review',company);
  manage_usage:=lead and sgi.permission_allows(provider,person,'trip.usage',company);
  if writing then
    if not (case when operation='trips.usage' then manage_usage else review end) then raise exception 'ACTION_FORBIDDEN'; end if;
    perform pg_advisory_xact_lock(hashtextextended(actor::text||operation||command_key::text,0));
    select * into trip from sgi.requests r where (r.org_id,r.id)=(company,target) for update;
    if trip.id is not null and operation='trips.usage' and not review and not sgi.trip_usage_eligible(trip) then
      raise exception 'NOT_FOUND';
    end if;
  else
    if input<>'{}' then raise exception 'INVALID_INPUT'; end if;
    read_org:=sgi.permission_allows(provider,person,'request.read',company);
    read_self:=sgi.permission_allows(provider,person,'request.read',company,actor_unit,actor);
    if not (review or manage_usage or read_self or read_org)
      then raise exception 'ACTION_FORBIDDEN'; end if;
    select * into trip from sgi.requests r where (r.org_id,r.id)=(company,target)
      and (review or read_org or (read_self and r.requester_id=actor)
        or (manage_usage and sgi.trip_usage_eligible(r))) for share;
  end if;
  if trip.id is null then raise exception 'NOT_FOUND'; end if;
  if trip.state<>'approved' then raise exception 'STATE_CONFLICT'; end if;
  if not writing then return sgi.trip_detail(trip,review,manage_usage and sgi.trip_usage_eligible(trip)); end if;

  fingerprint:=sha256(convert_to(jsonb_build_array(target,input)::text,'UTF8'));
  delete from sgi.command_receipts r where (r.org_id,r.actor_id,r.operation,r.command_key)=(company,actor,trip_command.operation,trip_command.command_key)
    and r.created_at<=clock_timestamp()-interval '24 hours';
  select * into saved from sgi.command_receipts r
    where (r.org_id,r.actor_id,r.operation,r.command_key)=(company,actor,trip_command.operation,trip_command.command_key);
  if found then
    if saved.input_digest<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    -- O recibo só expõe o estado da viagem cujo acesso acabou de ser revalidado.
    return saved.result;
  end if;
  if trip.revision is distinct from (input->>'revision')::bigint then raise exception 'STALE_REVISION'; end if;
  changes:=case operation
    when 'trips.replace' then sgi.trip_replace(trip,provider,person,actor,input)
    when 'trips.usage' then sgi.trip_put_usage(trip,input)
    else sgi.trip_change_end(trip,actor,operation,input)
  end;
  update sgi.requests set revision=revision+1,updated_at=clock_timestamp() where id=target returning revision into trip.revision;
  insert into sgi.trip_events(org_id,request_id,revision,operation,actor_id,actor_name,changes)
    values(company,target,trip.revision,operation,actor,actor_label,changes);
  insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
    values(company,actor,operation,target,trip.revision,command_key,changes);
  result:=jsonb_build_object('id',target,'revision',trip.revision,'state',trip.state);
  insert into sgi.command_receipts(org_id,actor_id,operation,command_key,input_digest,result)
    values(company,actor,operation,command_key,fingerprint,result);
  return result;
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then raise exception 'VALIDATION_FAILED';
end $$;
