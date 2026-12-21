create or replace function sgi.sgi_finish_file_job(file_id uuid,lease_id uuid,outcome text,measured_digest text,measured_size bigint,error_code text)
returns boolean language plpgsql security definer set search_path='' as $$
declare f sgi.files; j sgi.file_jobs; next_state text; failure text;
begin
  select * into f from sgi.files where id=file_id for update;
  select * into j from sgi.file_jobs where file_jobs.file_id=sgi_finish_file_job.file_id and lease=lease_id for update;
  if not found or j.available_at<=clock_timestamp() then return false; end if;
  if j.operation='inspect' and (f.state<>'pending' or f.expires_at<=clock_timestamp()) then
    delete from sgi.file_jobs where lease=lease_id;
    return false;
  end if;
  if j.operation='inspect' and measured_digest is not null and measured_digest !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_INPUT'; end if;
  if j.operation='inspect' and f.digest is not null and measured_digest is not null and f.digest<>measured_digest then
    outcome:='invalid'; error_code:='STATE_CONFLICT';
  end if;
  -- O worker atual confirma conteúdo validado. Conservar a conclusão de operações
  -- da versão anterior que ainda detenham um lease válido durante a publicação.
  if outcome='validated' and j.operation='inspect' and not sgi.file_inspection_allowed(f) then
    perform sgi.sgi_finish_file_job(file_id,lease_id,'retry',null,null,null);
    return false;
  end if;
  if outcome='retry' then
    if j.operation='inspect' then
      update sgi.files set digest=coalesce(digest,measured_digest) where id=f.id;
    end if;
    -- Ao esgotar o lote de tentativas a reserva continua fechada até expirar. Falhas de
    -- descarte ficam registradas para retomada explícita pelo operador.
    update sgi.file_jobs set lease=null,available_at=case when attempts>=12 then 'infinity'::timestamptz
      when j.operation='inspect' and attempts=11 then greatest(clock_timestamp()+interval '1 second',f.expires_at-interval '30 seconds')
      when j.operation='inspect' then clock_timestamp()+greatest(interval '1 second',least(
        (array[1,5,15,30,60,120,180,240,360,480])[attempts]*interval '1 minute',
        (f.expires_at-clock_timestamp())/(12-attempts)::double precision))
      else clock_timestamp()+least(attempts*interval '1 minute', interval '60 minutes') end where lease=lease_id;
    return true;
  end if;
  if j.operation='purge' and outcome='purged' then
    update sgi.files set purged_at=clock_timestamp(),transfer_location=null where id=f.id;
  elsif j.operation='purge_staging' and outcome='staging_purged' then
    update sgi.files set transfer_location=null where id=f.id;
  elsif j.operation='inspect' and outcome in ('validated','clean','invalid','unsafe') then
    if outcome in ('validated','clean') then
      if measured_size is distinct from f.size_bytes or measured_digest is null then raise exception 'INVALID_INPUT'; end if;
      if not exists(select from storage.objects o where o.bucket_id='sgi-documents' and o.name=f.approved_key
        and (o.metadata->>'size')::bigint=measured_size) then raise exception 'STATE_CONFLICT'; end if;
      next_state:='approved';
      insert into sgi.file_jobs(file_id,operation) values(f.id,'purge_staging') on conflict do nothing;
    else
      next_state:='rejected';
      failure:=case when outcome='unsafe' then 'FILE_UNSAFE' else error_code end;
      if failure is null or failure not in ('FILE_UNSAFE','FILE_TYPE_REJECTED','FILE_TOO_LARGE','STATE_CONFLICT') then raise exception 'INVALID_INPUT'; end if;
    end if;
    update sgi.files set state=next_state,digest=coalesce(digest,measured_digest),inspected_at=clock_timestamp(),error_code=failure where id=f.id;
    insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
      values(f.org_id,f.reserved_by,'files.inspection',f.id,1,lease_id,jsonb_strip_nulls(jsonb_build_object(
        'state',next_state,'code',failure,'validation_method',case when outcome='validated' then 'content' end)));
  else raise exception 'INVALID_INPUT';
  end if;
  delete from sgi.file_jobs where lease=lease_id;
  return true;
end $$;

alter table sgi.file_inspection_resumptions drop constraint file_inspection_resumptions_reason_check,
  add constraint file_inspection_resumptions_reason_check check(reason in ('scanner_restored','storage_restored','content_validation_enabled'));

create or replace function sgi.retry_file_inspection(target uuid,reason text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare f sgi.files;
begin
  if reason is null or reason not in ('scanner_restored','storage_restored','content_validation_enabled') then raise exception 'INVALID_INPUT'; end if;
  select * into f from sgi.files where id=target for update;
  if not found or f.state<>'pending' or f.expires_at<=clock_timestamp() or f.preservation_reason is not null
    or not sgi.file_inspection_allowed(f) then return false; end if;
  update sgi.file_jobs set attempts=0,available_at=clock_timestamp()
    where file_id=f.id and operation='inspect' and lease is null and attempts>0;
  if not found then return false; end if;
  insert into sgi.file_inspection_resumptions(file_id,reason) values(target,reason);
  return true;
end $$;

-- Retomar uma vez as reservas ainda elegíveis que aguardavam outra tentativa.
-- O helper privado relê o estado, a validade, a guarda, a sessão e o lease.
select count(*) filter (where sgi.retry_file_inspection(j.file_id,'content_validation_enabled'))
from sgi.file_jobs j join sgi.files f on f.id=j.file_id
where j.operation='inspect' and j.attempts>0 and j.lease is null and f.state='pending'
  and f.origin='upload' and f.expires_at>clock_timestamp() and f.preservation_reason is null;
