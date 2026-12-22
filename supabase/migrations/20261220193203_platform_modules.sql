-- F06: o catálogo é global. Somente a contratação pertence à empresa.
create table sgi.capabilities (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z][a-z0-9_]*$'),
  label text not null check (btrim(label) <> ''),
  level smallint,
  parent_id uuid references sgi.capabilities,
  check ((parent_id is null and level is not null and level in (1, 2))
      or (parent_id is not null and level is null)),
  check (parent_id <> id)
);
create index capabilities_parent on sgi.capabilities(parent_id) where parent_id is not null;

create table sgi.capability_dependencies (
  capability_id uuid not null references sgi.capabilities,
  required_id uuid not null references sgi.capabilities,
  primary key (capability_id, required_id),
  check (capability_id <> required_id)
);
create index capability_dependents on sgi.capability_dependencies(required_id, capability_id);

create table sgi.activations (
  org_id uuid not null references sgi.companies,
  capability_id uuid not null references sgi.capabilities,
  enabled boolean not null,
  primary key (org_id, capability_id)
);
create index activations_capability on sgi.activations(capability_id);
alter table sgi.capabilities enable row level security;
alter table sgi.capability_dependencies enable row level security;
alter table sgi.activations enable row level security;
revoke all on sgi.capabilities, sgi.capability_dependencies, sgi.activations
  from public, anon, authenticated, sgi_auth_broker;

create view sgi.capability_edges with (security_invoker=true) as
  select id as capability_id, parent_id as required_id from sgi.capabilities where parent_id is not null
  union all
  select capability_id, required_id from sgi.capability_dependencies;
revoke all on sgi.capability_edges from public, anon, authenticated, sgi_auth_broker;

create function sgi.check_capability_graph() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select from sgi.capabilities child join sgi.capabilities parent on parent.id=child.parent_id
             where parent.parent_id is not null)
     or exists (select from sgi.capability_edges group by capability_id, required_id having count(*) > 1)
     or exists (
       with recursive paths(first_id, next_id) as (
         select capability_id, required_id from sgi.capability_edges
         union
         select p.first_id, e.required_id from paths p join sgi.capability_edges e on e.capability_id=p.next_id
       ) select from paths where first_id=next_id
     ) then raise exception 'INVALID_CAPABILITY_GRAPH'; end if;
  return null;
end $$;
create trigger validate_capabilities after insert or update on sgi.capabilities
  for each statement execute function sgi.check_capability_graph();
create trigger validate_capability_dependencies after insert or update on sgi.capability_dependencies
  for each statement execute function sgi.check_capability_graph();

insert into sgi.capabilities(code, label, level) values
  ('vehicle_registry', 'Registro Veicular', 1),
  ('hr', 'RH', 1),
  ('finance', 'Financeiro', 1),
  ('maintenance', 'Manutenção Veicular', 2),
  ('logistics', 'Gestão de Solicitações de Logística', 2),
  ('allocation', 'Rateio', 2);
insert into sgi.capabilities(code, label, parent_id)
  select s.code, s.label, p.id from (values
    ('employee_directory', 'Cadastro de Colaboradores', 'hr'),
    ('logistics_expenses', 'Controle de Gastos de Logística', 'finance')
  ) s(code, label, parent_code) join sgi.capabilities p on p.code=s.parent_code;
insert into sgi.capability_dependencies(capability_id, required_id)
  select c.id, r.id from (values
    ('maintenance','vehicle_registry'), ('allocation','vehicle_registry'), ('allocation','finance'),
    ('logistics','vehicle_registry'), ('logistics','employee_directory'), ('logistics','logistics_expenses')
  ) d(capability, required)
  join sgi.capabilities c on c.code=d.capability join sgi.capabilities r on r.code=d.required;

create function sgi.enabled_capability_codes(company uuid) returns text[]
language sql stable security invoker set search_path = '' as $$
  select coalesce(array_agg(c.code order by c.code), '{}'::text[])
  from sgi.activations a join sgi.capabilities c on c.id=a.capability_id
  where a.org_id=company and a.enabled
$$;

-- Uma única leitura do agregado associa o conjunto à revisão correspondente.
create function sgi.platform_modules(provider uuid, actor uuid, target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
begin
  perform sgi.require_platform(provider, actor);
  select jsonb_build_object('id', t.id, 'revision', t.revision, 'capability_codes', sgi.enabled_capability_codes(t.id),
      'capabilities', (select jsonb_agg(jsonb_build_object(
          'code', c.code, 'label', c.label, 'level', c.level, 'parent_code', p.code,
          'requires', array(select r.code from sgi.capability_edges e join sgi.capabilities r on r.id=e.required_id
                            where e.capability_id=c.id order by r.code)
        ) order by c.code) from sgi.capabilities c left join sgi.capabilities p on p.id=c.parent_id))
    into result from sgi.companies t where t.id=target;
  if not found then raise exception 'NOT_FOUND'; end if;
  return result;
end $$;

-- O produtor fornece uma projeção privada (org_id) de obrigações realmente abertas.
-- As seis projeções pertencem às SPECS 12, 13, 14, 15, 16 e 24, respectivamente.
-- A prestação registrada com sobra a devolver não faz parte de module_open_settlements.
create function sgi.module_work_status(company uuid, category text) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  source_name text;
  has_work boolean;
begin
  source_name := case category
    when 'request' then 'module_open_requests'
    when 'trip' then 'module_open_trips'
    when 'receipt' then 'module_open_receipts'
    when 'decision' then 'module_open_decisions'
    when 'settlement' then 'module_open_settlements'
    when 'revision' then 'module_open_revisions'
  end;
  if source_name is null or to_regclass(format('sgi.%I', source_name)) is null then
    return 'unavailable';
  end if;
  execute format('select exists(select from sgi.%I where org_id=$1)', source_name) into has_work using company;
  return case when has_work then 'blocked' else 'clear' end;
exception when others then
  -- A origem pode estar indisponível ou ser incompatível mesmo existindo no catálogo.
  return 'unavailable';
end $$;

create function sgi.set_platform_modules(provider uuid, actor uuid, target uuid, payload jsonb, command_key uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  previous_codes text[];
  selected_codes text[];
  raw_count int;
  current_revision integer;
  input_revision numeric;
  fingerprint bytea;
  receipt sgi.platform_receipts;
  result jsonb;
  conflicts jsonb;
  blocked jsonb := '[]';
  unavailable boolean := false;
  obligation record;
begin
  perform sgi.require_platform(provider, actor);
  if target is null or command_key is null or jsonb_typeof(payload) is distinct from 'object'
     or (payload - array['revision','capability_codes']) <> '{}'::jsonb then raise exception 'INVALID_INPUT'; end if;
  if jsonb_typeof(payload->'revision') is distinct from 'number'
     or jsonb_typeof(payload->'capability_codes') is distinct from 'array' then raise exception 'VALIDATION_FAILED'; end if;
  input_revision := (payload->>'revision')::numeric;
  if input_revision <> trunc(input_revision) or input_revision not between 0 and 9007199254740991
     or exists (select from jsonb_array_elements(payload->'capability_codes') entry
                where jsonb_typeof(entry) <> 'string') then raise exception 'VALIDATION_FAILED'; end if;

  select coalesce(array_agg(distinct code order by code), '{}'::text[]), count(*)
    into selected_codes, raw_count from jsonb_array_elements_text(payload->'capability_codes') entry(code);
  if cardinality(selected_codes) <> raw_count
     or exists (select from unnest(selected_codes) s(code)
                where not exists (select from sgi.capabilities c where c.code=s.code))
    then raise exception 'VALIDATION_FAILED'; end if;

  fingerprint := sha256(convert_to(jsonb_build_array(target, trunc(input_revision), selected_codes)::text, 'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(actor::text || 'modules' || command_key::text, 0));
  select * into receipt from sgi.platform_receipts r
    where r.platform_actor=actor and r.operation='modules' and r.command_key=set_platform_modules.command_key;
  if found then
    if receipt.input_digest <> fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return receipt.result;
  end if;

  select t.revision into current_revision from sgi.companies t where t.id=target for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if current_revision <> input_revision then raise exception 'STALE_REVISION'; end if;

  select jsonb_agg(jsonb_build_object('path', c.code, 'code', r.code) order by c.code, r.code)
    into conflicts from sgi.capability_edges e
    join sgi.capabilities c on c.id=e.capability_id join sgi.capabilities r on r.id=e.required_id
    where c.code=any(selected_codes) and not r.code=any(selected_codes);
  if conflicts is not null then raise exception 'DEPENDENCY_REQUIRED' using detail=conflicts::text; end if;

  previous_codes := sgi.enabled_capability_codes(target);
  -- Só a perda da função que permite concluir o trabalho exige consultar o produtor.
  for obligation in
    select s.code, s.category from (values
      ('logistics', 'request'), ('logistics', 'trip'), ('logistics', 'receipt'),
      ('logistics_expenses', 'decision'), ('logistics_expenses', 'settlement'), ('allocation', 'revision')
    ) s(code,category) where s.code=any(previous_codes) and not s.code=any(selected_codes)
  loop
    case sgi.module_work_status(target, obligation.category)
      when 'clear' then null;
      when 'blocked' then blocked := blocked || jsonb_build_object('path', obligation.code, 'code', obligation.category);
      else unavailable := true;
    end case;
  end loop;
  if blocked <> '[]'::jsonb then raise exception 'WORK_PENDING' using detail=blocked::text; end if;
  if unavailable then raise exception 'DEPENDENCY_UNAVAILABLE'; end if;

  if previous_codes <> selected_codes then
    insert into sgi.activations(org_id, capability_id, enabled)
      select target, c.id, c.code=any(selected_codes) from sgi.capabilities c
      where (c.code=any(previous_codes)) <> (c.code=any(selected_codes))
      on conflict (org_id, capability_id) do update set enabled=excluded.enabled;
    -- guard_company mantém a revisão compartilhada da SPEC 03 e o instante da mudança.
    update sgi.companies set updated_at=clock_timestamp() where id=target returning revision into current_revision;
    insert into sgi.platform_audit(org_id, platform_actor, operation, command_key, previous_values, changed_values)
      values (target, actor, 'modules', command_key,
        jsonb_build_object('revision', input_revision, 'capability_codes', previous_codes),
        jsonb_build_object('revision', current_revision, 'capability_codes', selected_codes));
  end if;
  result := jsonb_build_object('id', target, 'revision', current_revision, 'capability_codes', selected_codes);
  insert into sgi.platform_receipts(platform_actor, operation, command_key, target_id, input_digest, result)
    values (actor, 'modules', command_key, target, fingerprint, result);
  return result;
end $$;

-- O comando consumidor verifica a permissão específica da ação depois desta barreira.
-- Para gravar trabalho, chamar no início da mesma transação, antes de tocar o registro.
create function sgi.require_session_capability(provider uuid, actor uuid, capability_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  company uuid;
begin
  select c.id into company from sgi.session_scope(provider, actor) s join sgi.companies c on c.id=s.org_id
    where s.role in ('member','admin') for share of c;
  if not found or not exists (select from sgi.session_scope(provider, actor) s where s.org_id=company)
    then raise exception 'ACTION_FORBIDDEN'; end if;
  if not exists (select from sgi.capabilities c where c.code=capability_code) or exists (
    with recursive needed(id) as (
      select id from sgi.capabilities where code=capability_code
      union
      select e.required_id from needed n join sgi.capability_edges e on e.capability_id=n.id
    )
    select from needed n where not exists (
      select from sgi.activations a where a.org_id=company and a.capability_id=n.id and a.enabled
    )
  ) then raise exception 'FEATURE_DISABLED'; end if;
  return company;
end $$;

revoke all on function sgi.check_capability_graph(), sgi.enabled_capability_codes(uuid),
  sgi.module_work_status(uuid,text), sgi.platform_modules(uuid,uuid,uuid),
  sgi.set_platform_modules(uuid,uuid,uuid,jsonb,uuid), sgi.require_session_capability(uuid,uuid,text)
  from public, anon, authenticated, sgi_auth_broker;
grant execute on function sgi.platform_modules(uuid,uuid,uuid), sgi.set_platform_modules(uuid,uuid,uuid,jsonb,uuid),
  sgi.require_session_capability(uuid,uuid,text) to sgi_auth_broker;
