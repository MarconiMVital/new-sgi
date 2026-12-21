-- Reusar a empresa de ensaio com uma sessão nova do titular, sem reviver a sessão revogada da SPEC 12.
update race.request_decisions set sid=gen_random_uuid();
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,subject,now(),now() from race.request_decisions;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation)
 select sid::text,sid,subject,'member',1,org,account,1 from race.request_decisions;
create table race.trip_dates as
  select d.org,d.account,d.sid,d.subject,gen_random_uuid() vehicle,null::uuid trip,
    (now() at time zone 'America/Sao_Paulo')::date today
  from race.request_decisions d;
insert into sgi.vehicles(id,org_id,unit_id,plate,ownership,ownership_label)
  select t.vehicle,t.org,u.id,'SCR1A13','owned','Próprio' from race.trip_dates t
  join sgi.units u on u.org_id=t.org and u.kind='headquarters';

update race.trip_dates t set trip=(sgi.request_command(t.sid,t.subject,'requests.create',null,
  jsonb_build_object('kind','people','origin','1100015','destination','1100015','departure_date',t.today-2,'departure_time','08:00',
    'return_date',t.today+1,'project_ids',array[p.id],'employee_ids',array[d.emp],'same_vehicle',true,'common_type','car',
    'mobilized',false,'needs_lodging',false,'needs_allowance',false,'allowances','[]'::jsonb,'reviewed_allowances','[]'::jsonb,
    'assignments',jsonb_build_array(jsonb_build_object('stage','common','transport','company_vehicle','vehicle_id',t.vehicle))),
  gen_random_uuid())->>'id')::uuid from race.request_decisions d join sgi.projects p on p.org_id=d.org and p.code='P12' where t.org=d.org;

create function race.change_trip_end(extend boolean) returns jsonb language sql as $$
  select sgi.trip_command(sid,subject,case when extend then 'trips.extend' else 'trips.finish' end,trip,
    case when extend then jsonb_build_object('revision',1,'extended_until',today+3)
      else jsonb_build_object('revision',1,'final_date',today) end,gen_random_uuid())
  from race.trip_dates
$$;
begin;
select race.change_trip_end(true);
select pg_temp.start_waiter('select race.change_trip_end(false)');
commit;
select pg_temp.expect_error('STALE_REVISION');
do $$begin
  assert (select r.revision=2 and r.return_date=t.today+1 and r.extended_until=t.today+3 and r.final_date is null
    from race.trip_dates t join sgi.requests r on r.id=t.trip);
  assert (select count(*)=1 from sgi.trip_events e join race.trip_dates t on t.trip=e.request_id);
end$$;
\echo 'Prorrogação e antecipação concorrentes preservam a data original e geram uma única revisão.'
