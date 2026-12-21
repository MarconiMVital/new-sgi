-- Ensaio transacional de A38/A39. As identidades e os vínculos existem somente nesta suíte.
begin;
set local plpgsql.check_asserts=on;
create temp table fixtures as select org_name,role_name,
  gen_random_uuid() as account,gen_random_uuid() as employee,gen_random_uuid() as subject,gen_random_uuid() as sid
  from (values('A'),('B')) c(org_name) cross join (values('admin'),('client'),('project'),('operator')) p(role_name);
-- O mesmo login tem uma sessão distinta em cada uma das duas empresas.
update fixtures b set subject=a.subject from fixtures a
  where a.org_name='A' and b.org_name='B' and a.role_name='admin' and b.role_name='admin';
create temp table tenants as select distinct org_name from fixtures;
alter table tenants add org uuid default gen_random_uuid(), add unit uuid default gen_random_uuid();
insert into sgi.companies(id,company_code,name) select org,'CAT'||org_name,'Empresa '||org_name from tenants;
select sgi.seed_company_catalogs(org) from tenants;
insert into sgi.units(id,org_id,name,kind,city) select unit,org,'Matriz','headquarters','3550308' from tenants;
insert into auth.users(id,email,email_confirmed_at)
  select distinct subject,subject::text||'@sgi.example',now() from fixtures;
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,subject,now(),now() from fixtures;
insert into sgi.identities(subject) select distinct subject from fixtures;
insert into sgi.employees(id,org_id,unit_id,name) select employee,org,unit,role_name from fixtures join tenants using(org_name);
insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at)
  select account,org,employee,subject,'active',now() from fixtures join tenants using(org_name);
insert into sgi.authority_assignments(org_id,account_id,kind)
  select org,account,'company_admin' from fixtures join tenants using(org_name) where role_name='admin';
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation,otp_verified_at)
  select sid::text,sid,subject,case when role_name='admin' then 'admin' else 'member' end,1,org,account,1,
    case when role_name='admin' then now() end from fixtures join tenants using(org_name);
insert into sgi.groups(org_id,name) select org,role_name from fixtures join tenants using(org_name) where role_name<>'admin';
insert into sgi.grants(org_id,group_id,permission_code,scope)
  select g.org_id,g.id,case g.name when 'client' then 'client.manage' when 'project' then 'project.manage' else 'fleet.write' end,'org'
  from sgi.groups g join tenants t on t.org=g.org_id where g.name in ('client','project','operator');
insert into sgi.memberships(org_id,group_id,account_id)
  select g.org_id,g.id,f.account from fixtures f join tenants t using(org_name) join sgi.groups g on g.org_id=t.org and g.name=f.role_name;

create function pg_temp.cmd(who text,op text,object_id uuid,body jsonb,key uuid,tenant text default 'A')
returns jsonb language sql as $$
  select sgi.catalog_command(sid,subject,op,object_id,body,key) from fixtures where role_name=who and org_name=tenant
$$;
create function pg_temp.deny(who text,op text,object_id uuid,body jsonb,key uuid,expected text) returns void language plpgsql as $$
begin
  begin
    perform pg_temp.cmd(who,op,object_id,body,key);
  exception when raise_exception then
    if sqlerrm=expected then return; end if;
    raise;
  end;
  raise exception 'Operação % foi aceita para %',op,who;
end $$;

create temp table vehicle_history_fixture (org uuid, snapshot jsonb);

do $$
declare
  a uuid:=(select org from tenants where org_name='A');
  b uuid:=(select org from tenants where org_name='B');
  alpha uuid;
  beta uuid;
  foreign_client uuid;
  first_project uuid;
  second_project uuid;
  internal_project uuid;
  intent uuid:=gen_random_uuid();
  data jsonb;
  result jsonb;
  options jsonb;
  custom_type uuid;
  before_use timestamptz;
begin
  assert not has_table_privilege('sgi_auth_login','sgi.clients','select');
  assert not has_table_privilege('authenticated','sgi.projects','update');
  assert not has_function_privilege('anon','sgi.catalog_command(uuid,uuid,text,uuid,jsonb,uuid)','execute');
  assert not has_function_privilege('sgi_auth_login','sgi.bind_catalog_projects(uuid,uuid[],jsonb)','execute');
  assert has_function_privilege('sgi_auth_login','sgi.catalog_command(uuid,uuid,text,uuid,jsonb,uuid)','execute');
  assert (select bool_and(relrowsecurity) from pg_class where oid in ('sgi.clients'::regclass,'sgi.projects'::regclass));

  alpha:=(pg_temp.cmd('client','clients.create',null,'{"name":"Alfa"}',intent)->>'id')::uuid;
  assert (pg_temp.cmd('client','clients.create',null,'{"name":"Alfa"}',intent)->>'id')::uuid=alpha;
  perform pg_temp.deny('client','clients.create',null,'{"name":"Outro"}',intent,'IDEMPOTENCY_CONFLICT');
  assert (select count(*)=1 from sgi.audit_events where command_key=intent);
  beta:=(pg_temp.cmd('admin','clients.create',null,'{"name":"Beta"}',gen_random_uuid())->>'id')::uuid;
  foreign_client:=(pg_temp.cmd('admin','clients.create',null,'{"name":"Alheio"}',gen_random_uuid(),'B')->>'id')::uuid;
  assert jsonb_array_length(pg_temp.cmd('admin','clients.list',null,'{}',null,'B'))=1;
  perform pg_temp.deny('admin','clients.get',foreign_client,'{}',null,'NOT_FOUND');
  perform pg_temp.deny('operator','projects.create',null,'{"code":"Ignorado","is_internal":true,"label":"Nenhum"}',gen_random_uuid(),'ACTION_FORBIDDEN');
  perform pg_temp.deny('project','clients.list',null,'{}',null,'ACTION_FORBIDDEN');
  perform pg_temp.deny('client','projects.list',null,'{}',null,'ACTION_FORBIDDEN');
  perform pg_temp.deny('client','vehicle_catalogs.create',null,'{"kind":"ownership","label":"Temporário"}',gen_random_uuid(),'ACTION_FORBIDDEN');
  perform pg_temp.deny('client','selectors.municipalities',null,'{"purpose":"unit"}',null,'ACTION_FORBIDDEN');
  perform pg_temp.deny('client','clients.get',foreign_client,'{}',null,'NOT_FOUND');
  result:=pg_temp.cmd('project','selectors.clients',null,'{"purpose":"project"}',null);
  assert jsonb_array_length(result)=2 and not exists(select from jsonb_array_elements(result) v where v?'revision');
  data:=jsonb_build_object('code','P-104','label','Projeto','is_internal',false,'client_id',alpha);
  first_project:=(pg_temp.cmd('project','projects.create',null,data,gen_random_uuid())->>'id')::uuid;
  perform pg_temp.deny('project','projects.create',null,data||'{"code":" p-104 "}',gen_random_uuid(),'PROJECT_CODE_TAKEN');
  perform pg_temp.deny('project','projects.create',null,data||'{"is_internal":true}',gen_random_uuid(),'VALIDATION_FAILED');
  perform pg_temp.deny('project','projects.create',null,data-'client_id',gen_random_uuid(),'VALIDATION_FAILED');
  perform pg_temp.deny('project','projects.create',null,data||jsonb_build_object('client_id',foreign_client),gen_random_uuid(),'VALIDATION_FAILED');
  second_project:=(pg_temp.cmd('project','projects.create',null,data||jsonb_build_object('client_id',beta),gen_random_uuid())->>'id')::uuid;
  data:=(data-'client_id')||'{"is_internal":true}';
  internal_project:=(pg_temp.cmd('project','projects.create',null,data,gen_random_uuid())->>'id')::uuid;
  perform pg_temp.deny('project','projects.create',null,data,gen_random_uuid(),'PROJECT_CODE_TAKEN');
  result:=pg_temp.cmd('project','projects.list',null,'{"code":" p-104 "}',null);
  assert jsonb_array_length(result)=3;
  assert result @> jsonb_build_array(jsonb_build_object('id',first_project,'client_name','Alfa'));
  assert result @> jsonb_build_array(jsonb_build_object('id',second_project,'client_name','Beta'));
  assert result @> jsonb_build_array(jsonb_build_object('id',internal_project,'is_internal',true,'client_name',null));
  perform pg_temp.cmd('project','projects.update',first_project,jsonb_build_object('revision',1,'client_id',null,'is_internal',true,'code','P-105'),gen_random_uuid());
  assert (pg_temp.cmd('project','projects.get',first_project,'{}',null)->>'is_internal')::boolean;
  perform pg_temp.deny('project','projects.update',first_project,'{"revision":2,"is_internal":false}',gen_random_uuid(),'VALIDATION_FAILED');
  perform pg_temp.cmd('project','projects.update',first_project,jsonb_build_object('revision',2,'is_internal',false,'client_id',alpha),gen_random_uuid());

  -- Uma falha após marcar uso ou ao encontrar um ID de B reverte inclusive as marcas anteriores.
  begin
    perform sgi.bind_catalog_projects(a,array[first_project]);
    raise exception 'Simular rollback';
  exception when raise_exception then if sqlerrm<>'Simular rollback' then raise; end if; end;
  assert (select first_used_at is null from sgi.projects where id=first_project);
  begin
    perform sgi.bind_catalog_projects(a,array[first_project,gen_random_uuid()]);
    raise exception 'Associação incompleta aceita';
  exception when raise_exception then if sqlerrm<>'NOT_FOUND' then raise; end if; end;
  assert (select first_used_at is null from sgi.projects where id=first_project);
  perform sgi.bind_catalog_projects(a,array[first_project],jsonb_build_object(first_project,3));
  select first_used_at into before_use from sgi.projects where id=first_project;
  assert before_use is not null;
  perform pg_temp.deny('project','projects.update',first_project,jsonb_build_object('revision',4,'client_id',beta),gen_random_uuid(),'PROJECT_IN_USE');
  perform pg_temp.cmd('project','projects.update',first_project,'{"revision":4,"label":"Nome atualizado"}',gen_random_uuid());
  perform sgi.bind_catalog_projects(a,array[first_project]);
  assert (select first_used_at=before_use from sgi.projects where id=first_project);
  begin
    update sgi.projects set first_used_at=null where id=first_project;
    raise exception 'Proteção removida';
  exception when raise_exception then if sqlerrm<>'PROJECT_IN_USE' then raise; end if; end;

  assert exists(select from sgi.audit_events where target_id=first_project and revision=5
    and changes->'previous'->>'label'='Projeto' and changes->'current'->>'label'='Nome atualizado');
  -- Sem módulo ativo os grants operacionais não abrem sequer uma projeção.
  perform pg_temp.deny('operator','selectors.projects',null,'{"purpose":"fleet"}',null,'FEATURE_DISABLED');
  insert into sgi.activations(org_id,capability_id,enabled)
    select a,id,true from sgi.capabilities where code='vehicle_registry'
    on conflict (org_id,capability_id) do update set enabled=true;
  options:=pg_temp.cmd('operator','selectors.projects',null,'{"purpose":"fleet"}',null);
  assert jsonb_array_length(options)=3 and not (options->0?'first_used_at');
  perform pg_temp.deny('operator','vehicle_catalogs.list',null,'{"kind":"ownership"}',null,'ACTION_FORBIDDEN');
  result:=pg_temp.cmd('operator','selectors.municipalities',null,'{"purpose":"fleet","q":"Bom Jesus","uf":"PI"}',null);
  assert result @> '[{"code":"2201903","name":"Bom Jesus","uf":"PI"}]';
  assert not (result @> '[{"uf":"RS"}]');
  result:=pg_temp.cmd('operator','selectors.municipalities',null,'{"purpose":"fleet","q":"Bom Jesus","uf":"RS"}',null);
  assert result @> '[{"code":"4302303","name":"Bom Jesus","uf":"RS"}]';

  insert into vehicle_history_fixture select a,sgi.bind_vehicle_options(a,t.code,o.code)
    from sgi.vehicle_catalog_entries t cross join sgi.vehicle_catalog_entries o
    where (t.org_id,t.kind,t.is_active)=(a,'vehicle_type',true) and (o.org_id,o.kind,o.is_active)=(a,'ownership',true);
  assert (select count(*)=63 from vehicle_history_fixture);
  perform sgi.seed_vehicle_catalogs(a);
  assert (select count(*)=16 from sgi.vehicle_catalog_entries where org_id=a);
  custom_type:=(pg_temp.cmd('admin','vehicle_catalogs.create',null,'{"kind":"vehicle_type","label":"Furgão","code":"furgon"}',gen_random_uuid())->>'id')::uuid;
  perform pg_temp.cmd('admin','vehicle_catalogs.create',null,'{"kind":"ownership","label":"Consórcio","code":"pool"}',gen_random_uuid());
  insert into vehicle_history_fixture select a,sgi.bind_vehicle_options(a,t.code,o.code)
    from sgi.vehicle_catalog_entries t cross join sgi.vehicle_catalog_entries o
    where (t.org_id,t.kind,t.is_active)=(a,'vehicle_type',true) and (o.org_id,o.kind,o.is_active)=(a,'ownership',true);
  assert (select count(*)=63+80 from vehicle_history_fixture);
  perform pg_temp.cmd('admin','vehicle_catalogs.update',custom_type,'{"kind":"vehicle_type","revision":1,"label":"Novo rótulo","is_active":false}',gen_random_uuid());
  assert exists(select from vehicle_history_fixture where snapshot->'vehicle_type'->>'label'='Furgão');
  options:=pg_temp.cmd('operator','selectors.vehicle_catalogs',null,'{"purpose":"fleet","kind":"vehicle_type"}',null);
  assert jsonb_array_length(options)=9 and not (options @> '[{"code":"furgon"}]');
  assert (select count(*)=16 from sgi.vehicle_catalog_entries where org_id=b);
  assert not (sgi.bind_vehicle_options(a,null,'owned')?'vehicle_type');
  begin
    perform sgi.bind_vehicle_options(a,'furgon','owned');
    raise exception 'Opção inativa aceita';
  exception when raise_exception then if sqlerrm<>'VALIDATION_FAILED' then raise; end if; end;
  begin
    perform sgi.bind_vehicle_options(b,'car','pool');
    raise exception 'Modalidade de outra empresa aceita';
  exception when raise_exception then if sqlerrm<>'VALIDATION_FAILED' then raise; end if; end;
  -- A finalidade de solicitante só entrega tipo, mesmo tendo acesso ao catálogo de projetos.
  insert into sgi.activations(org_id,capability_id,enabled) select a,id,true from sgi.capabilities
    on conflict (org_id,capability_id) do update set enabled=true;
  insert into sgi.grants(org_id,group_id,permission_code,scope)
    select a,id,'request.create','self' from sgi.groups where org_id=a and name='operator';
  options:=pg_temp.cmd('operator','selectors.vehicle_catalogs',null,'{"purpose":"request","kind":"vehicle_type"}',null);
  assert jsonb_array_length(options)=9;
  perform pg_temp.deny('operator','selectors.vehicle_catalogs',null,'{"purpose":"request","kind":"ownership"}',null,'ACTION_FORBIDDEN');
  perform pg_temp.deny('client','selectors.projects',null,'{"purpose":"fleet"}',null,'ACTION_FORBIDDEN');
  -- Revogar o último grant impede até replay do comando aceito.
  update sgi.grants set revoked_at=clock_timestamp() where org_id=a and permission_code='client.manage';
  perform pg_temp.deny('client','clients.create',null,'{"name":"Alfa"}',intent,'ACTION_FORBIDDEN');
  assert not exists(select from sgi.lead_outbox where org_id in (a,b));
  update sgi.sessions set revoked_at=clock_timestamp() from fixtures f
    where provider_session_id=f.sid and f.org_name='A' and f.role_name='admin';
  perform pg_temp.deny('admin','clients.list',null,'{}',null,'ACTION_FORBIDDEN');
  assert jsonb_array_length(pg_temp.cmd('admin','clients.list',null,'{}',null,'B'))=1;
end $$;
-- Chaves JSON com representações distintas do mesmo UUID compartilham a mesma revisão.
do $$
declare
  org uuid := (select t.org from tenants t where org_name='A');
  project uuid := 'ac9ec033-56e7-46f3-8b2c-6462ccef4bb5';
begin
  insert into sgi.projects(id,org_id,code,label,is_internal,revision)
    values(project,org,'CASE-1','Revisão por UUID',true,2);
  begin
    perform sgi.bind_catalog_projects(org,array[project],jsonb_build_object(upper(project::text),1));
    raise exception 'Revisão obsoleta em chave maiúscula passou';
  exception when raise_exception then if sqlerrm<>'STALE_REVISION' then raise; end if; end;
  begin
    perform sgi.bind_catalog_projects(org,array[project],jsonb_build_object(project,2,upper(project::text),2));
    raise exception 'Duas chaves para o mesmo projeto passaram';
  exception when raise_exception then if sqlerrm<>'VALIDATION_FAILED' then raise; end if; end;
  assert (select first_used_at is null from sgi.projects where id=project);
  perform sgi.bind_catalog_projects(org,array[project],jsonb_build_object(upper(project::text),2));
  assert (select first_used_at is not null from sgi.projects where id=project);
end $$;
rollback;
