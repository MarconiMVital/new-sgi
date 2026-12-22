-- O resolvedor pertence ao produtor: os campos de parte provêm exclusivamente do envio
-- identificado por parent. Um passageiro do pedido nunca entra em sender_account/recipient_account.
comment on function sgi.file_parent_scope(uuid,text,uuid) is
'Resolver sob trava o pai exato, a unidade atual, autor e partes do envio específico. Sem produtor, não retornar linha.';

create function sgi.file_inspection_allowed(f sgi.files)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if f.origin<>'upload' or f.state<>'pending' or f.expires_at<=clock_timestamp() then return false; end if;
  return f.reserved_by=sgi.authorize_file(f.provider_session,f.reserved_subject,f.org_id,f.purpose,f.requested_parent,true);
exception when raise_exception or no_data_found then return false;
end $$;

create function public.sgi_file_job_authorized(file_id uuid,lease_id uuid) returns boolean
language sql security definer set search_path='' as $$
  select exists(select from sgi.files f join sgi.file_jobs j on j.file_id=f.id
    where f.id=$1 and j.lease=$2 and j.available_at>clock_timestamp() and j.operation='inspect' and sgi.file_inspection_allowed(f))
$$;

-- O claim passa pelo mesmo teste que a Edge repete imediatamente antes de transmitir os bytes.
alter function public.sgi_claim_file_job() set schema sgi;
alter function public.sgi_finish_file_job(uuid,uuid,text,text,bigint,text) set schema sgi;
revoke all on function sgi.sgi_claim_file_job(),sgi.sgi_finish_file_job(uuid,uuid,text,text,bigint,text) from service_role;
create function public.sgi_claim_file_job() returns jsonb
language plpgsql security definer set search_path='' as $$
declare job jsonb;
begin
  job:=sgi.sgi_claim_file_job();
  if job->>'operation'='inspect' and not public.sgi_file_job_authorized((job->>'id')::uuid,(job->>'lease')::uuid) then
    perform sgi.sgi_finish_file_job((job->>'id')::uuid,(job->>'lease')::uuid,'retry',null,null,null);
    return null;
  end if;
  return job;
end $$;
create function public.sgi_finish_file_job(file_id uuid,lease_id uuid,outcome text,measured_digest text,measured_size bigint,error_code text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if outcome in ('clean','unsafe','invalid') and not public.sgi_file_job_authorized(file_id,lease_id) then
    perform sgi.sgi_finish_file_job(file_id,lease_id,'retry',null,null,null);
    return false;
  end if;
  return sgi.sgi_finish_file_job(file_id,lease_id,outcome,measured_digest,measured_size,error_code);
end $$;

-- Uma operação externa já em voo pode persistir tarde no mesmo destino. O cron
-- concilia só as duas chaves imutáveis do arquivo descartado, inclusive após reinício.
create function sgi.reconcile_late_file_objects() returns void language sql security invoker set search_path='' as $$
  with late as (
    select f.id from sgi.files f where f.origin='upload' and f.state in ('expired','rejected','cancelled')
      and f.parent_id is null and f.preservation_reason is null and f.purged_at is not null and exists (
        select from storage.objects o where (o.bucket_id='sgi-staging' and o.name=f.object_key)
          or (o.bucket_id='sgi-documents' and o.name=f.approved_key))
    order by f.purged_at limit 100 for update skip locked
  ) update sgi.files f set purged_at=null from late where f.id=late.id
$$;
revoke all on function sgi.file_inspection_allowed(sgi.files),public.sgi_file_job_authorized(uuid,uuid),
  public.sgi_claim_file_job(),public.sgi_finish_file_job(uuid,uuid,text,text,bigint,text),sgi.reconcile_late_file_objects()
  from public,anon,authenticated,sgi_auth_broker;
grant execute on function public.sgi_file_job_authorized(uuid,uuid),public.sgi_claim_file_job(),
  public.sgi_finish_file_job(uuid,uuid,text,text,bigint,text) to service_role;
select cron.schedule('sgi-file-jobs','* * * * *','select sgi.reconcile_late_file_objects(); select sgi.wake_file_worker()');
