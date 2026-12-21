-- O runner abre a transação com a mesma fixture de duas empresas que a SPEC 12.
create function pg_temp.trip_as(who text, op text, target uuid, body jsonb, key uuid default null, tenant text default 'X')
returns jsonb language sql as $$
  select sgi.trip_command(sid,subject,'trips.'||op,target,body,key)
  from request_users where label=who and n=tenant
$$;

create function pg_temp.deny_trip(who text, op text, target uuid, body jsonb, key uuid, expected text[], tenant text default 'X')
returns void language plpgsql as $$
begin
  begin
    perform pg_temp.trip_as(who,op,target,body,key,tenant);
  exception when raise_exception then
    if sqlerrm=any(expected) then return; end if;
    raise;
  end;
  raise exception 'O comando % deveria ter sido recusado com %',op,expected;
end $$;

create function pg_temp.direct_trip(transport_code text, fleet_id uuid, departure date, forecast date, tenant text default 'X')
returns uuid language sql as $$
  select (pg_temp.request_as('lead','requests.create',null,pg_temp.people_form(tenant) || jsonb_build_object(
    'departure_date',departure,'return_date',forecast,'assignments',jsonb_build_array(jsonb_strip_nulls(
      jsonb_build_object('stage','common','transport',transport_code,'vehicle_id',fleet_id))),
    'reviewed_allowances',jsonb_build_array(jsonb_build_object('employee_id',t.traveler,'reviewed_cents','10000'))
  ),gen_random_uuid(),tenant)->>'id')::uuid from request_tenants t where t.n=tenant
$$;

create function pg_temp.daily_usage(rev int, vehicle uuid, day date, project uuid, km text)
returns jsonb language sql as $$
  select jsonb_build_object('revision',rev,'vehicle_id',vehicle,'day',day,
    'entries',jsonb_build_array(jsonb_build_object('project_id',project,'km',km)))
$$;

create function pg_temp.abort_trip_receipt() returns trigger language plpgsql as $$
begin
  if new.operation='trips.usage' then raise exception 'TEST_ABORT_RECEIPT'; end if;
  return new;
end $$;

-- Um titular que só lança km precisa de uma projeção mínima, mesmo sem acesso ao pedido completo.
savepoint trip_selector_cases;
do $$
declare
  t request_tenants := (select r from request_tenants r where n='X');
  y request_tenants := (select r from request_tenants r where n='Y');
  lead request_users := (select r from request_users r where n='X' and label='lead');
  manager request_users := (select r from request_users r where n='X' and label='local');
  today date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
  first_trip uuid; second_trip uuid; external_trip uuid; scheduled_trip uuid; other_tenant uuid; pending_trip uuid;
  starts_today timestamptz; options jsonb; detail jsonb; first_id uuid; second_id uuid; expected uuid[];
begin
  assert not has_function_privilege('authenticated','sgi.trip_options(uuid,uuid,jsonb)','EXECUTE');
  assert has_function_privilege('sgi_auth_login','sgi.trip_options(uuid,uuid,jsonb)','EXECUTE');
  first_trip:=pg_temp.direct_trip('company_vehicle',t.vehicle,today-3,today-2);
  second_trip:=pg_temp.direct_trip('company_vehicle',t.vehicle,today-1,today+1);
  external_trip:=pg_temp.direct_trip('rental',null,today-1,null);
  scheduled_trip:=pg_temp.direct_trip('company_vehicle',t.vehicle,today,today);
  other_tenant:=pg_temp.direct_trip('company_vehicle',y.vehicle,today-1,null,'Y');
  pending_trip:=(pg_temp.request_as('requester','requests.create',null,pg_temp.people_form(),gen_random_uuid())->>'id')::uuid;

  -- Dentro do mesmo dia civil, avançar somente o início da fixture até um instante ainda futuro.
  starts_today:=statement_timestamp() + (sgi.trip_midnight(today+1)-statement_timestamp())/2;
  update sgi.requests set departure_time=(starts_today at time zone 'America/Sao_Paulo')::time where id=scheduled_trip;
  update sgi.transport_assignments set valid_from=starts_today where request_id=scheduled_trip;
  perform pg_temp.deny_trip('lead','usage',scheduled_trip,pg_temp.daily_usage(1,t.vehicle,today,t.project,'1'),
    gen_random_uuid(),array['VALIDATION_FAILED']);
  assert not exists(select from sgi.usage_entries where request_id=scheduled_trip);
  perform pg_temp.trip_as('lead','usage',second_trip,pg_temp.daily_usage(1,t.vehicle,today,t.project,'1'),gen_random_uuid());

  options:=sgi.trip_options(lead.sid,lead.subject,'{}');
  assert options->>'total'='4' and jsonb_array_length(options->'items')=4;
  assert not exists(select from jsonb_array_elements(options->'items') i where (i->>'id')::uuid in (other_tenant,pending_trip));
  assert exists(select from jsonb_array_elements(options->'items') i where (i->>'id')::uuid=scheduled_trip
    and i->>'can_review'='true' and i->>'can_use'='false');
  assert exists(select from jsonb_array_elements(options->'items') i where (i->>'id')::uuid=external_trip and i->>'can_use'='false');
  detail:=pg_temp.trip_as('lead','get',scheduled_trip,'{}');
  assert detail->>'can_review'='true' and detail->>'can_use'='false';
  detail:=pg_temp.trip_as('lead','get',second_trip,'{}');
  assert detail->>'can_review'='true' and detail->>'can_use'='true';
  begin
    perform sgi.trip_options(manager.sid,manager.subject,'{}');
    raise exception 'A gerência local recebeu a fila de operação';
  exception when raise_exception then if sqlerrm<>'ACTION_FORBIDDEN' then raise; end if; end;

  update sgi.grants set revoked_at=clock_timestamp()
    where org_id=t.org and permission_code in ('request.review','request.read') and revoked_at is null;
  perform pg_temp.deny_trip('lead','get',external_trip,'{}',null,array['NOT_FOUND']);
  perform pg_temp.deny_trip('lead','get',scheduled_trip,'{}',null,array['NOT_FOUND']);
  perform pg_temp.deny_trip('lead','get',other_tenant,'{}',null,array['NOT_FOUND']);
  perform pg_temp.deny_trip('lead','usage',scheduled_trip,pg_temp.daily_usage(99,t.vehicle,today,t.project,'5'),
    gen_random_uuid(),array['NOT_FOUND']);
  perform pg_temp.deny_trip('lead','usage',external_trip,pg_temp.daily_usage(1,t.vehicle,today,t.project,'5'),
    gen_random_uuid(),array['NOT_FOUND']);
  detail:=pg_temp.trip_as('lead','get',first_trip,'{}');
  assert detail->>'can_use'='true' and detail->>'can_review'='false';
  expected:=array(select id from unnest(array[first_trip,second_trip]) as eligible(id) order by id);
  options:=sgi.trip_options(lead.sid,lead.subject,'{"limit":1}');
  first_id:=(options#>>'{items,0,id}')::uuid;
  assert options->>'total'='2' and jsonb_array_length(options->'items')=1 and first_id=expected[1];
  assert (options#>'{items,0}')-array['id','origin_label','destination_label','departure_date','can_use','can_review']='{}'::jsonb;
  assert options#>>'{items,0,can_use}'='true' and options#>>'{items,0,can_review}'='false';
  assert options#>>'{items,0,origin_label}' is not null and options#>>'{items,0,destination_label}' is not null;
  options:=sgi.trip_options(lead.sid,lead.subject,jsonb_build_object('limit',1,'after',first_id));
  second_id:=(options#>>'{items,0,id}')::uuid;
  assert options->>'total'='2' and jsonb_array_length(options->'items')=1 and second_id=expected[2];
  options:=sgi.trip_options(lead.sid,lead.subject,jsonb_build_object('limit',1,'after',second_id));
  assert options->>'total'='2' and options->'items'='[]'::jsonb;
  update sgi.grants set revoked_at=clock_timestamp()
    where org_id=t.org and permission_code='trip.usage' and revoked_at is null;
  begin
    perform sgi.trip_options(lead.sid,lead.subject,'{}');
    raise exception 'O titular sem concessões recebeu a fila';
  exception when raise_exception then if sqlerrm<>'ACTION_FORBIDDEN' then raise; end if; end;
end $$;
rollback to savepoint trip_selector_cases;

do $$
declare
  t request_tenants := (select r from request_tenants r where n='X');
  y request_tenants := (select r from request_tenants r where n='Y');
  lead request_users := (select u from request_users u where n='X' and label='lead');
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  vehicle_b uuid := gen_random_uuid();
  other_project uuid := gen_random_uuid();
  trip uuid; trip2 uuid; assignment uuid; allowance uuid; prior_event jsonb; prior_money jsonb;
  payload jsonb; key uuid; outcome jsonb; before_usage jsonb; detail jsonb; r text;
  notices_before bigint; split_time timestamptz;
  travel_day date := today-2;
begin
  assert not has_table_privilege('authenticated','sgi.usage_entries','SELECT');
  assert not has_table_privilege('sgi_auth_broker','sgi.usage_entries','UPDATE');
  assert not has_table_privilege('anon','sgi.trip_events','SELECT');
  assert (select bool_and(relrowsecurity) from pg_class where oid in ('sgi.usage_entries'::regclass,'sgi.trip_events'::regclass));
  assert has_function_privilege('sgi_auth_login','sgi.trip_command(uuid,uuid,text,uuid,jsonb,uuid)','EXECUTE');
  assert not has_function_privilege('authenticated','sgi.trip_command(uuid,uuid,text,uuid,jsonb,uuid)','EXECUTE');
  assert sgi.module_work_status(t.org,'trip')='clear';

  insert into sgi.vehicles(id,org_id,unit_id,plate,make,model,ownership,ownership_label)
    values(vehicle_b,t.org,t.branch,'SGI2B02','Veículo','Substituto','owned','Próprio');
  insert into sgi.projects(id,org_id,code,label,is_internal) values(other_project,t.org,'T13','Projeto fora da viagem',true);
  update sgi.vehicles set vehicle_type='bus',vehicle_type_label='Ônibus',ownership='rented',ownership_label='Alugado' where id=t.vehicle;

  -- A39. O tipo Ônibus e a propriedade Alugado coexistem com o transporte escolhido na aprovação.
  foreach r in array array['rental','bus','requester_vehicle'] loop
    trip:=pg_temp.direct_trip(r,null,today-8,today-7);
    assert (select transport=r and vehicle_id is null from sgi.transport_assignments where request_id=trip);
    -- O leitor legado aceita somente escolhas com placa. O novo detalhe preserva a escolha externa e sua fotografia.
    assert pg_temp.request_as('lead','requests.get',trip,'{}')->'assignments'='[]'::jsonb;
    detail:=sgi.request_detail_v2(lead.sid,lead.subject,trip);
    assert detail#>>'{assignments,0,transport}'=r and detail#>>'{events,0,snapshot,assignments,0,transport}'=r;
    assert (select count(*)=1 from sgi.request_events where request_id=trip and event='direct_created');
    assert (select count(*)=1 from sgi.allowances where request_id=trip and finance_state='awaiting_finance');
    trip:=(pg_temp.request_as('requester','requests.create',null,pg_temp.people_form()||
      jsonb_build_object('departure_date',today-8,'return_date',today-7),gen_random_uuid())->>'id')::uuid;
    select id into strict allowance from sgi.allowances where request_id=trip;
    payload:=jsonb_build_object('revision',1,'decision','approve','assignments',
      jsonb_build_array(jsonb_build_object('stage','common','transport',r)),
      'reviewed_allowances',jsonb_build_array(jsonb_build_object('allowance_id',allowance,'reviewed_cents','10000')));
    perform pg_temp.request_as('lead','requests.decide',trip,payload,gen_random_uuid());
    assert (select transport=r and vehicle_id is null from sgi.transport_assignments where request_id=trip);
  end loop;
  trip:=(pg_temp.request_as('requester','requests.create',null,
    pg_temp.people_form()||jsonb_build_object('departure_date',travel_day,'return_date',today+1),gen_random_uuid())->>'id')::uuid;
  select id into strict allowance from sgi.allowances where request_id=trip;
  payload:=jsonb_build_object('revision',1,'decision','approve',
    'assignments',jsonb_build_array(jsonb_build_object('stage','common','transport','company_vehicle','vehicle_id',t.vehicle)),
    'reviewed_allowances',jsonb_build_array(jsonb_build_object('allowance_id',allowance,'reviewed_cents','10000')));
  perform pg_temp.request_as('lead','requests.decide',trip,payload,gen_random_uuid());
  assert sgi.module_work_status(t.org,'trip')='blocked';
  select id into strict assignment from sgi.transport_assignments where request_id=trip and transport='company_vehicle' and vehicle_id=t.vehicle;
  assert (select (vehicle_type,ownership)=('bus','rented') from sgi.vehicles where id=t.vehicle);
  select to_jsonb(e) into strict prior_event from sgi.request_events e where request_id=trip and event='approved';
  select to_jsonb(a) into strict prior_money from sgi.allowances a where id=allowance;
  assert sgi.request_detail_v2(lead.sid,lead.subject,trip)->'assignments'=pg_temp.request_as('lead','requests.get',trip,'{}')->'assignments';
  select count(*) into notices_before from sgi.deliveries where org_id=t.org;
  assert pg_temp.trip_as('lead','get',trip,'{}')->>'revision'='2';
  detail:=pg_temp.trip_as('requester','get',trip,'{}');
  assert detail->>'id'=trip::text and detail->>'can_use'='false' and detail->>'can_review'='false';

  -- Troca retroativa durante a viagem. A e B cobrem parte do mesmo dia.
  split_time:=(travel_day+time '12:15') at time zone 'America/Sao_Paulo';
  payload:=jsonb_build_object('revision',2,'assignment_id',assignment,'vehicle_id',vehicle_b,'effective_at',split_time,'reason','Retorno da oficina');
  key:=gen_random_uuid();
  foreach r in array array['assignment_id','reason','effective_at'] loop
    perform pg_temp.deny_trip('lead','replace',trip,payload-r,key,array['VALIDATION_FAILED','INVALID_INPUT']);
  end loop;
  perform pg_temp.deny_trip('lead','replace',trip,payload||jsonb_build_object('vehicle_id',y.vehicle),key,array['NOT_FOUND']);
  foreach r in array array['requester','local','passenger','finance'] loop
    perform pg_temp.deny_trip(r,'replace',trip,payload,key,array['ACTION_FORBIDDEN']);
  end loop;
  perform pg_temp.deny_trip('lead','replace',trip,payload,key,array['NOT_FOUND'],'Y');
  outcome:=pg_temp.trip_as('lead','replace',trip,payload,key);
  assert outcome=pg_temp.trip_as('lead','replace',trip,payload,key);
  assert outcome->>'state'='approved' and outcome->>'revision'='3';
  perform pg_temp.deny_trip('lead','replace',trip,payload||'{"reason":"Outro motivo"}',key,array['IDEMPOTENCY_CONFLICT']);
  assert (select valid_until=split_time from sgi.transport_assignments where id=assignment);
  assert (select valid_from=split_time and actor_id=lead.account and replaces_id=assignment and reason='Retorno da oficina'
    from sgi.transport_assignments where request_id=trip and vehicle_id=vehicle_b);
  assert not exists(select from sgi.usage_entries where request_id=trip);

  payload:=pg_temp.daily_usage(3,t.vehicle,travel_day,t.project,'30');
  foreach r in array array['requester','local','passenger','finance'] loop
    perform pg_temp.deny_trip(r,'usage',trip,payload,gen_random_uuid(),array['ACTION_FORBIDDEN']);
  end loop;
  perform pg_temp.deny_trip('lead','usage',trip,payload||jsonb_build_object('day',travel_day-1),gen_random_uuid(),array['VALIDATION_FAILED']);
  perform pg_temp.deny_trip('lead','usage',trip,payload||jsonb_build_object('day',today+2),gen_random_uuid(),array['VALIDATION_FAILED']);
  perform pg_temp.deny_trip('lead','usage',trip,payload||jsonb_build_object('day',travel_day+1),gen_random_uuid(),array['VALIDATION_FAILED']);
  perform pg_temp.deny_trip('lead','usage',trip,jsonb_set(payload,'{entries,0,project_id}',to_jsonb(other_project)),gen_random_uuid(),array['NOT_FOUND','VALIDATION_FAILED']);
  perform pg_temp.deny_trip('lead','usage',trip,jsonb_set(payload,'{entries,0,project_id}',to_jsonb(y.project)),gen_random_uuid(),array['NOT_FOUND','VALIDATION_FAILED']);
  perform pg_temp.deny_trip('lead','usage',trip,payload||jsonb_build_object('entries',(payload->'entries')||(payload->'entries')),gen_random_uuid(),array['VALIDATION_FAILED']);
  foreach r in array array['-1','3.1415','1000000000','NaN'] loop
    perform pg_temp.deny_trip('lead','usage',trip,jsonb_set(payload,'{entries,0,km}',to_jsonb(r)),gen_random_uuid(),array['VALIDATION_FAILED']);
  end loop;

  -- A41: corrigir A preserva exatamente o conjunto de B; o rollback não apaga km já confirmados.
  perform pg_temp.trip_as('lead','usage',trip,payload,gen_random_uuid());
  perform pg_temp.trip_as('lead','usage',trip,pg_temp.daily_usage(4,vehicle_b,travel_day,t.project,'80'),gen_random_uuid());
  assert (select km=30 from sgi.usage_entries where request_id=trip and vehicle_id=t.vehicle);
  select to_jsonb(u) into strict before_usage from sgi.usage_entries u where request_id=trip and vehicle_id=vehicle_b;
  payload:=pg_temp.daily_usage(5,t.vehicle,travel_day,t.project,'35.125');
  key:=gen_random_uuid();
  create trigger trip_rollback_test before insert on sgi.command_receipts for each row execute function pg_temp.abort_trip_receipt();
  perform pg_temp.deny_trip('lead','usage',trip,payload,key,array['TEST_ABORT_RECEIPT']);
  assert (select km=30 from sgi.usage_entries where request_id=trip and vehicle_id=t.vehicle);
  assert (select revision=5 from sgi.requests where id=trip);
  assert not exists(select from sgi.audit_events where command_key=key);
  drop trigger trip_rollback_test on sgi.command_receipts;
  outcome:=pg_temp.trip_as('lead','usage',trip,payload,key);
  assert pg_temp.trip_as('lead','usage',trip,payload,key)=outcome;
  assert (select km=35.125 from sgi.usage_entries where request_id=trip and vehicle_id=t.vehicle);
  assert (select km=80 and to_jsonb(u)=before_usage from sgi.usage_entries u where request_id=trip and vehicle_id=vehicle_b);
  perform pg_temp.deny_trip('lead','usage',trip,payload||jsonb_build_object('vehicle_id',vehicle_b),key,array['IDEMPOTENCY_CONFLICT']);

  perform pg_temp.trip_as('lead','usage',trip,pg_temp.daily_usage(6,vehicle_b,travel_day+1,t.project,'0'),gen_random_uuid());
  assert (select km=0 from sgi.usage_entries where request_id=trip and vehicle_id=vehicle_b and day=travel_day+1);
  perform pg_temp.deny_trip('lead','finish',trip,jsonb_build_object('revision',7,'final_date',travel_day),gen_random_uuid(),array['STATE_CONFLICT']);
  perform pg_temp.trip_as('lead','extend',trip,jsonb_build_object('revision',7,'extended_until',today+3),gen_random_uuid());
  assert (select return_date=today+1 and extended_until=today+3 from sgi.requests where id=trip);
  perform pg_temp.deny_trip('lead','finish',trip,jsonb_build_object('revision',7,'final_date',today-1),gen_random_uuid(),array['STALE_REVISION']);
  perform pg_temp.trip_as('lead','finish',trip,jsonb_build_object('revision',8,'final_date',today-1),gen_random_uuid());
  assert (select return_date=today+1 and final_date=today-1 and finalized_by=lead.account and finalized_at is not null and state='approved'
    from sgi.requests where id=trip);
  assert sgi.module_work_status(t.org,'trip')='clear';
  assert sgi.request_detail_v2(lead.sid,lead.subject,trip)#>>'{events,1,snapshot,assignments,0,vehicle_id}'=t.vehicle::text;
  assert (select to_jsonb(e)=prior_event from sgi.request_events e where request_id=trip and event='approved');
  assert (select to_jsonb(a)=prior_money from sgi.allowances a where id=allowance);
  assert (select count(*)=notices_before from sgi.deliveries where org_id=t.org);
  assert (select count(*)=7 from sgi.trip_events where request_id=trip);
  assert (select count(*)=7 from sgi.audit_events where target_id=trip and action like 'trips.%');

  -- A42. O mesmo veículo pode ter outro compromisso. O fim exclusivo usa a meia-noite do fuso do negócio.
  assert sgi.trip_status(split_time,today-1,((today-1)+time '23:59:59.999') at time zone 'America/Sao_Paulo')='in_progress';
  assert sgi.trip_status(split_time,today-1,today::timestamp at time zone 'America/Sao_Paulo')='ended';
  assert sgi.trip_vehicle_reserved(t.org,vehicle_b,((today-1)+time '23:59') at time zone 'America/Sao_Paulo');
  assert not sgi.trip_vehicle_reserved(t.org,vehicle_b,today::timestamp at time zone 'America/Sao_Paulo');
  trip2:=pg_temp.direct_trip('company_vehicle',vehicle_b,today+2,null);
  assert sgi.trip_vehicle_reserved(t.org,vehicle_b,today::timestamp at time zone 'America/Sao_Paulo');
  assert sgi.module_work_status(t.org,'trip')='blocked';
  assert sgi.module_work_status(y.org,'trip')='clear';
  select id into strict assignment from sgi.transport_assignments where request_id=trip2;
  payload:=jsonb_build_object('revision',1,'assignment_id',assignment,'vehicle_id',t.vehicle,'effective_at',now(),'reason','Troca antes da saída');
  perform pg_temp.trip_as('lead','replace',trip2,payload,gen_random_uuid());
  assert (select valid_until=valid_from from sgi.transport_assignments where id=assignment);
  assert (select count(*)=2 from sgi.transport_assignments where request_id=trip2);
  assert not exists(select from sgi.usage_entries where request_id=trip2);
  assert not sgi.trip_vehicle_reserved(t.org,vehicle_b,now());
  perform pg_temp.deny_trip('lead','finish',trip2,jsonb_build_object('revision',2,'final_date',today+1),gen_random_uuid(),array['STATE_CONFLICT','VALIDATION_FAILED']);

  -- A49: uma extensão não pode voltar a reservar o UUID excluído após o retorno.
  trip2:=pg_temp.direct_trip('company_vehicle',vehicle_b,today-3,today-1);
  update sgi.vehicles set deleted_at=clock_timestamp(),deleted_by=lead.account,deletion_reason='Veículo desativado na fixture' where id=vehicle_b;
  perform pg_temp.deny_trip('lead','extend',trip2,jsonb_build_object('revision',1,'extended_until',today+1),gen_random_uuid(),array['STATE_CONFLICT']);
  begin
    perform pg_temp.direct_trip('company_vehicle',vehicle_b,today+1,null);
    raise exception 'A aprovação aceitou veículo excluído';
  exception when raise_exception then if sqlerrm<>'NOT_FOUND' then raise; end if; end;

  trip2:=pg_temp.direct_trip('company_vehicle',t.vehicle,today-3,null);
  assert not ('allocation'=any(sgi.enabled_capability_codes(t.org)));
  perform pg_temp.trip_as('lead','finish',trip2,jsonb_build_object('revision',1,'final_date',today-1),gen_random_uuid());
  assert (select final_date=today-1 and return_date is null from sgi.requests where id=trip2);

  -- A17: a avaliação sem previsão alcança somente a ida; com previsão alcança os dias dos dois meses.
  assert sgi.trip_review_period('returned','2026-01-30',null)=daterange('2026-01-30','2026-01-31','[)');
  assert sgi.trip_review_period('returned','2026-01-30','2026-02-02')=daterange('2026-01-30','2026-02-03','[)');
  assert isempty(sgi.trip_review_period('approved','2026-01-30',null));

  -- A sessão e a titularidade também são conferidas antes de devolver o recibo de uso já existente.
  update sgi.memberships set revoked_at=clock_timestamp() where account_id=lead.account and exclusive_lead and revoked_at is null;
  perform pg_temp.deny_trip('lead','usage',trip,pg_temp.daily_usage(5,t.vehicle,travel_day,t.project,'35.125'),key,array['ACTION_FORBIDDEN']);
end $$;

-- Conjunto por projeto, atuação com apenas o grant de km e uma atribuição por etapa.
do $$
declare
  t request_tenants := (select x from request_tenants x where n='Y');
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  other_project uuid := gen_random_uuid(); other_vehicle uuid:=gen_random_uuid(); trip uuid; assignment uuid;
  form jsonb; stages jsonb; body jsonb;
begin
  insert into sgi.projects(id,org_id,code,label,is_internal) values(other_project,t.org,'T-2','Segundo projeto',true);
  insert into sgi.vehicles(id,org_id,unit_id,plate,ownership,ownership_label) values(other_vehicle,t.org,t.hq,'PQA4B78','owned','Próprio');
  stages:=jsonb_build_array(jsonb_build_object('transport','company_vehicle','stage','transfer','vehicle_id',t.vehicle),
    jsonb_build_object('transport','company_vehicle','stage','execution','vehicle_id',t.vehicle));
  form:=(pg_temp.people_form('Y')-'common_type') || jsonb_build_object(
    'same_vehicle',false,'transfer_type','car','execution_type','bus','departure_date',today-3,'return_date',today+1,
    'project_ids',array[t.project,other_project],'assignments',stages,
    'reviewed_allowances',jsonb_build_array(jsonb_build_object('employee_id',t.traveler,'reviewed_cents','10000')));
  begin
    perform pg_temp.request_as('lead','requests.create',null,form||jsonb_build_object('assignments',stages-0),gen_random_uuid(),'Y');
    raise exception 'A aprovação aceitou só uma etapa do par';
  exception when raise_exception then if sqlerrm<>'VALIDATION_FAILED' then raise; end if; end;
  trip:=(pg_temp.request_as('lead','requests.create',null,form,gen_random_uuid(),'Y')->>'id')::uuid;
  body:=pg_temp.daily_usage(1,t.vehicle,today-1,t.project,'10');
  body:=jsonb_set(body,'{entries}',(body->'entries')||jsonb_build_array(jsonb_build_object('project_id',other_project,'km','21')));
  perform pg_temp.trip_as('lead','usage',trip,body,gen_random_uuid(),'Y');
  assert (select count(*)=2 and sum(km)=31 from sgi.usage_entries where request_id=trip);
  select id into strict assignment from sgi.transport_assignments where request_id=trip and stage='transfer';
  body:=jsonb_build_object('revision',2,'assignment_id',assignment,'vehicle_id',other_vehicle,
     'effective_at',(today-2+time '12:00') at time zone 'America/Sao_Paulo','reason','Mudança na etapa');
  perform pg_temp.trip_as('lead','replace',trip,body,gen_random_uuid(),'Y');
  -- A primeira substituição conservou a cobertura pela outra etapa. Agora perdê-la seria inválido.
  select id into strict assignment from sgi.transport_assignments where request_id=trip and stage='execution';
  perform pg_temp.deny_trip('lead','replace',trip,body||jsonb_build_object('revision',3,'assignment_id',assignment),
    gen_random_uuid(),array['STATE_CONFLICT'],'Y');
  update sgi.grants set revoked_at=clock_timestamp() where org_id=t.org and permission_code='request.review' and revoked_at is null;
  body:=pg_temp.daily_usage(3,t.vehicle,today-1,t.project,'0');
  perform pg_temp.trip_as('lead','usage',trip,body,gen_random_uuid(),'Y');
  assert (select count(*)=1 and sum(km)=0 from sgi.usage_entries where request_id=trip);
  perform pg_temp.deny_trip('lead','extend',trip,jsonb_build_object('revision',4,'extended_until',today+2),
    gen_random_uuid(),array['ACTION_FORBIDDEN'],'Y');
end $$;
rollback;
