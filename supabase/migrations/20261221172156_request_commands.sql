-- Os auxiliares são privados. Somente o gateway deriva a empresa e autoriza o registro.
create function sgi.request_save_form(company uuid,actor uuid,actor_unit uuid,target uuid,body jsonb,direct boolean,resubmitting boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare
  people uuid[]; projects uuid[]; types text[]; selected_code text; city text; known int:=0;
  person_id uuid; funding jsonb:=body->'allowances'; line jsonb;
begin
  if body - array['kind','origin','destination','departure_date','departure_time','return_date','project_ids','project_revisions',
      'employee_ids','same_vehicle','mobilized','common_type','transfer_type','execution_type','needs_lodging','lodging_type',
      'needs_allowance','allowances','notes','assignments','reviewed_allowances','revision'] <> '{}' or
     (body?'revision')<>resubmitting or (not direct and body ?| array['assignments','reviewed_allowances']) then
    raise exception 'INVALID_INPUT';
  end if;
  if body->>'kind' is distinct from 'people' or jsonb_typeof(body->'employee_ids') is distinct from 'array'
    or jsonb_typeof(body->'project_ids') is distinct from 'array' or jsonb_typeof(funding) is distinct from 'array'
    or exists(select from unnest(array['same_vehicle','mobilized','needs_lodging','needs_allowance']) k where jsonb_typeof(body->k) is distinct from 'boolean')
    or coalesce(body->>'departure_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or coalesce(body->>'departure_time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or ((body->>'return_date') is not null and (body->>'return_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then
    raise exception 'VALIDATION_FAILED';
  end if;
  projects:=array(select value::uuid from jsonb_array_elements_text(body->'project_ids'));
  people:=array(select value::uuid from jsonb_array_elements_text(body->'employee_ids'));
  if cardinality(projects)=0 or cardinality(people)=0 or cardinality(people)<>(select count(distinct id) from unnest(people) id)
    or (body->>'needs_allowance')::boolean<>(jsonb_array_length(funding)>0)
    or jsonb_array_length(funding)<>(select count(distinct (f->>'employee_id')::uuid) from jsonb_array_elements(funding) f)
    then raise exception 'VALIDATION_FAILED'; end if;
  -- Mesma ordem de aquisição para entradas compartilhadas em comandos concorrentes.
  for city in select distinct c from unnest(array[body->>'origin',body->>'destination']) c order by c loop
    perform from sgi.municipalities where ibge_code=city and is_active for share;
    if not found then raise exception 'VALIDATION_FAILED'; end if;
  end loop;
  for person_id in select e.id from sgi.employees e where e.org_id=company and e.id=any(people) order by e.id for share loop
    known:=known+1;
  end loop;
  if known<>cardinality(people) then raise exception 'NOT_FOUND'; end if;
  types:=array_remove(array[body->>'common_type',body->>'transfer_type',body->>'execution_type'],null);
  for selected_code in select distinct t from unnest(types) t order by t loop
    perform from sgi.vehicle_catalog_entries e where e.org_id=company and e.kind='vehicle_type' and e.code=selected_code and e.is_active for share;
    if not found then raise exception 'VALIDATION_FAILED'; end if;
  end loop;
  perform sgi.bind_catalog_projects(company,projects,coalesce(body->'project_revisions','{}'));
  if resubmitting then
    update sgi.requests set origin=body->>'origin',destination=body->>'destination',departure_date=(body->>'departure_date')::date,
      departure_time=(body->>'departure_time')::time,return_date=(body->>'return_date')::date,notes=nullif(btrim(body->>'notes'),''),
      state='pending',revision=revision+1,updated_at=clock_timestamp() where (org_id,id)=(company,target);
  else
    insert into sgi.requests(id,org_id,requester_id,created_by,unit_id,kind,creation_mode,state,origin,destination,departure_date,departure_time,return_date,notes)
      values(target,company,actor,actor,actor_unit,'people',case when direct then 'direct' else 'submitted' end,
        case when direct then 'approved' else 'pending' end,body->>'origin',body->>'destination',(body->>'departure_date')::date,
        (body->>'departure_time')::time,(body->>'return_date')::date,nullif(btrim(body->>'notes'),''));
  end if;
  insert into sgi.request_needs(org_id,request_id,same_vehicle,mobilized,common_type,transfer_type,execution_type,needs_lodging,lodging_type,needs_allowance)
    values(company,target,(body->>'same_vehicle')::boolean,(body->>'mobilized')::boolean,body->>'common_type',body->>'transfer_type',
      body->>'execution_type',(body->>'needs_lodging')::boolean,body->>'lodging_type',(body->>'needs_allowance')::boolean)
    on conflict(org_id,request_id) do update set same_vehicle=excluded.same_vehicle,mobilized=excluded.mobilized,common_type=excluded.common_type,
      transfer_type=excluded.transfer_type,execution_type=excluded.execution_type,needs_lodging=excluded.needs_lodging,
      lodging_type=excluded.lodging_type,needs_allowance=excluded.needs_allowance;
  delete from sgi.request_projects where (org_id,request_id)=(company,target) and not project_id=any(projects);
  insert into sgi.request_projects select company,target,p from unnest(projects) p on conflict do nothing;
  delete from sgi.allowances a where (a.org_id,a.request_id)=(company,target)
    and not exists(select from jsonb_array_elements(funding) f where (f->>'employee_id')::uuid=a.employee_id);
  delete from sgi.participants where (org_id,request_id)=(company,target) and not employee_id=any(people);
  insert into sgi.participants select company,target,p from unnest(people) p on conflict do nothing;
  for line in select value from jsonb_array_elements(funding) loop
    if jsonb_typeof(line)<>'object' or line-array['employee_id','requested_cents']<>'{}'
      or not (line->>'employee_id')::uuid=any(people) or coalesce(line->>'requested_cents','') !~ '^[1-9][0-9]{0,18}$' then
      raise exception 'VALIDATION_FAILED';
    end if;
    insert into sgi.allowances(org_id,request_id,employee_id,requested_cents)
      values(company,target,(line->>'employee_id')::uuid,(line->>'requested_cents')::bigint)
      on conflict(org_id,request_id,employee_id) do update set requested_cents=excluded.requested_cents;
  end loop;
end $$;

create function sgi.request_approve(provider uuid,person uuid,company uuid,actor uuid,target uuid,body jsonb,direct boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare stages text[]; assignments jsonb:=body->'assignments'; reviews jsonb:=body->'reviewed_allowances';
  item jsonb; review_key text:=case when direct then 'employee_id' else 'allowance_id' end;
  start_at timestamptz; amount bigint; vehicle uuid;
begin
  if jsonb_typeof(assignments) is distinct from 'array' or jsonb_typeof(reviews) is distinct from 'array' then raise exception 'VALIDATION_FAILED'; end if;
  select case when n.same_vehicle then array['common'] else array['execution','transfer'] end,
    (r.departure_date+r.departure_time) at time zone 'America/Sao_Paulo' into strict stages,start_at
    from sgi.requests r join sgi.request_needs n on (n.org_id,n.request_id)=(r.org_id,r.id) where (r.org_id,r.id)=(company,target);
  if stages is distinct from array(select a->>'stage' from jsonb_array_elements(assignments) a order by 1) then raise exception 'VALIDATION_FAILED'; end if;
  for item in select value from jsonb_array_elements(assignments) order by value->>'vehicle_id' loop
    if jsonb_typeof(item)<>'object' or item-array['stage','transport','vehicle_id']<>'{}' or item->>'transport' is distinct from 'company_vehicle'
      or item->>'vehicle_id' is null then raise exception 'VALIDATION_FAILED'; end if;
    vehicle:=sgi.active_transport_vehicle(provider,person,(item->>'vehicle_id')::uuid);
    insert into sgi.transport_assignments(org_id,request_id,transport,vehicle_id,stage,valid_from,actor_id)
      values(company,target,'company_vehicle',vehicle,item->>'stage',start_at,actor);
  end loop;
  if jsonb_array_length(reviews)<>(select count(*) from sgi.allowances where (org_id,request_id)=(company,target))
    or jsonb_array_length(reviews)<>(select count(distinct (a->>review_key)::uuid) from jsonb_array_elements(reviews) a)
    then raise exception 'VALIDATION_FAILED'; end if;
  for item in select value from jsonb_array_elements(reviews) loop
    if jsonb_typeof(item)<>'object' or item-array[review_key,'reviewed_cents']<>'{}'
      or coalesce(item->>'reviewed_cents','') !~ '^[1-9][0-9]{0,18}$' then raise exception 'VALIDATION_FAILED'; end if;
    amount:=(item->>'reviewed_cents')::bigint;
    update sgi.allowances a set reviewed_cents=amount,finance_state='awaiting_finance' where (a.org_id,a.request_id)=(company,target)
      and (case when direct then a.employee_id else a.id end)=(item->>review_key)::uuid;
    if not found then raise exception 'VALIDATION_FAILED'; end if;
  end loop;
end $$;

create function sgi.request_list(company uuid,actor uuid,org_read boolean,input jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare answer jsonb;
begin
  if input-array['from','to','state','finance_state','scope','after','limit']<>'{}'
    or (input->>'scope') not in ('self','org') or (input->>'state') not in ('pending','returned','approved','rejected')
    or (input->>'finance_state') not in ('none','not_submitted','awaiting_finance')
    or (input->>'from')::date>(input->>'to')::date
    or coalesce((input->>'limit')::int,26) not between 1 and 101 then raise exception 'INVALID_INPUT'; end if;
  if input->>'scope'='org' and not org_read then raise exception 'ACTION_FORBIDDEN'; end if;
  with filtered as materialized (
    select s.* from sgi.request_summaries s where s.org_id=company
      and ((org_read and coalesce(input->>'scope','org')='org') or s.requester_id=actor)
      and (input->>'from' is null or s.departure_date>=(input->>'from')::date)
      and (input->>'to' is null or s.departure_date<=(input->>'to')::date)
      and (input->>'state' is null or s.state=input->>'state')
      and (input->>'finance_state' is null or s.finance_state=input->>'finance_state')
  ), page as (
    select * from filtered f where input->>'after' is null or f.id>(input->>'after')::uuid
    order by f.id limit coalesce((input->>'limit')::int,26)
  )
  select jsonb_build_object('total',(select count(*) from filtered),'items',
    coalesce(jsonb_agg(to_jsonb(p)-array['org_id','requester_id'] order by p.id),'[]')) into answer from page p;
  return answer;
end $$;

create function sgi.request_command(provider uuid,person uuid,operation text,target uuid,input jsonb,command_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare company uuid; actor uuid; actor_unit uuid; actor_label text; subject_request sgi.requests;
  writing boolean; org_read boolean; is_lead boolean; direct boolean:=false;
  can_review boolean; can_create boolean; can_direct boolean; saved sgi.command_receipts;
  fingerprint bytea; result jsonb; photo jsonb; event_code text; justification text;
  approved_input boolean;
begin
  if operation is null or operation not in ('requests.list','requests.get','requests.create','requests.decide','requests.resubmit')
    or jsonb_typeof(input) is distinct from 'object' then raise exception 'INVALID_INPUT'; end if;
  writing:=operation in ('requests.create','requests.decide','requests.resubmit');
  if writing<>(command_key is not null) or (target is not null)<>(operation in ('requests.get','requests.decide','requests.resubmit'))
    then raise exception 'INVALID_INPUT'; end if;
  company:=sgi.require_session_capability(provider,person,'logistics');
  select a.id,e.unit_id,e.name into strict actor,actor_unit,actor_label from sgi.accounts a
    join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    join sgi.sessions s on (s.account_id,s.org_id)=(a.id,a.org_id) join sgi.session_scope(provider,person) sc on sc.context=s.id
    where a.org_id=company for share of a,e;
  if writing then
    perform from sgi.groups g where g.org_id=company and g.exclusive_lead for share;
  end if;
  is_lead:=sgi.current_lead(company) is not distinct from actor;
  can_create:=sgi.permission_allows(provider,person,'request.create',company,actor_unit,actor);
  can_direct:=is_lead and exists(select from sgi.permission_sources(company,actor) p where (p.permission,p.scope)=('request.create','own_direct'));
  can_review:=is_lead and sgi.permission_allows(provider,person,'request.review',company);
  org_read:=sgi.permission_allows(provider,person,'request.read',company);
  if not writing and not sgi.permission_allows(provider,person,'request.read',company,actor_unit,actor) then raise exception 'ACTION_FORBIDDEN'; end if;
  if operation='requests.list' then return sgi.request_list(company,actor,org_read,input); end if;
  if operation='requests.decide' and not can_review then raise exception 'ACTION_FORBIDDEN'; end if;
  if operation in ('requests.resubmit','requests.create') and not can_create then raise exception 'ACTION_FORBIDDEN'; end if;
  if operation='requests.create' and is_lead then
    if not can_direct or not can_review then raise exception 'ACTION_FORBIDDEN'; end if;
    direct:=true;
  end if;
  if writing then
    fingerprint:=sha256(convert_to(jsonb_build_array(target,input)::text,'UTF8'));
    perform pg_advisory_xact_lock(hashtextextended(actor::text||operation||command_key::text,0));
    delete from sgi.command_receipts r where (r.org_id,r.actor_id,r.operation,r.command_key)=(company,actor,request_command.operation,request_command.command_key)
      and r.created_at<=clock_timestamp()-interval '24 hours';
    select r.* into saved from sgi.command_receipts r where (r.org_id,r.actor_id,r.operation,r.command_key)=(company,actor,request_command.operation,request_command.command_key);
  end if;
  if target is not null or saved.result is not null then
    if target is null then target:=(saved.result->>'id')::uuid; end if;
    if writing then
      select * into subject_request from sgi.requests r where (r.org_id,r.id)=(company,target) for update;
    else
      select * into subject_request from sgi.requests r where (r.org_id,r.id)=(company,target);
    end if;
    if not found then raise exception 'NOT_FOUND'; end if;
    if operation in ('requests.get','requests.resubmit','requests.create') and subject_request.requester_id<>actor
      and not (operation='requests.get' and org_read) then raise exception 'NOT_FOUND'; end if;
    if saved.result is not null then
      if not can_direct and operation='requests.create' and subject_request.creation_mode='direct' then raise exception 'ACTION_FORBIDDEN'; end if;
      if saved.input_digest<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
      return saved.result;
    end if;
  end if;
  if operation='requests.get' then
    if input<>'{}' then raise exception 'INVALID_INPUT'; end if;
    return sgi.request_snapshot(company,target)||jsonb_build_object(
      'can_correct',subject_request.state='returned' and subject_request.requester_id=actor and can_create,
      'can_review',subject_request.state='pending' and can_review,
      'events',coalesce((select jsonb_agg(jsonb_build_object('revision',ev.revision,'event',ev.event,'actor_id',ev.actor_id,'actor_name',ev.actor_name,
        'at',ev.at,'reason',ev.reason,'snapshot',ev.snapshot) order by ev.revision)
        from sgi.request_events ev where (ev.org_id,ev.request_id)=(company,target)),'[]'));
  end if;
  if operation<>'requests.create' then
    if subject_request.revision is distinct from (input->>'revision')::bigint then raise exception 'STALE_REVISION'; end if;
    if subject_request.state <> (case when operation='requests.resubmit' then 'returned' else 'pending' end) then raise exception 'STATE_CONFLICT'; end if;
  end if;
  if operation in ('requests.create','requests.resubmit') then
    target:=coalesce(target,gen_random_uuid());
    perform sgi.request_save_form(company,actor,actor_unit,target,input,direct,operation='requests.resubmit');
    event_code:=case when direct then 'direct_created' when operation='requests.create' then 'submitted' else 'resubmitted' end;
    if direct then perform sgi.request_approve(provider,person,company,actor,target,input,true); end if;
  else
    approved_input:=input->>'decision'='approve';
    if coalesce(input->>'decision','') not in ('approve','return','reject') then raise exception 'INVALID_INPUT'; end if;
    if approved_input then
      if input-array['decision','revision','assignments','reviewed_allowances']<>'{}' then raise exception 'INVALID_INPUT'; end if;
      perform sgi.request_approve(provider,person,company,actor,target,input,false);
      event_code:='approved';
    else
      if input-array['decision','revision','reason']<>'{}' then raise exception 'INVALID_INPUT'; end if;
      justification:=nullif(btrim(input->>'reason'),'');
      if justification is null or jsonb_typeof(input->'reason')<>'string' then raise exception 'VALIDATION_FAILED'; end if;
      event_code:=case when input->>'decision'='return' then 'returned' else 'rejected' end;
    end if;
    update sgi.requests set state=event_code,revision=revision+1,updated_at=clock_timestamp() where (org_id,id)=(company,target);
  end if;
  select * into strict subject_request from sgi.requests where (org_id,id)=(company,target);
  photo:=sgi.request_snapshot(company,target);
  insert into sgi.request_events(org_id,request_id,revision,event,actor_id,actor_name,reason,snapshot)
    values(company,target,subject_request.revision,event_code,actor,actor_label,justification,photo);
  insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
    values(company,actor,operation,target,subject_request.revision,command_key,jsonb_build_object('event',event_code,'request_id',target));
  result:=jsonb_build_object('id',target,'revision',subject_request.revision,'state',subject_request.state);
  insert into sgi.command_receipts(org_id,actor_id,operation,command_key,input_digest,result)
    values(company,actor,operation,command_key,fingerprint,result);
  return result;
exception when invalid_text_representation or numeric_value_out_of_range or check_violation or not_null_violation or
    foreign_key_violation or datetime_field_overflow or invalid_datetime_format or data_exception then raise exception 'VALIDATION_FAILED';
end $$;
revoke all on function sgi.request_save_form(uuid,uuid,uuid,uuid,jsonb,boolean,boolean),sgi.request_approve(uuid,uuid,uuid,uuid,uuid,jsonb,boolean),
  sgi.request_list(uuid,uuid,boolean,jsonb),sgi.request_command(uuid,uuid,text,uuid,jsonb,uuid)
  from public,anon,authenticated,sgi_auth_broker,service_role;
grant execute on function sgi.request_command(uuid,uuid,text,uuid,jsonb,uuid) to sgi_auth_broker;
