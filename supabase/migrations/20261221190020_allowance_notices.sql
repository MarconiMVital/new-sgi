-- Uma entrega identifica exatamente uma origem. IDs financeiros nunca circulam nas filas antigas.
alter table sgi.deliveries drop constraint deliveries_check,
  add column allowance_event_id uuid,
  add column allowance_recipient_id uuid,
  add column allowance_channel text,
  add column summary_month date,
  add column summary_day date,
  add foreign key (org_id,allowance_event_id) references sgi.allowance_events(org_id,id),
  add foreign key (org_id,allowance_recipient_id) references sgi.accounts(org_id,id),
  add constraint delivery_source check (
    (allowance_recipient_id is null and allowance_event_id is null and allowance_channel is null and summary_month is null and summary_day is null
      and ((vehicle_id is not null and request_event_id is null and request_recipient_id is null and request_channel is null)
        or (vehicle_id is null and request_event_id is not null and request_recipient_id is not null and request_channel is not null and request_channel in ('email','in_app'))))
    or (allowance_recipient_id is not null and vehicle_id is null and request_event_id is null and request_recipient_id is null and request_channel is null
      and allowance_channel is not null and ((allowance_event_id is not null and allowance_channel in ('email','in_app') and summary_month is null and summary_day is null)
        or (allowance_event_id is null and allowance_channel='email' and summary_month is not null and summary_day is not null
          and extract(day from summary_month)=1 and summary_day >= (summary_month + interval '1 month')::date)))),
  add unique(org_id,allowance_event_id,allowance_recipient_id,allowance_channel),
  add unique(org_id,summary_month,summary_day,allowance_recipient_id);

select pgmq.create('sgi_allowance_notices');
create function sgi.enqueue_allowance_decision() returns trigger language plpgsql security invoker set search_path='' as $$
declare job uuid;
begin
  for job in
    insert into sgi.deliveries(id,org_id,generation,allowance_event_id,allowance_recipient_id,allowance_channel)
    select gen_random_uuid(),r.org_id,c.generation,new.id,r.requester_id,ch.channel
      from sgi.requests r join sgi.companies c on c.id=r.org_id
      cross join (values('email'),('in_app')) ch(channel)
      where (r.org_id,r.id)=(new.org_id,new.request_id)
    returning id
  loop
    perform pgmq.send('sgi_allowance_notices',jsonb_build_object('job',job));
  end loop;
  return new;
end $$;
create trigger allowance_decision_delivery after insert on sgi.allowance_events
  for each row execute function sgi.enqueue_allowance_decision();

create view sgi.pending_allowance_months with (security_invoker=true) as
  select r.org_id,date_trunc('month',r.departure_date::timestamp)::date as month,count(*) as quantity
    from sgi.allowances a join sgi.requests r on (r.org_id,r.id)=(a.org_id,a.request_id)
    where r.state='approved' and a.finance_state='awaiting_finance' group by 1,2;

create view sgi.allowance_summary_recipients with (security_invoker=true) as
  select f.org_id,f.account_id,lower(u.email) as email
    from sgi.directory_finance_recipients f join sgi.accounts a on (a.org_id,a.id)=(f.org_id,f.account_id)
    join auth.users u on u.id=a.subject
    where u.email_confirmed_at is not null and u.email is not null and u.deleted_at is null
    and coalesce(u.banned_until,'-infinity')<=statement_timestamp()
    and exists (select from sgi.permission_sources(f.org_id,f.account_id) g
      where g.permission='allowance.decide' and g.scope='org');

-- O relógio injetável é restrito ao operador; o cron sempre usa o relógio real.
create function sgi.enqueue_allowance_summaries(at_time timestamptz default clock_timestamp())
returns void language plpgsql security invoker set search_path='' as $$
declare civil timestamp:=at_time at time zone 'America/Sao_Paulo'; job uuid;
begin
  if civil is null or civil::time < time '08:00' or civil::time >= time '08:01' then return; end if;
  for job in
    insert into sgi.deliveries(id,org_id,generation,allowance_recipient_id,allowance_channel,summary_month,summary_day)
    select gen_random_uuid(),p.org_id,c.generation,f.account_id,'email',p.month,civil::date
      from sgi.pending_allowance_months p join sgi.companies c on c.id=p.org_id
      join sgi.allowance_summary_recipients f on f.org_id=p.org_id
      where p.month<date_trunc('month',civil)::date
      order by p.org_id,p.month,f.account_id
    on conflict (org_id,summary_month,summary_day,allowance_recipient_id) do nothing returning id
  loop
    perform pgmq.send('sgi_allowance_notices',jsonb_build_object('job',job));
  end loop;
end $$;

create table sgi.allowance_notice_templates (
  event_kind text primary key check(event_kind in ('decision','summary')),
  template_id integer not null check(template_id>0),
  template_version text not null,
  check((event_kind='decision' and template_version ~ '^aviso[.]verba[.]v[1-9][0-9]{0,5}$')
    or (event_kind='summary' and template_version ~ '^aviso[.]resumo[.]v[1-9][0-9]{0,5}$'))
);
alter table sgi.allowance_notice_templates enable row level security;
create function public.sgi_allowance_notice_templates()
returns table(event_kind text,template_id integer,template_version text)
language sql stable security definer set search_path='' as $$
  select t.event_kind,t.template_id,t.template_version from sgi.allowance_notice_templates t
$$;

create function sgi.claim_allowance_notice(mail_versions jsonb, at_time timestamptz)
returns table(attempt_id uuid,delivery_id uuid,email text,event_kind text,decision text,
  beneficiary text,reason text,month date,quantity bigint)
language plpgsql security invoker set search_path='' as $$
declare msg record; d sgi.deliveries; company sgi.companies; event sgi.allowance_events; version text;
begin
  select msg_id,(message->>'job')::uuid as job into msg from pgmq.read('sgi_allowance_notices',60,1);
  if not found then return; end if;
  select c.* into company from sgi.companies c join sgi.deliveries j on j.org_id=c.id where j.id=msg.job for share of c;
  select * into d from sgi.deliveries where id=msg.job and allowance_recipient_id is not null for update;
  if d.state is distinct from 'pending' then perform pgmq.archive('sgi_allowance_notices',msg.msg_id); return; end if;
  if d.available_at>clock_timestamp() then return; end if;
  event_kind:=case when d.allowance_event_id is null then 'summary' else 'decision' end;
  if company.status='active' and company.generation=d.generation then
    if event_kind='decision' then
      select * into strict event from sgi.allowance_events e where (e.org_id,e.id)=(d.org_id,d.allowance_event_id);
      select lower(u.email),e.name into email,beneficiary
        from sgi.accounts a join auth.users u on u.id=a.subject
        join sgi.requests r on (r.org_id,r.requester_id)=(a.org_id,a.id)
        join sgi.allowances al on (al.org_id,al.request_id,al.id)=(r.org_id,r.id,event.allowance_id)
        join sgi.employees e on (e.org_id,e.id)=(al.org_id,al.employee_id)
        where (r.org_id,r.id)=(event.org_id,event.request_id) and a.id=d.allowance_recipient_id
        and u.email_confirmed_at is not null and u.deleted_at is null and coalesce(u.banned_until,'-infinity')<=clock_timestamp()
        and exists(select from sgi.permission_sources(a.org_id,a.id) g where g.permission='request.read' and g.scope in ('self','org'))
        for share of a;
      decision:=event.decision;
      reason:=case when decision='reject' then event.reason end;
    else
      select f.email,p.quantity,p.month into email,quantity,month
        from sgi.allowance_summary_recipients f join sgi.pending_allowance_months p on p.org_id=f.org_id
        where (f.org_id,f.account_id)=(d.org_id,d.allowance_recipient_id) and p.month=d.summary_month
        and (at_time at time zone 'America/Sao_Paulo')::date=d.summary_day;
    end if;
  end if;
  if email is null then
    perform pgmq.archive('sgi_allowance_notices',msg.msg_id);
    update sgi.deliveries set state='ineligible' where id=d.id;
    return;
  end if;
  if d.allowance_channel='email' then
    version:=mail_versions->>event_kind;
    if version is null then return; end if;
    if version !~ (case when event_kind='summary' then '^aviso[.]resumo' else '^aviso[.]verba' end || '[.]v[1-9][0-9]{0,5}$')
      then raise exception 'INVALID_INPUT'; end if;
  end if;
  perform pgmq.archive('sgi_allowance_notices',msg.msg_id);
  if d.allowance_channel='in_app' then
    insert into sgi.notifications(org_id,delivery_id,recipient_id,occurred_at) values(d.org_id,d.id,d.allowance_recipient_id,event.at);
    update sgi.deliveries set state='delivered' where id=d.id;
    return;
  end if;
  insert into sgi.fleet_delivery_attempts(org_id,delivery_id,recipient_id,destination,template_version)
    values(d.org_id,d.id,d.allowance_recipient_id,email,version) returning id into attempt_id;
  update sgi.deliveries set state='sending',attempts=attempts+1 where id=d.id;
  delivery_id:=d.id;
  return next;
end $$;

create function public.sgi_claim_allowance_notice(mail_versions jsonb)
returns table(attempt_id uuid,delivery_id uuid,email text,event_kind text,decision text,
  beneficiary text,reason text,month date,quantity bigint)
language sql security definer set search_path='' as $$
  select * from sgi.claim_allowance_notice(mail_versions,clock_timestamp())
$$;

revoke all on sgi.pending_allowance_months,sgi.allowance_summary_recipients,sgi.allowance_notice_templates
  from public,anon,authenticated,sgi_auth_broker,service_role;
revoke all on function sgi.enqueue_allowance_decision(),sgi.enqueue_allowance_summaries(timestamptz),
  sgi.claim_allowance_notice(jsonb,timestamptz),public.sgi_claim_allowance_notice(jsonb),public.sgi_allowance_notice_templates()
  from public,anon,authenticated,sgi_auth_broker,service_role;
grant execute on function public.sgi_claim_allowance_notice(jsonb), public.sgi_allowance_notice_templates() to service_role;
