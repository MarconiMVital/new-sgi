-- Somente fixtures transacionais do Supabase local; o rollback remove todos os registros.
begin;
set local plpgsql.check_asserts=on;
do $test$
declare actor uuid:=gen_random_uuid(); person uuid:=gen_random_uuid(); org_a uuid:=gen_random_uuid(); org_b uuid:=gen_random_uuid();
 sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid(); third uuid:=gen_random_uuid(); sp uuid:=gen_random_uuid();
 id_unit uuid; id_employee uuid; id_account uuid; company uuid; provider uuid; h uuid;
begin
 assert not has_schema_privilege('anon','sgi','usage');
 assert not has_schema_privilege('authenticated','sgi','usage');
 assert not has_function_privilege('authenticated','public.sgi_claim_auth_delivery(uuid)','EXECUTE');
 assert not has_function_privilege('anon','public.sgi_claim_auth_delivery(uuid)','EXECUTE');
 assert has_function_privilege('service_role','public.sgi_claim_auth_delivery(uuid)','EXECUTE');
 assert not has_function_privilege('anon','public.sgi_me()','EXECUTE');
 assert not has_table_privilege('sgi_auth_login','auth.users','SELECT');
 assert not has_table_privilege('sgi_auth_login','sgi.accounts','UPDATE');
 assert not (select rolbypassrls or rolsuper from pg_roles where rolname='sgi_auth_login');

 insert into auth.users(id,email,email_confirmed_at) values (person,person::text||'@sgi.example',now()),(actor,actor::text||'@sgi.example',now());
 insert into auth.sessions(id,user_id,created_at,updated_at) values(sa,person,now(),now()),(sb,person,now(),now()),(third,person,now(),now()),(sp,actor,now(),now());
 insert into sgi.identities(subject) values(person),(actor);
 insert into sgi.platform_principals(subject) values(actor);
 foreach company in array array[org_a,org_b] loop
   insert into sgi.companies(id,company_code,name) values(company,upper(substr(replace(company::text,'-',''),1,10)),'Empresa');
   insert into sgi.units(org_id,name) values(company,'Matriz') returning id into id_unit;
   insert into sgi.employees(org_id,unit_id,name) values(company,id_unit,'Pessoa') returning id into id_employee;
   insert into sgi.accounts(org_id,employee_id,subject,state,verified_at) values(company,id_employee,person,'active',now()) returning id into id_account;
   provider:=case company when org_a then sa else sb end;
   assert sgi.admit_session(gen_random_uuid()::text,provider,person,company,1,1,'cofre sintético',null)='member';
 end loop;
 assert not exists(select from sgi.session_scope(third,person));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',person,'session_id',sa,'org_id',org_b)::text,true);
 set local role authenticated;
 assert (select org_id from public.sgi_me())=org_a;
 reset role;
 assert not sgi.set_company_status(sa,person,org_b,true);
 assert sgi.admit_session('sem-prova',sp,actor,null,null,1,'cofre sintético',null) is null;
 insert into sgi.auth_challenges(handle_digest,rate_key,purpose,subject,state,credential_version,expires_at,provider_session_id)
 values('desafio','limite','platform_login',actor,'checking',1,now()+interval '10 min',sp) returning id into h;
 assert sgi.admit_session('sem-codigo-consumido',sp,actor,null,null,1,'cofre sintético',h) is null;
 update sgi.auth_challenges set native_kind='magiclink', verifier='prova-sintetica' where id=h;
 assert sgi.admit_session('com-prova',sp,actor,null,null,1,'cofre sintético',h)='platform';
 assert sgi.set_company_status(sp,actor,org_a,true);
 assert not exists(select from sgi.session_scope(sa,person));
 assert (select org_id from sgi.session_scope(sb,person))=org_b;
 assert (select count(*)=2 from sgi.accounts where subject=person);
 assert sgi.set_company_status(sp,actor,org_a,false);
 assert not exists(select from sgi.session_scope(sa,person));
 assert sgi.admit_session('geração-antiga',third,person,org_a,1,1,'cofre sintético',null) is null;
 assert sgi.admit_session('novo-login',third,person,org_a,2,1,'cofre sintético',null)='member';
 update auth.users set encrypted_password='credencial-sintetica-do-teste' where id=person;
 assert not exists(select from sgi.session_scope(sb,person));
 assert not exists(select from sgi.session_scope(third,person));
 assert exists(select from sgi.session_scope(sp,actor));
end;
$test$;
rollback;
