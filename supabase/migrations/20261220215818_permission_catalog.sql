-- Amplia o catálogo em uso pelas SPECs 05/06 sem substituir IDs de grupos ou vínculos.
alter table sgi.permissions add column capability_code text references sgi.capabilities(code);
create table sgi.permission_scopes (
  permission_code text not null references sgi.permissions(code),
  scope text not null check(scope in ('org','unit','self','own_direct','lead','party','to')),
  delegable boolean not null,
  primary key(permission_code,scope)
);
insert into sgi.permissions(code,allowed_scope,capability_code) values
  ('request.create','self','logistics'),('request.read','self','logistics'),('request.review','lead','logistics'),
  ('trip.usage','lead','logistics'),('protocol.read','party','logistics'),('protocol.receive','to','logistics'),
  ('fleet.read','org','vehicle_registry'),('fleet.write','org','vehicle_registry'),('fleet.delete','org','vehicle_registry'),
  ('service.read','org','maintenance'),('service.write','unit','maintenance'),('service.delete','unit','maintenance'),
  ('plan.write','unit','maintenance'),('meter.write','lead','vehicle_registry'),
  ('preventive.settings','lead','maintenance'),('preventive.alert','lead','maintenance'),
  ('allowance.decide','org','logistics_expenses'),('settlement.read','org','logistics_expenses'),
  ('settlement.write','org','logistics_expenses'),('report.read','org','allocation'),
  ('allocation.manage','lead','allocation'),('employee.read','org','employee_directory'),
  ('employee.write','org','employee_directory'),('client.manage','org',null),
  ('project.manage','org',null),('audit.read','org',null)
on conflict(code) do update set capability_code=excluded.capability_code;
insert into sgi.permission_scopes select code,allowed_scope,allowed_scope<>'lead' from sgi.permissions;
insert into sgi.permission_scopes values
  ('request.create','own_direct',false),('request.read','org',true),('service.write','org',true),
  ('service.delete','org',true),('plan.write','org',true),('report.read','lead',false);
alter table sgi.grants drop constraint grants_permission_code_scope_fkey,
  add foreign key(permission_code,scope) references sgi.permission_scopes(permission_code,scope),
  add column unit_id uuid, add foreign key(org_id,unit_id) references sgi.units(org_id,id),
  add check ((scope='unit')=(unit_id is not null));
create index grants_unit on sgi.grants(org_id,unit_id) where unit_id is not null;
drop index sgi.active_group_grant;
create unique index active_group_grant on sgi.grants(org_id,group_id,permission_code,scope,unit_id)
  nulls not distinct where revoked_at is null;

alter table sgi.groups add column template_code text check(template_code in
  ('requester','lead','local_manager','finance_evaluator','finance_reader','hr_manager')),
  add column revision bigint not null default 1,
  add column created_at timestamptz not null default statement_timestamp(),
  add column updated_at timestamptz not null default statement_timestamp(),
  add column deactivated_by uuid,
  add foreign key(org_id,deactivated_by) references sgi.accounts(org_id,id),
  add check(deactivated_by is null or deactivated_at is not null),
  add check(template_code is null or (template_code='lead')=exclusive_lead);
create unique index one_group_template on sgi.groups(org_id,template_code) where template_code is not null;
create index groups_page on sgi.groups(org_id,id);
create trigger revision_group before update on sgi.groups for each row execute function sgi.touch_revision();

-- O modelo local acompanha as filiais. Após editar seus grants, só as ações
-- ainda marcadas como padrão acompanham filiais criadas no futuro.
create table sgi.local_branch_defaults (
  org_id uuid not null, group_id uuid not null,
  permission_code text not null references sgi.permissions(code),
  primary key(org_id,group_id,permission_code),
  foreign key(org_id,group_id) references sgi.groups(org_id,id)
);
create function sgi.seed_permission_groups(company uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare spec record; team uuid; action text; part text; shared_scopes text[]:=array['protocol.read:party','protocol.receive:to'];
begin
  for spec in select * from (values
    ('requester','Solicitante',array['request.create:self','request.read:self']),
    ('lead','Gestor Geral de Frotas e Logística',array['request.create:own_direct','request.read:org','request.review:lead',
      'trip.usage:lead','fleet.read:org','fleet.write:org','fleet.delete:org','service.read:org','service.write:org',
      'service.delete:org','plan.write:org','meter.write:lead','preventive.settings:lead','preventive.alert:lead',
      'report.read:lead','allocation.manage:lead']),
    ('local_manager','Gerente local de Frotas e Logística',array['request.read:org','fleet.read:org','service.read:org']),
    ('finance_evaluator','Avaliador do Financeiro',array['allowance.decide:org']),
    ('finance_reader','Consulta do Financeiro',array['report.read:org']),
    ('hr_manager','Gerente de RH',array['employee.read:org','employee.write:org'])
  ) x(code,label,initial) loop
    team:=null;
    -- O único grupo que pode ser identificado sem confiar no rótulo é o reservado.
    if spec.code='lead' then
      update sgi.groups set template_code='lead' where org_id=company and exclusive_lead and template_code is null
        returning id into team;
    end if;
    if team is null then
      insert into sgi.groups(org_id,name,template_code,exclusive_lead,protected)
        values(company,spec.label,spec.code,spec.code='lead',spec.code='lead')
        on conflict do nothing returning id into team;
    end if;
    if team is null then continue; end if;
    foreach part in array (spec.initial || shared_scopes) loop
      insert into sgi.grants(org_id,group_id,permission_code,scope)
        values(company,team,split_part(part,':',1),split_part(part,':',2)) on conflict do nothing;
    end loop;
    if spec.code='local_manager' then
      foreach action in array array['service.write','plan.write'] loop
        insert into sgi.local_branch_defaults values(company,team,action);
        insert into sgi.grants(org_id,group_id,permission_code,scope,unit_id)
          select company,team,action,'unit',u.id from sgi.units u where u.org_id=company and u.kind='branch';
      end loop;
    end if;
  end loop;
end $$;
alter function sgi.seed_company_catalogs(uuid) rename to seed_reference_catalogs;
create function sgi.seed_company_catalogs(company uuid) returns void language plpgsql security invoker set search_path='' as $$
begin
  perform sgi.seed_reference_catalogs(company);
  perform sgi.seed_permission_groups(company);
end $$;
select sgi.seed_permission_groups(id) from sgi.companies where provisioning_state='complete' or
  exists(select from sgi.units u where u.org_id=sgi.companies.id and u.kind='headquarters');

create function sgi.extend_branch_grants() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.kind='branch' and (tg_op='INSERT' or old.kind is distinct from 'branch') then
    insert into sgi.grants(org_id,group_id,permission_code,scope,unit_id)
      select new.org_id,d.group_id,d.permission_code,'unit',new.id from sgi.local_branch_defaults d
      where d.org_id=new.org_id on conflict do nothing;
    update sgi.groups set updated_at=clock_timestamp() where org_id=new.org_id and template_code='local_manager'
      and exists(select from sgi.local_branch_defaults d where d.org_id=new.org_id);
  end if;
  return new;
end $$;
create trigger extend_branch_grants after insert or update of kind on sgi.units
  for each row execute function sgi.extend_branch_grants();

-- A tabela de presença mantém INSERT/DELETE como os eventos consumidos pelo Auth.
-- A trilha temporal registra períodos separados, inclusive uma segunda nomeação.
create table sgi.admin_terms (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, account_id uuid not null,
  from_at timestamptz, until_at timestamptz, granted_by uuid, revoked_by uuid,
  foreign key(org_id,account_id) references sgi.accounts(org_id,id),
  foreign key(org_id,granted_by) references sgi.accounts(org_id,id),
  foreign key(org_id,revoked_by) references sgi.accounts(org_id,id)
);
create unique index one_open_admin_term on sgi.admin_terms(org_id,account_id) where until_at is null;
insert into sgi.admin_terms(org_id,account_id,from_at)
  select aa.org_id,aa.account_id,(select min(pa.occurred_at) from sgi.platform_audit pa
    join sgi.provisioning p on p.org_id=pa.org_id and p.command_id=pa.command_key
    where (p.org_id,p.account_id)=(aa.org_id,aa.account_id) and pa.operation='initial_admin.configured')
  from sgi.authority_assignments aa;
create function sgi.track_admin_term() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='INSERT' then
    insert into sgi.admin_terms(org_id,account_id,from_at) values(new.org_id,new.account_id,clock_timestamp());
    return new;
  end if;
  update sgi.admin_terms set until_at=clock_timestamp() where org_id=old.org_id and account_id=old.account_id and until_at is null;
  return old;
end $$;
create trigger track_admin_term after insert or delete on sgi.authority_assignments for each row execute function sgi.track_admin_term();

-- Obrigações por cargo, sem endereço, payload de e-mail, agendamento ou envio.
create table sgi.lead_outbox (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references sgi.companies,
  event_id uuid not null, kind text not null check(kind in ('fleet.change','fleet.delete','preventive.recalculate')),
  channel text not null check(channel in ('in_app','email')), actor_id uuid, recipient_id uuid,
  state text not null check(state in ('waiting_for_lead','pending','ineligible','completed')),
  created_at timestamptz not null default clock_timestamp(), unique(org_id,event_id,channel),
  check(kind<>'preventive.recalculate' or channel='in_app'),
  check((state='waiting_for_lead')=(recipient_id is null)),
  foreign key(org_id,actor_id) references sgi.accounts(org_id,id),
  foreign key(org_id,recipient_id) references sgi.accounts(org_id,id)
);
create index lead_outbox_open on sgi.lead_outbox(org_id,state) where state<>'completed';
create function sgi.current_lead(company uuid) returns uuid language sql stable security invoker set search_path='' as $$
  select a.id from sgi.memberships m join sgi.accounts a on (a.org_id,a.id)=(m.org_id,m.account_id)
    join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    join sgi.units u on (u.org_id,u.id)=(e.org_id,e.unit_id)
    join sgi.companies c on c.id=a.org_id
    where m.org_id=company and m.exclusive_lead and m.revoked_at is null and u.kind='headquarters'
      and c.status='active' and a.state='active' and a.verified_at is not null and a.login_enabled
$$;
create function sgi.record_lead_obligation(company uuid,event_key uuid,event_kind text,event_actor uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare recipient uuid;
begin
  perform from sgi.companies c where c.id=company for share;
  -- Mesmo lock da troca voluntária e da vacância automática para não perder o despertar.
  perform from sgi.groups where org_id=company and exclusive_lead for update;
  recipient:=sgi.current_lead(company);
  insert into sgi.lead_outbox(org_id,event_id,kind,channel,actor_id,recipient_id,state)
  select company,event_key,event_kind,ch,event_actor,recipient,
    case when recipient is null then 'waiting_for_lead'
      when event_kind='fleet.delete' and event_actor=recipient then 'ineligible' else 'pending' end
    from unnest(case when event_kind='preventive.recalculate' then array['in_app'] else array['in_app','email'] end) ch
  on conflict(org_id,event_id,channel) do nothing;
end $$;
create function sgi.membership_changed() returns trigger language plpgsql security invoker set search_path='' as $$
declare next_lead uuid;
begin
  if tg_op='UPDATE' and (new.revoked_at is null)=(old.revoked_at is null) then return new; end if;
  update sgi.groups set updated_at=clock_timestamp() where (org_id,id)=(new.org_id,new.group_id);
  if not new.exclusive_lead then return new; end if;
  next_lead:=sgi.current_lead(new.org_id);
  -- Alertas são recalculados a partir da condição vigente, nunca reencaminhados.
  update sgi.lead_outbox set state='completed' where org_id=new.org_id and kind='preventive.recalculate'
    and state='pending';
  update sgi.lead_outbox set recipient_id=next_lead,
    state=case when next_lead is null then 'waiting_for_lead'
      when kind='fleet.delete' and actor_id=next_lead then 'ineligible' else 'pending' end
    where org_id=new.org_id and kind<>'preventive.recalculate' and state in ('pending','waiting_for_lead','ineligible');
  if next_lead is not null then
    perform sgi.record_lead_obligation(new.org_id,new.id,'preventive.recalculate',null);
  end if;
  return new;
end $$;
create trigger membership_changed after insert or update of revoked_at on sgi.memberships
  for each row execute function sgi.membership_changed();

do $$declare t text;
begin
  foreach t in array array['permission_scopes','local_branch_defaults','admin_terms','lead_outbox'] loop
    execute format('alter table sgi.%I enable row level security',t);
    execute format('revoke all on sgi.%I from public,anon,authenticated,sgi_auth_broker',t);
  end loop;
end $$;
revoke all on function sgi.seed_permission_groups(uuid),sgi.seed_company_catalogs(uuid),sgi.extend_branch_grants(),
  sgi.track_admin_term(),sgi.current_lead(uuid),sgi.record_lead_obligation(uuid,uuid,text,uuid),sgi.membership_changed()
  from public,anon,authenticated,sgi_auth_broker;
