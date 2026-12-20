-- Preserva a sessão do provedor e a coerência das referências até o commit.
create or replace function sgi.permission_allows(provider uuid,person uuid,action text,resource_org uuid,
  resource_unit uuid default null,owner_account uuid default null,sender_account uuid default null,recipient_account uuid default null)
returns boolean language plpgsql security invoker set search_path='' as $$
declare company uuid; account uuid; authority text;
begin
  select c.id into company from sgi.session_scope(provider,person) sc join sgi.companies c on c.id=sc.org_id
    where sc.role in ('admin','member') for share of c;
  if company is null or resource_org is distinct from company then return false; end if;
  select a.id,s.role into account,authority from sgi.sessions s
    join sgi.accounts a on (a.org_id,a.id,a.subject)=(s.org_id,s.account_id,s.subject)
    join sgi.identities i on i.subject=s.subject
    join auth.sessions ps on (ps.id,ps.user_id)=(s.provider_session_id,s.subject)
    join auth.users u on u.id=ps.user_id
    join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    where s.provider_session_id=provider and s.subject=person and s.org_id=company and s.revoked_at is null
    for share of a,s,i,ps,u,e;
  if account is null or not exists(select from sgi.session_scope(provider,person) sc where sc.org_id=company and sc.role=authority)
    then return false; end if;
  -- A fonte do domínio resolve o alvo; inclusive escopos Org recusam referências
  -- cruzadas passadas por engano pelo serviço, independentemente da ação.
  if resource_unit is not null and not exists(select from sgi.units u where (u.org_id,u.id)=(company,resource_unit)) then
    return false;
  end if;
  if exists(select from unnest(array[owner_account,sender_account,recipient_account]) supplied(id)
      where supplied.id is not null and not exists(select from sgi.accounts a where (a.org_id,a.id)=(company,supplied.id)))
    then return false; end if;
  if authority='admin' and action in ('employee.read','employee.write','project.manage','client.manage','audit.read') then
    return true;
  end if;
  return exists(select from sgi.permission_sources(company,account) s where s.permission=action and case s.scope
    when 'org' then true when 'lead' then true when 'unit' then s.unit_id=resource_unit
    when 'self' then account=owner_account when 'own_direct' then account=owner_account
    when 'party' then account in (sender_account,recipient_account) when 'to' then account=recipient_account else false end);
end $$;

-- Alertas antigos que aguardavam titular dão lugar a um único recálculo atual.
create or replace function sgi.membership_changed() returns trigger language plpgsql security invoker set search_path='' as $$
declare next_lead uuid;
begin
  if tg_op='UPDATE' and (new.revoked_at is null)=(old.revoked_at is null) then return new; end if;
  update sgi.groups set updated_at=clock_timestamp() where (org_id,id)=(new.org_id,new.group_id);
  if not new.exclusive_lead then return new; end if;
  next_lead:=sgi.current_lead(new.org_id);
  -- Alertas são recalculados a partir da condição vigente, nunca reencaminhados.
  update sgi.lead_outbox set state='completed' where org_id=new.org_id and kind='preventive.recalculate'
    and state='pending';
  if next_lead is not null then
    update sgi.lead_outbox set state='completed',recipient_id=next_lead where org_id=new.org_id
      and kind='preventive.recalculate' and state='waiting_for_lead';
  end if;
  update sgi.lead_outbox set recipient_id=next_lead,
    state=case when next_lead is null then 'waiting_for_lead'
      when kind='fleet.delete' and actor_id=next_lead then 'ineligible' else 'pending' end
    where org_id=new.org_id and kind<>'preventive.recalculate' and state in ('pending','waiting_for_lead','ineligible');
  if next_lead is not null then
    perform sgi.record_lead_obligation(new.org_id,new.id,'preventive.recalculate',null);
  end if;
  return new;
end $$;
