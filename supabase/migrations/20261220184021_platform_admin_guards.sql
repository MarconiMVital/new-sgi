-- Preservar a autoria histórica mesmo depois que o principal deixa a plataforma.
alter table sgi.provisioning drop constraint provisioning_platform_actor_fkey;
alter table sgi.provisioning add constraint provisioning_platform_actor_fkey
  foreign key(platform_actor) references sgi.identities(subject);

create or replace function sgi.company_summary(company uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare c sgi.companies; activated boolean; delivery text := 'none';
begin
  select * into strict c from sgi.companies where id=company;
  if c.provisioning_state='complete' then
    select exists(select from sgi.provisioning p join sgi.accounts a on (a.org_id,a.id)=(p.org_id,p.account_id)
                  where p.org_id=company and a.verified_at is not null and a.state='active' and a.login_enabled) into activated;
    delivery := sgi.first_access_delivery(company);
  end if;
  return jsonb_build_object('id',c.id,'company_code',c.company_code,'name',c.name,'cnpj',c.cnpj,
      'status',c.status,'revision',c.revision,'provisioning_state',
      case when c.provisioning_state='reconciliation' and exists(select from sgi.initial_migration_matches where org_id=company)
          and not exists(select from sgi.authority_assignments where org_id=company) then 'new' else c.provisioning_state end,
      'activated',coalesce(activated,false),'delivery_state',coalesce(delivery,'none'));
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
  if exists(select from sgi.authority_assignments where org_id=p.org_id) then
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
  insert into sgi.authority_assignments(org_id,account_id,kind) values(p.org_id,account,'company_admin');
  update sgi.provisioning set state='complete', account_id=account where job_id=job;
  update sgi.account_provisions set state='done' where id=job;
  update sgi.companies set provisioning_state='complete' where id=p.org_id;
  insert into sgi.platform_audit(org_id,platform_actor,operation,command_key,changed_values)
    values(p.org_id,p.actor,'initial_admin.configured',reservation.command_id,'{"provisioning_state":"complete"}');
  perform sgi.queue_first_access(p.org_id,account,reservation.command_id);
end $$;

-- O ciclo privado já agendado remove resultados ordinários vencidos. A configuração
-- única conserva só a chave, o digest e a referência: seu replay lê o estado vigente.
create index if not exists platform_receipts_expiry on sgi.platform_receipts(created_at)
  where operation<>'setup' or result<>'{}'::jsonb;
create or replace function sgi.expire_platform_receipts() returns void
language plpgsql security invoker set search_path='' as $$
declare cutoff timestamptz := statement_timestamp()-interval '24 hours';
begin
  delete from sgi.platform_receipts where created_at<=cutoff and operation<>'setup';
  update sgi.platform_receipts set result='{}'::jsonb
    where created_at<=cutoff and operation='setup' and result<>'{}'::jsonb;
end $$;
revoke all on function sgi.expire_platform_receipts() from public,anon,authenticated,sgi_auth_broker;
create or replace function sgi.wake_platform_worker() returns void language plpgsql security definer set search_path='' as $$
declare endpoint text; secret text;
begin
  perform sgi.expire_platform_receipts();
  -- O worker pode cair após o envio. Nunca repetir às cegas uma reserva expirada.
  update sgi.platform_deliveries set state='uncertain'
    where state='sending' and started_at < clock_timestamp()-interval '90 seconds';
  if not exists(select from pgmq.q_sgi_platform_mail where vt<=now()) then return; end if;
  select decrypted_secret into endpoint from vault.decrypted_secrets where name='sgi_platform_function_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name='sgi_job_secret';
  if endpoint is not null and length(secret)>=32 then
    perform net.http_post(url:=endpoint,body:='{}',headers:=jsonb_build_object(
      'Content-Type','application/json','x-sgi-job-secret',secret),timeout_milliseconds:=20000);
  end if;
end $$;
