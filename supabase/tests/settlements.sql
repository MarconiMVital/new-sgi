-- Concessões independentes e tenant alternativo. Todas as operações de negócio passam pelos gateways reais.
insert into sgi.groups(org_id,name) select org,name from request_tenants cross join (values('Escrita'),('Leitura')) v(name);
insert into sgi.grants(org_id,group_id,permission_code,scope)
select g.org_id,g.id,case g.name when 'Leitura' then 'settlement.read' else 'settlement.write' end,'org'
from sgi.groups g join request_tenants t on g.org_id=t.org where g.name in ('Escrita','Leitura');
insert into sgi.memberships(org_id,group_id,account_id) select g.org_id,g.id,p.account from sgi.groups g
join request_users p on p.org=g.org_id where (p.label,g.name) in (('local','Escrita'),('passenger','Leitura'));

create function pg_temp.settle(who text,op text,target uuid,body jsonb,key uuid default null,tenant text default 'X')
returns jsonb language sql as $$
 select sgi.settlement_command(sid,subject,'settlements.'||op,target,body,key) from request_users where label=who and n=tenant
$$;
create function pg_temp.refuse(who text,op text,target uuid,body jsonb,key uuid,expected text,tenant text default 'X') returns void
language plpgsql as $$
declare extra text;
begin
  begin perform pg_temp.settle(who,op,target,body,key,tenant);
  exception when raise_exception then
    if sqlerrm<>expected then raise; end if;
    if expected='SUPPLEMENT_REQUIRED' then get stacked diagnostics extra=pg_exception_detail; assert extra='1000'; end if;
    return;
  end;
  raise exception 'Esperava %',expected;
end $$;
create function pg_temp.decided(amount text,choice text default 'approve') returns uuid language plpgsql as $$
declare t request_tenants:=(select x from request_tenants x where n='X'); trip uuid; line uuid; form jsonb;
begin
  form:=pg_temp.people_form()||jsonb_build_object('departure_date','2026-01-30','return_date','2026-02-02',
    'assignments',jsonb_build_array(jsonb_build_object('stage','common','transport','company_vehicle','vehicle_id',t.vehicle)),
    'reviewed_allowances',jsonb_build_array(jsonb_build_object('employee_id',t.traveler,'reviewed_cents',amount)));
  trip:=(pg_temp.request_as('lead','requests.create',null,form,gen_random_uuid())->>'id')::uuid;
  select id into strict line from sgi.allowances where request_id=trip;
  perform sgi.allowance_command_v2(sid,subject,'allowances.decide',line,jsonb_build_object('revision',1,'decision',choice,'reason','Conferido') ||
    case when choice='adjust' then jsonb_build_object('final_cents',amount) else '{}'::jsonb end, gen_random_uuid())
  from request_users where (n,label)=('X','finance');
  return line;
end $$;

do $$
declare
  t request_tenants:=(select x from request_tenants x where n='X');
  f request_users:=(select x from request_users x where (n,label)=('X','finance'));
  lead_user request_users:=(select x from request_users x where (n,label)=('X','lead'));
  line uuid:=pg_temp.decided('10000'); rejected uuid:=pg_temp.decided('10000','reject');
  key uuid:=gen_random_uuid(); body jsonb:='{"revision":2,"used_cents":"8500"}'; original jsonb; v jsonb; trip uuid; src uuid;
begin
  assert not exists(select from sgi.settlement_cost_sources where allowance_id=line);
  assert sgi.module_work_status(t.org,'settlement')='blocked';
  assert pg_temp.settle('passenger','list',null,'{"month":"2026-01","state":"pending"}')->>'total'='1';
  assert pg_temp.settle('passenger','list',null,'{"month":"2026-02"}')->>'total'='0';
  assert pg_temp.settle('passenger','list',null,'{}',null,'Y')->>'total'='0';
  v:=pg_temp.settle('local','options',null,jsonb_build_object('id',line));
  assert not v?'total' and not (v#>'{items,0}')?|array['request_id','history','department','departure_date'];
  assert v#>>'{items,0,employee_name}'='Pessoa sem conta';
  perform pg_temp.refuse('local','get',line,'{}',null,'ACTION_FORBIDDEN');
  perform pg_temp.refuse('local','list',null,'{}',null,'ACTION_FORBIDDEN');
  perform pg_temp.refuse('finance','get',line,'{}',null,'ACTION_FORBIDDEN');
  perform pg_temp.refuse('finance','record',line,body,key,'ACTION_FORBIDDEN');
  perform pg_temp.refuse('passenger','record',line,body,key,'ACTION_FORBIDDEN');
  perform pg_temp.refuse('passenger','get',line,'{}',null,'NOT_FOUND','Y');
  perform pg_temp.refuse('local','record',line,body,key,'NOT_FOUND','Y');
  perform pg_temp.refuse('local','record',rejected,body,key,'NOT_FOUND');
  perform pg_temp.refuse('local','record',line,'{"revision":2}',key,'VALIDATION_FAILED');
  perform pg_temp.refuse('local','record',line,'{"revision":2,"used_cents":"-1"}',key,'VALIDATION_FAILED');
  perform pg_temp.refuse('local','record',line,'{"revision":2,"used_cents":"11000"}',key,'SUPPLEMENT_REQUIRED');
  begin
    perform pg_temp.settle('local','record',line,body,key);
    raise exception 'falha_de_ensaio';
  exception when raise_exception then if sqlerrm<>'falha_de_ensaio' then raise; end if; end;
  assert not exists(select from sgi.allowance_settlements where allowance_id=line);
  assert not exists(select from sgi.command_receipts where command_key=key);
  assert not exists(select from sgi.audit_events where command_key=key);
  original:=pg_temp.settle('local','record',line,body,key);
  assert original->>'revision'='3' and original->>'used_cents'='8500' and original->>'returned_cents' is null;
  assert (original->>'authorized_cents')::bigint-(original->>'used_cents')::bigint=1500;
  assert sgi.module_work_status(t.org,'settlement')='clear';
  assert not exists(select from sgi.pending_allowance_months where org_id=t.org);
  assert not exists(select from sgi.audit_events where action='settlements.return' and target_id=line);
  delete from sgi.command_receipts where command_key=key;
  assert original=pg_temp.settle('local','record',line,body,key);
  perform pg_temp.refuse('local','record',line,body||'{"used_cents":"8400"}',key,'IDEMPOTENCY_CONFLICT');
  perform pg_temp.refuse('local','record',line,body,gen_random_uuid(),'STALE_REVISION');
  assert pg_temp.settle('passenger','get',line,'{}')#>>'{history,0,author_name}'='local';
  select request_id,usage_source_id into strict trip,src from sgi.settlement_cost_sources where allowance_id=line;
  assert (select used_cents=8500 and departure_date=date '2026-01-30' and project_ids=array[t.project] from sgi.settlement_cost_sources where allowance_id=line);
  assert sgi.request_detail_v4(lead_user.sid,lead_user.subject,trip)->>'finance_state'='recorded_settlement';
  assert sgi.request_detail_v4(lead_user.sid,lead_user.subject,trip)#>>'{allowances,0,settlement_state}'='recorded';
  assert sgi.request_list_v3(lead_user.sid,lead_user.subject,'{}')->>'total'='1';
  assert sgi.request_list_v4(lead_user.sid,lead_user.subject,'{"finance_state":"recorded_settlement"}')->>'total'='1';
  begin perform sgi.request_detail_v3(lead_user.sid,lead_user.subject,trip); raise exception 'Estado incompatível ignorado';
  exception when raise_exception then if sqlerrm<>'STATE_CONFLICT' then raise; end if; end;
  assert sgi.allowance_command_v2(f.sid,f.subject,'allowances.list',null,'{"category":"recorded_settlement"}',null)->>'total'='1';
  assert sgi.allowance_command(f.sid,f.subject,'allowances.list',null,'{"category":"pending_settlement"}',null)->>'total'='0';
  begin perform sgi.allowance_command(f.sid,f.subject,'allowances.supplement',line,'{"revision":3,"amount_cents":"1000"}',gen_random_uuid());
    raise exception 'Complemento incompatível gravado';
  exception when raise_exception then if sqlerrm<>'STATE_CONFLICT' then raise; end if; end;
  assert not exists(select from sgi.allowance_supplements where allowance_id=line);
  perform sgi.allowance_command_v2(f.sid,f.subject,'allowances.supplement',line,'{"revision":3,"amount_cents":"1000"}',gen_random_uuid());
  v:=pg_temp.settle('passenger','get',line,'{}');
  assert v->>'authorized_cents'='11000' and v#>>'{history,0,authorized_cents}'='10000';
  v:=pg_temp.settle('local','record',line,'{"revision":4,"used_cents":"11000"}',gen_random_uuid());
  assert v->>'used_cents'='11000' and v->>'revision'='5';
  assert (select previous_usage_source_id=src and previous_used_cents=8500 and used_cents=11000 from sgi.settlement_usage_corrections where allowance_id=line);
  update sgi.grants set revoked_at=clock_timestamp() where org_id=t.org and permission_code='settlement.write';
  perform pg_temp.refuse('local','record',line,body,key,'ACTION_FORBIDDEN');
end $$;
update sgi.grants set revoked_at=null where org_id=(select org from request_tenants where n='X') and permission_code='settlement.write';
do $$
declare
  line uuid:=pg_temp.decided('15000','adjust'); zero_line uuid:=pg_temp.decided('10000');
  v jsonb; src uuid; key uuid:=gen_random_uuid(); h jsonb;
begin
  v:=pg_temp.settle('local','record',zero_line,'{"revision":2,"used_cents":"0"}',gen_random_uuid());
  assert v->>'used_cents'='0' and v->>'authorized_cents'='10000' and v->>'returned_cents' is null;
  v:=pg_temp.settle('local','record',line,'{"revision":2,"used_cents":"12000","returned_cents":"1000","return_note":"Recibo externo"}',key);
  assert v->>'revision'='3' and (v->>'authorized_cents')::bigint-(v->>'used_cents')::bigint-(v->>'returned_cents')::bigint=2000;
  select usage_source_id into strict src from sgi.settlement_cost_sources where allowance_id=line;
  v:=pg_temp.settle('local','record',line,'{"revision":3,"used_cents":"12000"}',gen_random_uuid());
  assert v->>'revision'='3' and v->>'returned_cents'='1000';
  v:=pg_temp.settle('local','record',line,'{"revision":3,"used_cents":"12000","returned_cents":"1000"}',gen_random_uuid());
  assert v->>'revision'='3' and v->>'returned_cents'='1000';
  v:=pg_temp.settle('local','record',line,'{"revision":3,"used_cents":"12000","returned_cents":"3000"}',gen_random_uuid());
  assert v->>'revision'='4' and (v->>'authorized_cents')::bigint-(v->>'used_cents')::bigint-(v->>'returned_cents')::bigint=0;
  assert (select usage_source_id=src and used_cents=12000 from sgi.settlement_cost_sources where allowance_id=line);
  perform pg_temp.refuse('local','record',line,'{"revision":4,"used_cents":"13000"}',gen_random_uuid(),'VALIDATION_FAILED');
  h:=pg_temp.settle('passenger','get',line,'{}')->'history';
  assert jsonb_array_length(h)=2 and h#>>'{0,previous_id}'=h#>>'{1,id}' and h#>>'{1,return_note}'='Recibo externo';
  assert not exists(select from sgi.settlement_usage_corrections where allowance_id=line);
  assert (select count(*)=2 from sgi.audit_events where target_id=line and action='settlements.return');
  assert (select count(*)=1 from sgi.audit_events where target_id=line and action='settlements.use');
  -- Expirar o cache de comandos não afeta registros financeiros, auditoria e autoria do fato original.
  delete from sgi.command_receipts where command_key=key;
  assert pg_temp.settle('local','record',line,'{"revision":2,"used_cents":"12000","returned_cents":"1000","return_note":"Recibo externo"}',key)->>'revision'='3';
  assert exists(select from sgi.allowance_events where allowance_id=line);
  assert exists(select from sgi.audit_events where command_key=key);
  assert not has_table_privilege('sgi_auth_broker','sgi.allowance_settlements','SELECT');
  assert not has_table_privilege('authenticated','sgi.settlement_cost_sources','SELECT');
  assert not has_function_privilege('anon','sgi.settlement_command(uuid,uuid,text,uuid,jsonb,uuid)','EXECUTE');
  assert (select relrowsecurity from pg_class where oid='sgi.allowance_settlements'::regclass);
end $$;
-- A34 integrado: a mesma solicitação percorre as duas frentes com o Rateio desativado.
-- Fixar o relógio de registro em fevereiro só nesta transação de teste da A16.
alter table sgi.allowance_settlements alter column recorded_at set default timestamptz '2026-02-02 12:00:00-03';
do $$
declare company request_tenants:=(select t from request_tenants t where n='X');
  evaluator request_users:=(select u from request_users u where (n,label)=('X','finance'));
  lead_user request_users:=(select u from request_users u where (n,label)=('X','lead'));
  trip uuid; line uuid; review jsonb; settlement jsonb; notice_count bigint; audit_count bigint;
begin
  assert not exists(select from sgi.accounts where org_id=company.org and employee_id=company.traveler);
  assert not ('allocation'=any(sgi.enabled_capability_codes(company.org)));
  trip:=(pg_temp.request_as('requester','requests.create',null,pg_temp.people_form()||
    '{"departure_date":"2026-01-30","return_date":null}',gen_random_uuid())->>'id')::uuid;
  select id into strict line from sgi.allowances where request_id=trip and employee_id=company.traveler;
  review:=jsonb_build_object('decision','approve','revision',1,'assignments',jsonb_build_array(
    jsonb_build_object('stage','common','transport','company_vehicle','vehicle_id',company.vehicle)),
    'reviewed_allowances',jsonb_build_array(jsonb_build_object('allowance_id',line,'reviewed_cents','10000')));
  perform pg_temp.request_as('lead','requests.decide',trip,review,gen_random_uuid());
  assert exists(select from sgi.transport_assignments where request_id=trip and vehicle_id=company.vehicle);
  assert (select state='approved' from sgi.requests where id=trip);
  assert (select finance_state='awaiting_finance' and settlement_state='not_required' from sgi.allowances where id=line);
  perform pg_temp.refuse('local','record',line,'{"revision":1,"used_cents":"8500"}',gen_random_uuid(),'NOT_FOUND');
  perform sgi.allowance_command_v2(evaluator.sid,evaluator.subject,'allowances.decide',line,'{"revision":1,"decision":"approve"}',gen_random_uuid());
  select count(*) into notice_count from sgi.deliveries where org_id=company.org;
  settlement:=pg_temp.settle('local','record',line,'{"revision":2,"used_cents":"8500"}',gen_random_uuid());
  assert settlement->>'authorized_cents'='10000' and settlement->>'used_cents'='8500' and settlement->>'returned_cents' is null;
  assert (select (recorded_at at time zone 'America/Sao_Paulo')::date=date '2026-02-02' from sgi.allowance_settlements where allowance_id=line);
  -- A janela técnica vence sem alcançar a decisão nem a auditoria financeira vinculada.
  select count(*) into strict audit_count from sgi.audit_events where org_id=company.org;
  perform sgi.purge_expired_logs(clock_timestamp()+interval '1 year');
  assert (select count(*)=audit_count from sgi.audit_events where org_id=company.org);
  assert (select count(*)=1 and min(used_cents)=8500 and min(departure_date)=date '2026-01-30' from sgi.settlement_cost_sources where allowance_id=line);
  perform sgi.trip_command(lead_user.sid,lead_user.subject,'trips.finish',trip,'{"revision":2,"final_date":"2026-02-02"}',gen_random_uuid());
  assert (select final_date=date '2026-02-02' from sgi.requests where id=trip);
  assert not exists(select from sgi.pending_allowance_months where org_id=company.org);
  assert (select count(*)=notice_count from sgi.deliveries where org_id=company.org);
end $$;
rollback;
