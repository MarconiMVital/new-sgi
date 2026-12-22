-- Duas conexões reais: a filial que abriu a ficha perde a escrita de serviço no commit da transferência.
select pgmq.create('sgi_fleet_notices');
create table race.fleet as select gen_random_uuid() org,gen_random_uuid() unit_b,gen_random_uuid() unit_a,
  gen_random_uuid() hq,gen_random_uuid() account,gen_random_uuid() employee,gen_random_uuid() person,
  gen_random_uuid() sid,gen_random_uuid() team,gen_random_uuid() intent,null::uuid vehicle;
insert into sgi.companies(id,company_code,name) select org,'FLRACE','Frota concorrente' from race.fleet;
select sgi.seed_company_catalogs(org) from race.fleet;
insert into sgi.units(id,org_id,name,kind,city) select id,org,unit_name,unit_kind,'3550308' from race.fleet cross join lateral
  (values (hq,'Matriz','headquarters'),(unit_a,'A','branch'),(unit_b,'B','branch')) u(id,unit_name,unit_kind);
insert into auth.users(id,email,email_confirmed_at) select person,person::text||'@sgi.example',now() from race.fleet;
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,person,now(),now() from race.fleet;
insert into sgi.identities(subject) select person from race.fleet;
insert into sgi.employees(id,org_id,unit_id,name) select employee,org,unit_b,'Gerente B' from race.fleet;
insert into sgi.accounts(id,org_id,subject,employee_id,state,verified_at) select account,org,person,employee,'active',now() from race.fleet;
insert into sgi.sessions(org_id,account_id,subject,provider_session_id,role,credential_version,generation,handle_digest)
select org,account,person,sid,'member',1,1,sid::text from race.fleet;
insert into sgi.groups(org_id,id,name) select org,team,'Grupo delegado' from race.fleet;
insert into sgi.grants(org_id,group_id,permission_code,scope,unit_id)
select org,team,code,scope_code,unit from race.fleet cross join lateral
(values('service.write','unit',unit_b),('fleet.write','org',null::uuid)) rights(code,scope_code,unit);
insert into sgi.memberships(org_id,group_id,account_id) select org,team,account from race.fleet;
insert into sgi.activations(org_id,capability_id,enabled) select org,id,true from race.fleet cross join sgi.capabilities
  where code in ('maintenance','vehicle_registry') on conflict(org_id,capability_id) do update set enabled=true;
create function race.create_vehicle(key uuid) returns jsonb language sql as $$
select sgi.fleet_command(sid,person,'vehicles.create',null,jsonb_build_object('plate','RAC1234','unit_id',unit_b,
  'model','Veículo','make','Teste','ownership','owned'),key) from race.fleet
$$;
begin;
update race.fleet set vehicle=(race.create_vehicle(intent)->>'id')::uuid;
select pg_temp.start_waiter('select race.create_vehicle(intent) from race.fleet');
commit;
select value from dblink_get_result('waiter') as r(value jsonb);
select dblink_disconnect('waiter');
do $$begin
 assert (select count(*)=1 from sgi.vehicles v join race.fleet r on r.org=v.org_id);
 assert (select count(*)=2 from sgi.lead_outbox o join race.fleet r on o.org_id=r.org and kind='fleet.change');
 assert (select sgi.require_vehicle_service_scope(sid,person,vehicle)=unit_b from race.fleet);
end $$;
begin;
select sgi.fleet_command(sid,person,'vehicles.update',vehicle,jsonb_build_object('unit_id',unit_a,'revision',1),gen_random_uuid()) from race.fleet;
select pg_temp.start_waiter('select sgi.require_vehicle_service_scope(sid,person,vehicle) from race.fleet');
commit;
select pg_temp.expect_error('ACTION_FORBIDDEN');
do $$begin
 assert (select count(*)=4 from sgi.lead_outbox o join race.fleet r on o.org_id=r.org and kind='fleet.change');
 assert (select count(*)=2 from sgi.vehicle_history h join race.fleet r on h.vehicle_id=r.vehicle);
end $$;
\echo 'Repetição concorrente de criação e edição local aberta antes da transferência verificadas.'

-- A publicação aguarda a reserva sem impedir a conclusão ou o cancelamento que já a detêm.
create table race.document_reservations (operation text primary key, id uuid not null default gen_random_uuid());
insert into race.document_reservations(operation) values ('complete'),('cancel');
insert into sgi.files(org_id,id,purpose,state,size_bytes,media_type,name,digest,inspected_at,
  provider_session,reserved_by,reserved_subject,requested_parent,expires_at,draft_handle_digest,ticket_digest)
select r.org,d.id,'vehicle_document','approved',3,'application/pdf','Certificado.pdf',repeat('a',64),now(),
  r.sid,r.account,r.person,r.vehicle,statement_timestamp()+interval '24 hours',repeat('b',64),
  encode(sha256(convert_to(d.id::text,'UTF8')),'hex')
from race.fleet r cross join race.document_reservations d;
create function race.publish_document(which text, revision int) returns jsonb language sql as $$
  select sgi.fleet_command(r.sid,r.person,'vehicles.document',r.vehicle,jsonb_build_object(
    'revision',$2,'name','Certificado','kind','crlv','reference_year',2026,'file_id',d.id,'draft_handle_digest',repeat('b',64)
  ),gen_random_uuid()) from race.fleet r cross join race.document_reservations d where d.operation=which
$$;
begin;
select f.id from sgi.files f join race.document_reservations d on d.operation='complete' and f.id=d.id for update of f;
select pg_temp.start_waiter($q$select race.publish_document('complete',2)$q$);
select sgi.file_command(r.sid,r.person,'complete',d.id,'{}',gen_random_uuid())
  from race.fleet r cross join race.document_reservations d where d.operation='complete';
commit;
select result from dblink_get_result('waiter') as q(result jsonb);
select dblink_disconnect('waiter');
begin;
select f.id from sgi.files f join race.document_reservations d on d.operation='cancel' and f.id=d.id for update of f;
select pg_temp.start_waiter($q$select race.publish_document('cancel',3)$q$);
select sgi.file_command(r.sid,r.person,'cancel',d.id,'{}',gen_random_uuid())
  from race.fleet r cross join race.document_reservations d where d.operation='cancel';
commit;
select pg_temp.expect_error('STATE_CONFLICT');
do $$begin
 assert (select v.revision=3 from race.fleet r join sgi.vehicles v on r.vehicle=v.id);
 assert (select count(*)=1 from race.fleet r join sgi.vehicle_documents d on r.vehicle=d.vehicle_id);
 assert (select count(*)=6 from race.fleet r join sgi.lead_outbox o on r.org=o.org_id and kind='fleet.change');
 assert (select f.state='linked' from race.document_reservations d join sgi.files f on f.id=d.id where d.operation='complete');
 assert (select f.state='cancelled' from race.document_reservations d join sgi.files f on f.id=d.id where d.operation='cancel');
end $$;
-- O banco de concorrência compartilha a fila com a suíte de arquivos que vem depois.
delete from sgi.files f using race.document_reservations d where f.id=d.id and d.operation='cancel';
\echo 'Documento publicado após conclusão e cancelamento preservado antes da publicação, em duas conexões.'
