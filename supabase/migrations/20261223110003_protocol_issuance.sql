-- A lista emprega o mesmo recorte de elegibilidade usado ao salvar o envio.
create function sgi.request_shipment_parties(provider uuid,person uuid,input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare company uuid; actor uuid; unit uuid; result jsonb; cursor_id uuid:=(input->>'after')::uuid;
begin
  company:=sgi.require_session_capability(provider,person,'logistics');
  select a.id,e.unit_id into strict actor,unit from sgi.sessions s join sgi.session_scope(provider,person) sc on sc.context=s.id
    join sgi.accounts a on (a.org_id,a.id)=(s.org_id,s.account_id) join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    where a.org_id=company;
  if not sgi.permission_allows(provider,person,'request.create',company,unit,actor) then raise exception 'ACTION_FORBIDDEN'; end if;
  if jsonb_typeof(input) is distinct from 'object' or input-array['q','after','limit']<>'{}'
    or coalesce((input->>'limit')::int,26) not between 1 and 101 then raise exception 'INVALID_INPUT'; end if;
  with eligible as materialized (
    select a.id,e.name from sgi.accounts a join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    where a.org_id=company and a.state='active' and a.login_enabled and a.verified_at is not null
      and strpos(lower(e.name),lower(coalesce(input->>'q','')))>0
  ), page as (
    select e.* from eligible e where cursor_id is null or (e.name,e.id)>(select p.name,p.id from eligible p where p.id=cursor_id)
      order by e.name,e.id limit coalesce((input->>'limit')::int,26)
  ) select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(p) order by p.name,p.id),'[]'),'total',(select count(*) from eligible))
    into result from page p;
  return result;
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_INPUT';
end $$;

create table sgi.protocol_render_jobs (
  protocol_id uuid primary key references sgi.protocols,
  lease uuid, attempts integer not null default 0 check(attempts between 0 and 6),
  available_at timestamptz not null default clock_timestamp()
);
alter table sgi.protocol_render_jobs enable row level security;
revoke all on sgi.protocol_render_jobs from public,anon,authenticated,sgi_auth_broker,service_role;
alter table sgi.protocols add column document_sha256 text check(document_sha256 ~ '^[a-f0-9]{64}$'),
  add check((document_id is null)=(document_sha256 is null));

create function sgi.freeze_shipment() returns trigger language plpgsql security invoker set search_path='' as $$
declare r sgi.requests; shipment sgi.shipments; protocol uuid:=gen_random_uuid(); frozen jsonb;
begin
  select * into strict r from sgi.requests where (org_id,id)=(new.org_id,new.request_id);
  new.request_kind:=r.kind;
  if r.kind='people' then return new; end if;
  select * into strict shipment from sgi.shipments s where (s.org_id,s.request_id)=(r.org_id,r.id) and s.active;
  new.shipment_snapshot:=sgi.shipment_snapshot(r.org_id,r.id);
  if new.event in ('approved','direct_created') then
    -- A decisão também exige que as partes ainda sejam elegíveis.
    perform from sgi.accounts a where a.org_id=r.org_id and a.id in (shipment.sender_id,shipment.recipient_id) order by a.id for share;
    if exists(select from sgi.accounts a where a.org_id=r.org_id and a.id in (shipment.sender_id,shipment.recipient_id)
      and (a.state<>'active' or not a.login_enabled or a.verified_at is null)) then raise exception 'STATE_CONFLICT'; end if;
    new.shipment_snapshot:=jsonb_set(new.shipment_snapshot,'{protocol_id}',to_jsonb(protocol));
    frozen:=jsonb_build_object('id',protocol,'revision',new.revision,'issued_at',new.at,'created_by_name',new.snapshot->>'created_by_name',
      'creation_mode',r.creation_mode,'origin',new.snapshot->>'origin_label','destination',new.snapshot->>'destination_label',
      'departure_date',r.departure_date,'shipment',new.shipment_snapshot);
    insert into sgi.protocols(id,org_id,shipment_id,revision,issued_at,creator_id,generation,snapshot)
      select protocol,r.org_id,shipment.id,new.revision,new.at,r.created_by,c.generation,frozen from sgi.companies c where c.id=r.org_id;
    insert into sgi.protocol_render_jobs(protocol_id) values(protocol);
  end if;
  return new;
end $$;
create trigger freeze_shipment before insert on sgi.request_events for each row execute function sgi.freeze_shipment();

create function sgi.protocol_render_allowed(target uuid) returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select from sgi.protocols p join sgi.companies c on c.id=p.org_id and c.status='active' and c.generation=p.generation
    join sgi.shipments s on (s.org_id,s.id)=(p.org_id,p.shipment_id) and s.active
    join sgi.requests r on (r.org_id,r.id)=(s.org_id,s.request_id) and r.state='approved' and r.revision>=p.revision
    join sgi.activations a on a.org_id=p.org_id and a.enabled join sgi.capabilities cap on cap.id=a.capability_id and cap.code='logistics'
    where p.id=target and p.document_id is null)
$$;
create function public.sgi_claim_protocol_render() returns jsonb language plpgsql security definer set search_path='' as $$
declare job sgi.protocol_render_jobs; p sgi.protocols;
begin
  select j.* into job from sgi.protocol_render_jobs j where j.available_at<=clock_timestamp() and j.attempts<6
    and sgi.protocol_render_allowed(j.protocol_id) order by j.available_at,j.protocol_id limit 1 for update skip locked;
  if not found then return null; end if;
  update sgi.protocol_render_jobs set lease=gen_random_uuid(),attempts=attempts+1,
    available_at=clock_timestamp()+make_interval(secs=>least(900,60*(1<<attempts))) where protocol_id=job.protocol_id returning * into job;
  select * into strict p from sgi.protocols where id=job.protocol_id;
  return jsonb_build_object('lease',job.lease,'snapshot',p.snapshot);
end $$;
create function public.sgi_protocol_render_authorized(target uuid,lease_id uuid) returns boolean language sql security definer set search_path='' as $$
  select sgi.protocol_render_allowed(target) and exists(select from sgi.protocol_render_jobs j
    where (j.protocol_id,j.lease)=(target,lease_id) and j.available_at>clock_timestamp())
$$;
create function public.sgi_finish_protocol_render(target uuid,lease_id uuid,digest text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform from sgi.protocol_render_jobs j where (j.protocol_id,j.lease)=(target,lease_id) for update;
  if not found or digest is null or digest !~ '^[a-f0-9]{64}$' then return false; end if;
  perform from sgi.companies c join sgi.protocols p on p.org_id=c.id where p.id=target for share of c;
  if not public.sgi_protocol_render_authorized(target,lease_id) or not exists(select from storage.objects o
    where (o.bucket_id,o.name)=('sgi-documents','protocols/'||target::text||'.pdf')) then return false; end if;
  update sgi.protocols set document_id=target,document_sha256=digest where id=target and document_id is null;
  if not found then return false; end if;
  delete from sgi.protocol_render_jobs where protocol_id=target;
  return true;
end $$;

-- Reutiliza o segredo e o endpoint já configurados para o consumidor logístico.
create function sgi.wake_protocol_worker() returns void language plpgsql security definer set search_path='' as $$
declare endpoint text; secret text;
begin
  if not exists(select from sgi.protocol_render_jobs j where j.available_at<=now() and j.attempts<6 and sgi.protocol_render_allowed(j.protocol_id)) then return; end if;
  select decrypted_secret into endpoint from vault.decrypted_secrets where name='sgi_request_worker_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name='sgi_job_secret';
  if endpoint in ('https://voiwimgnyneiakdcksot.supabase.co/functions/v1/request-notifications','http://kong:8000/functions/v1/request-notifications',
    'http://supabase_kong_new-sgi:8000/functions/v1/request-notifications') and length(secret)>=32 then
    perform net.http_post(url:=endpoint||'?job=protocol',body:='{}',headers:=jsonb_build_object('Content-Type','application/json','x-sgi-job-secret',secret),
      timeout_milliseconds:=20000);
  end if;
end $$;
select cron.schedule('sgi-render-protocols','30 seconds','select sgi.wake_protocol_worker()');
revoke all on function sgi.request_shipment_parties(uuid,uuid,jsonb),sgi.freeze_shipment(),sgi.protocol_render_allowed(uuid),
  public.sgi_claim_protocol_render(),public.sgi_protocol_render_authorized(uuid,uuid),public.sgi_finish_protocol_render(uuid,uuid,text),sgi.wake_protocol_worker()
  from public,anon,authenticated,sgi_auth_broker,service_role;
grant execute on function sgi.request_shipment_parties(uuid,uuid,jsonb) to sgi_auth_broker;
grant execute on function public.sgi_claim_protocol_render(),public.sgi_protocol_render_authorized(uuid,uuid),public.sgi_finish_protocol_render(uuid,uuid,text) to service_role;
