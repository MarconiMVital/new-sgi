-- O contrato legado representa somente o encaminhamento operacional. Os leitores v3 projetam a decisão atual.
create or replace view sgi.request_summaries with(security_invoker=true) as
select r.org_id,r.id,r.requester_id,r.revision,r.state,r.creation_mode,r.origin,r.destination,
  o.name||' / '||o.uf as origin_label,d.name||' / '||d.uf as destination_label,
  r.departure_date,to_char(r.departure_time,'HH24:MI') as departure_time,r.return_date,
  e.name as requester_name,u.name as unit_name,
  case when exists(select from sgi.allowances a where (a.org_id,a.request_id)=(r.org_id,r.id) and a.reviewed_cents is not null)
        then 'awaiting_finance'
       when exists(select from sgi.allowances a where (a.org_id,a.request_id)=(r.org_id,r.id)) then 'not_submitted'
       else 'none' end as finance_state
from sgi.requests r join sgi.municipalities o on o.ibge_code=r.origin join sgi.municipalities d on d.ibge_code=r.destination
join sgi.accounts a on (a.org_id,a.id)=(r.org_id,r.requester_id) join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
join sgi.units u on (u.org_id,u.id)=(r.org_id,r.unit_id);

alter function sgi.request_snapshot(uuid,uuid) rename to request_snapshot_raw;
create function sgi.request_snapshot(company uuid,target uuid) returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_set(photo,'{allowances}',coalesce((select jsonb_agg(item||jsonb_build_object('finance_state',
    case when item->>'reviewed_cents' is not null then 'awaiting_finance' end) order by ord)
    from jsonb_array_elements(photo->'allowances') with ordinality items(item,ord)),'[]'))
  from sgi.request_snapshot_raw(company,target) photo
$$;
create view sgi.request_finance_categories with(security_invoker=true) as
 select org_id,request_id,array_agg(distinct case when finance_state in ('approved','adjusted') then 'pending_settlement'
   else coalesce(finance_state,'not_submitted') end) as categories
 from sgi.allowances group by org_id,request_id;
revoke all on sgi.request_finance_categories from public,anon,authenticated,service_role,sgi_auth_broker;

create function sgi.request_detail_v3(provider uuid,person uuid,target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare detail jsonb; company uuid; categories text[]; lines jsonb;
begin
  detail:=sgi.request_detail_v2(provider,person,target);
  company:=sgi.require_session_capability(provider,person,'logistics');
  select fc.categories, (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'employee_id',a.employee_id,
      'requested_cents',a.requested_cents::text,'reviewed_cents',a.reviewed_cents::text,
      'final_cents',a.final_cents::text,'finance_state',a.finance_state) order by a.employee_id),'[]')
    from sgi.allowances a where (a.org_id,a.request_id)=(r.org_id,r.id))
    into strict categories,lines from sgi.requests r left join sgi.request_finance_categories fc
      on (fc.org_id,fc.request_id)=(r.org_id,r.id) where (r.org_id,r.id)=(company,target);
  return detail||jsonb_build_object('finance_state',case when cardinality(categories)>1 then 'mixed' else coalesce(categories[1],'none') end,
    'allowances',lines);
end $$;

create function sgi.request_list_v3(provider uuid,person uuid,input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare company uuid; actor uuid; actor_unit uuid; org_read boolean; company_wide boolean; after_id uuid;
  after_time timestamptz; answer jsonb; finance_filter text:=input->>'finance_state';
begin
  company:=sgi.require_session_capability(provider,person,'logistics');
  select s.account_id,e.unit_id into strict actor,actor_unit from sgi.sessions s join sgi.session_scope(provider,person) sc on sc.context=s.id
    join sgi.accounts a on (a.org_id,a.id)=(s.org_id,s.account_id) join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    where sc.org_id=company for share of a,e;
  if not sgi.permission_allows(provider,person,'request.read',company,actor_unit,actor) then raise exception 'ACTION_FORBIDDEN'; end if;
  org_read:=sgi.permission_allows(provider,person,'request.read',company);
  if input->>'scope'='org' and not org_read then raise exception 'ACTION_FORBIDDEN'; end if;
  if jsonb_typeof(input) is distinct from 'object' or input-array['from','to','state','finance_state','scope','after','limit']<>'{}'
    or (input->>'scope') not in ('self','org') or (input->>'state') not in ('pending','returned','approved','rejected')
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
    select s.*,r.created_at,case when cardinality(fc.categories)>1 then 'mixed' else coalesce(fc.categories[1],'none') end as current_finance
    from sgi.request_summaries s join sgi.requests r on (r.org_id,r.id)=(s.org_id,s.id)
    left join sgi.request_finance_categories fc on (fc.org_id,fc.request_id)=(s.org_id,s.id)
    where s.org_id=company and (company_wide or s.requester_id=actor)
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
    (to_jsonb(p)-array['org_id','requester_id','created_at','current_finance'])||jsonb_build_object('finance_state',p.current_finance)
    order by p.created_at desc,p.id desc),'[]')) into answer from page p;
  return answer;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow
  then raise exception 'INVALID_INPUT';
end $$;
revoke all on function sgi.request_snapshot(uuid,uuid),sgi.request_detail_v3(uuid,uuid,uuid),sgi.request_list_v3(uuid,uuid,jsonb)
  from public,anon,authenticated,service_role,sgi_auth_broker;
grant execute on function sgi.request_detail_v3(uuid,uuid,uuid),sgi.request_list_v3(uuid,uuid,jsonb) to sgi_auth_broker;
