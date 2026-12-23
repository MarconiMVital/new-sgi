alter table sgi.auth_audit add column preservation_case uuid;
create index auth_audit_access_expiry on sgi.auth_audit(occurred_at,id)
  where event='session.admitted' and preservation_case is null;
create table sgi.technical_errors (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  code text not null check(code in ('web_request_failed')),
  preservation_case uuid
);
alter table sgi.technical_errors enable row level security;
create index technical_errors_expiry on sgi.technical_errors(occurred_at,id) where preservation_case is null;
revoke all on sgi.technical_errors from public,anon,authenticated,service_role,sgi_auth_broker;

-- O aplicativo só registra uma categoria fixa, sem requisição, caminho, identificadores ou mensagem.
create function sgi.record_web_failure() returns void language sql security definer set search_path='' as $$
  insert into sgi.technical_errors(code) values ('web_request_failed')
$$;
revoke all on function sgi.record_web_failure() from public,anon,authenticated,service_role;
grant execute on function sgi.record_web_failure() to sgi_auth_broker;

create function sgi.purge_expired_logs(at_time timestamptz default clock_timestamp())
returns void language plpgsql security invoker set search_path='' as $$
declare civil timestamp:=at_time at time zone 'America/Sao_Paulo';
begin
  with due as (
    select id from sgi.technical_errors where preservation_case is null and occurred_at<=at_time-interval '2160 hours'
      order by occurred_at,id limit 1000 for update skip locked
  ) delete from sgi.technical_errors t using due where t.id=due.id;
  with due as (
    select id from sgi.auth_audit where event='session.admitted' and preservation_case is null and occurred_at<=at_time-interval '180 days'
      and (occurred_at at time zone 'America/Sao_Paulo')+interval '6 months' <= civil
      order by occurred_at,id limit 1000 for update skip locked
  ) delete from sgi.auth_audit a using due where a.id=due.id;
end $$;
revoke all on function sgi.purge_expired_logs(timestamptz) from public,anon,authenticated,service_role,sgi_auth_broker;
select cron.schedule('sgi-operational-retention','*/10 * * * *','select sgi.purge_expired_logs()');
