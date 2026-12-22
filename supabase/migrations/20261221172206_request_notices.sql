-- A entrega continua sendo a identidade única de um aviso em qualquer canal.
-- Na frota o ID é o da obrigação; em logística o vínculo é ao evento e destinatário.
alter table sgi.deliveries
  drop constraint deliveries_org_id_id_fkey,
  alter column vehicle_id drop not null,
  add column fleet_obligation_id uuid generated always as
    (case when vehicle_id is not null then id end) stored,
  add column request_event_id uuid,
  add column request_recipient_id uuid,
  add column request_channel text,
  add foreign key(org_id,fleet_obligation_id) references sgi.lead_outbox(org_id,id),
  add foreign key(org_id,request_event_id) references sgi.request_events(org_id,id),
  add foreign key(org_id,request_recipient_id) references sgi.accounts(org_id,id),
  add check ((vehicle_id is not null and request_event_id is null and request_recipient_id is null and request_channel is null)
    or (vehicle_id is null and request_event_id is not null and request_recipient_id is not null
    and request_channel is not null and request_channel in ('email','in_app'))),
  add unique(org_id,request_event_id,request_recipient_id,request_channel);

select pgmq.create('sgi_request_notices');

create function sgi.enqueue_request_decision() returns trigger
language plpgsql security invoker set search_path='' as $$
declare job uuid;
begin
  for job in
    insert into sgi.deliveries(id,org_id,generation,request_event_id,request_recipient_id,request_channel)
    select gen_random_uuid(),r.org_id,c.generation,new.id,r.requester_id,ch.channel
      from sgi.requests r join sgi.companies c on c.id=r.org_id
      cross join (values('email'),('in_app')) ch(channel)
      where (r.org_id,r.id)=(new.org_id,new.request_id) and (ch.channel='email' or new.event='returned')
    returning id
  loop
    perform pgmq.send('sgi_request_notices',jsonb_build_object('job',job));
  end loop;
  return new;
end $$;
create trigger request_decision_delivery after insert on sgi.request_events for each row
  when (new.event in ('approved','returned','rejected')) execute function sgi.enqueue_request_decision();

create function public.sgi_claim_request_notice(mail_versions jsonb)
returns table(attempt_id uuid,delivery_id uuid,email text,event_kind text)
language plpgsql security definer set search_path='' as $$
declare msg record; d sgi.deliveries; business sgi.request_events; company sgi.companies; version text; logical_name text;
begin
  select msg_id,(message->>'job')::uuid as job into msg from pgmq.read('sgi_request_notices',60,1);
  if not found then return; end if;
  select c.* into company from sgi.companies c join sgi.deliveries j on j.org_id=c.id where j.id=msg.job for share of c;
  select * into d from sgi.deliveries where id=msg.job and request_event_id is not null for update;
  if d.state is distinct from 'pending' then perform pgmq.archive('sgi_request_notices',msg.msg_id); return; end if;
  if d.available_at>clock_timestamp() then return; end if;
  select * into strict business from sgi.request_events where (org_id,id)=(d.org_id,d.request_event_id);
  event_kind:=business.event;
  logical_name:=case event_kind when 'approved' then 'aviso.aprovar' when 'returned' then 'aviso.corrigir' when 'rejected' then 'aviso.reprovar' end;
  version:=mail_versions->>event_kind;
  if d.request_channel='email' then
    if version is null then return; end if;
    if logical_name is null or split_part(version,'.',1)||'.'||split_part(version,'.',2)<>logical_name or
       version !~ '^aviso[.][a-z]+[.]v[1-9][0-9]{0,5}$' then raise exception 'INVALID_INPUT'; end if;
  end if;
  perform pgmq.archive('sgi_request_notices',msg.msg_id);
  select lower(u.email) into email from sgi.accounts a
    join auth.users u on u.id=a.subject
    join sgi.requests r on (r.org_id,r.requester_id)=(a.org_id,a.id)
    where (r.org_id,r.id)=(business.org_id,business.request_id) and a.id=d.request_recipient_id
      and company.status='active' and company.generation=d.generation and u.email_confirmed_at is not null
      and u.deleted_at is null and coalesce(u.banned_until,'-infinity')<=clock_timestamp()
      and exists(select from sgi.permission_sources(a.org_id,a.id) g
        where g.permission='request.read' and g.scope in ('self','org'))
    for share of a;
  if email is null then update sgi.deliveries set state='ineligible' where id=d.id; return; end if;
  if d.request_channel='in_app' then
    insert into sgi.notifications(org_id,delivery_id,recipient_id,occurred_at)
      values(d.org_id,d.id,d.request_recipient_id,business.at);
    update sgi.deliveries set state='delivered' where id=d.id;
    return;
  end if;
  insert into sgi.fleet_delivery_attempts(org_id,delivery_id,recipient_id,destination,template_version)
    values(d.org_id,d.id,d.request_recipient_id,email,version) returning id into attempt_id;
  update sgi.deliveries set state='sending',attempts=attempts+1 where id=d.id;
  delivery_id:=d.id;
  return next;
end $$;

-- Compartilhar a trilha e a política de tentativas. Cada entrada exige a origem correspondente.
create function sgi.finish_business_notice(attempt uuid,outcome text,reason_code text,reference text,request_source boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare a sgi.fleet_delivery_attempts; d sgi.deliveries; delay_seconds int;
begin
  if outcome is null or outcome not in ('accepted','retry','uncertain','failed') or
     (outcome='accepted' and (reference is null or length(reference) not between 1 and 256 or reason_code is not null)) or
     (outcome<>'accepted' and (reference is not null or reason_code is null or reason_code not in
       ('unknown_acceptance','recipient_denied','ip_denied','rejected','rate_limited','lease_expired'))) then raise exception 'INVALID_INPUT'; end if;
  select * into a from sgi.fleet_delivery_attempts where id=attempt;
  perform from sgi.lead_outbox where not request_source and id=a.delivery_id for update;
  select * into d from sgi.deliveries where id=a.delivery_id for update;
  if (d.request_event_id is not null) <> request_source or d.state is distinct from 'sending' then return; end if;
  update sgi.fleet_delivery_attempts set result=outcome,reason=reason_code,provider_ref=reference where id=attempt and result='sending';
  if not found then return; end if;
  if outcome='accepted' then
    update sgi.deliveries set state='accepted' where id=d.id;
    update sgi.lead_outbox set state='completed',recipient_id=a.recipient_id where not request_source and id=d.id;
  elsif outcome='retry' and d.attempts<6 then
    delay_seconds:=(array[60,300,900,3600,14400])[d.attempts];
    update sgi.deliveries set state='pending',available_at=clock_timestamp()+make_interval(secs=>delay_seconds) where id=d.id;
    perform pgmq.send(case when request_source then 'sgi_request_notices' else 'sgi_fleet_notices' end,jsonb_build_object('job',d.id),delay_seconds);
  else
    update sgi.deliveries set state=case when outcome='retry' then 'failed' else outcome end where id=d.id;
  end if;
end $$;

create function sgi.reconcile_business_notice(attempt uuid,accepted boolean,evidence text,request_source boolean) returns void
language plpgsql security invoker set search_path='' as $$
declare a sgi.fleet_delivery_attempts; d sgi.deliveries;
begin
  if accepted is null or evidence is null or length(btrim(evidence)) not between 1 and 256 then raise exception 'INVALID_INPUT'; end if;
  select * into a from sgi.fleet_delivery_attempts where id=attempt;
  perform from sgi.lead_outbox where not request_source and id=a.delivery_id for update;
  select * into d from sgi.deliveries where id=a.delivery_id for update;
  if (d.request_event_id is not null) <> request_source or d.state is distinct from 'uncertain' or a.result is distinct from 'uncertain' then raise exception 'STATE_CONFLICT'; end if;
  update sgi.fleet_delivery_attempts set reconciled_at=clock_timestamp(),reconciled_by=session_user,evidence_ref=evidence,
    result=case when accepted then 'accepted' else 'failed' end where id=attempt;
  if accepted then
    update sgi.deliveries set state='accepted' where id=d.id;
    update sgi.lead_outbox set state='completed',recipient_id=a.recipient_id where not request_source and id=d.id;
  elsif d.attempts<6 then
    update sgi.deliveries set state='pending',available_at=clock_timestamp() where id=d.id;
    perform pgmq.send(case when request_source then 'sgi_request_notices' else 'sgi_fleet_notices' end,jsonb_build_object('job',d.id));
  else
    update sgi.deliveries set state='failed' where id=d.id;
  end if;
end $$;

create function sgi.retry_business_notice(job uuid,evidence text,request_source boolean) returns void
language plpgsql security invoker set search_path='' as $$
begin
  if evidence is null or length(btrim(evidence)) not between 1 and 256 then raise exception 'INVALID_INPUT'; end if;
  perform from sgi.lead_outbox where not request_source and id=job for update;
  update sgi.deliveries set state='pending',attempts=0,available_at=clock_timestamp() where id=job and state='failed' and (request_event_id is not null)=request_source;
  if not found then raise exception 'STATE_CONFLICT'; end if;
  insert into sgi.fleet_notice_retries(delivery_id,evidence_ref) values(job,evidence);
  perform pgmq.send(case when request_source then 'sgi_request_notices' else 'sgi_fleet_notices' end,jsonb_build_object('job',job));
end $$;

create or replace function public.sgi_finish_fleet_notice(attempt uuid,outcome text,reason_code text,reference text)
returns void language sql security definer set search_path='' as $$
  select sgi.finish_business_notice(attempt,outcome,reason_code,reference,false)
$$;

create or replace function sgi.reconcile_fleet_notice(attempt uuid,accepted boolean,evidence text)
returns void language sql security invoker set search_path='' as $$
  select sgi.reconcile_business_notice(attempt,accepted,evidence,false)
$$;

create or replace function sgi.retry_fleet_notice(job uuid,evidence text)
returns void language sql security invoker set search_path='' as $$
  select sgi.retry_business_notice(job,evidence,false)
$$;

create or replace function public.sgi_finish_request_notice(attempt uuid,outcome text,reason_code text,reference text)
returns void language sql security definer set search_path='' as $$
  select sgi.finish_business_notice(attempt,outcome,reason_code,reference,true)
$$;

create or replace function sgi.reconcile_request_notice(attempt uuid,accepted boolean,evidence text)
returns void language sql security invoker set search_path='' as $$
  select sgi.reconcile_business_notice(attempt,accepted,evidence,true)
$$;

create or replace function sgi.retry_request_notice(job uuid,evidence text)
returns void language sql security invoker set search_path='' as $$
  select sgi.retry_business_notice(job,evidence,true)
$$;

create or replace function sgi.wake_fleet_worker() returns void language plpgsql security definer set search_path='' as $$
declare endpoint text; secret text; pending_attempt uuid;
begin
  for pending_attempt in select a.id from sgi.fleet_delivery_attempts a join sgi.deliveries d on d.id=a.delivery_id
    where d.vehicle_id is not null and result='sending' and started_at<clock_timestamp()-interval '90 seconds' order by started_at limit 32
  loop
    perform public.sgi_finish_fleet_notice(pending_attempt,'uncertain','lease_expired',null);
  end loop;
  -- Repor mensagens ausentes sem liberar tentativas em conciliação ou vacância.
  perform pgmq.send('sgi_fleet_notices',jsonb_build_object('job',due.id)) from (
    select d.id from sgi.deliveries d join sgi.lead_outbox o on o.id=d.id
    where d.state='pending' and o.state='pending' and d.available_at<=now()
      and not exists(select from pgmq.q_sgi_fleet_notices q where q.message->>'job'=d.id::text)
    order by d.available_at limit 32
  ) due;
  if not exists(select from pgmq.q_sgi_fleet_notices where vt<=now()) then return; end if;
  select decrypted_secret into endpoint from vault.decrypted_secrets where name='sgi_fleet_worker_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name='sgi_job_secret';
  if endpoint in ('https://voiwimgnyneiakdcksot.supabase.co/functions/v1/fleet-notifications',
    'http://kong:8000/functions/v1/fleet-notifications','http://supabase_kong_new-sgi:8000/functions/v1/fleet-notifications')
    and length(secret)>=32 then
    perform net.http_post(url:=endpoint,body:='{}',headers:=jsonb_build_object(
      'Content-Type','application/json','x-sgi-job-secret',secret),timeout_milliseconds:=20000);
  end if;
end $$;

create or replace function sgi.wake_request_worker() returns void language plpgsql security definer set search_path='' as $$
declare endpoint text; secret text; pending_attempt uuid;
begin
  for pending_attempt in select a.id from sgi.fleet_delivery_attempts a join sgi.deliveries d on d.id=a.delivery_id
    where d.request_event_id is not null and result='sending' and started_at<clock_timestamp()-interval '90 seconds' order by started_at limit 32
  loop
    perform public.sgi_finish_request_notice(pending_attempt,'uncertain','lease_expired',null);
  end loop;
  -- Repor mensagens ausentes sem liberar tentativas em conciliação ou vacância.
  perform pgmq.send('sgi_request_notices',jsonb_build_object('job',due.id)) from (
    select d.id from sgi.deliveries d
    where d.state='pending' and d.request_event_id is not null and d.available_at<=now()
      and not exists(select from pgmq.q_sgi_request_notices q where q.message->>'job'=d.id::text)
    order by d.available_at limit 32
  ) due;
  if not exists(select from pgmq.q_sgi_request_notices where vt<=now()) then return; end if;
  select decrypted_secret into endpoint from vault.decrypted_secrets where name='sgi_request_worker_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name='sgi_job_secret';
  if endpoint in ('https://voiwimgnyneiakdcksot.supabase.co/functions/v1/request-notifications',
    'http://kong:8000/functions/v1/request-notifications','http://supabase_kong_new-sgi:8000/functions/v1/request-notifications')
    and length(secret)>=32 then
    perform net.http_post(url:=endpoint,body:='{}',headers:=jsonb_build_object(
      'Content-Type','application/json','x-sgi-job-secret',secret),timeout_milliseconds:=20000);
  end if;
end $$;

-- Ativar somente depois de configurar o consumidor e testar a credencial do agendador.
create function sgi.enable_request_notices() returns void language plpgsql security invoker set search_path='' as $$
begin
  if not exists(select from vault.decrypted_secrets where name='sgi_request_worker_url' and decrypted_secret in
    ('https://voiwimgnyneiakdcksot.supabase.co/functions/v1/request-notifications',
     'http://kong:8000/functions/v1/request-notifications','http://supabase_kong_new-sgi:8000/functions/v1/request-notifications'))
    or not exists(select from vault.decrypted_secrets where name='sgi_job_secret' and length(decrypted_secret)>=32)
    then raise exception 'DEPENDENCY_UNAVAILABLE'; end if;
  perform cron.schedule('sgi-request-notices','15 seconds','select sgi.wake_request_worker()');
end $$;

revoke all on function sgi.enqueue_request_decision(),sgi.finish_business_notice(uuid,text,text,text,boolean),
  sgi.reconcile_business_notice(uuid,boolean,text,boolean),sgi.retry_business_notice(uuid,text,boolean),
  sgi.reconcile_request_notice(uuid,boolean,text),sgi.retry_request_notice(uuid,text),sgi.wake_request_worker(),
  sgi.enable_request_notices(),public.sgi_claim_request_notice(jsonb),public.sgi_finish_request_notice(uuid,text,text,text)
  from public,anon,authenticated,sgi_auth_broker,service_role;
grant execute on function public.sgi_claim_request_notice(jsonb),public.sgi_finish_request_notice(uuid,text,text,text)
  to service_role;
