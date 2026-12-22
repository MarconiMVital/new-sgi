-- Empresa própria desta suíte, usando as duas conexões e o catálogo do banco descartável.
create table race.perm_company as select gen_random_uuid() org,gen_random_uuid() hq;
create table race.perm_people as select org,hq,label,gen_random_uuid() person,gen_random_uuid() account,
  gen_random_uuid() subject,gen_random_uuid() sid from race.perm_company cross join (values ('first'),('second')) p(label);
insert into sgi.companies(id,company_code,name) select org,'PERMRACE','Concorrência de permissões' from race.perm_company;
select sgi.seed_company_catalogs(org) from race.perm_company;
insert into sgi.units(id,org_id,name,kind,city) select hq,org,'Matriz','headquarters','3550308' from race.perm_company;
insert into auth.users(id,email,email_confirmed_at) select subject,subject::text||'@sgi.example',now() from race.perm_people;
insert into sgi.identities(subject) select subject from race.perm_people;
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,subject,now(),now() from race.perm_people;
insert into sgi.employees(id,org_id,unit_id,name,department_id) select p.person,p.org,p.hq,p.label,d.id
  from race.perm_people p join sgi.departments d on d.org_id=p.org and d.code='administration';
insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at) select account,org,person,subject,'active',now() from race.perm_people;
insert into sgi.authority_assignments(org_id,account_id,kind) select org,account,'company_admin' from race.perm_people;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation,otp_verified_at)
 select sid::text,sid,subject,'admin',1,org,account,1,now() from race.perm_people;
create table race.perm_expected as select g.org_id,g.id,g.revision from sgi.groups g join race.perm_company x on x.org=g.org_id where g.exclusive_lead;
create function race.assign_permission_lead(who text) returns jsonb language sql as $$
  select sgi.permissions_command(p.sid,p.subject,'lead.set',x.id,null,
    jsonb_build_object('revision',x.revision,'expected_member_id',null,'next_member_id',p.account),gen_random_uuid())
  from race.perm_people p cross join race.perm_expected x where p.label=who
$$;
begin;
select race.assign_permission_lead('first');
select pg_temp.start_waiter($work$select race.assign_permission_lead('second')$work$);
commit;
select pg_temp.expect_error('LEAD_CONFLICT');
do $$begin
  assert (select count(*)=1 from sgi.memberships m join race.perm_company x on x.org=m.org_id where m.exclusive_lead and m.revoked_at is null);
  assert (select count(*)=1 from sgi.audit_events e join race.perm_company x on x.org=e.org_id where e.action='lead.set');
end$$;
-- A outra sessão já havia lido o colaborador como não titular. A designação
-- ganha o lock primeiro: a transferência e a desativação devem reler o efeito.
insert into sgi.units(org_id,name,kind,city)
  select org,'Filial de ensaio','branch','3550308' from race.perm_company;
create function race.replace_lead(next_label text) returns jsonb language sql as $$
  select sgi.permissions_command(a.sid,a.subject,'lead.set',g.id,null,
    jsonb_build_object('revision',g.revision,'expected_member_id',sgi.current_lead(a.org),'next_member_id',p.account),gen_random_uuid())
  from race.perm_people a join race.perm_people p on p.org=a.org
    join sgi.groups g on g.org_id=a.org and g.exclusive_lead
  where a.label='first' and p.label=next_label
$$;
begin;
select race.replace_lead('second');
select pg_temp.start_waiter($work$
  select sgi.directory_command(a.sid,a.subject,'employees.update',p.person,
    jsonb_build_object('revision',e.revision,'unit_id',u.id,'expected_lead',false),gen_random_uuid())
  from race.perm_people a join race.perm_people p on p.org=a.org
    join sgi.employees e on e.id=p.person join sgi.units u on u.org_id=p.org and u.kind='branch'
  where a.label='first' and p.label='second'
$work$);
commit;
select pg_temp.expect_error('LEAD_CONFLICT');
begin;
select race.replace_lead('first');
select pg_temp.start_waiter($work$
  select sgi.account_command(a.sid,a.subject,'update',p.account,
    jsonb_build_object('revision',ac.revision,'login_enabled',false,'expected_lead',false),gen_random_uuid())
  from race.perm_people a join race.perm_people p on p.org=a.org join sgi.accounts ac on ac.id=p.account
  where a.label='second' and p.label='first'
$work$);
commit;
select pg_temp.expect_error('LEAD_CONFLICT');
do $$begin
  assert (select bool_and(ac.login_enabled and e.unit_id=p.hq) from race.perm_people p
    join sgi.accounts ac on ac.id=p.account join sgi.employees e on e.id=p.person);
  assert not exists(select from sgi.audit_events e join race.perm_company c on c.org=e.org_id where e.action='lead.vacated');
end$$;
create function race.remove_other_admin(who text) returns jsonb language sql as $$
  select sgi.permissions_command(p.sid,p.subject,'admins.remove',other.account,null,'{"revision":1}',gen_random_uuid())
  from race.perm_people p join race.perm_people other on p.org=other.org and p.account<>other.account where p.label=who
$$;
begin;
select race.remove_other_admin('first');
select pg_temp.start_waiter($work$select race.remove_other_admin('second')$work$);
commit;
select pg_temp.expect_error('ACTION_FORBIDDEN');
do $$begin
  assert (select count(*)=1 from sgi.authority_assignments a join race.perm_company c on c.org=a.org_id);
  assert (select count(*)=1 from sgi.admin_terms t join race.perm_company c on c.org=t.org_id where t.until_at is null);
  assert (select count(*)=1 from sgi.audit_events e join race.perm_company c on c.org=e.org_id where e.action='admins.remove');
end$$;
\echo 'Remoção recíproca de Admin e designações simultâneas verificadas em duas conexões.'
