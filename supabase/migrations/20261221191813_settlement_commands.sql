create function sgi.settlement_option(item sgi.settlement_options) returns jsonb
language sql immutable security invoker set search_path='' as $$
  select jsonb_build_object('id',item.id,'employee_name',item.employee_name,'revision',item.revision,
    'authorized_cents',item.authorized_cents,'used_cents',item.used_cents,'returned_cents',item.returned_cents)
$$;

create function sgi.settlement_page(company uuid,input jsonb,selector boolean) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; first_day date; term text:=coalesce(input->>'q',''); page_limit integer:=coalesce((input->>'limit')::int,26);
begin
  if input-(case when selector then array['q','id','after','limit'] else array['q','month','state','after','limit'] end)<>'{}'
    or page_limit not between 1 and 101 or length(term)>120
    or (input?'state' and (input->>'state') not in ('pending','recorded'))
    or (input?'month' and (input->>'month') !~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
    then raise exception 'INVALID_INPUT'; end if;
  first_day:=((input->>'month')||'-01')::date;
  with eligible as not materialized (
    select o.* from sgi.settlement_options o where o.org_id=company
      and (input->>'state' is null or o.settlement_state=input->>'state')
      and (input->>'id' is null or o.id=(input->>'id')::uuid)
      and (first_day is null or (o.departure_date>=first_day and o.departure_date<first_day+interval '1 month'))
      and (term='' or strpos(lower(o.employee_name),lower(term))>0 or strpos(o.id::text,lower(term))>0)
  ), page as (
    select e.* from eligible e where input->>'after' is null or e.id>(input->>'after')::uuid
    order by e.id limit page_limit
  )
  select jsonb_build_object('items',coalesce(jsonb_agg(sgi.settlement_option(p::sgi.settlement_options) ||
    case when selector then '{}'::jsonb else jsonb_build_object('request_id',p.request_id,'departure_date',p.departure_date) end
    order by p.id),'[]')) || case when selector then '{}'::jsonb else jsonb_build_object('total',(select count(*) from eligible)) end
    into result from page p;
  return result;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow
  then raise exception 'INVALID_INPUT';
end $$;

create function sgi.settlement_detail(company uuid,target uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select sgi.settlement_option(o)||jsonb_build_object('request_id',o.request_id,'departure_date',o.departure_date,'final_cents',o.final_cents,
    'supplements',coalesce((select jsonb_agg(jsonb_build_object('amount_cents',s.amount_cents::text,'authorized_at',s.authorized_at,
      'author_name',s.author_name) order by s.revision) from sgi.allowance_supplements s where (s.org_id,s.allowance_id)=(company,target)),'[]'),
    'history',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'previous_id',s.previous_id,'sequence',s.sequence,'revision',s.revision,
      'authorized_cents',s.authorized_cents::text,'used_cents',s.used_cents::text,'returned_cents',s.returned_cents::text,
      'return_note',s.return_note,'recorded_at',s.recorded_at,'author_name',s.author_name) order by s.sequence desc)
      from sgi.allowance_settlements s where (s.org_id,s.allowance_id)=(company,target)),'[]'))
  from sgi.settlement_options o where (o.org_id,o.id)=(company,target)
$$;

create function sgi.settlement_command(provider uuid,person uuid,operation text,target uuid,input jsonb,command_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  company uuid; actor uuid; actor_label text; needed text; intent_digest bytea; receipt sgi.settlement_commands;
  item sgi.allowances; prior sgi.allowance_settlements; ref sgi.settlement_options; answer jsonb;
  covered bigint; used bigint; returned bigint; note text; new_id uuid; use_changed boolean; return_changed boolean;
begin
  if operation is null or operation not in ('settlements.list','settlements.options','settlements.get','settlements.record')
    or jsonb_typeof(input) is distinct from 'object' or (operation='settlements.record')<>(command_key is not null)
    or (operation in ('settlements.list','settlements.options'))<>(target is null)
    then raise exception 'INVALID_INPUT'; end if;
  company:=sgi.require_session_capability(provider,person,'logistics_expenses');
  select s.account_id,e.name into strict actor,actor_label from sgi.session_scope(provider,person) sc join sgi.sessions s on s.id=sc.context
    join sgi.accounts a on (a.org_id,a.id)=(s.org_id,s.account_id) join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    where sc.org_id=company for share of a,e;
  needed:=case when operation in ('settlements.options','settlements.record') then 'settlement.write' else 'settlement.read' end;
  perform from sgi.memberships m join sgi.groups g on (g.org_id,g.id)=(m.org_id,m.group_id)
    join sgi.grants gr on (gr.org_id,gr.group_id)=(g.org_id,g.id)
    where (m.org_id,m.account_id)=(company,actor) and m.revoked_at is null and g.deactivated_at is null
      and gr.permission_code=needed and gr.scope='org' and gr.revoked_at is null
    order by g.id for share of g,m,gr;
  if not sgi.permission_allows(provider,person,needed,company) then raise exception 'ACTION_FORBIDDEN'; end if;
  if target is null then return sgi.settlement_page(company,input,operation='settlements.options'); end if;
  if operation='settlements.get' then
    if input<>'{}' then raise exception 'INVALID_INPUT'; end if;
    answer:=sgi.settlement_detail(company,target);
    if answer is null then raise exception 'NOT_FOUND'; end if;
    return answer;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(actor::text||operation||command_key::text,0));
  select a.* into item from sgi.allowances a join sgi.requests r on (r.org_id,r.id)=(a.org_id,a.request_id)
    where (a.org_id,a.id)=(company,target) and r.state='approved' and a.approval_event_id is not null and a.finance_state in ('approved','adjusted')
    for update of a;
  if not found then raise exception 'NOT_FOUND'; end if;
  intent_digest:=sha256(convert_to(jsonb_build_array(target,input)::text,'UTF8'));
  select c.* into receipt from sgi.settlement_commands c where (c.org_id,c.actor_id,c.command_key)=(company,actor,settlement_command.command_key);
  if found then
    if receipt.input_digest<>intent_digest then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return receipt.result;
  end if;
  if input-array['revision','used_cents','returned_cents','return_note']<>'{}'
    or jsonb_typeof(input->'revision') is distinct from 'number' or (input->>'revision') !~ '^[1-9][0-9]*$'
    then raise exception 'INVALID_INPUT'; end if;
  if item.revision<>(input->>'revision')::bigint then raise exception 'STALE_REVISION'; end if;
  if jsonb_typeof(input->'used_cents') is distinct from 'string' or (input->>'used_cents') !~ '^(0|[1-9][0-9]{0,18})$'
    then raise exception 'VALIDATION_FAILED' using detail='used_cents'; end if;
  if input?'returned_cents' and (jsonb_typeof(input->'returned_cents')<>'string' or (input->>'returned_cents') !~ '^(0|[1-9][0-9]{0,18})$')
    then raise exception 'VALIDATION_FAILED' using detail='returned_cents'; end if;
  if input?'return_note' and jsonb_typeof(input->'return_note')<>'string' then raise exception 'VALIDATION_FAILED' using detail='return_note'; end if;
  select o.* into strict ref from sgi.settlement_options o where (o.org_id,o.id)=(company,target);
  if item.current_settlement_id is not null then
    select * into strict prior from sgi.allowance_settlements s where (s.org_id,s.allowance_id,s.id)=(company,target,item.current_settlement_id);
  end if;
  covered:=ref.authorized_cents::bigint;
  used:=(input->>'used_cents')::bigint;
  if used>covered then raise exception 'SUPPLEMENT_REQUIRED' using detail=(used-covered)::text; end if;
  returned:=coalesce((input->>'returned_cents')::bigint,prior.returned_cents);
  if prior.returned_cents is null and returned=0 then returned:=null; end if;
  if returned>covered-used then raise exception 'VALIDATION_FAILED' using detail='returned_cents'; end if;
  note:=case when input?'return_note' then nullif(btrim(input->>'return_note'),'') else prior.return_note end;
  if returned is null and note is not null then raise exception 'VALIDATION_FAILED' using detail='return_note'; end if;
  use_changed:=used is distinct from prior.used_cents;
  return_changed:=returned is distinct from prior.returned_cents or note is distinct from prior.return_note;
  if use_changed or return_changed then
    new_id:=gen_random_uuid();
    insert into sgi.allowance_settlements(id,org_id,allowance_id,sequence,revision,previous_id,usage_source_id,authorized_cents,
      used_cents,returned_cents,return_note,recorded_by,author_name,departure_date,project_ids)
    values(new_id,company,target,coalesce(prior.sequence,0)+1,item.revision+1,prior.id,case when use_changed then new_id else prior.usage_source_id end,
      covered,used,returned,note,actor,actor_label,ref.departure_date,array(select p.project_id from sgi.request_projects p
        where (p.org_id,p.request_id)=(company,item.request_id) order by p.project_id));
    update sgi.allowances a set current_settlement_id=new_id,settlement_state='recorded',revision=a.revision+1 where (a.org_id,a.id)=(company,target);
    if use_changed then
      insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
      values(company,actor,'settlements.use',target,item.revision+1,command_key,jsonb_build_object('settlement_id',new_id,
        'previous_used_cents',prior.used_cents::text,'used_cents',used::text));
    end if;
    if return_changed then
      insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
      values(company,actor,'settlements.return',target,item.revision+1,command_key,jsonb_build_object('settlement_id',new_id,
        'previous_returned_cents',prior.returned_cents::text,'returned_cents',returned::text));
    end if;
  else new_id:=prior.id;
  end if;
  select sgi.settlement_option(o) into strict answer from sgi.settlement_options o where (o.org_id,o.id)=(company,target);
  insert into sgi.settlement_commands(org_id,actor_id,command_key,allowance_id,settlement_id,input_digest,result)
    values(company,actor,command_key,target,new_id,intent_digest,answer);
  insert into sgi.command_receipts(org_id,actor_id,operation,command_key,input_digest,result)
    values(company,actor,operation,command_key,intent_digest,answer);
  return answer;
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'VALIDATION_FAILED';
end $$;
revoke all on function sgi.settlement_option(sgi.settlement_options),sgi.settlement_page(uuid,jsonb,boolean),
  sgi.settlement_detail(uuid,uuid),sgi.settlement_command(uuid,uuid,text,uuid,jsonb,uuid)
  from public,anon,authenticated,service_role,sgi_auth_broker;
grant execute on function sgi.settlement_command(uuid,uuid,text,uuid,jsonb,uuid) to sgi_auth_broker;
