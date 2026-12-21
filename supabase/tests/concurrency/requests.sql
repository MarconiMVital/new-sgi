-- A mesma revisão é disputada por duas intenções do titular em duas sessões do PostgreSQL.
select pgmq.create('sgi_request_notices');
create table race.request_decisions as select distinct c.company as org,gen_random_uuid() as subject,
  gen_random_uuid() as account,gen_random_uuid() as emp,gen_random_uuid() as sid,null::uuid as target
 from race.context c;
insert into auth.users(id,email,email_confirmed_at) select subject,subject::text||'@sgi.example',now() from race.request_decisions;
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,subject,now(),now() from race.request_decisions;
insert into sgi.identities(subject) select subject from race.request_decisions;
insert into sgi.employees(id,org_id,unit_id,name)
 select a.emp,a.org,u.id,'Decisor' from race.request_decisions a join sgi.units u on u.org_id=a.org and u.kind='headquarters';
insert into sgi.accounts(id,org_id,subject,employee_id,state,verified_at)
 select account,org,subject,emp,'active',now() from race.request_decisions;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation)
 select sid::text,sid,subject,'member',1,org,account,1 from race.request_decisions;
update sgi.memberships m set revoked_at=clock_timestamp() where m.org_id=(select org from race.request_decisions)
  and m.exclusive_lead and m.revoked_at is null;
insert into sgi.memberships(org_id,account_id,group_id,exclusive_lead) select d.org,d.account,g.id,true from race.request_decisions d
  join sgi.groups g on g.org_id=d.org and g.exclusive_lead;
insert into sgi.activations(org_id,capability_id,enabled)
 select d.org,c.id,true from race.request_decisions d cross join sgi.capabilities c
 where c.code in ('logistics','vehicle_registry','hr','employee_directory','finance','logistics_expenses')
 on conflict(org_id,capability_id) do update set enabled=true;
-- Reabrir somente a fixture do primeiro ensaio: as duas decisões abaixo passam pelo gateway real.
update sgi.requests set state='pending' where org_id=(select org from race.request_decisions);
update race.request_decisions set target=(select id from sgi.requests where org_id=(select org from race.request_decisions) limit 1);
create function race.review(decision text) returns jsonb language sql as $$
 select sgi.request_command(sid,subject,'requests.decide',target,jsonb_build_object('decision',$1,'revision',1,'reason','Reavaliar data'),
   gen_random_uuid()) from race.request_decisions
$$;
begin;
select race.review('return');
select pg_temp.start_waiter($q$select race.review('reject')$q$);
commit;
select pg_temp.expect_error('STALE_REVISION');
do $$begin
  assert (select count(*)=1 from sgi.request_events where event in ('returned','rejected') and request_id=(select target from race.request_decisions));
  assert (select count(*)=2 from sgi.deliveries d join sgi.request_events e on e.id=d.request_event_id where e.request_id=(select target from race.request_decisions));
end$$;
\echo 'A revisão concorrente do pedido gerou uma decisão e os dois canais de devolução.'
