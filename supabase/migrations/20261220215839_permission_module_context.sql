-- O lançamento manual de hodômetro pertence à Manutenção Veicular (F02).
update sgi.permissions set capability_code='maintenance' where code='meter.write';

-- O aviso administrativo pergunta se é preciso conceder leitura por grupo.
-- A disponibilidade do módulo é verificada em separado ao consultar o relatório.
create function sgi.configured_report_reader(company uuid,account uuid) returns boolean
language sql stable security invoker set search_path='' as $$
  select exists(select from sgi.memberships m
    join sgi.groups g on (g.org_id,g.id)=(m.org_id,m.group_id)
    join sgi.grants r on (r.org_id,r.group_id)=(g.org_id,g.id)
    where (m.org_id,m.account_id)=(company,account) and m.revoked_at is null
      and g.deactivated_at is null and r.revoked_at is null and r.permission_code='report.read'
      and (not g.exclusive_lead or sgi.current_lead(company)=account)
      and (r.scope='org' or (r.scope='lead' and g.exclusive_lead)))
$$;
revoke all on function sgi.configured_report_reader(uuid,uuid) from public,anon,authenticated,sgi_auth_broker;

create or replace view sgi.account_directory with(security_invoker=true) as
select a.org_id,a.id,a.employee_id,e.name as full_name,e.unit_id,u.name as unit_name,
  au.email::text as email,a.state,a.login_enabled,a.revision,
  coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) order by g.name,g.id)
    from sgi.memberships m join sgi.groups g on (m.org_id,m.group_id)=(g.org_id,g.id)
    where m.org_id=a.org_id and m.account_id=a.id and m.revoked_at is null and g.deactivated_at is null),'[]') as groups,
  (a.state='active' and a.login_enabled and a.verified_at is not null and coalesce(d.is_finance and d.is_active,false)
    and not sgi.configured_report_reader(a.org_id,a.id)) as missing_report_read,
  sgi.account_change_summary(a.org_id,a.id) as identity_change
from sgi.accounts a join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
join sgi.units u on (u.org_id,u.id)=(e.org_id,e.unit_id)
join auth.users au on au.id=a.subject
left join sgi.departments d on (d.org_id,d.id)=(e.org_id,e.department_id);
