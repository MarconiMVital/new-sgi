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

-- A e B são sessões SGI independentes da mesma conta da fixture descartável.
-- Completar a cobertura da verba sintética de R$ 110 e preparar R$ 120 usados e R$ 10 devolvidos.
select sgi.allowance_command_v2(sid,subject,'allowances.supplement',allowance_id,
  '{"revision":5,"amount_cents":"4000"}',gen_random_uuid()) from race.allowance;
select race.use_allowance('{"revision":6,"used_cents":"12000","returned_cents":"1000"}',false);
create table race.return_draft as
select a.sid as session_a, gen_random_uuid() as session_b, a.org, a.account, a.subject, a.allowance_id,
  sgi.settlement_command(a.sid,a.subject,'settlements.options',null,jsonb_build_object('id',a.allowance_id),null)
    #> '{items,0}' as observed, s.usage_source_id
from race.allowance a join sgi.settlement_cost_sources s on (s.org_id,s.allowance_id)=(a.org,a.allowance_id);
insert into auth.sessions(id,user_id,created_at,updated_at)
select session_b,subject,now(),now() from race.return_draft;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation)
select b.session_b::text,b.session_b,b.subject,s.role,s.credential_version,b.org,b.account,s.generation
from race.return_draft b join sgi.sessions s on s.provider_session_id=b.session_a;
do $$begin
  assert (select session_a<>session_b and observed @> '{"authorized_cents":"15000","used_cents":"12000","returned_cents":"1000","revision":7}'
          from race.return_draft), 'A precisa observar os totais de partida';
end $$;
-- B mantém o lock da nova revisão enquanto A envia os R$ 20 preparados contra a anterior.
begin;
select sgi.settlement_command(session_b,subject,'settlements.record',allowance_id,
  jsonb_build_object('revision',observed->'revision','used_cents','12000','returned_cents','3000'),gen_random_uuid())
from race.return_draft;
select pg_temp.start_waiter($q$
  select sgi.settlement_command(session_a,subject,'settlements.record',allowance_id,
    jsonb_build_object('revision',observed->'revision','used_cents','12000','returned_cents','2000','return_note','Rascunho da sessão A'),
    gen_random_uuid()) from race.return_draft
$q$);
commit;
select pg_temp.expect_error('STALE_REVISION');
do $$declare d race.return_draft; latest jsonb;
begin
  select * into strict d from race.return_draft;
  latest:=sgi.settlement_command(d.session_a,d.subject,'settlements.options',null,jsonb_build_object('id',d.allowance_id),null)#>'{items,0}';
  assert latest @> '{"authorized_cents":"15000","used_cents":"12000","returned_cents":"3000","revision":8}',
    'A deve reler R$ 30 e saldo zero após o conflito';
  assert (select count(*)=1 from sgi.allowance_settlements where allowance_id=d.allowance_id and revision>7);
  assert not exists(select from sgi.allowance_settlements where allowance_id=d.allowance_id and return_note='Rascunho da sessão A');
  assert (select usage_source_id=d.usage_source_id and used_cents=12000 from sgi.settlement_cost_sources where allowance_id=d.allowance_id);
end $$;
\echo 'Duas sessões SGI: B gravou 30, A recebeu conflito ao gravar 20 e releu 30, saldo zero e custo único de 120.'
