-- Banco descartável ou emulador. Nenhum registro pessoal ou envio real.
begin;
set local plpgsql.check_asserts=on;
create temp table acct_org as select x, gen_random_uuid() org, gen_random_uuid() unit from (values ('A'),('B')) t(x);
insert into sgi.companies(id,company_code,name) select org,upper(left(replace(org::text,'-',''),12)),x from acct_org;
select sgi.seed_company_catalogs(org) from acct_org;
insert into sgi.units(org_id,id,name,kind,city) select org,unit,'Matriz','headquarters','3550308' from acct_org;
create temp table acct_people as select x,org,p,unit,gen_random_uuid() employee,gen_random_uuid() account,
   gen_random_uuid() subject,gen_random_uuid() sid from acct_org cross join (values ('admin'),('member'),('new'),('extra')) roles(p);
-- Mesmo subject em duas empresas, contas e sessões próprias.
update acct_people b set subject=a.subject from acct_people a where b.x='B' and a.x='A' and a.p=b.p and a.p='member';
insert into auth.users(id,email,email_confirmed_at) select distinct subject,subject::text||'@sgi.example',now() from acct_people;
insert into sgi.employees(id,org_id,unit_id,name,department_id,corporate_email)
 select employee,p.org,unit,p,d.id,case when d.is_finance then 'financeiro@sgi.example' end
 from acct_people p join sgi.departments d on d.org_id=p.org and d.code=case when p.p='member' then 'finance' else 'administration' end;
insert into sgi.identities(subject) select distinct subject from acct_people where p in ('admin','member');
insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at)
 select account,org,employee,subject,'active',now() from acct_people where p in ('admin','member');
insert into sgi.authority_assignments(org_id,account_id,kind) select org,account,'company_admin' from acct_people where p='admin';
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,subject,now(),now() from acct_people where p in ('admin','member');
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation,otp_verified_at)
 select sid::text,sid,subject,p,1,org,account,1,case when p='admin' then now() end from acct_people where p in ('admin','member');

create function pg_temp.cmd(who text,op text,target uuid,body jsonb,command_key uuid) returns jsonb language sql as $$
 select sgi.account_command(sid,subject,op,target,body,command_key) from acct_people where x='A' and p=who
$$;
create function pg_temp.denied(who text,op text,target uuid,body jsonb,command_key uuid,reason text) returns void language plpgsql as $$
begin
 begin
   perform pg_temp.cmd(who,op,target,body,command_key);
 exception when raise_exception then
   if sqlerrm=reason then return; end if;
   raise;
 end;
 raise exception 'Aceitação indevida da operação %',op;
end $$;

do $$
declare
 admin acct_people; member acct_people; other_member acct_people; other_admin acct_people; candidate acct_people; extra acct_people;
 team uuid; foreign_team uuid; lead_group uuid; job uuid; new_id uuid;
 cmd_id uuid := gen_random_uuid(); body jsonb; answer jsonb; opts jsonb; change_id uuid := gen_random_uuid();
begin
 select * into strict admin from acct_people where x='A' and p='admin';
 select * into strict member from acct_people where x='A' and p='member';
 select * into strict candidate from acct_people where x='A' and p='new';
 select * into strict extra from acct_people where x='A' and p='extra';
 select * into strict other_member from acct_people where x='B' and p='member';
 select * into strict other_admin from acct_people where x='B' and p='admin';
 insert into sgi.groups(org_id,name) values(admin.org,'Equipe') returning id into team;
 insert into sgi.groups(org_id,name) values(other_admin.org,'Equipe B') returning id into foreign_team;
 select id into strict lead_group from sgi.groups where org_id=admin.org and exclusive_lead;
 assert not has_function_privilege('anon','sgi.account_command(uuid,uuid,text,uuid,jsonb,uuid)','execute');
 assert not has_function_privilege('authenticated','sgi.account_command(uuid,uuid,text,uuid,jsonb,uuid)','execute');
 assert not has_function_privilege('sgi_auth_login','sgi.account_update(uuid,uuid,uuid,jsonb,uuid)','execute');
 assert not has_table_privilege('sgi_auth_login','sgi.account_directory','select');
 assert has_function_privilege('sgi_auth_login','sgi.account_command(uuid,uuid,text,uuid,jsonb,uuid)','execute');
 -- A25 e A35. Só o Admin interno pode listar e provisionar.
 perform pg_temp.denied('member','list',null,'{}',null,'ACTION_FORBIDDEN');
 perform pg_temp.denied('admin','get',other_member.account,'{}',null,'NOT_FOUND');
 perform pg_temp.denied('admin','provision_status',other_member.employee,'{}',null,'NOT_FOUND');
 assert jsonb_array_length(pg_temp.cmd('admin','list',null,'{}',null))=2;
 assert pg_temp.cmd('admin','list',null,jsonb_build_object('unit_id',other_member.unit),null)='[]'::jsonb;
 assert jsonb_array_length(pg_temp.cmd('admin','list',null,'{"q":"member"}',null))=1;
 opts := pg_temp.cmd('admin','options',null,'{}',null);
 assert opts->'groups' @> jsonb_build_array(jsonb_build_object('id',team,'name','Equipe'));
 assert not (opts->'groups' @> jsonb_build_array(jsonb_build_object('id',lead_group)));
 assert jsonb_array_length(opts->'units')=1;
 insert into sgi.activations(org_id,capability_id,enabled) select admin.org,id,true from sgi.capabilities where code in ('allocation','vehicle_registry','finance');
 -- A27. O aviso acompanha o direito efetivo do titular sem modificar o destino.
 assert (pg_temp.cmd('admin','get',member.account,'{}',null)->>'missing_report_read')::boolean;
 insert into sgi.memberships(org_id,group_id,account_id) values(admin.org,team,member.account);
 insert into sgi.grants(org_id,group_id,permission_code,scope) values(admin.org,team,'report.read','org');
 assert not (pg_temp.cmd('admin','get',member.account,'{}',null)->>'missing_report_read')::boolean;
 assert jsonb_array_length(pg_temp.cmd('admin','list',null,jsonb_build_object('group_id',team),null))=1;
 assert not exists(select from sgi.directory_verified_destinations where account_id=member.account);
 assert exists(select from sgi.directory_finance_recipients where account_id=member.account);
 -- A05. A criação registra só o trabalho até o provedor estar pronto.
 body := jsonb_build_object('employee_id',candidate.employee,'email',candidate.subject::text||'@sgi.example','group_ids',array[team]);
 perform pg_temp.denied('member','create',null,body,cmd_id,'ACTION_FORBIDDEN');
 perform pg_temp.denied('admin','create',null,body||jsonb_build_object('group_ids',array[foreign_team]),cmd_id,'VALIDATION_FAILED');
 perform pg_temp.denied('admin','create',null,body||jsonb_build_object('group_ids',array[lead_group]),cmd_id,'VALIDATION_FAILED');
 perform pg_temp.denied('admin','create',null,body||jsonb_build_object('employee_id',other_member.employee),cmd_id,'NOT_FOUND');
 assert pg_temp.cmd('admin','provision_status',candidate.employee,'{}',null)->>'state'='none';
 answer := pg_temp.cmd('admin','create',null,body,cmd_id);
 assert answer='{"kind":"pending"}' and pg_temp.cmd('admin','create',null,body,cmd_id)=answer;
 perform pg_temp.denied('admin','create',null,body||jsonb_build_object('employee_id',extra.employee),cmd_id,'IDEMPOTENCY_CONFLICT');
 perform pg_temp.denied('admin','create',null,body||jsonb_build_object('employee_id',extra.employee),gen_random_uuid(),'ACCOUNT_LINKED');
 perform pg_temp.denied('admin','create',null,body,gen_random_uuid(),'ACCOUNT_LINKED');
 assert pg_temp.cmd('admin','provision_status',candidate.employee,'{}',null)->>'state'='pending';
 select id into strict job from sgi.account_provisions where org_id=admin.org and employee_id=candidate.employee;
 perform public.sgi_finish_provision(job,true);
 perform public.sgi_finish_provision(job,true);
 answer := pg_temp.cmd('admin','provision_status',candidate.employee,'{}',null);
 new_id := (answer->>'account_id')::uuid;
 assert answer->>'state'='done' and new_id is not null;
 assert (select count(*)=1 from sgi.memberships where group_id=team and account_id=new_id);
 assert (select count(*)=1 from sgi.audit_events where target_id=new_id and command_key=cmd_id and action='account.provisioned');
 assert pg_temp.cmd('admin','get',new_id,'{}',null)->>'state'='pending';
 -- A reserva inicial pendente é protegida mesmo durante uma conciliação com outro Admin ativo.
 insert into sgi.authority_assignments values(admin.org,new_id,'company_admin');
 insert into sgi.provisioning(org_id,command_id,platform_actor,actor_session,generation,headquarters_id,employee_id,job_id,account_id,state)
   values(admin.org,gen_random_uuid(),other_admin.subject,other_admin.sid,1,admin.unit,candidate.employee,job,new_id,'complete');
 perform pg_temp.denied('admin','update',new_id,'{"revision":1,"login_enabled":false}',gen_random_uuid(),'LAST_ADMIN');
 begin
   perform sgi.permissions_command(admin.sid,admin.subject,'admins.remove',new_id,null,'{"revision":1}',gen_random_uuid());
   raise exception 'A nomeação inicial pendente foi removida';
 exception when raise_exception then if sqlerrm<>'LAST_ADMIN' then raise; end if; end;
 delete from sgi.provisioning where org_id=admin.org;
 delete from sgi.authority_assignments where org_id=admin.org and account_id=new_id;
 -- Uma conta desativada antes da primeira verificação deve retornar ao primeiro acesso.
 answer := pg_temp.cmd('admin','update',new_id,'{"revision":1,"login_enabled":false}',change_id);
 assert answer->>'state'='inactive' and (answer->>'revision')::int=2;
 assert pg_temp.cmd('admin','update',new_id,'{"revision":1,"login_enabled":false}',change_id)=answer;
 perform pg_temp.denied('admin','create',null,body,gen_random_uuid(),'ACCOUNT_LINKED');
 perform pg_temp.denied('admin','update',new_id,'{"revision":1,"login_enabled":true}',gen_random_uuid(),'STALE_REVISION');
 answer := pg_temp.cmd('admin','update',new_id,'{"revision":2,"login_enabled":true}',gen_random_uuid());
 assert answer->>'state'='pending';
 -- A56. Desativar a conta do Financeiro de A preserva a sessão de B e os grupos comuns.
 insert into sgi.memberships(org_id,group_id,account_id,exclusive_lead) values(admin.org,lead_group,member.account,true);
 perform pg_temp.denied('admin','update',member.account,'{"revision":1,"login_enabled":false,"expected_lead":false}',gen_random_uuid(),'LEAD_CONFLICT');
 answer:=pg_temp.cmd('admin','update',member.account,'{"revision":1,"login_enabled":false,"expected_lead":true}',cmd_id);
 assert answer->'lead_vacated'='true'::jsonb;
 assert answer=pg_temp.cmd('admin','update',member.account,'{"revision":1,"login_enabled":false,"expected_lead":true}',cmd_id);
 assert not exists(select from sgi.session_scope(member.sid,member.subject));
 assert exists(select from sgi.session_scope(other_member.sid,other_member.subject));
 assert exists(select from sgi.memberships where account_id=member.account and group_id=team and revoked_at is null);
 assert exists(select from sgi.memberships where account_id=member.account and exclusive_lead and revoked_at is not null);
 assert not exists(select from sgi.directory_finance_recipients where account_id=member.account);
 answer := pg_temp.cmd('admin','update',member.account,'{"revision":2,"login_enabled":true}',gen_random_uuid());
 assert answer->>'state'='active' and not exists(select from sgi.session_scope(member.sid,member.subject));
 perform pg_temp.denied('admin','update',admin.account,'{"revision":1,"login_enabled":false}',gen_random_uuid(),'LAST_ADMIN');
 -- Revogação do grupo entre a reserva e a confirmação impede a criação inteira.
 body := body||jsonb_build_object('employee_id',extra.employee,'email',extra.subject::text||'@sgi.example');
 perform pg_temp.cmd('admin','create',null,body,gen_random_uuid());
 update sgi.groups set deactivated_at=clock_timestamp() where id=team;
 select id into strict job from sgi.account_provisions where org_id=admin.org and employee_id=extra.employee;
 perform public.sgi_finish_provision(job,true);
 assert pg_temp.cmd('admin','provision_status',extra.employee,'{}',null)->>'state'='failed';
 assert not exists(select from sgi.accounts where employee_id=extra.employee);
 -- A verificação do Admin precede qualquer replay.
 delete from sgi.authority_assignments where org_id=admin.org and account_id=admin.account;
 perform pg_temp.denied('admin','create',null,body,cmd_id,'ACTION_FORBIDDEN');
end $$;
rollback;
