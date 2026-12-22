create or replace function sgi.file_storage_allowed(bucket text,key text,writing boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare provider uuid:=(auth.jwt()->>'session_id')::uuid; person uuid:=auth.uid(); f sgi.files;
begin
  if writing then
    select * into f from sgi.files where object_key=key and bucket='sgi-staging' and state='reserved'
      and expires_at>clock_timestamp() and (provider_session,reserved_subject)=(provider,person);
    if not found then return false; end if;
    return f.reserved_by=sgi.authorize_file(provider,person,f.org_id,f.purpose,f.requested_parent,true);
  end if;
  -- O Storage pode consultar os metadados autenticados antes de entregar os bytes.
  -- As duas etapas exigem o mesmo bilhete, o mesmo objeto e a mesma sessão.
  if not storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info']) then return false; end if;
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
