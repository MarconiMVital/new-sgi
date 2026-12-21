-- Esta projeção expõe apenas o contexto necessário ao avaliador da mesma empresa.
create view sgi.allowance_queue with(security_invoker=true) as
  select a.org_id,a.id,a.request_id,e.name as employee_name,r.departure_date,u.name as unit_name,a.reviewed_cents,
    case when a.finance_state='awaiting_finance' then 'awaiting_finance'
      when a.finance_state='rejected' then 'rejected' else 'pending_settlement' end as category
  from sgi.allowances a join sgi.requests r on (r.org_id,r.id)=(a.org_id,a.request_id)
    join sgi.units u on (u.org_id,u.id)=(r.org_id,r.unit_id)
    join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
  where r.state='approved' and a.finance_state is not null
  union all
  select r.org_id,r.id,r.id,null,r.departure_date,u.name,null,'none' from sgi.requests r
    join sgi.units u on (u.org_id,u.id)=(r.org_id,r.unit_id)
    join sgi.request_needs n on (n.org_id,n.request_id)=(r.org_id,r.id)
    where r.state='approved' and not n.needs_allowance;
revoke all on sgi.allowance_queue from public,anon,authenticated,service_role,sgi_auth_broker;

create function sgi.allowance_list(company uuid,input jsonb) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare category_code text:=coalesce(input->>'category','awaiting_finance'); answer jsonb;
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
    'pending_cents',coalesce(sum(reviewed_cents) filter(where category='awaiting_finance'),0)::text,
    'counts',jsonb_build_object('awaiting_finance',count(*) filter(where category='awaiting_finance'),
      'pending_settlement',count(*) filter(where category='pending_settlement'),'rejected',count(*) filter(where category='rejected'),
      'none',count(*) filter(where category='none'))) into answer from eligible;
  return answer;
end $$;

create function sgi.allowance_detail(company uuid,target uuid,through_revision bigint) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('id',a.id,'request_id',a.request_id,'employee_name',e.name,'unit_name',u.name,
    'departure_date',r.departure_date,'revision',through_revision,'requested_cents',a.requested_cents::text,
    'reviewed_cents',a.reviewed_cents::text,'final_cents',a.final_cents::text,'finance_state',a.finance_state,
    'settlement_state',a.settlement_state,'total_cents',(a.final_cents+coalesce(s.total,0))::text,
    'reason',d.reason,'decided_at',d.at,'decided_by_name',d.actor_name,'supplements',s.items,
    'projects',coalesce((select jsonb_agg(p.code||' · '||p.label order by p.code,p.id)
      from sgi.request_projects link join sgi.projects p on (p.org_id,p.id)=(link.org_id,link.project_id)
      where (link.org_id,link.request_id)=(r.org_id,r.id)),'[]'))
  from sgi.allowances a join sgi.requests r on (r.org_id,r.id)=(a.org_id,a.request_id)
    join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    join sgi.units u on (u.org_id,u.id)=(r.org_id,r.unit_id)
    left join sgi.allowance_events d on (d.org_id,d.allowance_id,d.approval_event_id)=(a.org_id,a.id,a.approval_event_id)
    cross join lateral (select sum(sup.amount_cents) as total,coalesce(jsonb_agg(jsonb_build_object(
      'amount_cents',sup.amount_cents::text,'authorized_at',sup.authorized_at,'author_name',sup.author_name) order by sup.revision),'[]') as items
      from sgi.allowance_supplements sup where (sup.org_id,sup.allowance_id)=(a.org_id,a.id) and sup.revision<=through_revision) s
  where (a.org_id,a.id)=($1,$2) and r.state='approved' and a.finance_state is not null
$$;

create function sgi.allowance_command(provider uuid,person uuid,operation text,target uuid,input jsonb,command_key uuid)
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
    (company,actor,allowance_command.operation,allowance_command.command_key);
  if found then
    if saved.input_digest<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return saved.result;
  end if;
  -- Mesmo após a limpeza de recibos, o fato guarda a identidade e a revisão original do comando.
  if deciding then
    select d.input_digest,d.revision into prior_digest,prior_revision from sgi.allowance_events d
      where (d.org_id,d.actor_id,d.command_key)=(company,actor,allowance_command.command_key);
  else
    select s.input_digest,s.revision into prior_digest,prior_revision from sgi.allowance_supplements s
      where (s.org_id,s.authorized_by,s.command_key)=(company,actor,allowance_command.command_key);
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
revoke all on function sgi.allowance_list(uuid,jsonb),sgi.allowance_detail(uuid,uuid,bigint),
  sgi.allowance_command(uuid,uuid,text,uuid,jsonb,uuid) from public,anon,authenticated,service_role,sgi_auth_broker;
grant execute on function sgi.allowance_command(uuid,uuid,text,uuid,jsonb,uuid) to sgi_auth_broker;
