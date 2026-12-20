-- Somente a categoria fechada pode sair da fronteira do provedor.
alter table sgi.platform_deliveries add column delivery_reason text
  check (delivery_reason in ('recipient_denied','ip_denied','rejected','rate_limited','unknown_acceptance'));

-- Retomar, conciliar ou executar um worker anterior invalida o motivo da tentativa passada.
create function sgi.clear_delivery_reason() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  new.delivery_reason := null;
  return new;
end $$;
revoke all on function sgi.clear_delivery_reason() from public, anon, authenticated, service_role, sgi_auth_broker;
create trigger clear_delivery_reason before update of state on sgi.platform_deliveries
for each row when (old.state is distinct from new.state) execute function sgi.clear_delivery_reason();

-- Mantém a RPC do worker anterior em operação durante a publicação.
create function public.sgi_finish_platform_delivery_v2(job uuid, outcome text, reference text, reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if (case outcome
        when 'accepted' then reason is null and nullif(btrim(reference),'') is not null and length(reference)<=256
        when 'uncertain' then reason='unknown_acceptance' and reference is null
        when 'retry' then reason='rate_limited' and reference is null
        when 'failed' then reason in ('recipient_denied','ip_denied','rejected') and reference is null
        else false end) is not true then raise exception 'INVALID_INPUT'; end if;
  perform 1 from sgi.platform_deliveries d where d.id=job and d.state='sending' for update;
  if not found then return; end if;
  perform public.sgi_finish_platform_delivery(job,outcome,reference);
  update sgi.platform_deliveries set delivery_reason=reason where id=job;
end $$;
revoke all on function public.sgi_finish_platform_delivery_v2(uuid,text,text,text)
  from public,anon,authenticated,sgi_auth_broker;
grant execute on function public.sgi_finish_platform_delivery_v2(uuid,text,text,text) to service_role;

-- Projeção opt-in; a lista, o detalhe legado e os recibos mantêm sua forma original.
create function sgi.platform_setup_status(provider uuid, actor uuid, target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform sgi.require_platform(provider,actor);
  select sgi.company_summary(c.id) || jsonb_build_object(
      'provision_job_state', j.state, 'delivery_reason', d.delivery_reason,
      'acceptance_confirmed', nullif(btrim(d.provider_ref),'') is not null or
        exists(select from sgi.platform_delivery_reconciliations r where r.delivery_id=d.id and r.accepted),
      'retry_allowed', coalesce(c.status='active' and p.generation=c.generation and j.generation=c.generation
        and (p.state='reserved' or (p.state='complete' and a.state='pending' and a.login_enabled
          and d.state in ('failed','cancelled'))),false))
  into result from sgi.companies c
  left join sgi.provisioning p on p.org_id=c.id
  left join sgi.account_provisions j on j.id=p.job_id
  left join sgi.accounts a on (a.org_id,a.id)=(p.org_id,p.account_id)
  left join sgi.platform_deliveries d on d.org_id=c.id and d.kind='first_access'
  where c.id=target;
  if not found then raise exception 'NOT_FOUND'; end if;
  return result;
end $$;
revoke all on function sgi.platform_setup_status(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function sgi.platform_setup_status(uuid,uuid,uuid) to sgi_auth_broker;
create or replace function sgi.resume_first_admin(provider uuid, actor uuid, company sgi.companies) returns void
language plpgsql security invoker set search_path='' as $$
declare reservation sgi.provisioning; job sgi.account_provisions;
begin
  if company.status<>'active' then raise exception 'COMPANY_SUSPENDED'; end if;
  select * into reservation from sgi.provisioning where org_id=company.id for update;
  if not found then raise exception 'STATE_CONFLICT'; end if;
  select * into strict job from sgi.account_provisions where id=reservation.job_id for update;
  if reservation.generation<>company.generation or job.generation<>company.generation then raise exception 'STATE_CONFLICT'; end if;
  if exists(select from auth.users u where u.id=actor and lower(u.email)=job.email) then raise exception 'ACTION_FORBIDDEN'; end if;
  if reservation.state='complete' then
    if not exists(select from sgi.accounts a where (a.org_id,a.id)=(company.id,reservation.account_id)
                  and a.state='pending' and a.login_enabled) then raise exception 'STATE_CONFLICT'; end if;
    if sgi.first_access_delivery(company.id) not in ('failed','cancelled') then raise exception 'STATE_CONFLICT'; end if;
    update sgi.provisioning set actor_session=provider,generation=company.generation where org_id=company.id;
    update sgi.account_provisions set actor=resume_first_admin.actor,actor_session=provider,generation=company.generation where id=job.id;
    perform sgi.queue_first_access(company.id,reservation.account_id,reservation.command_id);
  elsif job.state<>'pending' or not sgi.provision_allowed(job) then
    update sgi.provisioning set actor_session=provider,generation=company.generation where org_id=company.id;
    update sgi.account_provisions set actor=resume_first_admin.actor,actor_session=provider,generation=company.generation,
                                     state='pending',attempts=0 where id=job.id;
    perform pgmq.send('sgi_auth_codes',jsonb_build_object('job',job.id,'kind','provision'));
  end if;
end $$;
