-- A fila armazena somente IDs e modalidade. Nunca manter transação aberta durante I/O.
create function sgi.collect_file_expirations() returns void language plpgsql security invoker set search_path='' as $$
begin
  with due as (
    select id from sgi.files where state in ('reserved','pending','approved') and expires_at<=clock_timestamp()
     order by expires_at limit 100 for update skip locked
  ) update sgi.files f set state='expired' from due where f.id=due.id;
  insert into sgi.file_jobs(file_id,operation)
    select f.id,'purge' from sgi.files f where f.origin='upload' and f.parent_id is null
      and f.state in ('expired','cancelled','rejected') and f.preservation_reason is null and f.purged_at is null
      and not exists(select from sgi.file_jobs j where j.file_id=f.id and j.operation='purge')
    order by f.created_at limit 100 on conflict do nothing;
  delete from sgi.file_read_tickets where expires_at<=clock_timestamp();
end $$;

create function public.sgi_claim_file_job() returns jsonb
language plpgsql security definer set search_path='' as $$
declare j sgi.file_jobs; f sgi.files; new_lease uuid:=gen_random_uuid();
begin
  -- Arquivos e jobs seguem a mesma ordem de bloqueio no claim e no retorno.
  select x.* into f from sgi.files x where exists(
    select from sgi.file_jobs k where k.file_id=x.id and k.available_at<=clock_timestamp()
  ) order by (select min(k.available_at) from sgi.file_jobs k where k.file_id=x.id),x.id
    limit 1 for update of x skip locked;
  if not found then return null; end if;
  select * into j from sgi.file_jobs where file_id=f.id and available_at<=clock_timestamp()
    order by available_at limit 1 for update;
  if not found then return null; end if;
  if (j.operation='inspect' and (f.state<>'pending' or f.expires_at<=clock_timestamp()))
    or (j.operation='purge' and (f.origin<>'upload' or f.state not in ('cancelled','rejected','expired')
      or f.parent_id is not null or f.preservation_reason is not null or f.purged_at is not null))
    or (j.operation='purge_staging' and (f.state not in ('approved','linked') or f.preservation_reason is not null)) then
    delete from sgi.file_jobs where file_id=f.id and operation=j.operation;
    return null;
  end if;
  if j.operation='purge' then
    update sgi.files set purge_started_at=coalesce(purge_started_at,clock_timestamp()) where id=f.id;
  elsif j.operation='purge_staging' then
    -- Destina-se somente à cópia de staging. Uma guarda posterior preserva o original promovido.
    update sgi.files set staging_disposal_at=coalesce(staging_disposal_at,clock_timestamp()) where id=f.id;
  end if;
  update sgi.file_jobs set attempts=attempts+1,lease=new_lease,available_at=clock_timestamp()+interval '5 minutes'
    where file_id=f.id and operation=j.operation;
  return jsonb_build_object('id',f.id,'operation',j.operation,'lease',new_lease,'object_key',f.object_key,
    'approved_key',f.approved_key,'media_type',f.media_type,'size_bytes',f.size_bytes,'name',f.name,'digest',f.digest);
end $$;

create function public.sgi_finish_file_job(file_id uuid,lease_id uuid,outcome text,measured_digest text,measured_size bigint,error_code text)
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
  elsif j.operation='inspect' and outcome in ('clean','invalid','unsafe') then
    if outcome='clean' then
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
      values(f.org_id,f.reserved_by,'files.inspection',f.id,1,lease_id,jsonb_strip_nulls(jsonb_build_object('state',next_state,'code',failure)));
  else raise exception 'INVALID_INPUT';
  end if;
  delete from sgi.file_jobs where lease=lease_id;
  return true;
end $$;

create table sgi.file_capacity_setting (
  singleton boolean primary key default true check(singleton),
  capacity_bytes bigint check(capacity_bytes>0)
);
alter table sgi.file_capacity_setting enable row level security;
revoke all on sgi.file_capacity_setting from public,anon,authenticated,sgi_auth_broker;
insert into sgi.file_capacity_setting default values;

create function sgi.measure_file_inventory() returns void language sql security definer set search_path='' as $$
  with physical as materialized (
    select bucket_id,name,greatest(coalesce((metadata->>'size')::bigint,0),0) bytes from storage.objects
  ), attributed as (
    select f.org_id,
      case when f.origin='legacy' then 'migration_evidence' when f.purpose='vehicle_document' then 'vehicle_documents'
        when f.purpose='material_attachment' then 'materials_protocols' else 'maintenance_evidence' end category,
      sum(p.bytes) total_bytes,count(*) file_count
    from sgi.files f join physical p on
      (p.bucket_id=case when f.origin='legacy' then 'sgi-legacy-originals' else 'sgi-documents' end and p.name=f.approved_key)
      or (p.bucket_id='sgi-documents' and p.name=f.preview_key)
    where f.state='linked' group by 1,2
  ), totals as (
    select * from attributed union all select c.id,'vehicle_documents',0,0 from sgi.companies c
      where not exists(select from attributed a where a.org_id=c.id)
  ) select sgi.record_storage_usage(clock_timestamp(),coalesce((select sum(bytes)::bigint from physical),0),
    (select capacity_bytes from sgi.file_capacity_setting),(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from totals t))
$$;

create function sgi.wake_file_worker() returns void language plpgsql security definer set search_path='' as $$
declare endpoint text; secret text;
begin
  perform sgi.collect_file_expirations();
  if not exists(select from sgi.file_jobs where available_at<=clock_timestamp()) then return; end if;
  select decrypted_secret into endpoint from vault.decrypted_secrets where name='sgi_file_worker_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name='sgi_job_secret';
  if endpoint is not null and length(secret)>=32 then
    perform net.http_post(url:=endpoint,body:='{}',headers:=jsonb_build_object('Content-Type','application/json','x-sgi-job-secret',secret),timeout_milliseconds:=20000);
  end if;
end $$;
revoke all on function public.sgi_claim_file_job(),public.sgi_finish_file_job(uuid,uuid,text,text,bigint,text),
  sgi.collect_file_expirations(),sgi.wake_file_worker(),sgi.measure_file_inventory()
  from public,anon,authenticated,sgi_auth_broker;
grant execute on function public.sgi_claim_file_job(),public.sgi_finish_file_job(uuid,uuid,text,text,bigint,text) to service_role;
select cron.schedule('sgi-file-jobs','* * * * *','select sgi.wake_file_worker()');
select cron.schedule('sgi-file-inventory','*/15 * * * *','select sgi.measure_file_inventory()');
