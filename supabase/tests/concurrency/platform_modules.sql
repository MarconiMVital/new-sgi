-- Executar exclusivamente pelo script que cria o banco descartável.
do $$begin
  if current_database() !~ '^sgi_module_race_[a-f0-9]{32}$' then raise exception 'Banco de ensaio obrigatório'; end if;
end$$;
set plpgsql.check_asserts = on;
set statement_timeout = '20s';
create extension dblink;
create schema race;
create table race.context as
select gen_random_uuid() as platform_actor, gen_random_uuid() as platform_session,
       gen_random_uuid() as member_actor, gen_random_uuid() as member_session,
       gen_random_uuid() as company, gen_random_uuid() as unit_id,
       gen_random_uuid() as employee_id, gen_random_uuid() as account_id;
insert into auth.users(id,email,email_confirmed_at)
select actor, actor::text || '@sgi.example', now() from race.context,
  lateral unnest(array[platform_actor,member_actor]) actor;
insert into auth.sessions(id,user_id,created_at,updated_at)
select platform_session,platform_actor,now(),now() from race.context
union all select member_session,member_actor,now(),now() from race.context;
insert into sgi.identities(subject) select id from auth.users;
insert into sgi.platform_principals(subject) select platform_actor from race.context;
insert into sgi.companies(id,company_code,name) select company,'RACE','Empresa sintética' from race.context;
insert into sgi.units(id,org_id,name) select unit_id,company,'Matriz' from race.context;
insert into sgi.employees(id,org_id,unit_id,name) select employee_id,company,unit_id,'Pessoa sintética' from race.context;
insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at)
select account_id,company,employee_id,member_actor,'active',now() from race.context;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,otp_verified_at)
select platform_session::text,platform_session,platform_actor,'platform',1,now() from race.context;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation)
select member_session::text,member_session,member_actor,'member',1,company,account_id,1 from race.context;

create view sgi.module_open_trips as select org_id from sgi.requests where false;
create view sgi.module_open_receipts as select org_id from sgi.requests where false;
insert into sgi.municipalities(ibge_code,name,uf,source_version) values('1100015','Alta Floresta','RO','Ensaio');
select sgi.seed_company_catalogs(company) from race.context;
insert into sgi.memberships(org_id,account_id,group_id)
 select company,account_id,g.id from race.context join sgi.groups g on g.org_id=company and g.template_code='requester';
insert into sgi.projects(org_id,code,label,is_internal) select company,'P12','Viagem',true from race.context;

create function race.configure(revision int, enable_logistics boolean) returns jsonb
language sql as $$
  select sgi.set_platform_modules(platform_session, platform_actor, company,
    jsonb_build_object('revision',revision,'capability_codes',
      array['vehicle_registry','hr','employee_directory','finance','logistics_expenses'] ||
      case when enable_logistics then array['logistics'] else '{}'::text[] end),
    gen_random_uuid())
  from race.context
$$;
create function race.open_request() returns uuid language sql as $$
  select (sgi.request_command(member_session,member_actor,'requests.create',null,jsonb_build_object(
    'kind','people','origin','1100015','destination','1100015','departure_date','2026-12-20','departure_time','08:00',
    'project_ids',array[p.id],'employee_ids',array[employee_id],'same_vehicle',true,'common_type','car',
    'mobilized',false,'needs_lodging',false,'needs_allowance',false,'allowances','[]'::jsonb
  ),gen_random_uuid())->>'id')::uuid from race.context join sgi.projects p on p.org_id=company and p.code='P12'
$$;

-- Confirmar a contenção real pela árvore de locks antes de liberar a primeira
-- conexão. Nenhum cenário depende da velocidade de inicialização da segunda.
create function pg_temp.start_waiter(command text) returns void language plpgsql as $$
declare
  waiter int;
  deadline timestamptz := clock_timestamp() + interval '5 seconds';
begin
  perform dblink_connect('waiter',format('dbname=%I user=%I options=%L',current_database(),current_user,'-c statement_timeout=15000'));
  select pid into waiter from dblink('waiter','select pg_backend_pid()') as result(pid int);
  assert dblink_send_query('waiter',command) = 1;
  while not pg_backend_pid() = any(pg_blocking_pids(waiter)) loop
    if dblink_is_busy('waiter') = 0 then
      perform value from dblink_get_result('waiter') as result(value text);
      raise exception 'A segunda conexão confirmou sem disputar o bloqueio';
    end if;
    if clock_timestamp() > deadline then raise exception 'A segunda conexão não disputou o bloqueio esperado'; end if;
    perform pg_sleep(0.01);
  end loop;
end$$;
create function pg_temp.expect_error(expected text) returns void language plpgsql as $$
begin
  begin
    perform value from dblink_get_result('waiter') as result(value text);
    raise exception 'A segunda conexão deveria falhar com %',expected;
  exception when others then
    if sqlerrm <> expected then raise; end if;
  end;
  perform dblink_disconnect('waiter');
end$$;

-- Duas confirmações concorrentes sobre a revisão 1.
begin;
select race.configure(1,true);
select pg_temp.start_waiter('select race.configure(1,false)');
commit;
select pg_temp.expect_error('STALE_REVISION');
do $$begin
  assert (select revision=2 from sgi.companies);
  assert (select count(*)=1 from sgi.platform_receipts);
end$$;

-- O produtor confirma primeiro. A remoção reavalia a fonte após obter o lock.
begin;
select race.open_request();
select pg_temp.start_waiter('select race.configure(2,false)');
commit;
select pg_temp.expect_error('WORK_PENDING');
do $$begin
  assert (select count(*)=1 from sgi.module_open_requests);
  assert (select revision=2 from sgi.companies);
end$$;

-- Com a pendência resolvida, a desativação confirma primeiro. O produtor
-- que estava aguardando não pode mais criar trabalho para a função retirada.
-- Encerrar a obrigação da fixture para testar a ordem inversa dos locks.
update sgi.requests set state='rejected' where org_id=(select company from race.context);
begin;
select race.configure(2,false);
select pg_temp.start_waiter('select race.open_request()');
commit;
select pg_temp.expect_error('FEATURE_DISABLED');
do $$begin
  assert not exists(select from sgi.module_open_requests);
  assert (select revision=3 from sgi.companies);
  assert (select count(*)=2 from sgi.platform_receipts);
  assert (select count(*)=2 from sgi.platform_audit);
end$$;
\echo 'Concorrência de revisão e de pendências validada em duas conexões.'
