-- O detalhe conserva a condição financeira mesmo para um registro em edição.
create or replace view sgi.directory_employees with (security_invoker=true) as
  select e.org_id,e.id,e.name as full_name,e.unit_id,u.name as unit_name,e.department_id,d.name as department_name,
    e.corporate_email,coalesce(a.state,'none') as account_state,e.revision,coalesce(d.is_finance,false) as department_is_finance
  from sgi.employees e join sgi.units u on (u.org_id,u.id)=(e.org_id,e.unit_id)
  left join sgi.departments d on (d.org_id,d.id)=(e.org_id,e.department_id)
  left join sgi.accounts a on (a.org_id,a.employee_id)=(e.org_id,e.id);
