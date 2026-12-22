-- A ação, o escopo, o grupo de origem e a unidade permanecem na mesma linha.
create function sgi.permission_sources(company uuid,account uuid)
returns table(permission text,scope text,unit_id uuid,unit_name text,group_id uuid,group_name text)
language sql stable security invoker set search_path='' as $$
  with recursive required(code,id) as (
    select c.code,c.id from sgi.capabilities c
    union select r.code,e.required_id from required r join sgi.capability_edges e on e.capability_id=r.id
  )
  select r.permission_code,r.scope,r.unit_id,ru.name,g.id,g.name from sgi.accounts a
    join sgi.companies c on c.id=a.org_id and c.status='active'
    join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    join sgi.units eu on (eu.org_id,eu.id)=(e.org_id,e.unit_id)
    join sgi.memberships m on (m.org_id,m.account_id)=(a.org_id,a.id) and m.revoked_at is null
    join sgi.groups g on (g.org_id,g.id)=(m.org_id,m.group_id) and g.deactivated_at is null
    join sgi.grants r on (r.org_id,r.group_id)=(g.org_id,g.id) and r.revoked_at is null
    join sgi.permissions p on p.code=r.permission_code
    left join sgi.units ru on (ru.org_id,ru.id)=(r.org_id,r.unit_id)
    where (a.org_id,a.id)=(company,account) and a.state='active' and a.verified_at is not null and a.login_enabled
      and (not g.exclusive_lead or eu.kind='headquarters')
      and (r.scope not in ('lead','own_direct') or g.exclusive_lead)
      and (r.scope<>'unit' or (ru.kind='branch' and
        (g.template_code is distinct from 'local_manager' or e.unit_id=r.unit_id)))
      and not exists(select from required req where req.code=p.capability_code and
        not exists(select from sgi.activations act where act.org_id=company and act.capability_id=req.id and act.enabled))
$$;

-- Entrada privada dos serviços de negócio: a empresa e os vínculos do recurso
-- vêm das linhas já relidas/travadas pelo serviço, nunca de parâmetros do navegador.
create function sgi.permission_allows(provider uuid,person uuid,action text,resource_org uuid,
  resource_unit uuid default null,owner_account uuid default null,sender_account uuid default null,recipient_account uuid default null)
returns boolean language plpgsql security invoker set search_path='' as $$
declare company uuid; account uuid; authority text;
begin
  select c.id into company from sgi.session_scope(provider,person) sc join sgi.companies c on c.id=sc.org_id
    where sc.role in ('admin','member') for share of c;
  if company is null or resource_org is distinct from company then return false; end if;
  select a.id,sc.role into account,authority from sgi.session_scope(provider,person) sc join sgi.accounts a on (a.org_id,a.subject)=(sc.org_id,person)
    join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id) where sc.org_id=company for share of a,e;
  if account is null then return false; end if;
  if authority='admin' and action in ('employee.read','employee.write','project.manage','client.manage','audit.read') then
    return true;
  end if;
  return exists(select from sgi.permission_sources(company,account) s where s.permission=action and case s.scope
    when 'org' then true when 'lead' then true when 'unit' then s.unit_id=resource_unit
    when 'self' then account=owner_account when 'own_direct' then account=owner_account
    when 'party' then account in (sender_account,recipient_account) when 'to' then account=recipient_account else false end);
end $$;

create function sgi.session_permissions(provider uuid,person uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor record;
begin
  select sc.*,a.id as account_id into actor from sgi.session_scope(provider,person) sc join sgi.accounts a
    on (a.org_id,a.subject)=(sc.org_id,person) where sc.role in ('admin','member');
  if not found then raise exception 'ACTION_FORBIDDEN'; end if;
  return jsonb_build_object('admin',actor.role='admin','lead',coalesce(sgi.current_lead(actor.org_id)=actor.account_id,false),
    'actions',(select coalesce(jsonb_agg(to_jsonb(s) order by permission,scope,unit_id,group_id),'[]') from
      sgi.permission_sources(actor.org_id,actor.account_id) s));
end $$;
create function sgi.session_permissions_revision(provider uuid,person uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare token text;
begin
  select encode(sha256(convert_to(jsonb_build_array(sc.context,sc.role,sc.unit_id,c.revision,
    (select jsonb_agg(jsonb_build_array(g.id,g.revision) order by g.id) from sgi.memberships m
      join sgi.groups g on (g.org_id,g.id)=(m.org_id,m.group_id)
      where (m.org_id,m.account_id)=(c.id,a.id) and m.revoked_at is null and g.deactivated_at is null))::text,'UTF8')),'hex')
    into token from sgi.session_scope(provider,person) sc join sgi.companies c on c.id=sc.org_id
      join sgi.accounts a on (a.org_id,a.subject)=(c.id,person) where sc.role in ('admin','member');
  if token is null then raise exception 'ACTION_FORBIDDEN'; end if;
  return token;
end $$;

create view sgi.permission_group_detail with(security_invoker=true) as
select g.org_id,g.id,g.name,g.revision,g.protected,g.exclusive_lead,g.template_code,
  g.deactivated_at is not null as deactivated,
  (select count(*) from sgi.memberships m where (m.org_id,m.group_id)=(g.org_id,g.id) and m.revoked_at is null) as member_count,
  (select coalesce(jsonb_agg(jsonb_build_object('permission',r.permission_code,'scope',r.scope,'unit_id',r.unit_id)
    order by r.permission_code,r.scope,r.unit_id),'[]') from sgi.grants r
    where (r.org_id,r.group_id)=(g.org_id,g.id) and r.revoked_at is null) as grants,
  case when g.exclusive_lead then sgi.current_lead(g.org_id) end as lead_account_id,
  case when g.exclusive_lead then (select count(*) from sgi.lead_outbox o where o.org_id=g.org_id and o.state='waiting_for_lead') end as waiting_count
from sgi.groups g;
create view sgi.permission_person with(security_invoker=true) as
select a.org_id,a.id,e.name as full_name,u.id as unit_id,u.name as unit_name,a.revision,a.state,a.login_enabled,
  (a.state='active' and a.verified_at is not null and a.login_enabled) as eligible,u.kind='headquarters' as at_hq,
  exists(select from sgi.authority_assignments t where (t.org_id,t.account_id)=(a.org_id,a.id)) as administrator
from sgi.accounts a join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
join sgi.units u on (u.org_id,u.id)=(e.org_id,e.unit_id);
revoke all on sgi.permission_group_detail,sgi.permission_person from public,anon,authenticated,sgi_auth_broker;

create function sgi.permission_read(company uuid,actor uuid,op text,target uuid,body jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; query_term text; after_id uuid; page_size int; purpose text;
begin
  if op in ('groups.get','groups.lead','permissions.list','finance.summary') then
    if body<>'{}'::jsonb or (op='groups.get')<>(target is not null) then raise exception 'INVALID_INPUT'; end if;
    if op='finance.summary' then
      select jsonb_build_object('missing_report_read',count(*)) into result from sgi.account_directory ad
        where ad.org_id=company and ad.missing_report_read;
    elsif op='permissions.list' then
      select coalesce(jsonb_agg(to_jsonb(c) order by code),'[]') into result from
        (select permission_code as code,array_agg(scope order by scope) as scopes
         from sgi.permission_scopes where delegable group by permission_code) c;
    else
      select to_jsonb(v)-'org_id' into result from sgi.permission_group_detail v
        where v.org_id=company and case when op='groups.lead' then v.exclusive_lead else v.id=target end;
      if result is null then raise exception 'NOT_FOUND'; end if;
    end if;
    return result;
  end if;
  if op not in ('groups.list','members.list','admins.list','selectors.accounts') or
    (op='members.list')<>(target is not null) or body-array['q','after','limit','purpose']<>'{}'::jsonb or
    (op='selectors.accounts')<>(body?'purpose') then raise exception 'INVALID_INPUT'; end if;
  if (body?'q' and (jsonb_typeof(body->'q')<>'string' or length(body->>'q')>160))
    or (body?'limit' and jsonb_typeof(body->'limit')<>'number') then raise exception 'INVALID_INPUT'; end if;
  query_term:=sgi.search_name(coalesce(body->>'q','')); after_id:=(body->>'after')::uuid;
  page_size:=coalesce((body->>'limit')::int,25); purpose:=body->>'purpose';
  if page_size not between 1 and 101 or (body?'purpose' and (purpose is null or purpose not in
    ('administrator','group_member','lead'))) then raise exception 'INVALID_INPUT'; end if;
  if op='groups.list' then
    select coalesce(jsonb_agg(to_jsonb(v)-'org_id' order by v.id),'[]') into result from
      (select g.* from sgi.permission_group_detail g where g.org_id=company and
        position(query_term in sgi.search_name(g.name))>0 and (after_id is null or g.id>after_id)
        order by g.id limit page_size) v;
  elsif op='admins.list' then
    with administrators as materialized (
      select p.*,exists(select from sgi.provisioning first_admin join sgi.accounts a
        on (a.org_id,a.id)=(first_admin.org_id,first_admin.account_id)
        where first_admin.org_id=company and first_admin.account_id=p.id and a.verified_at is null) as pending_first
      from sgi.permission_person p where p.org_id=company and p.administrator
    ), candidates as (
      select p.*,case when p.pending_first then 'pending_first'
        when not exists(select from administrators other where other.id<>p.id and other.eligible) then 'last_admin'
        when p.id=actor then 'self' end as removal_block from administrators p
      where (after_id is null or p.id>after_id) and position(query_term in sgi.search_name(p.full_name))>0
      order by p.id limit page_size
    )
    select coalesce(jsonb_agg(to_jsonb(v) order by v.id),'[]') into result from
      (select id,full_name,unit_id,unit_name,revision,state,login_enabled,removal_block is null as can_remove,removal_block
       from candidates) v;
  else
    if op='members.list' and not exists(select from sgi.groups g where (g.org_id,g.id)=(company,target)) then
      raise exception 'NOT_FOUND'; end if;
    select coalesce(jsonb_agg(to_jsonb(v) order by v.id),'[]') into result from
      (select p.id,p.full_name,p.unit_id,p.unit_name,p.revision,p.state,p.login_enabled from sgi.permission_person p
       where p.org_id=company and (after_id is null or p.id>after_id) and position(query_term in sgi.search_name(p.full_name))>0 and
        case op when 'members.list' then exists(select from sgi.memberships m where m.org_id=p.org_id and m.account_id=p.id
          and m.group_id=target and m.revoked_at is null)
          else case purpose when 'administrator' then p.eligible and not p.administrator when 'lead' then p.eligible and p.at_hq
            when 'group_member' then true else false end end order by p.id limit page_size) v;
  end if;
  return result;
end $$;

create function sgi.replace_group_grants(company uuid,team uuid,items jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare item jsonb; action text; wanted_scope text; branch uuid;
begin
  if jsonb_typeof(items) is distinct from 'array' then raise exception 'VALIDATION_FAILED'; end if;
  for item in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(item)<>'object' or item-array['permission','scope','unit_id']<>'{}'::jsonb
      or not (item?&array['permission','scope']) then raise exception 'VALIDATION_FAILED'; end if;
    action:=item->>'permission'; wanted_scope:=item->>'scope'; branch:=(item->>'unit_id')::uuid;
    if not exists(select from sgi.permission_scopes s where (s.permission_code,s.scope)=(action,wanted_scope) and s.delegable)
      or (wanted_scope='unit')<>(branch is not null)
      or (branch is not null and not exists(select from sgi.units u where (u.org_id,u.id)=(company,branch) and u.kind='branch'))
      then raise exception 'VALIDATION_FAILED'; end if;
  end loop;
  if exists(select from jsonb_to_recordset(items) as i(permission text,scope text,unit_id uuid)
      group by permission,scope,unit_id having count(*)>1) then raise exception 'VALIDATION_FAILED'; end if;
  -- Apenas diferenças fecham períodos de vigência. O restante conserva sua origem.
  update sgi.grants g set revoked_at=clock_timestamp() where (g.org_id,g.group_id)=(company,team) and g.revoked_at is null
    and not exists(select from jsonb_to_recordset(items) as i(permission text,scope text,unit_id uuid)
      where (i.permission,i.scope)=(g.permission_code,g.scope) and i.unit_id is not distinct from g.unit_id);
  insert into sgi.grants(org_id,group_id,permission_code,scope,unit_id)
    select company,team,i.permission,i.scope,i.unit_id from jsonb_to_recordset(items) as i(permission text,scope text,unit_id uuid)
    on conflict do nothing;
  delete from sgi.local_branch_defaults d where (d.org_id,d.group_id)=(company,team)
    and not exists(select from jsonb_to_recordset(items) as i(permission text,scope text,unit_id uuid)
        where i.permission=d.permission_code and i.scope='unit');
end $$;

create function sgi.write_permission_group(company uuid,actor uuid,op text,target uuid,member uuid,body jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare team sgi.groups; current_revision bigint; existing uuid; expected uuid; successor uuid;
begin
  if op='groups.create' then
    if target is not null or member is not null or body-array['name','grants']<>'{}'::jsonb
      or not(body?&array['name','grants']) then raise exception 'INVALID_INPUT'; end if;
  else
    if target is null or (op in ('members.add','members.remove'))<>(member is not null)
      or jsonb_typeof(body->'revision') is distinct from 'number' or coalesce(body->>'revision','')!~'^[1-9][0-9]{0,15}$'
      then raise exception 'INVALID_INPUT'; end if;
    select * into team from sgi.groups where (org_id,id)=(company,target) for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    if op<>'lead.set' and team.revision<>(body->>'revision')::bigint then raise exception 'STALE_REVISION'; end if;
    if team.deactivated_at is not null or (team.exclusive_lead or team.protected)<>(op='lead.set') then
      raise exception 'STATE_CONFLICT'; end if;
  end if;
  if op='groups.create' or body?'name' then
    if jsonb_typeof(body->'name') is distinct from 'string' or length(btrim(body->>'name')) not between 1 and 200 then
      raise exception 'VALIDATION_FAILED'; end if;
  end if;
  case op
    when 'groups.create' then
      insert into sgi.groups(org_id,name) values(company,btrim(body->>'name')) returning * into team;
      perform sgi.replace_group_grants(company,team.id,body->'grants');
    when 'groups.update' then
      if body-array['name','grants','revision']<>'{}'::jsonb or not(body?|array['name','grants']) then raise exception 'INVALID_INPUT'; end if;
      if body?'grants' then perform sgi.replace_group_grants(company,team.id,body->'grants'); end if;
      update sgi.groups set name=coalesce(btrim(body->>'name'),name) where (org_id,id)=(company,team.id);
    when 'groups.deactivate' then
      if body-array['revision']<>'{}'::jsonb then raise exception 'INVALID_INPUT'; end if;
      if team.template_code is not null then raise exception 'STATE_CONFLICT'; end if;
      update sgi.memberships set revoked_at=clock_timestamp() where (org_id,group_id)=(company,target) and revoked_at is null;
      update sgi.grants set revoked_at=clock_timestamp() where (org_id,group_id)=(company,target) and revoked_at is null;
      update sgi.groups set deactivated_at=clock_timestamp(),deactivated_by=actor where (org_id,id)=(company,target);
    when 'members.add','members.remove' then
      if body-array['revision']<>'{}'::jsonb then raise exception 'INVALID_INPUT'; end if;
      if not exists(select from sgi.accounts a where (a.org_id,a.id)=(company,member) for share) then raise exception 'NOT_FOUND'; end if;
      if op='members.add' then
        insert into sgi.memberships(org_id,group_id,account_id) values(company,target,member) on conflict do nothing;
      else
        update sgi.memberships set revoked_at=clock_timestamp() where (org_id,group_id,account_id)=(company,target,member)
          and revoked_at is null;
      end if;
    when 'lead.set' then
      if not team.exclusive_lead or body-array['revision','expected_member_id','next_member_id']<>'{}'::jsonb
        or not(body?&array['expected_member_id','next_member_id']) then raise exception 'INVALID_INPUT'; end if;
      expected:=(body->>'expected_member_id')::uuid; successor:=(body->>'next_member_id')::uuid;
      select m.account_id into existing from sgi.memberships m where (m.org_id,m.group_id)=(company,target)
        and m.exclusive_lead and m.revoked_at is null for update;
      if existing is distinct from expected then raise exception 'LEAD_CONFLICT'; end if;
      if team.revision<>(body->>'revision')::bigint then raise exception 'STALE_REVISION'; end if;
      if successor is not null then
        perform from sgi.accounts a join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
          join sgi.units u on (u.org_id,u.id)=(e.org_id,e.unit_id)
          where (a.org_id,a.id)=(company,successor) and a.state='active' and a.verified_at is not null
            and a.login_enabled and u.kind='headquarters' for share of a,e,u;
        if not found then raise exception 'VALIDATION_FAILED'; end if;
      end if;
      if existing is distinct from successor then
        update sgi.memberships set revoked_at=clock_timestamp() where (org_id,group_id,account_id)=(company,target,existing)
          and exclusive_lead and revoked_at is null;
        if successor is not null then
          insert into sgi.memberships(org_id,group_id,account_id,exclusive_lead) values(company,target,successor,true);
        end if;
      end if;
    else raise exception 'INVALID_INPUT';
  end case;
  select g.revision into current_revision from sgi.groups g where g.id=team.id and g.org_id=company;
  return jsonb_build_object('id',team.id,'revision',current_revision) || case
    when op in ('members.add','members.remove') then
      jsonb_build_object('group_id',team.id,'account_id',member,'active',op='members.add')
    when op='lead.set' then jsonb_build_object('lead_account_id',sgi.current_lead(company),
      'waiting_count',(select count(*) from sgi.lead_outbox o where o.org_id=company and o.state='waiting_for_lead'))
    else '{}'::jsonb end;
end $$;

create function sgi.write_administrator(company uuid,actor uuid,op text,target uuid,body jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare a sgi.accounts; assigned boolean; opened_term uuid;
begin
  if target is null or body-array['revision']<>'{}'::jsonb or jsonb_typeof(body->'revision') is distinct from 'number'
    or coalesce(body->>'revision','')!~'^[1-9][0-9]{0,15}$' then raise exception 'INVALID_INPUT'; end if;
  select * into a from sgi.accounts where (org_id,id)=(company,target) for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if a.revision<>(body->>'revision')::bigint then raise exception 'STALE_REVISION'; end if;
  if actor=target then
    if op='admins.remove' then perform sgi.require_remaining_admin(company,target); end if;
    raise exception 'ACTION_FORBIDDEN';
  end if;
  select exists(select from sgi.authority_assignments t where (t.org_id,t.account_id)=(company,target)) into assigned;
  if op='admins.add' then
    if a.state<>'active' or a.verified_at is null or not a.login_enabled then raise exception 'VALIDATION_FAILED'; end if;
    if not assigned then
      insert into sgi.authority_assignments(org_id,account_id,kind) values(company,target,'company_admin');
      update sgi.admin_terms set granted_by=actor where (org_id,account_id)=(company,target) and until_at is null;
    end if;
  elsif op='admins.remove' then
    if assigned then
      perform sgi.require_remaining_admin(company,target);
      select id into strict opened_term from sgi.admin_terms where (org_id,account_id)=(company,target) and until_at is null;
      delete from sgi.authority_assignments where (org_id,account_id,kind)=(company,target,'company_admin');
      update sgi.admin_terms set revoked_by=actor where id=opened_term;
    end if;
  else raise exception 'INVALID_INPUT'; end if;
  if assigned is distinct from (op='admins.add') then
    update sgi.accounts set updated_at=clock_timestamp() where (org_id,id)=(company,target) returning * into a;
  end if;
  return jsonb_build_object('id',a.id,'revision',a.revision,'administrator',op='admins.add');
end $$;

create function sgi.permissions_command(provider uuid,person uuid,operation text,target uuid,account_target uuid,payload jsonb,command_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ctx record; writing boolean; result jsonb; fingerprint bytea; receipt sgi.command_receipts; before_state jsonb; after_state jsonb;
  resource uuid; audit_context jsonb;
begin
  writing:=operation in ('groups.create','groups.update','groups.deactivate','members.add','members.remove','lead.set','admins.add','admins.remove');
  select * into strict ctx from sgi.account_admin(provider,person,writing);
  if jsonb_typeof(payload) is distinct from 'object' or operation is null or writing<>(command_key is not null) then
    raise exception 'INVALID_INPUT'; end if;
  if not writing then
    if account_target is not null then raise exception 'INVALID_INPUT'; end if;
    return sgi.permission_read(ctx.org_id,ctx.account_id,operation,target,payload);
  end if;
  fingerprint:=sha256(convert_to(jsonb_build_array(target,account_target,payload)::text,'UTF8'));
  delete from sgi.command_receipts r where r.org_id=ctx.org_id and r.actor_id=ctx.account_id and r.created_at<=clock_timestamp()-interval '24 hours';
  select r.* into receipt from sgi.command_receipts r where (r.org_id,r.actor_id,r.operation,r.command_key)=
    (ctx.org_id,ctx.account_id,permissions_command.operation,permissions_command.command_key);
  if found then
    if receipt.input_digest<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return receipt.result;
  end if;
  if operation in ('admins.add','admins.remove') then
    if account_target is not null then raise exception 'INVALID_INPUT'; end if;
    select jsonb_build_object('administrator',p.administrator,'revision',p.revision) into before_state
      from sgi.permission_person p where (p.org_id,p.id)=(ctx.org_id,target);
    result:=sgi.write_administrator(ctx.org_id,ctx.account_id,operation,target,payload);
    select jsonb_build_object('administrator',p.administrator,'revision',p.revision) into after_state
      from sgi.permission_person p where (p.org_id,p.id)=(ctx.org_id,target);
  else
    if target is not null then
      select jsonb_build_object('name',v.name,'grants',v.grants,'deactivated',v.deactivated,'lead_account_id',v.lead_account_id,
          'member_count',v.member_count,'revision',v.revision) into before_state
        from sgi.permission_group_detail v where (v.org_id,v.id)=(ctx.org_id,target);
    end if;
    result:=sgi.write_permission_group(ctx.org_id,ctx.account_id,operation,target,account_target,payload);
    select jsonb_build_object('name',v.name,'grants',v.grants,'deactivated',v.deactivated,'lead_account_id',v.lead_account_id,
        'member_count',v.member_count,'revision',v.revision) into after_state
      from sgi.permission_group_detail v where (v.org_id,v.id)=(ctx.org_id,(result->>'id')::uuid);
  end if;
  if before_state is distinct from after_state then
    audit_context:=jsonb_build_object('previous',before_state,'current',after_state);
    if account_target is not null then audit_context:=audit_context||jsonb_build_object('member_id',account_target); end if;
    resource:=(result->>'id')::uuid;
    insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
      values(ctx.org_id,ctx.account_id,operation,resource,(result->>'revision')::bigint,command_key,audit_context);
  end if;
  insert into sgi.command_receipts(org_id,actor_id,operation,command_key,input_digest,result)
    values(ctx.org_id,ctx.account_id,operation,command_key,fingerprint,result);
  return result;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then raise exception 'VALIDATION_FAILED';
end $$;

revoke all on function sgi.permission_sources(uuid,uuid),sgi.permission_allows(uuid,uuid,text,uuid,uuid,uuid,uuid,uuid),
  sgi.session_permissions(uuid,uuid),sgi.session_permissions_revision(uuid,uuid),sgi.permission_read(uuid,uuid,text,uuid,jsonb),
  sgi.replace_group_grants(uuid,uuid,jsonb),sgi.write_permission_group(uuid,uuid,text,uuid,uuid,jsonb),
  sgi.write_administrator(uuid,uuid,text,uuid,jsonb),sgi.permissions_command(uuid,uuid,text,uuid,uuid,jsonb,uuid)
  from public,anon,authenticated,sgi_auth_broker;
grant execute on function sgi.session_permissions(uuid,uuid),sgi.session_permissions_revision(uuid,uuid),
  sgi.permissions_command(uuid,uuid,text,uuid,uuid,jsonb,uuid) to sgi_auth_broker;

-- Preserva o contrato da SPEC 05 e a projeção financeira da SPEC 06. Só esses
-- consumidores sem recurso podem usar a consulta; Unit e Party exigem o registro.
create or replace function sgi.directory_has_grant(company uuid,account uuid,permission text) returns boolean
language sql security invoker set search_path='' as $$
  select exists(select from sgi.permission_sources(company,account) s where s.permission=directory_has_grant.permission
    and case when s.permission in ('employee.read','employee.write') then s.scope='org'
      when s.permission='request.create' then s.scope in ('self','own_direct')
      when s.permission='report.read' then s.scope in ('org','lead') else false end);
$$;
