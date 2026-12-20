-- F06. Somente a operação de plataforma declara que uma empresa é nova.
-- Cadastros anteriores exigem conciliação; nenhum deles recebe uma segunda configuração.
alter table sgi.companies
  add column cnpj text,
  add column revision integer not null default 1 check (revision > 0),
  add column provisioning_state text not null default 'reconciliation'
    check (provisioning_state in ('reconciliation','new','reserved','complete')),
  add column created_at timestamptz,
  add column updated_at timestamptz;
alter table sgi.companies alter column created_at set default now();
alter table sgi.companies alter column updated_at set default now();

create function sgi.valid_cnpj(value text) returns boolean
language plpgsql immutable strict security invoker set search_path='' as $$
declare
  digit integer;
  position integer;
  weight integer;
  subtotal integer;
begin
  if value collate "C" !~ '^[A-Z0-9]{12}[0-9]{2}$' or value = repeat(left(value,1),14) then
    return false;
  end if;
  for digit in 13..14 loop
    subtotal := 0;
    for position in 1..digit-1 loop
      weight := 2 + (digit-1-position) % 8;
      subtotal := subtotal + (ascii(substr(value,position,1))-48)*weight;
    end loop;
    if substr(value,digit,1)::int <> (11-subtotal%11)%11%10 then return false; end if;
  end loop;
  return true;
end $$;

alter table sgi.companies add constraint company_cnpj_valid check (sgi.valid_cnpj(cnpj));

create function sgi.guard_company() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'ACTION_FORBIDDEN'; end if;
  if new.id <> old.id or new.company_code <> old.company_code or new.created_at is distinct from old.created_at then
    raise exception 'INVALID_INPUT';
  end if;
  new.revision := old.revision + 1;
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger protect_company before update or delete on sgi.companies
  for each row execute function sgi.guard_company();

-- Busca na referência nacional pelo código canônico ou pelo nome sem acentos.
create function sgi.search_name(value text) returns text
language sql immutable strict security invoker set search_path='' as $$
  select translate(lower(value),'áàâãäéèêëíìîïóòôõöúùûüçñ','aaaaaeeeeiiiiooooouuuucn')
$$;
create table sgi.municipalities (
  ibge_code text primary key check (ibge_code ~ '^[0-9]{7}$'),
  name text not null check (btrim(name)<>''),
  uf text not null check (uf ~ '^[A-Z]{2}$'),
  source_version text not null,
  is_active boolean not null default true
);
create index municipalities_search on sgi.municipalities (sgi.search_name(name) text_pattern_ops,uf)
  where is_active;
alter table sgi.units
  add column kind text check (kind in ('headquarters','branch')),
  add column city text references sgi.municipalities(ibge_code),
  add constraint unit_kind_needs_city check (kind is null or city is not null);
create unique index one_headquarters on sgi.units(org_id) where kind='headquarters';

create table sgi.departments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references sgi.companies,
  code text not null,
  name text not null,
  is_active boolean not null default true,
  is_finance boolean generated always as (code='finance') stored,
  unique(org_id,code), unique(org_id,id),
  check (code <> 'finance' or is_active)
);
create table sgi.vehicle_catalog_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references sgi.companies,
  kind text not null check (kind in ('vehicle_type','ownership')),
  code text not null,
  label text not null,
  is_active boolean not null default true,
  unique(org_id,kind,code), unique(org_id,id)
);
alter table sgi.employees add column department_id uuid,
  add foreign key(org_id,department_id) references sgi.departments(org_id,id);

-- Somente o operador de migração abastece esta projeção privada do mapa aprovado.
-- Uma linha identifica univocamente a empresa, a matriz e a pessoa já conciliadas.
create table sgi.initial_migration_matches (
  org_id uuid primary key references sgi.companies,
  source_environment text not null,
  mapping_version text not null,
  legacy_headquarters text not null,
  legacy_employee text not null,
  headquarters_id uuid not null,
  employee_id uuid not null,
  unique(source_environment,legacy_headquarters,legacy_employee),
  foreign key(org_id,headquarters_id) references sgi.units(org_id,id),
  foreign key(org_id,employee_id) references sgi.employees(org_id,id)
);

create table sgi.provisioning (
  org_id uuid primary key references sgi.companies,
  command_id uuid not null unique,
  platform_actor uuid not null references sgi.platform_principals(subject),
  actor_session uuid not null,
  generation bigint not null,
  headquarters_id uuid not null,
  employee_id uuid not null,
  job_id uuid not null unique references sgi.account_provisions,
  account_id uuid,
  state text not null check (state in ('reserved','complete')),
  created_at timestamptz not null default now(),
  unique(org_id,account_id),
  check ((state='complete')=(account_id is not null)),
  foreign key (org_id,headquarters_id) references sgi.units(org_id,id),
  foreign key (org_id,employee_id) references sgi.employees(org_id,id),
  foreign key (org_id,account_id) references sgi.accounts(org_id,id)
);
create table sgi.platform_receipts (
  platform_actor uuid not null, operation text not null, command_key uuid not null,
  target_id uuid not null references sgi.companies,
  input_digest bytea not null, result jsonb not null,
  created_at timestamptz not null default now(),
  primary key(platform_actor,operation,command_key)
);
create table sgi.platform_audit (
  id bigint generated always as identity primary key,
  org_id uuid not null references sgi.companies,
  platform_actor uuid not null, operation text not null, command_key uuid not null,
  previous_values jsonb, changed_values jsonb not null,
  occurred_at timestamptz not null default clock_timestamp()
);

do $$
declare t text;
begin
  foreach t in array array['municipalities','departments','vehicle_catalog_entries','initial_migration_matches',
    'provisioning','platform_receipts','platform_audit']
  loop
    execute format('alter table sgi.%I enable row level security',t);
    execute format('revoke all on sgi.%I from public, anon, authenticated, sgi_auth_broker',t);
  end loop;
end $$;

create function sgi.seed_company_catalogs(company uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
  insert into sgi.departments(org_id,code,name)
    select company,code,name from (values
      ('administration','Administrativo'),('board','Diretoria'),('finance','Financeiro'),
      ('hr','Recursos Humanos'),('fleet_logistics','Frotas e Logística'),
      ('operations','Operações'),('warehouse','Almoxarifado')
    ) as defaults(code,name) on conflict (org_id,code) do nothing;
  insert into sgi.vehicle_catalog_entries(org_id,kind,code,label)
    select company,kind,code,label from (values
      ('vehicle_type','car','Automóvel'),('vehicle_type','pickup','Caminhonete'),
      ('vehicle_type','4x4','Veículo 4×4'),('vehicle_type','van','Van'),('vehicle_type','minibus','Micro-ônibus'),
      ('vehicle_type','bus','Ônibus'),('vehicle_type','truck','Caminhão'),
      ('vehicle_type','motorcycle','Motocicleta'),('vehicle_type','utility','Utilitário'),
      ('ownership','owned','Próprio'),('ownership','rented','Alugado'),('ownership','financed','Financiado'),
      ('ownership','leased','Arrendamento (leasing)'),('ownership','ceded','Cedido'),
      ('ownership','outsourced','Terceirizado'),('ownership','loaned','Comodato')
    ) as defaults(kind,code,label) on conflict (org_id,kind,code) do nothing;
end $$;

-- O escopo de plataforma nunca concede um vínculo operacional.
create function sgi.require_platform(provider uuid, actor uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from sgi.platform_principals where subject=actor and enabled for share;
  if not found then raise exception 'ACTION_FORBIDDEN'; end if;
  perform 1 from sgi.sessions where provider_session_id=provider and subject=actor
    and role='platform' and otp_verified_at is not null and revoked_at is null for share;
  if not found or not exists(select from sgi.session_scope(provider,actor) where role='platform') then
    raise exception 'ACTION_FORBIDDEN';
  end if;
end $$;

create function sgi.company_summary(company uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare c sgi.companies; activated boolean; delivery text := 'none';
begin
  select * into strict c from sgi.companies where id=company;
  if c.provisioning_state='complete' then
    select exists(select from sgi.provisioning p join sgi.accounts a on (a.org_id,a.id)=(p.org_id,p.account_id)
                  where p.org_id=company and a.verified_at is not null) into activated;
    delivery := sgi.first_access_delivery(company);
  end if;
  return jsonb_build_object('id',c.id,'company_code',c.company_code,'name',c.name,'cnpj',c.cnpj,
      'status',c.status,'revision',c.revision,'provisioning_state',
      case when c.provisioning_state='reconciliation' and exists(select from sgi.initial_migration_matches where org_id=company)
          and not exists(select from sgi.authority_assignments where org_id=company) then 'new' else c.provisioning_state end,
      'activated',coalesce(activated,false),'delivery_state',coalesce(delivery,'none'));
end $$;

create function sgi.reserve_first_admin(provider uuid, actor uuid, company sgi.companies, payload jsonb, request_key uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare
  head jsonb := payload->'headquarters';
  emp jsonb := payload->'employee';
  address text := lower(btrim(emp->>'email'));
  mapped sgi.initial_migration_matches;
  selected_unit uuid;
  person_id uuid;
  job uuid;
begin
  if company.status<>'active' then raise exception 'COMPANY_SUSPENDED'; end if;
  if company.provisioning_state='complete' then raise exception 'INITIAL_SETUP_COMPLETE'; end if;
  if company.provisioning_state='reserved' then raise exception 'STATE_CONFLICT'; end if;
  if jsonb_typeof(head) is distinct from 'object' or jsonb_typeof(emp) is distinct from 'object'
     or jsonb_typeof(head->'name') is distinct from 'string' or jsonb_typeof(emp->'full_name') is distinct from 'string'
     or jsonb_typeof(head->'city') is distinct from 'string' or jsonb_typeof(emp->'email') is distinct from 'string'
     or head - array['name','city'] <> '{}'::jsonb or emp - array['full_name','email'] <> '{}'::jsonb
     or coalesce(length(btrim(head->>'name')),0)=0 or coalesce(length(btrim(emp->>'full_name')),0)=0
     or coalesce(address,'') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or not exists(select from sgi.municipalities where ibge_code=head->>'city' and is_active) then
    raise exception 'VALIDATION_FAILED';
  end if;
  if exists(select from auth.users where id=actor and lower(email)=address) then raise exception 'ACTION_FORBIDDEN'; end if;
  if exists(select from sgi.authority_assignments where org_id=company.id) then raise exception 'INITIAL_SETUP_COMPLETE'; end if;
  select * into mapped from sgi.initial_migration_matches where org_id=company.id for share;
  if found then
    selected_unit := mapped.headquarters_id;
    person_id := mapped.employee_id;
    -- As identidades são determinadas pelo mapa. Não substituir campos já conciliados.
    if not exists(select from sgi.employees e where (e.org_id,e.id,e.unit_id)=(company.id,person_id,selected_unit)) or
       exists(select from sgi.units u where u.org_id=company.id and u.kind='headquarters' and u.id<>selected_unit) then
      raise exception 'STATE_CONFLICT';
    end if;
    update sgi.units set kind='headquarters',city=coalesce(city,head->>'city')
      where org_id=company.id and id=selected_unit and (kind is null or kind='headquarters')
        and (city is null or city=head->>'city');
    if not found then raise exception 'STATE_CONFLICT'; end if;
  else
    if company.provisioning_state='reconciliation' or exists(select from sgi.units where org_id=company.id)
        or exists(select from sgi.employees where org_id=company.id) then raise exception 'STATE_CONFLICT'; end if;
    insert into sgi.units(org_id,name,kind,city) values(company.id,btrim(head->>'name'),'headquarters',head->>'city')
      returning id into selected_unit;
    insert into sgi.employees(org_id,unit_id,name) values(company.id,selected_unit,btrim(emp->>'full_name')) returning id into person_id;
  end if;
  perform sgi.seed_company_catalogs(company.id);
  insert into sgi.account_provisions(org_id,employee_id,actor,actor_session,generation,email)
    values(company.id,person_id,actor,provider,company.generation,address) returning id into job;
  insert into sgi.provisioning(org_id,command_id,platform_actor,actor_session,generation,headquarters_id,employee_id,job_id,state)
    values(company.id,request_key,actor,provider,company.generation,selected_unit,person_id,job,'reserved');
  update sgi.companies set provisioning_state='reserved' where id=company.id;
  perform pgmq.send('sgi_auth_codes',jsonb_build_object('job',job,'kind','provision'));
end $$;

-- Somente a sessão efetivamente revogada neste commit recebe o motivo da suspensão.
alter table sgi.sessions add column revocation_reason text check(revocation_reason='suspended');

create or replace function sgi.set_company_status(actor_session uuid, person uuid, target uuid, suspend boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare previous text;
begin
 select status into previous from sgi.companies where id=target for update;
 if not found then return false; end if;
 if not exists(select from sgi.session_scope(actor_session,person) s where s.role='platform') then return false; end if;
 if previous=(case when suspend then 'active' else 'suspended' end) then
   update sgi.companies set status=case when suspend then 'suspended' else 'active' end,
     generation=generation+case when suspend then 1 else 0 end where id=target;
   if suspend then
     update sgi.sessions set revoked_at=clock_timestamp(),vault=null,revocation_reason='suspended' where org_id=target and revoked_at is null;
     update sgi.auth_challenges set state='invalid',vault=null,grant_digest=null,verifier=null
       where org_id=target and state not in ('used','invalid');
   end if;
   insert into sgi.auth_audit(event,org_id,actor) values(case when suspend then 'company.suspended' else 'company.reactivated' end,target,person);
 end if;
 return true;
end $$;

-- A reserva controla a única exceção ao provisionamento feito por um Admin interno.
-- Os consumidores da fila continuam recebendo apenas o ID e o tipo já conhecidos.
create or replace function sgi.provision_allowed(p sgi.account_provisions) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select from sgi.session_scope(p.actor_session,p.actor) s
    join sgi.companies c on c.id=p.org_id and c.generation=p.generation and c.status='active'
    left join sgi.provisioning r on r.org_id=c.id and r.job_id=p.id
    where (r.job_id is null and s.role='admin' and s.org_id=c.id)
       or (r.job_id is not null and s.role='platform' and r.state='reserved'
           and r.generation=c.generation and p.employee_id=r.employee_id
           and not exists(select from auth.users u where u.id in (r.platform_actor,p.actor) and lower(u.email)=p.email))
  )
$$;
alter function public.sgi_finish_provision(uuid,boolean) set schema sgi;
alter function sgi.sgi_finish_provision(uuid,boolean) rename to finish_internal_provision;
revoke all on function sgi.finish_internal_provision(uuid,boolean) from public,service_role,anon,authenticated;
create function public.sgi_finish_provision(job uuid, allowed boolean) returns void
language plpgsql security definer set search_path='' as $$
declare
  reservation sgi.provisioning;
  p sgi.account_provisions;
  person uuid;
  account uuid;
begin
  select * into reservation from sgi.provisioning where job_id=job;
  if not found then perform sgi.finish_internal_provision(job,allowed); return; end if;
  -- Ordem de locks comum à retomada: empresa, reserva, job.
  perform 1 from sgi.companies where id=reservation.org_id for update;
  select * into reservation from sgi.provisioning where job_id=job for update;
  select * into p from sgi.account_provisions where id=job and state='pending' for update;
  if not found or reservation.state='complete' then return; end if;
  if allowed is not true or not sgi.provision_allowed(p) then
    update sgi.account_provisions set state='cancelled' where id=job;
    return;
  end if;
  perform sgi.require_platform(p.actor_session,p.actor);
  select id into person from auth.users where lower(email)=p.email for share;
  if person is null then raise exception 'DEPENDENCY_UNAVAILABLE'; end if;
  if person in (reservation.platform_actor,p.actor) then
    update sgi.account_provisions set state='cancelled' where id=job;
    return;
  end if;
  insert into sgi.identities(subject) values(person) on conflict do nothing;
  insert into sgi.accounts(org_id,employee_id,subject) values(p.org_id,p.employee_id,person) on conflict do nothing;
  -- Apenas o vínculo exato pode ser reutilizado. Conta ativa não ganha Admin por conciliação implícita.
  select a.id into account from sgi.accounts a where (a.org_id,a.employee_id,a.subject)=(p.org_id,p.employee_id,person)
      and a.state='pending' and a.login_enabled for update;
  if account is null or exists(select from sgi.authority_assignments where org_id=p.org_id) then
    update sgi.account_provisions set state='failed' where id=job;
    return;
  end if;
  insert into sgi.authority_assignments(org_id,account_id,kind) values(p.org_id,account,'company_admin');
  update sgi.provisioning set state='complete', account_id=account where job_id=job;
  update sgi.account_provisions set state='done' where id=job;
  update sgi.companies set provisioning_state='complete' where id=p.org_id;
  insert into sgi.platform_audit(org_id,platform_actor,operation,command_key,changed_values)
    values(p.org_id,p.actor,'initial_admin.configured',reservation.command_id,'{"provisioning_state":"complete"}');
  perform sgi.queue_first_access(p.org_id,account,reservation.command_id);
end $$;
revoke all on function public.sgi_finish_provision(uuid,boolean) from public,anon,authenticated;
grant execute on function public.sgi_finish_provision(uuid,boolean) to service_role;

create function sgi.resume_first_admin(provider uuid, actor uuid, company sgi.companies) returns void
language plpgsql security invoker set search_path='' as $$
declare reservation sgi.provisioning; job sgi.account_provisions;
begin
  if company.status<>'active' then raise exception 'COMPANY_SUSPENDED'; end if;
  select * into reservation from sgi.provisioning where org_id=company.id for update;
  if not found then raise exception 'STATE_CONFLICT'; end if;
  select * into strict job from sgi.account_provisions where id=reservation.job_id for update;
  if exists(select from auth.users u where u.id=actor and lower(u.email)=job.email) then raise exception 'ACTION_FORBIDDEN'; end if;
  if reservation.state='complete' then
    if not exists(select from sgi.accounts a where (a.org_id,a.id)=(company.id,reservation.account_id)
                  and a.state='pending' and a.login_enabled) then raise exception 'STATE_CONFLICT'; end if;
    if sgi.first_access_delivery(company.id) not in ('failed','cancelled') then raise exception 'STATE_CONFLICT'; end if;
    update sgi.provisioning set actor_session=provider,generation=company.generation where org_id=company.id;
    update sgi.account_provisions set actor=resume_first_admin.actor,actor_session=provider,generation=company.generation where id=job.id;
    perform sgi.queue_first_access(company.id,reservation.account_id,reservation.command_id);
  elsif job.state<>'pending' or not sgi.provision_allowed(job) then
    update sgi.provisioning set actor_session=provider,generation=company.generation where org_id=company.id;
    update sgi.account_provisions set actor=resume_first_admin.actor,actor_session=provider,generation=company.generation,
                                     state='pending',attempts=0 where id=job.id;
    perform pgmq.send('sgi_auth_codes',jsonb_build_object('job',job.id,'kind','provision'));
  end if;
end $$;

-- A interface recebe exclusivamente uma projeção pública do cadastro. O cursor opaco
-- HTTP é verificado pelo servidor; o banco aplica novamente o filtro e o limite.
create function sgi.platform_command(provider uuid, actor uuid, op text, target uuid, payload jsonb, command_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  c sgi.companies;
  receipt sgi.platform_receipts;
  result jsonb;
  before_values jsonb;
  after_values jsonb;
  fingerprint bytea;
  name_value text;
  cnpj_value text;
  code_value text;
  page_size integer;
  fields text[];
begin
  perform sgi.require_platform(provider,actor);
  if jsonb_typeof(payload) is distinct from 'object' then raise exception 'INVALID_INPUT'; end if;
  fields := case op
    when 'list' then array['cursor','status','limit']
    when 'cities' then array['query','uf']
    when 'create' then array['name','cnpj','company_code']
    when 'edit' then array['name','cnpj','revision']
    when 'setup' then array['headquarters','employee','revision']
    when 'detail' then array[]::text[]
    when 'suspend' then array['revision']
    when 'reactivate' then array['revision']
    when 'resume' then array['revision']
  end;
  if fields is null or (payload-fields)<>'{}'::jsonb then raise exception 'INVALID_INPUT'; end if;

  if op='list' then
    page_size := coalesce((payload->>'limit')::integer,25);
    if page_size not between 1 and 100 or payload->>'status' not in ('active','suspended') then raise exception 'INVALID_INPUT'; end if;
    with page as materialized (
      select companies.id from sgi.companies where ((payload->>'cursor') is null or id>(payload->>'cursor')::uuid)
          and ((payload->>'status') is null or status=payload->>'status')
        order by id limit page_size+1
    ), shown as (
      select id from page order by id limit page_size
    )
    select jsonb_build_object('items',coalesce(jsonb_agg(sgi.company_summary(id) order by id),'[]'::jsonb),
      'next_cursor',case when (select count(*) from page)>page_size then (select id from shown order by id desc limit 1) end)
      into result from shown;
    return result;
  elsif op='cities' then
    select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(m) order by m.name,m.uf,m.code),'[]'::jsonb))
      into result from (
        select ibge_code as code,name,uf from sgi.municipalities where is_active
          and ((payload->>'uf') is null or uf=upper(payload->>'uf'))
          and (starts_with(sgi.search_name(name),sgi.search_name(btrim(coalesce(payload->>'query','')))) or ibge_code=payload->>'query')
          order by name,uf,ibge_code limit 30
      ) m;
    return result;
  elsif op='detail' then
    if not exists(select from sgi.companies where id=target) then raise exception 'NOT_FOUND'; end if;
    return sgi.company_summary(target);
  end if;

  if command_key is null or (op='create')<>(target is null) then raise exception 'INVALID_INPUT'; end if;
  fingerprint := sha256(convert_to(jsonb_build_array(target,payload)::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(actor::text||op||command_key::text,0));
  select * into receipt from sgi.platform_receipts r where r.platform_actor=actor and r.operation=op
    and r.command_key=platform_command.command_key;
  if found then
    if receipt.input_digest<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    -- Um replay de configuração acompanha o estado atual, sem reenviar ou recriar.
    if op in ('setup','resume') then return sgi.company_summary(receipt.target_id); end if;
    return receipt.result;
  end if;
  if target is not null then
    select * into c from sgi.companies where id=target for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    if op='setup' and c.provisioning_state='complete' then raise exception 'INITIAL_SETUP_COMPLETE'; end if;
    if jsonb_typeof(payload->'revision') is distinct from 'number' then raise exception 'INVALID_INPUT'; end if;
    if c.revision<>(payload->>'revision')::integer then raise exception 'STALE_REVISION'; end if;
    before_values := jsonb_build_object('revision',c.revision,'status',c.status,'provisioning_state',c.provisioning_state);
    if op='edit' then before_values:=before_values||jsonb_build_object('name',c.name,'cnpj',c.cnpj); end if;
  end if;
  if op in ('create','edit') then
    name_value := btrim(payload->>'name');
    cnpj_value := upper(payload->>'cnpj' collate "C");
    if ((op='create' or payload?'name') and (jsonb_typeof(payload->'name') is distinct from 'string' or name_value=''))
        or ((op='create' or payload?'cnpj') and (jsonb_typeof(payload->'cnpj') is distinct from 'string' or not sgi.valid_cnpj(cnpj_value)))
        or (op='edit' and not payload ?| array['name','cnpj']) then raise exception 'VALIDATION_FAILED'; end if;
    if op='create' then
      code_value := btrim(payload->>'company_code');
      if jsonb_typeof(payload->'company_code') is distinct from 'string' or code_value collate "C" !~ '^[a-zA-Z0-9]{3,12}$' then raise exception 'VALIDATION_FAILED'; end if;
      insert into sgi.companies(name,cnpj,company_code,provisioning_state) values(name_value,cnpj_value,upper(code_value collate "C"),'new')
        on conflict(company_code) do nothing returning id into target;
      if not found then raise exception 'COMPANY_CODE_TAKEN'; end if;
    else
      update sgi.companies set name=coalesce(name_value,name),cnpj=coalesce(cnpj_value,cnpj) where id=target;
    end if;
  elsif op='setup' then
    perform sgi.reserve_first_admin(provider,actor,c,payload,command_key);
  elsif op='resume' then
    perform sgi.resume_first_admin(provider,actor,c);
  else
    if (op='suspend' and c.status='suspended') or (op='reactivate' and c.status='active') then raise exception 'STATE_CONFLICT'; end if;
    if not sgi.set_company_status(provider,actor,target,op='suspend') then raise exception 'ACTION_FORBIDDEN'; end if;
  end if;
  result := sgi.company_summary(target);
  after_values := jsonb_build_object('revision',result->'revision','status',result->'status','provisioning_state',result->'provisioning_state');
  if op in ('create','edit') then after_values:=after_values||jsonb_build_object('name',result->'name','cnpj',result->'cnpj'); end if;
  insert into sgi.platform_audit(org_id,platform_actor,operation,command_key,previous_values,changed_values)
    values(target,actor,op,command_key,before_values,after_values);
  insert into sgi.platform_receipts(platform_actor,operation,command_key,target_id,input_digest,result)
    values(actor,op,command_key,target,fingerprint,result);
  return result;
end $$;

revoke all on function sgi.valid_cnpj(text),sgi.guard_company(),sgi.search_name(text),sgi.seed_company_catalogs(uuid),
  sgi.require_platform(uuid,uuid),sgi.company_summary(uuid),sgi.reserve_first_admin(uuid,uuid,sgi.companies,jsonb,uuid),
  sgi.resume_first_admin(uuid,uuid,sgi.companies),sgi.platform_command(uuid,uuid,text,uuid,jsonb,uuid)
  from public,anon,authenticated,sgi_auth_broker;
grant execute on function sgi.platform_command(uuid,uuid,text,uuid,jsonb,uuid) to sgi_auth_broker;
