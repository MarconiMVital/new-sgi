-- Ensaios locais isolados. A transação não deixa empresas, identidades, recibos ou mensagens.
begin;
set local plpgsql.check_asserts=on;
create function pg_temp.expect_platform_error(statement text, expected text) returns void
language plpgsql as $$
begin
  execute statement;
  raise exception 'O comando deveria ter sido recusado com %',expected;
exception when others then
  if sqlerrm <> expected then raise; end if;
end $$;

do $test$
declare
  actor uuid := gen_random_uuid();
  provider uuid := gen_random_uuid();
  subject_id uuid := gen_random_uuid();
  session_a uuid := gen_random_uuid();
  session_a2 uuid := gen_random_uuid();
  session_b uuid := gen_random_uuid();
  create_key uuid := gen_random_uuid();
  setup_key uuid := gen_random_uuid();
  fixture_code text := 'F'||upper(left(replace(create_key::text,'-',''),11));
  admin_email text := subject_id::text||'@sgi.example';
  company uuid; other_company uuid; legacy uuid;
  stale_job uuid; delivery_id uuid; first_account uuid; provision_job uuid; unit uuid; employee uuid;
  found_company jsonb; create_data jsonb; setup jsonb; saved jsonb;
  revision int; i int; global_count int := 0; page jsonb; page_query jsonb := '{"limit":100}';
begin
  assert not has_function_privilege('anon','sgi.platform_command(uuid,uuid,text,uuid,jsonb,uuid)','EXECUTE');
  assert not has_function_privilege('authenticated','sgi.reserve_first_admin(uuid,uuid,sgi.companies,jsonb,uuid)','EXECUTE');
  assert not has_table_privilege('sgi_auth_broker','sgi.provisioning','SELECT');
  assert not has_table_privilege('sgi_auth_login','sgi.departments','UPDATE');
  assert sgi.valid_cnpj('11222333000181') and sgi.valid_cnpj('12ABC34501DE35');
  assert not sgi.valid_cnpj('11222333000180') and not sgi.valid_cnpj('00000000000000');
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@sgi.example',now()),(subject_id,admin_email,now());
  insert into auth.sessions(id,user_id,created_at,updated_at) values
    (provider,actor,now(),now()),(session_a,subject_id,now(),now()),(session_a2,subject_id,now(),now()),(session_b,subject_id,now(),now());
  insert into sgi.identities(subject) values(actor),(subject_id);
  insert into sgi.platform_principals(subject) values(actor);
  insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,otp_verified_at)
    values(gen_random_uuid()::text,provider,actor,'platform',1,now());

  create_data:=jsonb_build_object('company_code',lower(fixture_code),'name','Empresa de teste','cnpj','11222333000181');
  found_company:=sgi.platform_command(provider,actor,'create',null,create_data,create_key);
  company := (found_company->>'id')::uuid;
  assert found_company->>'company_code'=fixture_code and found_company->>'provisioning_state'='new';
  assert found_company=sgi.platform_command(provider,actor,'create',null,create_data,create_key);
  perform pg_temp.expect_platform_error(format('select sgi.platform_command(%L,%L,%L,null,%L,%L)',
    provider,actor,'create',create_data||'{"name":"Outra"}',create_key),'IDEMPOTENCY_CONFLICT');
  perform pg_temp.expect_platform_error(format('select sgi.platform_command(%L,%L,%L,null,%L,%L)',
    provider,actor,'create',create_data||jsonb_build_object('company_code',fixture_code),gen_random_uuid()),'COMPANY_CODE_TAKEN');
  perform pg_temp.expect_platform_error(format('select sgi.platform_command(%L,%L,%L,null,%L,%L)',
    provider,actor,'create',create_data||'{"company_code":"AB"}',gen_random_uuid()),'VALIDATION_FAILED');
  perform pg_temp.expect_platform_error(format('select sgi.platform_command(%L,%L,%L,null,%L,%L)',
    provider,actor,'create',create_data||'{"company_code":"ABCDEFGHIJKLM"}',gen_random_uuid()),'VALIDATION_FAILED');
  perform pg_temp.expect_platform_error(format('update sgi.companies set company_code=%L where id=%L','XYZ',company),'INVALID_INPUT');
  perform pg_temp.expect_platform_error(format('delete from sgi.companies where id=%L',company),'ACTION_FORBIDDEN');

  if not exists(select from sgi.companies where company_code='F03') then
    assert sgi.platform_command(provider,actor,'create',null,create_data||'{"company_code":"f03"}',gen_random_uuid())->>'company_code'='F03';
  end if;
  revision := (found_company->>'revision')::int;
  found_company:=sgi.platform_command(provider,actor,'edit',company,jsonb_build_object('name','Nova razão','revision',revision),gen_random_uuid());
  assert (found_company->>'revision')::int=revision+1 and found_company->>'name'='Nova razão';
  perform pg_temp.expect_platform_error(format('select sgi.platform_command(%L,%L,%L,%L,%L,%L)',
    provider,actor,'edit',company,jsonb_build_object('name','Outra','revision',revision),gen_random_uuid()),'STALE_REVISION');
  revision := revision+1;
  insert into sgi.municipalities(ibge_code,name,uf,source_version) values('9999901','Município Sintético','SP','ensaio');
  assert sgi.platform_command(provider,actor,'cities',null,'{"query":"municipio sintetic","uf":"SP"}',null)->'items'->0->>'code'='9999901';
  setup := jsonb_build_object('revision',revision,'headquarters',jsonb_build_object('name','Matriz','city','9999901'),
                             'employee',jsonb_build_object('full_name','Primeiro colaborador','email',admin_email));
  perform pg_temp.expect_platform_error(format('select sgi.platform_command(%L,%L,%L,%L,%L,%L)',
    provider,actor,'setup',company,jsonb_set(setup,'{employee,email}',to_jsonb(actor::text||'@sgi.example')),gen_random_uuid()),'ACTION_FORBIDDEN');
  found_company:=sgi.platform_command(provider,actor,'setup',company,setup,setup_key);
  assert found_company->>'provisioning_state'='reserved';
  assert (select count(*) from sgi.departments where org_id=company)=7;
  assert (select count(*) from sgi.vehicle_catalog_entries where org_id=company and kind='ownership')=7;
  assert (select count(*) from sgi.vehicle_catalog_entries where org_id=company and kind='vehicle_type')=9;
  select job_id,headquarters_id,employee_id into provision_job,unit,employee from sgi.provisioning where org_id=company;
  assert (select known from public.sgi_begin_provision(provision_job));
  perform public.sgi_finish_provision(provision_job,true);
  select account_id into first_account from sgi.provisioning where org_id=company;
  assert first_account is not null;
  update sgi.departments set name='Direção personalizada' where org_id=company and code='board';
  update sgi.vehicle_catalog_entries set is_active=false where org_id=company and code='bus';
  found_company:=sgi.platform_command(provider,actor,'setup',company,setup,setup_key);
  assert found_company->>'provisioning_state'='complete' and found_company->>'delivery_state'='pending';
  assert (select count(*) from sgi.units where org_id=company)=1;
  assert (select count(*) from sgi.employees where org_id=company)=1;
  assert (select count(*) from sgi.accounts where org_id=company)=1;
  assert (select count(*) from sgi.authority_assignments where org_id=company)=1;
  assert (select name from sgi.departments where org_id=company and code='board')='Direção personalizada';
  assert not (select is_active from sgi.vehicle_catalog_entries where org_id=company and code='bus');
  assert not (found_company ?| array['email','employee','account_id','handle','password','subject','job_id']);
  perform pg_temp.expect_platform_error(format('select sgi.platform_command(%L,%L,%L,%L,%L,%L)',
    provider,actor,'setup',company,setup,gen_random_uuid()),'INITIAL_SETUP_COMPLETE');
  assert not has_function_privilege('authenticated','sgi.platform_setup_status(uuid,uuid,uuid)','EXECUTE');
  assert not has_function_privilege('sgi_auth_broker','public.sgi_finish_platform_delivery_v2(uuid,text,text,text)','EXECUTE');
  assert has_function_privilege('service_role','public.sgi_finish_platform_delivery_v2(uuid,text,text,text)','EXECUTE');
  assert not (found_company ? 'delivery_reason');
  select id into strict delivery_id from sgi.platform_deliveries where org_id=company;
  perform * from public.sgi_claim_platform_delivery(delivery_id);
  perform pg_temp.expect_platform_error(format('select public.sgi_finish_platform_delivery_v2(%L,%L,null,null)',delivery_id,'accepted'),'INVALID_INPUT');
  perform public.sgi_finish_platform_delivery_v2(delivery_id,'uncertain',null,'unknown_acceptance');
  saved:=sgi.platform_setup_status(provider,actor,company);
  assert saved->>'delivery_state'='uncertain' and not (saved->>'retry_allowed')::boolean;
  perform pg_temp.expect_platform_error(format('select sgi.platform_command(%L,%L,%L,%L,%L,%L)',
    provider,actor,'resume',company,jsonb_build_object('revision',found_company->'revision'),gen_random_uuid()),'STATE_CONFLICT');
  perform sgi.reconcile_platform_delivery(delivery_id,false,'fixture-provedor-sem-aceite');
  saved:=sgi.platform_command(provider,actor,'resume',company,jsonb_build_object('revision',found_company->'revision'),gen_random_uuid());
  perform * from public.sgi_claim_platform_delivery(delivery_id);
  perform public.sgi_finish_platform_delivery_v2(delivery_id,'failed',null,'ip_denied');
  saved:=sgi.platform_setup_status(provider,actor,company);
  assert saved->>'delivery_reason'='ip_denied' and saved->>'provision_job_state'='done';
  assert (saved->>'retry_allowed')::boolean and not (saved ?| array['destination','email','subject','job_id','provider_ref']);
  saved:=sgi.platform_command(provider,actor,'resume',company,jsonb_build_object('revision',found_company->'revision'),gen_random_uuid());
  assert (sgi.platform_setup_status(provider,actor,company)->>'delivery_reason') is null;
  assert saved->>'delivery_state'='pending' and (select count(*) from sgi.platform_deliveries where org_id=company)=1;
  assert (select account_id from sgi.provisioning where org_id=company)=first_account;


  -- O expurgo não remove a unicidade da configuração nem a prova do conteúdo original.
  assert not has_function_privilege('sgi_auth_broker','sgi.expire_platform_receipts()','EXECUTE');
  update sgi.platform_receipts set created_at=statement_timestamp()-interval '24 hours'
    where (platform_actor,command_key) in ((actor,create_key),(actor,setup_key));
  perform sgi.expire_platform_receipts();
  assert not exists(select from sgi.platform_receipts where platform_actor=actor and command_key=create_key);
  assert exists(select from sgi.platform_receipts where platform_actor=actor and operation='resume');
  assert exists(select from sgi.platform_receipts where platform_actor=actor and command_key=setup_key and result='{}'::jsonb);
  assert sgi.platform_command(provider,actor,'setup',company,setup,setup_key)=found_company;
  perform pg_temp.expect_platform_error(format('select sgi.platform_command(%L,%L,%L,%L,%L,%L)',
    provider,actor,'setup',company,jsonb_set(setup,'{employee,full_name}','"Outra pessoa"'),setup_key),'IDEMPOTENCY_CONFLICT');
  perform pg_temp.expect_platform_error(format('select sgi.platform_command(%L,%L,%L,null,%L,%L)',
    provider,actor,'create',create_data,create_key),'COMPANY_CODE_TAKEN');
  assert (select account_id from sgi.provisioning where org_id=company)=first_account;

  -- Três unidades permanecem uma linha no cadastro global.
  for i in 1..2 loop
    insert into sgi.units(org_id,name,kind,city) values(company,'Filial '||i,'branch','9999901');
  end loop;
  loop
    page := sgi.platform_command(provider,actor,'list',null,page_query,null);
    global_count := global_count + (select count(*) from jsonb_array_elements(page->'items') e where e->>'id'=company::text);
    exit when page->>'next_cursor' is null;
    page_query := jsonb_build_object('cursor',page->>'next_cursor','limit',100);
  end loop;
  assert global_count=1;
  update sgi.accounts set state='active',verified_at=now() where id=first_account;
  assert (sgi.platform_command(provider,actor,'detail',company,'{}',null)->>'activated')::boolean;
  insert into sgi.sessions(handle_digest,provider_session_id,subject,org_id,account_id,generation,role,credential_version,otp_verified_at)
    values (session_a::text,session_a,subject_id,company,first_account,1,'admin',1,now()),
           (session_a2::text,session_a2,subject_id,company,first_account,1,'admin',1,now());
  insert into sgi.companies(company_code,name) values('B'||right(fixture_code,11),'B') returning id into other_company;
  insert into sgi.units(org_id,name) values(other_company,'Matriz') returning id into unit;
  insert into sgi.employees(org_id,name,unit_id) values(other_company,'Pessoa',unit) returning id into employee;
  insert into sgi.accounts(org_id,employee_id,subject,state,verified_at) values(other_company,employee,subject_id,'active',now()) returning id into first_account;
  insert into sgi.authority_assignments(org_id,account_id,kind) values(other_company,first_account,'company_admin');
  insert into sgi.sessions(handle_digest,provider_session_id,subject,org_id,account_id,generation,role,credential_version,otp_verified_at)
    values(session_b::text,session_b,subject_id,other_company,first_account,1,'admin',1,now());
  insert into sgi.employees(org_id,unit_id,name) values(other_company,unit,'Colaborador de B') returning id into employee;
  assert exists(select from sgi.session_scope(session_b,subject_id));
  saved:=sgi.platform_command(provider,actor,'suspend',company,jsonb_build_object('revision',found_company->'revision'),gen_random_uuid());
  assert saved->>'status'='suspended';
  assert (select count(*) from sgi.sessions where org_id=company and revocation_reason='suspended')=2;
  assert not exists(select from sgi.session_scope(session_a,subject_id));
  assert not exists(select from sgi.session_scope(session_a2,subject_id));
  assert exists(select from sgi.session_scope(session_b,subject_id));
  assert not sgi.request_account(session_a,subject_id,employee,admin_email);
  assert sgi.request_account(session_b,subject_id,employee,gen_random_uuid()::text||'@sgi.example');
  assert exists(select from sgi.account_provisions where (org_id,employee_id,actor_session)=(other_company,employee,session_b));
  perform sgi.platform_command(provider,actor,'reactivate',company,jsonb_build_object('revision',saved->'revision'),gen_random_uuid());
  assert (select generation from sgi.companies where id=company)=2;
  assert not (sgi.platform_setup_status(provider,actor,company)->>'retry_allowed')::boolean;
  perform pg_temp.expect_platform_error(format('select sgi.platform_setup_status(%L,%L,%L)',
    session_b,subject_id,company),'ACTION_FORBIDDEN');
  assert not exists(select from sgi.session_scope(session_a,subject_id));
  assert exists(select from sgi.session_scope(session_b,subject_id));
  perform pg_temp.expect_platform_error(format('select sgi.platform_command(%L,%L,%L,%L,%L,null)',
    session_b,subject_id,'detail',company,'{}'),'ACTION_FORBIDDEN');

  -- Uma verificação histórica não basta para indicar que o acesso está ativo.
  update sgi.accounts set login_enabled=false where org_id=company;
  assert not (sgi.platform_command(provider,actor,'detail',company,'{}',null)->>'activated')::boolean;

  -- O lote de conciliação fornece os IDs da origem e do destino em contexto privado.
  insert into sgi.companies(company_code,name) values('L'||right(fixture_code,11),'Legado') returning id into legacy;
  insert into sgi.units(org_id,name) values(legacy,'Matriz conciliada') returning id into unit;
  insert into sgi.employees(org_id,unit_id,name) values(legacy,unit,'Pessoa conciliada') returning id into employee;
  setup:=jsonb_set(setup,'{revision}','1');
  perform pg_temp.expect_platform_error(format('select sgi.platform_command(%L,%L,%L,%L,%L,%L)',
    provider,actor,'setup',legacy,setup,gen_random_uuid()),'STATE_CONFLICT');
  insert into sgi.initial_migration_matches values(legacy,'bubble-fixture','v1','matriz-origem','pessoa-origem',unit,employee);
  perform sgi.platform_command(provider,actor,'setup',legacy,setup,gen_random_uuid());
  assert exists(select from sgi.provisioning where org_id=legacy and headquarters_id=unit and employee_id=employee);
  assert (select count(*) from sgi.employees where org_id=legacy)=1;
  -- A empresa suspende com o primeiro vínculo pendente. A resposta antiga não finaliza a nova tentativa.
  select job_id into strict stale_job from sgi.provisioning where org_id=legacy;
  saved:=sgi.platform_command(provider,actor,'detail',legacy,'{}',null);
  saved:=sgi.platform_command(provider,actor,'suspend',legacy,jsonb_build_object('revision',saved->'revision'),gen_random_uuid());
  assert not (sgi.platform_setup_status(provider,actor,legacy)->>'retry_allowed')::boolean;
  saved:=sgi.platform_command(provider,actor,'reactivate',legacy,jsonb_build_object('revision',saved->'revision'),gen_random_uuid());
  assert (sgi.platform_setup_status(provider,actor,legacy)->>'retry_allowed')::boolean;
  insert into sgi.accounts(org_id,employee_id,subject) values(legacy,employee,subject_id) returning id into first_account;
  insert into sgi.authority_assignments(org_id,account_id,kind) values(legacy,first_account,'company_admin');
  saved:=sgi.platform_command(provider,actor,'resume',legacy,jsonb_build_object('revision',saved->'revision'),gen_random_uuid());
  select job_id into strict provision_job from sgi.provisioning where org_id=legacy and generation=2;
  assert provision_job<>stale_job;
  perform public.sgi_finish_provision(stale_job,false);
  perform public.sgi_finish_provision(stale_job,true);
  assert (select state='pending' from sgi.account_provisions where id=provision_job);
  perform sgi.platform_command(provider,actor,'resume',legacy,jsonb_build_object('revision',saved->'revision'),gen_random_uuid());
  assert (select count(*) from sgi.account_provisions where org_id=legacy and state='pending')=1;
  perform public.sgi_finish_provision(provision_job,true);
  assert (select account_id=first_account and employee_id=employee and headquarters_id=unit and state='complete' from sgi.provisioning where org_id=legacy);
  assert (select count(*) from sgi.accounts where org_id=legacy)=1;
  assert (select count(*) from sgi.platform_deliveries where org_id=legacy and kind='first_access')=1;
  -- Mesmo após criar a conta, uma fila antiga ainda não enviada é recuperável.
  saved:=sgi.platform_command(provider,actor,'detail',legacy,'{}',null);
  saved:=sgi.platform_command(provider,actor,'suspend',legacy,jsonb_build_object('revision',saved->'revision'),gen_random_uuid());
  saved:=sgi.platform_command(provider,actor,'reactivate',legacy,jsonb_build_object('revision',saved->'revision'),gen_random_uuid());
  assert (sgi.platform_setup_status(provider,actor,legacy)->>'retry_allowed')::boolean;
  perform sgi.platform_command(provider,actor,'resume',legacy,jsonb_build_object('revision',saved->'revision'),gen_random_uuid());
  assert (select generation=3 and state='pending' from sgi.platform_deliveries where org_id=legacy);
  -- Revogar o principal precisa impedir o replay de um cadastro já aceito.
  delete from sgi.platform_principals where subject=actor;
  perform pg_temp.expect_platform_error(format('select sgi.platform_command(%L,%L,%L,null,%L,%L)',
    provider,actor,'create',create_data,create_key),'ACTION_FORBIDDEN');
end $test$;
rollback;
