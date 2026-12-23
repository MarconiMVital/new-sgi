-- O pai privado do anexo identifica seu vínculo exato no envio. Uma mudança para Pessoas encerra esse envio:
-- seus arquivos e revisões persistem, sem conceder acesso às partes de um envio posterior.
alter table sgi.requests drop constraint requests_kind_check,
  add check(kind in ('people','materials','mixed')),
  add column requires_v5 boolean not null default false;

create table sgi.shipments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, request_id uuid not null, active boolean not null default true,
  sender_id uuid not null, recipient_id uuid not null,
  transport_need text not null check(btrim(transport_need)<>''),
  shipment_notes text, unique(org_id,id),
  foreign key(org_id,request_id) references sgi.requests(org_id,id),
  foreign key(org_id,sender_id) references sgi.accounts(org_id,id),
  foreign key(org_id,recipient_id) references sgi.accounts(org_id,id)
);
create unique index shipment_current on sgi.shipments(org_id,request_id) where active;
create table sgi.shipment_items (
  org_id uuid not null, shipment_id uuid not null, ordinal int not null check(ordinal>0),
  description text not null check(btrim(description)<>''), quantity int not null check(quantity>0),
  primary key(org_id,shipment_id,ordinal),
  foreign key(org_id,shipment_id) references sgi.shipments(org_id,id)
);
create table sgi.shipment_attachments (
  id uuid primary key default gen_random_uuid(), active boolean not null default true,
  org_id uuid not null, shipment_id uuid not null, file_id uuid not null unique,
  unique(org_id,shipment_id,file_id),
  foreign key(org_id,shipment_id) references sgi.shipments(org_id,id),
  foreign key(org_id,file_id) references sgi.files(org_id,id)
);
create table sgi.protocols (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, shipment_id uuid not null unique, revision bigint not null,
  issued_at timestamptz not null default clock_timestamp(), creator_id uuid not null,
  generation bigint not null, snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
  document_id uuid unique,
  foreign key(org_id,shipment_id) references sgi.shipments(org_id,id),
  foreign key(org_id,creator_id) references sgi.accounts(org_id,id)
);
alter table sgi.shipments enable row level security;
alter table sgi.shipment_items enable row level security;
alter table sgi.shipment_attachments enable row level security;
alter table sgi.protocols enable row level security;
revoke all on sgi.shipments,sgi.shipment_items,sgi.shipment_attachments,sgi.protocols from public,anon,authenticated,service_role,sgi_auth_broker;

create function sgi.shipment_snapshot(company uuid,target uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('sender',jsonb_build_object('id',s.sender_id,'name',se.name),
    'recipient',jsonb_build_object('id',s.recipient_id,'name',re.name),
    'transport_need',s.transport_need,'shipment_notes',s.shipment_notes,'protocol_id',p.id,
    'items',(select jsonb_agg(jsonb_build_object('description',i.description,'quantity',i.quantity) order by ordinal)
      from sgi.shipment_items i where (i.org_id,i.shipment_id)=(s.org_id,s.id)),
    'attachments',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'name',f.name) order by f.created_at,f.id)
      from sgi.shipment_attachments a join sgi.files f on (f.org_id,f.id)=(a.org_id,a.file_id)
      where (a.org_id,a.shipment_id)=(s.org_id,s.id) and a.active and f.state='linked' and f.parent_id=a.id),'[]'))
  from sgi.shipments s join sgi.accounts a on (a.org_id,a.id)=(s.org_id,s.sender_id)
  join sgi.employees se on (se.org_id,se.id)=(a.org_id,a.employee_id)
  join sgi.accounts b on (b.org_id,b.id)=(s.org_id,s.recipient_id)
  join sgi.employees re on (re.org_id,re.id)=(b.org_id,b.employee_id)
  left join sgi.protocols p on (p.org_id,p.shipment_id)=(s.org_id,s.id)
  where (s.org_id,s.request_id)=(company,target) and s.active
$$;

create or replace function sgi.file_parent_scope(company uuid,kind text,parent uuid)
returns table(unit_id uuid,owner_account uuid,sender_account uuid,recipient_account uuid,writable boolean)
language plpgsql security invoker set search_path='' as $$
begin
  if kind='vehicle_document' then
    return query select v.unit_id,null::uuid,null::uuid,null::uuid,v.deleted_at is null from sgi.vehicles v
      where (v.org_id,v.id)=(company,parent) for share of v;
  elsif kind='material_attachment' then
    return query select r.unit_id,r.requester_id,case when p.id is not null and a.active then s.sender_id end,
      case when p.id is not null and a.active then s.recipient_id end,s.active and p.id is null and (r.state='pending' or r.creation_mode='direct') and not exists(
        select from sgi.request_events e where (e.org_id,e.request_id,e.revision)=(r.org_id,r.id,r.revision))
      from sgi.shipment_attachments a join sgi.shipments s on (s.org_id,s.id)=(a.org_id,a.shipment_id)
      join sgi.requests r on (r.org_id,r.id)=(s.org_id,s.request_id)
      left join sgi.protocols p on (p.org_id,p.shipment_id)=(s.org_id,s.id)
      where (a.org_id,a.id)=(company,parent) for share of a,s,r;
  end if;
end $$;

create function sgi.shipment_save(provider uuid,person uuid,company uuid,actor uuid,target uuid,body jsonb,direct boolean,command_key uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare item jsonb; attachment jsonb; shipment uuid; sender uuid; recipient uuid; account_count int; link_id uuid;
begin
  if jsonb_typeof(body) is distinct from 'object' or body-array['transport_need','items','recipient_account_id','sender_account_id','shipment_notes','attachments']<>'{}'
    or jsonb_typeof(body->'transport_need') is distinct from 'string' or btrim(body->>'transport_need')=''
    or jsonb_typeof(body->'items') is distinct from 'array' or jsonb_array_length(body->'items')=0
    or jsonb_typeof(coalesce(body->'attachments','[]'))<>'array'
    or (body->>'shipment_notes' is not null and jsonb_typeof(body->'shipment_notes')<>'string')
    or (not direct and body?'sender_account_id') then raise exception 'VALIDATION_FAILED'; end if;
  sender:=coalesce((body->>'sender_account_id')::uuid,actor);
  recipient:=(body->>'recipient_account_id')::uuid;
  select count(*) into account_count from (select a.id from sgi.accounts a
    where a.org_id=company and a.id in (sender,recipient) and a.state='active' and a.login_enabled and a.verified_at is not null
    order by a.id for share) eligible;
  if recipient is null or account_count<>(case when sender=recipient then 1 else 2 end) then raise exception 'NOT_FOUND'; end if;
  insert into sgi.shipments(org_id,request_id,sender_id,recipient_id,transport_need,shipment_notes)
    values(company,target,sender,recipient,btrim(body->>'transport_need'),nullif(btrim(body->>'shipment_notes'),''))
    on conflict(org_id,request_id) where active do update set sender_id=excluded.sender_id,recipient_id=excluded.recipient_id,
      transport_need=excluded.transport_need,shipment_notes=excluded.shipment_notes returning id into shipment;
  delete from sgi.shipment_items i where (i.org_id,i.shipment_id)=(company,shipment);
  for item in select value from jsonb_array_elements(body->'items') loop
    if jsonb_typeof(item)<>'object' or item-array['description','quantity']<>'{}'
      or jsonb_typeof(item->'description') is distinct from 'string' or btrim(item->>'description')=''
      or jsonb_typeof(item->'quantity') is distinct from 'number' or item->>'quantity' !~ '^[1-9][0-9]*$' then
      raise exception 'VALIDATION_FAILED'; end if;
  end loop;
  insert into sgi.shipment_items select company,shipment,n,btrim(i->>'description'),(i->>'quantity')::int
    from jsonb_array_elements(body->'items') with ordinality t(i,n);
  update sgi.shipment_attachments a set active=false where (a.org_id,a.shipment_id)=(company,shipment) and a.active
    and not exists(select from jsonb_array_elements(coalesce(body->'attachments','[]')) x where (x->>'file_id')::uuid=a.file_id);
  for attachment in select value from jsonb_array_elements(coalesce(body->'attachments','[]')) order by value->>'file_id' loop
    if jsonb_typeof(attachment)<>'object' or attachment-array['file_id','draft_handle_digest']<>'{}' or attachment->>'file_id' is null then
      raise exception 'VALIDATION_FAILED'; end if;
    update sgi.shipment_attachments a set active=true where (a.org_id,a.shipment_id,a.file_id)=(company,shipment,(attachment->>'file_id')::uuid);
    if found then continue; end if;
    if coalesce(attachment->>'draft_handle_digest','') !~ '^[a-f0-9]{64}$' then raise exception 'NOT_FOUND'; end if;
    insert into sgi.shipment_attachments(org_id,shipment_id,file_id) values(company,shipment,(attachment->>'file_id')::uuid) returning id into link_id;
    perform sgi.bind_reserved_file(provider,person,(attachment->>'file_id')::uuid,'material_attachment',link_id,attachment->>'draft_handle_digest',command_key);
  end loop;
end $$;
revoke all on function sgi.shipment_snapshot(uuid,uuid),sgi.shipment_save(uuid,uuid,uuid,uuid,uuid,jsonb,boolean,uuid)
  from public,anon,authenticated,service_role,sgi_auth_broker;
