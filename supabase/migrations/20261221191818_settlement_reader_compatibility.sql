-- A fila distingue a saída da viagem do instante em que a matriz autorizou a avaliação.
create or replace view sgi.allowance_queue with(security_invoker=true) as
  select a.org_id,a.id,a.request_id,e.name as employee_name,r.departure_date,u.name as unit_name,a.reviewed_cents,
    case when a.finance_state='awaiting_finance' then 'awaiting_finance'
      when a.finance_state='rejected' then 'rejected' when a.settlement_state='recorded' then 'recorded_settlement' else 'pending_settlement' end as category, approval.at as logistics_approved_at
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
  if input-array['category','after','limit']<>'{}' or category_code not in ('awaiting_finance','pending_settlement','recorded_settlement','rejected','none')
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
      'recorded_settlement',count(*) filter(where category='recorded_settlement'),'none',count(*) filter(where category='none'))) into answer from eligible;
  return answer;
end $$;

create or replace function sgi.allowance_detail(company uuid,target uuid,through_revision bigint) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('id',a.id,'request_id',a.request_id,'employee_name',e.name,'unit_name',u.name,
    'departure_date',r.departure_date,'logistics_approved_at',approval.at,'revision',through_revision,'requested_cents',a.requested_cents::text,
    'reviewed_cents',a.reviewed_cents::text,'final_cents',a.final_cents::text,'finance_state',a.finance_state,
    'settlement_state',case when a.settlement_state='recorded' and not exists (
      select from sgi.allowance_settlements h where (h.org_id,h.allowance_id)=(company,target) and h.revision<=through_revision)
      then 'pending' else a.settlement_state end,'total_cents',(a.final_cents+coalesce(s.total,0))::text,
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



-- O gateway anterior conserva o envelope da 15; falhas de representação desfazem também qualquer comando no mesmo commit.
create or replace function sgi.allowance_command_v2(provider uuid,person uuid,operation text,target uuid,input jsonb,command_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare company uuid; actor uuid; actor_label text; subject_allowance sgi.allowances; saved sgi.command_receipts;
  writing boolean:=operation in ('allowances.decide','allowances.supplement'); deciding boolean:=operation='allowances.decide';
  result jsonb; choice text; justification text; amount bigint; fingerprint bytea; prior_digest bytea; prior_revision bigint;
begin
  if operation is null or operation not in ('allowances.list','allowances.get','allowances.decide','allowances.supplement')
    or jsonb_typeof(input) is distinct from 'object' or writing<>(command_key is not null) or (operation='allowances.list')<>(target is null)
    then raise exception 'INVALID_INPUT'; end if;
  company:=sgi.require_session_capability(provider,person,'logistics_expenses');
  select s.account_id,e.name into strict actor,actor_label from sgi.session_scope(provider,person) sc join sgi.sessions s on s.id=sc.context
    join sgi.accounts a on (a.org_id,a.id)=(s.org_id,s.account_id) join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    where sc.org_id=company for share of a,e;
  -- O direito consultado, inclusive para replay, continua válido até o commit sob revogação concorrente.
  perform from sgi.memberships m join sgi.groups g on (g.org_id,g.id)=(m.org_id,m.group_id)
    join sgi.grants gr on (gr.org_id,gr.group_id)=(g.org_id,g.id)
    where (m.org_id,m.account_id)=(company,actor) and m.revoked_at is null and g.deactivated_at is null
      and gr.permission_code='allowance.decide' and gr.scope='org' and gr.revoked_at is null
    order by g.id for share of g,m,gr;
  if not sgi.permission_allows(provider,person,'allowance.decide',company) then raise exception 'ACTION_FORBIDDEN'; end if;
  if operation='allowances.list' then return sgi.allowance_list(company,input); end if;

  if writing then
    perform pg_advisory_xact_lock(hashtextextended(actor::text||operation||command_key::text,0));
    select a.* into subject_allowance from sgi.allowances a join sgi.requests r on (r.org_id,r.id)=(a.org_id,a.request_id)
      where (a.org_id,a.id)=(company,target) and r.state='approved' and a.finance_state is not null for update of a;
  else
    if input<>'{}' then raise exception 'INVALID_INPUT'; end if;
    select a.* into subject_allowance from sgi.allowances a join sgi.requests r on (r.org_id,r.id)=(a.org_id,a.request_id)
      where (a.org_id,a.id)=(company,target) and r.state='approved' and a.finance_state is not null for share of a;
  end if;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not writing then return sgi.allowance_detail(company,target,subject_allowance.revision); end if;
  if subject_allowance.approval_event_id is null then raise exception 'DEPENDENCY_UNAVAILABLE'; end if;
  fingerprint:=sha256(convert_to(jsonb_build_array(target,input)::text,'UTF8'));
  select cr.* into saved from sgi.command_receipts cr where (cr.org_id,cr.actor_id,cr.operation,cr.command_key)=
    (company,actor,$3,$6);
  if found then
    if saved.input_digest<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return saved.result;
  end if;
  -- Mesmo após a limpeza de recibos, o fato guarda a identidade e a revisão original do comando.
  if deciding then
    select d.input_digest,d.revision into prior_digest,prior_revision from sgi.allowance_events d
      where (d.org_id,d.actor_id,d.command_key)=(company,actor,$6);
  else
    select s.input_digest,s.revision into prior_digest,prior_revision from sgi.allowance_supplements s
      where (s.org_id,s.authorized_by,s.command_key)=(company,actor,$6);
  end if;
  if prior_digest is not null then
    if fingerprint<>prior_digest then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return sgi.allowance_detail(company,target,prior_revision);
  end if;
  if jsonb_typeof(input->'revision') is distinct from 'number' or (input->>'revision') !~ '^[1-9][0-9]*$'
    then raise exception 'VALIDATION_FAILED'; end if;
  if subject_allowance.revision<>(input->>'revision')::bigint then raise exception 'STALE_REVISION'; end if;
  if deciding then
    choice:=input->>'decision';
    justification:=nullif(btrim(input->>'reason'),'');
    if choice is null or choice not in ('approve','adjust','reject') or input-array['decision','final_cents','reason','revision']<>'{}'
      or ((choice='adjust')<>(input?'final_cents')) or (input?'reason' and jsonb_typeof(input->'reason')<>'string')
      or (choice in ('adjust','reject') and justification is null) then raise exception 'VALIDATION_FAILED'; end if;
    if subject_allowance.finance_state<>'awaiting_finance' then raise exception 'STATE_CONFLICT'; end if;
    if choice='approve' then amount:=subject_allowance.reviewed_cents;
    elsif choice='adjust' then
      if jsonb_typeof(input->'final_cents') is distinct from 'string' or (input->>'final_cents') !~ '^[1-9][0-9]{0,18}$'
        then raise exception 'VALIDATION_FAILED'; end if;
      amount:=(input->>'final_cents')::bigint;
    end if;
    update sgi.allowances set revision=revision+1,final_cents=amount,
      finance_state=case choice when 'approve' then 'approved' when 'adjust' then 'adjusted' else 'rejected' end,
      settlement_state=case choice when 'reject' then 'not_required' else 'pending' end where (org_id,id)=(company,target);
    insert into sgi.allowance_events(org_id,request_id,allowance_id,approval_event_id,revision,actor_id,actor_name,
      decision,reason,amount_cents,command_key,input_digest) values(company,subject_allowance.request_id,target,
      subject_allowance.approval_event_id,subject_allowance.revision+1,actor,actor_label,choice,justification,amount,command_key,fingerprint);
  else
    if input-array['amount_cents','revision']<>'{}' or jsonb_typeof(input->'amount_cents') is distinct from 'string'
      or (input->>'amount_cents') !~ '^[1-9][0-9]{0,18}$' then raise exception 'VALIDATION_FAILED'; end if;
    if subject_allowance.finance_state not in ('approved','adjusted') then raise exception 'STATE_CONFLICT'; end if;
    amount:=(input->>'amount_cents')::bigint;
    if subject_allowance.final_cents::numeric+amount+coalesce((select sum(s.amount_cents) from sgi.allowance_supplements s
      where (s.org_id,s.allowance_id)=(company,target)),0)>9223372036854775807 then raise exception 'VALIDATION_FAILED'; end if;
    update sgi.allowances set revision=revision+1 where (org_id,id)=(company,target);
    insert into sgi.allowance_supplements(org_id,allowance_id,amount_cents,authorized_by,author_name,revision,command_key,input_digest)
      values(company,target,amount,actor,actor_label,subject_allowance.revision+1,command_key,fingerprint);
  end if;
  result:=sgi.allowance_detail(company,target,subject_allowance.revision+1);
  insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes) values(company,actor,
    operation,target,subject_allowance.revision+1,command_key,jsonb_build_object('request_id',subject_allowance.request_id,
      'approval_event_id',subject_allowance.approval_event_id,'decision',choice,'amount_cents',amount::text));
  insert into sgi.command_receipts(org_id,actor_id,operation,command_key,input_digest,result)
    values(company,actor,operation,command_key,fingerprint,result);
  return result;
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'VALIDATION_FAILED';
end $$;
revoke all on function sgi.allowance_command_v2(uuid,uuid,text,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function sgi.allowance_command_v2(uuid,uuid,text,uuid,jsonb,uuid) to sgi_auth_broker;

create or replace function sgi.allowance_command(provider uuid,person uuid,operation text,target uuid,input jsonb,command_key uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare answer jsonb;
begin
  answer:=sgi.allowance_command_v2(provider,person,operation,target,input,command_key);
  if operation='allowances.list' then
    if input->>'category'='recorded_settlement' then raise exception 'INVALID_INPUT'; end if;
    return answer #- '{counts,recorded_settlement}';
  end if;
  if answer->>'settlement_state'='recorded' then raise exception 'STATE_CONFLICT'; end if;
  return answer;
end $$;
revoke all on function sgi.allowance_command(uuid,uuid,text,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function sgi.allowance_command(uuid,uuid,text,uuid,jsonb,uuid) to sgi_auth_broker;

create or replace view sgi.request_finance_categories with(security_invoker=true) as
  select org_id,request_id,array_agg(distinct case when settlement_state='recorded' then 'recorded_settlement'
    when finance_state in ('approved','adjusted') then 'pending_settlement' else coalesce(finance_state,'not_submitted') end) as categories
  from sgi.allowances group by org_id,request_id;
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
  if not found then raise exception 'NOT_FOUND'; end if;
  can_correct:=trip.state='returned' and trip.requester_id=actor and sgi.permission_allows(provider,person,'request.create',company,actor_unit,actor);
  can_review:=trip.state='pending' and sgi.current_lead(company)=actor and sgi.permission_allows(provider,person,'request.review',company);
  -- As três leituras da verba abaixo usam a mesma fotografia SQL para evitar misturar estados sob concorrência.
  select sgi.request_snapshot_raw(company,target),
    (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'employee_id',a.employee_id,
       'requested_cents',a.requested_cents::text,'reviewed_cents',a.reviewed_cents::text,
       'final_cents',a.final_cents::text,'finance_state',a.finance_state) || case when view_version=4 then jsonb_build_object('settlement_state',a.settlement_state) else '{}'::jsonb end order by a.employee_id),'[]')
     from sgi.allowances a where (a.org_id,a.request_id)=(company,target)),
    (select coalesce(jsonb_agg(jsonb_build_object('revision',ev.revision,'event',ev.event,'actor_id',ev.actor_id,
       'actor_name',ev.actor_name,'at',ev.at,'reason',ev.reason,'snapshot',case when ev.transport_snapshot is null then ev.snapshot
       else jsonb_set(ev.snapshot,'{assignments}',ev.transport_snapshot) end) order by ev.revision),'[]')
     from sgi.request_events ev where (ev.org_id,ev.request_id)=(company,target)),
    exists(select from sgi.allowances a where (a.org_id,a.request_id)=(company,target) and a.settlement_state='recorded')
    into detail,lines,events,has_recorded;
  if view_version=3 and has_recorded then raise exception 'STATE_CONFLICT'; end if;
  return detail||jsonb_build_object('assignments',sgi.trip_choices(company,target),'events',events,
    'allowances',lines,'can_correct',can_correct,'can_review',coalesce(can_review,false));
end $$;


create or replace function sgi.request_detail_v3(provider uuid,person uuid,target uuid) returns jsonb
language sql security definer set search_path='' as $$
  select sgi.request_settlement_detail(provider,person,target,3)
$$;

create or replace function sgi.request_detail_v4(provider uuid,person uuid,target uuid) returns jsonb
language sql security definer set search_path='' as $$
  select sgi.request_settlement_detail(provider,person,target,4)
$$;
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
    select r.created_at into after_time from sgi.requests r where (r.org_id,r.id)=(company,after_id) and (company_wide or r.requester_id=actor);
    if not found then raise exception 'INVALID_INPUT'; end if;
  end if;
  with filtered as not materialized (
    select s.*,r.created_at
    from sgi.request_summaries s join sgi.requests r on (r.org_id,r.id)=(s.org_id,s.id)
    left join sgi.request_finance_categories fc on (fc.org_id,fc.request_id)=(s.org_id,s.id)
    where s.org_id=company and (company_wide or s.requester_id=actor)
      and (view_version<>2 or s.finance_state in ('none','not_submitted','awaiting_finance'))
      and (view_version=4 or not ('recorded_settlement'=any(coalesce(fc.categories,array['none']))))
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

create or replace function sgi.request_finance_list(company uuid,actor uuid,org_read boolean,input jsonb,legacy boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
  select sgi.request_settlement_list(company,actor,org_read,input,case when legacy then 2 else 3 end)
$$;
create or replace function sgi.request_list_v4(provider uuid,person uuid,input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare company uuid; actor uuid; actor_unit uuid; org_read boolean;
begin
  company:=sgi.require_session_capability(provider,person,'logistics');
  select s.account_id,e.unit_id into strict actor,actor_unit from sgi.sessions s join sgi.session_scope(provider,person) sc on sc.context=s.id
    join sgi.accounts a on (a.org_id,a.id)=(s.org_id,s.account_id) join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    where sc.org_id=company for share of a,e;
  if not sgi.permission_allows(provider,person,'request.read',company,actor_unit,actor) then raise exception 'ACTION_FORBIDDEN'; end if;
  org_read:=sgi.permission_allows(provider,person,'request.read',company);
  return sgi.request_settlement_list(company,actor,org_read,input,4);
end $$;

revoke all on function sgi.request_settlement_detail(uuid,uuid,uuid,integer),sgi.request_settlement_list(uuid,uuid,boolean,jsonb,integer),
  sgi.request_detail_v4(uuid,uuid,uuid),sgi.request_list_v4(uuid,uuid,jsonb) from public,anon,authenticated,service_role,sgi_auth_broker;
grant execute on function sgi.request_detail_v4(uuid,uuid,uuid),sgi.request_list_v4(uuid,uuid,jsonb) to sgi_auth_broker;
