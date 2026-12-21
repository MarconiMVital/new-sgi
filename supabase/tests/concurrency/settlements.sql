-- A verba produzida pela corrida de decisão/complemento está aprovada com R$ 110 de cobertura.
insert into sgi.grants(org_id,group_id,permission_code,scope)
select a.org,g.id,'settlement.write','org' from race.allowance a
join sgi.groups g on g.org_id=a.org and g.template_code='finance_evaluator';
create function race.use_allowance(input jsonb,shared_key boolean) returns jsonb language sql as $$
 select sgi.settlement_command(sid,subject,'settlements.record',allowance_id,input,case when shared_key then intent else gen_random_uuid() end)
 from race.allowance
$$;
begin;
select race.use_allowance('{"revision":3,"used_cents":"8500"}',true);
select pg_temp.start_waiter($q$select race.use_allowance('{"revision":3,"used_cents":"8500"}',true)$q$);
commit;
do $$declare replay jsonb;
begin
  select value into strict replay from dblink_get_result('waiter') as r(value jsonb);
  assert replay->>'used_cents'='8500' and replay->>'revision'='4';
end$$;
select dblink_disconnect('waiter');
begin;
select race.use_allowance('{"revision":4,"used_cents":"8500","returned_cents":"2000"}',false);
select pg_temp.start_waiter($q$select race.use_allowance('{"revision":4,"used_cents":"11000"}',false)$q$);
commit;
select pg_temp.expect_error('STALE_REVISION');
do $$begin
  assert (select count(*)=2 from sgi.allowance_settlements where allowance_id=(select allowance_id from race.allowance));
  assert not exists(select from sgi.settlement_usage_corrections where allowance_id=(select allowance_id from race.allowance));
end $$;
\echo 'Prestações concorrentes preservaram a revisão vigente, o uso real e a devolução registrada.'
