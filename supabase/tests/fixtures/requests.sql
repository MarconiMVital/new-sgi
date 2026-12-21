-- Cadastro sintético compartilhado pelos testes da solicitação e dos avisos. Executar dentro de BEGIN.
set local plpgsql.check_asserts=on;
create temp table request_tenants as select n,gen_random_uuid() org,gen_random_uuid() hq,gen_random_uuid() branch,
  gen_random_uuid() project,gen_random_uuid() vehicle,gen_random_uuid() traveler from (values('X'),('Y')) tenants(n);
insert into sgi.companies(id,name,company_code) select org,'Logística '||n,'RQ'||upper(left(replace(org::text,'-',''),10)) from request_tenants;
select sgi.seed_company_catalogs(org) from request_tenants;
insert into sgi.units(org_id,id,name,kind,city)
select org,id,label,kind,'3550308' from request_tenants cross join lateral (values(hq,'Matriz','headquarters'),(branch,'Filial','branch')) u(id,label,kind);
insert into sgi.activations(org_id,capability_id,enabled) select t.org,c.id,true from request_tenants t cross join sgi.capabilities c
where c.code in ('logistics','vehicle_registry','hr','employee_directory','finance','logistics_expenses')
on conflict(org_id,capability_id) do update set enabled=true;
insert into sgi.projects(id,org_id,code,label,is_internal) select project,org,'REQ-1','Projeto de campo',true from request_tenants;
insert into sgi.vehicles(id,org_id,unit_id,plate,make,model,ownership,ownership_label)
select vehicle,org,hq,'TST1234','Marca','Modelo','owned','Próprio' from request_tenants;
create temp table request_users as select n,org,label,case when label='lead' then hq else branch end unit,
  gen_random_uuid() emp,gen_random_uuid() account,gen_random_uuid() sid,gen_random_uuid() subject
  from request_tenants cross join (values('requester'),('lead'),('local'),('passenger'),('finance')) p(label);
insert into auth.users(id,email,email_confirmed_at) select subject,subject::text||'@sgi.example',now() from request_users;
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,subject,now(),now() from request_users;
insert into sgi.identities(subject) select subject from request_users;
insert into sgi.employees(org_id,id,unit_id,name) select org,emp,unit,label from request_users
 union all select org,traveler,branch,'Pessoa sem conta' from request_tenants;
insert into sgi.accounts(org_id,id,employee_id,subject,state,verified_at) select org,account,emp,subject,'active',now() from request_users;
insert into sgi.sessions(org_id,account_id,subject,provider_session_id,role,credential_version,generation,handle_digest)
 select org,account,subject,sid,'member',1,1,sid::text from request_users;
insert into sgi.memberships(org_id,group_id,account_id,exclusive_lead)
select u.org,g.id,u.account,g.exclusive_lead from request_users u join sgi.groups g on u.org=g.org_id and
 (u.label=g.template_code or (u.label in ('passenger','lead') and g.template_code='requester')
  or (u.label='local' and g.template_code='local_manager') or (u.label='finance' and g.template_code='finance_evaluator'));
create function pg_temp.request_as(who text,op text,target uuid,body jsonb,key uuid default null,tenant text default 'X')
returns jsonb language sql as $$
 select sgi.request_command(sid,subject,op,target,body,key) from request_users where label=who and n=tenant
$$;
create function pg_temp.people_form(tenant text default 'X') returns jsonb language sql as $$
 select jsonb_build_object('kind','people','origin','3550308','destination','3509502','departure_date','2026-01-10',
 'departure_time','08:30','project_ids',array[t.project],'employee_ids',array[t.traveler,p.emp],
 'same_vehicle',true,'mobilized',false,'common_type','car','needs_lodging',false,'needs_allowance',true,
 'allowances',jsonb_build_array(jsonb_build_object('employee_id',t.traveler,'requested_cents','12000')))
 from request_tenants t join request_users p on (p.org,p.label)=(t.org,'passenger') where t.n=tenant
$$;
