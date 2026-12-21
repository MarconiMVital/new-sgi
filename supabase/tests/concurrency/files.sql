-- Duas conexões disputam a mesma reserva aprovada. As associações simulam o produtor 11.
create table race.file_context as select gen_random_uuid() company,gen_random_uuid() unit,gen_random_uuid() person,
  gen_random_uuid() account,gen_random_uuid() employee,gen_random_uuid() sid,gen_random_uuid() team,
  gen_random_uuid() file_id,gen_random_uuid() second_file,gen_random_uuid() first_parent,gen_random_uuid() second_parent;
insert into sgi.companies(id,company_code,name) select company,'FILERACE','Arquivos' from race.file_context;
insert into sgi.units(id,org_id,name,kind,city) select unit,company,'Matriz','headquarters','3550308' from race.file_context;
insert into auth.users(id,email,email_confirmed_at) select person,person::text||'@sgi.example',now() from race.file_context;
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,person,now(),now() from race.file_context;
insert into sgi.identities(subject) select person from race.file_context;
insert into sgi.employees(id,org_id,unit_id,name) select employee,company,unit,'Autor' from race.file_context;
insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at) select account,company,employee,person,'active',now() from race.file_context;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation)
  select sid::text,sid,person,'member',1,company,account,1 from race.file_context;
insert into sgi.activations(org_id,capability_id,enabled) select company,id,true from race.file_context cross join sgi.capabilities
 on conflict(org_id,capability_id) do update set enabled=true;
insert into sgi.groups(org_id,id,name) select company,team,'Documentos' from race.file_context;
insert into sgi.grants(org_id,group_id,permission_code,scope) select company,team,'fleet.write','org' from race.file_context;
insert into sgi.memberships(org_id,group_id,account_id) select company,team,account from race.file_context;
create or replace function sgi.file_parent_scope(company uuid,kind text,parent uuid)
returns table(unit_id uuid,owner_account uuid,sender_account uuid,recipient_account uuid,writable boolean)
language sql security invoker set search_path='' as $$
 select x.unit,null::uuid,null::uuid,null::uuid,true from race.file_context x where x.company=$1 and $3 in (x.first_parent,x.second_parent)
$$;
insert into sgi.files(org_id,id,purpose,state,size_bytes,media_type,name,digest,inspected_at,provider_session,reserved_by,reserved_subject,
  expires_at,draft_handle_digest,ticket_digest)
select company,id,'vehicle_document','approved',100,'application/pdf','Arquivo.pdf',repeat('c',64),now(),sid,account,person,
  statement_timestamp()+interval '24 hours',repeat('b',64),encode(sha256(convert_to(id::text,'UTF8')),'hex')
  from race.file_context cross join lateral unnest(array[file_id,second_file]) v(id);
create function race.bind_file(fid uuid,pid uuid) returns uuid language sql as $$
  select sgi.bind_reserved_file(sid,person,fid,'vehicle_document',pid,repeat('b',64),gen_random_uuid()) from race.file_context
$$;
begin;
select race.bind_file(file_id,first_parent) from race.file_context;
select pg_temp.start_waiter('select race.bind_file(file_id,second_parent) from race.file_context');
commit;
select pg_temp.expect_error('STATE_CONFLICT');
do $$begin
  assert (select count(*)=1 from sgi.audit_events join race.file_context x on target_id=x.file_id and action='files.bind');
end$$;

-- Um retorno de inspeção ou comando de vínculo que aguardou a expiração precisa reler o estado.
begin;
update sgi.files set created_at=statement_timestamp()-interval '24 hours',expires_at=statement_timestamp()
  from race.file_context x where id=x.second_file;
select pg_temp.start_waiter('select race.bind_file(second_file,first_parent) from race.file_context');
commit;
select pg_temp.expect_error('STATE_CONFLICT');

-- Se a guarda vencer a disputa, o worker não recebe autorização de descarte.
select sgi.collect_file_expirations();
select sgi.record_file_hold(second_file,second_parent,'hold','Guarda concorrente') from race.file_context;
do $$begin
  assert public.sgi_claim_file_job() is null;
  assert (select purge_started_at is null from sgi.files f join race.file_context x on f.id=x.second_file);
end$$;
select sgi.record_file_hold(second_file,second_parent,'release','Revisão encerrada') from race.file_context;
select sgi.collect_file_expirations();

-- Se o descarte físico já começou, o operador recebe conflito em vez de uma
-- confirmação enganosa de que os bytes removidos passaram a estar sob guarda.
begin;
do $$begin assert public.sgi_claim_file_job()->>'operation'='purge'; end$$;
select pg_temp.start_waiter($work$select sgi.record_file_hold(second_file,first_parent,'hold','Preservação tardia') from race.file_context$work$);
commit;
select pg_temp.expect_error('STATE_CONFLICT');
