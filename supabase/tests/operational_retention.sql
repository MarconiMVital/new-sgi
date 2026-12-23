begin;
set local plpgsql.check_asserts=on;
do $$
declare at_time timestamptz:='2027-03-30 11:00Z'; deadline timestamptz:='2026-09-30 11:00Z';
  early bigint; recent bigint; held bigint; old_access bigint; new_access bigint; guarded bigint; durable bigint;
begin
  insert into sgi.technical_errors(code,occurred_at) values('web_request_failed',at_time-interval '2160 hours') returning id into early;
  insert into sgi.technical_errors(code,occurred_at) values('web_request_failed',at_time-interval '2160 hours'+interval '1 microsecond') returning id into recent;
  insert into sgi.technical_errors(code,occurred_at,preservation_case) values('web_request_failed',at_time-interval '2161 hours',gen_random_uuid()) returning id into held;
  insert into sgi.auth_audit(event,occurred_at) values('session.admitted',deadline) returning id into old_access;
  insert into sgi.auth_audit(event,occurred_at) values('session.admitted',deadline+interval '1 microsecond') returning id into new_access;
  insert into sgi.auth_audit(event,occurred_at,preservation_case) values('session.admitted',deadline-interval '1 day',gen_random_uuid()) returning id into guarded;
  insert into sgi.auth_audit(event,occurred_at) values('company.suspended',deadline) returning id into durable;
  perform sgi.purge_expired_logs(at_time);
  assert not exists(select from sgi.technical_errors where id=early);
  assert (select count(*)=2 from sgi.technical_errors where id in (recent,held));
  assert not exists(select from sgi.auth_audit where id=old_access);
  assert (select count(*)=3 from sgi.auth_audit where id in (new_access,guarded,durable));
  update sgi.technical_errors set preservation_case=null where id=held;
  update sgi.auth_audit set preservation_case=null where id=guarded;
  perform sgi.purge_expired_logs(at_time);
  assert not exists(select from sgi.auth_audit where id=guarded);
  assert not exists(select from sgi.technical_errors where id=held);
  assert not has_function_privilege('sgi_auth_broker','sgi.purge_expired_logs(timestamptz)','execute');
end $$;
rollback;
