-- Uma prévia fora do orçamento do decodificador ou com tentativas esgotadas
-- conserva o job terminal para consultas autorizadas e preserva o original.
create or replace function sgi.request_file_preview(provider uuid,person uuid,file_id uuid) returns text
language plpgsql security invoker set search_path='' as $$
declare f sgi.files; company uuid;
begin
  select c.id into company from sgi.session_scope(provider,person) sc join sgi.companies c on c.id=sc.org_id for share of c;
  select * into f from sgi.files where id=file_id and org_id=company for update;
  if not found or f.state<>'linked' or f.origin<>'upload' or f.media_type not in ('image/png','image/jpeg') then raise exception 'NOT_FOUND'; end if;
  perform sgi.authorize_file(provider,person,company,f.purpose,f.parent_id,false);
  if f.preview_key is not null then return 'ready'; end if;
  insert into sgi.file_jobs(file_id,operation,requester_session,requester_subject)
    values(f.id,'preview',provider,person) on conflict on constraint file_jobs_pkey do nothing;
  if exists(select from sgi.file_jobs q where q.file_id=f.id and q.operation='preview'
      and q.lease is null and q.available_at='infinity') then return 'unavailable'; end if;
  return 'pending';
end $$;

create or replace function public.sgi_claim_file_job() returns jsonb
language plpgsql security definer set search_path='' as $$
declare job jsonb; preview text;
begin
  job:=sgi.sgi_claim_file_job();
  if job is null then return null; end if;
  if job->>'operation' in ('inspect','preview') and not public.sgi_file_job_authorized((job->>'id')::uuid,(job->>'lease')::uuid) then
    if job->>'operation'='preview' then
      -- A solicitação do leitor perdeu a autorização. Outro leitor válido pode pedir novamente.
      delete from sgi.file_jobs where lease=(job->>'lease')::uuid;
    else
      perform sgi.sgi_finish_file_job((job->>'id')::uuid,(job->>'lease')::uuid,'retry',null,null,null);
    end if;
    return null;
  end if;
  -- A tentativa anterior pode ter perdido o processo inteiro e nunca chegado ao finish.
  if job->>'operation'='preview' and exists(select from sgi.file_jobs j
      where j.file_id=(job->>'id')::uuid and j.lease=(job->>'lease')::uuid and j.attempts>12) then
    perform sgi.sgi_finish_file_job((job->>'id')::uuid,(job->>'lease')::uuid,'retry',null,null,null);
    return null;
  end if;
  select f.preview_destination into strict preview from sgi.files f where f.id=(job->>'id')::uuid;
  return job||jsonb_build_object('preview_key',preview);
end $$;

create or replace function public.sgi_finish_file_job(file_id uuid,lease_id uuid,outcome text,measured_digest text,measured_size bigint,error_code text)
returns boolean language plpgsql security definer set search_path='' as $$
declare f sgi.files; j sgi.file_jobs;
begin
  if outcome in ('preview_ready','preview_unavailable') then
    select * into f from sgi.files where id=file_id for update;
    select * into j from sgi.file_jobs q where q.file_id=$1 and q.lease=$2 and q.operation='preview' for update;
    if not found or not public.sgi_file_job_authorized(file_id,lease_id)
      or measured_digest is null or f.digest is distinct from measured_digest then return false; end if;
    if outcome='preview_unavailable' then
      update sgi.file_jobs set lease=null,available_at='infinity' where lease=lease_id;
      return true;
    end if;
    if measured_size is null or measured_size not between 1 and 10000000
      or not exists(select from storage.objects o where o.bucket_id='sgi-documents' and o.name=f.preview_destination
        and (o.metadata->>'size')::bigint=measured_size and o.metadata->>'mimetype'='image/png') then return false; end if;
    update sgi.files set preview_key=preview_destination,preview_size=measured_size,preview_type='image/png' where id=f.id;
    delete from sgi.file_jobs where lease=lease_id;
    return true;
  end if;
  if outcome in ('clean','unsafe','invalid') and not public.sgi_file_job_authorized(file_id,lease_id) then
    perform sgi.sgi_finish_file_job(file_id,lease_id,'retry',null,null,null);
    return false;
  end if;
  return sgi.sgi_finish_file_job(file_id,lease_id,outcome,measured_digest,measured_size,error_code);
end $$;
