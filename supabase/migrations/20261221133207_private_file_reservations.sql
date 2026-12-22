-- A reserva identifica um único original imutável. Somente o vínculo definitivo libera a leitura.
create table sgi.files (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references sgi.companies,
  purpose text not null check (purpose in ('vehicle_document','material_attachment','maintenance_evidence')),
  origin text not null default 'upload' check (origin in ('upload','legacy')),
  provenance text,
  name text not null check (length(name) between 1 and 255),
  media_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  digest text check (digest ~ '^[a-f0-9]{64}$'),
  object_key text not null unique default gen_random_uuid()::text,
  approved_key text not null unique default gen_random_uuid()::text,
  preview_key text unique,
  preview_size bigint check (preview_size > 0),
  preview_type text,
  reserved_by uuid,
  provider_session uuid,
  reserved_subject uuid,
  ticket_digest text unique,
  draft_handle_digest text,
  requested_parent uuid,
  parent_id uuid,
  created_at timestamptz not null default statement_timestamp(),
  expires_at timestamptz,
  state text not null default 'reserved' check(state in
    ('reserved','pending','approved','linked','rejected','cancelled','expired')),
  error_code text check(error_code in ('FILE_TOO_LARGE','FILE_TYPE_REJECTED','FILE_UNSAFE','STATE_CONFLICT')),
  inspected_at timestamptz,
  transfer_location text,
  preservation_reason text,
  purge_started_at timestamptz,
  purged_at timestamptz,
  staging_disposal_at timestamptz,
  unique(org_id,id),
  foreign key(org_id,reserved_by) references sgi.accounts(org_id,id),
  check (origin<>'upload' or (reserved_by is not null and reserved_subject is not null and provider_session is not null
    and ticket_digest is not null and ticket_digest ~ '^[a-f0-9]{64}$'
    and draft_handle_digest is not null and draft_handle_digest ~ '^[a-f0-9]{64}$'
    and expires_at is not null and expires_at=created_at+interval '24 hours'
    and size_bytes <= 10000000 and media_type in ('application/pdf','image/png','image/jpeg'))),
  check (origin<>'legacy' or (provenance is not null and digest is not null and state='linked')),
  check ((state='linked')=(parent_id is not null)),
  check (state not in ('approved','linked') or (digest is not null and (origin='legacy' or inspected_at is not null))),
  check ((preview_key is null)=(preview_size is null) and (preview_size is null)=(preview_type is null)),
  check (purge_started_at is null or (origin='upload' and state in ('expired','cancelled','rejected') and preservation_reason is null))
);
create index files_expiry on sgi.files(expires_at) where origin='upload' and state in ('reserved','pending','approved');
create index files_owner on sgi.files(org_id,purpose,parent_id) where state='linked';

create table sgi.file_read_tickets (
  ticket_digest bytea primary key,
  file_id uuid not null references sgi.files,
  provider_session uuid not null,
  subject uuid not null,
  variant text not null check (variant in ('original','preview')),
  expires_at timestamptz not null
);
create index file_read_ticket_expiry on sgi.file_read_tickets(expires_at);

-- A referência histórica sem bytes jamais se torna um arquivo disponível.
create table sgi.file_recovery_exceptions (
  org_id uuid not null references sgi.companies,
  source_ref text not null,
  reason text not null,
  recorded_at timestamptz not null default now(),
  recovered_file_id uuid,
  primary key(org_id,source_ref),
  foreign key(org_id,recovered_file_id) references sgi.files(org_id,id)
);
create table sgi.file_jobs (
  file_id uuid not null references sgi.files,
  operation text not null check(operation in ('inspect','purge','purge_staging')),
  attempts integer not null default 0,
  available_at timestamptz not null default clock_timestamp(),
  lease uuid,
  primary key(file_id,operation)
);
create index file_jobs_due on sgi.file_jobs(available_at);
alter table sgi.files enable row level security;
alter table sgi.file_read_tickets enable row level security;
alter table sgi.file_recovery_exceptions enable row level security;
alter table sgi.file_jobs enable row level security;
revoke all on sgi.files,sgi.file_read_tickets,sgi.file_recovery_exceptions,sgi.file_jobs
  from public,anon,authenticated,sgi_auth_broker;

insert into storage.buckets(id,name,public)
values ('sgi-legacy-originals','sgi-legacy-originals',false) on conflict (id) do nothing;
do $$begin
  if not exists(select from storage.buckets where id='sgi-legacy-originals' and not public)
    then raise exception 'O acervo histórico requer bucket privado'; end if;
end$$;
