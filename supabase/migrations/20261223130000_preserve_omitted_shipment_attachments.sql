-- Omitir os anexos mantém a seleção vigente. Uma lista vazia explícita retira todos da nova revisão.
create or replace function sgi.shipment_save(provider uuid,person uuid,company uuid,actor uuid,target uuid,body jsonb,direct boolean,command_key uuid)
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
  if not (body ? 'attachments') then return; end if;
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
