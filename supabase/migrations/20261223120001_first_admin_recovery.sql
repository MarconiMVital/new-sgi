create or replace function sgi.platform_setup_status(provider uuid, actor uuid, target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform sgi.require_platform(provider,actor);
  select sgi.company_summary(c.id) || jsonb_build_object(
      'provision_job_state', j.state, 'delivery_reason', d.delivery_reason,
      'acceptance_confirmed', nullif(btrim(d.provider_ref),'') is not null or
        exists(select from sgi.platform_delivery_reconciliations r where r.delivery_id=d.id and r.accepted),
      'retry_allowed', coalesce(c.status='active'
        and (p.state='reserved' or (p.state='complete' and a.state='pending' and a.login_enabled
          and (d.state in ('failed','cancelled') or (d.state='pending' and d.generation<>c.generation)))),false))
  into result from sgi.companies c
  left join sgi.provisioning p on p.org_id=c.id
  left join sgi.account_provisions j on j.id=p.job_id
  left join sgi.accounts a on (a.org_id,a.id)=(p.org_id,p.account_id)
  left join sgi.platform_deliveries d on d.org_id=c.id and d.kind='first_access'
  where c.id=target;
  if not found then raise exception 'NOT_FOUND'; end if;
  return result;
end $$;

-- O comando já bloqueia a empresa e confere a revisão. A reserva conserva os IDs originais.
create or replace function sgi.resume_first_admin(provider uuid, actor uuid, company sgi.companies) returns void
language plpgsql security invoker set search_path='' as $$
declare reservation sgi.provisioning; job sgi.account_provisions; next_job uuid;
  existing_account sgi.accounts; target_subject uuid; delivery sgi.platform_deliveries;
begin
  perform sgi.require_platform(provider,actor);
  if company.status<>'active' then raise exception 'COMPANY_SUSPENDED'; end if;
  select * into reservation from sgi.provisioning where org_id=company.id for update;
  if not found then raise exception 'STATE_CONFLICT'; end if;
  select * into strict job from sgi.account_provisions where id=reservation.job_id for update;
  if (job.org_id,job.employee_id)<>(reservation.org_id,reservation.employee_id) or not exists(
    select from sgi.employees e join sgi.units u on (u.org_id,u.id)=(e.org_id,e.unit_id)
    where (e.org_id,e.id,u.id)=(company.id,reservation.employee_id,reservation.headquarters_id)
      and u.kind='headquarters') then raise exception 'STATE_CONFLICT'; end if;
  select u.id into target_subject from auth.users u where lower(u.email)=job.email for share;
  if target_subject in (actor,reservation.platform_actor) then raise exception 'ACTION_FORBIDDEN'; end if;
  select * into existing_account from sgi.accounts a where (a.org_id,a.employee_id)=(company.id,reservation.employee_id) for update;
  if found and (existing_account.subject is distinct from target_subject or existing_account.state<>'pending'
      or not existing_account.login_enabled) then raise exception 'STATE_CONFLICT'; end if;
  if exists(select from sgi.accounts a where (a.org_id,a.subject)=(company.id,target_subject)
      and a.employee_id<>reservation.employee_id) then raise exception 'STATE_CONFLICT'; end if;
  if reservation.state='complete' then
    if existing_account.id is distinct from reservation.account_id or not exists(
      select from sgi.authority_assignments where (org_id,account_id,kind)=(company.id,reservation.account_id,'company_admin')
    ) then raise exception 'STATE_CONFLICT'; end if;
    select * into delivery from sgi.platform_deliveries where org_id=company.id and kind='first_access' for update;
    if not found or (delivery.event_id,delivery.account_id,delivery.subject,delivery.destination)
      is distinct from (reservation.command_id,reservation.account_id,target_subject,job.email) then raise exception 'STATE_CONFLICT'; end if;
    if delivery.state='pending' and delivery.generation<>company.generation then
      update sgi.platform_deliveries set state='cancelled' where id=delivery.id;
    elsif delivery.state not in ('failed','cancelled') then raise exception 'STATE_CONFLICT'; end if;
    update sgi.provisioning set actor_session=provider,generation=company.generation where org_id=company.id;
    update sgi.account_provisions set actor=resume_first_admin.actor,actor_session=provider,generation=company.generation where id=job.id;
    perform sgi.queue_first_access(company.id,reservation.account_id,reservation.command_id);
  elsif job.state<>'pending' or reservation.generation<>company.generation or not sgi.provision_allowed(job) then
    -- Respostas atrasadas só podem finalizar o ID antigo. O worker da nova tentativa
    -- reutiliza o vínculo exato ainda pendente ao concluir o provisionamento.
    update sgi.account_provisions set state='cancelled' where id=job.id;
    insert into sgi.account_provisions(org_id,employee_id,actor,actor_session,generation,email)
      values(company.id,reservation.employee_id,actor,provider,company.generation,job.email) returning id into next_job;
    update sgi.provisioning set job_id=next_job,actor_session=provider,generation=company.generation where org_id=company.id;
    perform pgmq.send('sgi_auth_codes',jsonb_build_object('job',next_job,'kind','provision'));
  end if;
end $$;

create or replace function public.sgi_finish_provision(job uuid, allowed boolean) returns void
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
  -- Uma atribuição preexistente só pode ser conciliada com a mesma conta pendente,
  -- identificada pela reserva e pelo subject confirmado no provedor.
  if exists(select from sgi.authority_assignments aa where aa.org_id=p.org_id and not exists(
    select from sgi.accounts a where (a.org_id,a.id,a.employee_id,a.subject)=(p.org_id,aa.account_id,p.employee_id,person)
      and aa.kind='company_admin' and a.state='pending' and a.login_enabled
  )) then
    update sgi.account_provisions set state='failed' where id=job;
    return;
  end if;
  insert into sgi.identities(subject) values(person) on conflict do nothing;
  insert into sgi.accounts(org_id,employee_id,subject) values(p.org_id,p.employee_id,person) on conflict do nothing;
  -- Apenas o vínculo exato pode ser reutilizado. Conta ativa não ganha Admin por conciliação implícita.
  select a.id into account from sgi.accounts a where (a.org_id,a.employee_id,a.subject)=(p.org_id,p.employee_id,person)
      and a.state='pending' and a.login_enabled for update;
  if account is null then
    update sgi.account_provisions set state='failed' where id=job;
    return;
  end if;
  insert into sgi.authority_assignments(org_id,account_id,kind) values(p.org_id,account,'company_admin')
    on conflict (org_id,account_id,kind) do nothing;
  update sgi.provisioning set state='complete', account_id=account where job_id=job;
  update sgi.account_provisions set state='done' where id=job;
  update sgi.companies set provisioning_state='complete' where id=p.org_id;
  insert into sgi.platform_audit(org_id,platform_actor,operation,command_key,changed_values)
    values(p.org_id,p.actor,'initial_admin.configured',reservation.command_id,'{"provisioning_state":"complete"}');
  perform sgi.queue_first_access(p.org_id,account,reservation.command_id);
end $$;
