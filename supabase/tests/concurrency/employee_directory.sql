-- Compartilha o banco descartável e os helpers de duas conexões do ensaio de módulos.
insert into sgi.authority_assignments(org_id,account_id,kind)
 select company,account_id,'company_admin' from race.context;
update race.context set member_session=gen_random_uuid();
insert into auth.sessions(id,user_id,created_at,updated_at) select member_session,member_actor,now(),now() from race.context;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation,otp_verified_at)
 select member_session::text,member_session,member_actor,'admin',1,company,account_id,1,now() from race.context;
insert into sgi.municipalities(ibge_code,name,uf,source_version) values('3550308','São Paulo','SP','Ensaio');
update sgi.units set kind='headquarters',city='3550308' from race.context x where sgi.units.id=x.unit_id;
select sgi.seed_company_catalogs(company) from race.context;
create function race.directory(operation text,target uuid,body jsonb) returns jsonb language sql as $$
 select sgi.directory_command(member_session,member_actor,operation,target,body,gen_random_uuid()) from race.context
$$;
create table race.directory_ids as select
 (race.directory('units.create',null,'{"name":"Filial","kind":"branch","city":"3550308"}')->>'id')::uuid as branch,
 (race.directory('departments.create',null,'{"name":"Suporte"}')->>'id')::uuid as department;
create function race.assign_department() returns jsonb language sql as $$
 select race.directory('employees.create',null,jsonb_build_object('full_name','Pessoa sintética','unit_id',x.unit_id,'department_id',f.department)) from race.context x,race.directory_ids f
$$;
begin;
select race.directory('departments.deactivate',department,'{"revision":1}') from race.directory_ids;
select pg_temp.start_waiter('select race.assign_department()');
commit;
select pg_temp.expect_error('STATE_CONFLICT');
do $$begin
 assert not exists(select from sgi.employees e join race.directory_ids d on d.department=e.department_id);
end$$;

-- Testa uma designação e uma transferência concorrentes com a mesma elegibilidade.
alter table race.directory_ids add column lead_group uuid;
with reserved as (insert into sgi.groups(org_id,name,protected,exclusive_lead)
 select company,'Grupo reservado',true,true from race.context returning id)
update race.directory_ids set lead_group=reserved.id from reserved;
create function race.designate_lead() returns uuid language sql as $$
 insert into sgi.memberships(org_id,group_id,account_id,exclusive_lead)
 select x.company,f.lead_group,x.account_id,true from race.context x,race.directory_ids f returning id
$$;
create function race.transfer_lead() returns jsonb language sql as $$
 select race.directory('employees.update',x.employee_id,jsonb_build_object('revision',e.revision,'unit_id',f.branch,'department_id',d.id))
 from race.context x join sgi.employees e on e.id=x.employee_id
 join sgi.departments d on d.org_id=x.company and d.code='administration' cross join race.directory_ids f
$$;
begin;
select race.designate_lead();
select pg_temp.start_waiter('select race.transfer_lead()');
commit;
do $$declare outcome text; begin
 select value into strict outcome from dblink_get_result('waiter') as r(value text);
 assert (outcome::jsonb->>'id')::uuid=(select employee_id from race.context);
 perform dblink_disconnect('waiter');
 assert exists(select from sgi.memberships where exclusive_lead and revoked_at is not null);
 assert not exists(select from sgi.memberships where exclusive_lead and revoked_at is null);
end$$;
update sgi.employees e set unit_id=x.unit_id from race.context x where e.id=x.employee_id;
begin;
select race.transfer_lead();
select pg_temp.start_waiter('select race.designate_lead()');
commit;
select pg_temp.expect_error('STATE_CONFLICT');
\echo 'Atribuição a setor e elegibilidade do titular verificadas em duas conexões.'
