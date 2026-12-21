-- O agendador continua usando as RPCs específicas de cada origem. A fila de retry é obtida da entrega.
create function sgi.business_notice_source(delivery sgi.deliveries) returns text
language sql immutable strict security invoker set search_path='' as $$
  select case when delivery.vehicle_id is not null then 'fleet' when delivery.request_event_id is not null then 'request' else 'allowance' end;
$$;
create function sgi.finish_business_notice(attempt uuid,outcome text,reason_code text,reference text,notice_source text)
returns void language plpgsql security invoker set search_path='' as $$
declare a sgi.fleet_delivery_attempts; d sgi.deliveries; delay_seconds int;
begin
  if outcome is null or outcome not in ('accepted','retry','uncertain','failed') or
     (outcome='accepted' and (reference is null or length(reference) not between 1 and 256 or reason_code is not null)) or
     (outcome<>'accepted' and (reference is not null or reason_code is null or reason_code not in
       ('unknown_acceptance','recipient_denied','ip_denied','rejected','rate_limited','lease_expired'))) then raise exception 'INVALID_INPUT'; end if;
  select * into a from sgi.fleet_delivery_attempts where id=attempt;
  perform from sgi.lead_outbox where notice_source='fleet' and id=a.delivery_id for update;
  select * into d from sgi.deliveries where id=a.delivery_id for update;
  if sgi.business_notice_source(d) is distinct from notice_source or d.state is distinct from 'sending' then return; end if;
  update sgi.fleet_delivery_attempts set result=outcome,reason=reason_code,provider_ref=reference where id=attempt and result='sending';
  if not found then return; end if;
  if outcome='accepted' then
    update sgi.deliveries set state='accepted' where id=d.id;
    update sgi.lead_outbox set state='completed',recipient_id=a.recipient_id where notice_source='fleet' and id=d.id;
  elsif outcome='retry' and d.attempts<6 then
    delay_seconds:=(array[60,300,900,3600,14400])[d.attempts];
    update sgi.deliveries set state='pending',available_at=clock_timestamp()+make_interval(secs=>delay_seconds) where id=d.id;
    perform pgmq.send('sgi_'||notice_source||'_notices',jsonb_build_object('job',d.id),delay_seconds);
  else
    update sgi.deliveries set state=case when outcome='retry' then 'failed' else outcome end where id=d.id;
  end if;
end $$;

create function sgi.reconcile_business_notice(attempt uuid,accepted boolean,evidence text,notice_source text) returns void
language plpgsql security invoker set search_path='' as $$
declare a sgi.fleet_delivery_attempts; d sgi.deliveries;
begin
  if accepted is null or evidence is null or length(btrim(evidence)) not between 1 and 256 then raise exception 'INVALID_INPUT'; end if;
  select * into a from sgi.fleet_delivery_attempts where id=attempt;
  perform from sgi.lead_outbox where notice_source='fleet' and id=a.delivery_id for update;
  select * into d from sgi.deliveries where id=a.delivery_id for update;
  if sgi.business_notice_source(d) is distinct from notice_source or d.state is distinct from 'uncertain' or a.result is distinct from 'uncertain' then raise exception 'STATE_CONFLICT'; end if;
  update sgi.fleet_delivery_attempts set reconciled_at=clock_timestamp(),reconciled_by=session_user,evidence_ref=evidence,
    result=case when accepted then 'accepted' else 'failed' end where id=attempt;
  if accepted then
    update sgi.deliveries set state='accepted' where id=d.id;
    update sgi.lead_outbox set state='completed',recipient_id=a.recipient_id where notice_source='fleet' and id=d.id;
  elsif d.attempts<6 then
    update sgi.deliveries set state='pending',available_at=clock_timestamp() where id=d.id;
    perform pgmq.send('sgi_'||notice_source||'_notices',jsonb_build_object('job',d.id));
  else
    update sgi.deliveries set state='failed' where id=d.id;
  end if;
end $$;

create function sgi.retry_business_notice(job uuid,evidence text,notice_source text) returns void
language plpgsql security invoker set search_path='' as $$
begin
  if evidence is null or length(btrim(evidence)) not between 1 and 256 then raise exception 'INVALID_INPUT'; end if;
  perform from sgi.lead_outbox where notice_source='fleet' and id=job for update;
  update sgi.deliveries set state='pending',attempts=0,available_at=clock_timestamp() where id=job and state='failed' and sgi.business_notice_source(deliveries)=notice_source;
  if not found then raise exception 'STATE_CONFLICT'; end if;
  insert into sgi.fleet_notice_retries(delivery_id,evidence_ref) values(job,evidence);
  perform pgmq.send('sgi_'||notice_source||'_notices',jsonb_build_object('job',job));
end $$;

create or replace function sgi.finish_business_notice(attempt uuid,outcome text,reason_code text,reference text,request_source boolean) returns void
language sql security invoker set search_path='' as $$
  select sgi.finish_business_notice(attempt,outcome,reason_code,reference,case when request_source then 'request' else 'fleet' end);
$$;
create function public.sgi_finish_allowance_notice(attempt uuid,outcome text,reason_code text,reference text) returns void
language sql security definer set search_path='' as $$
  select sgi.finish_business_notice(attempt,outcome,reason_code,reference,'allowance'::text);
$$;
create or replace function sgi.reconcile_business_notice(attempt uuid,accepted boolean,evidence text,request_source boolean) returns void
language sql security invoker set search_path='' as $$
  select sgi.reconcile_business_notice(attempt,accepted,evidence,case when request_source then 'request' else 'fleet' end);
$$;
create function sgi.reconcile_allowance_notice(attempt uuid,accepted boolean,evidence text) returns void
language sql security invoker set search_path='' as $$
  select sgi.reconcile_business_notice(attempt,accepted,evidence,'allowance'::text);
$$;
create or replace function sgi.retry_business_notice(job uuid,evidence text,request_source boolean) returns void
language sql security invoker set search_path='' as $$
  select sgi.retry_business_notice(job,evidence,case when request_source then 'request' else 'fleet' end);
$$;
create function sgi.retry_allowance_notice(job uuid,evidence text) returns void
language sql security invoker set search_path='' as $$
  select sgi.retry_business_notice(job,evidence,'allowance'::text);
$$;
create function sgi.wake_allowance_worker() returns void language plpgsql security definer set search_path='' as $$
declare endpoint text; secret text; pending_attempt uuid;
begin
  for pending_attempt in select a.id from sgi.fleet_delivery_attempts a join sgi.deliveries d on d.id=a.delivery_id
    where d.allowance_recipient_id is not null and result='sending' and started_at<clock_timestamp()-interval '90 seconds' order by started_at limit 32
  loop
    perform public.sgi_finish_allowance_notice(pending_attempt,'uncertain','lease_expired',null);
  end loop;
  -- Repor mensagens ausentes sem liberar tentativas em conciliação ou vacância.
  perform pgmq.send('sgi_allowance_notices',jsonb_build_object('job',due.id)) from (
    select d.id from sgi.deliveries d
    where d.state='pending' and d.allowance_recipient_id is not null and d.available_at<=now()
      and not exists(select from pgmq.q_sgi_allowance_notices q where q.message->>'job'=d.id::text)
    order by d.available_at limit 32
  ) due;
  if not exists(select from pgmq.q_sgi_allowance_notices where vt<=now()) then return; end if;
  select decrypted_secret into endpoint from vault.decrypted_secrets where name='sgi_allowance_worker_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name='sgi_job_secret';
  if endpoint in ('https://voiwimgnyneiakdcksot.supabase.co/functions/v1/allowance-notifications',
    'http://kong:8000/functions/v1/allowance-notifications','http://supabase_kong_new-sgi:8000/functions/v1/allowance-notifications')
    and length(secret)>=32 then
    perform net.http_post(url:=endpoint,body:='{}',headers:=jsonb_build_object(
      'Content-Type','application/json','x-sgi-job-secret',secret),timeout_milliseconds:=20000);
  end if;
end $$;

-- Ativar somente depois de configurar o consumidor e testar a credencial do agendador.
create function sgi.enable_allowance_notices() returns void language plpgsql security invoker set search_path='' as $$
begin
  if not exists(select from vault.decrypted_secrets where name='sgi_allowance_worker_url' and decrypted_secret in
    ('https://voiwimgnyneiakdcksot.supabase.co/functions/v1/allowance-notifications',
     'http://kong:8000/functions/v1/allowance-notifications','http://supabase_kong_new-sgi:8000/functions/v1/allowance-notifications'))
    or not exists(select from vault.decrypted_secrets where name='sgi_job_secret' and length(decrypted_secret)>=32)
    then raise exception 'DEPENDENCY_UNAVAILABLE'; end if;
  perform cron.schedule('sgi-allowance-summaries','* * * * *','select sgi.enqueue_allowance_summaries()');
  perform cron.schedule('sgi-allowance-notices','15 seconds','select sgi.wake_allowance_worker()');
end $$;

revoke all on function sgi.business_notice_source(sgi.deliveries),
  sgi.finish_business_notice(uuid,text,text,text,text),sgi.reconcile_business_notice(uuid,boolean,text,text),
  sgi.retry_business_notice(uuid,text,text),public.sgi_finish_allowance_notice(uuid,text,text,text),
  sgi.reconcile_allowance_notice(uuid,boolean,text),sgi.retry_allowance_notice(uuid,text),
  sgi.wake_allowance_worker(),sgi.enable_allowance_notices() from public,anon,authenticated,sgi_auth_broker,service_role;
grant execute on function public.sgi_finish_allowance_notice(uuid,text,text,text) to service_role;
