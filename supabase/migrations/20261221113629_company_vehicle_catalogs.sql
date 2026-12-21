alter table sgi.vehicle_catalog_entries
  add column revision bigint not null default 1,
  add column created_at timestamptz not null default statement_timestamp(),
  add column updated_at timestamptz not null default statement_timestamp(),
  add constraint catalog_label_present check (length(btrim(label)) between 1 and 200),
  add constraint catalog_code_present check (length(btrim(code)) between 1 and 80);

create trigger revision_vehicle_option before update on sgi.vehicle_catalog_entries
  for each row execute function sgi.touch_revision();
create function sgi.guard_vehicle_option() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if (old.kind,old.code) is distinct from (new.kind,new.code) then raise exception 'STATE_CONFLICT'; end if;
  return new;
end $$;
create trigger protect_vehicle_option before update on sgi.vehicle_catalog_entries
  for each row execute function sgi.guard_vehicle_option();

create function sgi.seed_vehicle_catalogs(company uuid) returns void
language sql security invoker set search_path='' as $$
  insert into sgi.vehicle_catalog_entries(org_id,kind,code,label)
    select company,kind,code,label from (values
      ('vehicle_type','car','Automóvel'),('vehicle_type','pickup','Caminhonete'),
      ('vehicle_type','4x4','Veículo 4×4'),('vehicle_type','van','Van'),('vehicle_type','minibus','Micro-ônibus'),
      ('vehicle_type','bus','Ônibus'),('vehicle_type','truck','Caminhão'),
      ('vehicle_type','motorcycle','Motocicleta'),('vehicle_type','utility','Utilitário'),
      ('ownership','owned','Próprio'),('ownership','rented','Alugado'),('ownership','financed','Financiado'),
      ('ownership','leased','Arrendamento (leasing)'),('ownership','ceded','Cedido'),
      ('ownership','outsourced','Terceirizado'),('ownership','loaned','Comodato')
    ) as defaults(kind,code,label) on conflict (org_id,kind,code) do nothing
$$;
create or replace function sgi.seed_reference_catalogs(company uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
  insert into sgi.departments(org_id,code,name)
    select company,code,name from (values
      ('administration','Administrativo'),('board','Diretoria'),('finance','Financeiro'),
      ('hr','Recursos Humanos'),('fleet_logistics','Frotas e Logística'),
      ('operations','Operações'),('warehouse','Almoxarifado')
    ) as defaults(code,name) on conflict (org_id,code) do nothing;
  perform sgi.seed_vehicle_catalogs(company);
end $$;
select sgi.seed_vehicle_catalogs(id) from sgi.companies;

-- O registro histórico do consumidor conserva esta projeção, inclusive após alteração de rótulo.
create function sgi.bind_vehicle_options(company uuid,type_code text,ownership_code text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  entry sgi.vehicle_catalog_entries;
  result jsonb := '{}';
begin
  for entry in select * from sgi.vehicle_catalog_entries e where e.org_id=company and e.is_active
      and ((e.kind='vehicle_type' and e.code=type_code) or (e.kind='ownership' and e.code=ownership_code))
      order by e.kind for share
  loop
    result:=result||jsonb_build_object(entry.kind,jsonb_build_object('id',entry.id,'code',entry.code,'label',entry.label));
  end loop;
  if not (result?'ownership') or (type_code is not null and not (result?'vehicle_type')) then
    raise exception 'VALIDATION_FAILED';
  end if;
  return result;
end $$;

create view sgi.catalog_projects with(security_invoker=true) as
select p.org_id,p.id,p.code,p.normalized_code,p.label,p.is_internal,p.client_id,c.name as client_name,p.first_used_at,p.revision
from sgi.projects p left join sgi.clients c on (c.org_id,c.id)=(p.org_id,p.client_id);
revoke all on sgi.catalog_projects from public,anon,authenticated,sgi_auth_broker;

-- A consulta de detalhe é usada também para o antes/depois da auditoria.
create function sgi.catalog_detail(company uuid,resource text,target uuid,category text)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
  case resource
    when 'clients' then
      select jsonb_build_object('id',id,'name',name,'revision',revision) into result
        from sgi.clients where org_id=company and id=target;
    when 'projects' then
      select to_jsonb(p)-array['org_id','normalized_code'] into result from sgi.catalog_projects p
        where org_id=company and id=target;
    when 'vehicle_catalogs' then
      select to_jsonb(e)-array['org_id','created_at','updated_at'] into result from sgi.vehicle_catalog_entries e
        where org_id=company and id=target and kind=category;
    else raise exception 'INVALID_INPUT';
  end case;
  if result is null then raise exception 'NOT_FOUND'; end if;
  return result;
end $$;

create function sgi.catalog_list(company uuid,resource text,selector boolean,payload jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare
  page_size int:=coalesce((payload->>'limit')::int,25);
  term text:=sgi.search_name(coalesce(payload->>'q',''));
  after_id uuid;
  result jsonb;
begin
  if page_size not between 1 and 101 or length(term)>160 or
      (payload-array['q','limit','after','kind','purpose','uf','code','is_internal','client_id'])<>'{}'::jsonb
      or (payload?'uf' and resource<>'municipalities') or (payload?'kind' and resource<>'vehicle_catalogs')
      or (payload ?| array['code','is_internal','client_id'] and resource<>'projects')
      or (not selector and payload?'purpose') then raise exception 'VALIDATION_FAILED'; end if;
  if resource='municipalities' then
    return sgi.directory_list(company,'selectors.municipalities',payload-'purpose');
  end if;
  after_id:=(payload->>'after')::uuid;
  case resource
    when 'clients' then
      select jsonb_agg(to_jsonb(c)-case when selector then array['revision'] else array[]::text[] end order by c.id)
        into result from (select id,name,revision from sgi.clients
          where org_id=company and (after_id is null or id>after_id) and position(term in sgi.search_name(name))>0
          order by id limit page_size) c;
    when 'projects' then
      select jsonb_agg(to_jsonb(p)-case when selector then array['org_id','normalized_code','revision','first_used_at']
          else array['org_id','normalized_code'] end order by p.normalized_code,p.id) into result from (
        select v.* from sgi.catalog_projects v where v.org_id=company
          and (after_id is null or (v.normalized_code,v.id)>(
            select t.normalized_code,t.id from sgi.projects t where t.org_id=company and t.id=after_id))
          and (not(payload?'code') or v.normalized_code=upper(btrim(payload->>'code')))
          and (not(payload?'is_internal') or v.is_internal=(payload->>'is_internal')::boolean)
          and (not(payload?'client_id') or v.client_id=(payload->>'client_id')::uuid)
          and position(term in sgi.search_name(concat_ws(' ',v.code,v.label,coalesce(v.client_name,'Interno'))))>0
        order by v.normalized_code,v.id limit page_size) p;
    when 'vehicle_catalogs' then
      select jsonb_agg(to_jsonb(e)-case when selector then array['is_active','revision'] else array[]::text[] end order by e.id)
        into result from (select id,kind,code,label,is_active,revision from sgi.vehicle_catalog_entries
          where org_id=company and kind=payload->>'kind' and (not selector or is_active)
            and (after_id is null or id>after_id) and position(term in sgi.search_name(label))>0
          order by id limit page_size) e;
    else raise exception 'INVALID_INPUT';
  end case;
  return coalesce(result,'[]'::jsonb);
end $$;

create function sgi.catalog_write(company uuid,resource text,target uuid,payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  category text:=payload->>'kind';
  client uuid:=(payload->>'client_id')::uuid;
  current_project sgi.projects;
  saved uuid;
  version bigint;
  fields text[];
  required text[];
  previous_revision bigint;
  previous_state jsonb;
begin
  case resource
    when 'clients' then fields:=array['name']; required:=fields;
    when 'projects' then fields:=array['code','label','is_internal','client_id']; required:=array['code','label','is_internal'];
    when 'vehicle_catalogs' then fields:=array['kind','label','code']; required:=array['kind','label'];
    else raise exception 'INVALID_INPUT';
  end case;
  if target is not null then
    fields:=fields||array['revision'];
    required:=array['revision'];
    if resource='vehicle_catalogs' then
      fields:=array['kind','label','is_active','revision'];
      required:=array['kind','revision'];
    end if;
    if payload-required='{}'::jsonb then raise exception 'VALIDATION_FAILED'; end if;
  end if;
  if payload-fields<>'{}'::jsonb or not(payload ?& required) or exists(
    select from jsonb_each(payload) item where case
      when item.key='revision' then jsonb_typeof(item.value)<>'number' or item.value::text !~ '^[1-9][0-9]{0,15}$'
      when item.key in ('is_internal','is_active') then jsonb_typeof(item.value)<>'boolean'
      when item.key='client_id' then jsonb_typeof(item.value) not in ('null','string')
      else jsonb_typeof(item.value)<>'string' end)
    then raise exception 'VALIDATION_FAILED'; end if;
  if payload?'name' and length(btrim(payload->>'name')) not between 1 and 200 then raise exception 'VALIDATION_FAILED' using detail='name'; end if;
  if payload?'label' and length(btrim(payload->>'label')) not between 1 and 200 then raise exception 'VALIDATION_FAILED' using detail='label'; end if;
  if payload?'code' and length(btrim(payload->>'code')) not between 1 and 80 then raise exception 'VALIDATION_FAILED' using detail='code'; end if;

  if target is not null then
    case resource
      when 'clients' then
        select revision into previous_revision from sgi.clients where org_id=company and id=target for update;
      when 'vehicle_catalogs' then
        select revision into previous_revision from sgi.vehicle_catalog_entries
          where org_id=company and id=target and kind=category for update;
      when 'projects' then
        select * into current_project from sgi.projects where org_id=company and id=target for update;
        previous_revision:=current_project.revision;
        if current_project.first_used_at is not null and
          ((payload?'client_id' and current_project.client_id is distinct from client)
            or (payload?'is_internal' and current_project.is_internal<>(payload->>'is_internal')::boolean)) then
          raise exception 'PROJECT_IN_USE';
        end if;
    end case;
    if previous_revision is null then raise exception 'NOT_FOUND'; end if;
    if previous_revision<>(payload->>'revision')::bigint then raise exception 'STALE_REVISION'; end if;
    previous_state:=sgi.catalog_detail(company,resource,target,category);
  end if;

  case resource
    when 'clients' then
      if target is null then insert into sgi.clients(org_id,name) values(company,btrim(payload->>'name')) returning id,revision into saved,version;
      else update sgi.clients set name=btrim(payload->>'name') where org_id=company and id=target returning id,revision into saved,version;
      end if;
    when 'projects' then
      if not (payload?'client_id') and (payload->>'is_internal')::boolean is distinct from true then
        client:=current_project.client_id;
      end if;
      if coalesce((payload->>'is_internal')::boolean,current_project.is_internal) is distinct from (client is null) then
        raise exception 'VALIDATION_FAILED' using detail='client_id';
      end if;
      if client is not null then
        perform from sgi.clients where org_id=company and id=client for share;
        if not found then raise exception 'VALIDATION_FAILED' using detail='client_id'; end if;
      end if;
      if target is null then
        insert into sgi.projects(org_id,code,label,is_internal,client_id)
          values(company,btrim(payload->>'code'),btrim(payload->>'label'),(payload->>'is_internal')::boolean,client)
          returning id,revision into saved,version;
      else
        update sgi.projects set code=coalesce(btrim(payload->>'code'),code),label=coalesce(btrim(payload->>'label'),label),
          is_internal=coalesce((payload->>'is_internal')::boolean,is_internal),client_id=client
          where org_id=company and id=target returning id,revision into saved,version;
      end if;
    when 'vehicle_catalogs' then
      if target is null then
        insert into sgi.vehicle_catalog_entries(org_id,kind,code,label)
          values(company,category,coalesce(btrim(payload->>'code'),gen_random_uuid()::text),btrim(payload->>'label'))
          returning id,revision into saved,version;
      else
        update sgi.vehicle_catalog_entries set label=coalesce(btrim(payload->>'label'),label),
          is_active=coalesce((payload->>'is_active')::boolean,is_active)
          where org_id=company and kind=category and id=target returning id,revision into saved,version;
      end if;
  end case;
  return jsonb_build_object('id',saved,'revision',version,'previous',previous_state);
exception when unique_violation then
  if resource='projects' then raise exception 'PROJECT_CODE_TAKEN' using detail='code'; end if;
  raise exception 'STATE_CONFLICT';
end $$;

create function sgi.catalog_command(provider uuid,person uuid,operation text,target uuid,payload jsonb,command_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  selector boolean:=split_part(operation,'.',1)='selectors';
  action text:=split_part(operation,'.',2);
  resource text:=case when selector then action else split_part(operation,'.',1) end;
  category text:=payload->>'kind';
  purpose text:=payload->>'purpose';
  company uuid;
  actor uuid;
  permission_code text;
  fingerprint bytea;
  receipt sgi.command_receipts;
  previous_state jsonb;
  current_state jsonb;
  result jsonb;
begin
  if operation is null or operation<>split_part(operation,'.',1)||'.'||action or
    jsonb_typeof(payload) is distinct from 'object' or resource not in ('clients','projects','vehicle_catalogs','municipalities') or
    (resource='municipalities' and not selector) or
    (not selector and action not in ('list','get','create','update')) or
    ((action in ('get','update'))<>(target is not null)) or
    ((action in ('create','update'))<>(command_key is not null)) or
    (resource='vehicle_catalogs' and (category is null or category not in ('ownership','vehicle_type')))
    then raise exception 'INVALID_INPUT'; end if;

  select c.id,s.account_id into company,actor from sgi.session_scope(provider,person) sc
    join sgi.companies c on c.id=sc.org_id join sgi.sessions s on s.id=sc.context
    where sc.role in ('admin','member') for share of c;
  if company is null then raise exception 'ACTION_FORBIDDEN'; end if;
  if selector then
    case
      when purpose='project' and resource='clients' then permission_code:='project.manage';
      when purpose='fleet' and resource in ('projects','municipalities','vehicle_catalogs') then permission_code:='fleet.write';
      when purpose='request' and (resource in ('projects','municipalities') or (resource='vehicle_catalogs' and category='vehicle_type'))
        then permission_code:='request.create';
      when purpose='unit' and resource='municipalities' then permission_code:='company.admin';
      else raise exception 'ACTION_FORBIDDEN';
    end case;
  else
    permission_code:=case resource when 'clients' then 'client.manage' when 'projects' then 'project.manage' else 'company.admin' end;
  end if;
  if permission_code='company.admin' then
    perform from sgi.account_admin(provider,person,false);
  else
    if permission_code in ('fleet.write','request.create') then
      perform sgi.require_session_capability(provider,person,case permission_code when 'fleet.write' then 'vehicle_registry' else 'logistics' end);
    end if;
    if not sgi.permission_allows(provider,person,permission_code,company,null,actor) then raise exception 'ACTION_FORBIDDEN'; end if;
  end if;

  if selector or action='list' then return sgi.catalog_list(company,resource,selector,payload); end if;
  if action='get' then
    if payload-(case when resource='vehicle_catalogs' then array['kind'] else '{}'::text[] end)<>'{}'::jsonb then
      raise exception 'INVALID_INPUT';
    end if;
    return sgi.catalog_detail(company,resource,target,category);
  end if;
  fingerprint:=sha256(convert_to(jsonb_build_array(target,payload)::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(actor::text||operation||command_key::text,0));
  delete from sgi.command_receipts r where r.org_id=company and r.actor_id=actor and r.created_at<=clock_timestamp()-interval '24 hours';
  select r.* into receipt from sgi.command_receipts r where (r.org_id,r.actor_id,r.operation,r.command_key)=
    (company,actor,catalog_command.operation,catalog_command.command_key);
  if found then
    if receipt.input_digest<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    perform sgi.catalog_detail(company,resource,(receipt.result->>'id')::uuid,category);
    if resource='projects' and payload->>'client_id' is not null then
      perform sgi.catalog_detail(company,'clients',(payload->>'client_id')::uuid,null);
    end if;
    return receipt.result;
  end if;
  result:=sgi.catalog_write(company,resource,target,payload);
  previous_state:=result->'previous';
  result:=result-'previous';
  current_state:=sgi.catalog_detail(company,resource,(result->>'id')::uuid,category);
  insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
    values(company,actor,operation,(result->>'id')::uuid,(result->>'revision')::bigint,command_key,
      jsonb_build_object('previous',previous_state,'current',current_state));
  insert into sgi.command_receipts(org_id,actor_id,operation,command_key,input_digest,result)
    values(company,actor,operation,command_key,fingerprint,result);
  return result;
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'VALIDATION_FAILED';
end $$;

revoke all on function sgi.seed_vehicle_catalogs(uuid),sgi.guard_vehicle_option(),sgi.bind_vehicle_options(uuid,text,text),
  sgi.catalog_detail(uuid,text,uuid,text),sgi.catalog_list(uuid,text,boolean,jsonb),sgi.catalog_write(uuid,text,uuid,jsonb),
  sgi.catalog_command(uuid,uuid,text,uuid,jsonb,uuid) from public,anon,authenticated,sgi_auth_broker;
grant execute on function sgi.catalog_command(uuid,uuid,text,uuid,jsonb,uuid) to sgi_auth_broker;
