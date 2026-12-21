-- Somente o cliente com contrato v2 recebe a nova origem.
create function sgi.inbox_entries_v2(company uuid,recipient uuid,show_fleet boolean,show_requests boolean,may_correct boolean,show_allowances boolean)
returns table(id uuid,occurred_at timestamptz,read_at timestamptz,content jsonb)
language sql stable security invoker set search_path='' as $$
  select * from sgi.inbox_entries(company,recipient,show_fleet,show_requests,may_correct)
  union all
  select n.id,n.occurred_at,n.read_at,jsonb_build_object('source','allowance','request_id',r.id,
    'decision',e.decision,'beneficiary',emp.name,'reason',case when e.decision='reject' then e.reason end,'email_state',mail.state)
  from sgi.notifications n join sgi.deliveries d on (d.org_id,d.id)=(n.org_id,n.delivery_id)
  join sgi.allowance_events e on (e.org_id,e.id)=(d.org_id,d.allowance_event_id)
  join sgi.requests r on (r.org_id,r.id)=(e.org_id,e.request_id)
  join sgi.allowances a on (a.org_id,a.id)=(e.org_id,e.allowance_id)
  join sgi.employees emp on (emp.org_id,emp.id)=(a.org_id,a.employee_id)
  join sgi.deliveries mail on (mail.org_id,mail.allowance_event_id,mail.allowance_recipient_id)=(d.org_id,e.id,recipient)
    and mail.allowance_channel='email'
  where show_allowances and show_requests and (n.org_id,n.recipient_id)=(company,recipient)
    and r.requester_id=recipient and d.allowance_recipient_id=recipient and d.allowance_channel='in_app'
$$;
create function sgi.read_business_inbox(provider uuid,person uuid,operation text,target uuid,page_size integer,combined boolean,show_allowances boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare company uuid; recipient uuid; show_fleet boolean; show_requests boolean; may_correct boolean;
  result jsonb; anchor_time timestamptz;
begin
  if operation is null or operation not in ('list','read') or (operation='read' and target is null)
    or page_size is null or page_size not between 1 and 101 then raise exception 'INVALID_INPUT'; end if;
  company:=sgi.require_session_capability(provider,person,'vehicle_registry');
  select s.account_id into strict recipient from sgi.sessions s join sgi.session_scope(provider,person) sc on sc.context=s.id;
  perform from sgi.groups where org_id=company and exclusive_lead for share;
  show_fleet:=recipient is not distinct from sgi.current_lead(company) and sgi.permission_allows(provider,person,'fleet.read',company);
  show_requests:=combined and sgi.permission_allows(provider,person,'request.read',company,null,recipient);
  if not (show_requests or show_fleet) then raise exception 'ACTION_FORBIDDEN'; end if;
  may_correct:=show_requests and sgi.permission_allows(provider,person,'request.create',company,null,recipient);
  if target is not null then
    select entry.occurred_at into anchor_time from sgi.inbox_entries_v2(company,recipient,show_fleet,show_requests,may_correct,show_allowances) entry
      where entry.id=target;
    if not found then raise exception 'NOT_FOUND'; end if;
    if operation='read' then
      update sgi.notifications set read_at=coalesce(read_at,clock_timestamp()) where org_id=company and recipient_id=recipient and id=target;
    end if;
  end if;
  select coalesce(jsonb_agg((case when combined then entry.content else entry.content-'source' end) ||
    jsonb_build_object('id',entry.id,'occurred_at',entry.occurred_at,'read_at',entry.read_at)
    order by entry.occurred_at desc,entry.id desc),'[]') into result
    from (select n.* from sgi.inbox_entries_v2(company,recipient,show_fleet,show_requests,may_correct,show_allowances) n
      where target is null or (operation='read' and n.id=target)
        or (operation='list' and (n.occurred_at,n.id)<(anchor_time,target))
      order by n.occurred_at desc,n.id desc limit page_size) entry;
  return case when operation='read' then result->0 else result end;
end $$;

create or replace function sgi.read_business_inbox(provider uuid,person uuid,operation text,target uuid,page_size integer,combined boolean)
returns jsonb language sql security invoker set search_path='' as $$
  select sgi.read_business_inbox(provider,person,operation,target,page_size,combined,false)
$$;
create function sgi.workspace_notifications_v2(provider uuid,person uuid,operation text,target uuid,page_size integer default 25)
returns jsonb language sql security definer set search_path='' as $$
  select sgi.read_business_inbox(provider,person,operation,target,page_size,true,true)
$$;
revoke all on function sgi.inbox_entries_v2(uuid,uuid,boolean,boolean,boolean,boolean),
  sgi.read_business_inbox(uuid,uuid,text,uuid,integer,boolean,boolean),
  sgi.workspace_notifications_v2(uuid,uuid,text,uuid,integer) from public,anon,authenticated,sgi_auth_broker,service_role;
grant execute on function sgi.workspace_notifications_v2(uuid,uuid,text,uuid,integer) to sgi_auth_broker;
