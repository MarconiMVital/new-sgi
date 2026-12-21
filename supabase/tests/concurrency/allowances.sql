-- A cópia descartável recebe somente os catálogos e DDL. Criar a fila do consumidor da 15 para testar o commit.
select pgmq.create('sgi_allowance_notices');
insert into sgi.memberships(org_id,account_id,group_id)
 select d.org,d.account,g.id from race.request_decisions d join sgi.groups g on g.org_id=d.org and g.template_code='finance_evaluator';
create table race.allowance as select d.*,gen_random_uuid() intent,null::uuid as allowance_id from race.request_decisions d;
do $$
declare d race.allowance:=(select x from race.allowance x); trip uuid; vehicle uuid:=(select t.vehicle from race.trip_dates t);
begin
  trip:=(sgi.request_command(d.sid,d.subject,'requests.create',null,jsonb_build_object(
    'kind','people','origin','1100015','destination','1100015','departure_date','2026-03-02','departure_time','09:00',
    'project_ids',array[(select id from sgi.projects where org_id=d.org and code='P12')],'employee_ids',array[d.emp],
    'same_vehicle',true,'common_type','car','mobilized',false,'needs_lodging',false,'needs_allowance',true,
    'allowances',jsonb_build_array(jsonb_build_object('employee_id',d.emp,'requested_cents','12000')),
    'assignments',jsonb_build_array(jsonb_build_object('stage','common','transport','company_vehicle','vehicle_id',vehicle)),
    'reviewed_allowances',jsonb_build_array(jsonb_build_object('employee_id',d.emp,'reviewed_cents','10000'))),
    gen_random_uuid())->>'id')::uuid;
  update race.allowance set allowance_id=(select id from sgi.allowances where request_id=trip);
end$$;
create function race.finance_cmd(op text,body jsonb,same_intent boolean) returns jsonb language sql as $$
 select sgi.allowance_command(sid,subject,'allowances.'||op,allowance_id,body,case when same_intent then intent else gen_random_uuid() end)
 from race.allowance
$$;
begin;
select race.finance_cmd('decide','{"revision":1,"decision":"approve"}',false);
select pg_temp.start_waiter($q$select race.finance_cmd('decide','{"revision":1,"decision":"reject","reason":"Conferir"}',false)$q$);
commit;
select pg_temp.expect_error('STALE_REVISION');
begin;
select race.finance_cmd('supplement','{"revision":2,"amount_cents":"1000"}',true);
select pg_temp.start_waiter($q$select race.finance_cmd('supplement','{"revision":2,"amount_cents":"1000"}',true)$q$);
commit;
do $$declare replay jsonb;
begin
  select value into strict replay from dblink_get_result('waiter') as r(value jsonb);
  assert replay->>'total_cents'='11000' and replay->>'revision'='3';
  assert (select count(*)=1 from sgi.allowance_events where allowance_id=(select allowance_id from race.allowance));
  assert (select count(*)=1 from sgi.allowance_supplements where allowance_id=(select allowance_id from race.allowance));
end$$;
select dblink_disconnect('waiter');
\echo 'A corrida da verba produziu uma decisão e o replay concorrente registrou um único complemento.'
