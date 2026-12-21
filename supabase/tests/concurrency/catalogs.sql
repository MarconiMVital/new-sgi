-- As operações usam a mesma primitiva SQL que receberá os vínculos reais nas SPECs 11–13.
create table race.catalog_context as
  select gen_random_uuid() company, gen_random_uuid() client, gen_random_uuid() first_project,
         gen_random_uuid() second_project, gen_random_uuid() third_project;
insert into sgi.companies(id,company_code,name) select company,'CATRACE','Cadastros concorrentes' from race.catalog_context;
select sgi.seed_vehicle_catalogs(company) from race.catalog_context;
insert into sgi.clients(id,org_id,name) select client,company,'Cliente' from race.catalog_context;
insert into sgi.projects(id,org_id,code,label,is_internal)
  select pid,company,code,code,true from race.catalog_context,
    lateral (values(first_project,'A'),(second_project,'B'),(third_project,'C')) projects(pid,code);

create table race.project_links (
  org_id uuid not null, project_id uuid not null, client_id uuid, is_internal boolean not null,
  foreign key(org_id,project_id) references sgi.projects(org_id,id),
  foreign key(org_id,client_id) references sgi.clients(org_id,id)
);
create function race.bind(pid uuid, expected jsonb default '{}') returns uuid language sql as $$
  insert into race.project_links
    select p.org_id,p.id,p.client_id,p.is_internal from race.catalog_context x
      cross join lateral sgi.bind_catalog_projects(x.company,array[pid],expected) p
    returning project_id
$$;
create function race.reclassify(pid uuid) returns jsonb language sql as $$
  select sgi.catalog_write(company,'projects',pid,jsonb_build_object('revision',1,'is_internal',false,'client_id',client))
    from race.catalog_context
$$;

-- Primeiro uso confirmado durante a tentativa de reclassificar.
begin;
select race.bind(first_project) from race.catalog_context;
select pg_temp.start_waiter('select race.reclassify(first_project) from race.catalog_context');
commit;
select pg_temp.expect_error('PROJECT_IN_USE');
delete from race.project_links;
do $$begin
  begin
    perform race.reclassify(first_project) from race.catalog_context;
    raise exception 'Desvincular permitiu reclassificar';
  exception when raise_exception then if sqlerrm<>'PROJECT_IN_USE' then raise; end if; end;
end$$;

-- A edição ganha. Com a revisão antiga o consumidor deve reabrir a escolha.
begin;
select race.reclassify(second_project) from race.catalog_context;
select pg_temp.start_waiter('select race.bind(second_project,jsonb_build_object(second_project,1)) from race.catalog_context');
commit;
select pg_temp.expect_error('STALE_REVISION');
do $$begin
  assert (select first_used_at is null from sgi.projects join race.catalog_context on id=second_project);
  assert not exists(select from race.project_links);
end$$;

-- Sem precondição de revisão o vínculo incorpora a classificação efetivamente relida.
begin;
select race.reclassify(third_project) from race.catalog_context;
select pg_temp.start_waiter('select race.bind(third_project) from race.catalog_context');
commit;
select value from dblink_get_result('waiter') as r(value uuid);
select dblink_disconnect('waiter');
do $$begin
  assert (select count(*)=1 from race.project_links l join race.catalog_context x
    on (l.org_id,l.project_id,l.client_id)=(x.company,x.third_project,x.client) and not l.is_internal);
end$$;

-- Enquanto a desativação está em curso, um novo vínculo espera e vê a opção inativa.
begin;
update sgi.vehicle_catalog_entries set is_active=false from race.catalog_context
  where org_id=company and kind='ownership' and code='owned';
select pg_temp.start_waiter($work$select sgi.bind_vehicle_options(company,'car','owned') from race.catalog_context$work$);
commit;
select pg_temp.expect_error('VALIDATION_FAILED');

-- Índices parciais arbitram criadores concorrentes no mesmo conjunto.
begin;
select sgi.catalog_write(company,'projects',null,'{"code":"P-104","label":"Primeiro","is_internal":true}')
  from race.catalog_context;
select pg_temp.start_waiter($work$
  select sgi.catalog_write(company,'projects',null,'{"code":" p-104 ","label":"Segundo","is_internal":true}')
    from race.catalog_context
$work$);
commit;
select pg_temp.expect_error('PROJECT_CODE_TAKEN');
\echo 'Primeira associação, revisão, desvínculo, desativação e código duplicado verificados em duas conexões.'

-- As mesmas gravações de unidade que concluem F06 ou criam filial disputam o lote nacional.
insert into sgi.municipalities(ibge_code,name,uf,source_version)
  values('1199999','Município sintético','RO','ensaio');
begin;
insert into sgi.units(org_id,name,kind,city)
  select company,'Primeira referência','headquarters','1199999' from race.catalog_context;
select pg_temp.start_waiter($work$
  update sgi.municipalities set is_active=false where ibge_code='1199999' returning ibge_code
$work$);
commit;
select code from dblink_get_result('waiter') as r(code text);
select dblink_disconnect('waiter');
-- A referência confirmada permanece e um nome pode mudar sem reativar o código.
update sgi.units set name='Referência histórica',city=city where city='1199999';
update sgi.municipalities set is_active=true where ibge_code='1199999';
begin;
update sgi.municipalities set is_active=false where ibge_code='1199999';
select pg_temp.start_waiter($work$
  insert into sgi.units(org_id,name,kind,city)
    select company,'Segunda referência','branch','1199999' from race.catalog_context returning id
$work$);
commit;
select pg_temp.expect_error('VALIDATION_FAILED');
do $$begin
  assert (select count(*)=1 from sgi.units where city='1199999' and name='Referência histórica');
end$$;
\echo 'Atribuição da unidade e desativação do município serializadas nas duas ordens.'
