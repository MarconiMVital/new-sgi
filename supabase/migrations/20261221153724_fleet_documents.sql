create table sgi.vehicle_documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, vehicle_id uuid not null, document_id uuid not null, file_id uuid not null unique,
  kind text not null check(kind in ('crlv','other')),
  name text not null check(length(btrim(name)) between 1 and 160),
  reference_year int check(reference_year between 1000 and 9999),
  version int not null check(version>0), actor_id uuid not null, actor_name text not null,
  created_at timestamptz not null default clock_timestamp(),
  unique(org_id,vehicle_id,document_id,version),
  foreign key(org_id,vehicle_id) references sgi.vehicles(org_id,id),
  foreign key(org_id,file_id) references sgi.files(org_id,id),
  foreign key(org_id,actor_id) references sgi.accounts(org_id,id),
  check(kind<>'crlv' or reference_year is not null)
);
alter table sgi.vehicle_documents enable row level security;
revoke all on sgi.vehicle_documents from public,anon,authenticated,sgi_auth_broker,service_role;

-- Abertura, vínculo e transferência consultam a mesma unidade protegida pelo lock.
create or replace function sgi.file_parent_scope(company uuid,kind text,parent uuid)
returns table(unit_id uuid,owner_account uuid,sender_account uuid,recipient_account uuid,writable boolean)
language sql security invoker set search_path='' as $$
  select v.unit_id,null::uuid,null::uuid,null::uuid,v.deleted_at is null from sgi.vehicles v
  where $2='vehicle_document' and (v.org_id,v.id)=($1,$3) for share of v
$$;

create function sgi.fleet_documents(company uuid,vehicle uuid) returns jsonb language sql stable
security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(d)-'org_id'-'vehicle_id'-'actor_id' order by d.created_at desc,d.version desc),'[]') from sgi.vehicle_documents d
 join sgi.files f on (f.org_id,f.id)=(d.org_id,d.file_id) and f.state='linked' and f.parent_id=d.vehicle_id
 where (d.org_id,d.vehicle_id)=($1,$2)
$$;

create function sgi.fleet_add_document(provider uuid, person uuid, company uuid, vehicle uuid, account uuid, input jsonb, command_key uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  series uuid:=(input->>'document_id')::uuid;
  previous sgi.vehicle_documents;
  doc_kind text:=input->>'kind';
  attachment uuid:=(input->>'file_id')::uuid;
  inserted uuid;
begin
  if jsonb_typeof(input) is distinct from 'object' or
    input-array['document_id','kind','name','reference_year','file_id','draft_handle_digest']<>'{}' or
    not(input ?& array['kind','name','file_id','draft_handle_digest']) or
    doc_kind is null or doc_kind not in ('crlv','other') or
    length(btrim(coalesce(input->>'name',''))) not between 1 and 160 or
    (doc_kind='crlv' and input->>'reference_year' is null) or
    (input->>'reference_year' is not null and input->>'reference_year' !~ '^[1-9][0-9]{3}$') or
    coalesce(input->>'draft_handle_digest','') !~ '^[a-f0-9]{64}$' or attachment is null then
    raise exception 'VALIDATION_FAILED';
  end if;
  if series is null then
    series:=gen_random_uuid();
  else
    select d.* into previous from sgi.vehicle_documents d where (d.org_id,d.vehicle_id,d.document_id)=(company,vehicle,series)
      order by d.version desc limit 1;
    if not found then raise exception 'NOT_FOUND'; end if;
    if doc_kind<>previous.kind then raise exception 'VALIDATION_FAILED'; end if;
  end if;
  perform sgi.bind_reserved_file(provider,person,attachment,'vehicle_document',vehicle,input->>'draft_handle_digest',command_key);
  if exists(select from sgi.vehicle_documents d where d.file_id=attachment) then raise exception 'STATE_CONFLICT'; end if;
  insert into sgi.vehicle_documents(org_id,vehicle_id,document_id,file_id,kind,name,reference_year,version,actor_id,actor_name)
  select company,vehicle,series,attachment,doc_kind,btrim(input->>'name'),(input->>'reference_year')::int,
    coalesce(previous.version,0)+1,account,e.name
  from sgi.accounts a join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
  where (a.org_id,a.id)=(company,account) returning id into strict inserted;
  return inserted;
end $$;
revoke all on function sgi.fleet_documents(uuid,uuid),sgi.fleet_add_document(uuid,uuid,uuid,uuid,uuid,jsonb,uuid)
  from public,anon,authenticated,sgi_auth_broker,service_role;
-- Liberar o despacho somente após instalar cada auxiliar usado no comando.
grant execute on function sgi.fleet_command(uuid,uuid,text,uuid,jsonb,uuid) to sgi_auth_broker;
