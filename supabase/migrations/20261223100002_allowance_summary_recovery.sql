create table sgi.allowance_summary_runs (
  day date primary key, started_at timestamptz not null, completed_at timestamptz,
  generated integer check (generated >= 0), failures integer not null default 0, last_failure_at timestamptz
);
alter table sgi.allowance_summary_runs enable row level security;
revoke all on sgi.allowance_summary_runs from public,anon,authenticated,service_role,sgi_auth_broker;
create or replace function sgi.enqueue_allowance_summaries(at_time timestamptz default clock_timestamp())
returns void language plpgsql security invoker set search_path='' as $$
declare civil timestamp:=at_time at time zone 'America/Sao_Paulo'; job uuid; queued integer:=0;
begin
  if civil is null or civil::time < time '08:00' then return; end if;
  insert into sgi.allowance_summary_runs(day,started_at) values(civil::date,at_time)
    on conflict (day) do update set started_at=excluded.started_at
      where allowance_summary_runs.completed_at is null;
  if not found then return; end if;
  begin
    for job in
      insert into sgi.deliveries(id,org_id,generation,allowance_recipient_id,allowance_channel,summary_month,summary_day)
      select gen_random_uuid(),p.org_id,c.generation,f.account_id,'email',p.month,civil::date
        from sgi.pending_allowance_months p join sgi.companies c on c.id=p.org_id
        join sgi.allowance_summary_recipients f on f.org_id=p.org_id
        where p.month<date_trunc('month',civil)::date
        order by p.org_id,p.month,f.account_id
      on conflict (org_id,summary_month,summary_day,allowance_recipient_id) do nothing returning id
    loop
      queued:=queued+1;
      perform pgmq.send('sgi_allowance_notices',jsonb_build_object('job',job));
    end loop;
    update sgi.allowance_summary_runs set completed_at=clock_timestamp(),generated=queued
      where day=civil::date;
  exception when others then
    -- O sub-bloco reverte todas as entregas e mensagens antes de registrar a falha.
    update sgi.allowance_summary_runs set last_failure_at=clock_timestamp(),failures=failures+1
      where day=civil::date;
  end;
end $$;
