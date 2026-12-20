-- Projeção solicitada pela nova tela. A leitura anterior da conta conserva seu contrato.
create function sgi.account_detail_v2(provider uuid, person uuid, target uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare scope record; result jsonb; delivery text; verified boolean;
begin
  select * into strict scope from sgi.account_admin(provider,person,false);
  result := sgi.account_read(scope.org_id,'get',target,'{}');
  select a.verified_at is not null into strict verified from sgi.accounts a
    where (a.org_id,a.id)=(scope.org_id,target);
  if result->'identity_change' <> 'null'::jsonb then
    select last_mail.state into delivery from sgi.account_identity_changes x
      left join lateral (
        select case when d.state='accepted' and nullif(btrim(d.provider_ref),'') is null
          then 'unverified' else d.state end as state from sgi.auth_challenges h join sgi.auth_deliveries d on d.challenge_id=h.id
        where h.change_id=x.id order by h.created_at desc,h.id desc limit 1
      ) last_mail on true
      where (x.org_id,x.account_id)=(scope.org_id,target) order by x.created_at desc,x.id desc limit 1;
    result := jsonb_set(result,'{identity_change,delivery}',coalesce(to_jsonb(delivery),'null'));
  end if;
  return result || jsonb_build_object('is_verified',verified,'lead_impact',coalesce(sgi.current_lead(scope.org_id)=target,false));
end $$;

-- A Edge publica a política corrente após autenticar o job. O broker não pode ler os resumos.
create table sgi.account_recipient_policy (
  singleton boolean primary key default true check (singleton),
  digests text[], valid_until timestamptz, next_refresh timestamptz not null default now()
);
alter table sgi.account_recipient_policy enable row level security;
revoke all on sgi.account_recipient_policy from public,anon,authenticated,sgi_auth_broker,service_role;
insert into sgi.account_recipient_policy(singleton) values(true);

create function public.sgi_sync_account_recipients(recipient_digests text[]) returns void
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from unnest(recipient_digests) h where h is null or h !~ '^[a-f0-9]{64}$') then
    raise exception 'INVALID_INPUT';
  end if;
  update sgi.account_recipient_policy set digests=recipient_digests,
    valid_until=clock_timestamp()+interval '5 minutes', next_refresh=clock_timestamp()+interval '3 minutes'
    where singleton;
end $$;
revoke all on function public.sgi_sync_account_recipients(text[]) from public,anon,authenticated,sgi_auth_broker;
grant execute on function public.sgi_sync_account_recipients(text[]) to service_role;

-- Acordar o mesmo worker quando a política precisar ser renovada, mesmo com fila vazia.
-- O relógio de nova tentativa avança também em indisponibilidade de Vault, rede ou Edge.
create or replace function sgi.wake_auth_worker() returns void language plpgsql security definer set search_path='' as $$
declare endpoint text; secret text;
begin
  if not exists(select from pgmq.q_sgi_auth_codes where vt<=now()) then
    update sgi.account_recipient_policy set next_refresh=clock_timestamp()+interval '1 minute'
      where singleton and next_refresh<=clock_timestamp();
    if not found then return; end if;
  end if;
  select decrypted_secret into endpoint from vault.decrypted_secrets where name='sgi_auth_function_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name='sgi_job_secret';
  if endpoint is not null and length(secret)>=32 then
    perform net.http_post(url:=endpoint,body:='{}',headers:=jsonb_build_object('Content-Type','application/json','x-sgi-job-secret',secret),timeout_milliseconds:=15000);
  end if;
end $$;

-- Consultar a política após validar o Admin. Recibos anteriores continuam recuperáveis.
create function sgi.account_delivery_command(provider uuid, person uuid, op text, target uuid,
  payload jsonb, command_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare scope record; operation_name text; allowed boolean;
begin
  select * into strict scope from sgi.account_admin(provider,person,true);
  if op is null or op not in ('create','change') or command_key is null then raise exception 'INVALID_INPUT'; end if;
  operation_name := case op when 'create' then 'accounts.create' else 'accounts.change_login' end;
  if not exists (
    select from sgi.command_receipts r where (r.org_id,r.actor_id,r.operation,r.command_key)=
      (scope.org_id,scope.account_id,operation_name,account_delivery_command.command_key)
      and r.created_at>clock_timestamp()-interval '24 hours'
  ) then
    select encode(sha256(convert_to(lower(btrim(payload->>'email')),'UTF8')),'hex')=any(p.digests)
      into allowed from sgi.account_recipient_policy p where p.singleton and p.valid_until>clock_timestamp();
    if allowed is null then raise exception 'DEPENDENCY_UNAVAILABLE'; end if;
    if not allowed then raise exception 'RECIPIENT_NOT_ALLOWED'; end if;
  end if;
  if op='change' then return sgi.request_identity_change(provider,person,target,payload,command_key); end if;
  return sgi.account_command(provider,person,op,target,payload,command_key);
end $$;

revoke all on function sgi.account_detail_v2(uuid,uuid,uuid),sgi.account_delivery_command(uuid,uuid,text,uuid,jsonb,uuid)
  from public,anon,authenticated;
grant execute on function sgi.account_detail_v2(uuid,uuid,uuid),sgi.account_delivery_command(uuid,uuid,text,uuid,jsonb,uuid)
  to sgi_auth_broker;
