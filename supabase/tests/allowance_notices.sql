-- O runner abre uma transação com duas empresas. Usar relógio injetável, fila e destinatários locais.
set local plpgsql.check_asserts=on;
update pgmq.q_sgi_allowance_notices set vt='infinity';
savepoint original_fixtures;
do $$
declare t request_tenants; fin request_users; author request_users; other request_users;
  trip uuid; ids uuid[]; seen int; beneficiary uuid; item jsonb; inbox jsonb;
  intent uuid:=gen_random_uuid(); attempt uuid; job uuid; i int;
  sunday timestamptz:='2026-02-01 08:00 America/Sao_Paulo';
  holiday timestamptz:='2027-01-01 08:00 America/Sao_Paulo';
  versions jsonb:='{"decision":"aviso.verba.v1","summary":"aviso.resumo.v1"}';
begin
  select * into strict t from request_tenants where n='X';
  select * into strict fin from request_users where label='finance' and n='X';
  select * into strict author from request_users where label='requester' and n='X';
  select * into strict other from request_users where label='requester' and n='Y';
  assert not has_function_privilege('authenticated','public.sgi_claim_allowance_notice(jsonb)','EXECUTE');
  assert not has_function_privilege('service_role','sgi.claim_allowance_notice(jsonb,timestamptz)','EXECUTE');
  assert not has_function_privilege('service_role','sgi.enqueue_allowance_summaries(timestamptz)','EXECUTE');
  update sgi.employees set department_id=(select id from sgi.departments where org_id=t.org and is_finance),
    corporate_email=fin.subject::text||'@sgi.example' where id=fin.emp;

  -- Duas decisões abertas na mesma competência para a mesma pessoa avaliadora.
  for i in 1..2 loop
    trip:=(pg_temp.request_as('requester','requests.create',null,pg_temp.people_form(),gen_random_uuid())->>'id')::uuid;
    select id into strict beneficiary from sgi.allowances where request_id=trip;
    perform pg_temp.request_as('lead','requests.decide',trip,jsonb_build_object('decision','approve','revision',1,
      'assignments',jsonb_build_array(jsonb_build_object('stage','common','transport','company_vehicle','vehicle_id',t.vehicle)),
      'reviewed_allowances',jsonb_build_array(jsonb_build_object('allowance_id',beneficiary,'reviewed_cents','10000'))),gen_random_uuid());
    ids:=array_append(ids,beneficiary);
  end loop;
  perform sgi.enqueue_allowance_summaries(sunday-interval '1 minute');
  assert not exists(select from sgi.deliveries where org_id=t.org and summary_day is not null);
  perform sgi.enqueue_allowance_summaries(sunday);
  perform sgi.enqueue_allowance_summaries(sunday);
  assert (select count(*)=1 from sgi.deliveries where org_id=t.org and summary_day='2026-02-01');
  select to_jsonb(j) into strict item from sgi.claim_allowance_notice(versions,sunday) j;
  assert item->>'quantity'='2' and item->>'month'='2026-01-01' and item->>'event_kind'='summary';
  attempt:=(item->>'attempt_id')::uuid; job:=(item->>'delivery_id')::uuid;
  perform public.sgi_finish_request_notice(attempt,'accepted',null,'origem errada');
  perform public.sgi_finish_fleet_notice(attempt,'accepted',null,'origem errada');
  assert (select state='sending' from sgi.deliveries where id=job);
  perform public.sgi_finish_allowance_notice(attempt,'uncertain','unknown_acceptance',null);
  perform sgi.wake_allowance_worker();
  assert not exists(select from pgmq.q_sgi_allowance_notices where message->>'job'=job::text);
  perform sgi.reconcile_allowance_notice(attempt,true,'Aceite confirmado no provedor de teste');
  assert (select state='accepted' from sgi.deliveries where id=job);

  -- Revalidação de vínculo com o Financeiro após a reserva do resumo do dia seguinte.
  perform sgi.enqueue_allowance_summaries(sunday+interval '1 day');
  update sgi.employees set department_id=null where id=fin.emp;
  perform sgi.claim_allowance_notice(versions,sunday+interval '1 day');
  assert (select state='ineligible' from sgi.deliveries where org_id=t.org and summary_day='2026-02-02');
  update sgi.employees set department_id=(select id from sgi.departments where org_id=t.org and is_finance) where id=fin.emp;
  perform sgi.enqueue_allowance_summaries(holiday+interval '7 minutes');
  perform sgi.enqueue_allowance_summaries(holiday+interval '3 hours');
  assert (select generated=1 and started_at=holiday+interval '7 minutes' and failures=0
    from sgi.allowance_summary_runs where day='2027-01-01');
  assert (select count(*)=1 from sgi.deliveries where org_id=t.org and summary_day='2027-01-01');
  begin
    perform sgi.allowance_command(fin.sid,fin.subject,'allowances.decide',ids[1],
      '{"revision":1,"decision":"reject","reason":"Despesa já coberta."}',intent);
    raise exception 'ROLLBACK_TEST';
  exception when raise_exception then if sqlerrm<>'ROLLBACK_TEST' then raise; end if;
  end;
  assert not exists(select from sgi.deliveries where org_id=t.org and allowance_event_id is not null);
  for i in 1..2 loop
    perform sgi.allowance_command(fin.sid,fin.subject,'allowances.decide',ids[1],
      '{"revision":1,"decision":"reject","reason":"Despesa já coberta."}',intent);
  end loop;
  perform sgi.allowance_command(fin.sid,fin.subject,'allowances.decide',ids[2],
    '{"revision":1,"decision":"approve"}',gen_random_uuid());
  assert (select count(*)=4 from sgi.deliveries where org_id=t.org and allowance_event_id is not null);
  seen:=0;
  for i in 1..5 loop
    select to_jsonb(j) into item from sgi.claim_allowance_notice(versions,holiday) j;
    if item is not null then
      assert item->>'event_kind'='decision' and item->>'email'=author.subject::text||'@sgi.example';
      if item->>'decision'='reject' then assert item->>'reason'='Despesa já coberta.'; end if;
      perform public.sgi_finish_allowance_notice((item->>'attempt_id')::uuid,'accepted',null,'Aceite da decisão');
      seen:=seen+1;
    end if;
  end loop;
  assert seen=2;
  assert (select state='ineligible' from sgi.deliveries where org_id=t.org and summary_day='2027-01-01');
  perform sgi.enqueue_allowance_summaries(holiday+interval '1 day');
  assert not exists(select from sgi.deliveries where org_id=t.org and summary_day='2027-01-02');
  inbox:=sgi.workspace_notifications_v2(author.sid,author.subject,'list',null);
  assert jsonb_array_length(inbox)=2;
  assert exists(select from jsonb_array_elements(inbox) e where e->>'reason'='Despesa já coberta.' and e->>'source'='allowance');
  assert sgi.workspace_notifications(author.sid,author.subject,'list',null)='[]'::jsonb;
  assert sgi.workspace_notifications_v2(other.sid,other.subject,'list',null)='[]'::jsonb;
  begin
    perform sgi.workspace_notifications_v2(other.sid,other.subject,'read',(inbox->0->>'id')::uuid);
    raise exception 'Faltou negativa entre empresas';
  exception when raise_exception then if sqlerrm<>'NOT_FOUND' then raise; end if; end;
  assert sgi.workspace_notifications_v2(author.sid,author.subject,'read',(inbox->0->>'id')::uuid)->>'read_at' is not null;
end $$;
rollback to original_fixtures;
-- Duas empresas e duas competências vencidas, com dois avaliadores do Financeiro por empresa.
do $$
declare t request_tenants; p request_users; departure date; item record; denied date:='2027-01-02';
begin
  for t in select * from request_tenants loop
    for p in select * from request_users where org=t.org and label in ('local','finance') loop
      update sgi.employees set department_id=(select id from sgi.departments where org_id=t.org and is_finance),
        corporate_email=p.subject::text||'@sgi.example' where id=p.emp;
      if p.label='local' then
        insert into sgi.memberships(org_id,group_id,account_id,exclusive_lead)
          select t.org,g.id,p.account,false from sgi.groups g where g.org_id=t.org and g.template_code='finance_evaluator';
      end if;
    end loop;
    foreach departure in array array[date '2026-11-30',date '2026-12-01'] loop
      perform pg_temp.request_as('lead','requests.create',null,pg_temp.people_form(t.n)||jsonb_build_object(
        'departure_date',departure,'assignments',jsonb_build_array(jsonb_build_object('stage','common','transport','company_vehicle','vehicle_id',t.vehicle)),
        'reviewed_allowances',jsonb_build_array(jsonb_build_object('employee_id',t.traveler,'reviewed_cents','10000'))),gen_random_uuid(),t.n);
    end loop;
  end loop;
  perform sgi.enqueue_allowance_summaries('2026-12-31 08:00 America/Sao_Paulo');
  assert (select count(*)=4 from sgi.deliveries d join request_tenants f on f.org=d.org_id where summary_day='2026-12-31');
  perform sgi.enqueue_allowance_summaries('2027-01-01 08:00 America/Sao_Paulo');
  perform sgi.enqueue_allowance_summaries('2027-01-02 08:00 America/Sao_Paulo');
  perform sgi.enqueue_allowance_summaries('2027-01-02 08:00 America/Sao_Paulo');
  assert (select count(*)=16 from sgi.deliveries d join request_tenants f on f.org=d.org_id where summary_day between '2027-01-01' and denied);
  update sgi.memberships m set revoked_at=now() from request_tenants f,sgi.groups g
    where m.org_id=f.org and (g.org_id,g.id)=(m.org_id,m.group_id) and g.template_code='finance_evaluator' and m.revoked_at is null;
  for item in select id from sgi.deliveries d join request_tenants f on f.org=d.org_id where d.summary_day is not null loop
    perform sgi.claim_allowance_notice('{"summary":"aviso.resumo.v1"}','2027-01-02 08:00 America/Sao_Paulo');
  end loop;
  assert not exists(select from sgi.deliveries d join request_tenants f on f.org=d.org_id where summary_day is not null and state<>'ineligible');
end $$;
rollback;
