-- Duas empresas da fixture da logística. Os comandos públicos são os mesmos usados pela aplicação.
create function pg_temp.finance_as(who text,op text,target uuid,body jsonb,key uuid default null,tenant text default 'X')
returns jsonb language sql as $$
 select sgi.allowance_command(sid,subject,'allowances.'||op,target,body,key) from request_users where label=who and n=tenant
$$;
create function pg_temp.finance_denied(who text,op text,target uuid,body jsonb,key uuid,expected text,tenant text default 'X')
returns void language plpgsql as $$
begin
  begin perform pg_temp.finance_as(who,op,target,body,key,tenant);
  exception when raise_exception then if sqlerrm=expected then return; end if; raise; end;
  raise exception 'Ausência da recusa esperada % em %',expected,op;
end $$;
do $$
declare t request_tenants:=(select x from request_tenants x where n='X');
  fp request_users:=(select x from request_users x where n='X' and label='finance');
  requester request_users:=(select x from request_users x where n='X' and label='requester');
  manager request_users:=(select x from request_users x where n='X' and label='local');
  form jsonb:=pg_temp.people_form(); body jsonb; trip uuid; first_id uuid; other_id uuid;
  direct_id uuid; direct_allowance uuid; no_money uuid; response jsonb; key1 uuid:=gen_random_uuid();
  key2 uuid:=gen_random_uuid(); latest_pending uuid; oldest_pending uuid; evaluation_group uuid; approval jsonb; archived jsonb;
begin
  assert not has_table_privilege('sgi_auth_login','sgi.allowance_events','SELECT');
  assert not has_table_privilege('authenticated','sgi.allowance_supplements','INSERT');
  assert not has_function_privilege('service_role','sgi.allowance_command(uuid,uuid,text,uuid,jsonb,uuid)','EXECUTE');
  form:=form||jsonb_build_object('departure_date','2026-01-30','return_date','2026-02-02','allowances',
    (form->'allowances')||jsonb_build_array(jsonb_build_object('employee_id',form#>>'{employee_ids,1}','requested_cents','5000')));
  trip:=(pg_temp.request_as('requester','requests.create',null,form,gen_random_uuid())->>'id')::uuid;
  assert pg_temp.finance_as('finance','list',null,'{}')->>'total'='0';
  select id into strict first_id from sgi.allowances where request_id=trip and employee_id=t.traveler;
  select id into strict other_id from sgi.allowances where request_id=trip and employee_id<>t.traveler;
  perform pg_temp.finance_denied('finance','get',first_id,'{}',null,'NOT_FOUND');
  approval:=jsonb_build_object('decision','approve','revision',1,'assignments',jsonb_build_array(
      jsonb_build_object('stage','common','transport','company_vehicle','vehicle_id',t.vehicle)),
    'reviewed_allowances',jsonb_build_array(jsonb_build_object('allowance_id',first_id,'reviewed_cents','10000'),
      jsonb_build_object('allowance_id',other_id,'reviewed_cents','4000')));
  perform pg_temp.request_as('lead','requests.decide',trip,approval,gen_random_uuid());
  select snapshot into strict archived from sgi.request_events where request_id=trip and event='approved';
  response:=pg_temp.finance_as('finance','list',null,'{"limit":1}');
  assert response#>>'{counts,awaiting_finance}'='2' and jsonb_array_length(response->'items')=1 and response->>'pending_cents'=case
    when date_trunc('month',statement_timestamp() at time zone 'America/Sao_Paulo')::date=date '2026-01-01' then '14000' else '0' end;
  assert (response#>>'{items,0,logistics_approved_at}')::timestamptz=(select at from sgi.request_events where request_id=trip and event='approved');
  assert (select count(*)=2 from sgi.module_open_decisions where org_id=t.org);
  perform pg_temp.finance_denied('lead','decide',first_id,'{"revision":1,"decision":"approve"}',key1,'ACTION_FORBIDDEN');
  perform pg_temp.finance_denied('requester','get',first_id,'{}',null,'ACTION_FORBIDDEN');
  perform pg_temp.finance_denied('local','list',null,'{}',null,'ACTION_FORBIDDEN');
  perform pg_temp.finance_denied('finance','get',first_id,'{}',null,'NOT_FOUND','Y');
  foreach body in array array['{"revision":1,"decision":"adjust","final_cents":"8500"}'::jsonb,
      '{"revision":1,"decision":"adjust","final_cents":"0","reason":"Conferido"}',
      '{"revision":1,"decision":"adjust","final_cents":8500,"reason":"Conferido"}',
      '{"revision":1,"decision":"reject","reason":"   "}','{"revision":1,"decision":"approve","final_cents":"1"}'] loop
    perform pg_temp.finance_denied('finance','decide',first_id,body,key1,'VALIDATION_FAILED');
  end loop;
  begin
    perform pg_temp.finance_as('finance','decide',first_id,'{"revision":1,"decision":"approve"}',key1);
    raise exception 'rollback_sintetico';
  exception when raise_exception then if sqlerrm<>'rollback_sintetico' then raise; end if; end;
  assert not exists(select from sgi.allowance_events where allowance_id=first_id);
  assert not exists(select from sgi.audit_events where target_id=first_id);
  response:=pg_temp.finance_as('finance','decide',first_id,'{"revision":1,"decision":"approve"}',key1);
  assert response->>'requested_cents'='12000' and response->>'reviewed_cents'='10000' and response->>'total_cents'='10000'
    and response->>'finance_state'='approved' and response->>'settlement_state'='pending' and response->>'departure_date'='2026-01-30';
  assert pg_temp.finance_as('finance','get',other_id,'{}')->>'finance_state'='awaiting_finance';
  response:=sgi.request_detail_v3(requester.sid,requester.subject,trip);
  assert response->>'finance_state'='mixed' and jsonb_array_length(response->'allowances')=2;
  assert sgi.request_list_v3(requester.sid,requester.subject,'{"finance_state":"pending_settlement"}')->>'total'='1';
  assert sgi.request_list_v3(requester.sid,requester.subject,'{"finance_state":"awaiting_finance"}')->>'total'='1';
  begin perform sgi.request_detail_v2(requester.sid,requester.subject,trip);
    raise exception 'Leitor legado mostrou uma decisão final como pendente';
  exception when raise_exception then if sqlerrm<>'STATE_CONFLICT' then raise; end if; end;
  assert pg_temp.request_as('requester','requests.list',null,'{"finance_state":"awaiting_finance"}')->>'total'='0';
  -- Uma verba decidida no meio da janela não elimina os pedidos vizinhos nem entra no total do cliente anterior.
  latest_pending:=(pg_temp.request_as('requester','requests.create',null,form,gen_random_uuid())->>'id')::uuid;
  oldest_pending:=(pg_temp.request_as('requester','requests.create',null,form,gen_random_uuid())->>'id')::uuid;
  update sgi.requests set created_at=case id when latest_pending then '2026-01-03'::timestamptz
    when trip then '2026-01-02'::timestamptz else '2026-01-01'::timestamptz end where id in (latest_pending,trip,oldest_pending);
  response:=pg_temp.request_as('requester','requests.list',null,'{"limit":1}');
  assert response->>'total'='2' and response#>>'{items,0,id}'=latest_pending::text;
  response:=pg_temp.request_as('requester','requests.list',null,jsonb_build_object('after',latest_pending,'limit',1));
  assert response->>'total'='2' and response#>>'{items,0,id}'=oldest_pending::text;
  response:=sgi.request_list_v3(requester.sid,requester.subject,jsonb_build_object('after',latest_pending,'limit',1));
  assert response->>'total'='3' and response#>>'{items,0,id}'=trip::text and response#>>'{items,0,finance_state}'='mixed';
  assert sgi.request_detail_v2(requester.sid,requester.subject,oldest_pending)->>'finance_state'='not_submitted';
  assert pg_temp.request_as('requester','requests.list',null,'{"finance_state":"none"}')->>'total'='0';
  assert pg_temp.request_as('passenger','requests.list',null,'{}')->>'total'='0';
  assert pg_temp.request_as('local','requests.list',null,'{}',null,'Y')->>'total'='0';
  assert (select snapshot=archived from sgi.request_events where request_id=trip and event='approved');
  body:='{"revision":2,"amount_cents":"1000"}';
  response:=pg_temp.finance_as('finance','supplement',first_id,body,key2);
  assert response->>'total_cents'='11000' and response->>'final_cents'='10000' and response->>'revision'='3';
  assert response=pg_temp.finance_as('finance','supplement',first_id,body,key2);
  delete from sgi.command_receipts where actor_id=fp.account and command_key=key2;
  assert response=pg_temp.finance_as('finance','supplement',first_id,body,key2);
  perform pg_temp.finance_denied('finance','supplement',first_id,body||'{"amount_cents":"2000"}',key2,'IDEMPOTENCY_CONFLICT');
  foreach body in array array['{"revision":3,"amount_cents":"-1"}'::jsonb,'{"revision":3,"amount_cents":"0"}',
    '{"revision":3,"amount_cents":"9223372036854775807"}'] loop
    perform pg_temp.finance_denied('finance','supplement',first_id,body,gen_random_uuid(),'VALIDATION_FAILED');
  end loop;
  response:=pg_temp.finance_as('finance','decide',other_id,'{"revision":1,"decision":"reject","reason":"Despesa já coberta"}',gen_random_uuid());
  assert response->>'finance_state'='rejected' and response->>'total_cents' is null and response->>'settlement_state'='not_required'
    and response->>'reason'='Despesa já coberta';
  perform pg_temp.finance_denied('finance','supplement',other_id,'{"revision":2,"amount_cents":"1000"}',gen_random_uuid(),'STATE_CONFLICT');
  assert not exists(select from sgi.module_open_decisions where org_id=t.org);
  assert (select state='approved' and revision=2 from sgi.requests where id=trip);
  assert (select count(*)=2 from sgi.allowance_events where request_id=trip);
  assert (select count(*)=1 from sgi.allowance_supplements where allowance_id=first_id);
  assert pg_temp.finance_as('finance','list',null,'{"category":"rejected"}')->>'total'='1';
  -- O gerente de filial com grant empresarial decide no pedido direto da matriz.
  select id into strict evaluation_group from sgi.groups where org_id=t.org and template_code='finance_evaluator';
  insert into sgi.memberships(org_id,account_id,group_id) values(t.org,manager.account,evaluation_group);
  form:=pg_temp.people_form()||jsonb_build_object('assignments',approval->'assignments','reviewed_allowances',
    jsonb_build_array(jsonb_build_object('employee_id',t.traveler,'reviewed_cents','10000')));
  direct_id:=(pg_temp.request_as('lead','requests.create',null,form,gen_random_uuid())->>'id')::uuid;
  select id into strict direct_allowance from sgi.allowances where request_id=direct_id and approval_event_id is not null;
  body:='{"revision":1,"decision":"adjust","final_cents":"8500","reason":"Período reduzido"}';
  response:=pg_temp.finance_as('local','decide',direct_allowance,body,key1);
  assert response->>'total_cents'='8500' and response->>'finance_state'='adjusted' and response->>'settlement_state'='pending';
  update sgi.memberships set revoked_at=clock_timestamp() where (org_id,account_id,group_id)=(t.org,manager.account,evaluation_group);
  perform pg_temp.finance_denied('local','decide',direct_allowance,body,key1,'ACTION_FORBIDDEN');
  form:=form||'{"needs_allowance":false,"allowances":[],"reviewed_allowances":[]}';
  no_money:=(pg_temp.request_as('lead','requests.create',null,form,gen_random_uuid())->>'id')::uuid;
  response:=pg_temp.finance_as('finance','list',null,'{"category":"none"}');
  assert response->>'total'='1' and response#>>'{items,0,id}'=no_money::text and response#>>'{items,0,employee_name}' is null;
  assert (response#>>'{items,0,logistics_approved_at}')::timestamptz=(select at from sgi.request_events where request_id=no_money and event='direct_created');
end $$;
-- A competência atual segue a data civil da saída em São Paulo, mesmo com aprovação logística no mesmo instante para os três meses.
do $$
declare t request_tenants:=(select x from request_tenants x where n='Y'); month_start date:=date_trunc('month',statement_timestamp() at time zone 'America/Sao_Paulo')::date;
  departure date; form jsonb; trip uuid; in_month uuid; line uuid; amount text; result jsonb; approved_at timestamptz;
begin
  for departure,amount in select * from (values(month_start-1,'9999'),(month_start,'1234'),((month_start+interval '1 month')::date,'8888')) examples loop
    form:=pg_temp.people_form('Y')||jsonb_build_object('departure_date',departure,'assignments',
      jsonb_build_array(jsonb_build_object('stage','common','transport','company_vehicle','vehicle_id',t.vehicle)),
      'reviewed_allowances',jsonb_build_array(jsonb_build_object('employee_id',t.traveler,'reviewed_cents',amount)));
    trip:=(pg_temp.request_as('lead','requests.create',null,form,gen_random_uuid(),'Y')->>'id')::uuid;
    if departure=month_start then in_month:=trip; end if;
  end loop;
  result:=pg_temp.finance_as('finance','list',null,'{}',null,'Y');
  assert result->>'total'='3' and result#>>'{counts,awaiting_finance}'='3' and result->>'pending_cents'='1234';
  select id into strict line from sgi.allowances where request_id=in_month;
  select at into strict approved_at from sgi.request_events where request_id=in_month and event='direct_created';
  result:=pg_temp.finance_as('finance','get',line,'{}',null,'Y');
  assert (result->>'logistics_approved_at')::timestamptz=approved_at and (result->>'departure_date')::date=month_start;
  perform pg_temp.finance_as('finance','decide',line,'{"revision":1,"decision":"approve"}',gen_random_uuid(),'Y');
  result:=pg_temp.finance_as('finance','list',null,'{}',null,'Y');
  assert result->>'total'='2' and result->>'pending_cents'='0';
end $$;
rollback;
