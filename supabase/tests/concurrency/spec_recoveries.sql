-- Ambas as disputas usam processos PostgreSQL distintos e aguardam o bloqueio real.
select pgmq.create('sgi_platform_mail');
create table race.platform_recovery as select gen_random_uuid() org,gen_random_uuid() first_admin,
  gen_random_uuid() stale_job,0::int as revision;
create table race.recovery_operators as select n,gen_random_uuid() actor,gen_random_uuid() sid from generate_series(1,2) n;
insert into auth.users(id,email,email_confirmed_at)
  select actor,actor::text||'@sgi.example',now() from race.recovery_operators
  union all select first_admin,first_admin::text||'@sgi.example',now() from race.platform_recovery;
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,actor,now(),now() from race.recovery_operators;
insert into sgi.identities(subject) select actor from race.recovery_operators;
insert into sgi.platform_principals(subject) select actor from race.recovery_operators;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,otp_verified_at)
  select sid::text,sid,actor,'platform',1,now() from race.recovery_operators;
insert into sgi.companies(id,company_code,name,provisioning_state) select org,'RECOVERY','Retomada sintética','new' from race.platform_recovery;
do $$
declare r race.platform_recovery:=(select t from race.platform_recovery t); o race.recovery_operators:=(select t from race.recovery_operators t where n=1);
begin
  perform sgi.platform_command(o.sid,o.actor,'setup',r.org,jsonb_build_object('revision',1,
    'headquarters',jsonb_build_object('name','Matriz','city','1100015'),
    'employee',jsonb_build_object('full_name','Admin sintético','email',r.first_admin::text||'@sgi.example')),gen_random_uuid());
  update race.platform_recovery set revision=(select c.revision from sgi.companies c where c.id=r.org),
    stale_job=(select p.job_id from sgi.provisioning p where p.org_id=r.org);
  update sgi.account_provisions set state='failed' where id=(select stale_job from race.platform_recovery);
end $$;
create function race.resume_admin(operator_no integer) returns jsonb language sql as $$
  select sgi.platform_command(o.sid,o.actor,'resume',r.org,jsonb_build_object('revision',r.revision),gen_random_uuid())
  from race.recovery_operators o cross join race.platform_recovery r where o.n=operator_no
$$;
begin;
select race.resume_admin(1);
select pg_temp.start_waiter('select race.resume_admin(2)');
commit;
-- O segundo operador encontra a reserva já retomada e recebe o resumo vigente.
do $$declare replay jsonb;
begin
  select value into strict replay from dblink_get_result('waiter') as result(value jsonb);
  assert replay->>'id'=(select org::text from race.platform_recovery) and replay->>'provisioning_state'='reserved';
end $$;
select dblink_disconnect('waiter');
do $$
declare r race.platform_recovery:=(select t from race.platform_recovery t); current_job uuid;
begin
  select p.job_id into strict current_job from sgi.provisioning p where p.org_id=r.org;
  assert current_job<>r.stale_job;
  assert (select count(*)=1 from sgi.account_provisions p where p.org_id=r.org and p.state='pending');
  assert (select count(*)=1 from pgmq.q_sgi_auth_codes where message->>'job'=current_job::text);
  perform public.sgi_finish_provision(r.stale_job,true);
  perform public.sgi_finish_provision(current_job,true);
  assert (select count(*)=1 from sgi.authority_assignments where org_id=r.org and kind='company_admin');
  assert (select count(*)=1 from sgi.platform_deliveries where org_id=r.org and kind='first_access');
end $$;
\echo 'Dois Superadmins disputaram a retomada. Uma tentativa nova provisionou uma conta e um primeiro acesso.'

-- O cron perdeu 08h. Duas execuções tardias tentam recuperar a mesma competência.
update sgi.employees e set department_id=(select id from sgi.departments d where d.org_id=f.org and d.is_finance),
  corporate_email=f.subject::text||'@sgi.example' from race.allowance f where (e.org_id,e.id)=(f.org,f.emp);
do $$
declare f race.allowance:=(select t from race.allowance t);
begin
 perform sgi.request_command(f.sid,f.subject,'requests.create',null,jsonb_build_object(
   'kind','people','origin','1100015','destination','1100015','departure_date','2041-12-30','departure_time','09:00',
   'project_ids',array[(select id from sgi.projects where org_id=f.org and code='P12')],'employee_ids',array[f.emp],
   'same_vehicle',true,'common_type','car','mobilized',false,'needs_lodging',false,'needs_allowance',true,
   'allowances',jsonb_build_array(jsonb_build_object('employee_id',f.emp,'requested_cents','12000')),
   'assignments','[{"stage":"common","transport":"bus"}]'::jsonb,
   'reviewed_allowances',jsonb_build_array(jsonb_build_object('employee_id',f.emp,'reviewed_cents','10000'))),gen_random_uuid());
end $$;
begin;
select sgi.enqueue_allowance_summaries('2042-01-02 11:00 America/Sao_Paulo');
select pg_temp.start_waiter($q$select sgi.enqueue_allowance_summaries('2042-01-02 11:01 America/Sao_Paulo')$q$);
commit;
do $$
declare f race.allowance:=(select t from race.allowance t); job uuid;
begin
  perform value from dblink_get_result('waiter') as result(value text);
  select id into strict job from sgi.deliveries d where (d.org_id,d.allowance_recipient_id)=(f.org,f.account)
    and d.summary_month=date '2041-12-01' and d.summary_day=date '2042-01-02';
  assert (select count(*)=1 from pgmq.q_sgi_allowance_notices where message->>'job'=job::text);
  assert (select generated>=1 and failures=0 and completed_at is not null from sgi.allowance_summary_runs where day=date '2042-01-02');
end $$;
select dblink_disconnect('waiter');
\echo 'Dois workers recuperaram o mesmo dia após as 08h, com uma entrega e uma mensagem por competência e avaliador.'
