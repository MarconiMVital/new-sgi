-- O evento já comprometido pertence à empresa e ao veículo. Cada canal mantém
-- seu desfecho, inclusive quando o titular muda com uma tentativa em andamento.
create unique index lead_outbox_org_id on sgi.lead_outbox(org_id,id);
create table sgi.deliveries (
  id uuid primary key,
  org_id uuid not null,
  vehicle_id uuid not null,
  generation bigint not null,
  state text not null default 'pending' check(state in ('pending','sending','delivered','accepted','failed','uncertain','ineligible')),
  attempts int not null default 0 check(attempts between 0 and 6),
  available_at timestamptz not null default now(),
  foreign key(org_id,id) references sgi.lead_outbox(org_id,id),
  foreign key(org_id,vehicle_id) references sgi.vehicles(org_id,id),
  unique(org_id,id)
);
create index fleet_delivery_due on sgi.deliveries(available_at) where state='pending';
create table sgi.fleet_delivery_attempts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  delivery_id uuid not null,
  recipient_id uuid not null,
  destination text not null,
  template_version text not null,
  started_at timestamptz not null default clock_timestamp(),
  result text not null default 'sending' check(result in ('sending','accepted','failed','retry','uncertain')),
  reason text,
  provider_ref text,
  reconciled_at timestamptz,
  reconciled_by name,
  evidence_ref text,
  foreign key(org_id,delivery_id) references sgi.deliveries(org_id,id),
  foreign key(org_id,recipient_id) references sgi.accounts(org_id,id)
);
create unique index fleet_delivery_inflight on sgi.fleet_delivery_attempts(delivery_id) where result in ('sending','uncertain');
create index fleet_delivery_attempt_job on sgi.fleet_delivery_attempts(delivery_id,started_at);
create table sgi.notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  delivery_id uuid not null unique,
  recipient_id uuid not null,
  occurred_at timestamptz not null,
  read_at timestamptz,
  foreign key(org_id,delivery_id) references sgi.deliveries(org_id,id),
  foreign key(org_id,recipient_id) references sgi.accounts(org_id,id)
);
create index fleet_inbox_recipient on sgi.notifications(org_id,recipient_id,occurred_at desc,id desc);
alter table sgi.deliveries enable row level security;
alter table sgi.notifications enable row level security;
alter table sgi.fleet_delivery_attempts enable row level security;
revoke all on sgi.deliveries,sgi.notifications,sgi.fleet_delivery_attempts from public,anon,authenticated,sgi_auth_broker,service_role;

select pgmq.create('sgi_fleet_notices');
create function sgi.enqueue_fleet_notice() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='INSERT' then
    -- As obrigações sintéticas antigas sem evento do cadastro não têm produtor operacional.
    insert into sgi.deliveries(id,org_id,generation,vehicle_id)
      select new.id,new.org_id,c.generation,v.id from sgi.audit_events e
      join sgi.companies c on c.id=e.org_id
      join sgi.vehicles v on v.org_id=c.id and v.id::text=e.changes->>'vehicle_id'
      where e.id=new.event_id and e.org_id=new.org_id;
    if not found then return new; end if;
  end if;
  if new.state='pending' and exists(select from sgi.deliveries where id=new.id and state='pending') then
    perform pgmq.send('sgi_fleet_notices',jsonb_build_object('job',new.id));
  end if;
  return new;
end $$;
create trigger fleet_obligation_created after insert on sgi.lead_outbox
for each row when(new.kind='fleet.change') execute function sgi.enqueue_fleet_notice();
create trigger fleet_obligation_reassigned after update of state,recipient_id on sgi.lead_outbox
for each row when(new.kind='fleet.change' and (new.state,new.recipient_id) is distinct from (old.state,old.recipient_id))
execute function sgi.enqueue_fleet_notice();

-- A reserva do canal usa a mesma ordem de locks da nomeação e da suspensão.
-- Sem manter transação aberta, o worker recebe apenas uma tentativa de e-mail.
create function public.sgi_claim_fleet_notice(mail_version text)
returns table(attempt_id uuid,delivery_id uuid,email text)
language plpgsql security definer set search_path='' as $$
declare msg record; ob sgi.lead_outbox; d sgi.deliveries; company sgi.companies; lead_id uuid;
begin
  if mail_version is not null and mail_version !~ '^aviso[.]frota[.]v[1-9][0-9]{0,5}$' then raise exception 'INVALID_INPUT'; end if;
  select msg_id,(message->>'job')::uuid as job into msg from pgmq.read('sgi_fleet_notices',60,1);
  if not found then return; end if;
  select c.* into company from sgi.companies c join sgi.deliveries item on item.org_id=c.id where item.id=msg.job for share of c;
  perform from sgi.groups g where g.org_id=company.id and g.exclusive_lead for update;
  select * into ob from sgi.lead_outbox where id=msg.job and kind='fleet.change' for update;
  select * into d from sgi.deliveries where id=msg.job for update;
  if d.id is null or d.state<>'pending' or ob.state<>'pending' then
    perform pgmq.archive('sgi_fleet_notices',msg.msg_id);
    return;
  end if;
  if d.available_at>clock_timestamp() or (ob.channel='email' and mail_version is null) then return; end if;
  perform pgmq.archive('sgi_fleet_notices',msg.msg_id);
  lead_id:=sgi.current_lead(d.org_id);
  -- Mesmo se um evento estiver na fila antes da troca, só o vínculo atual pode recebê-lo.
  if company.status<>'active' or company.generation<>d.generation then
    update sgi.deliveries set state='ineligible' where id=d.id;
    return;
  end if;
  if lead_id is null then
    update sgi.lead_outbox set recipient_id=null,state='waiting_for_lead' where id=d.id;
    return;
  end if;
  if ob.recipient_id<>lead_id then
    update sgi.lead_outbox set recipient_id=lead_id where id=d.id;
    return;
  end if;
  select lower(u.email) into email from sgi.accounts a join auth.users u on u.id=a.subject
    where a.org_id=d.org_id and a.id=lead_id and u.email_confirmed_at is not null
      and u.deleted_at is null and coalesce(u.banned_until,'-infinity')<=clock_timestamp()
      and exists(select from sgi.permission_sources(d.org_id,lead_id) p where p.permission='fleet.read' and p.scope='org');
  if email is null then
    update sgi.deliveries set state='ineligible' where id=d.id;
    return;
  end if;
  if ob.channel='in_app' then
    insert into sgi.notifications(org_id,delivery_id,recipient_id,occurred_at)
      values(d.org_id,d.id,lead_id,ob.created_at);
    update sgi.deliveries set state='delivered' where id=d.id;
    update sgi.lead_outbox set state='completed' where id=d.id;
    return;
  end if;
  insert into sgi.fleet_delivery_attempts(org_id,delivery_id,recipient_id,destination,template_version)
    values(d.org_id,d.id,lead_id,email,mail_version) returning id into attempt_id;
  update sgi.deliveries set state='sending',attempts=attempts+1 where id=d.id;
  delivery_id:=d.id;
  return next;
end $$;

-- Consolidar um aceite no titular da tentativa, inclusive se a obrigação mudou
-- de titular enquanto o provedor respondia. O próximo destinatário só é
-- resolvido novamente após uma recusa confirmada.
create function public.sgi_finish_fleet_notice(attempt uuid,outcome text,reason_code text,reference text)
returns void language plpgsql security definer set search_path='' as $$
declare a sgi.fleet_delivery_attempts; d sgi.deliveries; delay_seconds int;
begin
  if outcome is null or outcome not in ('accepted','retry','uncertain','failed') or
     (outcome='accepted' and (reference is null or length(reference) not between 1 and 256 or reason_code is not null)) or
     (outcome<>'accepted' and (reference is not null or reason_code is null or reason_code not in
       ('unknown_acceptance','recipient_denied','ip_denied','rejected','rate_limited','lease_expired'))) then raise exception 'INVALID_INPUT'; end if;
  select * into a from sgi.fleet_delivery_attempts where id=attempt;
  perform from sgi.lead_outbox where id=a.delivery_id for update;
  select * into d from sgi.deliveries where id=a.delivery_id for update;
  if d.state is distinct from 'sending' then return; end if;
  update sgi.fleet_delivery_attempts set result=outcome,reason=reason_code,provider_ref=reference where id=attempt and result='sending';
  if not found then return; end if;
  if outcome='accepted' then
    update sgi.deliveries set state='accepted' where id=d.id;
    update sgi.lead_outbox set state='completed',recipient_id=a.recipient_id where id=d.id;
  elsif outcome='retry' and d.attempts<6 then
    delay_seconds:=(array[60,300,900,3600,14400])[d.attempts];
    update sgi.deliveries set state='pending',available_at=clock_timestamp()+make_interval(secs=>delay_seconds) where id=d.id;
    perform pgmq.send('sgi_fleet_notices',jsonb_build_object('job',d.id),delay_seconds);
  else
    update sgi.deliveries set state=case when outcome='retry' then 'failed' else outcome end where id=d.id;
  end if;
end $$;

-- Somente o operador do banco pode afirmar a presença/ausência de aceite após
-- conciliar a tag da tentativa nos registros transacionais. Guardar o protocolo.
create function sgi.reconcile_fleet_notice(attempt uuid,accepted boolean,evidence text) returns void
language plpgsql security invoker set search_path='' as $$
declare a sgi.fleet_delivery_attempts; d sgi.deliveries;
begin
  if accepted is null or evidence is null or length(btrim(evidence)) not between 1 and 256 then raise exception 'INVALID_INPUT'; end if;
  select * into a from sgi.fleet_delivery_attempts where id=attempt;
  perform from sgi.lead_outbox where id=a.delivery_id for update;
  select * into d from sgi.deliveries where id=a.delivery_id for update;
  if d.state is distinct from 'uncertain' or a.result is distinct from 'uncertain' then raise exception 'STATE_CONFLICT'; end if;
  update sgi.fleet_delivery_attempts set reconciled_at=clock_timestamp(),reconciled_by=session_user,evidence_ref=evidence,
    result=case when accepted then 'accepted' else 'failed' end where id=attempt;
  if accepted then
    update sgi.deliveries set state='accepted' where id=d.id;
    update sgi.lead_outbox set state='completed',recipient_id=a.recipient_id where id=d.id;
  elsif d.attempts<6 then
    update sgi.deliveries set state='pending',available_at=clock_timestamp() where id=d.id;
    perform pgmq.send('sgi_fleet_notices',jsonb_build_object('job',d.id));
  else
    update sgi.deliveries set state='failed' where id=d.id;
  end if;
end $$;

-- Registrar a recuperação externa antes de reabrir uma falha terminal conhecida.
create table sgi.fleet_notice_retries (
  id bigint generated always as identity primary key,
  delivery_id uuid not null references sgi.deliveries,
  evidence_ref text not null check(length(btrim(evidence_ref)) between 1 and 256),
  requested_at timestamptz not null default clock_timestamp(),
  requested_by name not null default session_user
);
alter table sgi.fleet_notice_retries enable row level security;
revoke all on sgi.fleet_notice_retries from public,anon,authenticated,sgi_auth_broker,service_role;
create function sgi.retry_fleet_notice(job uuid,evidence text) returns void
language plpgsql security invoker set search_path='' as $$
begin
  if evidence is null or length(btrim(evidence)) not between 1 and 256 then raise exception 'INVALID_INPUT'; end if;
  perform from sgi.lead_outbox where id=job for update;
  update sgi.deliveries set state='pending',attempts=0,available_at=clock_timestamp() where id=job and state='failed';
  if not found then raise exception 'STATE_CONFLICT'; end if;
  insert into sgi.fleet_notice_retries(delivery_id,evidence_ref) values(job,evidence);
  perform pgmq.send('sgi_fleet_notices',jsonb_build_object('job',job));
end $$;

create function sgi.wake_fleet_worker() returns void language plpgsql security definer set search_path='' as $$
declare endpoint text; secret text; pending_attempt uuid;
begin
  for pending_attempt in select id from sgi.fleet_delivery_attempts
    where result='sending' and started_at<clock_timestamp()-interval '90 seconds' order by started_at limit 32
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

create function sgi.fleet_notifications(provider uuid,person uuid,operation text,target uuid,page_size integer default 25)
returns jsonb language plpgsql security definer set search_path='' as $$
declare company uuid; recipient uuid; result jsonb; after_at timestamptz;
begin
  if operation is null or operation not in ('list','read') or (operation='read' and target is null) or page_size is null or page_size not between 1 and 101 then raise exception 'INVALID_INPUT'; end if;
  company:=sgi.require_session_capability(provider,person,'vehicle_registry');
  select s.account_id into strict recipient from sgi.sessions s join sgi.session_scope(provider,person) c on c.context=s.id;
  perform from sgi.groups where org_id=company and exclusive_lead for share;
  if recipient is distinct from sgi.current_lead(company) or not sgi.permission_allows(provider,person,'fleet.read',company) then
    raise exception 'ACTION_FORBIDDEN';
  end if;
  if operation='read' then
    update sgi.notifications set read_at=coalesce(read_at,clock_timestamp())
      where org_id=company and recipient_id=recipient and id=target;
    if not found then raise exception 'NOT_FOUND'; end if;
  elsif target is not null then
    select occurred_at into after_at from sgi.notifications where org_id=company and recipient_id=recipient and id=target;
    if not found then raise exception 'NOT_FOUND'; end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'vehicle_id',d.vehicle_id,'occurred_at',n.occurred_at,
    'read_at',n.read_at,'email_state',case when mail.state='pending' and o.state='waiting_for_lead' then o.state else mail.state end)
    order by n.occurred_at desc,n.id desc),'[]'::jsonb) into result
    from (select * from sgi.notifications inbox where inbox.org_id=company and inbox.recipient_id=recipient
      and (target is null or (operation='read' and inbox.id=target) or (operation='list' and (inbox.occurred_at,inbox.id)<(after_at,target)))
      order by inbox.occurred_at desc,inbox.id desc limit page_size) n join sgi.deliveries d on d.id=n.delivery_id join sgi.lead_outbox app on app.id=d.id
    join sgi.lead_outbox o on o.org_id=app.org_id and o.event_id=app.event_id and o.channel='email'
    join sgi.deliveries mail on mail.id=o.id;
  return case when operation='read' then result->0 else result end;
end $$;

revoke all on function sgi.enqueue_fleet_notice(),sgi.reconcile_fleet_notice(uuid,boolean,text),sgi.retry_fleet_notice(uuid,text),sgi.wake_fleet_worker(),
  sgi.fleet_notifications(uuid,uuid,text,uuid,integer),public.sgi_claim_fleet_notice(text),public.sgi_finish_fleet_notice(uuid,text,text,text)
  from public,anon,authenticated,sgi_auth_broker,service_role;
grant execute on function sgi.fleet_notifications(uuid,uuid,text,uuid,integer) to sgi_auth_broker;
grant execute on function public.sgi_claim_fleet_notice(text),public.sgi_finish_fleet_notice(uuid,text,text,text) to service_role;
select cron.schedule('sgi-fleet-notices','15 seconds','select sgi.wake_fleet_worker()');
