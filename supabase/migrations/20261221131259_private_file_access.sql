-- Cada produtor substitui este resolvedor por sua consulta ao registro real sob trava.
-- Até existir o pai, só a reserva de veículo em rascunho é habilitada.
create function sgi.file_parent_scope(company uuid,kind text,parent uuid)
returns table(unit_id uuid, owner_account uuid, sender_account uuid, recipient_account uuid, writable boolean)
language sql security invoker set search_path='' as $$
  select null::uuid,null::uuid,null::uuid,null::uuid,false where false
$$;

create function sgi.authorize_file(provider uuid,person uuid,company uuid,kind text,parent uuid,writing boolean)
returns uuid language plpgsql security invoker set search_path='' as $$
declare account uuid; facts record; capability text; permission text;
begin
  case kind
    when 'vehicle_document' then capability:='vehicle_registry'; permission:=case when writing then 'fleet.write' else 'fleet.read' end;
    when 'material_attachment' then capability:='logistics'; permission:=case when writing then 'request.create' else 'request.read' end;
    when 'maintenance_evidence' then capability:='maintenance'; permission:=case when writing then 'service.write' else 'service.read' end;
    else raise exception 'INVALID_INPUT';
  end case;
  if sgi.require_session_capability(provider,person,capability) is distinct from company then raise exception 'NOT_FOUND'; end if;
  select s.account_id into strict account from sgi.sessions s join sgi.session_scope(provider,person) sc on sc.context=s.id;
  if parent is null then
    if not writing or kind<>'vehicle_document' then raise exception 'ACTION_FORBIDDEN'; end if;
    if sgi.permission_allows(provider,person,permission,company,null,account) then return account; end if;
  else
    select * into facts from sgi.file_parent_scope(company,kind,parent);
    if not found then raise exception 'NOT_FOUND'; end if;
    if (not writing or facts.writable) and sgi.permission_allows(provider,person,permission,company,
      facts.unit_id,facts.owner_account,facts.sender_account,facts.recipient_account) then return account; end if;
    if kind='material_attachment' and not writing and sgi.permission_allows(provider,person,'protocol.read',company,
      facts.unit_id,null,facts.sender_account,facts.recipient_account) then return account; end if;
  end if;
  if writing then raise exception 'ACTION_FORBIDDEN'; end if;
  raise exception 'NOT_FOUND';
end $$;

create function sgi.file_command(provider uuid,actor uuid,op text,target uuid,input jsonb,command_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  company uuid; account uuid; f sgi.files; previous_state text; purpose_code text;
  parent uuid; result jsonb; receipt sgi.command_receipts; fingerprint bytea;
  read_token text; preview boolean; existing boolean; amount bigint;
begin
  if op is null or op not in ('reserve','complete','cancel','content') or jsonb_typeof(input) is distinct from 'object'
    or ((op='reserve')<>(target is null)) or ((op='content')<>(command_key is null)) then raise exception 'INVALID_INPUT'; end if;
  select sc.org_id,s.account_id into company,account from sgi.session_scope(provider,actor) sc
    join sgi.sessions s on sc.context=s.id join sgi.companies c on c.id=sc.org_id
    where sc.role in ('member','admin') for share of c;
  if not found then raise exception 'AUTH_REQUIRED'; end if;
  if op='reserve' then
    if input-array['purpose','parent_ref','name','media_type','size_bytes','ticket_digest','draft_handle_digest']<>'{}'::jsonb
      or not(input ?& array['purpose','name','media_type','size_bytes','ticket_digest','draft_handle_digest'])
      or input->>'name' is null or length(input->>'name') not between 1 and 255 or input->>'name' ~ '[[:cntrl:]/]'
      or strpos(input->>'name',chr(92))>0 then raise exception 'INVALID_INPUT'; end if;
    purpose_code:=input->>'purpose'; parent:=(input->>'parent_ref')::uuid;
    perform sgi.authorize_file(provider,actor,company,purpose_code,parent,true);
    amount:=(input->>'size_bytes')::bigint;
    if amount>10000000 then raise exception 'FILE_TOO_LARGE'; end if;
    if amount is null or amount<=0 then raise exception 'INVALID_INPUT'; end if;
    if not coalesce(case input->>'media_type' when 'application/pdf' then lower(input->>'name') like '%.pdf'
      when 'image/png' then lower(input->>'name') like '%.png' when 'image/jpeg' then lower(input->>'name') ~ '\.jpe?g$'
      else false end,false) then raise exception 'FILE_TYPE_REJECTED'; end if;
  else
    select * into f from sgi.files where id=target and org_id=company for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    if op='content' then
      if input-array['variant']<>'{}'::jsonb or coalesce(input->>'variant','') not in ('preview','original') then raise exception 'INVALID_INPUT'; end if;
      preview:=input->>'variant'='preview';
      if f.state<>'linked' or (preview and f.preview_key is null) then raise exception 'NOT_FOUND'; end if;
      perform sgi.authorize_file(provider,actor,company,f.purpose,f.parent_id,false);
      read_token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
      insert into sgi.file_read_tickets values(sha256(convert_to(read_token,'UTF8')),f.id,provider,actor,input->>'variant',clock_timestamp()+interval '30 seconds');
      return jsonb_build_object('bucket',case when not preview and f.origin='legacy' then 'sgi-legacy-originals' else 'sgi-documents' end,
        'object_key',case when preview then f.preview_key else f.approved_key end,'name',f.name,'read_ticket',read_token,
        'media_type',case when preview then f.preview_type else f.media_type end,'size_bytes',case when preview then f.preview_size else f.size_bytes end);
    end if;
    if input<>'{}'::jsonb then raise exception 'INVALID_INPUT'; end if;
    if f.reserved_by is distinct from account then raise exception 'NOT_FOUND'; end if;
    perform sgi.authorize_file(provider,actor,company,f.purpose,coalesce(f.parent_id,f.requested_parent),true);
  end if;
  fingerprint:=sha256(convert_to(jsonb_build_array(target,input)::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(account::text||op||command_key::text,0));
  select r.* into receipt from sgi.command_receipts r where (r.org_id,r.actor_id,r.operation,r.command_key)=
    (company,account,'files.'||op,file_command.command_key);
  existing:=found;
  if existing then
    if fingerprint<>receipt.input_digest then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    if op='reserve' then
      select * into strict f from sgi.files where id=(receipt.result->>'id')::uuid and org_id=company for update;
      if f.expires_at<=clock_timestamp() or f.state<>'reserved' or f.provider_session<>provider then raise exception 'STATE_CONFLICT'; end if;
      return receipt.result;
    end if;
  end if;
  if op='reserve' then
    insert into sgi.files(org_id,purpose,reserved_by,reserved_subject,provider_session,name,media_type,size_bytes,ticket_digest,
      draft_handle_digest,requested_parent,expires_at)
      values(company,purpose_code,account,actor,provider,input->>'name',input->>'media_type',amount,input->>'ticket_digest',
        input->>'draft_handle_digest',parent,statement_timestamp()+interval '24 hours') returning * into f;
    result:=jsonb_build_object('id',f.id,'state',f.state,'expires_at',f.expires_at);
  else
    previous_state:=f.state;
    if f.state<>'linked' and f.expires_at<=clock_timestamp() then raise exception 'STATE_CONFLICT'; end if;
    if op='cancel' and f.state in ('reserved','pending','approved') then
      update sgi.files set state='cancelled' where id=f.id returning * into f;
    elsif op='cancel' and f.state<>'cancelled' then raise exception 'STATE_CONFLICT';
    elsif op='complete' and f.state='reserved' then
      if not exists(select from storage.objects o where o.bucket_id='sgi-staging' and o.name=f.object_key) then raise exception 'STATE_CONFLICT'; end if;
      update sgi.files set state='pending' where id=f.id returning * into f;
      insert into sgi.file_jobs(file_id,operation) values(f.id,'inspect') on conflict do nothing;
    elsif op='complete' and f.state in ('cancelled','expired') then raise exception 'STATE_CONFLICT';
    end if;
    result:=jsonb_strip_nulls(jsonb_build_object('id',f.id,'state',f.state,'error_code',f.error_code));
  end if;
  if previous_state is distinct from f.state then
    insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
    values(company,account,'files.'||op,f.id,1,command_key,jsonb_build_object('state',f.state));
  end if;
  if not existing then insert into sgi.command_receipts(org_id,actor_id,operation,command_key,input_digest,result)
    values(company,account,'files.'||op,command_key,fingerprint,result); end if;
  return result;
end $$;

create function sgi.bind_reserved_file(provider uuid,person uuid,file_id uuid,kind text,parent uuid,handle_digest text,command_key uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare f sgi.files; company uuid; account uuid;
begin
  if parent is null or command_key is null then raise exception 'INVALID_INPUT'; end if;
  select sc.org_id into company from sgi.session_scope(provider,person) sc join sgi.companies c on c.id=sc.org_id for share of c;
  account:=sgi.authorize_file(provider,person,company,kind,parent,true);
  select * into f from sgi.files where org_id=company and id=file_id for update;
  if not found or f.reserved_by is distinct from account or f.purpose is distinct from kind or f.origin<>'upload'
    or f.draft_handle_digest is distinct from handle_digest then raise exception 'NOT_FOUND'; end if;
  if f.requested_parent is not null and f.requested_parent<>parent then raise exception 'STATE_CONFLICT'; end if;
  if f.state='linked' and f.parent_id=parent then return f.id; end if;
  if f.state<>'approved' or f.expires_at<=clock_timestamp() then raise exception 'STATE_CONFLICT'; end if;
  update sgi.files set state='linked',parent_id=parent where id=f.id;
  insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
    values(company,account,'files.bind',f.id,1,command_key,jsonb_build_object('parent_id',parent,'purpose',kind));
  return f.id;
end $$;

create function sgi.file_transfer_session(file_id uuid,ticket_digest text) returns jsonb
language sql security definer set search_path='' as $$
  select jsonb_build_object('handle_digest',s.handle_digest,'context',s.id)
  from sgi.files f join sgi.sessions s on (s.provider_session_id,s.subject)=(f.provider_session,f.reserved_subject)
  join lateral sgi.session_scope(f.provider_session,f.reserved_subject) sc on sc.context=s.id and sc.org_id=f.org_id
  where f.id=file_id and f.ticket_digest=file_transfer_session.ticket_digest and f.reserved_by=s.account_id
    and f.state='reserved' and f.expires_at>clock_timestamp()
$$;

create function sgi.file_transfer(provider uuid,actor uuid,file_id uuid,ticket_digest text,op text,location text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare f sgi.files;
begin
  select * into f from sgi.files where id=file_id and provider_session=provider and reserved_subject=actor
    and files.ticket_digest=file_transfer.ticket_digest for update;
  if not found or f.state<>'reserved' or f.expires_at<=clock_timestamp() then raise exception 'NOT_FOUND'; end if;
  if f.reserved_by is distinct from sgi.authorize_file(provider,actor,f.org_id,f.purpose,f.requested_parent,true)
    then raise exception 'NOT_FOUND'; end if;
  if op='remember' and length(location) between 1 and 4096 then
    update sgi.files set transfer_location=coalesce(transfer_location,location) where id=file_id returning * into f;
  elsif op is distinct from 'get' then raise exception 'INVALID_INPUT'; end if;
  return jsonb_build_object('object_key',f.object_key,'media_type',f.media_type,'size_bytes',f.size_bytes,'location',f.transfer_location);
end $$;

create function sgi.file_storage_allowed(bucket text,key text,writing boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare provider uuid:=(auth.jwt()->>'session_id')::uuid; person uuid:=auth.uid(); f sgi.files;
begin
  if writing then
    select * into f from sgi.files where object_key=key and bucket='sgi-staging' and state='reserved'
      and expires_at>clock_timestamp() and (provider_session,reserved_subject)=(provider,person);
    if not found then return false; end if;
    return f.reserved_by=sgi.authorize_file(provider,person,f.org_id,f.purpose,f.requested_parent,true);
  end if;
  if not storage.allow_only_operation('object.get_authenticated') then return false; end if;
  select o.* into f from sgi.file_read_tickets t join sgi.files o on o.id=t.file_id
    where t.ticket_digest=sha256(convert_to(current_setting('request.headers',true)::jsonb->>'x-sgi-file-read','UTF8'))
      and (t.provider_session,t.subject)=(provider,person) and t.expires_at>clock_timestamp() and o.state='linked'
      and (case when t.variant='preview' then 'sgi-documents' when o.origin='legacy' then 'sgi-legacy-originals' else 'sgi-documents' end)=bucket
      and (case when t.variant='preview' then o.preview_key else o.approved_key end)=key;
  if not found then return false; end if;
  perform sgi.authorize_file(provider,person,f.org_id,f.purpose,f.parent_id,false);
  return true;
exception when raise_exception or invalid_text_representation then return false;
end $$;
revoke all on function sgi.file_parent_scope(uuid,text,uuid),sgi.authorize_file(uuid,uuid,uuid,text,uuid,boolean),
  sgi.file_command(uuid,uuid,text,uuid,jsonb,uuid),sgi.bind_reserved_file(uuid,uuid,uuid,text,uuid,text,uuid),
  sgi.file_transfer_session(uuid,text),sgi.file_transfer(uuid,uuid,uuid,text,text,text),
  sgi.file_storage_allowed(text,text,boolean) from public,anon,authenticated,sgi_auth_broker;
grant execute on function sgi.file_command(uuid,uuid,text,uuid,jsonb,uuid),sgi.file_transfer_session(uuid,text),
  sgi.file_transfer(uuid,uuid,uuid,text,text,text) to sgi_auth_broker;
grant execute on function sgi.file_storage_allowed(text,text,boolean) to authenticated;
create policy sgi_file_stage_insert on storage.objects for insert to authenticated
  with check(bucket_id='sgi-staging' and sgi.file_storage_allowed(bucket_id,name,true));
create policy sgi_file_protected_read on storage.objects for select to authenticated
  using(bucket_id in ('sgi-documents','sgi-legacy-originals') and sgi.file_storage_allowed(bucket_id,name,false));
