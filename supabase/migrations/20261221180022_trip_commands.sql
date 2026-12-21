-- Entre o pedido e o uso, a unidade de substituição é o conjunto do veículo no dia civil.
create function sgi.trip_covers_day(trip sgi.requests,vehicle uuid,day date) returns boolean
language sql stable security invoker set search_path='' as $$
  select exists(select from sgi.transport_assignments t where (t.org_id,t.request_id,t.vehicle_id)=(trip.org_id,trip.id,vehicle)
    and sgi.trip_interval(t.valid_from,t.valid_until,trip.effective_end)
      && tstzrange(sgi.trip_midnight(day),sgi.trip_midnight(day+1),'[)'))
$$;
create function sgi.trip_usage_set(trip sgi.requests,vehicle uuid,day date) returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('project_id',u.project_id,'km',u.km::text) order by u.project_id),'[]')
    from sgi.usage_entries u where (u.org_id,u.request_id,u.vehicle_id,u.day)=(trip.org_id,trip.id,vehicle,$3)
$$;
create function sgi.trip_put_usage(trip sgi.requests,input jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare vehicle uuid:=(input->>'vehicle_id')::uuid; use_day date:=(input->>'day')::date;
  rows jsonb:=input->'entries'; previous jsonb;
begin
  if input-array['revision','vehicle_id','day','entries']<>'{}' then raise exception 'INVALID_INPUT'; end if;
  if vehicle is null or coalesce(input->>'day','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or jsonb_typeof(rows) is distinct from 'array' then raise exception 'VALIDATION_FAILED'; end if;
  if use_day>(clock_timestamp() at time zone 'America/Sao_Paulo')::date
      or not sgi.trip_covers_day(trip,vehicle,use_day) then raise exception 'VALIDATION_FAILED'; end if;
  if exists(select from jsonb_array_elements(rows) row where jsonb_typeof(row)<>'object'
       or row-array['km','project_id']<>'{}' or row->>'project_id' is null
       or coalesce(row->>'km','') !~ '^(0|[1-9][0-9]{0,8})(\.[0-9]{1,3})?$')
    or jsonb_array_length(rows)<>(select count(distinct (row->>'project_id')::uuid) from jsonb_array_elements(rows) row)
    then raise exception 'VALIDATION_FAILED'; end if;
  if exists(select from jsonb_array_elements(rows) row where not exists(select from sgi.request_projects p
    where (p.org_id,p.request_id,p.project_id)=(trip.org_id,trip.id,(row->>'project_id')::uuid))) then raise exception 'NOT_FOUND'; end if;
  previous:=sgi.trip_usage_set(trip,vehicle,use_day);
  delete from sgi.usage_entries u where (u.org_id,u.request_id,u.vehicle_id,u.day)=(trip.org_id,trip.id,vehicle,use_day);
  insert into sgi.usage_entries(org_id,request_id,vehicle_id,day,project_id,km)
    select trip.org_id,trip.id,vehicle,use_day,(row->>'project_id')::uuid,(row->>'km')::numeric
      from jsonb_array_elements(rows) row;
  return jsonb_build_object('vehicle_id',vehicle,'day',use_day,'before',previous,'after',sgi.trip_usage_set(trip,vehicle,use_day));
end $$;

create function sgi.trip_replace(trip sgi.requests,provider uuid,person uuid,actor uuid,input jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare previous sgi.transport_assignments; next_vehicle uuid:=(input->>'vehicle_id')::uuid;
  instant timestamptz:=(input->>'effective_at')::timestamptz;
  departure timestamptz:=(trip.departure_date+trip.departure_time) at time zone 'America/Sao_Paulo';
  reason text:=nullif(btrim(input->>'reason'),''); boundary timestamptz; new_id uuid;
begin
  if input-array['revision','assignment_id','vehicle_id','effective_at','reason']<>'{}' then raise exception 'INVALID_INPUT'; end if;
  if jsonb_typeof(input->'reason') is distinct from 'string' or reason is null
    or next_vehicle is null or input->>'assignment_id' is null or instant is null
    or coalesce(input->>'effective_at','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
    then raise exception 'VALIDATION_FAILED'; end if;
  if instant>clock_timestamp() or instant>=sgi.trip_midnight(trip.effective_end+1)
    or clock_timestamp()>=sgi.trip_midnight(trip.effective_end+1) then raise exception 'STATE_CONFLICT'; end if;
  select * into previous from sgi.transport_assignments t
    where (t.org_id,t.request_id,t.id)=(trip.org_id,trip.id,(input->>'assignment_id')::uuid) for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  boundary:=greatest(instant,departure);
  if previous.valid_until is not null or next_vehicle=previous.vehicle_id or boundary<previous.valid_from
    or (instant<departure and instant<previous.effective_at)
    then raise exception 'STATE_CONFLICT'; end if;
  perform from sgi.vehicles v where v.org_id=trip.org_id and v.id in (previous.vehicle_id,next_vehicle) order by v.id for share;
  perform sgi.active_transport_vehicle(provider,person,next_vehicle);
  update sgi.transport_assignments set valid_until=boundary,superseded_before_use=(boundary=previous.valid_from)
    where id=previous.id;
  insert into sgi.transport_assignments(org_id,request_id,stage,transport,vehicle_id,valid_from,effective_at,replaces_id,reason,actor_id)
    values(trip.org_id,trip.id,previous.stage,'company_vehicle',next_vehicle,boundary,instant,previous.id,reason,actor)
    returning id into new_id;
  if exists(select from sgi.usage_entries u where (u.org_id,u.request_id,u.vehicle_id)=(trip.org_id,trip.id,previous.vehicle_id)
    and not sgi.trip_covers_day(trip,u.vehicle_id,u.day)) then raise exception 'STATE_CONFLICT'; end if;
  return jsonb_build_object('stage',previous.stage,'previous_assignment_id',previous.id,'assignment_id',new_id,
    'previous_vehicle_id',previous.vehicle_id,'vehicle_id',next_vehicle,'effective_at',instant,'valid_from',boundary,'reason',reason);
end $$;

-- A prévia futura fornece a mesma viagem sob trava, após validar sua própria revisão e escopo.
create function sgi.trip_change_end(trip sgi.requests,actor uuid,operation text,input jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare extending boolean:=operation='trips.extend'; field text:=case when extending then 'extended_until' else 'final_date' end;
  next_day date:=(input->>field)::date; moment timestamptz:=clock_timestamp();
  departure timestamptz:=(trip.departure_date+trip.departure_time) at time zone 'America/Sao_Paulo';
begin
  if input-array['revision',field]<>'{}' then raise exception 'INVALID_INPUT'; end if;
  if coalesce(input->>field,'') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or next_day<trip.departure_date
    then raise exception 'VALIDATION_FAILED'; end if;
  if extending then
    if trip.effective_end is null or next_day<=trip.effective_end then raise exception 'STATE_CONFLICT'; end if;
  elsif moment<departure or (trip.effective_end is not null and next_day>=trip.effective_end) then
    raise exception 'STATE_CONFLICT';
  end if;
  if exists(select from sgi.usage_entries u where (u.org_id,u.request_id)=(trip.org_id,trip.id) and u.day>next_day)
    then raise exception 'STATE_CONFLICT'; end if;
  if extending then
    -- A exclusão futura usará a mesma trava. Só os trechos que ganham tempo podem reativar uma atribuição.
    perform from sgi.vehicles v where v.org_id=trip.org_id and exists(select from sgi.transport_assignments t
      where (t.org_id,t.request_id,t.vehicle_id)=(trip.org_id,trip.id,v.id)
      and sgi.trip_interval(t.valid_from,t.valid_until,next_day)<>sgi.trip_interval(t.valid_from,t.valid_until,trip.effective_end))
      order by v.id for share;
    if exists(select from sgi.transport_assignments t join sgi.vehicles v on (v.org_id,v.id)=(t.org_id,t.vehicle_id)
      where (t.org_id,t.request_id)=(trip.org_id,trip.id) and v.deleted_at is not null
        and sgi.trip_interval(t.valid_from,t.valid_until,next_day) && tstzrange(v.deleted_at,null,'[)')
        and sgi.trip_interval(t.valid_from,t.valid_until,next_day)<>sgi.trip_interval(t.valid_from,t.valid_until,trip.effective_end))
      then raise exception 'STATE_CONFLICT'; end if;
    update sgi.requests set extended_until=next_day,final_date=null,finalized_by=null,finalized_at=null where id=trip.id;
  else
    update sgi.requests set final_date=next_day,finalized_by=actor,finalized_at=moment where id=trip.id;
  end if;
  return jsonb_build_object('return_date',trip.return_date,'previous_end',trip.effective_end,'effective_end',next_day);
end $$;
revoke all on function sgi.trip_covers_day(sgi.requests,uuid,date),sgi.trip_usage_set(sgi.requests,uuid,date),
  sgi.trip_put_usage(sgi.requests,jsonb),sgi.trip_replace(sgi.requests,uuid,uuid,uuid,jsonb),
  sgi.trip_change_end(sgi.requests,uuid,text,jsonb) from public,anon,authenticated,service_role,sgi_auth_broker;

create function sgi.trip_detail(trip sgi.requests,review boolean,manage_usage boolean) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'id',trip.id,'revision',trip.revision,'departure_date',trip.departure_date,'departure_time',to_char(trip.departure_time,'HH24:MI'),
    'return_date',trip.return_date,'extended_until',trip.extended_until,'final_date',trip.final_date,'effective_end',trip.effective_end,
    'status',sgi.trip_status((trip.departure_date+trip.departure_time) at time zone 'America/Sao_Paulo',trip.effective_end,statement_timestamp()),
    'can_review',review,'can_use',manage_usage,
    'assignments',coalesce((select jsonb_agg(jsonb_build_object(
        'id',t.id,'stage',t.stage,'transport',t.transport,'vehicle_id',t.vehicle_id,'plate',v.plate,
        'valid_from',t.valid_from,'valid_until',t.valid_until,'replaces_id',t.replaces_id,'reason',t.reason,
        'effective_at',t.effective_at,'actor_name',e.name,'recorded_at',t.recorded_at,
        'reserved',sgi.trip_vehicle_reserved(t.org_id,t.vehicle_id,statement_timestamp(),case when not review then trip.id end))
      order by t.stage,t.valid_from,t.recorded_at,t.id)
      from sgi.transport_assignments t left join sgi.vehicles v on (v.org_id,v.id)=(t.org_id,t.vehicle_id)
      join sgi.accounts a on (a.org_id,a.id)=(t.org_id,t.actor_id)
      join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
      where (t.org_id,t.request_id)=(trip.org_id,trip.id)),'[]'),
    'usage',coalesce((select jsonb_agg(jsonb_build_object('vehicle_id',u.vehicle_id,'day',u.day,'project_id',u.project_id,'km',u.km::text)
      order by u.day,u.vehicle_id,u.project_id) from sgi.usage_entries u where (u.org_id,u.request_id)=(trip.org_id,trip.id)),'[]'),
    'projects',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'code',p.code,'name',p.label,'client_name',p.client_name,'internal',p.is_internal)
      order by p.code,p.id) from sgi.request_projects rp join sgi.catalog_projects p on (p.org_id,p.id)=(rp.org_id,rp.project_id)
      where (rp.org_id,rp.request_id)=(trip.org_id,trip.id)),'[]'),
    'events',coalesce((select jsonb_agg(jsonb_build_object('revision',x.revision,'operation',x.operation,'actor_name',x.actor_name,
      'at',x.at,'changes',x.changes) order by x.revision) from sgi.trip_events x where (x.org_id,x.request_id)=(trip.org_id,trip.id)),'[]')
  )
$$;

create function sgi.trip_command(provider uuid,person uuid,operation text,target uuid,input jsonb,command_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare company uuid; actor uuid; actor_label text; actor_unit uuid; trip sgi.requests; writing boolean:=operation<>'trips.get';
  lead boolean; review boolean; manage_usage boolean; read_org boolean; saved sgi.command_receipts;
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
  else
    if input<>'{}' then raise exception 'INVALID_INPUT'; end if;
    read_org:=sgi.permission_allows(provider,person,'request.read',company);
    if not (review or manage_usage or sgi.permission_allows(provider,person,'request.read',company,actor_unit,actor))
      then raise exception 'ACTION_FORBIDDEN'; end if;
    select * into trip from sgi.requests r where (r.org_id,r.id)=(company,target)
      and (review or manage_usage or read_org or r.requester_id=actor) for share;
  end if;
  if trip.id is null then raise exception 'NOT_FOUND'; end if;
  if trip.state<>'approved' then raise exception 'STATE_CONFLICT'; end if;
  if not writing then return sgi.trip_detail(trip,review,manage_usage); end if;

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
revoke all on function sgi.trip_detail(sgi.requests,boolean,boolean),sgi.trip_command(uuid,uuid,text,uuid,jsonb,uuid)
  from public,anon,authenticated,service_role,sgi_auth_broker;
grant execute on function sgi.trip_command(uuid,uuid,text,uuid,jsonb,uuid) to sgi_auth_broker;
