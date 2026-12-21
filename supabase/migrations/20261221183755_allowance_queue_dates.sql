-- A fila distingue a saída da viagem do instante em que a matriz autorizou a avaliação.
create or replace view sgi.allowance_queue with(security_invoker=true) as
  select a.org_id,a.id,a.request_id,e.name as employee_name,r.departure_date,u.name as unit_name,a.reviewed_cents,
    case when a.finance_state='awaiting_finance' then 'awaiting_finance'
      when a.finance_state='rejected' then 'rejected' else 'pending_settlement' end as category, approval.at as logistics_approved_at
  from sgi.allowances a join sgi.requests r on (r.org_id,r.id)=(a.org_id,a.request_id)
    join sgi.units u on (u.org_id,u.id)=(r.org_id,r.unit_id)
    join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    left join sgi.request_events approval on (approval.org_id,approval.request_id,approval.id)=(a.org_id,a.request_id,a.approval_event_id)
      and approval.event in ('approved','direct_created')
  where r.state='approved' and a.finance_state is not null
  union all
  select r.org_id,r.id,r.id,null,r.departure_date,u.name,null,'none',approval.at from sgi.requests r
    join sgi.units u on (u.org_id,u.id)=(r.org_id,r.unit_id)
    join sgi.request_needs n on (n.org_id,n.request_id)=(r.org_id,r.id)
    cross join lateral (
      select case when count(*)=1 then min(ev.at) end as at from sgi.request_events ev
      where (ev.org_id,ev.request_id)=(r.org_id,r.id) and ev.event in ('approved','direct_created')
    ) approval where r.state='approved' and not n.needs_allowance;
revoke all on sgi.allowance_queue from public,anon,authenticated,service_role,sgi_auth_broker;

create or replace function sgi.allowance_list(company uuid,input jsonb) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare category_code text:=coalesce(input->>'category','awaiting_finance'); answer jsonb;
  month_start date:=date_trunc('month',statement_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
  if input-array['category','after','limit']<>'{}' or category_code not in ('awaiting_finance','pending_settlement','rejected','none')
    or coalesce((input->>'limit')::integer,26) not between 1 and 101 then raise exception 'INVALID_INPUT'; end if;
  with eligible as materialized (
    select * from sgi.allowance_queue q where q.org_id=company
  ), page as (
    select * from eligible where category=category_code and (input->>'after' is null or id>(input->>'after')::uuid)
      order by id limit coalesce((input->>'limit')::integer,26)
  )
  select jsonb_build_object('items',(select coalesce(jsonb_agg((to_jsonb(p)-array['org_id','category','reviewed_cents'])||
        jsonb_build_object('reviewed_cents',p.reviewed_cents::text) order by p.id),'[]') from page p),
    'total',count(*) filter(where category=category_code),
    'pending_cents',coalesce(sum(reviewed_cents) filter(where category='awaiting_finance'
      and departure_date>=month_start and departure_date<(month_start+interval '1 month')::date),0)::text,
    'counts',jsonb_build_object('awaiting_finance',count(*) filter(where category='awaiting_finance'),
      'pending_settlement',count(*) filter(where category='pending_settlement'),'rejected',count(*) filter(where category='rejected'),
      'none',count(*) filter(where category='none'))) into answer from eligible;
  return answer;
end $$;

create or replace function sgi.allowance_detail(company uuid,target uuid,through_revision bigint) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('id',a.id,'request_id',a.request_id,'employee_name',e.name,'unit_name',u.name,
    'departure_date',r.departure_date,'logistics_approved_at',approval.at,'revision',through_revision,'requested_cents',a.requested_cents::text,
    'reviewed_cents',a.reviewed_cents::text,'final_cents',a.final_cents::text,'finance_state',a.finance_state,
    'settlement_state',a.settlement_state,'total_cents',(a.final_cents+coalesce(s.total,0))::text,
    'reason',d.reason,'decided_at',d.at,'decided_by_name',d.actor_name,'supplements',s.items,
    'projects',coalesce((select jsonb_agg(p.code||' · '||p.label order by p.code,p.id)
      from sgi.request_projects link join sgi.projects p on (p.org_id,p.id)=(link.org_id,link.project_id)
      where (link.org_id,link.request_id)=(r.org_id,r.id)),'[]'))
  from sgi.allowances a join sgi.requests r on (r.org_id,r.id)=(a.org_id,a.request_id)
    join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    join sgi.units u on (u.org_id,u.id)=(r.org_id,r.unit_id)
    left join sgi.request_events approval on (approval.org_id,approval.request_id,approval.id)=(a.org_id,a.request_id,a.approval_event_id)
      and approval.event in ('approved','direct_created')
    left join sgi.allowance_events d on (d.org_id,d.allowance_id,d.approval_event_id)=(a.org_id,a.id,a.approval_event_id)
    cross join lateral (select sum(sup.amount_cents) as total,coalesce(jsonb_agg(jsonb_build_object(
      'amount_cents',sup.amount_cents::text,'authorized_at',sup.authorized_at,'author_name',sup.author_name) order by sup.revision),'[]') as items
      from sgi.allowance_supplements sup where (sup.org_id,sup.allowance_id)=(a.org_id,a.id) and sup.revision<=through_revision) s
  where (a.org_id,a.id)=($1,$2) and r.state='approved' and a.finance_state is not null
$$;


-- Recibos gerados com a forma anterior mantêm a resposta financeira original e passam a incluir a data da mesma aprovação.
update sgi.command_receipts cr set result=cr.result||jsonb_build_object('logistics_approved_at',ev.at)
from sgi.allowances a join sgi.request_events ev on (ev.org_id,ev.request_id,ev.id)=(a.org_id,a.request_id,a.approval_event_id)
where ev.event in ('approved','direct_created') and cr.org_id=a.org_id and cr.result->>'id'=a.id::text
  and cr.operation in ('allowances.decide','allowances.supplement') and not cr.result?'logistics_approved_at';
