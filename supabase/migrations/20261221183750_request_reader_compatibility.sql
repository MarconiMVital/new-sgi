-- Um leitor antigo só pode receber estados que sabe representar. Os filtros e totais usam o escopo autorizado.
create or replace view sgi.request_summaries with(security_invoker=true) as
select r.org_id,r.id,r.requester_id,r.revision,r.state,r.creation_mode,r.origin,r.destination,
  o.name||' / '||o.uf as origin_label,d.name||' / '||d.uf as destination_label,
  r.departure_date,to_char(r.departure_time,'HH24:MI') as departure_time,r.return_date,
  e.name as requester_name,u.name as unit_name,
  case when cardinality(fc.categories)>1 then 'mixed' else coalesce(fc.categories[1],'none') end as finance_state
from sgi.requests r join sgi.municipalities o on o.ibge_code=r.origin join sgi.municipalities d on d.ibge_code=r.destination
join sgi.accounts a on (a.org_id,a.id)=(r.org_id,r.requester_id) join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
join sgi.units u on (u.org_id,u.id)=(r.org_id,r.unit_id)
left join sgi.request_finance_categories fc on (fc.org_id,fc.request_id)=(r.org_id,r.id);

create or replace function sgi.request_snapshot(company uuid,target uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare photo jsonb:=sgi.request_snapshot_raw(company,target);
begin
  if (photo->>'finance_state') not in ('none','not_submitted','awaiting_finance') then raise exception 'STATE_CONFLICT'; end if;
  return photo;
end $$;

create or replace function sgi.request_detail_v3(provider uuid,person uuid,target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare company uuid; actor uuid; actor_unit uuid; trip sgi.requests; org_read boolean; can_correct boolean; can_review boolean;
  detail jsonb; events jsonb; lines jsonb;
begin
  company:=sgi.require_session_capability(provider,person,'logistics');
  select s.account_id,e.unit_id into strict actor,actor_unit from sgi.sessions s join sgi.session_scope(provider,person) sc on sc.context=s.id
    join sgi.accounts a on (a.org_id,a.id)=(s.org_id,s.account_id) join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    where sc.org_id=company for share of a,e;
  if not sgi.permission_allows(provider,person,'request.read',company,actor_unit,actor) then raise exception 'ACTION_FORBIDDEN'; end if;
  org_read:=sgi.permission_allows(provider,person,'request.read',company);
  select r.* into trip from sgi.requests r where (r.org_id,r.id)=(company,target) and (org_read or r.requester_id=actor) for share of r;
  if not found then raise exception 'NOT_FOUND'; end if;
  can_correct:=trip.state='returned' and trip.requester_id=actor and sgi.permission_allows(provider,person,'request.create',company,actor_unit,actor);
  can_review:=trip.state='pending' and sgi.current_lead(company)=actor and sgi.permission_allows(provider,person,'request.review',company);
  -- As três leituras da verba abaixo usam a mesma fotografia SQL para evitar misturar estados sob concorrência.
  select sgi.request_snapshot_raw(company,target),
    (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'employee_id',a.employee_id,
       'requested_cents',a.requested_cents::text,'reviewed_cents',a.reviewed_cents::text,
       'final_cents',a.final_cents::text,'finance_state',a.finance_state) order by a.employee_id),'[]')
     from sgi.allowances a where (a.org_id,a.request_id)=(company,target)),
    (select coalesce(jsonb_agg(jsonb_build_object('revision',ev.revision,'event',ev.event,'actor_id',ev.actor_id,
       'actor_name',ev.actor_name,'at',ev.at,'reason',ev.reason,'snapshot',case when ev.transport_snapshot is null then ev.snapshot
       else jsonb_set(ev.snapshot,'{assignments}',ev.transport_snapshot) end) order by ev.revision),'[]')
     from sgi.request_events ev where (ev.org_id,ev.request_id)=(company,target))
    into detail,lines,events;
  return detail||jsonb_build_object('assignments',sgi.trip_choices(company,target),'events',events,
    'allowances',lines,'can_correct',can_correct,'can_review',coalesce(can_review,false));
end $$;

create or replace function sgi.request_finance_list(company uuid,actor uuid,org_read boolean,input jsonb,legacy boolean)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare company_wide boolean; after_id uuid; after_time timestamptz; answer jsonb; finance_filter text:=input->>'finance_state';
begin
  if input->>'scope'='org' and not org_read then raise exception 'ACTION_FORBIDDEN'; end if;
  if jsonb_typeof(input) is distinct from 'object' or input-array['from','to','state','finance_state','scope','after','limit']<>'{}'
    or (input->>'scope') not in ('self','org') or (input->>'state') not in ('pending','returned','approved','rejected')
    or (legacy and finance_filter not in ('none','not_submitted','awaiting_finance'))
    or finance_filter not in ('none','not_submitted','awaiting_finance','pending_settlement','rejected','mixed')
    or (input->>'from')::date>(input->>'to')::date or coalesce((input->>'limit')::int,26) not between 1 and 101
    then raise exception 'INVALID_INPUT'; end if;
  after_id:=(input->>'after')::uuid;
  company_wide:=org_read and coalesce(input->>'scope','org')='org';
  if after_id is not null then
    select r.created_at into after_time from sgi.requests r where (r.org_id,r.id)=(company,after_id) and (company_wide or r.requester_id=actor);
    if not found then raise exception 'INVALID_INPUT'; end if;
  end if;
  with filtered as not materialized (
    select s.*,r.created_at
    from sgi.request_summaries s join sgi.requests r on (r.org_id,r.id)=(s.org_id,s.id)
    left join sgi.request_finance_categories fc on (fc.org_id,fc.request_id)=(s.org_id,s.id)
    where s.org_id=company and (company_wide or s.requester_id=actor)
      and (not legacy or s.finance_state in ('none','not_submitted','awaiting_finance'))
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
    (to_jsonb(p)-array['org_id','requester_id','created_at'])
    order by p.created_at desc,p.id desc),'[]')) into answer from page p;
  return answer;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow
  then raise exception 'INVALID_INPUT';
end $$;
revoke all on function sgi.request_finance_list(uuid,uuid,boolean,jsonb,boolean) from public,anon,authenticated,service_role,sgi_auth_broker;
create or replace function sgi.request_list(company uuid,actor uuid,org_read boolean,input jsonb)
returns jsonb language sql stable security invoker set search_path='' as $$
  select sgi.request_finance_list(company,actor,org_read,input,true)
$$;
create or replace function sgi.request_list_v3(provider uuid,person uuid,input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare company uuid; actor uuid; actor_unit uuid; org_read boolean;
begin
  company:=sgi.require_session_capability(provider,person,'logistics');
  select s.account_id,e.unit_id into strict actor,actor_unit from sgi.sessions s join sgi.session_scope(provider,person) sc on sc.context=s.id
    join sgi.accounts a on (a.org_id,a.id)=(s.org_id,s.account_id) join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    where sc.org_id=company for share of a,e;
  if not sgi.permission_allows(provider,person,'request.read',company,actor_unit,actor) then raise exception 'ACTION_FORBIDDEN'; end if;
  org_read:=sgi.permission_allows(provider,person,'request.read',company);
  return sgi.request_finance_list(company,actor,org_read,input,false);
end $$;
