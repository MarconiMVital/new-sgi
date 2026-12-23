-- A25/A27/A56 em PostgreSQL real. Toda a massa sintética fica na transação.
begin;
set local plpgsql.check_asserts=on;
do $suite$
declare
  company uuid:=gen_random_uuid(); other_company uuid:=gen_random_uuid();
  admin uuid:=gen_random_uuid(); old_id uuid:=gen_random_uuid(); new_id uuid:=gen_random_uuid();
  manager_account uuid:=gen_random_uuid(); account uuid:=gen_random_uuid(); other_account uuid:=gen_random_uuid();
  admin_sid uuid:=gen_random_uuid(); sid_a uuid:=gen_random_uuid(); sid_b uuid:=gen_random_uuid(); proof uuid:=gen_random_uuid();
  unit_a uuid:=gen_random_uuid(); unit_b uuid:=gen_random_uuid(); employee uuid:=gen_random_uuid();
  admin_employee uuid:=gen_random_uuid(); other_employee uuid:=gen_random_uuid(); role_id uuid:=gen_random_uuid();
  address text:=new_id::text||'@sgi.example'; command uuid:=gen_random_uuid(); body jsonb;
  response jsonb; attempt uuid; company_revision bigint; alternate uuid:=gen_random_uuid(); occupied uuid:=gen_random_uuid();
begin
  assert not has_function_privilege('authenticated','public.sgi_change_destination(uuid)','execute');
  assert not has_table_privilege('sgi_auth_broker','sgi.account_identity_changes','select');
  insert into auth.users(id,email,email_confirmed_at,encrypted_password) values
    (admin,admin::text||'@sgi.example',now(),'credencial de ensaio'),(old_id,old_id::text||'@sgi.example',now(),'anterior'),
    (new_id,address,now(),'existente');
  insert into auth.sessions(id,user_id,created_at,updated_at) values
    (sid_a,old_id,now(),now()),(sid_b,old_id,now(),now()),(admin_sid,admin,now(),now()),(proof,new_id,now(),now());
  insert into sgi.identities(subject) values(admin),(old_id),(new_id);
  insert into sgi.companies(id,company_code,name) values(company,upper(left(replace(company::text,'-',''),12)),'A'),(other_company,upper(left(replace(other_company::text,'-',''),12)),'B');
  insert into sgi.units(id,org_id,name) values(unit_a,company,'A'),(unit_b,other_company,'B');
  insert into sgi.employees(id,org_id,unit_id,name,corporate_email,corporate_email_revision) values
    (admin_employee,company,unit_a,'Admin',null,1),(employee,company,unit_a,'Titular','financeiro@sgi.example',3),
    (other_employee,other_company,unit_b,'Titular B',null,1);
  insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at) values
    (account,company,employee,old_id,'active',now()),(other_account,other_company,other_employee,old_id,'active',now()),
    (manager_account,company,admin_employee,admin,'active',now());
  insert into sgi.authority_assignments values(company,manager_account,'company_admin');
  insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation,otp_verified_at)
    values(admin_sid::text,admin_sid,admin,'admin',1,company,manager_account,1,now());
  assert sgi.admit_session(sid_a::text,sid_a,old_id,company,1,1,'cofre',null)='member';
  assert sgi.admit_session(sid_b::text,sid_b,old_id,other_company,1,1,'cofre',null)='member';
  insert into sgi.groups(id,org_id,name) values(role_id,company,'Operação');
  insert into sgi.memberships(org_id,group_id,account_id) values(company,role_id,account);
  select revision into company_revision from sgi.accounts where id=account;
  body:=jsonb_build_object('revision',company_revision,'email',address);
  begin
    perform sgi.request_identity_change(admin_sid,admin,other_account,body,command);
    raise exception 'Referência de outra empresa permitida';
  exception when others then assert sqlerrm='NOT_FOUND'; end;
  begin
    perform sgi.request_identity_change(sid_a,old_id,account,body,command);
    raise exception 'Solicitação por não administrador permitida';
  exception when others then assert sqlerrm='ACTION_FORBIDDEN'; end;
  assert not has_table_privilege('sgi_auth_broker','sgi.account_recipient_policy','select');
  assert not has_function_privilege('sgi_auth_broker','public.sgi_sync_account_recipients(text[])','execute');
  perform public.sgi_sync_account_recipients(array[]::text[]);
  begin
    perform sgi.account_delivery_command(admin_sid,admin,'change',account,body,command);
    raise exception 'Destinatário não autorizado entrou na fila';
  exception when others then assert sqlerrm='RECIPIENT_NOT_ALLOWED'; end;
  assert not exists(select from sgi.account_identity_changes x where x.account_id=account);
  perform public.sgi_sync_account_recipients(array[encode(sha256(convert_to(address,'UTF8')),'hex')]);
  update sgi.account_recipient_policy set valid_until=now()-interval '1 second';
  begin
    perform sgi.account_delivery_command(admin_sid,admin,'change',account,body,command);
    raise exception 'Política expirada permitida';
  exception when others then assert sqlerrm='DEPENDENCY_UNAVAILABLE'; end;
  perform public.sgi_sync_account_recipients(array[encode(sha256(convert_to(address,'UTF8')),'hex')]);
  response:=sgi.account_delivery_command(admin_sid,admin,'change',account,body,command);
  perform public.sgi_sync_account_recipients(null);
  assert sgi.account_delivery_command(admin_sid,admin,'change',account,body,command)=response;
  assert (sgi.account_detail_v2(admin_sid,admin,account)#>>'{identity_change,delivery}')='pending';
  assert not has_function_privilege('authenticated','sgi.account_detail_v2(uuid,uuid,uuid)','execute');
  assert not has_function_privilege('anon','sgi.account_delivery_command(uuid,uuid,text,uuid,jsonb,uuid)','execute');
  assert (response-'revision'-'state'-'target_masked')='{}'::jsonb;
  assert response->>'state'='pending_verification';
  assert sgi.request_identity_change(admin_sid,admin,account,body,command)=response;
  select h.id into strict attempt from sgi.auth_challenges h where h.account_id=account and h.purpose='change_login';
  assert (select known from public.sgi_change_destination(attempt));
  assert (select c.subject=new_id from public.sgi_claim_change_code(attempt,repeat('a',64)) c);
  assert not exists(select from public.sgi_claim_change_code(attempt,repeat('b',64)));
  assert not public.sgi_prepare_change_mail(attempt,new_id,repeat('a',64));
  perform public.sgi_finish_change_mail(attempt,'failed',null);
  assert (select state='failed' from sgi.account_identity_changes where account_id=account);
  assert (select subject=old_id from sgi.accounts where id=account);

  -- O recibo representa o aceite da solicitação. A tela lê a situação vigente da tentativa.
  assert sgi.account_delivery_command(admin_sid,admin,'change',account,body,command)=response;
  assert sgi.account_detail_v2(admin_sid,admin,account)#>>'{identity_change,state}'='failed';
  update sgi.command_receipts set created_at=clock_timestamp()-interval '24 hours'
    where org_id=company and operation='accounts.change_login' and command_key=command;
  begin
    perform sgi.account_delivery_command(admin_sid,admin,'change',account,body,command);
    raise exception 'Recibo vencido reutilizado';
  exception when others then assert sqlerrm='STATE_CONFLICT'; end;
  delete from sgi.command_receipts where org_id=company and operation='accounts.change_login' and command_key=command;
  begin
    perform sgi.account_delivery_command(admin_sid,admin,'change',account,body,command);
    raise exception 'Intenção expurgada foi repetida';
  exception when others then assert sqlerrm='STATE_CONFLICT'; end;
  assert (select count(*) from sgi.auth_challenges where account_id=account and purpose='change_login')=1;

  -- O destino é ocupado depois que o Admin inicia a segunda tentativa.
  perform sgi.request_identity_change(admin_sid,admin,account,body,gen_random_uuid());
  insert into sgi.employees(id,org_id,unit_id,name) values(alternate,company,unit_a,'Outra pessoa');
  insert into sgi.accounts(id,org_id,employee_id,subject) values(occupied,company,alternate,new_id);
  assert exists(select from sgi.account_identity_changes where account_id=account and state='conflict');
  begin
    perform sgi.request_identity_change(admin_sid,admin,account,body,gen_random_uuid());
    raise exception 'Identidade já vinculada aceita';
  exception when others then assert sqlerrm='ACCOUNT_LINKED'; end;
  assert exists(select from sgi.session_scope(sid_a,old_id));
  delete from sgi.accounts where id=occupied;

  perform sgi.request_identity_change(admin_sid,admin,account,body,gen_random_uuid());
  select h.id into strict attempt from sgi.auth_challenges h join sgi.account_identity_changes x on x.id=h.change_id
    where x.account_id=account and x.state='pending_verification';
  assert (select c.subject=new_id from public.sgi_claim_change_code(attempt,repeat('c',64)) c);
  -- A fronteira externa do provedor é exercitada separadamente no Mailpit. Aqui simulamos o OTP consumido.
  update sgi.auth_challenges set state='checking',verifier='prova local' where id=attempt;
  assert not sgi.complete_identity_change(attempt,sid_b);
  assert sgi.complete_identity_change(attempt,proof);
  assert not sgi.complete_identity_change(attempt,proof);
  assert (select subject=new_id and employee_id=employee and revision=company_revision+1 from sgi.accounts where id=account);
  assert not exists(select from sgi.session_scope(sid_a,old_id));
  assert exists(select from sgi.session_scope(sid_b,old_id));
  assert (select subject=old_id from sgi.sessions where provider_session_id=sid_a);
  assert exists(select from sgi.memberships where account_id=account and group_id=role_id and revoked_at is null);
  assert (select corporate_email='financeiro@sgi.example' and corporate_email_revision=3 and corporate_email_verified_at is null from sgi.employees where id=employee);
  assert (select encrypted_password='existente' from auth.users where id=new_id);
  assert (select count(*)=1 from sgi.audit_events where target_id=account and action='account.change_confirmed');
end
$suite$;
rollback;
