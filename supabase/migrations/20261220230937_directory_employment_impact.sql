-- Só a ficha consultada usa a projeção estendida. A listagem e a Preview anterior
-- continuam com o contrato original durante a publicação.
create function sgi.directory_employee_detail(provider uuid, actor uuid, target uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  detail jsonb;
  access_rights jsonb;
  company uuid;
begin
  detail := sgi.directory_command(provider,actor,'employees.get',target,'{}',null);
  access_rights := sgi.directory_command(provider,actor,'access',null,'{}',null);
  select org_id into strict company from sgi.session_scope(provider,actor);
  return detail || jsonb_build_object(
    'department_active', (select d.is_active from sgi.departments d
      where (d.org_id,d.id)=(company,(detail->>'department_id')::uuid)),
    'lead_impact', case when (access_rights->>'employee_write')::boolean then exists(
      select from sgi.accounts a where (a.org_id,a.employee_id)=(company,target)
        and a.id=sgi.current_lead(company)) end);
end $$;

-- O gateway legado mantém autorização, lock da empresa, fingerprint e replay.
-- A expectativa faz parte do payload do recibo e é validada só na primeira execução.
alter function sgi.directory_write_employee(uuid,uuid,text,uuid,jsonb,uuid)
  rename to directory_write_employee_v1;
create function sgi.directory_write_employee(company uuid,account uuid,operation text,target uuid,payload jsonb,command_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  holder uuid;
  is_holder boolean;
  result jsonb;
begin
  if not (payload?'expected_lead') then
    return sgi.directory_write_employee_v1(company,account,operation,target,payload,command_id);
  end if;
  if operation<>'employees.update' or not (payload?'unit_id')
    or jsonb_typeof(payload->'expected_lead') is distinct from 'boolean' then raise exception 'INVALID_INPUT'; end if;
  select a.id into holder from sgi.accounts a where (a.org_id,a.employee_id)=(company,target)
    and a.id=sgi.current_lead(company);
  is_holder := holder is not null;
  if is_holder<>(payload->>'expected_lead')::boolean then raise exception 'LEAD_CONFLICT'; end if;
  result := sgi.directory_write_employee_v1(company,account,operation,target,payload-'expected_lead',command_id);
  return result || jsonb_build_object('lead_vacated',is_holder and sgi.current_lead(company) is distinct from holder);
end $$;

alter function sgi.account_update(uuid,uuid,uuid,jsonb,uuid) rename to account_update_v1;
create function sgi.account_update(company uuid,actor uuid,target uuid,payload jsonb,command_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  is_holder boolean;
  result jsonb;
begin
  if not (payload?'expected_lead') then
    return sgi.account_update_v1(company,actor,target,payload,command_id);
  end if;
  if jsonb_typeof(payload->'expected_lead') is distinct from 'boolean' then raise exception 'INVALID_INPUT'; end if;
  is_holder := coalesce(sgi.current_lead(company)=target,false);
  if is_holder<>(payload->>'expected_lead')::boolean then raise exception 'LEAD_CONFLICT'; end if;
  result := sgi.account_update_v1(company,actor,target,payload-'expected_lead',command_id);
  return result || jsonb_build_object('lead_vacated',is_holder and sgi.current_lead(company) is distinct from target);
end $$;

revoke all on function sgi.directory_employee_detail(uuid,uuid,uuid),
  sgi.directory_write_employee(uuid,uuid,text,uuid,jsonb,uuid),sgi.account_update(uuid,uuid,uuid,jsonb,uuid)
  from public,anon,authenticated,sgi_auth_broker;
grant execute on function sgi.directory_employee_detail(uuid,uuid,uuid) to sgi_auth_broker;
