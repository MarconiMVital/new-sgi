-- Fixtures exclusivas do emulador. Todos os efeitos, inclusive auditoria e outbox, sofrem rollback.
begin;
set local plpgsql.check_asserts=on;
create temp table permission_companies as select label,gen_random_uuid() org,gen_random_uuid() hq,
  gen_random_uuid() local_unit,gen_random_uuid() other_unit from (values ('A'),('B')) t(label);
insert into sgi.companies(id,company_code,name)
  select org,upper(left(replace(org::text,'-',''),12)),label from permission_companies;
select sgi.seed_company_catalogs(org) from permission_companies;
insert into sgi.units(id,org_id,name,kind,city)
  select u.id,c.org,u.label,u.kind,'3550308' from permission_companies c,
    lateral(values(c.hq,'Matriz','headquarters'),(c.local_unit,'Filial A','branch'),(c.other_unit,'Filial B','branch')) u(id,label,kind);
insert into sgi.activations(org_id,capability_id,enabled) select org,id,true from permission_companies cross join sgi.capabilities;
create temp table permission_people as select c.*,profile,gen_random_uuid() account,gen_random_uuid() employee,
  gen_random_uuid() subject,gen_random_uuid() sid from permission_companies c cross join (values('admin'),('manager'),('eligible'),('inactive')) p(profile);
update permission_people b set subject=a.subject from permission_people a
 where a.label='A' and b.label='B' and a.profile=b.profile and a.profile in ('admin','manager','eligible');
insert into auth.users(id,email,email_confirmed_at) select distinct subject,subject::text||'@sgi.example',now() from permission_people;
insert into sgi.identities(subject) select distinct subject from permission_people;
insert into sgi.employees(id,org_id,unit_id,name,department_id)
  select p.employee,p.org,case when p.profile='manager' then p.local_unit else p.hq end,p.profile,d.id
    from permission_people p join sgi.departments d on d.org_id=p.org and d.code='administration';
insert into sgi.accounts(id,org_id,employee_id,subject,state,login_enabled,verified_at)
  select account,org,employee,subject,case when profile='inactive' then 'inactive' else 'active' end,profile<>'inactive',now() from permission_people;
insert into sgi.authority_assignments(org_id,account_id,kind) select org,account,'company_admin' from permission_people where profile='admin';
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,subject,now(),now() from permission_people where profile<>'inactive';
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation,otp_verified_at)
  select sid::text,sid,subject,case when profile='admin' then 'admin' else 'member' end,1,org,account,1,
    case when profile='admin' then now() end from permission_people where profile<>'inactive';

create function pg_temp.command(op text,target uuid,member uuid,body jsonb,intent uuid default gen_random_uuid(),
  actor text default 'admin') returns jsonb language sql as $$
  select sgi.permissions_command(sid,subject,op,target,member,body,intent) from permission_people where label='A' and profile=actor
$$;
create function pg_temp.revision(team uuid) returns jsonb language sql as $$
  select jsonb_build_object('revision',revision) from sgi.groups where id=team
$$;
create function pg_temp.refuse(op text,target uuid,member uuid,body jsonb,reasons text[],actor text default 'admin') returns void language plpgsql as $$
begin
  begin
    perform pg_temp.command(op,target,member,body,gen_random_uuid(),actor);
  exception when raise_exception then
    if sqlerrm=any(reasons) then return; end if;
    raise;
  end;
  raise exception 'Operação indevidamente permitida: %',op;
end $$;
create function pg_temp.allowed(profile_name text,action text,company uuid,unit uuid default null) returns boolean language sql as $$
  select sgi.permission_allows(sid,subject,action,company,unit) from permission_people where label='A' and profile=profile_name
$$;

do $$
declare
  a permission_people; person permission_people; next_lead permission_people; foreign_person permission_people; inactive permission_people;
  manager_group uuid; finance_group uuid; extra uuid; reserved uuid; intent uuid:=gen_random_uuid(); changes jsonb;
  result jsonb; grant_set jsonb:='[{"permission":"allowance.decide","scope":"org"}]'; members_before int;
  invalid text[]:=array['ACTION_FORBIDDEN','VALIDATION_FAILED','INVALID_INPUT','STATE_CONFLICT','NOT_FOUND'];
  transfer_intent uuid:=gen_random_uuid(); test_event uuid:=gen_random_uuid(); previous_revision bigint;
begin
  select * into strict a from permission_people where label='A' and profile='admin';
  select * into strict person from permission_people where label='A' and profile='manager';
  select * into strict next_lead from permission_people where label='A' and profile='eligible';
  select * into strict foreign_person from permission_people where label='B' and profile='eligible';
  select * into strict inactive from permission_people where label='A' and profile='inactive';
  select id into strict manager_group from sgi.groups where org_id=a.org and template_code='local_manager';
  select id into strict finance_group from sgi.groups where org_id=a.org and template_code='finance_evaluator';
  select id into strict reserved from sgi.groups where org_id=a.org and exclusive_lead;
  assert (select count(*)=6 from sgi.groups where org_id=a.org);
  assert not exists(select from sgi.memberships where org_id=a.org);
  assert not has_function_privilege('authenticated','sgi.permissions_command(uuid,uuid,text,uuid,uuid,jsonb,uuid)','execute');
  assert not has_function_privilege('sgi_auth_broker','sgi.permission_allows(uuid,uuid,text,uuid,uuid,uuid,uuid,uuid)','execute');
  assert not has_table_privilege('sgi_auth_login','sgi.groups','update');
  assert not has_table_privilege('anon','sgi.lead_outbox','select');

  -- A06, A07. A combinação não converte uma autorização Unit em Org.
  perform pg_temp.command('members.add',manager_group,person.account,pg_temp.revision(manager_group));
  perform pg_temp.command('members.add',finance_group,person.account,pg_temp.revision(finance_group));
  assert pg_temp.allowed('manager','service.write',a.org,a.local_unit);
  assert not pg_temp.allowed('manager','service.write',a.org,a.other_unit);
  assert pg_temp.allowed('manager','allowance.decide',a.org,a.other_unit);
  assert not pg_temp.allowed('manager','allowance.decide',foreign_person.org,foreign_person.hq);
  assert not pg_temp.allowed('admin','allowance.decide',a.org,a.local_unit);
  assert not pg_temp.allowed('manager','settlement.read',a.org);
  assert not pg_temp.allowed('manager','settlement.write',a.org);
  assert not pg_temp.allowed('manager','report.read',a.org);
  assert not pg_temp.allowed('manager','service.delete',a.org,a.local_unit);
  update sgi.activations set enabled=false where org_id=a.org and capability_id=(select id from sgi.capabilities where code='logistics_expenses');
  assert not pg_temp.allowed('manager','allowance.decide',a.org);
  update sgi.activations set enabled=true where org_id=a.org and capability_id=(select id from sgi.capabilities where code='logistics_expenses');

  -- A08. Repetir uma criação devolve o mesmo grupo e um único evento.
  changes:=jsonb_build_object('name','Avaliação também autorizada','grants',grant_set);
  result:=pg_temp.command('groups.create',null,null,changes,intent);
  extra:=(result->>'id')::uuid;
  assert pg_temp.command('groups.create',null,null,changes,intent)=result;
  begin
    perform pg_temp.command('groups.create',null,null,changes||'{"name":"Outro nome"}',intent);
    raise exception 'A chave aceitou um conteúdo divergente';
  exception when raise_exception then if sqlerrm<>'IDEMPOTENCY_CONFLICT' then raise; end if; end;
  assert (select count(*)=1 from sgi.audit_events where command_key=intent);
  perform pg_temp.command('members.add',extra,person.account,pg_temp.revision(extra));
  perform pg_temp.command('members.remove',finance_group,person.account,pg_temp.revision(finance_group));
  assert pg_temp.allowed('manager','allowance.decide',a.org);
  perform pg_temp.command('groups.update',extra,null,pg_temp.revision(extra)||'{"grants":[]}');
  assert exists(select from sgi.memberships where group_id=extra and account_id=person.account and revoked_at is null);
  assert not pg_temp.allowed('manager','allowance.decide',a.org);
  assert pg_temp.allowed('manager','service.write',a.org,a.local_unit);
  perform pg_temp.command('groups.update',extra,null,pg_temp.revision(extra)||jsonb_build_object('grants',grant_set));
  perform pg_temp.command('groups.deactivate',extra,null,pg_temp.revision(extra));
  assert exists(select from sgi.memberships where group_id=extra and revoked_at is not null);
  assert exists(select from sgi.grants where group_id=extra and revoked_at is not null);
  assert not exists(select from sgi.grants where group_id=extra and revoked_at is null);
  assert not pg_temp.allowed('manager','allowance.decide',a.org);
  assert pg_temp.allowed('manager','service.write',a.org,a.local_unit);

  -- A07/A08 no serviço real da SPEC 05, com a mesma sessão antes e depois do commit lógico.
  changes:='{"name":"Cadastro temporário","grants":[{"permission":"employee.write","scope":"org"}]}';
  extra:=(pg_temp.command('groups.create',null,null,changes)->>'id')::uuid;
  perform pg_temp.command('members.add',extra,person.account,pg_temp.revision(extra));
  changes:=jsonb_build_object('full_name','Cadastro autorizado','unit_id',a.hq,
    'department_id',(select id from sgi.departments where org_id=a.org and code='operations'));
  result:=sgi.directory_command(person.sid,person.subject,'employees.create',null,changes,gen_random_uuid());
  assert exists(select from sgi.employees where id=(result->>'id')::uuid);
  perform pg_temp.command('members.remove',extra,person.account,pg_temp.revision(extra));
  begin
    perform sgi.directory_command(person.sid,person.subject,'employees.create',null,changes,gen_random_uuid());
    raise exception 'O cadastro foi permitido após a revogação';
  exception when raise_exception then if sqlerrm<>'ACTION_FORBIDDEN' then raise; end if; end;
  assert (select count(*)=1 from sgi.employees where org_id=a.org and name='Cadastro autorizado');

  -- O destinatário consulta e recebe; o remetente apenas consulta; terceiros não obtêm acesso.
  assert sgi.permission_allows(person.sid,person.subject,'protocol.read',a.org,null,null,a.account,person.account);
  assert sgi.permission_allows(person.sid,person.subject,'protocol.receive',a.org,null,null,a.account,person.account);
  assert sgi.permission_allows(person.sid,person.subject,'protocol.read',a.org,null,null,person.account,a.account);
  assert not sgi.permission_allows(person.sid,person.subject,'protocol.receive',a.org,null,null,person.account,a.account);
  assert not sgi.permission_allows(person.sid,person.subject,'protocol.read',a.org,null,null,next_lead.account,a.account);

  -- Não restaurar grant removido ao repetir provisionamento ou ao criar outra filial.
  perform pg_temp.command('groups.update',manager_group,null,pg_temp.revision(manager_group)||'{"grants":[]}');
  perform sgi.seed_company_catalogs(a.org);
  insert into sgi.units(org_id,name,kind,city) values(a.org,'Filial futura','branch','3550308');
  assert not exists(select from sgi.grants where group_id=manager_group and revoked_at is null);
  assert not pg_temp.allowed('manager','service.write',a.org,a.local_unit);

  -- A25 e atribuições reservadas. Os testes de tentativas recusadas não criam vínculos.
  select count(*) into members_before from sgi.memberships where org_id=a.org;
  perform pg_temp.refuse('groups.update',(select id from sgi.groups where org_id=foreign_person.org and template_code='requester'),
    null,'{"name":"Mudança recusada","revision":1}',array['NOT_FOUND']);
  perform pg_temp.refuse('admins.add',foreign_person.account,null,'{"revision":1}',array['NOT_FOUND']);
  perform pg_temp.refuse('members.add',manager_group,foreign_person.account,pg_temp.revision(manager_group),invalid);
  perform pg_temp.refuse('members.add',manager_group,next_lead.account,pg_temp.revision(manager_group),invalid,'manager');
  perform pg_temp.refuse('members.remove',manager_group,person.account,pg_temp.revision(manager_group),invalid,'manager');
  perform pg_temp.refuse('members.add',reserved,next_lead.account,pg_temp.revision(reserved),invalid);
  perform pg_temp.refuse('groups.deactivate',reserved,null,pg_temp.revision(reserved),invalid);
  perform pg_temp.refuse('groups.create',null,null,'{"name":"Plataforma","grants":[{"permission":"platform.company","scope":"org"}]}',invalid);
  perform pg_temp.refuse('groups.create',null,null,'{"name":"Revisão","grants":[{"permission":"request.review","scope":"lead"}]}',invalid);
  perform pg_temp.refuse('groups.create',null,null,'{"name":"Conta","account_id":"x","grants":[]}',invalid);
  perform pg_temp.refuse('groups.create',null,null,'{"name":"Inventado","grants":[{"permission":"new.permission","scope":"org"}]}',invalid);
  assert (select count(*)=members_before from sgi.memberships where org_id=a.org);

  -- A37. Na vacância, uma obrigação por canal, preservada durante retries.
  changes:=pg_temp.revision(reserved)||jsonb_build_object('expected_member_id',null,'next_member_id',person.account);
  perform pg_temp.refuse('lead.set',reserved,null,changes,invalid);
  perform pg_temp.refuse('lead.set',reserved,null,changes||jsonb_build_object('next_member_id',foreign_person.account),invalid);
  perform pg_temp.refuse('lead.set',reserved,null,changes||jsonb_build_object('next_member_id',inactive.account),invalid);
  perform sgi.record_lead_obligation(a.org,test_event,'fleet.change',person.account);
  perform sgi.record_lead_obligation(a.org,test_event,'fleet.change',person.account);
  assert (select count(*)=2 and bool_and(state='waiting_for_lead' and recipient_id is null) from sgi.lead_outbox where event_id=test_event);
  assert not pg_temp.allowed('admin','request.review',a.org);
  changes:=pg_temp.revision(reserved)||jsonb_build_object('expected_member_id',null,'next_member_id',next_lead.account);
  perform pg_temp.command('lead.set',reserved,null,changes);
  assert sgi.current_lead(a.org)=next_lead.account;
  assert pg_temp.allowed('eligible','request.review',a.org);
  assert (select count(*)=2 and bool_and(state='pending' and recipient_id=next_lead.account) from sgi.lead_outbox where event_id=test_event);
  perform pg_temp.refuse('lead.set',reserved,null,pg_temp.revision(reserved)||jsonb_build_object('expected_member_id',null,'next_member_id',a.account),array['LEAD_CONFLICT']);
  perform pg_temp.command('lead.set',reserved,null,pg_temp.revision(reserved)||jsonb_build_object('expected_member_id',next_lead.account,'next_member_id',a.account));
  assert (select bool_and(recipient_id=a.account) from sgi.lead_outbox where event_id=test_event);
  assert not pg_temp.allowed('eligible','request.review',a.org);
  previous_revision:=(pg_temp.revision(reserved)->>'revision')::bigint;
  assert sgi.directory_employee_detail(a.sid,a.subject,a.employee)->'lead_impact'='true'::jsonb;
  changes:=jsonb_build_object('revision',(select revision from sgi.employees where id=a.employee),'unit_id',a.local_unit);
  begin
    perform sgi.directory_command(a.sid,a.subject,'employees.update',a.employee,changes||'{"expected_lead":false}',gen_random_uuid());
    raise exception 'Transferência que causaria vacância não confirmada';
  exception when raise_exception then if sqlerrm<>'LEAD_CONFLICT' then raise; end if; end;
  assert sgi.current_lead(a.org)=a.account;
  changes:=changes||'{"expected_lead":true}';
  result:=sgi.directory_command(a.sid,a.subject,'employees.update',a.employee,changes,transfer_intent);
  assert result->'lead_vacated'='true'::jsonb;
  assert result=sgi.directory_command(a.sid,a.subject,'employees.update',a.employee,changes,transfer_intent);
  assert sgi.current_lead(a.org) is null;
  assert (pg_temp.revision(reserved)->>'revision')::bigint>previous_revision;
  assert not pg_temp.allowed('admin','request.review',a.org);

  -- A36. Nomeação exige novo acesso no tenant afetado; o subject mantém a sessão em B.
  perform pg_temp.command('admins.add',next_lead.account,null,jsonb_build_object('revision',(select revision from sgi.accounts where id=next_lead.account)));
  assert not exists(select from sgi.session_scope(next_lead.sid,next_lead.subject));
  assert exists(select from sgi.session_scope(foreign_person.sid,foreign_person.subject));
  assert exists(select from sgi.admin_terms where org_id=a.org and account_id=next_lead.account and granted_by=a.account and until_at is null);
  perform pg_temp.command('admins.remove',next_lead.account,null,jsonb_build_object('revision',(select revision from sgi.accounts where id=next_lead.account)));
  assert exists(select from sgi.admin_terms where org_id=a.org and account_id=next_lead.account and revoked_by=a.account and until_at is not null);
  delete from sgi.authority_assignments where org_id=a.org and account_id=a.account;
  begin
    perform pg_temp.command('groups.create',null,null,jsonb_build_object('name','Avaliação também autorizada','grants',grant_set),intent);
    raise exception 'O replay ocorreu após a perda da autoridade';
  exception when raise_exception then if sqlerrm<>'ACTION_FORBIDDEN' then raise; end if; end;
end $$;
rollback;
