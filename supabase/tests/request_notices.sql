-- O runner cria a transação e a fixture de duas empresas. Não há chamadas externas.
set local plpgsql.check_asserts=on;
update pgmq.q_sgi_request_notices set vt='infinity';
do $$
declare author request_users; manager request_users; other request_users; tenant request_tenants; body jsonb;
  result jsonb; id uuid; intent uuid:=gen_random_uuid(); decision jsonb; item jsonb; feed jsonb;
  attempt uuid; job uuid; returned_event uuid; i int; delta interval;
  versions jsonb:='{"approved":"aviso.aprovar.v1","rejected":"aviso.reprovar.v1","returned":"aviso.corrigir.v1"}';
begin
  select * into strict author from request_users where label='requester' and n='X';
  select * into strict other from request_users where label='requester' and n='Y';
  select * into strict manager from request_users where label='lead' and n='X';
  select * into strict tenant from request_tenants where n='X';
  assert not has_function_privilege('authenticated','public.sgi_claim_request_notice(jsonb)','EXECUTE');
  assert not has_function_privilege('service_role','sgi.reconcile_request_notice(uuid,boolean,text)','EXECUTE');
  assert not has_function_privilege('sgi_auth_broker','sgi.inbox_entries(uuid,uuid,boolean,boolean,boolean)','EXECUTE');
  assert not has_function_privilege('anon','sgi.enable_request_notices()','EXECUTE');

  body:=pg_temp.people_form();
  result:=pg_temp.request_as('requester','requests.create',null,body,gen_random_uuid());
  id:=(result->>'id')::uuid;
  decision:=jsonb_build_object('revision',result->'revision','decision','return','reason','Conferir equipe');
  begin
    perform pg_temp.request_as('lead','requests.decide',id,decision,intent);
    raise exception 'ROLLBACK_TEST';
  exception when raise_exception then if sqlerrm<>'ROLLBACK_TEST' then raise; end if;
  end;
  assert not exists(select from sgi.deliveries where request_recipient_id=author.account);
  assert not exists(select from pgmq.q_sgi_request_notices where vt<>'infinity');
  result:=pg_temp.request_as('lead','requests.decide',id,decision,intent);
  assert result=pg_temp.request_as('lead','requests.decide',id,decision,intent);
  assert (select count(*)=2 from sgi.deliveries where request_recipient_id=author.account);
  for i in 1..2 loop
    select to_jsonb(x) into item from public.sgi_claim_request_notice(versions) x;
    if item is not null then
      assert item->>'event_kind'='returned';
      attempt:=(item->>'attempt_id')::uuid; job:=(item->>'delivery_id')::uuid;
    end if;
  end loop;
  assert attempt is not null;
  select request_event_id into returned_event from sgi.deliveries where deliveries.id=job;
  perform public.sgi_finish_fleet_notice(attempt,'accepted',null,'indevido');
  assert (select state='sending' from sgi.deliveries where deliveries.id=job);
  perform public.sgi_finish_request_notice(attempt,'uncertain','unknown_acceptance',null);
  perform sgi.wake_request_worker();
  assert not exists(select from pgmq.q_sgi_request_notices where message->>'job'=job::text);
  perform sgi.reconcile_request_notice(attempt,true,'Confirmação simulada no registro do provedor');
  feed:=sgi.workspace_notifications(author.sid,author.subject,'list',null);
  assert jsonb_array_length(feed)=1 and feed->0->>'email_state'='accepted' and (feed->0->>'can_correct')::boolean;
  assert sgi.workspace_notifications(other.sid,other.subject,'list',null)='[]'::jsonb;
  assert sgi.fleet_notifications(manager.sid,manager.subject,'list',null)='[]'::jsonb;
  begin
    perform sgi.workspace_notifications(other.sid,other.subject,'read',(feed->0->>'id')::uuid);
    raise exception 'Faltou negativa da outra empresa';
  exception when raise_exception then if sqlerrm<>'NOT_FOUND' then raise; end if; end;
  assert sgi.workspace_notifications(author.sid,author.subject,'read',(feed->0->>'id')::uuid)->>'read_at' is not null;
  result:=pg_temp.request_as('requester','requests.resubmit',id,body||jsonb_build_object('revision',result->'revision'),gen_random_uuid());
  assert not (sgi.workspace_notifications(author.sid,author.subject,'list',null)->0->>'can_correct')::boolean;

  perform pg_temp.request_as('lead','requests.decide',id,jsonb_build_object('revision',result->'revision','decision','reject','reason','Encerramento'),gen_random_uuid());
  perform public.sgi_claim_request_notice('{}');
  assert (select count(*)=1 from sgi.deliveries where request_recipient_id=author.account and state='pending' and attempts=0);
  for i in 1..6 loop
    update pgmq.q_sgi_request_notices q set vt=clock_timestamp()
      from sgi.deliveries d where q.message->>'job'=d.id::text and d.request_recipient_id=author.account;
    update sgi.deliveries set available_at=clock_timestamp() where request_recipient_id=author.account and state='pending';
    select to_jsonb(x) into strict item from public.sgi_claim_request_notice(versions) x;
    assert item->>'event_kind'='rejected';
    job:=(item->>'delivery_id')::uuid;
    perform public.sgi_finish_request_notice((item->>'attempt_id')::uuid,'retry','rate_limited',null);
    if i<6 then
      select available_at-clock_timestamp() into delta from sgi.deliveries where deliveries.id=job;
      assert extract(epoch from delta) between (array[60,300,900,3600,14400])[i]-2 and (array[60,300,900,3600,14400])[i];
    end if;
  end loop;
  assert (select state='failed' and attempts=6 from sgi.deliveries where deliveries.id=job);
  perform sgi.retry_request_notice(job,'Recusa confirmada, causa corrigida');
  update sgi.accounts set login_enabled=false where accounts.id=author.account;
  perform public.sgi_claim_request_notice(versions);
  assert (select state='ineligible' from sgi.deliveries where deliveries.id=job);
  assert (select count(*)=2 from sgi.deliveries where request_event_id=returned_event);
end $$;
rollback;
