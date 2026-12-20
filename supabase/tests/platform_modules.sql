-- PostgreSQL do Supabase local. Todo o cadastro, adaptadores e falhas injetadas são revertidos.
begin;
set local plpgsql.check_asserts=on;
create temporary table module_test_context as
  select gen_random_uuid() actor, gen_random_uuid() provider, gen_random_uuid() member,
    gen_random_uuid() member_session, gen_random_uuid() a, gen_random_uuid() b, gen_random_uuid() c;
create function pg_temp.save_modules(company uuid, codes text[], rev integer default null, key uuid default gen_random_uuid())
returns jsonb language sql as $$
  select sgi.set_platform_modules(x.provider, x.actor, company, jsonb_build_object(
    'capability_codes', codes, 'revision', coalesce(rev,(select revision from sgi.companies where id=company))
  ), key) from module_test_context x
$$;
create function pg_temp.expect_module_error(statement text, expected text, fields jsonb default null)
returns void language plpgsql as $$
declare details text;
begin
  begin
    execute statement;
  exception when others then
    if sqlerrm <> expected then raise; end if;
    get stacked diagnostics details = pg_exception_detail;
    if fields is not null then assert details::jsonb=fields; end if;
    return;
  end;
  raise exception 'Faltou erro esperado: %', expected;
end $$;

do $$
declare
  x module_test_context;
  company uuid; unit_id uuid; employee_id uuid; account_id uuid;
  result jsonb; before_b jsonb; saved jsonb; audit_count int;
  retry_key uuid := gen_random_uuid();
  required text;
  logistics text[] := array['logistics','employee_directory','hr','logistics_expenses','finance','vehicle_registry'];
begin
  select * into x from module_test_context;
  insert into auth.users(id,email,email_confirmed_at) values
    (x.actor,x.actor::text||'@sgi.example',now()),(x.member,x.member::text||'@sgi.example',now());
  insert into auth.sessions(id,user_id,created_at,updated_at)
    values (x.provider,x.actor,now(),now()),(x.member_session,x.member,now(),now());
  insert into sgi.identities(subject) values(x.actor),(x.member);
  insert into sgi.platform_principals(subject) values(x.actor);
  insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,otp_verified_at)
    values(x.provider::text,x.provider,x.actor,'platform',1,now());
  foreach company in array array[x.a,x.b,x.c] loop
    insert into sgi.companies(id,company_code,name,provisioning_state)
      values(company,upper(left(replace(company::text,'-',''),12)),'Empresa de ensaio','new');
  end loop;
  assert (select bool_and(relrowsecurity) from pg_class where oid in
      ('sgi.capabilities'::regclass,'sgi.activations'::regclass,'sgi.capability_dependencies'::regclass));
  assert not has_table_privilege('sgi_auth_login','sgi.activations','INSERT');
  assert not has_table_privilege('sgi_auth_login','sgi.capability_dependencies','SELECT');
  assert not has_function_privilege('anon','sgi.platform_modules(uuid,uuid,uuid)','EXECUTE');
  assert not has_function_privilege('authenticated','sgi.set_platform_modules(uuid,uuid,uuid,jsonb,uuid)','EXECUTE');
  assert not has_function_privilege('sgi_auth_broker','sgi.module_work_status(uuid,text)','EXECUTE');
  assert has_function_privilege('sgi_auth_login','sgi.set_platform_modules(uuid,uuid,uuid,jsonb,uuid)','EXECUTE');
  perform pg_temp.expect_module_error($q$
    insert into sgi.capability_dependencies values
      ((select id from sgi.capabilities where code='vehicle_registry'),(select id from sgi.capabilities where code='logistics'))
  $q$,'INVALID_CAPABILITY_GRAPH');
  perform pg_temp.expect_module_error($q$
    insert into sgi.capability_dependencies values
      ((select id from sgi.capabilities where code='employee_directory'),(select id from sgi.capabilities where code='hr'))
  $q$,'INVALID_CAPABILITY_GRAPH');

  result := sgi.platform_modules(x.provider,x.actor,x.a);
  assert result->'capability_codes'='[]'::jsonb and jsonb_array_length(result->'capabilities')=8;
  assert exists(select from jsonb_array_elements(result->'capabilities') c
    where c->>'code'='employee_directory' and c->>'parent_code'='hr' and c->'requires'='["hr"]'::jsonb);
  perform pg_temp.expect_module_error(format('select sgi.platform_modules(%L,%L,%L)',x.provider,x.actor,gen_random_uuid()),'NOT_FOUND');
  perform pg_temp.expect_module_error(format('select pg_temp.save_modules(%L,%L)',x.a,'{invalid}'),'VALIDATION_FAILED');
  perform pg_temp.expect_module_error(format('select pg_temp.save_modules(%L,%L)',x.a,'{hr,hr}'),'VALIDATION_FAILED');
  perform pg_temp.expect_module_error(format('select sgi.set_platform_modules(%L,%L,%L,%L,%L)',x.provider,x.actor,x.a,
      '{"org_id":"alheia","revision":1,"capability_codes":[]}',gen_random_uuid()),'INVALID_INPUT');
  perform pg_temp.expect_module_error(format('select sgi.set_platform_modules(%L,%L,%L,%L,%L)',x.provider,x.actor,x.a,
      '{"revision":1,"capability_codes":[null]}',gen_random_uuid()),'VALIDATION_FAILED');

  -- A31: independência das três empresas. A32: contratação conjunta da Manutenção em A vazia.
  perform pg_temp.save_modules(x.a,array['vehicle_registry']);
  perform pg_temp.save_modules(x.b,array['hr','employee_directory']);
  perform pg_temp.save_modules(x.c,array['finance']);
  assert sgi.enabled_capability_codes(x.a)=array['vehicle_registry'];
  assert sgi.enabled_capability_codes(x.b)=array['employee_directory','hr'];
  assert sgi.enabled_capability_codes(x.c)=array['finance'];
  before_b := sgi.platform_modules(x.provider,x.actor,x.b);
  perform pg_temp.save_modules(x.a,'{}');
  perform pg_temp.save_modules(x.a,array['maintenance','vehicle_registry']);
  perform pg_temp.expect_module_error(format('select pg_temp.save_modules(%L,%L)',x.a,'{maintenance}'),'DEPENDENCY_REQUIRED',
    '[{"path":"maintenance","code":"vehicle_registry"}]');
  perform pg_temp.save_modules(x.a,'{}');

  -- A33: recusar cada pré-requisito faltante e conferir que nenhuma tentativa criou recibo ou evento.
  select count(*) into audit_count from sgi.platform_audit where org_id=x.a;
  foreach required in array array_remove(logistics,'logistics') loop
    perform pg_temp.expect_module_error(format('select pg_temp.save_modules(%L,%L)',x.a,array_remove(logistics,required)),'DEPENDENCY_REQUIRED');
  end loop;
  assert cardinality(sgi.enabled_capability_codes(x.a))=0;
  assert (select count(*) from sgi.platform_audit where org_id=x.a)=audit_count;
  saved := pg_temp.save_modules(x.a,logistics,5,retry_key);
  assert saved=pg_temp.save_modules(x.a,array(select code from unnest(logistics) code order by code desc),5,retry_key);
  perform pg_temp.expect_module_error(format('select pg_temp.save_modules(%L,%L,5,%L)',x.a,'{hr}',retry_key),'IDEMPOTENCY_CONFLICT');
  perform pg_temp.expect_module_error(format('select pg_temp.save_modules(%L,%L,5,%L)',x.b,logistics,retry_key),'IDEMPOTENCY_CONFLICT');
  perform pg_temp.expect_module_error(format('select pg_temp.save_modules(%L,%L,5)',x.a,logistics),'STALE_REVISION');
  assert pg_temp.save_modules(x.a,logistics)=saved;
  assert (select count(*) from sgi.platform_audit where org_id=x.a)=audit_count+1;
  assert sgi.platform_modules(x.provider,x.actor,x.b)=before_b;
  assert not exists(select from sgi.authority_assignments where org_id=x.a);
  assert (select count(*) from sgi.platform_receipts where target_id=x.a)=audit_count+2;

  -- Omitir o produtor jamais autoriza uma retirada, mesmo quando não há outras tabelas no ambiente.
  perform pg_temp.expect_module_error(format('select pg_temp.save_modules(%L,%L)',x.a,array_remove(logistics,'logistics')),
    'DEPENDENCY_UNAVAILABLE');
  assert sgi.module_work_status(x.a,'desconhecida')='unavailable';

  -- O verificador deriva o tenant da sessão e verifica o fecho transitivo, inclusive para Admin.
  insert into sgi.units(org_id,name) values(x.b,'Matriz') returning id into unit_id;
  insert into sgi.employees(org_id,unit_id,name) values(x.b,unit_id,'Pessoa') returning id into employee_id;
  insert into sgi.accounts(org_id,employee_id,subject,state,verified_at)
    values(x.b,employee_id,x.member,'active',now()) returning id into account_id;
  insert into sgi.authority_assignments values(x.b,account_id,'company_admin');
  insert into sgi.sessions(handle_digest,provider_session_id,subject,org_id,account_id,generation,role,credential_version,otp_verified_at)
    values(x.member_session::text,x.member_session,x.member,x.b,account_id,1,'admin',1,now());
  assert sgi.require_session_capability(x.member_session,x.member,'employee_directory')=x.b;
  perform pg_temp.expect_module_error(format('select sgi.require_session_capability(%L,%L,%L)',x.member_session,x.member,'logistics'),'FEATURE_DISABLED');
  perform pg_temp.expect_module_error(format('select sgi.require_session_capability(%L,%L,%L)',x.provider,x.actor,'hr'),'ACTION_FORBIDDEN');
  perform pg_temp.expect_module_error(format('select sgi.set_platform_modules(%L,%L,%L,%L,%L)',x.member_session,x.member,x.b,
      '{"revision":2,"capability_codes":[]}',gen_random_uuid()),'ACTION_FORBIDDEN');

  -- A35: os dados auxiliares são provisionados pela SPEC 03, uma vez.
  perform sgi.seed_company_catalogs(x.b);
  insert into sgi.departments(org_id,code,name) values(x.b,'extra','Setor personalizado');
  update sgi.departments set is_active=false where org_id=x.b and code='board';
  select jsonb_agg(to_jsonb(d) order by d.id) into saved from sgi.departments d where d.org_id=x.b;
  perform pg_temp.save_modules(x.b,'{}');
  assert exists(select from sgi.session_scope(x.member_session,x.member) where role='admin' and org_id=x.b);
  perform pg_temp.expect_module_error(format('select sgi.require_session_capability(%L,%L,%L)',x.member_session,x.member,'employee_directory'),'FEATURE_DISABLED');
  perform pg_temp.save_modules(x.b,array['hr','employee_directory']);
  assert (select jsonb_agg(to_jsonb(d) order by d.id) from sgi.departments d where d.org_id=x.b)=saved;
  assert (select count(*) from sgi.vehicle_catalog_entries where org_id=x.b and kind='ownership')=7;
  assert (select count(*) from sgi.vehicle_catalog_entries where org_id=x.b and kind='vehicle_type')=9;

  -- Transação do ensaio: mesmo uma ativação inconsistente, escrita diretamente pelo dono, falha fechada.
  update sgi.activations set enabled=false where org_id=x.b and capability_id=(select id from sgi.capabilities where code='hr');
  perform pg_temp.expect_module_error(format('select sgi.require_session_capability(%L,%L,%L)',x.member_session,x.member,'employee_directory'),'FEATURE_DISABLED');
  update sgi.companies set status='suspended' where id=x.b;
  assert sgi.platform_modules(x.provider,x.actor,x.b)->>'id'=x.b::text;
  perform pg_temp.expect_module_error(format('select sgi.require_session_capability(%L,%L,%L)',x.member_session,x.member,'hr'),'ACTION_FORBIDDEN');
end $$;

-- A34: só as concessões efetivas e a designação de Gestor são fixtures. As sessões,
-- colaborador sem conta, vínculo com a empresa e barreira de capacidade são reais.
-- Solicitação, atribuição do veículo e decisão individual terão E2E nas SPECS produtoras.
create temporary table a34_access (
  org_id uuid not null, subject uuid not null, provider uuid not null, action text not null,
  is_current_lead boolean not null, primary key (org_id,subject,action)
);
create function pg_temp.a34_allowed(provider_id uuid, actor_id uuid, action_code text) returns boolean
language plpgsql as $$
declare company uuid;
begin
  company := sgi.require_session_capability(provider_id,actor_id,
    case action_code when 'allowance.decide' then 'logistics_expenses'
                     when 'request.create' then 'logistics' when 'request.review' then 'logistics' end);
  return exists (select from a34_access g where g.org_id=company and g.subject=actor_id and g.action=action_code
                 and (g.action <> 'request.review' or g.is_current_lead));
end $$;

do $$
declare
  x module_test_context; actor_id uuid; provider_id uuid; unit_id uuid; employee_id uuid; account_id uuid;
  passenger_id uuid; actor_name text; before_grants jsonb; reviewer a34_access; requester a34_access; finance a34_access;
begin
  select * into x from module_test_context;
  insert into sgi.units(org_id,name) values (x.c,'Matriz de ensaio') returning id into unit_id;
  insert into sgi.employees(org_id,unit_id,name) values (x.c,unit_id,'Passageiro sem conta') returning id into passenger_id;
  foreach actor_name in array array['Solicitante','Gestor Geral','Financeiro'] loop
    actor_id := gen_random_uuid();
    provider_id := gen_random_uuid();
    insert into auth.users(id,email,email_confirmed_at) values(actor_id,actor_id::text||'@sgi.example',now());
    insert into auth.sessions(id,user_id,created_at,updated_at) values(provider_id,actor_id,now(),now());
    insert into sgi.identities(subject) values(actor_id);
    insert into sgi.employees(org_id,unit_id,name) values(x.c,unit_id,actor_name) returning id into employee_id;
    insert into sgi.accounts(org_id,employee_id,subject,state,verified_at)
      values(x.c,employee_id,actor_id,'active',now()) returning id into account_id;
    insert into sgi.sessions(handle_digest,provider_session_id,subject,org_id,account_id,generation,role,credential_version)
      values(provider_id::text,provider_id,actor_id,x.c,account_id,1,'member',1);
    insert into a34_access values(x.c,actor_id,provider_id,case actor_name when 'Solicitante' then 'request.create'
      when 'Gestor Geral' then 'request.review' else 'allowance.decide' end,actor_name='Gestor Geral');
  end loop;
  select * into strict requester from a34_access where action='request.create';
  select * into strict reviewer from a34_access where action='request.review';
  select * into strict finance from a34_access where action='allowance.decide';
  select jsonb_agg(to_jsonb(g) order by g.subject) into before_grants from a34_access g;
  perform pg_temp.expect_module_error(format('select pg_temp.a34_allowed(%L,%L,%L)',
    requester.provider,requester.subject,'request.create'),'FEATURE_DISABLED');
  perform pg_temp.expect_module_error(format('select pg_temp.a34_allowed(%L,%L,%L)',
    finance.provider,finance.subject,'allowance.decide'),'FEATURE_DISABLED');

  perform pg_temp.save_modules(x.c,'{logistics,vehicle_registry,hr,employee_directory,finance,logistics_expenses}');
  assert (select jsonb_agg(to_jsonb(g) order by g.subject) from a34_access g)=before_grants;
  assert exists(select from sgi.employees e where e.org_id=x.c and e.id=passenger_id);
  assert not exists(select from sgi.accounts a where a.org_id=x.c and a.employee_id=passenger_id);
  assert pg_temp.a34_allowed(requester.provider,requester.subject,'request.create');
  assert pg_temp.a34_allowed(reviewer.provider,reviewer.subject,'request.review');
  assert pg_temp.a34_allowed(finance.provider,finance.subject,'allowance.decide');
  assert sgi.require_session_capability(requester.provider,requester.subject,'logistics_expenses')=x.c;
  assert not pg_temp.a34_allowed(requester.provider,requester.subject,'allowance.decide');
  assert not pg_temp.a34_allowed(requester.provider,requester.subject,'request.review');
  assert not pg_temp.a34_allowed(reviewer.provider,reviewer.subject,'allowance.decide');
  update a34_access set is_current_lead=false where subject=reviewer.subject;
  assert not pg_temp.a34_allowed(reviewer.provider,reviewer.subject,'request.review');
end $$;

-- Contratos dos seis produtores ausentes: os dados e projeções existem apenas neste ensaio.
create table sgi.module_work_fixture(
  org_id uuid not null, category text not null, state text, used_cents bigint, authorized_cents bigint,
  returned_cents bigint, effective_end date, resolved_version_id uuid
);
create view sgi.module_open_requests as select org_id from sgi.module_work_fixture
  where category='request' and state in ('pending','returned');
create view sgi.module_open_trips as select org_id from sgi.module_work_fixture
  where category='trip' and state='approved' and
    (effective_end is null or effective_end >= (now() at time zone 'America/Sao_Paulo')::date);
create view sgi.module_open_receipts as select org_id from sgi.module_work_fixture
  where category='receipt' and state='awaiting_receipt';
create view sgi.module_open_decisions as select org_id from sgi.module_work_fixture
  where category='decision' and state='awaiting_finance';
create view sgi.module_open_settlements as select org_id from sgi.module_work_fixture
  where category='settlement' and state='pending' and used_cents is null;
create view sgi.module_open_revisions as select org_id from sgi.module_work_fixture
  where category='revision' and state='required' and resolved_version_id is null;

do $$
declare
  x module_test_context;
  categories text[] := array['request','trip','receipt','decision','settlement','revision'];
  states text[] := array['returned','approved','awaiting_receipt','awaiting_finance','pending','required'];
  capabilities text[] := array['logistics','logistics','logistics','logistics_expenses','logistics_expenses','allocation'];
  position int;
  result jsonb; snapshot jsonb; key uuid; old_revision integer;
  removed text[]; category text;
begin
  select * into x from module_test_context;
  perform pg_temp.save_modules(x.c,'{}');
  perform pg_temp.save_modules(x.c,'{allocation,finance,vehicle_registry}');
  assert sgi.enabled_capability_codes(x.c)=array['allocation','finance','vehicle_registry'];

  perform pg_temp.save_modules(x.a,sgi.enabled_capability_codes(x.a)||array['allocation','maintenance']);
  snapshot := sgi.platform_modules(x.provider,x.actor,x.a);
  for position in 1..cardinality(categories) loop
    category := categories[position];
    insert into sgi.module_work_fixture(org_id,category,state) values(x.a,category,states[position]);
    removed := array_remove(sgi.enabled_capability_codes(x.a),capabilities[position]);
    if capabilities[position]='logistics_expenses' then removed := array_remove(removed,'logistics'); end if;
    perform pg_temp.expect_module_error(format('select pg_temp.save_modules(%L,%L)',x.a,removed),'WORK_PENDING',
      jsonb_build_array(jsonb_build_object('path',capabilities[position],'code',category)));
    assert sgi.platform_modules(x.provider,x.actor,x.a)=snapshot;
    delete from sgi.module_work_fixture where org_id=x.a;
  end loop;

  insert into sgi.module_work_fixture(org_id,category,state,used_cents,authorized_cents,returned_cents) values
    (x.a,'settlement','recorded',8500,10000,0),(x.a,'settlement','recorded',0,10000,0),
    (x.a,'decision','rejected',null,null,null),(x.b,'request','returned',null,null,null);
  insert into sgi.module_work_fixture(org_id,category,state,resolved_version_id)
    values (x.a,'revision','required',gen_random_uuid()),(x.a,'revision','optional',null);
  insert into sgi.module_work_fixture(org_id,category,state,effective_end)
    values(x.a,'trip','approved',(now() at time zone 'America/Sao_Paulo')::date-1);
  assert pg_temp.save_modules(x.a,'{}')->'capability_codes'='[]'::jsonb;
  assert exists(select from sgi.module_work_fixture where org_id=x.a and used_cents=8500 and authorized_cents-used_cents-returned_cents=1500);
  assert (select count(*) from sgi.activations where org_id=x.a and not enabled)=8;

  -- Uma projeção incompatível também impede a retirada.
  alter view sgi.module_open_revisions rename column org_id to wrong_column;
  perform pg_temp.expect_module_error(format('select pg_temp.save_modules(%L,%L)',x.c,'{finance,vehicle_registry}'),'DEPENDENCY_UNAVAILABLE');
  -- Uma inclusão continua possível mesmo com a fonte indisponível.
  key := gen_random_uuid();
  select revision into old_revision from sgi.companies where id=x.c;
  result := pg_temp.save_modules(x.c,'{finance,vehicle_registry,allocation,maintenance}',old_revision,key);
  update sgi.platform_principals set enabled=false where subject=x.actor;
  perform pg_temp.expect_module_error(format('select pg_temp.save_modules(%L,%L,%s,%L)',x.c,
    '{finance,vehicle_registry,allocation,maintenance}',old_revision,key),'ACTION_FORBIDDEN');
  assert result->'capability_codes'='["allocation","finance","maintenance","vehicle_registry"]'::jsonb;
end $$;

-- Falha depois da escrita do conjunto e da auditoria: tudo volta ao estado anterior.
create function pg_temp.fail_module_receipt() returns trigger language plpgsql as $$
begin
  if new.operation='modules' then raise exception 'TEST_RECEIPT_FAILURE'; end if;
  return new;
end $$;
create trigger test_receipt_failure before insert on sgi.platform_receipts
  for each row execute function pg_temp.fail_module_receipt();
do $$
declare x module_test_context; snap_a jsonb; snap_b jsonb; events bigint; receipts bigint;
begin
  select * into x from module_test_context;
  update sgi.platform_principals set enabled=true where subject=x.actor;
  x.provider := gen_random_uuid();
  insert into auth.sessions(id,user_id,created_at,updated_at) values(x.provider,x.actor,now(),now());
  insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,otp_verified_at)
    values(x.provider::text,x.provider,x.actor,'platform',1,now());
  update module_test_context set provider=x.provider;
  snap_a:=sgi.platform_modules(x.provider,x.actor,x.a);
  snap_b:=sgi.platform_modules(x.provider,x.actor,x.b);
  select count(*) into events from sgi.platform_audit where org_id=x.a;
  select count(*) into receipts from sgi.platform_receipts where target_id=x.a;
  perform pg_temp.expect_module_error(format('select pg_temp.save_modules(%L,%L)',x.a,'{finance}'),'TEST_RECEIPT_FAILURE');
  assert sgi.platform_modules(x.provider,x.actor,x.a)=snap_a;
  assert sgi.platform_modules(x.provider,x.actor,x.b)=snap_b;
  assert (select count(*) from sgi.platform_audit where org_id=x.a)=events;
  assert (select count(*) from sgi.platform_receipts where target_id=x.a)=receipts;
end $$;
rollback;
