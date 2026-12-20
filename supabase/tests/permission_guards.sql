-- Regressões entre os contratos 02/04/05/06 e o catálogo de grupos.
begin;
set local plpgsql.check_asserts=on;
do $$
declare
  company uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
  hq uuid:=gen_random_uuid(); foreign_unit uuid:=gen_random_uuid();
  admin_id uuid:=gen_random_uuid(); user_id uuid:=gen_random_uuid(); foreign_user uuid:=gen_random_uuid();
  person_id uuid; admin_subject uuid:=gen_random_uuid(); user_subject uuid:=gen_random_uuid();
  admin_session uuid:=gen_random_uuid(); user_session uuid:=gen_random_uuid();
  candidate record; reserved uuid; protected_group uuid; review_group uuid; read_group uuid;
  old_alert uuid:=gen_random_uuid(); response jsonb;
begin
  insert into sgi.companies(id,company_code,name)
    select id,upper(left(replace(id::text,'-',''),12)),label from (values(company,'Teste A'),(other,'Teste B')) x(id,label);
  perform sgi.seed_company_catalogs(company);
  perform sgi.seed_company_catalogs(other);
  insert into sgi.units(id,org_id,name,kind,city) values
    (hq,company,'Matriz A','headquarters','3550308'),(foreign_unit,other,'Matriz B','headquarters','3550308');
  select id into strict reserved from sgi.groups where org_id=company and exclusive_lead;
  select id into strict review_group from sgi.groups where org_id=company and template_code='finance_evaluator';
  select id into strict read_group from sgi.groups where org_id=company and template_code='finance_reader';

  for candidate in select * from (values
      (admin_id,admin_subject,admin_session,company,hq,'Admin atual','administration'),
      (user_id,user_subject,user_session,company,hq,'Pessoa da matriz','finance'),
      (foreign_user,user_subject,gen_random_uuid(),other,foreign_unit,'Conta em B','administration')
    ) f(id,subject,sid,org,unit,label,sector) loop
    insert into auth.users(id,email,email_confirmed_at) values(candidate.subject,candidate.subject::text||'@sgi.example',now())
      on conflict(id) do nothing;
    insert into sgi.identities(subject) values(candidate.subject) on conflict do nothing;
    insert into sgi.employees(org_id,unit_id,name,department_id,corporate_email)
      select candidate.org,candidate.unit,candidate.label,d.id,candidate.id::text||'@sgi.example'
      from sgi.departments d where d.org_id=candidate.org and d.code=candidate.sector returning id into person_id;
    insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at)
      values(candidate.id,candidate.org,person_id,candidate.subject,'active',now());
    if candidate.id=admin_id then insert into sgi.authority_assignments values(company,admin_id,'company_admin'); end if;
    insert into auth.sessions(id,user_id,created_at,updated_at) values(candidate.sid,candidate.subject,now(),now());
    insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation,otp_verified_at)
      values(candidate.sid::text,candidate.sid,candidate.subject,case when candidate.id=admin_id then 'admin' else 'member' end,
        1,candidate.org,candidate.id,1,case when candidate.id=admin_id then now() end);
  end loop;
  insert into sgi.groups(org_id,name,protected) values(company,'Proteção preexistente',true) returning id into protected_group;
  assert not sgi.assignable_account_groups(company,array[protected_group]);
  assert not (sgi.account_command(admin_session,admin_subject,'options',null,'{}',null)->'groups'
              @>jsonb_build_array(jsonb_build_object('id',protected_group)));
  assert sgi.assignable_account_groups(company,array[review_group]);
  assert sgi.permissions_command(admin_session,admin_subject,'finance.summary',null,null,'{}',null)
    ='{"missing_report_read":1}'::jsonb;
  insert into sgi.memberships(org_id,group_id,account_id) values(company,read_group,user_id);
  assert sgi.permissions_command(admin_session,admin_subject,'finance.summary',null,null,'{}',null)
    ='{"missing_report_read":0}'::jsonb;
  assert not sgi.permission_allows(user_session,user_subject,'report.read',company);
  update sgi.memberships set revoked_at=clock_timestamp() where org_id=company and group_id=read_group;
  assert sgi.permissions_command(admin_session,admin_subject,'finance.summary',null,null,'{}',null)
    ='{"missing_report_read":1}'::jsonb;

  perform sgi.record_lead_obligation(company,old_alert,'preventive.recalculate',null);
  assert exists(select from sgi.lead_outbox where org_id=company and event_id=old_alert and state='waiting_for_lead');
  perform sgi.permissions_command(admin_session,admin_subject,'lead.set',reserved,null,
    jsonb_build_object('revision',(select revision from sgi.groups where id=reserved),'expected_member_id',null,
      'next_member_id',user_id),gen_random_uuid());
  assert exists(select from sgi.lead_outbox where org_id=company and event_id=old_alert and state='completed');
  assert (select count(*)=1 from sgi.lead_outbox where org_id=company and kind='preventive.recalculate' and state='pending');
  assert sgi.permissions_command(admin_session,admin_subject,'finance.summary',null,null,'{}',null)
    ='{"missing_report_read":0}'::jsonb;
  insert into sgi.activations(org_id,capability_id,enabled) select company,id,true from sgi.capabilities where code='vehicle_registry';
  assert not sgi.permission_allows(user_session,user_subject,'meter.write',company);
  insert into sgi.activations(org_id,capability_id,enabled) select company,id,true from sgi.capabilities where code<>'vehicle_registry';
  assert sgi.permission_allows(user_session,user_subject,'meter.write',company);

  insert into sgi.memberships(org_id,group_id,account_id) values(company,review_group,user_id);
  assert sgi.permission_allows(user_session,user_subject,'allowance.decide',company,hq);
  assert not sgi.permission_allows(user_session,user_subject,'allowance.decide',company,foreign_unit);
  assert not sgi.permission_allows(user_session,user_subject,'allowance.decide',company,hq,foreign_user);
  assert not sgi.permission_allows(user_session,user_subject,'allowance.decide',company,hq,null,foreign_user);
  assert not sgi.permission_allows(user_session,user_subject,'allowance.decide',company,hq,null,null,foreign_user);
  assert sgi.permission_allows(user_session,user_subject,'protocol.read',company,null,null,user_id,admin_id);
  assert not sgi.permission_allows(user_session,user_subject,'protocol.receive',company,null,null,user_id,admin_id);
  assert sgi.permission_allows(user_session,user_subject,'protocol.receive',company,null,null,admin_id,user_id);
  assert not sgi.permission_allows(user_session,user_subject,'protocol.read',company,null,null,admin_id,admin_id);

  response:=sgi.permissions_command(admin_session,admin_subject,'admins.list',null,null,'{"q":"Admin atual","limit":1}',null);
  assert response->0->>'removal_block'='last_admin' and not (response->0->>'can_remove')::boolean;
  perform sgi.permissions_command(admin_session,admin_subject,'admins.add',user_id,null,
      jsonb_build_object('revision',(select revision from sgi.accounts where id=user_id)),gen_random_uuid());
  response:=sgi.permissions_command(admin_session,admin_subject,'admins.list',null,null,'{"q":"Admin atual","limit":1}',null);
  assert response->0->>'removal_block'='self' and not (response->0->>'can_remove')::boolean;
  response:=sgi.permissions_command(admin_session,admin_subject,'admins.list',null,null,'{"q":"Pessoa","limit":1}',null);
  assert response->0->>'removal_block' is null and (response->0->>'can_remove')::boolean;
end $$;
rollback;
