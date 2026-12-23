-- Somente no banco descartável do ensaio. As duas empresas e cinco perfis por
-- empresa vieram de supabase/tests/fixtures/requests.sql, na mesma transação.
do $$declare
  t request_tenants := (select x from request_tenants x where n='X');
  evaluator request_users := (select x from request_users x where (n,label)=('X','finance'));
  writer request_users := (select x from request_users x where (n,label)=('X','local'));
  team uuid; trip uuid; line uuid; form jsonb;
begin
  if current_database() !~ '^sgi_recovery_source_[a-f0-9]{32}$' then raise exception 'Banco isolado obrigatório'; end if;
  insert into sgi.groups(org_id,name) values(t.org,'Prestação sintética') returning id into team;
  insert into sgi.grants(org_id,group_id,permission_code,scope) values(t.org,team,'settlement.write','org');
  insert into sgi.memberships(org_id,group_id,account_id) values(t.org,team,writer.account);
  form:=pg_temp.people_form()||jsonb_build_object('departure_date','2026-01-30','return_date','2026-02-02',
    'assignments',jsonb_build_array(jsonb_build_object('stage','common','transport','company_vehicle','vehicle_id',t.vehicle)),
    'reviewed_allowances',jsonb_build_array(jsonb_build_object('employee_id',t.traveler,'reviewed_cents','10000')));
  trip:=(pg_temp.request_as('lead','requests.create',null,form,gen_random_uuid())->>'id')::uuid;
  select id into strict line from sgi.allowances where request_id=trip;
  perform sgi.allowance_command_v2(evaluator.sid,evaluator.subject,'allowances.decide',line,'{"revision":1,"decision":"approve"}',gen_random_uuid());
  perform sgi.settlement_command(writer.sid,writer.subject,'settlements.record',line,'{"revision":2,"used_cents":"8500"}',gen_random_uuid());
  perform sgi.settlement_command(writer.sid,writer.subject,'settlements.record',line,
    '{"revision":3,"used_cents":"8500","returned_cents":"1000"}',gen_random_uuid());
  -- Duas linhas antigas por categoria. Uma ganhará guarda somente após o snapshot.
  insert into sgi.technical_errors(code,occurred_at) values
    ('web_request_failed',now()-interval '101 days'),('web_request_failed',now()-interval '100 days');
  insert into sgi.auth_audit(event,occurred_at) values
    ('session.admitted',now()-interval '8 months'),('session.admitted',now()-interval '7 months');
end $$;
commit;
