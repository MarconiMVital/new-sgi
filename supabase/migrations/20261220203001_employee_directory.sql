-- Cadastros internos. O primeiro cadastro reduzido da plataforma continua válido.
alter table sgi.units
  add column revision bigint not null default 1,
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now();
alter table sgi.departments
  add column revision bigint not null default 1,
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now();
alter table sgi.employees
  add column revision bigint not null default 1,
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now(),
  add column corporate_email text,
  add column corporate_email_verified_at timestamptz,
  add column corporate_email_revision bigint not null default 1,
  add column finance_eligibility_revision bigint not null default 1,
  add check (corporate_email_verified_at is null or corporate_email is not null);
create trigger revision_unit before update on sgi.units for each row execute function sgi.touch_revision();
create trigger revision_department before update on sgi.departments for each row execute function sgi.touch_revision();
create trigger revision_employee before update on sgi.employees for each row execute function sgi.touch_revision();
create index employees_by_unit on sgi.employees(org_id,unit_id);
create index employees_by_department on sgi.employees(org_id,department_id);
create index units_by_municipality on sgi.units(city);

create function sgi.protect_directory_reference() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if tg_table_name='departments' then
    if tg_op='DELETE' or new.code is distinct from old.code then raise exception 'STATE_CONFLICT'; end if;
  elsif tg_op='DELETE' then
    if old.kind='headquarters' then raise exception 'STATE_CONFLICT'; end if;
    return old;
  elsif old.kind is not null and new.kind is distinct from old.kind then
    raise exception 'STATE_CONFLICT';
  end if;
  return new;
end $$;
create trigger protect_department before update or delete on sgi.departments
  for each row execute function sgi.protect_directory_reference();
create trigger protect_unit_kind before update of kind or delete on sgi.units
  for each row execute function sgi.protect_directory_reference();

-- A SPEC 07 poderá gerir estes vínculos. A migration não nomeia ninguém.
create table sgi.permissions (
  code text primary key,
  allowed_scope text not null,
  unique (code,allowed_scope)
);
insert into sgi.permissions(code,allowed_scope) values
  ('employee.read','org'),('employee.write','org'),('request.create','self');
create table sgi.groups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references sgi.companies,
  name text not null check (btrim(name)<>''),
  protected boolean not null default false,
  exclusive_lead boolean not null default false,
  deactivated_at timestamptz,
  check (not exclusive_lead or protected),
  check (not protected or deactivated_at is null),
  unique(org_id,id), unique(org_id,id,exclusive_lead)
);
create unique index one_lead_group on sgi.groups(org_id) where exclusive_lead;
create table sgi.memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  group_id uuid not null,
  account_id uuid not null,
  exclusive_lead boolean not null default false,
  granted_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz,
  foreign key(org_id,group_id,exclusive_lead) references sgi.groups(org_id,id,exclusive_lead),
  foreign key(org_id,account_id) references sgi.accounts(org_id,id)
);
create unique index active_group_member on sgi.memberships(org_id,group_id,account_id) where revoked_at is null;
create unique index one_current_lead on sgi.memberships(org_id) where exclusive_lead and revoked_at is null;
create index memberships_account on sgi.memberships(org_id,account_id);
create index memberships_group on sgi.memberships(org_id,group_id,exclusive_lead);
create table sgi.grants (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  group_id uuid not null,
  permission_code text not null,
  scope text not null,
  revoked_at timestamptz,
  foreign key(org_id,group_id) references sgi.groups(org_id,id),
  foreign key(permission_code,scope) references sgi.permissions(code,allowed_scope)
);
create unique index active_group_grant on sgi.grants(org_id,group_id,permission_code) where revoked_at is null;
create index grants_group on sgi.grants(org_id,group_id);
create index grants_permission on sgi.grants(permission_code,scope);

create table sgi.audit_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references sgi.companies,
  actor_id uuid not null,
  action text not null,
  target_id uuid not null,
  revision bigint not null,
  command_key uuid not null,
  changes jsonb not null,
  occurred_at timestamptz not null default clock_timestamp(),
  foreign key(org_id,actor_id) references sgi.accounts(org_id,id)
);
create index audit_event_target on sgi.audit_events(org_id,target_id,occurred_at);
create index audit_event_actor on sgi.audit_events(org_id,actor_id);
create table sgi.command_receipts (
  org_id uuid not null,
  actor_id uuid not null,
  operation text not null,
  command_key uuid not null,
  input_digest bytea not null,
  result jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(org_id,actor_id,operation,command_key),
  foreign key(org_id,actor_id) references sgi.accounts(org_id,id)
);
create index directory_receipts_expiry on sgi.command_receipts(created_at);

-- Somente o proprietário das operações privadas acessa as relações diretamente.
do $$
declare relation_name text;
begin
  foreach relation_name in array array['permissions','groups','memberships','grants','audit_events','command_receipts'] loop
    execute format('alter table sgi.%I enable row level security',relation_name);
    execute format('revoke all on table sgi.%I from public, anon, authenticated, sgi_auth_broker',relation_name);
  end loop;
end $$;

-- A designação e a transferência travam primeiro o registro da pessoa.
create function sgi.ensure_directory_lead() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.exclusive_lead and new.revoked_at is null then
    perform 1 from sgi.accounts a join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
      join sgi.units u on (u.org_id,u.id)=(e.org_id,e.unit_id)
      where a.org_id=new.org_id and a.id=new.account_id and a.state='active' and a.verified_at is not null
        and a.login_enabled and u.kind='headquarters' for share of e,a;
    if not found then raise exception 'STATE_CONFLICT'; end if;
  end if;
  return new;
end $$;
create trigger require_eligible_lead before insert or update on sgi.memberships
  for each row execute function sgi.ensure_directory_lead();

-- As entregas referenciam a pessoa, as duas revisões e a conta. A saída do
-- Financeiro impede reutilizar um download antigo até mesmo após o retorno.
create view sgi.directory_finance_recipients with (security_invoker=true) as
  select e.org_id,e.id as employee_id,a.id as account_id,e.corporate_email,
    e.corporate_email_verified_at,e.corporate_email_revision,e.finance_eligibility_revision
  from sgi.employees e
  join sgi.companies c on c.id=e.org_id and c.status='active'
  join sgi.departments d on (d.org_id,d.id)=(e.org_id,e.department_id) and d.is_finance and d.is_active
  join sgi.accounts a on (a.org_id,a.employee_id)=(e.org_id,e.id)
    and a.state='active' and a.verified_at is not null and a.login_enabled;
create view sgi.directory_verified_destinations with (security_invoker=true) as
  select * from sgi.directory_finance_recipients where corporate_email_verified_at is not null;

create view sgi.directory_units with (security_invoker=true) as
  select u.org_id,u.id,u.name,u.kind,u.revision,
    case when m.ibge_code is not null then jsonb_build_object('code',m.ibge_code,'name',m.name,'uf',m.uf) end as city
  from sgi.units u left join sgi.municipalities m on m.ibge_code=u.city;
create view sgi.directory_employees with (security_invoker=true) as
  select e.org_id,e.id,e.name as full_name,e.unit_id,u.name as unit_name,e.department_id,d.name as department_name,
    e.corporate_email,coalesce(a.state,'none') as account_state,e.revision
  from sgi.employees e join sgi.units u on (u.org_id,u.id)=(e.org_id,e.unit_id)
  left join sgi.departments d on (d.org_id,d.id)=(e.org_id,e.department_id)
  left join sgi.accounts a on (a.org_id,a.employee_id)=(e.org_id,e.id);
revoke all on sgi.directory_finance_recipients,sgi.directory_verified_destinations,sgi.directory_units,sgi.directory_employees
  from public,anon,authenticated,sgi_auth_broker;

-- O lock impede que o grant que autorizou o comando seja revogado antes do commit.
create function sgi.directory_has_grant(company uuid,account uuid,permission text) returns boolean
language sql security invoker set search_path='' as $$
  select exists(select 1 from sgi.memberships m
    join sgi.groups g on (g.org_id,g.id)=(m.org_id,m.group_id)
    join sgi.grants r on (r.org_id,r.group_id)=(g.org_id,g.id)
    where m.org_id=company and m.account_id=account and m.revoked_at is null and g.deactivated_at is null
      and r.revoked_at is null and r.permission_code=permission for share of m,g,r);
$$;

create function sgi.directory_list(company uuid,operation text,payload jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  page_size int := coalesce((payload->>'limit')::int,25);
  after_key text := payload->>'after';
  term text := sgi.search_name(coalesce(payload->>'q',''));
  result jsonb;
begin
  if page_size not between 1 and 101 or length(term)>160
    or (payload - array['limit','after','q','uf'])<>'{}'::jsonb
    or (payload?'uf' and operation<>'selectors.municipalities') then raise exception 'VALIDATION_FAILED'; end if;
  case operation
    when 'units.list' then
      select jsonb_agg(to_jsonb(v)-'org_id' order by v.id) into result from
        (select u.* from sgi.directory_units u where u.org_id=company
          and (after_key is null or u.id>after_key::uuid) and position(term in sgi.search_name(u.name))>0
          order by u.id limit page_size) v;
    when 'departments.list' then
      select jsonb_agg(to_jsonb(v) order by v.id) into result from
        (select d.id,d.name,d.is_active,d.is_finance,d.revision from sgi.departments d where d.org_id=company
          and (after_key is null or d.id>after_key::uuid) and position(term in sgi.search_name(d.name))>0
          order by d.id limit page_size) v;
    when 'employees.list' then
      select jsonb_agg(to_jsonb(v)-'org_id' order by v.id) into result from
        (select e.* from sgi.directory_employees e where e.org_id=company
          and (after_key is null or e.id>after_key::uuid) and position(term in sgi.search_name(e.full_name))>0
          order by e.id limit page_size) v;
    when 'selectors.units' then
      select jsonb_agg(to_jsonb(v) order by v.id) into result from
        (select u.id,u.name from sgi.units u where u.org_id=company
          and (after_key is null or u.id>after_key::uuid) and position(term in sgi.search_name(u.name))>0
          order by u.id limit page_size) v;
    when 'selectors.departments' then
      select jsonb_agg(to_jsonb(v) order by v.id) into result from
        (select d.id,d.name,d.is_finance from sgi.departments d where d.org_id=company and d.is_active
          and (after_key is null or d.id>after_key::uuid) and position(term in sgi.search_name(d.name))>0
          order by d.id limit page_size) v;
    when 'selectors.municipalities' then
      select jsonb_agg(to_jsonb(v) order by v.code) into result from
        (select m.ibge_code as code,m.name,m.uf from sgi.municipalities m where m.is_active
          and (not (payload?'uf') or m.uf=payload->>'uf')
          and (after_key is null or m.ibge_code>after_key)
          and (starts_with(m.ibge_code,term) or position(term in sgi.search_name(m.name))>0)
          order by m.ibge_code limit page_size) v;
    when 'selectors.employees' then
      select jsonb_agg(to_jsonb(v) order by v.employee_id) into result from
        (select e.id as employee_id,e.name as label from sgi.employees e where e.org_id=company
          and (after_key is null or e.id>after_key::uuid) and position(term in sgi.search_name(e.name))>0
          order by e.id limit page_size) v;
    when 'selectors.accounts' then
      select jsonb_agg(to_jsonb(v) order by v.recipient_account_id) into result from
        (select a.id as recipient_account_id,e.name as label from sgi.accounts a
          join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
          where a.org_id=company and a.state='active' and a.verified_at is not null and a.login_enabled
            and (after_key is null or a.id>after_key::uuid) and position(term in sgi.search_name(e.name))>0
          order by a.id limit page_size) v;
    else raise exception 'INVALID_INPUT';
  end case;
  return coalesce(result,'[]'::jsonb);
end $$;

create function sgi.directory_require_fields(payload jsonb,allowed text[],mandatory text[]) returns void
language plpgsql security invoker set search_path='' as $$
begin
  if jsonb_typeof(payload) is distinct from 'object' or payload-allowed<>'{}'::jsonb
    or not (payload ?& mandatory) then raise exception 'VALIDATION_FAILED'; end if;
  if exists(select from jsonb_each(payload) p
    where case p.key when 'revision' then jsonb_typeof(p.value)<>'number' or p.value::text !~ '^[0-9]{1,16}$'
      when 'corporate_email' then jsonb_typeof(p.value) not in ('null','string')
      else jsonb_typeof(p.value)<>'string' end) then raise exception 'VALIDATION_FAILED'; end if;
  if payload?'name' and length(btrim(payload->>'name')) not between 1 and 200 then
    raise exception 'VALIDATION_FAILED' using detail='name'; end if;
  if payload?'full_name' and length(btrim(payload->>'full_name')) not between 1 and 200 then
    raise exception 'VALIDATION_FAILED' using detail='full_name'; end if;
end $$;

create function sgi.directory_write_unit(company uuid,operation text,target uuid,payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  unit sgi.units;
begin
  if operation='units.create' then
    perform sgi.directory_require_fields(payload,array['name','kind','city'],array['name','kind','city']);
    if payload->>'kind'<>'branch' then raise exception 'VALIDATION_FAILED' using detail='kind'; end if;
  else
    perform sgi.directory_require_fields(payload,array['name','city','revision'],array['revision']);
    if not (payload ?| array['name','city']) then raise exception 'VALIDATION_FAILED'; end if;
    select u.* into unit from sgi.units u where u.org_id=company and u.id=target for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    if unit.kind is distinct from 'branch' then raise exception 'STATE_CONFLICT'; end if;
    if unit.revision<>(payload->>'revision')::bigint then raise exception 'STALE_REVISION'; end if;
  end if;
  if payload?'city' then
    perform from sgi.municipalities m where m.ibge_code=payload->>'city' and m.is_active for share;
    if not found then raise exception 'VALIDATION_FAILED' using detail='city'; end if;
  end if;
  if operation='units.create' then
    insert into sgi.units(org_id,name,kind,city) values(company,btrim(payload->>'name'),'branch',payload->>'city')
      returning * into unit;
  else
    update sgi.units set name=coalesce(btrim(payload->>'name'),unit.name),city=coalesce(payload->>'city',unit.city)
      where org_id=company and id=target returning * into unit;
  end if;
  return jsonb_build_object('id',unit.id,'revision',unit.revision);
end $$;

create function sgi.directory_write_department(company uuid,operation text,target uuid,payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  department sgi.departments;
begin
  if operation='departments.create' then
    perform sgi.directory_require_fields(payload,array['name'],array['name']);
    insert into sgi.departments(org_id,code,name) values(company,gen_random_uuid()::text,btrim(payload->>'name'))
      returning * into department;
  else
    perform sgi.directory_require_fields(payload,array['revision'],array['revision']);
    select d.* into department from sgi.departments d where d.org_id=company and d.id=target for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    if department.revision<>(payload->>'revision')::bigint then raise exception 'STALE_REVISION'; end if;
    if department.is_finance or not department.is_active then raise exception 'STATE_CONFLICT'; end if;
    update sgi.departments set is_active=false where org_id=company and id=target returning * into department;
  end if;
  return jsonb_build_object('id',department.id,'revision',department.revision);
end $$;

create function sgi.directory_write_employee(company uuid,account uuid,operation text,target uuid,payload jsonb,command_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  person sgi.employees;
  previous_person sgi.employees;
  next_unit sgi.units;
  next_sector sgi.departments;
  address text;
  was_finance boolean;
  departed_membership uuid;
begin
  if operation='employees.create' then
    perform sgi.directory_require_fields(payload,array['full_name','unit_id','department_id','corporate_email'],
      array['full_name','unit_id','department_id']);
  else
    perform sgi.directory_require_fields(payload,array['full_name','unit_id','department_id','corporate_email','revision'],array['revision']);
    if payload-'revision'='{}'::jsonb then raise exception 'VALIDATION_FAILED'; end if;
    select e.* into previous_person from sgi.employees e where e.org_id=company and e.id=target for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    if previous_person.revision<>(payload->>'revision')::bigint then raise exception 'STALE_REVISION'; end if;
  end if;
  select u.* into next_unit from sgi.units u where u.org_id=company and
    u.id=coalesce((payload->>'unit_id')::uuid,previous_person.unit_id) for share;
  if not found then raise exception 'VALIDATION_FAILED' using detail='unit_id'; end if;
  select d.* into next_sector from sgi.departments d where d.org_id=company and
    d.id=coalesce((payload->>'department_id')::uuid,previous_person.department_id) for share;
  if not found then raise exception 'VALIDATION_FAILED' using detail='department_id'; end if;
  if not next_sector.is_active and previous_person.department_id is distinct from next_sector.id then
    raise exception 'STATE_CONFLICT' using detail='department_id'; end if;
  address := case when payload?'corporate_email' then btrim(payload->>'corporate_email') else previous_person.corporate_email end;
  if (address is null and next_sector.is_finance) or (address is not null and
    (length(address)>254 or address !~ '^[^@[:space:]]+@[^@[:space:].]+([.][^@[:space:].]+)+$')) then
    raise exception 'VALIDATION_FAILED' using detail='corporate_email'; end if;
  if operation='employees.create' then
    insert into sgi.employees(org_id,name,unit_id,department_id,corporate_email)
      values(company,btrim(payload->>'full_name'),next_unit.id,next_sector.id,address) returning * into person;
  else
    select exists(select from sgi.departments d where d.org_id=company and d.id=previous_person.department_id and d.is_finance)
      into was_finance;
    update sgi.employees set name=coalesce(btrim(payload->>'full_name'),previous_person.name),
      unit_id=next_unit.id,department_id=next_sector.id,corporate_email=address,
      corporate_email_revision=corporate_email_revision+(address is distinct from previous_person.corporate_email)::int,
      corporate_email_verified_at=case when address is not distinct from previous_person.corporate_email then corporate_email_verified_at end,
      finance_eligibility_revision=finance_eligibility_revision+(was_finance and not next_sector.is_finance)::int
      where org_id=company and id=target returning * into person;
    if previous_person.unit_id<>next_unit.id and next_unit.kind is distinct from 'headquarters' then
      update sgi.memberships m set revoked_at=clock_timestamp() from sgi.accounts a
        where a.org_id=company and a.employee_id=target and m.account_id=a.id and m.org_id=company
          and m.exclusive_lead and m.revoked_at is null returning m.id into departed_membership;
      if found then
        insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
          values(company,account,'lead.vacated',target,person.revision,command_id,
            jsonb_build_object('membership_id',departed_membership,'previous_unit_id',previous_person.unit_id,'unit_id',next_unit.id));
      end if;
    end if;
  end if;
  return jsonb_build_object('id',person.id,'revision',person.revision);
end $$;

-- As revisões individuais registram a troca de destino sem duplicar o endereço
-- na trilha de auditoria. O acesso à trilha não é exposto pelo cadastro.
create function sgi.directory_snapshot(company uuid,resource text,target uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
  case resource
    when 'employees' then
      select jsonb_build_object('full_name',e.name,'unit_id',e.unit_id,'department_id',e.department_id,
        'corporate_email_revision',e.corporate_email_revision,'finance_eligibility_revision',e.finance_eligibility_revision)
      into result from sgi.employees e where e.org_id=company and e.id=target for update;
    when 'units' then
      select jsonb_build_object('name',u.name,'kind',u.kind,'city',u.city)
      into result from sgi.units u where u.org_id=company and u.id=target for update;
    when 'departments' then
      select jsonb_build_object('name',d.name,'is_active',d.is_active,'is_finance',d.is_finance)
      into result from sgi.departments d where d.org_id=company and d.id=target for update;
    else raise exception 'INVALID_INPUT';
  end case;
  if not found then raise exception 'NOT_FOUND'; end if;
  return result;
end $$;

create function sgi.directory_command(provider uuid,actor uuid,operation text,target uuid,payload jsonb,command_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  company uuid;
  account uuid;
  current_scope record;
  admin boolean;
  has_section boolean;
  resource text := split_part(operation,'.',1);
  action text := split_part(operation,'.',2);
  access_code text;
  receipt sgi.command_receipts;
  fingerprint bytea;
  result jsonb;
  before_change jsonb;
  new_id uuid;
begin
  if provider is null or actor is null then raise exception 'ACTION_FORBIDDEN'; end if;
  select c.id into company from sgi.session_scope(provider,actor) sc join sgi.companies c on c.id=sc.org_id
    where sc.role in ('admin','member') for share of c;
  if not found then raise exception 'ACTION_FORBIDDEN'; end if;
  select a.id into account from sgi.accounts a join sgi.sessions s on (s.org_id,s.account_id)=(a.org_id,a.id)
    join sgi.identities i on i.subject=s.subject
    where s.provider_session_id=provider and s.subject=actor and s.org_id=company and s.revoked_at is null
      and a.state='active' and a.login_enabled and a.verified_at is not null for share of a,s,i;
  if not found then raise exception 'ACTION_FORBIDDEN'; end if;
  select sc.* into current_scope from sgi.session_scope(provider,actor) sc where sc.org_id=company;
  if not found then raise exception 'ACTION_FORBIDDEN'; end if;
  admin := current_scope.role='admin';
  if admin then
    perform from sgi.authority_assignments aa where aa.org_id=company and aa.account_id=account and aa.kind='company_admin'
      for share;
    if not found then raise exception 'ACTION_FORBIDDEN'; end if;
  end if;
  if jsonb_typeof(payload) is distinct from 'object' or operation is null then raise exception 'INVALID_INPUT'; end if;
  if operation='access' then
    if target is not null or command_key is not null or payload<>'{}'::jsonb then raise exception 'INVALID_INPUT'; end if;
    has_section := sgi.enabled_capability_codes(company) @> array['hr','employee_directory'];
    return jsonb_build_object('admin',admin,
      'employee_read',admin or (has_section and sgi.directory_has_grant(company,account,'employee.read')),
      'employee_write',admin or (has_section and sgi.directory_has_grant(company,account,'employee.write')));
  end if;

  case
    when operation in ('units.list','units.get','units.create','units.update','departments.list','departments.create',
      'departments.deactivate','selectors.municipalities') then
      if not admin then raise exception 'ACTION_FORBIDDEN'; end if;
    when operation in ('employees.list','employees.get','employees.create','employees.update','selectors.units','selectors.departments') then
      if not admin then
        perform sgi.require_session_capability(provider,actor,'employee_directory');
        access_code := case when operation in ('employees.list','employees.get') then 'employee.read' else 'employee.write' end;
        if not sgi.directory_has_grant(company,account,access_code) then raise exception 'ACTION_FORBIDDEN'; end if;
      end if;
    when operation in ('selectors.employees','selectors.accounts') then
      perform sgi.require_session_capability(provider,actor,'logistics');
      if not sgi.directory_has_grant(company,account,'request.create') then raise exception 'ACTION_FORBIDDEN'; end if;
    else raise exception 'INVALID_INPUT';
  end case;

  if (action in ('get','update','deactivate'))<>(target is not null) then raise exception 'INVALID_INPUT'; end if;
  if (action in ('create','update','deactivate'))<>(command_key is not null) then raise exception 'INVALID_INPUT'; end if;
  if action='list' or resource='selectors' then return sgi.directory_list(company,operation,payload); end if;
  if action='get' then
    if payload<>'{}'::jsonb then raise exception 'INVALID_INPUT'; end if;
    if resource='employees' then
      select to_jsonb(e)-'org_id' into result from sgi.directory_employees e where e.org_id=company and e.id=target;
    else
      select to_jsonb(u)-'org_id' into result from sgi.directory_units u where u.org_id=company and u.id=target;
    end if;
    if result is null then raise exception 'NOT_FOUND'; end if;
    return result;
  end if;

  fingerprint := sha256(convert_to(jsonb_build_array(target,payload)::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(account::text || operation || command_key::text,0));
  delete from sgi.command_receipts r where r.org_id=company and r.actor_id=account
    and r.created_at<=clock_timestamp()-interval '24 hours';
  select r.* into receipt from sgi.command_receipts r where (r.org_id,r.actor_id,r.operation,r.command_key)
    =(company,account,directory_command.operation,directory_command.command_key);
  if found then
    if receipt.input_digest<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return receipt.result;
  end if;
  if target is not null then before_change := sgi.directory_snapshot(company,resource,target); end if;
  case resource
    when 'units' then result := sgi.directory_write_unit(company,operation,target,payload);
    when 'departments' then result := sgi.directory_write_department(company,operation,target,payload);
    when 'employees' then result := sgi.directory_write_employee(company,account,operation,target,payload,command_key);
  end case;
  new_id := (result->>'id')::uuid;
  insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
    values(company,account,operation,new_id,(result->>'revision')::bigint,command_key,
      jsonb_build_object('previous',before_change,'current',sgi.directory_snapshot(company,resource,new_id)));
  insert into sgi.command_receipts(org_id,actor_id,operation,command_key,input_digest,result)
    values(company,account,operation,command_key,fingerprint,result);
  return result;
exception when invalid_text_representation or numeric_value_out_of_range then
  raise exception 'VALIDATION_FAILED';
end $$;

revoke all on function sgi.protect_directory_reference(),sgi.ensure_directory_lead(),
  sgi.directory_has_grant(uuid,uuid,text),sgi.directory_list(uuid,text,jsonb),
  sgi.directory_require_fields(jsonb,text[],text[]),sgi.directory_write_unit(uuid,text,uuid,jsonb),
  sgi.directory_write_department(uuid,text,uuid,jsonb),sgi.directory_write_employee(uuid,uuid,text,uuid,jsonb,uuid),
  sgi.directory_snapshot(uuid,text,uuid),sgi.directory_command(uuid,uuid,text,uuid,jsonb,uuid)
  from public,anon,authenticated,sgi_auth_broker;
grant execute on function sgi.directory_command(uuid,uuid,text,uuid,jsonb,uuid) to sgi_auth_broker;
