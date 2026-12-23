alter table sgi.request_events add column request_kind text not null default 'people' check(request_kind in ('people','materials','mixed')), add column shipment_snapshot jsonb;

create or replace function sgi.request_settlement_detail(provider uuid,person uuid,target uuid,view_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare company uuid; actor uuid; actor_unit uuid; trip sgi.requests; org_read boolean; can_correct boolean; can_review boolean;
  detail jsonb; events jsonb; lines jsonb; has_recorded boolean;
begin
  company:=sgi.require_session_capability(provider,person,'logistics');
  select s.account_id,e.unit_id into strict actor,actor_unit from sgi.sessions s join sgi.session_scope(provider,person) sc on sc.context=s.id
    join sgi.accounts a on (a.org_id,a.id)=(s.org_id,s.account_id) join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    where sc.org_id=company for share of a,e;
  if not sgi.permission_allows(provider,person,'request.read',company,actor_unit,actor) then raise exception 'ACTION_FORBIDDEN'; end if;
  org_read:=sgi.permission_allows(provider,person,'request.read',company);
  select r.* into trip from sgi.requests r where (r.org_id,r.id)=(company,target) and (org_read or r.requester_id=actor) for share of r;
  if not found or (view_version<5 and trip.requires_v5) then raise exception 'NOT_FOUND'; end if;
  can_correct:=trip.state='returned' and trip.requester_id=actor and sgi.permission_allows(provider,person,'request.create',company,actor_unit,actor);
  can_review:=trip.state='pending' and sgi.current_lead(company)=actor and sgi.permission_allows(provider,person,'request.review',company);
  -- As três leituras da verba abaixo usam a mesma fotografia SQL para evitar misturar estados sob concorrência.
  select sgi.request_snapshot_raw(company,target),
    (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'employee_id',a.employee_id,
       'requested_cents',a.requested_cents::text,'reviewed_cents',a.reviewed_cents::text,
       'final_cents',a.final_cents::text,'finance_state',a.finance_state) || case when view_version>=4 then jsonb_build_object('settlement_state',a.settlement_state) else '{}'::jsonb end order by a.employee_id),'[]')
     from sgi.allowances a where (a.org_id,a.request_id)=(company,target)),
    (select coalesce(jsonb_agg(jsonb_build_object('revision',ev.revision,'event',ev.event,'actor_id',ev.actor_id,
       'actor_name',ev.actor_name,'at',ev.at,'reason',ev.reason,'snapshot',(case when ev.transport_snapshot is null then ev.snapshot
       else jsonb_set(ev.snapshot,'{assignments}',ev.transport_snapshot) end) || (case when view_version>=5 then jsonb_build_object('kind',ev.request_kind,'shipment',ev.shipment_snapshot) else '{}'::jsonb end)) order by ev.revision),'[]')
     from sgi.request_events ev where (ev.org_id,ev.request_id)=(company,target)),
    exists(select from sgi.allowances a where (a.org_id,a.request_id)=(company,target) and a.settlement_state='recorded')
    into detail,lines,events,has_recorded;
  if view_version=3 and has_recorded then raise exception 'STATE_CONFLICT'; end if;
  if view_version>=5 then detail:=detail||jsonb_build_object('kind',trip.kind,'shipment',sgi.shipment_snapshot(company,target)); end if;
  return detail||jsonb_build_object('assignments',sgi.trip_choices(company,target),'events',events,
    'allowances',lines,'can_correct',can_correct,'can_review',coalesce(can_review,false));
end $$;

create or replace function sgi.request_settlement_list(company uuid,actor uuid,org_read boolean,input jsonb,view_version integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare company_wide boolean; after_id uuid; after_time timestamptz; answer jsonb; finance_filter text:=input->>'finance_state';
begin
  if input->>'scope'='org' and not org_read then raise exception 'ACTION_FORBIDDEN'; end if;
  if jsonb_typeof(input) is distinct from 'object' or input-array['from','to','state','finance_state','scope','after','limit']<>'{}'
    or (input->>'scope') not in ('self','org') or (input->>'state') not in ('pending','returned','approved','rejected')
    or (view_version=2 and finance_filter not in ('none','not_submitted','awaiting_finance'))
    or (view_version<4 and finance_filter='recorded_settlement')
    or finance_filter not in ('none','not_submitted','awaiting_finance','pending_settlement','recorded_settlement','rejected','mixed')
    or (input->>'from')::date>(input->>'to')::date or coalesce((input->>'limit')::int,26) not between 1 and 101
    then raise exception 'INVALID_INPUT'; end if;
  after_id:=(input->>'after')::uuid;
  company_wide:=org_read and coalesce(input->>'scope','org')='org';
  if after_id is not null then
    select r.created_at into after_time from sgi.requests r where (r.org_id,r.id)=(company,after_id) and (view_version>=5 or not r.requires_v5) and (company_wide or r.requester_id=actor);
    if not found then raise exception 'INVALID_INPUT'; end if;
  end if;
  with filtered as not materialized (
    select s.*,r.created_at,r.kind
    from sgi.request_summaries s join sgi.requests r on (r.org_id,r.id)=(s.org_id,s.id)
    left join sgi.request_finance_categories fc on (fc.org_id,fc.request_id)=(s.org_id,s.id)
    where s.org_id=company and (view_version>=5 or not r.requires_v5) and (company_wide or s.requester_id=actor)
      and (view_version<>2 or s.finance_state in ('none','not_submitted','awaiting_finance'))
      and (view_version>=4 or not ('recorded_settlement'=any(coalesce(fc.categories,array['none']))))
      and (input->>'from' is null or s.departure_date>=(input->>'from')::date)
      and (input->>'to' is null or s.departure_date<=(input->>'to')::date)
      and (input->>'state' is null or s.state=input->>'state')
      and (finance_filter is null or finance_filter=any(coalesce(fc.categories,array['none']))
        or (finance_filter='mixed' and cardinality(fc.categories)>1))
  ), page as (
    select * from filtered f where after_id is null or (f.created_at,f.id)<(after_time,after_id)
    order by f.created_at desc,f.id desc limit coalesce((input->>'limit')::int,26)
  )
  select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce(jsonb_agg(
    (to_jsonb(p)-array['org_id','requester_id','created_at']-case when view_version<5 then 'kind' else '' end)
    order by p.created_at desc,p.id desc),'[]')) into answer from page p;
  return answer;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow
  then raise exception 'INVALID_INPUT';
end $$;

create or replace function sgi.request_list_v5(provider uuid,person uuid,input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare company uuid; actor uuid; actor_unit uuid; org_read boolean;
begin
  company:=sgi.require_session_capability(provider,person,'logistics');
  select s.account_id,e.unit_id into strict actor,actor_unit from sgi.sessions s join sgi.session_scope(provider,person) sc on sc.context=s.id
    join sgi.accounts a on (a.org_id,a.id)=(s.org_id,s.account_id) join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    where sc.org_id=company for share of a,e;
  if not sgi.permission_allows(provider,person,'request.read',company,actor_unit,actor) then raise exception 'ACTION_FORBIDDEN'; end if;
  org_read:=sgi.permission_allows(provider,person,'request.read',company);
  return sgi.request_settlement_list(company,actor,org_read,input,5);
end $$;

create or replace function sgi.request_detail_v5(provider uuid,person uuid,target uuid) returns jsonb
language sql security definer set search_path='' as $$
  select sgi.request_settlement_detail(provider,person,target,5)
$$;

revoke all on function sgi.request_list_v5(uuid,uuid,jsonb),sgi.request_detail_v5(uuid,uuid,uuid) from public,anon,authenticated,service_role,sgi_auth_broker;
grant execute on function sgi.request_list_v5(uuid,uuid,jsonb),sgi.request_detail_v5(uuid,uuid,uuid) to sgi_auth_broker;
