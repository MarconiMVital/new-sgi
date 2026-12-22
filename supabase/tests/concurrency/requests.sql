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
-- Uma retirada de titularidade já em curso arbitra também a tentativa de replay de decisão concluída.
create function race.repeat_review() returns jsonb language sql as $$
  select sgi.request_command(d.sid,d.subject,'requests.decide',d.target,'{"decision":"return","revision":1,"reason":"Reavaliar data"}',r.command_key)
  from race.request_decisions d join sgi.command_receipts r on r.actor_id=d.account and r.org_id=d.org and r.operation='requests.decide'
$$;
-- A conexão de Admin antiga passou por outras suítes de revogação. Abrir sessão nova e elegível.
create table race.request_admin as select c.company org,gen_random_uuid() subject,gen_random_uuid() sid,
 gen_random_uuid() employee,gen_random_uuid() account from race.context c;
insert into auth.users(id,email,email_confirmed_at) select subject,subject::text||'@sgi.example',now() from race.request_admin;
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,subject,now(),now() from race.request_admin;
insert into sgi.identities(subject) select subject from race.request_admin;
insert into sgi.employees(id,org_id,unit_id,name)
 select a.employee,a.org,u.id,'Admin do ensaio' from race.request_admin a join sgi.units u on u.org_id=a.org and u.kind='headquarters';
insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at) select account,org,employee,subject,'active',now() from race.request_admin;
insert into sgi.authority_assignments select org,account,'company_admin' from race.request_admin;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation,otp_verified_at)
 select sid::text,sid,subject,'admin',1,org,account,1,now() from race.request_admin;
begin;
select sgi.permissions_command(c.sid,c.subject,'lead.set',g.id,null,jsonb_build_object(
  'revision',g.revision,'expected_member_id',d.account,'next_member_id',null),gen_random_uuid())
 from race.request_admin c join race.request_decisions d on d.org=c.org join sgi.groups g on g.org_id=d.org and g.exclusive_lead;
select pg_temp.start_waiter('select race.repeat_review()');
commit;
select pg_temp.expect_error('ACTION_FORBIDDEN');
-- Reatribuir pelo gateway real e provar as duas ordens entre replay e revogação da sessão.
select sgi.permissions_command(c.sid,c.subject,'lead.set',g.id,null,jsonb_build_object(
  'revision',g.revision,'expected_member_id',null,'next_member_id',d.account),gen_random_uuid())
 from race.request_admin c join race.request_decisions d on d.org=c.org join sgi.groups g on g.org_id=d.org and g.exclusive_lead;
create function race.revoke_review_session() returns uuid language sql as $$
  update sgi.sessions s set revoked_at=clock_timestamp() from race.request_decisions d
    where s.provider_session_id=d.sid returning s.id
$$;
begin;
select race.repeat_review();
select pg_temp.start_waiter('select race.revoke_review_session()');
commit;
select value from dblink_get_result('waiter') as r(value uuid);
select dblink_disconnect('waiter');
-- Usar uma nova sessão após logout, sem reabrir a revogada.
update race.request_decisions set sid=gen_random_uuid();
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,subject,now(),now() from race.request_decisions;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation)
 select sid::text,sid,subject,'member',1,org,account,1 from race.request_decisions;
begin;
select race.revoke_review_session();
select pg_temp.start_waiter('select race.repeat_review()');
commit;
select pg_temp.expect_error('ACTION_FORBIDDEN');
\echo 'Retirada da titularidade e logout serializam com o replay da decisão.'
-- A reclassificação do catálogo ganha o lock antes da associação. O usuário pode escolher o projeto atualizado.
insert into sgi.projects(org_id,code,label,is_internal)
  select org,'RACE-12','Projeto antes da seleção',true from race.request_admin;
insert into sgi.memberships(org_id,account_id,group_id)
  select a.org,a.account,g.id from race.request_admin a join sgi.groups g on g.org_id=a.org and g.template_code='requester';
create function race.submit_project(rev bigint) returns jsonb language sql as $$
  select sgi.request_command(a.sid,a.subject,'requests.create',null,jsonb_build_object(
    'kind','people','origin','1100015','destination','1100015','departure_date','2026-12-21','departure_time','09:00',
    'project_ids',array[p.id],'project_revisions',jsonb_build_object(p.id,$1),'employee_ids',array[a.employee],
    'same_vehicle',true,'common_type','car','mobilized',false,'needs_lodging',false,'needs_allowance',false,'allowances','[]'::jsonb
  ),gen_random_uuid())
  from race.request_admin a join sgi.projects p on p.org_id=a.org and p.code='RACE-12'
$$;
begin;
update sgi.projects set label='Novo nome da seleção' where org_id=(select org from race.request_admin) and code='RACE-12';
select pg_temp.start_waiter('select race.submit_project(1)');
commit;
select pg_temp.expect_error('PROJECT_CHANGED');
do $$begin
  assert not exists(select from sgi.request_projects l join sgi.projects p on (p.org_id,p.id)=(l.org_id,l.project_id)
    where p.org_id=(select org from race.request_admin) and p.code='RACE-12');
  assert race.submit_project(2)->>'state'='pending';
end$$;
\echo 'A revisão do projeto mudou antes da associação; selecionar a revisão atual permite reenviar.'
