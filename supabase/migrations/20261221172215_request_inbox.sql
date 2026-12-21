-- A projeção recebe direitos calculados pelo gateway privado, para que lista,
-- cursor e marcação usem a mesma regra e nunca contem um aviso de outra origem.
create function sgi.inbox_entries(company uuid,recipient uuid,show_fleet boolean,show_requests boolean,may_correct boolean)
returns table(id uuid,occurred_at timestamptz,read_at timestamptz,content jsonb)
language sql stable security invoker set search_path='' as $$
  select n.id,n.occurred_at,n.read_at,jsonb_build_object('source','fleet','vehicle_id',d.vehicle_id,
    'email_state',case when mail.state='pending' and o.state='waiting_for_lead' then o.state else mail.state end)
  from sgi.notifications n join sgi.deliveries d on d.id=n.delivery_id
  join sgi.lead_outbox app on app.id=d.fleet_obligation_id
  join sgi.lead_outbox o on o.org_id=app.org_id and o.event_id=app.event_id and o.channel='email'
  join sgi.deliveries mail on mail.fleet_obligation_id=o.id
  where show_fleet and (n.org_id,n.recipient_id)=(company,recipient)
  union all
  select n.id,n.occurred_at,n.read_at,jsonb_build_object('source','request','request_id',r.id,'can_correct',
    may_correct and r.state='returned' and r.revision=e.revision,'email_state',mail.state)
  from sgi.notifications n join sgi.deliveries d on d.id=n.delivery_id
  join sgi.request_events e on (e.org_id,e.id)=(d.org_id,d.request_event_id)
  join sgi.requests r on (r.org_id,r.id)=(e.org_id,e.request_id)
  join sgi.deliveries mail on (mail.org_id,mail.request_event_id,mail.request_recipient_id)=(d.org_id,e.id,recipient)
    and mail.request_channel='email'
  where show_requests and (n.org_id,n.recipient_id)=(company,recipient)
    and d.request_channel='in_app' and e.event='returned' and r.requester_id=recipient;
$$;

create function sgi.read_business_inbox(provider uuid,person uuid,operation text,target uuid,page_size integer,combined boolean)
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
    select entry.occurred_at into anchor_time from sgi.inbox_entries(company,recipient,show_fleet,show_requests,may_correct) entry
      where entry.id=target;
    if not found then raise exception 'NOT_FOUND'; end if;
    if operation='read' then
      update sgi.notifications set read_at=coalesce(read_at,clock_timestamp()) where org_id=company and recipient_id=recipient and id=target;
    end if;
  end if;
  select coalesce(jsonb_agg((case when combined then entry.content else entry.content-'source' end) ||
    jsonb_build_object('id',entry.id,'occurred_at',entry.occurred_at,'read_at',entry.read_at)
    order by entry.occurred_at desc,entry.id desc),'[]') into result
    from (select n.* from sgi.inbox_entries(company,recipient,show_fleet,show_requests,may_correct) n
      where target is null or (operation='read' and n.id=target)
        or (operation='list' and (n.occurred_at,n.id)<(anchor_time,target))
      order by n.occurred_at desc,n.id desc limit page_size) entry;
  return case when operation='read' then result->0 else result end;
end $$;

create or replace function sgi.fleet_notifications(provider uuid,person uuid,operation text,target uuid,page_size integer default 25)
returns jsonb language sql security definer set search_path='' as $$
  select sgi.read_business_inbox(provider,person,operation,target,page_size,false);
$$;
create function sgi.workspace_notifications(provider uuid,person uuid,operation text,target uuid,page_size integer default 25)
returns jsonb language sql security definer set search_path='' as $$
  select sgi.read_business_inbox(provider,person,operation,target,page_size,true);
$$;
revoke all on function sgi.inbox_entries(uuid,uuid,boolean,boolean,boolean),sgi.read_business_inbox(uuid,uuid,text,uuid,integer,boolean),
  sgi.workspace_notifications(uuid,uuid,text,uuid,integer) from public,anon,authenticated,sgi_auth_broker,service_role;
grant execute on function sgi.workspace_notifications(uuid,uuid,text,uuid,integer) to sgi_auth_broker;
