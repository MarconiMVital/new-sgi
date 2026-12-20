-- Uma medição representa o recurso compartilhado inteiro. A origem de inventário
-- entrega totais conciliados, após contar cada objeto físico apenas uma vez.
create table sgi.storage_measurements (
  measured_at timestamptz primary key,
  resource_used_bytes bigint not null check (resource_used_bytes >= 0),
  capacity_bytes bigint check (capacity_bytes > 0),
  level text not null check (level in ('unavailable','normal','info','warning','critical'))
);
create table sgi.storage_usage (
  org_id uuid not null references sgi.companies,
  measured_at timestamptz not null references sgi.storage_measurements,
  category text not null check (category in ('vehicle_documents','maintenance_evidence',
    'materials_protocols','reports','fuel_imports','migration_evidence')),
  total_bytes bigint not null check (total_bytes >= 0),
  file_count bigint not null check (file_count >= 0),
  primary key (org_id, measured_at, category)
);
create table sgi.capacity_occurrences (
  id uuid primary key default gen_random_uuid(),
  measured_at timestamptz not null unique references sgi.storage_measurements
);
create table sgi.platform_deliveries (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('first_access','capacity')),
  event_id uuid not null,
  subject uuid not null references sgi.identities,
  destination text not null,
  org_id uuid references sgi.companies,
  account_id uuid,
  generation bigint,
  foreign key (org_id,account_id,subject) references sgi.accounts(org_id,id,subject),
  check ((kind='first_access')=(org_id is not null)),
  check ((kind='first_access')=(account_id is not null)),
  check ((kind='first_access')=(generation is not null)),
  state text not null default 'pending' check (state in
    ('pending','sending','accepted','failed','uncertain','cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  started_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  provider_ref text,
  unique (kind,event_id,subject)
);
create unique index first_access_by_company on sgi.platform_deliveries(org_id) where kind='first_access';
alter table sgi.storage_measurements enable row level security;
alter table sgi.storage_usage enable row level security;
alter table sgi.capacity_occurrences enable row level security;
alter table sgi.platform_deliveries enable row level security;

select pgmq.create('sgi_platform_mail');
create function sgi.enqueue_platform_delivery() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform pgmq.send('sgi_platform_mail',jsonb_build_object('job',new.id));
  return new;
end $$;
create trigger enqueue_platform_delivery after insert on sgi.platform_deliveries
  for each row execute function sgi.enqueue_platform_delivery();

create function sgi.queue_first_access(target_org uuid, target_account uuid, command_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare delivery uuid;
begin
  insert into sgi.platform_deliveries(kind,event_id,subject,destination,org_id,account_id,generation)
  select 'first_access',command_id,a.subject,lower(u.email),c.id,a.id,c.generation
    from sgi.accounts a join auth.users u on u.id=a.subject join sgi.companies c on c.id=a.org_id
    where (a.org_id,a.id)=(target_org,target_account) and c.status='active'
      and a.state='pending' and a.login_enabled
  on conflict (org_id) where kind='first_access' do nothing;
  -- A conciliação manual deve decidir um aceite incerto antes de qualquer repetição.
  update sgi.platform_deliveries d set state='pending',attempts=0,started_at=null,next_attempt_at=now(),generation=c.generation
    from sgi.companies c
    where c.id=target_org and c.status='active' and d.kind='first_access' and d.org_id=c.id
      and d.account_id=target_account and d.event_id=command_id and d.state in ('failed','cancelled')
    returning d.id into delivery;
  if found then perform pgmq.send('sgi_platform_mail',jsonb_build_object('job',delivery)); end if;
end $$;

create function sgi.first_access_delivery(target_org uuid) returns text
language sql stable security definer set search_path='' as $$
  select coalesce((select state from sgi.platform_deliveries where org_id=target_org and kind='first_access'),'none');
$$;

-- Interface privada do coletor. O uso total inclui bytes ainda sem atribuição.
-- Uma empresa precisa de pelo menos uma linha (inclusive zero) para ter medição.
create function sgi.record_storage_usage(measurement timestamptz, used_bytes bigint, capacity bigint, totals jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare previous_level text; current_level text; occurrence uuid;
begin
  if measurement is null or not isfinite(measurement) or used_bytes is null or used_bytes < 0
    or capacity <= 0 or jsonb_typeof(totals) is distinct from 'array' then
    raise exception 'INVALID_INPUT';
  end if;
  -- Um único Storage compartilhado no projeto SGI. Serializa a entrada em faixa.
  perform pg_advisory_xact_lock(47108903);
  if exists(select from sgi.storage_measurements where measured_at >= measurement) then return; end if;
  select level into previous_level from sgi.storage_measurements where capacity_bytes is not null
    order by measured_at desc limit 1;
  current_level := case
    when capacity is null then 'unavailable'
    when used_bytes::numeric*100 >= capacity::numeric*95 then 'critical'
    when used_bytes::numeric*100 >= capacity::numeric*85 then 'warning'
    when used_bytes::numeric*100 >= capacity::numeric*70 then 'info'
    else 'normal' end;
  insert into sgi.storage_measurements values(measurement,used_bytes,capacity,current_level);
  insert into sgi.storage_usage(org_id,category,total_bytes,file_count,measured_at)
    select t.org_id,t.category,t.total_bytes,t.file_count,measurement
    from jsonb_to_recordset(totals) t(org_id uuid,category text,total_bytes bigint,file_count bigint);
  if (select sum(total_bytes) from sgi.storage_usage where measured_at=measurement) > used_bytes then
    raise exception 'INVALID_INPUT';
  end if;
  if current_level not in ('unavailable','normal') and current_level is distinct from previous_level then
    insert into sgi.capacity_occurrences(measured_at) values(measurement) returning id into occurrence;
    if current_level in ('warning','critical') then
      insert into sgi.platform_deliveries(kind,event_id,subject,destination)
        select 'capacity',occurrence,p.subject,lower(u.email) from sgi.platform_principals p
        join auth.users u on u.id=p.subject
        where p.enabled and u.email_confirmed_at is not null and coalesce(u.banned_until,'-infinity')<=now();
    end if;
  end if;
end $$;

create function sgi.platform_usage(provider uuid, actor uuid, target uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m sgi.storage_measurements; category_totals jsonb; bytes numeric; files numeric;
begin
  if not exists(select from sgi.session_scope(provider,actor) where role='platform') then
    raise exception 'ACTION_FORBIDDEN';
  end if;
  if not exists(select from sgi.companies where id=target) then raise exception 'NOT_FOUND'; end if;
  select * into m from sgi.storage_measurements order by measured_at desc limit 1;
  select jsonb_agg(jsonb_build_object('category',category,'total_bytes',total_bytes::text,
    'file_count',file_count::text) order by category),sum(total_bytes),sum(file_count)
    into category_totals,bytes,files from sgi.storage_usage
    where org_id=target and measured_at=m.measured_at;
  return jsonb_build_object('measured_at',m.measured_at,'categories',coalesce(category_totals,'[]'),
    'total_bytes',bytes::text,'file_count',files::text,
    'resource_scope',case when m.measured_at is not null then 'shared' end,
    'resource_used_bytes',m.resource_used_bytes::text,'capacity_bytes',m.capacity_bytes::text,
    'percent',trunc(100*m.resource_used_bytes::numeric/m.capacity_bytes,2),'level',coalesce(m.level,'unavailable'));
end $$;

create function public.sgi_read_platform_jobs()
returns table(message bigint, job uuid) language sql security definer set search_path='' as $$
  select m.msg_id,(m.message->>'job')::uuid from pgmq.read('sgi_platform_mail',60,8) m;
$$;
create function public.sgi_claim_platform_delivery(job uuid)
returns table(kind text,email text,company_code text,level text,measured_at timestamptz,percent numeric)
language plpgsql security definer set search_path='' as $$
declare d sgi.platform_deliveries;
begin
  select * into d from sgi.platform_deliveries where id=job for update;
  if not found or d.state<>'pending' or d.next_attempt_at>clock_timestamp() then return; end if;
  if d.kind='first_access' then
    select c.company_code,lower(u.email) into company_code,email
    from sgi.companies c join sgi.accounts a on a.org_id=c.id join auth.users u on u.id=a.subject
    join sgi.authority_assignments aa on (aa.org_id,aa.account_id)=(c.id,a.id)
    join sgi.provisioning p on (p.org_id,p.account_id,p.command_id)=(c.id,a.id,d.event_id)
    join sgi.account_provisions j on j.id=p.job_id
    where c.id=d.org_id and c.generation=d.generation and c.status='active'
      and a.id=d.account_id and a.subject=d.subject and a.state='pending' and a.login_enabled
      and aa.kind='company_admin' and lower(u.email)=d.destination and coalesce(u.banned_until,'-infinity')<=now()
      and j.generation=c.generation and j.email=d.destination
      and exists(select from sgi.session_scope(j.actor_session,j.actor) where role='platform');
  else
    select lower(u.email),m.level,m.measured_at,trunc(100*m.resource_used_bytes::numeric/m.capacity_bytes,2)
      into email,level,measured_at,percent
    from sgi.platform_principals p join auth.users u on u.id=p.subject, sgi.capacity_occurrences o
    join sgi.storage_measurements m using(measured_at)
    where p.subject=d.subject and p.enabled and u.email_confirmed_at is not null
      and coalesce(u.banned_until,'-infinity')<=now() and lower(u.email)=d.destination and o.id=d.event_id;
  end if;
  if email is null then
    update sgi.platform_deliveries set state='cancelled' where id=job;
    return;
  end if;
  update sgi.platform_deliveries set state='sending',attempts=attempts+1,started_at=clock_timestamp() where id=job;
  kind:=d.kind;
  return next;
end $$;

-- A confirmação e o agendamento de retry são atômicos. Somente uma recusa
-- inequivocamente transitória pode autorizar uma nova submissão automática.
create function public.sgi_finish_platform_delivery(job uuid, outcome text, reference text)
returns void language plpgsql security definer set search_path='' as $$
declare d sgi.platform_deliveries;
begin
  if outcome is null or outcome not in ('accepted','failed','retry','uncertain') then raise exception 'INVALID_INPUT'; end if;
  select * into d from sgi.platform_deliveries where id=job for update;
  if not found or d.state<>'sending' then return; end if;
  if outcome='retry' and d.attempts<6 then
    update sgi.platform_deliveries set state='pending',next_attempt_at=clock_timestamp()+
      make_interval(secs=>(array[60,300,900,3600,14400])[d.attempts]) where id=job;
    perform pgmq.send('sgi_platform_mail',jsonb_build_object('job',job),
      (array[60,300,900,3600,14400])[d.attempts]);
  else
    update sgi.platform_deliveries set state=case when outcome='retry' then 'failed' else outcome end,
      provider_ref=case when outcome='accepted' then left(reference,256) end where id=job;
  end if;
end $$;

-- Ferramenta do operador restrito para conciliar a tag opaca do evento na Brevo.
-- Só uma não submissão confirmada permite novo envio.
create table sgi.platform_delivery_reconciliations (
  id bigint generated always as identity primary key,
  delivery_id uuid not null references sgi.platform_deliveries,
  resolved_at timestamptz not null default now(),
  accepted boolean not null,
  evidence_ref text not null check(length(evidence_ref) between 1 and 256),
  operator_name name not null default session_user
);
alter table sgi.platform_delivery_reconciliations enable row level security;
create function sgi.reconcile_platform_delivery(job uuid, accepted boolean, evidence_ref text) returns void
language plpgsql security invoker set search_path='' as $$
declare d sgi.platform_deliveries;
begin
  select * into d from sgi.platform_deliveries where id=job for update;
  if not found or d.state<>'uncertain' then raise exception 'STATE_CONFLICT'; end if;
  insert into sgi.platform_delivery_reconciliations(delivery_id,accepted,evidence_ref)
    values(job,accepted,evidence_ref);
  update sgi.platform_deliveries set state=case when accepted then 'accepted' else 'failed' end
    where id=job;
end $$;
create function sgi.retry_capacity_delivery(job uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
  update sgi.platform_deliveries set state='pending',attempts=0,next_attempt_at=now()
    where id=job and kind='capacity' and state='failed';
  if not found then raise exception 'STATE_CONFLICT'; end if;
  perform pgmq.send('sgi_platform_mail',jsonb_build_object('job',job));
end $$;

create function public.sgi_ack_platform_job(message bigint) returns boolean
language sql security definer set search_path='' as $$ select pgmq.archive('sgi_platform_mail',message); $$;

create function sgi.wake_platform_worker() returns void language plpgsql security definer set search_path='' as $$
declare endpoint text; secret text;
begin
  -- O worker pode cair após o envio. Nunca repetir às cegas uma reserva expirada.
  update sgi.platform_deliveries set state='uncertain'
    where state='sending' and started_at < clock_timestamp()-interval '90 seconds';
  if not exists(select from pgmq.q_sgi_platform_mail where vt<=now()) then return; end if;
  select decrypted_secret into endpoint from vault.decrypted_secrets where name='sgi_platform_function_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name='sgi_job_secret';
  if endpoint is not null and length(secret)>=32 then
    perform net.http_post(url:=endpoint,body:='{}',headers:=jsonb_build_object(
      'Content-Type','application/json','x-sgi-job-secret',secret),timeout_milliseconds:=20000);
  end if;
end $$;
revoke all on function sgi.reconcile_platform_delivery(uuid,boolean,text),sgi.retry_capacity_delivery(uuid),
  sgi.enqueue_platform_delivery(),sgi.queue_first_access(uuid,uuid,uuid),
  sgi.first_access_delivery(uuid),sgi.record_storage_usage(timestamptz,bigint,bigint,jsonb),
  sgi.platform_usage(uuid,uuid,uuid),sgi.wake_platform_worker(),
  public.sgi_read_platform_jobs(),public.sgi_claim_platform_delivery(uuid),
  public.sgi_finish_platform_delivery(uuid,text,text), public.sgi_ack_platform_job(bigint)
  from public,anon,authenticated;
grant execute on function sgi.platform_usage(uuid,uuid,uuid) to sgi_auth_broker;
grant execute on function public.sgi_read_platform_jobs(),public.sgi_claim_platform_delivery(uuid),
  public.sgi_finish_platform_delivery(uuid,text,text),public.sgi_ack_platform_job(bigint) to service_role;
select cron.schedule('sgi-platform-deliveries','15 seconds','select sgi.wake_platform_worker()');
