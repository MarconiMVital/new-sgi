-- As sessões persistentes do dblink disputam a mesma conta no banco descartável da suíte.
create table race.change_destination as select gen_random_uuid() as dest,gen_random_uuid() as proof;
insert into auth.users(id,email,email_confirmed_at,encrypted_password)
  select dest,dest::text||'@sgi.example',now(),'senha exclusiva dos testes' from race.change_destination;
insert into auth.sessions(id,user_id,created_at,updated_at) select proof,dest,now(),now() from race.change_destination;
update sgi.accounts a set state='active',login_enabled=true from race.context x where a.id=x.account_id;

create function race.start_change() returns jsonb language sql as $$
  select sgi.request_identity_change(f.other_session,f.other_subject,x.account_id,
    jsonb_build_object('revision',a.revision,'email',d.dest::text||'@sgi.example'),gen_random_uuid())
    from race.account_candidates f cross join race.change_destination d cross join race.context x
    join sgi.accounts a on a.id=x.account_id
$$;
begin;
select race.start_change();
select pg_temp.start_waiter('select race.start_change()');
commit;
select pg_temp.expect_error('STATE_CONFLICT');

select c.native_kind from sgi.auth_challenges h cross join lateral public.sgi_claim_change_code(h.id,repeat('b',64)) c
  where h.purpose='change_login';
update sgi.auth_challenges set state='checking',verifier='prova sintética' where purpose='change_login';
create function race.finish_change() returns boolean language sql as $$
  select sgi.complete_identity_change(h.id,d.proof) from sgi.auth_challenges h cross join race.change_destination d
    where h.purpose='change_login'
$$;
begin;
do $$begin assert race.finish_change(); end$$;
select pg_temp.start_waiter('select race.finish_change()');
commit;
do $$declare completed boolean; begin
  select ok into strict completed from dblink_get_result('waiter') as result(ok boolean);
  assert not completed;
  perform dblink_disconnect('waiter');
  assert (select count(*)=1 from sgi.audit_events where action='account.change_confirmed');
end$$;
\echo 'Uma solicitação e uma confirmação vencedoras em conexões concorrentes.'
