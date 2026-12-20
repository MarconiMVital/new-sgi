-- Usa a empresa sintética e os helpers dblink do banco descartável.
create extension if not exists pgmq cascade;
select pgmq.create('sgi_auth_codes');
create table race.account_candidates as select gen_random_uuid() as candidate,gen_random_uuid() as second_candidate,
  gen_random_uuid() as other_account,gen_random_uuid() as other_employee,
  gen_random_uuid() as other_subject,gen_random_uuid() as other_session;
insert into sgi.employees(id,org_id,unit_id,name,department_id)
  select candidate_id,x.company,x.unit_id,'Colaborador sintético',e.department_id
  from race.context x join sgi.employees e on e.id=x.employee_id cross join race.account_candidates f,
    lateral unnest(array[f.candidate,f.second_candidate,f.other_employee]) candidate_id;
create function race.request_access(second_person boolean) returns jsonb language sql as $$
  select sgi.account_command(member_session,member_actor,'create',null,jsonb_build_object(
    'employee_id',case when second_person then f.second_candidate else f.candidate end,
    'email','nova-conta@sgi.example'),gen_random_uuid())
  from race.context cross join race.account_candidates f
$$;
begin;
select race.request_access(false);
select pg_temp.start_waiter('select race.request_access(false)');
commit;
select pg_temp.expect_error('ACCOUNT_LINKED');
delete from sgi.account_provisions where org_id=(select company from race.context);
begin;
select race.request_access(true);
select pg_temp.start_waiter('select race.request_access(false)');
commit;
select pg_temp.expect_error('ACCOUNT_LINKED');
do $$begin
 assert (select count(*)=1 from sgi.account_provisions where org_id=(select company from race.context));
end$$;

insert into auth.users(id,email,email_confirmed_at) select other_subject,other_subject::text||'@sgi.example',now() from race.account_candidates;
insert into sgi.identities(subject) select other_subject from race.account_candidates;
insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at)
  select other_account,company,other_employee,other_subject,'active',now() from race.account_candidates cross join race.context;
insert into sgi.authority_assignments(org_id,account_id,kind)
  select company,other_account,'company_admin' from race.account_candidates cross join race.context;
insert into auth.sessions(id,user_id,created_at,updated_at) select other_session,other_subject,now(),now() from race.account_candidates;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation,otp_verified_at)
  select other_session::text,other_session,other_subject,'admin',1,company,other_account,1,now() from race.account_candidates cross join race.context;
create function race.deactivate_own_account(second_admin boolean) returns jsonb language sql as $$
  select sgi.account_command(s.sid,s.subject,'update',s.account,jsonb_build_object('revision',a.revision,'login_enabled',false),gen_random_uuid())
  from race.context x cross join race.account_candidates f, lateral (
    select case when second_admin then f.other_session else x.member_session end as sid,
      case when second_admin then f.other_subject else x.member_actor end as subject,
      case when second_admin then f.other_account else x.account_id end as account
  ) s join sgi.accounts a on a.id=s.account
$$;
begin;
select race.deactivate_own_account(false);
select pg_temp.start_waiter('select race.deactivate_own_account(true)');
commit;
select pg_temp.expect_error('LAST_ADMIN');
do $$begin
  assert (select count(*)=1 from sgi.authority_assignments t join sgi.accounts a on (a.org_id,a.id)=(t.org_id,t.account_id)
    where a.org_id=(select company from race.context) and a.state='active' and a.login_enabled);
end$$;
