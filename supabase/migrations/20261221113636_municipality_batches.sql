-- Manifesto nacional e cópia das linhas de cada publicação, inclusive a de F06.
create table sgi.municipality_batches (
  version text primary key check (version ~ '^IBGE-[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  source_uri text not null,
  source_digest text not null check (source_digest ~ '^[0-9a-f]{64}$'),
  records_digest text not null check (records_digest ~ '^[0-9a-f]{64}$'),
  official_count integer not null check (official_count > 0),
  published_at timestamptz not null default clock_timestamp()
);
create table sgi.municipality_batch_rows (
  version text not null references sgi.municipality_batches,
  code text not null check (code ~ '^[0-9]{7}$'),
  name text not null check (btrim(name) <> '' and name !~ '[[:cntrl:]]'),
  uf text not null,
  primary key (version, code)
);
alter table sgi.municipality_batches enable row level security;
alter table sgi.municipality_batch_rows enable row level security;
revoke all on sgi.municipality_batches, sgi.municipality_batch_rows from public,anon,authenticated,sgi_auth_broker;
alter table sgi.municipalities add column updated_at timestamptz not null default now();

create function sgi.publish_municipality_batch(
  batch_version text, raw_digest text, projection_digest text, expected_count integer, entries jsonb
) returns void language plpgsql security invoker set search_path='' as $$
declare
  previous sgi.municipality_batches;
  actual_digest text;
  found_ufs integer;
  states jsonb := '{"11":"RO","12":"AC","13":"AM","14":"RR","15":"PA","16":"AP","17":"TO","21":"MA","22":"PI","23":"CE","24":"RN","25":"PB","26":"PE","27":"AL","28":"SE","29":"BA","31":"MG","32":"ES","33":"RJ","35":"SP","41":"PR","42":"SC","43":"RS","50":"MS","51":"MT","52":"GO","53":"DF"}';
begin
  lock table sgi.municipality_batches in share row exclusive mode;
  if batch_version is null or batch_version !~ '^IBGE-[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     or raw_digest is null or raw_digest !~ '^[0-9a-f]{64}$'
     or jsonb_typeof(entries) is distinct from 'array' then raise exception 'INVALID_BATCH'; end if;
  if jsonb_array_length(entries) is distinct from expected_count or expected_count < 1
    then raise exception 'INVALID_BATCH_COUNT'; end if;
  if exists (select from jsonb_to_recordset(entries) as r(code text,name text,uf text)
    where r.code is null or r.code !~ '^[0-9]{7}$' or r.name is null or btrim(r.name)=''
      or r.name ~ '[[:cntrl:]]' or r.uf is null or r.uf is distinct from states->>left(r.code,2))
    then raise exception 'INVALID_BATCH_ROW'; end if;
  select encode(sha256(convert_to(string_agg(r.code||chr(9)||r.name||chr(9)||r.uf,chr(10)
      order by r.code collate "C"),'UTF8')),'hex'), count(distinct r.uf)
    into actual_digest,found_ufs from jsonb_to_recordset(entries) as r(code text,name text,uf text);
  if actual_digest is distinct from projection_digest or found_ufs <> 27 then raise exception 'INVALID_BATCH_CONTENT'; end if;
  select * into previous from sgi.municipality_batches where version=batch_version;
  if found then
    if (previous.source_digest,previous.records_digest,previous.official_count)
      is distinct from (raw_digest,projection_digest,expected_count) then raise exception 'BATCH_VERSION_CONFLICT'; end if;
    return;
  end if;
  if exists(select from sgi.municipality_batches where version collate "C" > batch_version collate "C")
    then raise exception 'STALE_BATCH'; end if;
  insert into sgi.municipality_batches(version,source_uri,source_digest,records_digest,official_count)
    values(batch_version,'https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome',
      raw_digest,projection_digest,expected_count);
  insert into sgi.municipality_batch_rows(version,code,name,uf)
    select batch_version,r.code,r.name,r.uf from jsonb_to_recordset(entries) as r(code text,name text,uf text);
  insert into sgi.municipalities(ibge_code,name,uf,source_version,is_active)
    select code,name,uf,version,true from sgi.municipality_batch_rows where version=batch_version
    on conflict(ibge_code) do update set name=excluded.name,uf=excluded.uf,source_version=excluded.source_version,
      is_active=true,updated_at=now();
  update sgi.municipalities m set is_active=false,updated_at=now(),source_version=batch_version
    where m.is_active and not exists(select from sgi.municipality_batch_rows r
      where (r.version,r.code)=(batch_version,m.ibge_code));
end $$;
revoke all on function sgi.publish_municipality_batch(text,text,text,integer,jsonb) from public,anon,authenticated,sgi_auth_broker;

do $$ begin
  if exists(select from sgi.municipalities where source_version <> 'IBGE-2026-12-20' or not is_active)
    then raise exception 'VERIFY_EXISTING_BATCH'; end if;
end $$;

-- O digest da projeção fixa o conteúdo do lote histórico versionado no repositório.
select sgi.publish_municipality_batch('IBGE-2026-12-20',
  '9300fe82e0d7677a4ddfe408b5f995647b38d3ea81c014b81e6b434fc81a434e',
  '141c95a48a8fa3e76b3b8c699b0f0f5267a06fc6c7276e5e1bf1e767002e179c',
  count(*)::integer, jsonb_agg(jsonb_build_object('code',ibge_code,'name',name,'uf',uf)))
  from sgi.municipalities where is_active and source_version='IBGE-2026-12-20';

-- A matriz de F06 e as unidades empresariais usam a mesma trava da publicação.
create function sgi.guard_unit_municipality() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.city is null or (tg_op='UPDATE' and old.city is not distinct from new.city) then return new; end if;
  perform from sgi.municipalities m where m.ibge_code=new.city and m.is_active for share;
  if not found then raise exception 'VALIDATION_FAILED' using detail='city'; end if;
  return new;
end $$;
revoke all on function sgi.guard_unit_municipality() from public,anon,authenticated,sgi_auth_broker;
create trigger unit_active_municipality before insert or update of city on sgi.units
  for each row execute function sgi.guard_unit_municipality();
