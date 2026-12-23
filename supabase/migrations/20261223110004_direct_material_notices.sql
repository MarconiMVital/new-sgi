-- A criação direta identifica o Gestor nas duas vias. Contas que coincidem
-- recebem uma única obrigação por canal, e o autor nunca recebe a própria criação.
create function sgi.enqueue_material_notice() returns trigger language plpgsql security invoker set search_path='' as $$
declare job uuid;
begin
  for job in
    insert into sgi.deliveries(id,org_id,generation,request_event_id,request_recipient_id,request_channel)
    select gen_random_uuid(),new.org_id,c.generation,new.id,t.id,ch.channel
      from sgi.companies c cross join (select distinct id from unnest(array[
        (new.shipment_snapshot#>>'{sender,id}')::uuid,(new.shipment_snapshot#>>'{recipient,id}')::uuid]) id) t
      cross join (values('email'),('in_app')) ch(channel) where c.id=new.org_id and t.id<>new.actor_id
    returning id
  loop perform pgmq.send('sgi_request_notices',jsonb_build_object('job',job)); end loop;
  return new;
end $$;
create trigger direct_material_notice after insert on sgi.request_events for each row
  when (new.event='direct_created' and new.shipment_snapshot is not null) execute function sgi.enqueue_material_notice();

alter table sgi.request_notice_templates drop constraint request_notice_templates_event_kind_check,
  drop constraint request_notice_templates_check,
  add check(event_kind in ('approved','returned','rejected','direct_created')),
  add check(template_version ~ ('^aviso[.]'||case event_kind when 'approved' then 'aprovar' when 'returned' then 'corrigir'
    when 'rejected' then 'reprovar' when 'direct_created' then 'material' end||'[.]v[1-9][0-9]{0,5}$'));
-- A RPC anterior permanece disponível a instâncias do consumidor ainda em rolagem.
create or replace function public.sgi_request_notice_templates()
returns table(event_kind text,template_id integer,template_version text)
language sql stable security definer set search_path='' as $$
  select t.event_kind,t.template_id,t.template_version from sgi.request_notice_templates t where t.event_kind<>'direct_created' order by t.event_kind
$$;
create function public.sgi_request_notice_templates_v2()
returns table(event_kind text,template_id integer,template_version text)
language sql stable security definer set search_path='' as $$
  select t.event_kind,t.template_id,t.template_version from sgi.request_notice_templates t order by t.event_kind
$$;

create function sgi.inbox_entries_v3(company uuid,recipient uuid,show_fleet boolean,show_requests boolean,may_correct boolean,show_material boolean)
returns table(id uuid,occurred_at timestamptz,read_at timestamptz,content jsonb) language sql stable security invoker set search_path='' as $$
  select * from sgi.inbox_entries_v2(company,recipient,show_fleet,show_requests,may_correct,true)
  union all
  select n.id,n.occurred_at,n.read_at,jsonb_build_object('source','material','protocol_id',e.shipment_snapshot->'protocol_id','creator_name',e.actor_name,'email_state',mail.state)
  from sgi.notifications n join sgi.deliveries d on (d.org_id,d.id)=(n.org_id,n.delivery_id)
  join sgi.request_events e on (e.org_id,e.id)=(d.org_id,d.request_event_id)
  join sgi.deliveries mail on (mail.org_id,mail.request_event_id,mail.request_recipient_id)=(d.org_id,e.id,recipient) and mail.request_channel='email'
  where show_material and e.event='direct_created' and (n.org_id,n.recipient_id)=(company,recipient)
    and d.request_recipient_id=recipient and d.request_channel='in_app' and e.actor_id<>recipient
    and recipient in ((e.shipment_snapshot#>>'{sender,id}')::uuid,(e.shipment_snapshot#>>'{recipient,id}')::uuid)
$$;


create function public.sgi_claim_request_notice_v2(mail_versions jsonb)
returns table(attempt_id uuid,delivery_id uuid,email text,event_kind text,creator_name text)
language plpgsql security definer set search_path='' as $$
declare msg record; d sgi.deliveries; business sgi.request_events; company sgi.companies; version text; logical_name text;
begin
  select msg_id,(message->>'job')::uuid as job into msg from pgmq.read('sgi_request_notices',60,1);
  if not found then return; end if;
  select c.* into company from sgi.companies c join sgi.deliveries j on j.org_id=c.id where j.id=msg.job for share of c;
  select * into d from sgi.deliveries where id=msg.job and request_event_id is not null for update;
  if d.state is distinct from 'pending' then perform pgmq.archive('sgi_request_notices',msg.msg_id); return; end if;
  if d.available_at>clock_timestamp() then return; end if;
  select * into strict business from sgi.request_events where (org_id,id)=(d.org_id,d.request_event_id);
  event_kind:=business.event;
  creator_name:=case when event_kind='direct_created' then business.actor_name end;
  logical_name:=case event_kind when 'direct_created' then 'aviso.material' when 'approved' then 'aviso.aprovar' when 'returned' then 'aviso.corrigir' when 'rejected' then 'aviso.reprovar' end;
  version:=mail_versions->>event_kind;
  if d.request_channel='email' then
    if version is null then return; end if;
    if logical_name is null or split_part(version,'.',1)||'.'||split_part(version,'.',2)<>logical_name or
       version !~ '^aviso[.][a-z]+[.]v[1-9][0-9]{0,5}$' then raise exception 'INVALID_INPUT'; end if;
  end if;
  perform pgmq.archive('sgi_request_notices',msg.msg_id);
  select lower(u.email) into email from sgi.accounts a
    join auth.users u on u.id=a.subject
    join sgi.requests r on (r.org_id,r.id)=(a.org_id,business.request_id)
    where (r.org_id,r.id)=(business.org_id,business.request_id) and a.id=d.request_recipient_id
      and company.status='active' and company.generation=d.generation and u.email_confirmed_at is not null
      and u.deleted_at is null and coalesce(u.banned_until,'-infinity')<=clock_timestamp()
      and exists(select from sgi.permission_sources(a.org_id,a.id) g
        where (event_kind<>'direct_created' and a.id=r.requester_id and g.permission='request.read' and g.scope in ('self','org'))
          or (event_kind='direct_created' and a.id<>business.actor_id and a.id in ((business.shipment_snapshot#>>'{sender,id}')::uuid,(business.shipment_snapshot#>>'{recipient,id}')::uuid)
             and g.permission='protocol.read' and g.scope in ('party','org')))
    for share of a;
  if email is null then update sgi.deliveries set state='ineligible' where id=d.id; return; end if;
  if d.request_channel='in_app' then
    insert into sgi.notifications(org_id,delivery_id,recipient_id,occurred_at)
      values(d.org_id,d.id,d.request_recipient_id,business.at);
    update sgi.deliveries set state='delivered' where id=d.id;
    return;
  end if;
  insert into sgi.fleet_delivery_attempts(org_id,delivery_id,recipient_id,destination,template_version)
    values(d.org_id,d.id,d.request_recipient_id,email,version) returning id into attempt_id;
  update sgi.deliveries set state='sending',attempts=attempts+1 where id=d.id;
  delivery_id:=d.id;
  return next;
end $$;

create or replace function public.sgi_claim_request_notice(mail_versions jsonb)
returns table(attempt_id uuid,delivery_id uuid,email text,event_kind text)
language plpgsql security definer set search_path='' as $$
declare msg record; d sgi.deliveries; business sgi.request_events; company sgi.companies; version text; logical_name text;
begin
  select msg_id,(message->>'job')::uuid as job into msg from pgmq.read('sgi_request_notices',60,1);
  if not found then return; end if;
  select c.* into company from sgi.companies c join sgi.deliveries j on j.org_id=c.id where j.id=msg.job for share of c;
  select * into d from sgi.deliveries where id=msg.job and request_event_id is not null for update;
  if d.state is distinct from 'pending' then perform pgmq.archive('sgi_request_notices',msg.msg_id); return; end if;
  if d.available_at>clock_timestamp() then return; end if;
  select * into strict business from sgi.request_events where (org_id,id)=(d.org_id,d.request_event_id);
  if business.event='direct_created' then return; end if;
  event_kind:=business.event;
  logical_name:=case event_kind when 'approved' then 'aviso.aprovar' when 'returned' then 'aviso.corrigir' when 'rejected' then 'aviso.reprovar' end;
  version:=mail_versions->>event_kind;
  if d.request_channel='email' then
    if version is null then return; end if;
    if logical_name is null or split_part(version,'.',1)||'.'||split_part(version,'.',2)<>logical_name or
       version !~ '^aviso[.][a-z]+[.]v[1-9][0-9]{0,5}$' then raise exception 'INVALID_INPUT'; end if;
  end if;
  perform pgmq.archive('sgi_request_notices',msg.msg_id);
  select lower(u.email) into email from sgi.accounts a
    join auth.users u on u.id=a.subject
    join sgi.requests r on (r.org_id,r.requester_id)=(a.org_id,a.id)
    where (r.org_id,r.id)=(business.org_id,business.request_id) and a.id=d.request_recipient_id
      and company.status='active' and company.generation=d.generation and u.email_confirmed_at is not null
      and u.deleted_at is null and coalesce(u.banned_until,'-infinity')<=clock_timestamp()
      and exists(select from sgi.permission_sources(a.org_id,a.id) g
        where g.permission='request.read' and g.scope in ('self','org'))
    for share of a;
  if email is null then update sgi.deliveries set state='ineligible' where id=d.id; return; end if;
  if d.request_channel='in_app' then
    insert into sgi.notifications(org_id,delivery_id,recipient_id,occurred_at)
      values(d.org_id,d.id,d.request_recipient_id,business.at);
    update sgi.deliveries set state='delivered' where id=d.id;
    return;
  end if;
  insert into sgi.fleet_delivery_attempts(org_id,delivery_id,recipient_id,destination,template_version)
    values(d.org_id,d.id,d.request_recipient_id,email,version) returning id into attempt_id;
  update sgi.deliveries set state='sending',attempts=attempts+1 where id=d.id;
  delivery_id:=d.id;
  return next;
end $$;

create function sgi.workspace_notifications_v3(provider uuid,person uuid,operation text,target uuid,page_size integer default 25)
returns jsonb language plpgsql security definer set search_path='' as $$
declare company uuid; recipient uuid; show_fleet boolean; show_requests boolean; may_correct boolean; show_material boolean;
  result jsonb; anchor_time timestamptz;
begin
  if operation is null or operation not in ('list','read') or (operation='read' and target is null)
    or page_size is null or page_size not between 1 and 101 then raise exception 'INVALID_INPUT'; end if;
  select sc.org_id into company from sgi.session_scope(provider,person) sc where sc.role in ('member','admin');
  if company is null then raise exception 'AUTH_REQUIRED'; end if;
  select s.account_id into strict recipient from sgi.sessions s join sgi.session_scope(provider,person) sc on sc.context=s.id;
  perform from sgi.groups where org_id=company and exclusive_lead for share;
  show_fleet:=recipient is not distinct from sgi.current_lead(company) and sgi.permission_allows(provider,person,'fleet.read',company);
  show_requests:= sgi.permission_allows(provider,person,'request.read',company,null,recipient);
  show_material:=sgi.permission_allows(provider,person,'protocol.read',company,null,null,recipient,recipient);
  if not (show_material or show_requests or show_fleet) then raise exception 'ACTION_FORBIDDEN'; end if;
  may_correct:=show_requests and sgi.permission_allows(provider,person,'request.create',company,null,recipient);
  if target is not null then
    select entry.occurred_at into anchor_time from sgi.inbox_entries_v3(company,recipient,show_fleet,show_requests,may_correct,show_material) entry
      where entry.id=target;
    if not found then raise exception 'NOT_FOUND'; end if;
    if operation='read' then
      update sgi.notifications set read_at=coalesce(read_at,clock_timestamp()) where org_id=company and recipient_id=recipient and id=target;
    end if;
  end if;
  select coalesce(jsonb_agg(entry.content ||
    jsonb_build_object('id',entry.id,'occurred_at',entry.occurred_at,'read_at',entry.read_at)
    order by entry.occurred_at desc,entry.id desc),'[]') into result
    from (select n.* from sgi.inbox_entries_v3(company,recipient,show_fleet,show_requests,may_correct,show_material) n
      where target is null or (operation='read' and n.id=target)
        or (operation='list' and (n.occurred_at,n.id)<(anchor_time,target))
      order by n.occurred_at desc,n.id desc limit page_size) entry;
  return case when operation='read' then result->0 else result end;
end $$;

revoke all on function sgi.enqueue_material_notice(),sgi.inbox_entries_v3(uuid,uuid,boolean,boolean,boolean,boolean),
  sgi.workspace_notifications_v3(uuid,uuid,text,uuid,integer),public.sgi_request_notice_templates_v2(), public.sgi_claim_request_notice_v2(jsonb)
  from public,anon,authenticated,service_role,sgi_auth_broker;
grant execute on function sgi.workspace_notifications_v3(uuid,uuid,text,uuid,integer) to sgi_auth_broker;
grant execute on function public.sgi_request_notice_templates_v2(),public.sgi_claim_request_notice_v2(jsonb) to service_role;
