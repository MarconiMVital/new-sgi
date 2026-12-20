-- Critérios da SPEC 05. Os vínculos são sintéticos e a transação é revertida.
begin;
set local plpgsql.check_asserts = on;
create temp table tenants as select tenant, gen_random_uuid() as org, gen_random_uuid() as hq from (values ('A'),('B'),('LEGADO')) t(tenant);
insert into sgi.companies(id,company_code,name) select org, upper(left(replace(org::text,'-',''),12)), 'Empresa de ensaio ' || tenant from tenants;
select sgi.seed_company_catalogs(org) from tenants;
select sgi.seed_company_catalogs(org) from tenants;
insert into sgi.units(id,org_id,name,kind,city) select hq,org,'Matriz','headquarters','3550308' from tenants where tenant<>'LEGADO';
insert into sgi.units(id,org_id,name) select hq,org,'Unidade a conciliar' from tenants where tenant='LEGADO';
create temp table actors as select profile, org, hq, gen_random_uuid() as employee, gen_random_uuid() as account,
 gen_random_uuid() as subject, gen_random_uuid() as sid from tenants cross join (values ('admin'),('rh'),('colega')) p(profile)
 where tenant<>'LEGADO' or profile='admin';
insert into auth.users(id,email,email_confirmed_at) select subject,subject::text||'@sgi.example',now() from actors;
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,subject,now(),now() from actors;
insert into sgi.identities(subject,password_established) select subject,true from actors;
insert into sgi.employees(id,org_id,unit_id,name,department_id) select a.employee,a.org,a.hq,a.profile,d.id from actors a join sgi.departments d on d.org_id=a.org and d.code='administration';
insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at) select account,org,employee,subject,'active',now() from actors;
insert into sgi.authority_assignments(org_id,account_id,kind) select org,account,'company_admin' from actors where profile='admin';
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation,otp_verified_at)
 select sid::text,sid,subject,case when profile='admin' then 'admin' else 'member' end,1,org,account,1,case when profile='admin' then now() end from actors;
create function pg_temp.perform_action(who text, action text, target uuid default null, body jsonb default '{}', command_key uuid default null) returns jsonb language sql as $$
 select sgi.directory_command(a.sid,a.subject,action,target,body,command_key) from actors a join tenants t on t.org=a.org where a.profile=who and t.tenant='A'
$$;
create function pg_temp.expect_refusal(who text, action text, target uuid, body jsonb, command_key uuid, allowed_errors text[]) returns void language plpgsql as $$
begin
 begin
   perform pg_temp.perform_action(who,action,target,body,command_key);
 exception when others then
   if sqlerrm = any(allowed_errors) then return; end if;
   raise;
 end;
 raise exception 'A operação % deveria ter sido recusada',action;
end $$;

-- A24. A matriz de outra empresa não habilita filiais na empresa em conciliação.
do $$
declare legacy actors; command_id uuid := gen_random_uuid();
begin
 select a.* into strict legacy from actors a join tenants t on t.org=a.org where t.tenant='LEGADO';
 assert (select provisioning_state='reconciliation' from sgi.companies where id=legacy.org);
 assert (sgi.directory_command(legacy.sid,legacy.subject,'access',null,'{}',null)->>'admin')::boolean;
 begin
   perform sgi.directory_command(legacy.sid,legacy.subject,'units.create',null,
     '{"name":"Filial prematura","kind":"branch","city":"3550308"}',command_id);
   raise exception 'Filial criada antes da confirmação da matriz';
 exception when raise_exception then
   if sqlerrm<>'STATE_CONFLICT' then raise; end if;
 end;
 assert (select count(*)=1 from sgi.units where org_id=legacy.org);
 assert exists(select from sgi.units where org_id=legacy.org and id=legacy.hq and kind is null);
 assert not exists(select from sgi.audit_events where org_id=legacy.org);
 assert not exists(select from sgi.command_receipts where org_id=legacy.org);
end $$;

do $$
declare
 org_a uuid := (select org from tenants where tenant='A'); org_b uuid := (select org from tenants where tenant='B');
 hq uuid := (select tenants.hq from tenants where tenant='A'); foreign_unit uuid := (select tenants.hq from tenants where tenant='B');
 finance uuid := (select id from sgi.departments where org_id=org_a and is_finance);
 ordinary uuid := (select id from sgi.departments where org_id=org_a and code='administration');
 foreign_dept uuid := (select id from sgi.departments where org_id=org_b and is_finance);
 key uuid := gen_random_uuid(); result jsonb; person uuid; fields jsonb; saved jsonb; branch uuid; custom uuid; team uuid; lead uuid;
 rh actors; colleague actors; first_revision bigint; old_dest bigint; other_verified timestamptz; before_accounts bigint; before_jobs bigint;
 denial text[] := array['ACTION_FORBIDDEN','FEATURE_DISABLED','NOT_FOUND'];
 invalid text[] := array['INVALID_INPUT','VALIDATION_FAILED','STATE_CONFLICT','NOT_FOUND','ACTION_FORBIDDEN'];
begin
 select * into strict rh from actors where org=org_a and profile='rh';
 select * into strict colleague from actors where org=org_a and profile='colega';
 assert (select count(*)=7 and bool_or(name='Almoxarifado') and not bool_or(name='Comercial') from sgi.departments where org_id=org_a);
 assert (pg_temp.perform_action('admin','access')->>'employee_write')::boolean;
 assert not (pg_temp.perform_action('rh','access')->>'employee_read')::boolean;
 assert not has_function_privilege('authenticated','sgi.directory_command(uuid,uuid,text,uuid,jsonb,uuid)','EXECUTE');
 assert has_function_privilege('sgi_auth_login','sgi.directory_command(uuid,uuid,text,uuid,jsonb,uuid)','EXECUTE');
 assert not has_table_privilege('sgi_auth_login','sgi.employees','UPDATE');
 -- A24. A empresa mantém uma matriz, inclusive após editar uma das duas filiais.
 fields := '{"name":"Filial norte","kind":"branch","city":"3550308"}';
 result := pg_temp.perform_action('admin','units.create',null,fields,key);
 branch := (result->>'id')::uuid;
 assert pg_temp.perform_action('admin','units.create',null,fields,key)=result;
 perform pg_temp.expect_refusal('admin','units.create',null,fields||'{"name":"Outra"}',key,array['IDEMPOTENCY_CONFLICT']);
 perform pg_temp.perform_action('admin','units.create',null,fields||'{"name":"Filial sul","city":"3304557"}',gen_random_uuid());
 fields := jsonb_build_object('name','Filial norte atualizada','revision',result->'revision');
 perform pg_temp.perform_action('admin','units.update',branch,fields,gen_random_uuid());
 perform pg_temp.expect_refusal('admin','units.update',branch,fields,gen_random_uuid(),array['STALE_REVISION']);
 perform pg_temp.expect_refusal('admin','units.create',null,'{"name":"Outra matriz","kind":"headquarters","city":"3550308"}',gen_random_uuid(),invalid);
 perform pg_temp.expect_refusal('admin','units.create',null,'{"name":"Filial","kind":"branch","city":"0000000"}',gen_random_uuid(),invalid);
 perform pg_temp.expect_refusal('admin','units.get',foreign_unit,'{}',null,denial);
 assert (select count(*)=3 and count(*) filter(where kind='headquarters')=1 from sgi.units where org_id=org_a);
 -- Cadastro comum com e sem destino. A escrita nunca provisiona uma identidade.
 select count(*) into before_accounts from sgi.accounts; select count(*) into before_jobs from sgi.account_provisions;
 fields := jsonb_build_object('full_name','Pessoa sem conta','unit_id',branch,'department_id',finance);
 perform pg_temp.expect_refusal('admin','employees.create',null,fields,gen_random_uuid(),invalid);
 perform pg_temp.expect_refusal('admin','employees.create',null,fields||'{"corporate_email":"invalido"}',gen_random_uuid(),invalid);
 perform pg_temp.expect_refusal('admin','employees.create',null,fields||jsonb_build_object('department_id',foreign_dept),gen_random_uuid(),invalid);
 perform pg_temp.expect_refusal('admin','employees.create',null,fields||jsonb_build_object('unit_id',foreign_unit),gen_random_uuid(),invalid);
 fields := fields||'{"corporate_email":"caixa@sgi.example"}';
 saved := pg_temp.perform_action('admin','employees.create',null,fields,gen_random_uuid()); person := (saved->>'id')::uuid;
 assert (select count(*)=before_accounts from sgi.accounts) and (select count(*)=before_jobs from sgi.account_provisions);
 assert not exists(select from sgi.directory_finance_recipients where org_id=org_a and employee_id=person);
 -- A35. O Financeiro se identifica pelo código e um inativo permanece no histórico.
 result := pg_temp.perform_action('admin','departments.create',null,'{"name":"Financeiro de campo"}',gen_random_uuid()); custom := (result->>'id')::uuid;
 assert not (select is_finance from sgi.departments where id=custom);
 perform pg_temp.expect_refusal('admin','departments.create',null,'{"name":"Outro","is_finance":true}',gen_random_uuid(),invalid);
 perform pg_temp.expect_refusal('admin','departments.deactivate',finance,jsonb_build_object('revision',(select revision from sgi.departments where id=finance)),gen_random_uuid(),invalid);
 fields := jsonb_build_object('full_name','Pessoa em setor personalizado','department_id',custom,'unit_id',hq);
 saved := pg_temp.perform_action('admin','employees.create',null,fields,gen_random_uuid());
 perform pg_temp.perform_action('admin','departments.deactivate',custom,jsonb_build_object('revision',result->'revision'),gen_random_uuid());
 perform pg_temp.expect_refusal('admin','employees.create',null,fields,gen_random_uuid(),invalid);
 perform pg_temp.perform_action('admin','employees.update',(saved->>'id')::uuid,jsonb_build_object('revision',saved->'revision','full_name','Nome atualizado'),gen_random_uuid());
 assert (select department_id=custom from sgi.employees where id=(saved->>'id')::uuid);
 assert (select (sgi.directory_employee_detail(a.sid,a.subject,(saved->>'id')::uuid)->'department_active')='false'::jsonb
   from actors a where a.profile='admin' and a.org=org_a);
 assert not (pg_temp.perform_action('admin','employees.get',(saved->>'id')::uuid)?'department_active');
 assert not has_function_privilege('authenticated','sgi.directory_employee_detail(uuid,uuid,uuid)','execute');
 assert not (pg_temp.perform_action('admin','selectors.departments') @> jsonb_build_array(jsonb_build_object('id',custom)));
 -- RH requer simultaneamente concessão vigente e seção habilitada; somente o Admin mantém setores.
 insert into sgi.groups(org_id,name) values(org_a,'RH de ensaio') returning id into team;
 insert into sgi.memberships(org_id,group_id,account_id,exclusive_lead) values(org_a,team,rh.account,false);
 insert into sgi.grants(org_id,group_id,permission_code,scope) values(org_a,team,'employee.read','org');
 perform pg_temp.expect_refusal('rh','employees.get',person,'{}',null,denial);
 insert into sgi.activations(org_id,capability_id,enabled) select org_a,id,true from sgi.capabilities;
 assert (pg_temp.perform_action('rh','employees.get',person)->>'id')::uuid=person;
 assert sgi.directory_employee_detail(rh.sid,rh.subject,person)->'lead_impact'='null'::jsonb;
 fields := jsonb_build_object('full_name','Pessoa do RH','department_id',ordinary,'unit_id',hq);
 perform pg_temp.expect_refusal('rh','employees.create',null,fields,gen_random_uuid(),denial);
 insert into sgi.grants(org_id,group_id,permission_code,scope) values(org_a,team,'employee.write','org'),(org_a,team,'request.create','self');
 key := gen_random_uuid(); saved := pg_temp.perform_action('rh','employees.create',null,fields,key);
 perform pg_temp.expect_refusal('rh','departments.create',null,'{"name":"Setor"}',gen_random_uuid(),denial);
 perform pg_temp.expect_refusal('rh','departments.deactivate',custom,'{"revision":1}',gen_random_uuid(),denial);
 assert not sgi.request_account(rh.sid,rh.subject,person,'recusado@sgi.example');
 assert pg_temp.perform_action('rh','selectors.employees') @> jsonb_build_array(jsonb_build_object('employee_id',person));
 assert not (pg_temp.perform_action('rh','selectors.accounts') @> '[{"label":"Pessoa sem conta"}]'::jsonb);
 assert not exists(select from jsonb_array_elements(pg_temp.perform_action('rh','selectors.employees')) o where (o - array['employee_id','label']) <> '{}'::jsonb);
 assert not exists(select from jsonb_array_elements(pg_temp.perform_action('rh','selectors.accounts')) o where (o - array['recipient_account_id','label']) <> '{}'::jsonb);
 assert not (pg_temp.perform_action('rh','selectors.accounts') @> jsonb_build_array(jsonb_build_object('recipient_account_id',(select account from actors where org=org_b and profile='rh'))));
 assert pg_temp.perform_action('rh','selectors.accounts') @> jsonb_build_array(jsonb_build_object('recipient_account_id',rh.account));
 update sgi.grants set revoked_at=now() where group_id=team and permission_code='employee.write';
 perform pg_temp.expect_refusal('rh','employees.create',null,fields,key,denial);
 update sgi.activations set enabled=false where org_id=org_a and capability_id in(select id from sgi.capabilities where code in ('logistics','hr','employee_directory'));
 perform pg_temp.expect_refusal('rh','employees.get',person,'{}',null,denial);
 assert pg_temp.perform_action('admin','employees.get',person)->>'full_name'='Pessoa sem conta';
 update sgi.activations set enabled=true where org_id=org_a;
 assert (select count(*)=8 and count(*) filter(where is_finance)=1 from sgi.departments where org_id=org_a);
 assert not (select is_active from sgi.departments where id=custom);
 assert (pg_temp.perform_action('rh','access')->>'employee_read')::boolean and not (pg_temp.perform_action('rh','access')->>'employee_write')::boolean;
 -- Mesma caixa, confirmações e períodos de elegibilidade independentes por titular.
 foreach person in array array[rh.employee,colleague.employee] loop
   select revision into first_revision from sgi.employees where id=person;
   perform pg_temp.perform_action('admin','employees.update',person,jsonb_build_object('department_id',finance,'corporate_email','caixa@sgi.example','revision',first_revision),gen_random_uuid());
 end loop;
 update sgi.employees set corporate_email_verified_at=statement_timestamp() where id in(rh.employee,colleague.employee);
 select corporate_email_verified_at into other_verified from sgi.employees where id=colleague.employee;
 select corporate_email_revision into old_dest from sgi.employees where id=rh.employee;
 foreach fields in array array['{"corporate_email":"nova@sgi.example"}'::jsonb,'{"corporate_email":"caixa@sgi.example"}'::jsonb] loop
   perform pg_temp.perform_action('admin','employees.update',rh.employee,fields||jsonb_build_object('revision',(select revision from sgi.employees where id=rh.employee)),gen_random_uuid());
 end loop;
 assert (select corporate_email_verified_at is null and corporate_email_revision=old_dest+2 from sgi.employees where id=rh.employee);
 assert (select corporate_email_verified_at=other_verified from sgi.employees where id=colleague.employee);
 select finance_eligibility_revision into first_revision from sgi.employees where id=rh.employee;
 perform pg_temp.perform_action('admin','employees.update',rh.employee,jsonb_build_object('revision',(select revision from sgi.employees where id=rh.employee),'department_id',ordinary),gen_random_uuid());
 assert (select finance_eligibility_revision>first_revision from sgi.employees where id=rh.employee);
 assert not exists(select from sgi.directory_finance_recipients where employee_id=rh.employee);
 assert exists(select from sgi.directory_verified_destinations where employee_id=colleague.employee);
 perform pg_temp.perform_action('admin','employees.update',rh.employee,jsonb_build_object('revision',(select revision from sgi.employees where id=rh.employee),'department_id',finance),gen_random_uuid());
 assert exists(select from sgi.directory_finance_recipients where employee_id=rh.employee and finance_eligibility_revision>first_revision);
 assert not exists(select from sgi.directory_finance_recipients where employee_id=rh.employee and finance_eligibility_revision=first_revision);
 -- TRD § 8.4. Uma transferência encerra apenas a titularidade exclusiva.
 select id into strict lead from sgi.groups where org_id=org_a and exclusive_lead;
 insert into sgi.memberships(org_id,group_id,account_id,exclusive_lead) values(org_a,lead,rh.account,true);
 perform pg_temp.perform_action('admin','employees.update',rh.employee,jsonb_build_object('revision',(select revision from sgi.employees where id=rh.employee),'unit_id',branch),gen_random_uuid());
 assert exists(select from sgi.memberships where group_id=lead and account_id=rh.account and revoked_at is not null);
 assert exists(select from sgi.memberships where group_id=team and account_id=rh.account and revoked_at is null);
 assert not exists(select from sgi.memberships where group_id=lead and revoked_at is null);
 assert exists(select from sgi.audit_events where org_id=org_a and target_id=rh.employee);
end $$;
rollback;
