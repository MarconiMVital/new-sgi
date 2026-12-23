-- Suíte transacional. O resolvedor sintético de pai é descartado no rollback.
begin;
set local plpgsql.check_asserts=on;
-- Uma suíte de fila não deve consumir trabalhos de outros ensaios locais.
-- A alteração fica isolada nesta transação e é revertida ao final.
update sgi.file_jobs set available_at='infinity';
create temp table file_tenants as select code,gen_random_uuid() org,gen_random_uuid() unit
  from (values('FILEA'),('FILEB')) t(code);
create temp table file_actors as select t.*,role_name,gen_random_uuid() account,gen_random_uuid() person,
  gen_random_uuid() employee,gen_random_uuid() sid from file_tenants t cross join
  (values('writer'),('reader'),('party'),('passenger')) a(role_name);
insert into sgi.companies(id,company_code,name) select org,code,code from file_tenants;
insert into sgi.units(id,org_id,name,kind,city) select unit,org,'Matriz','headquarters','3550308' from file_tenants;
insert into auth.users(id,email,email_confirmed_at) select person,person::text||'@sgi.example',now() from file_actors;
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,person,now(),now() from file_actors;
insert into sgi.identities(subject) select person from file_actors;
insert into sgi.employees(id,org_id,unit_id,name) select employee,org,unit,role_name from file_actors;
insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at) select account,org,employee,person,'active',now() from file_actors;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation)
  select sid::text,sid,person,'member',1,org,account,1 from file_actors;
insert into sgi.groups(org_id,name) select org,role_name from file_actors;
insert into sgi.grants(org_id,group_id,permission_code,scope)
  select a.org,g.id,p.action,p.scope from file_actors a join sgi.groups g on (g.org_id,g.name)=(a.org,a.role_name)
  join (values('writer','fleet.write','org'),('reader','fleet.read','org'),('party','protocol.read','party'),
    ('passenger','protocol.read','party'),('writer','request.create','self'),('writer','service.write','org')) p(name,action,scope) on a.role_name=p.name;
insert into sgi.memberships(org_id,group_id,account_id)
  select a.org,g.id,a.account from file_actors a join sgi.groups g on (g.org_id,g.name)=(a.org,a.role_name);
insert into sgi.activations(org_id,capability_id,enabled) select org,id,true from file_tenants cross join sgi.capabilities
  on conflict (org_id,capability_id) do update set enabled=true;
create temp table file_parents as select a.org,gen_random_uuid() id,a.unit,a.account party,w.account owner,kind
  from file_actors a join file_actors w on w.org=a.org and w.role_name='writer'
  cross join (values('vehicle_document'),('material_attachment'),('maintenance_evidence')) kinds(kind) where a.role_name='party';
create or replace function sgi.file_parent_scope(company uuid,kind text,parent uuid)
returns table(unit_id uuid,owner_account uuid,sender_account uuid,recipient_account uuid,writable boolean)
language sql security invoker set search_path='' as $$
  select p.unit,p.owner,null::uuid,p.party,true from pg_temp.file_parents p where (p.org,p.kind,p.id)=(company,$2,parent) for share
$$;
create function pg_temp.file_cmd(speaker text, op text, target uuid, body jsonb, key uuid, tenant text default 'FILEA')
returns jsonb language sql as $$
  select sgi.file_command(a.sid,a.person,op,target,body,key) from file_actors a where (a.code,a.role_name)=(tenant,speaker)
$$;
create function pg_temp.deny_file(speaker text, op text,target uuid,body jsonb,key uuid,want text, tenant text default 'FILEA')
returns void language plpgsql as $$begin
  begin perform pg_temp.file_cmd(speaker,op,target,body,key,tenant);
  exception when raise_exception then if sqlerrm=want then return; end if; raise; end;
  raise exception 'Esperava rejeição %',want;
end$$;
do $$
declare
  writer file_actors; reader file_actors; fid uuid; historic uuid; parent uuid; saved jsonb; job jsonb;
  operation_name text; key uuid:=gen_random_uuid(); hash text:=repeat('c',64); staging_key text; sealed_key text; content jsonb; image_id uuid; derived jsonb;
  body jsonb:=jsonb_build_object('purpose','vehicle_document','name','Licença.PDF','media_type','application/pdf','size_bytes',10000000,
    'ticket_digest',repeat('a',64),'draft_handle_digest',repeat('b',64));
begin
  assert not has_function_privilege('authenticated','public.sgi_claim_file_job()','execute');
  assert not has_table_privilege('sgi_auth_broker','sgi.files','select');
  select * into writer from file_actors where code='FILEA' and role_name='writer';
  select * into reader from file_actors where code='FILEA' and role_name='reader';
  select p.id into parent from file_parents p where org=writer.org and kind='vehicle_document';
  perform pg_temp.deny_file('reader','reserve',null,body,key,'ACTION_FORBIDDEN');
  perform pg_temp.deny_file('writer','reserve',null,body||'{"size_bytes":10000001}',key,'FILE_TOO_LARGE');
  perform pg_temp.deny_file('writer','reserve',null,body||'{"media_type":"image/jpeg"}',key,'FILE_TYPE_REJECTED');
  saved:=pg_temp.file_cmd('writer','reserve',null,body,key);
  assert saved=pg_temp.file_cmd('writer','reserve',null,body,key);
  perform pg_temp.deny_file('writer','reserve',null,body||'{"name":"Novo.pdf"}',key,'IDEMPOTENCY_CONFLICT');
  fid:=(saved->>'id')::uuid;
  perform pg_temp.deny_file('reader','content',fid,'{"variant":"original"}',null,'NOT_FOUND');
  assert sgi.file_transfer_session(fid,repeat('a',64))->>'handle_digest'=writer.sid::text;
  assert sgi.file_transfer_session(fid,repeat('d',64)) is null;
  assert sgi.file_transfer(writer.sid,writer.person,fid,repeat('a',64),'remember','interno1')->>'location'='interno1';
  assert sgi.file_transfer(writer.sid,writer.person,fid,repeat('a',64),'remember','interno2')->>'location'='interno1';
  select object_key,approved_key into staging_key,sealed_key from sgi.files where id=fid;
  perform pg_temp.deny_file('writer','complete',fid,'{}',key,'STATE_CONFLICT');
  insert into storage.objects(bucket_id,name,metadata) values('sgi-staging',staging_key,'{"size":10000000}');
  assert pg_temp.file_cmd('writer','complete',fid,'{}',key)->>'state'='pending';
  assert pg_temp.file_cmd('writer','complete',fid,'{}',key)->>'state'='pending';
  assert (select count(*)=1 from sgi.file_jobs where file_id=fid);
  job:=public.sgi_claim_file_job();
  assert (job->>'id')::uuid=fid;
  assert public.sgi_finish_file_job(fid,(job->>'lease')::uuid,'retry',hash,10000000,null);
  assert (select state='pending' and digest=hash from sgi.files where id=fid);
  -- Ensaiar a divergência sem consumir a reserva dos testes de retomada abaixo.
  begin
    update sgi.file_jobs set available_at=clock_timestamp() where file_id=fid;
    job:=public.sgi_claim_file_job();
    assert public.sgi_finish_file_job(fid,(job->>'lease')::uuid,'invalid',repeat('e',64),10000000,'FILE_TYPE_REJECTED');
    assert (select state='rejected' and error_code='FILE_TYPE_REJECTED' and digest=hash from sgi.files where id=fid);
    raise exception using errcode='ZX001';
  exception when sqlstate 'ZX001' then null;
  end;
  -- A décima primeira falha agenda a última tentativa próxima ao vencimento original.
  update sgi.file_jobs set attempts=10,available_at=clock_timestamp() where file_id=fid;
  job:=public.sgi_claim_file_job();
  assert public.sgi_finish_file_job(fid,(job->>'lease')::uuid,'retry',hash,10000000,null);
  assert (select j.available_at=f.expires_at-interval '30 seconds' from sgi.file_jobs j join sgi.files f on f.id=j.file_id where j.file_id=fid);
  update sgi.file_jobs set available_at=clock_timestamp() where file_id=fid;
  job:=public.sgi_claim_file_job();
  assert public.sgi_finish_file_job(fid,(job->>'lease')::uuid,'retry',hash,10000000,null);
  assert (select available_at='infinity' from sgi.file_jobs where file_id=fid);
  update sgi.files set preservation_reason='Guarda' where id=fid;
  assert not sgi.retry_file_inspection(fid,'content_validation_enabled');
  update sgi.files set preservation_reason=null where id=fid;
  assert not has_function_privilege('sgi_auth_broker','sgi.retry_file_inspection(uuid,text)','execute');
  assert not has_function_privilege('service_role','sgi.retry_file_inspection(uuid,text)','execute');
  assert sgi.retry_file_inspection(fid,'content_validation_enabled');
  assert not sgi.retry_file_inspection(fid,'content_validation_enabled');
  assert (select count(*)=1 from sgi.file_inspection_resumptions where file_id=fid);
  update sgi.file_jobs set available_at=clock_timestamp() where file_id=fid;
  job:=public.sgi_claim_file_job();
  assert public.sgi_file_job_authorized(fid,(job->>'lease')::uuid);
  update sgi.sessions set revoked_at=clock_timestamp() where provider_session_id=writer.sid;
  assert not public.sgi_file_job_authorized(fid,(job->>'lease')::uuid);
  assert not public.sgi_finish_file_job(fid,(job->>'lease')::uuid,'validated',hash,10000000,null);
  assert (select state='pending' from sgi.files where id=fid);
  update sgi.sessions set revoked_at=null where provider_session_id=writer.sid;
  update sgi.file_jobs set available_at=clock_timestamp() where file_id=fid;
  job:=public.sgi_claim_file_job();
  insert into storage.objects(bucket_id,name,metadata) values('sgi-documents',sealed_key,'{"size":10000000}');
  assert public.sgi_finish_file_job(fid,(job->>'lease')::uuid,'validated',hash,10000000,null);
  assert exists(select from sgi.audit_events where target_id=fid and changes->>'validation_method'='content');
  assert pg_temp.file_cmd('writer','complete',fid,'{}',key)->>'state'='approved';
  perform pg_temp.deny_file('reader','content',fid,'{"variant":"original"}',null,'NOT_FOUND');
  begin
    perform sgi.bind_reserved_file(writer.sid,writer.person,fid,'vehicle_document',parent,repeat('d',64),key);
    raise exception 'Rascunho indevido aceito';
  exception when raise_exception then if sqlerrm<>'NOT_FOUND' then raise; end if; end;
  assert sgi.bind_reserved_file(writer.sid,writer.person,fid,'vehicle_document',parent,repeat('b',64),key)=fid;
  assert sgi.bind_reserved_file(writer.sid,writer.person,fid,'vehicle_document',parent,repeat('b',64),key)=fid;
  assert (select count(*)=1 from sgi.audit_events where action='files.bind' and target_id=fid);
  content:=pg_temp.file_cmd('reader','content',fid,'{"variant":"original"}',null);
  assert content->>'object_key'=sealed_key and length(content->>'read_ticket')=64;
  perform set_config('request.jwt.claims',jsonb_build_object('session_id',reader.sid,'sub',reader.person)::text,true);
  assert has_function_privilege('authenticated','sgi.file_storage_allowed(text,text,boolean)','execute');
  assert not has_function_privilege('anon','sgi.file_storage_allowed(text,text,boolean)','execute');
  foreach operation_name in array array['object.get_authenticated','object.get_authenticated_info'] loop
    perform set_config('storage.operation',operation_name,true);
    perform set_config('request.headers','{}',true);
    assert not sgi.file_storage_allowed('sgi-documents',sealed_key,false);
    perform set_config('request.headers',jsonb_build_object('x-sgi-file-read',content->>'read_ticket')::text,true);
    assert sgi.file_storage_allowed('sgi-documents',sealed_key,false);
    assert not sgi.file_storage_allowed('sgi-documents',staging_key,false);
  end loop;
  foreach operation_name in array array['object.list','object.sign'] loop
    perform set_config('storage.operation',operation_name,true);
    assert not sgi.file_storage_allowed('sgi-documents',sealed_key,false);
  end loop;
  perform pg_temp.deny_file('reader','content',fid,'{"variant":"original"}',null,'NOT_FOUND','FILEB');
  insert into sgi.files(org_id,purpose,reserved_by,reserved_subject,provider_session,name,media_type,size_bytes,
    ticket_digest,draft_handle_digest,expires_at,state,inspected_at,parent_id,digest)
    values(writer.org,'vehicle_document',writer.account,writer.person,writer.sid,'Imagem.png','image/png',71,
      repeat('f',64),repeat('b',64),statement_timestamp()+interval '24 hours','linked',now(),parent,hash)
    returning id into image_id;
  perform pg_temp.deny_file('reader','content',image_id,'{"variant":"preview"}',null,'NOT_FOUND');
  assert sgi.request_file_preview(reader.sid,reader.person,image_id)='pending';
  assert sgi.request_file_preview(reader.sid,reader.person,image_id)='pending';
  assert (select count(*)=1 from sgi.file_jobs where file_id=image_id);
  -- Consumir o descarte pendente do staging do primeiro original.
  job:=public.sgi_claim_file_job();
  if job->>'operation'='purge_staging' then
    assert public.sgi_finish_file_job(fid,(job->>'lease')::uuid,'staging_purged',null,null,null);
    job:=public.sgi_claim_file_job();
  end if;
  assert job->>'operation'='preview' and (job->>'id')::uuid=image_id;
  insert into storage.objects(bucket_id,name,metadata) values('sgi-documents',job->>'preview_key','{"size":62,"mimetype":"image/png"}');
  assert not public.sgi_finish_file_job(image_id,(job->>'lease')::uuid,'preview_ready',repeat('a',64),62,null);
  assert public.sgi_finish_file_job(image_id,(job->>'lease')::uuid,'preview_ready',hash,62,null);
  assert sgi.request_file_preview(reader.sid,reader.person,image_id)='ready';
  assert (select digest=hash and size_bytes=71 from sgi.files where id=image_id);
  derived:=pg_temp.file_cmd('reader','content',image_id,'{"variant":"preview"}',null);
  assert derived->>'object_key'=job->>'preview_key' and (derived->>'size_bytes')::integer=62;
  perform set_config('storage.operation','object.get_authenticated',true);
  perform set_config('request.headers',jsonb_build_object('x-sgi-file-read',derived->>'read_ticket')::text,true);
  assert sgi.file_storage_allowed('sgi-documents',derived->>'object_key',false);
  update sgi.sessions set revoked_at=clock_timestamp() where provider_session_id=reader.sid;
  assert not sgi.file_storage_allowed('sgi-documents',derived->>'object_key',false);
  perform set_config('request.headers',jsonb_build_object('x-sgi-file-read',content->>'read_ticket')::text,true);
  assert not sgi.file_storage_allowed('sgi-documents',sealed_key,false);
  perform pg_temp.deny_file('reader','content',fid,'{"variant":"original"}',null,'AUTH_REQUIRED');
  insert into sgi.files(org_id,purpose,origin,provenance,name,media_type,size_bytes,digest,state,parent_id)
    select writer.org,'material_attachment','legacy','manifesto-1','Histórico.pdf','application/pdf',10000001,hash,'linked',p.id from file_parents p
    where p.org=writer.org and p.kind='material_attachment'
    returning id into historic;
  assert pg_temp.file_cmd('party','content',historic,'{"variant":"original"}',null)->>'bucket'='sgi-legacy-originals';
  perform pg_temp.deny_file('passenger','content',historic,'{"variant":"original"}',null,'NOT_FOUND');
  perform sgi.measure_file_inventory();
  assert exists(select from sgi.storage_usage where org_id=writer.org and category='vehicle_documents' and total_bytes>=10000000);

  key:=gen_random_uuid();
  body:=body||jsonb_build_object('ticket_digest',repeat('d',64));
  fid:=(pg_temp.file_cmd('writer','reserve',null,body,key)->>'id')::uuid;
  assert pg_temp.file_cmd('writer','cancel',fid,'{}',key)->>'state'='cancelled';
  assert pg_temp.file_cmd('writer','cancel',fid,'{}',key)->>'state'='cancelled';
  perform pg_temp.deny_file('writer','complete',fid,'{}',key,'STATE_CONFLICT');
  assert not has_function_privilege('service_role','sgi.record_file_hold(uuid,uuid,text,text)','execute');
  assert sgi.record_file_hold(fid,key,'hold','Preservação do original sintético');
  assert not sgi.record_file_hold(fid,key,'hold','Preservação do original sintético');
  assert sgi.record_file_hold(fid,key,'review','Revisão da obrigação');
  assert sgi.record_file_hold(fid,fid,'hold','Segunda obrigação');
  assert sgi.record_file_hold(fid,key,'release','Obrigação encerrada');
  perform sgi.collect_file_expirations();
  assert not exists(select from sgi.file_jobs where file_id in (historic,fid) and operation='purge');
  assert sgi.record_file_hold(fid,fid,'release','Liberação final');
  assert (select count(*)=5 and bool_and(operator_name=session_user and recorded_at is not null) from sgi.file_hold_events where file_id=fid);
  perform sgi.collect_file_expirations();
  assert exists(select from sgi.file_jobs where file_id=fid and operation='purge');

  key:=gen_random_uuid();
  body:=body||jsonb_build_object('ticket_digest',repeat('e',64));
  fid:=(pg_temp.file_cmd('writer','reserve',null,body,key)->>'id')::uuid;
  update sgi.files set state='pending',created_at=statement_timestamp()-interval '24 hours',expires_at=statement_timestamp() where id=fid;
  insert into sgi.file_jobs(file_id,operation,lease,available_at) values(fid,'inspect',key,now()+interval '1 hour');
  assert not public.sgi_finish_file_job(fid,key,'validated',hash,10000000,null);
  perform sgi.collect_file_expirations();
  assert (select state='expired' from sgi.files where id=fid);
  assert not sgi.retry_file_inspection(fid,'content_validation_enabled');
  assert exists(select from sgi.file_jobs where file_id=fid and operation='purge');
  -- Uma escrita em voo reaparece depois do expurgo. Guarda, acervo e vinculados continuam protegidos.
  delete from sgi.file_jobs where file_id=fid;
  update sgi.files set purge_started_at=now(),purged_at=now() where id=fid;
  insert into storage.objects(bucket_id,name,metadata) select 'sgi-documents',approved_key,'{"size":10000000}'::jsonb from sgi.files where id=fid;
  perform sgi.reconcile_late_file_objects();
  perform sgi.collect_file_expirations();
  assert (select purged_at is null from sgi.files where id=fid);
  assert exists(select from sgi.file_jobs where file_id=fid and operation='purge');
  update sgi.sessions set revoked_at=now() where provider_session_id=writer.sid;
  perform pg_temp.deny_file('writer','complete',fid,'{}',key,'AUTH_REQUIRED');
end $$;

-- Contrato dos produtores ainda ausentes: mesmo teto decimal para os quatro
-- sufixos nas três finalidades. A autorização do pai vem do resolvedor tipado.
do $$
declare purpose_row record; sample record; body jsonb; reserved jsonb; receipt uuid;
begin
  for purpose_row in select p.* from file_parents p join file_tenants t on t.org=p.org where t.code='FILEB' loop
    for sample in select * from (values('pdf','application/pdf'),('jpg','image/jpeg'),('jpeg','image/jpeg'),('png','image/png')) s(ext,mime) loop
      receipt:=gen_random_uuid();
      body:=jsonb_build_object('purpose',purpose_row.kind,'parent_ref',purpose_row.id,'name','Teste.'||sample.ext,
        'media_type',sample.mime,'size_bytes',10000000,'ticket_digest',encode(sha256(convert_to(receipt::text,'UTF8')),'hex'),
        'draft_handle_digest',repeat('a',64));
      reserved:=pg_temp.file_cmd('writer','reserve',null,body,receipt,'FILEB');
      assert reserved->>'state'='reserved';
      perform pg_temp.deny_file('writer','reserve',null,body||'{"size_bytes":10000001}',gen_random_uuid(),'FILE_TOO_LARGE','FILEB');
      perform pg_temp.deny_file('writer','reserve',null,body||jsonb_build_object('parent_ref',gen_random_uuid()),gen_random_uuid(),'NOT_FOUND','FILEB');
    end loop;
  end loop;
end $$;
-- A prévia é opcional: incapacidade definitiva, esgotamento de tentativas e
-- perda do processo na última tentativa continuam permitindo a leitura do original.
do $$
declare
  writer file_actors; reader file_actors; parent uuid; target uuid; original_key text;
  hash text:=repeat('c',64); scenario text; job jsonb; receipt uuid;
begin
  update sgi.file_jobs set available_at='infinity';
  select * into writer from file_actors where code='FILEB' and role_name='writer';
  select * into reader from file_actors where code='FILEB' and role_name='reader';
  select p.id into parent from file_parents p where p.org=writer.org and p.kind='vehicle_document';
  foreach scenario in array array['permanent','exhausted','lost_lease'] loop
    receipt:=gen_random_uuid();
    insert into sgi.files(org_id,purpose,reserved_by,reserved_subject,provider_session,name,media_type,size_bytes,
      ticket_digest,draft_handle_digest,expires_at,state,inspected_at,parent_id,digest)
      values(writer.org,'vehicle_document',writer.account,writer.person,writer.sid,'Imagem.png','image/png',71,
        encode(sha256(convert_to(receipt::text,'UTF8')),'hex'),repeat('b',64),statement_timestamp()+interval '24 hours','linked',now(),parent,hash)
      returning id,approved_key into target,original_key;
    assert sgi.request_file_preview(reader.sid,reader.person,target)='pending';
    job:=public.sgi_claim_file_job();
    assert (job->>'id')::uuid=target and job->>'operation'='preview';
    if scenario='permanent' then
      assert not public.sgi_finish_file_job(target,gen_random_uuid(),'preview_unavailable',hash,null,null);
      assert not public.sgi_finish_file_job(target,(job->>'lease')::uuid,'preview_unavailable',repeat('d',64),null,null);
      assert public.sgi_finish_file_job(target,(job->>'lease')::uuid,'preview_unavailable',hash,null,null);
    elsif scenario='exhausted' then
      assert public.sgi_finish_file_job(target,(job->>'lease')::uuid,'retry',null,null,null);
      assert sgi.request_file_preview(reader.sid,reader.person,target)='pending';
      update sgi.file_jobs set attempts=11,available_at=clock_timestamp() where file_id=target;
      job:=public.sgi_claim_file_job();
      assert public.sgi_finish_file_job(target,(job->>'lease')::uuid,'retry',null,null,null);
    else
      update sgi.file_jobs set attempts=12,available_at=clock_timestamp()-interval '1 second' where file_id=target;
      assert public.sgi_claim_file_job() is null;
    end if;
    assert sgi.request_file_preview(reader.sid,reader.person,target)='unavailable';
    assert sgi.request_file_preview(reader.sid,reader.person,target)='unavailable';
    begin
      perform sgi.request_file_preview(writer.sid,writer.person,target);
      raise exception 'Estado da prévia visível sem consulta ao pai';
    exception when raise_exception then if sqlerrm<>'NOT_FOUND' then raise; end if; end;
    assert public.sgi_claim_file_job() is null;
    assert (select count(*)=1 from sgi.file_jobs where file_id=target and lease is null and available_at='infinity');
    assert (select digest=hash and size_bytes=71 and state='linked' and parent_id=parent
      and preview_key is null and preview_size is null and preview_type is null from sgi.files where id=target);
    assert pg_temp.file_cmd('reader','content',target,'{"variant":"original"}',null,'FILEB')->>'object_key'=original_key;
    perform pg_temp.deny_file('reader','content',target,'{"variant":"preview"}',null,'NOT_FOUND','FILEB');
  end loop;
end $$;
rollback;
