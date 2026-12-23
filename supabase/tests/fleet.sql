-- Somente empresas sintéticas da transação no emulador. A 20 libera a placa em fixture controlada.
begin;
set local plpgsql.check_asserts=on;
create temp table tenants as select n,gen_random_uuid() org,gen_random_uuid() hq,gen_random_uuid() a,gen_random_uuid() b
from (values ('X'),('Y')) names(n);
insert into sgi.companies(id,name,company_code) select org,'Frota '||n,'FLEET'||n from tenants;
select sgi.seed_company_catalogs(org) from tenants;
insert into sgi.units(org_id,id,kind,city,name)
select org,id,kind,'3550308',name from tenants cross join lateral (values(hq,'headquarters','Matriz'),(a,'branch','A'),(b,'branch','B')) data(id,kind,name);
insert into sgi.activations(org_id,capability_id,enabled)
select org,c.id,true from tenants join sgi.capabilities c on c.code='vehicle_registry'
on conflict(org_id,capability_id) do update set enabled=true;
create temp table operators as select org,n,role_name,
  case role_name when 'local' then b when 'reader_a' then a when 'reader_b' then b else hq end unit,
  gen_random_uuid() sid,gen_random_uuid() subject,gen_random_uuid() emp,gen_random_uuid() account,gen_random_uuid() group_id
  from tenants cross join (values('local'),('matrix'),('reader_a'),('reader_b'),('none')) names(role_name);
insert into auth.users(id,email,email_confirmed_at) select subject,subject::text||'@sgi.example',now() from operators;
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,subject,now(),now() from operators;
insert into sgi.identities(subject) select subject from operators;
insert into sgi.employees(org_id,id,unit_id,name) select org,emp,unit,role_name from operators;
insert into sgi.accounts(org_id,id,subject,employee_id,state,verified_at)
  select org,account,subject,emp,'active',now() from operators;
insert into sgi.sessions(org_id,account_id,subject,provider_session_id,role,credential_version,generation,handle_digest)
select org,account,subject,sid,'member',1,1,sid::text from operators;
insert into sgi.groups(org_id,id,name) select org,group_id,role_name from operators;
insert into sgi.grants(org_id,group_id,permission_code,scope)
select org,group_id,case when role_name like 'reader_%' then 'fleet.read' else 'fleet.write' end,'org' from operators where role_name<>'none';
insert into sgi.memberships(org_id,group_id,account_id) select org,group_id,account from operators;
create function pg_temp.fleet(who text,op text,target uuid,body jsonb,key uuid default null,tenant text default 'X') returns jsonb language sql as $$
 select sgi.fleet_command(sid,subject,op,target,body,key) from operators where role_name=who and n=tenant
$$;
create function pg_temp.refuse(who text,op text,target uuid,body jsonb,key uuid,expected text) returns void language plpgsql as $$
begin
 begin perform pg_temp.fleet(who,op,target,body,key);
 exception when raise_exception then if sqlerrm=expected then return; end if; raise; end;
 raise exception 'Comando % admitido em desacordo com %',op,expected;
end $$;
do $$
declare x tenants:=(select t from tenants t where n='X'); y tenants:=(select t from tenants t where n='Y');
  base jsonb:=jsonb_build_object('plate','ABC-1234','make','Marca','model','Modelo','unit_id',x.b,'ownership','owned');
  vehicle uuid; other_vehicle uuid; intent uuid:=gen_random_uuid(); item jsonb; result jsonb; document jsonb;
  conflict_detail text; version int; series uuid; file1 uuid:=gen_random_uuid(); file2 uuid:=gen_random_uuid(); version2 uuid;
  client uuid:=gen_random_uuid(); project uuid:=gen_random_uuid(); internal uuid:=gen_random_uuid(); foreign_project uuid:=gen_random_uuid();
  today date:=(now() at time zone 'America/Sao_Paulo')::date; first_link uuid; split_time timestamptz; next_vehicle uuid;
  vtype text; own text; combinations int:=0; original uuid; generation_key uuid:=gen_random_uuid(); actor operators:=(select o from operators o where role_name='local' and n='X');
begin
 assert not has_table_privilege('authenticated','sgi.vehicles','insert');
 assert not has_function_privilege('anon','sgi.fleet_command(uuid,uuid,text,uuid,jsonb,uuid)','execute');
 assert not has_function_privilege('sgi_auth_login','sgi.fleet_save(uuid,uuid,uuid,uuid,text,uuid,jsonb,uuid)','execute');
 assert has_function_privilege('sgi_auth_login','sgi.fleet_command(uuid,uuid,text,uuid,jsonb,uuid)','execute');
 assert (select bool_and(relrowsecurity) from pg_class where oid in
   ('sgi.vehicles'::regclass,'sgi.vehicle_history'::regclass,'sgi.vehicle_documents'::regclass,'sgi.vehicle_projects'::regclass));
 perform pg_temp.refuse('none','vehicles.list',null,'{}',null,'ACTION_FORBIDDEN');
 perform pg_temp.refuse('reader_a','vehicles.create',null,base,intent,'ACTION_FORBIDDEN');
 perform pg_temp.refuse('local','vehicles.create',null,base-'ownership',intent,'VALIDATION_FAILED');
 perform pg_temp.refuse('local','vehicles.create',null,base-'unit_id',intent,'VALIDATION_FAILED');
 perform pg_temp.refuse('local','vehicles.create',null,base-'make',intent,'VALIDATION_FAILED');
 perform pg_temp.refuse('local','vehicles.create',null,base-'model',intent,'VALIDATION_FAILED');
 vehicle:=(pg_temp.fleet('local','vehicles.create',null,base,intent)->>'id')::uuid;
 assert (pg_temp.fleet('local','vehicles.create',null,base,intent)->>'id')::uuid=vehicle;
 perform pg_temp.refuse('local','vehicles.create',null,base||'{"plate":"XY-1234"}',intent,'IDEMPOTENCY_CONFLICT');
 perform pg_temp.refuse('matrix','vehicles.create',null,base||'{"plate":" abC 1234"}',gen_random_uuid(),'PLATE_TAKEN');
 other_vehicle:=(pg_temp.fleet('matrix','vehicles.create',null,base||jsonb_build_object('unit_id',y.hq),gen_random_uuid(),'Y')->>'id')::uuid;
 perform pg_temp.refuse('reader_b','vehicles.get',other_vehicle,'{}',null,'NOT_FOUND');
 perform pg_temp.refuse('matrix','vehicles.create',null,base||jsonb_build_object('unit_id',y.a),gen_random_uuid(),'NOT_FOUND');
 perform pg_temp.refuse('local','vehicles.get',vehicle,'{}',null,'ACTION_FORBIDDEN');
 assert pg_temp.fleet('local','vehicles.edit',vehicle,'{}')->'documents'='[]';
 result:=pg_temp.fleet('reader_a','vehicles.get',vehicle,'{}');
 assert result->>'municipality'='3550308' and result->>'vehicle_type' is null and result->'projects'='[]';
 perform pg_temp.fleet('local','vehicles.update',vehicle,'{"municipality":"3509502","revision":1}',gen_random_uuid());
 perform pg_temp.fleet('local','vehicles.update',vehicle,jsonb_build_object('unit_id',x.a,'revision',2),gen_random_uuid());
 perform pg_temp.refuse('matrix','vehicles.update',vehicle,'{"revision":2,"make":"Inesperado"}',gen_random_uuid(),'STALE_REVISION');
 result:=pg_temp.fleet('reader_b','vehicles.history',vehicle,'{}');
 assert jsonb_array_length(result)=3 and result->0->>'unit_name'='A' and result->1->>'unit_name'='B'
   and result->0->>'municipality'='3509502' and result->0->>'effective_at'=result->1->>'valid_until';
 assert (select count(*)=6 and bool_and(state='waiting_for_lead') from sgi.lead_outbox o where o.org_id=x.org and kind='fleet.change');
 perform pg_temp.fleet('matrix','vehicles.update',vehicle,'{"revision":3,"make":"Outra"}',gen_random_uuid());
 perform pg_temp.fleet('local','vehicles.update',vehicle,'{"revision":4,"make":"Outra"}',gen_random_uuid());
 assert (select count(*)=6 from sgi.lead_outbox o where o.org_id=x.org and kind='fleet.change');
 assert (select count(*)=4 from sgi.audit_events where changes->>'vehicle_id'=vehicle::text);
 insert into sgi.clients(org_id,id,name) values(x.org,client,'Cliente');
 insert into sgi.projects(org_id,id,code,label,is_internal,client_id) values
 (x.org,project,'P-104','Externo',false,client),(x.org,internal,'P-104','Interno',true,null),(y.org,foreign_project,'P-104','Estrangeiro',true,null);
 result:=pg_temp.fleet('matrix','selectors.projects',null,'{"purpose":"fleet","q":"P-104"}');
 assert jsonb_array_length(result)=2 and result @> jsonb_build_array(jsonb_build_object('id',project,'revision',1,'client_id',client));
 update sgi.projects set label='Externo revisado' where id=project;
 item:=jsonb_build_object('project_id',project,'valid_from',today);
 -- O identificador pode chegar em maiúsculas por API. A revisão deve continuar vinculada à mesma escolha.
 begin
   perform pg_temp.fleet('matrix','vehicles.update',vehicle,jsonb_build_object('revision',4,'projects',jsonb_build_array(
     item||jsonb_build_object('project_id',internal,'expected_revision',1),
     item||jsonb_build_object('project_id',upper(project::text),'expected_revision',1))),gen_random_uuid());
   raise exception 'Revisão obsoleta foi aceita em maiúsculas';
 exception when raise_exception then
   if sqlerrm<>'PROJECT_CHANGED' then raise; end if;
   get stacked diagnostics conflict_detail=pg_exception_detail;
   assert conflict_detail=project::text;
 end;
 perform pg_temp.refuse('matrix','vehicles.update',vehicle,jsonb_build_object('revision',4,'projects',jsonb_build_array(
   item||jsonb_build_object('project_id',upper(project::text),'expected_revision',2),
   item||jsonb_build_object('project_id',project,'expected_revision',1))),gen_random_uuid(),'VALIDATION_FAILED');
 assert not exists(select from sgi.vehicle_projects where vehicle_id=vehicle);
 assert (select first_used_at is null from sgi.projects where id=project);
 assert (select revision=4 from sgi.vehicles where id=vehicle);
 perform pg_temp.refuse('matrix','vehicles.update',vehicle,jsonb_build_object('revision',4,'projects',jsonb_build_array(item||jsonb_build_object('project_id',foreign_project))),
   gen_random_uuid(),'NOT_FOUND');
 perform pg_temp.fleet('matrix','vehicles.update',vehicle,jsonb_build_object('revision',4,'projects',jsonb_build_array(item||'{"expected_revision":2}',item||jsonb_build_object('project_id',internal,'expected_revision',1))),gen_random_uuid());
 assert (select first_used_at is not null from sgi.projects where id=project);
 assert pg_temp.fleet('reader_a','vehicles.list',null,jsonb_build_object('client_id',client))->>'total'='1';
 assert pg_temp.fleet('reader_a','vehicles.list',null,'{"is_internal":true}')->>'total'='1';
 assert pg_temp.fleet('reader_a','vehicles.list',null,jsonb_build_object('is_internal',true,'project_id',project))->>'total'='0';
 assert jsonb_array_length(pg_temp.fleet('reader_a','vehicles.facets',null,'{}')->'projects')=2;
 perform pg_temp.refuse('reader_a','vehicles.list',null,jsonb_build_object('project_id',foreign_project),null,'NOT_FOUND');
 select id into first_link from sgi.vehicle_projects where vehicle_id=vehicle and project_id=project;
 perform pg_temp.fleet('matrix','vehicles.update',vehicle,jsonb_build_object('revision',5,'end_projects',jsonb_build_array(jsonb_build_object('id',first_link,'valid_to',today))),gen_random_uuid());
 perform pg_temp.refuse('matrix','vehicles.update',vehicle,jsonb_build_object('revision',6,'projects',jsonb_build_array(item)),gen_random_uuid(),'PERIOD_OVERLAP');
 perform pg_temp.fleet('matrix','vehicles.update',vehicle,jsonb_build_object('revision',6,'projects',jsonb_build_array(item||jsonb_build_object('valid_from',today+1))),gen_random_uuid());

 -- Arquivos sintéticos usam o mesmo estado aprovado que a inspeção grava, sem simular o serviço hospedado.
 insert into sgi.files(org_id,id,purpose,state,size_bytes,media_type,name,digest,inspected_at,provider_session,reserved_by,reserved_subject,
   expires_at,draft_handle_digest,ticket_digest)
 select x.org,fid,'vehicle_document',case when fid=file1 then 'approved' else 'pending' end,3,'application/pdf','Certificado.pdf',
   repeat(case when fid=file1 then 'a' else 'b' end,64),case when fid=file1 then now() end,actor.sid,actor.account,actor.subject,
   statement_timestamp()+interval '24 hours',repeat('c',64),encode(sha256(convert_to(fid::text,'UTF8')),'hex') from unnest(array[file1,file2]) fid;
 document:=jsonb_build_object('name','Certificado','kind','crlv','reference_year',2026,'file_id',file1,'draft_handle_digest',repeat('c',64));
 perform pg_temp.refuse('local','vehicles.document',vehicle,(document-'reference_year')||'{"revision":7}',gen_random_uuid(),'VALIDATION_FAILED');
 perform pg_temp.fleet('local','vehicles.document',vehicle,document||'{"revision":7}',generation_key);
 perform pg_temp.fleet('local','vehicles.document',vehicle,document||'{"revision":7}',generation_key);
 select sgi.fleet_edit_v2(sid,subject,vehicle) into strict result from operators where n='X' and role_name='local';
 assert result->'documents'='[]' and jsonb_array_length(result->'document_series')=1;
 assert (result->'document_series'->0)-array['document_id','name','kind','version','reference_year']='{}';
 assert result->'document_series'->0->>'version'='1';
 result:=pg_temp.fleet('reader_a','vehicles.get',vehicle,'{}')->'documents';
 assert jsonb_array_length(result)=1 and result->0->>'name'='Certificado' and result->0->>'actor_name'='local';
 series:=(result->0->>'document_id')::uuid; original:=(result->0->>'id')::uuid;
 document:=document||jsonb_build_object('revision',8,'document_id',series,'reference_year',2027,'file_id',file2);
 perform pg_temp.refuse('local','vehicles.document',vehicle,document,gen_random_uuid(),'STATE_CONFLICT');
 update sgi.files set state='rejected',error_code='FILE_UNSAFE' where id=file2;
 perform pg_temp.refuse('local','vehicles.document',vehicle,document,gen_random_uuid(),'STATE_CONFLICT');
 assert (pg_temp.fleet('reader_b','vehicles.get',vehicle,'{}')->'documents'->0->>'id')::uuid=original;
 -- A nova reserva é distinta da recusada.
 version2:=gen_random_uuid();
 insert into sgi.files(org_id,id,purpose,state,size_bytes,media_type,name,digest,inspected_at,provider_session,reserved_by,reserved_subject,
   expires_at,draft_handle_digest,ticket_digest)
 values(x.org,version2,'vehicle_document','approved',4,'application/pdf','Novo.pdf',repeat('d',64),now(),actor.sid,actor.account,actor.subject,
   statement_timestamp()+interval '24 hours',repeat('c',64),encode(sha256(convert_to(version2::text,'UTF8')),'hex'));
 perform pg_temp.fleet('local','vehicles.document',vehicle,document||jsonb_build_object('file_id',version2),gen_random_uuid());
 result:=pg_temp.fleet('reader_b','vehicles.get',vehicle,'{}')->'documents';
 assert jsonb_array_length(result)=2 and result->0->>'version'='2' and result->0->>'reference_year'='2027'
   and result->1->>'reference_year'='2026' and (result->1->>'file_id')::uuid=file1;
 assert (select digest=repeat('a',64) from sgi.files where id=file1);
 perform pg_temp.refuse('matrix','vehicles.document',other_vehicle,document,gen_random_uuid(),'NOT_FOUND');
 perform pg_temp.refuse('local','vehicles.document',vehicle,document||jsonb_build_object('revision',9,'document_id',gen_random_uuid()),gen_random_uuid(),'NOT_FOUND');

 -- Cada combinação é persistida pela API SQL do produtor; na sequência, a desativação afeta só novas escolhas.
 version:=9;
 for own,vtype in select o.code,t.code from sgi.vehicle_catalog_entries o cross join sgi.vehicle_catalog_entries t
   where o.org_id=x.org and t.org_id=x.org and o.kind='ownership' and t.kind='vehicle_type' order by o.code,t.code loop
   result:=pg_temp.fleet('matrix','vehicles.update',vehicle,jsonb_build_object('ownership',own,'vehicle_type',vtype,'revision',version),gen_random_uuid());
   version:=(result->>'revision')::int; combinations:=combinations+1;
 end loop;
 assert combinations=63;
 insert into sgi.vehicle_catalog_entries(org_id,kind,code,label) values(x.org,'vehicle_type','custom','Personalizado'),(x.org,'ownership','custom','Especial');
 combinations:=0;
 for own,vtype in select o.code,t.code from sgi.vehicle_catalog_entries o cross join sgi.vehicle_catalog_entries t
   where o.org_id=x.org and t.org_id=x.org and o.kind='ownership' and t.kind='vehicle_type' order by o.code,t.code loop
   result:=pg_temp.fleet('matrix','vehicles.update',vehicle,jsonb_build_object('ownership',own,'vehicle_type',vtype,'revision',version),gen_random_uuid());
   version:=(result->>'revision')::int; combinations:=combinations+1;
 end loop;
 assert combinations=80;
 update sgi.vehicle_catalog_entries set is_active=false where org_id=x.org and kind='ownership' and code=own;
 result:=pg_temp.fleet('matrix','vehicles.update',vehicle,jsonb_build_object('vehicle_type',null,'revision',version),gen_random_uuid());
 assert pg_temp.fleet('reader_b','vehicles.get',vehicle,'{}')->>'ownership'=own;
 -- A49 testa uma placa que já foi liberada pelo contrato da 20.
 split_time:=(today+1+time '14:00') at time zone 'America/Sao_Paulo';
 update sgi.vehicles set deleted_at=split_time,deleted_by=actor.account,deletion_reason='Fixture A49' where id=vehicle;
 update sgi.vehicle_history set valid_until=split_time where vehicle_id=vehicle and valid_until is null;
 insert into sgi.vehicles(org_id,plate,make,model,unit_id,ownership,ownership_label)
 values(x.org,'ABC1234','Segunda','Identidade',x.a,'owned','Próprio') returning id into next_vehicle;
 insert into sgi.vehicle_history(org_id,vehicle_id,plate,make,model,unit_id,unit_name,ownership,ownership_label,effective_at)
 values(x.org,next_vehicle,'ABC1234','Segunda','Identidade',x.a,'A','owned','Próprio',split_time);
 assert (select vehicle_id=vehicle from sgi.vehicle_history where org_id=x.org and normalized_plate='ABC1234'
   and tstzrange(effective_at,valid_until,'[)') @> (split_time-interval '1 minute'));
 assert (select vehicle_id=next_vehicle from sgi.vehicle_history where org_id=x.org and normalized_plate='ABC1234'
   and tstzrange(effective_at,valid_until,'[)') @> split_time);
 assert not exists(select from sgi.vehicle_documents where vehicle_id=next_vehicle);
 assert sgi.historical_vehicle_by_plate(x.org,'abc 1234',split_time-interval '1 minute')=vehicle;
 assert sgi.historical_vehicle_by_plate(x.org,'ABC-1234',split_time)=next_vehicle;
 assert jsonb_array_length(pg_temp.fleet('reader_a','vehicles.history',vehicle,'{}'))>1;
 -- O seletor de matriz depende da Logística, do titular e da frota da empresa.
 assert pg_temp.fleet('local','selectors.units',null,'{"purpose":"fleet","q":"Matriz"}') @>
   jsonb_build_array(jsonb_build_object('id',x.hq,'city',jsonb_build_object('code','3550308')));
 perform pg_temp.refuse('reader_b','selectors.vehicles',null,'{"purpose":"transport"}',null,'ACTION_FORBIDDEN');
 insert into sgi.activations(org_id,capability_id,enabled) select x.org,id,true from sgi.capabilities
   on conflict(org_id,capability_id) do update set enabled=true;
 insert into sgi.memberships(org_id,group_id,account_id,exclusive_lead)
   select x.org,g.id,o.account,true from sgi.groups g join operators o on o.org=g.org_id
   where g.org_id=x.org and g.exclusive_lead and o.role_name='matrix';
 result:=pg_temp.fleet('matrix','selectors.vehicles',null,'{"purpose":"transport"}');
 assert jsonb_array_length(result)=1 and (result->0->>'id')::uuid=next_vehicle;
 assert (select sgi.active_transport_vehicle(sid,subject,next_vehicle)=next_vehicle from operators where n='X' and role_name='matrix');
 begin
   perform sgi.active_transport_vehicle(sid,subject,other_vehicle) from operators where n='X' and role_name='matrix';
   raise exception 'Aceitou veículo de Y';
 exception when raise_exception then if sqlerrm<>'NOT_FOUND' then raise; end if; end;
 begin
   perform sgi.active_transport_vehicle(sid,subject,vehicle) from operators where n='X' and role_name='matrix';
   raise exception 'Aceitou veículo inativo';
 exception when raise_exception then if sqlerrm<>'NOT_FOUND' then raise; end if; end;
 update sgi.activations a set enabled=false from sgi.capabilities c where a.org_id=x.org and a.capability_id=c.id and c.code='vehicle_registry';
 perform pg_temp.refuse('matrix','selectors.vehicles',null,'{"purpose":"transport"}',null,'FEATURE_DISABLED');
 begin
   perform sgi.active_transport_vehicle(sid,subject,next_vehicle) from operators where n='X' and role_name='matrix';
   raise exception 'Módulo desativado depois da seleção';
 exception when raise_exception then if sqlerrm<>'FEATURE_DISABLED' then raise; end if; end;
end $$;
rollback;
