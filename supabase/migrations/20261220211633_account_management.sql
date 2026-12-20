-- A conta conserva sua chave e sua autoria em todo o ciclo do vínculo.
alter table sgi.accounts
  add column revision bigint not null default 1,
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now();
create trigger revision_account before update on sgi.accounts
  for each row execute function sgi.touch_revision();

alter table sgi.account_provisions
  add column group_ids uuid[] not null default '{}',
  add column command_id uuid not null default gen_random_uuid();
create index provision_by_employee on sgi.account_provisions(org_id,employee_id,created_at desc,id desc);
create index provision_email_in_progress on sgi.account_provisions(org_id,email) where state='pending';
insert into sgi.permissions(code,allowed_scope) values ('report.read','org') on conflict do nothing;

-- A sessão determina a empresa. As escritas serializam no mesmo registro usado pela suspensão.
create function sgi.account_admin(provider uuid,person uuid,writing boolean)
returns table(org_id uuid,account_id uuid) language plpgsql security invoker set search_path='' as $$
declare company uuid; actor_account uuid;
begin
  select sc.org_id into company from sgi.session_scope(provider,person) sc where sc.role='admin';
  if company is null then raise exception 'ACTION_FORBIDDEN'; end if;
  if writing then
    perform from sgi.companies c where c.id=company and c.status='active' for update;
  else
    perform from sgi.companies c where c.id=company and c.status='active' for share;
  end if;
  if not found then raise exception 'ACTION_FORBIDDEN'; end if;
  select a.id into actor_account from sgi.accounts a
    join sgi.sessions s on (s.org_id,s.account_id,s.subject)=(a.org_id,a.id,a.subject)
    join sgi.identities i on i.subject=s.subject
    join sgi.authority_assignments aa on (aa.org_id,aa.account_id)=(a.org_id,a.id)
    join auth.sessions ps on ps.id=s.provider_session_id and ps.user_id=s.subject
    join auth.users u on u.id=ps.user_id
    where a.org_id=company and s.provider_session_id=provider and s.subject=person
      and aa.kind='company_admin'
    for share of a,s,i,aa,ps,u;
  if actor_account is null or not exists(select from sgi.session_scope(provider,person) sc
     where sc.org_id=company and sc.role='admin') then raise exception 'ACTION_FORBIDDEN'; end if;
  return query select company,actor_account;
end $$;

-- Reutilizar esta guarda na remoção da autoridade da SPEC 07.
create function sgi.require_remaining_admin(company uuid,excluded uuid)
returns void language plpgsql security invoker set search_path='' as $$
begin
  perform from sgi.companies c where c.id=company for update;
  if exists(select from sgi.provisioning p join sgi.accounts a on (a.org_id,a.id)=(p.org_id,p.account_id)
      where p.org_id=company and p.account_id=excluded and a.verified_at is null) then raise exception 'LAST_ADMIN'; end if;
  if exists(select from sgi.authority_assignments t where t.org_id=company
              and t.account_id=excluded and t.kind='company_admin') and
     not exists(select from sgi.authority_assignments t join sgi.accounts a
         on (t.org_id,t.account_id)=(a.org_id,a.id)
         where a.org_id=company and a.id<>excluded and t.kind='company_admin'
           and a.state='active' and a.verified_at is not null and a.login_enabled)
  then raise exception 'LAST_ADMIN'; end if;
end $$;

-- A migration de troca acrescenta a projeção mascarada sem alterar o contrato de consulta.
create function sgi.account_change_summary(company uuid,account uuid)
returns jsonb language sql stable security invoker set search_path='' as $$ select null::jsonb $$;

create view sgi.account_directory with (security_invoker=true) as
select a.org_id,a.id,a.employee_id,e.name as full_name,e.unit_id,u.name as unit_name,
  au.email::text as email,a.state,a.login_enabled,a.revision,
  coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) order by g.name,g.id)
            from sgi.memberships m join sgi.groups g on (m.org_id,m.group_id)=(g.org_id,g.id)
            where m.org_id=a.org_id and m.account_id=a.id and m.revoked_at is null and g.deactivated_at is null),'[]') as groups,
  (a.state='active' and a.login_enabled and a.verified_at is not null and coalesce(d.is_finance and d.is_active,false)
    and not sgi.directory_has_grant(a.org_id,a.id,'report.read')) as missing_report_read,
  sgi.account_change_summary(a.org_id,a.id) as identity_change
from sgi.accounts a join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
join sgi.units u on (u.org_id,u.id)=(e.org_id,e.unit_id)
join auth.users au on au.id=a.subject
left join sgi.departments d on (d.org_id,d.id)=(e.org_id,e.department_id);
revoke all on sgi.account_directory from public,anon,authenticated,sgi_auth_broker;

create function sgi.account_read(company uuid,op text,target uuid,payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; account uuid; provision_state text;
begin
  if op<>'list' and payload<>'{}'::jsonb then raise exception 'INVALID_INPUT'; end if;
  case op
    when 'list' then
      if target is not null or (payload-array['q','unit_id','group_id','after','limit'])<>'{}'::jsonb
         or coalesce((payload->>'limit')::int,25) not between 1 and 101
         or length(payload->>'q')>160 then raise exception 'INVALID_INPUT'; end if;
      select coalesce(jsonb_agg(to_jsonb(v)-'org_id' order by v.id),'[]') into result from (
        select ad.* from sgi.account_directory ad where ad.org_id=company
          and (not (payload?'after') or ad.id>(payload->>'after')::uuid)
          and (not (payload?'unit_id') or ad.unit_id=(payload->>'unit_id')::uuid)
          and (not (payload?'group_id') or ad.groups @> jsonb_build_array(jsonb_build_object('id',payload->>'group_id')))
          and position(sgi.search_name(coalesce(payload->>'q','')) in sgi.search_name(ad.full_name))>0
        order by ad.id limit coalesce((payload->>'limit')::int,25)) v;
      return result;
    when 'get' then
      select to_jsonb(v)-'org_id' into result from sgi.account_directory v where v.org_id=company and v.id=target;
      if not found then raise exception 'NOT_FOUND'; end if;
      return result;
    when 'options' then
      if target is not null then raise exception 'INVALID_INPUT'; end if;
      return jsonb_build_object(
        'groups',(select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) order by g.name,g.id),'[]')
            from sgi.groups g where g.org_id=company and g.deactivated_at is null and not g.exclusive_lead),
        'units',(select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'name',u.name) order by u.name,u.id),'[]')
            from sgi.units u where u.org_id=company));
    when 'provision_status' then
      if not exists(select from sgi.employees e where e.org_id=company and e.id=target) then raise exception 'NOT_FOUND'; end if;
      select a.id into account from sgi.accounts a where a.org_id=company and a.employee_id=target;
      select p.state into provision_state from sgi.account_provisions p where p.org_id=company and p.employee_id=target
        order by p.created_at desc,p.id desc limit 1;
      return jsonb_build_object('state',case when account is not null then 'done' else coalesce(provision_state,'none') end,'account_id',account);
    else raise exception 'INVALID_INPUT';
  end case;
end $$;

-- Verificar e travar os grupos pela ordem de ID, tanto na reserva como na conclusão.
create function sgi.assignable_account_groups(company uuid,group_ids uuid[])
returns boolean language sql security invoker set search_path='' as $$
  select cardinality(group_ids)=(select count(*) from (
    select g.id from sgi.groups g where g.org_id=company and g.id=any(group_ids)
      and not g.exclusive_lead and g.deactivated_at is null order by g.id for share) eligible)
$$;

create function sgi.account_reserve(company uuid,provider uuid,person uuid,payload jsonb,command_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare employee uuid; address text; groups uuid[]; job uuid; epoch bigint;
begin
  if (payload-array['employee_id','email','group_ids'])<>'{}'::jsonb or not (payload ?& array['employee_id','email'])
     or jsonb_typeof(payload->'employee_id') is distinct from 'string' or jsonb_typeof(payload->'email') is distinct from 'string'
     or (payload?'group_ids' and jsonb_typeof(payload->'group_ids') is distinct from 'array')
     then raise exception 'INVALID_INPUT'; end if;
  employee := (payload->>'employee_id')::uuid;
  address := lower(btrim(payload->>'email'));
  if length(address)>254 or address !~ '^[^@[:space:]]+@[^@[:space:].]+([.][^@[:space:].]+)+$' then
    raise exception 'VALIDATION_FAILED'; end if;
  select array(select value::uuid from jsonb_array_elements_text(payload->'group_ids') order by value) into groups;
  perform from sgi.employees e where (e.org_id,e.id)=(company,employee) for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not sgi.assignable_account_groups(company,groups) then raise exception 'VALIDATION_FAILED'; end if;
  if exists(select from sgi.accounts a join auth.users u on u.id=a.subject where a.org_id=company
            and (a.employee_id=employee or lower(u.email)=address)) or
     exists(select from sgi.account_provisions p where p.org_id=company and p.state='pending'
            and (p.employee_id=employee or p.email=address)) then raise exception 'ACCOUNT_LINKED'; end if;
  select generation into strict epoch from sgi.companies where id=company;
  insert into sgi.account_provisions(org_id,employee_id,actor,actor_session,generation,email,group_ids,command_id)
    values(company,employee,person,provider,epoch,address,groups,command_id) returning id into job;
  perform pgmq.send('sgi_auth_codes',jsonb_build_object('job',job,'kind','provision'));
  return '{"kind":"pending"}';
end $$;

create function sgi.account_update(company uuid,actor uuid,target uuid,payload jsonb,command_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare account sgi.accounts; enabled boolean; membership uuid;
begin
  if (payload-array['revision','login_enabled'])<>'{}'::jsonb or
    jsonb_typeof(payload->'revision') is distinct from 'number' or
    jsonb_typeof(payload->'login_enabled') is distinct from 'boolean' or
    (payload->>'revision') !~ '^[1-9][0-9]{0,15}$' then raise exception 'INVALID_INPUT'; end if;
  select * into account from sgi.accounts where org_id=company and id=target for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if (payload->>'revision')::bigint<>account.revision then raise exception 'STALE_REVISION'; end if;
  enabled := (payload->>'login_enabled')::boolean;
  if enabled is not distinct from account.login_enabled then raise exception 'STATE_CONFLICT'; end if;
  if not enabled then perform sgi.require_remaining_admin(company,target); end if;
  update sgi.accounts set login_enabled=enabled,state=case when not enabled then 'inactive'
      when verified_at is null then 'pending' else 'active' end
    where org_id=company and id=target returning * into account;
  if not enabled then
    update sgi.memberships m set revoked_at=clock_timestamp()
      where m.org_id=company and m.account_id=target and m.exclusive_lead and m.revoked_at is null returning m.id into membership;
    if found then
      insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
        values(company,actor,'lead.vacated',target,account.revision,command_id,jsonb_build_object('membership_id',membership));
    end if;
  end if;
  insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
    values(company,actor,'account.access_updated',target,account.revision,command_id,jsonb_build_object('login_enabled',enabled,'state',account.state));
  return jsonb_build_object('id',target,'revision',account.revision,'state',account.state,'login_enabled',enabled);
end $$;

create function sgi.account_command(provider uuid,person uuid,op text,target uuid,payload jsonb,command_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  scope record; receipt sgi.command_receipts; result jsonb;
  fingerprint bytea; operation_name text := 'accounts.'||op; writing boolean := op in ('create','update');
begin
  select * into strict scope from sgi.account_admin(provider,person,writing);
  if jsonb_typeof(payload) is distinct from 'object' or op is null then raise exception 'INVALID_INPUT'; end if;
  if not writing then
    if command_key is not null then raise exception 'INVALID_INPUT'; end if;
    return sgi.account_read(scope.org_id,op,target,payload);
  end if;
  if (op='update')<>(target is not null) or (op='update' and command_key is null) then raise exception 'INVALID_INPUT'; end if;
  if command_key is not null then
    fingerprint := sha256(convert_to(jsonb_build_array(target,payload)::text,'UTF8'));
    delete from sgi.command_receipts r where r.org_id=scope.org_id and r.actor_id=scope.account_id
      and r.created_at<=clock_timestamp()-interval '24 hours';
    select * into receipt from sgi.command_receipts r where (r.org_id,r.actor_id,r.operation,r.command_key)=
      (scope.org_id,scope.account_id,operation_name,account_command.command_key);
    if found then
      if fingerprint<>receipt.input_digest then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
      return receipt.result;
    end if;
  end if;
  if op='create' then
    result := sgi.account_reserve(scope.org_id,provider,person,payload,coalesce(command_key,gen_random_uuid()));
  else
    result := sgi.account_update(scope.org_id,scope.account_id,target,payload,command_key);
  end if;
  if command_key is not null then
    insert into sgi.command_receipts(org_id,actor_id,operation,command_key,input_digest,result)
      values(scope.org_id,scope.account_id,operation_name,command_key,fingerprint,result);
  end if;
  return result;
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'VALIDATION_FAILED';
end $$;

-- A versão anterior da web pode continuar usando o contrato booleano durante o deploy.
create or replace function sgi.request_account(provider uuid,person uuid,employee uuid,address text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform sgi.account_command(provider,person,'create',null,jsonb_build_object('employee_id',employee,'email',address),null);
  return true;
exception when raise_exception then
  if sqlerrm in ('ACTION_FORBIDDEN','ACCOUNT_LINKED','NOT_FOUND','VALIDATION_FAILED') then return false; end if;
  raise;
end $$;

-- Chamado unicamente para o caminho interno. O provisionamento reservado de F06 tem seu próprio finalizador.
create or replace function sgi.finish_internal_provision(job uuid,allowed boolean) returns void
language plpgsql security definer set search_path='' as $$
declare
  p sgi.account_provisions;
  scope record;
  account uuid;
  destination_subject uuid;
begin
  select * into p from sgi.account_provisions where id=job and state='pending';
  if not found then return; end if;
  -- Não prender o job enquanto se espera o lock da empresa. Revalidar após adquiri-lo.
  perform from sgi.companies c where c.id=p.org_id for update;
  select * into p from sgi.account_provisions where id=job and state='pending' for update;
  if not found then return; end if;
  if allowed is not true or not sgi.provision_allowed(p) then
    update sgi.account_provisions set state='cancelled' where id=job; return;
  end if;
  begin
    select * into strict scope from sgi.account_admin(p.actor_session,p.actor,true);
  exception when raise_exception then
    if sqlerrm<>'ACTION_FORBIDDEN' then raise; end if;
    update sgi.account_provisions set state='cancelled' where id=job; return;
  end;
  if scope.org_id<>p.org_id or not sgi.assignable_account_groups(p.org_id,p.group_ids) then
    update sgi.account_provisions set state='failed' where id=job; return;
  end if;
  perform from sgi.employees e where (e.org_id,e.id)=(p.org_id,p.employee_id) for update;
  if not found then update sgi.account_provisions set state='failed' where id=job; return; end if;
  select u.id into destination_subject from auth.users u where lower(u.email)=p.email for share;
  if not found then raise exception 'DEPENDENCY_UNAVAILABLE'; end if;
  insert into sgi.identities(subject) values(destination_subject) on conflict do nothing;
  insert into sgi.accounts(org_id,employee_id,subject) values(p.org_id,p.employee_id,destination_subject)
    on conflict do nothing returning id into account;
  if account is null then update sgi.account_provisions set state='failed' where id=job; return; end if;
  insert into sgi.memberships(org_id,group_id,account_id)
    select p.org_id,g,account from unnest(p.group_ids) g;
  update sgi.account_provisions set state='done' where id=job;
  insert into sgi.auth_audit(event,org_id,actor) values('account.provisioned',p.org_id,p.actor);
  insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
    values(p.org_id,scope.account_id,'account.provisioned',account,1,p.command_id,
      jsonb_build_object('employee_id',p.employee_id,'group_ids',p.group_ids));
end $$;

revoke all on function sgi.account_admin(uuid,uuid,boolean),sgi.require_remaining_admin(uuid,uuid),
  sgi.account_change_summary(uuid,uuid),sgi.assignable_account_groups(uuid,uuid[]),sgi.account_read(uuid,text,uuid,jsonb),
  sgi.account_reserve(uuid,uuid,uuid,jsonb,uuid),sgi.account_update(uuid,uuid,uuid,jsonb,uuid),
  sgi.account_command(uuid,uuid,text,uuid,jsonb,uuid),sgi.finish_internal_provision(uuid,boolean)
  from public,anon,authenticated,sgi_auth_broker;
grant execute on function sgi.account_command(uuid,uuid,text,uuid,jsonb,uuid) to sgi_auth_broker;
