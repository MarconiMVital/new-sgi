-- O handle pode ser definitivamente descartado sem apagar a evidência da tentativa.
alter table sgi.auth_challenges alter column handle_digest drop not null;
alter table sgi.auth_challenges add column rate_key text;
update sgi.auth_challenges set rate_key=id::text where rate_key is null;
alter table sgi.auth_challenges alter column rate_key set not null;

-- O login de conexão recebe uma senha pelo cofre de cada ambiente, fora das migrations.
create role sgi_auth_login login inherit nosuperuser nocreatedb nocreaterole nobypassrls;
grant sgi_auth_broker to sgi_auth_login;

-- O Admin vincula uma pessoa já cadastrada. A criação privilegiada no Auth ocorre no worker.
create table sgi.account_provisions (
 id uuid primary key default gen_random_uuid(), org_id uuid not null, employee_id uuid not null,
 actor uuid not null, actor_session uuid not null, generation bigint not null, email text not null,
 state text not null default 'pending' check(state in ('pending','done','cancelled','failed')),
 attempts int not null default 0, created_at timestamptz not null default now(),
 foreign key(org_id,employee_id) references sgi.employees(org_id,id)
);
create unique index provision_pending_employee on sgi.account_provisions(org_id,employee_id) where state='pending';
alter table sgi.account_provisions enable row level security;

create function sgi.request_account(provider uuid,person uuid,employee uuid,address text) returns boolean
language plpgsql security definer set search_path='' as $$
declare tenant uuid; epoch bigint; job uuid; existing sgi.account_provisions;
begin
 select s.org_id into tenant from sgi.session_scope(provider,person) s where s.role='admin';
 if tenant is null then return false; end if;
 select c.generation into epoch from sgi.companies c where c.id=tenant and c.status='active' for share;
 perform 1 from sgi.employees where (org_id,id)=(tenant,employee) for update;
 if not found or epoch is null then return false; end if;
 if exists(select from sgi.accounts where (org_id,employee_id)=(tenant,employee)) then
   return exists(select from sgi.accounts a join auth.users u on u.id=a.subject
     where (a.org_id,a.employee_id)=(tenant,employee) and lower(u.email)=lower(address));
 end if;
 select * into existing from sgi.account_provisions where (org_id,employee_id)=(tenant,employee) and state='pending';
 if found then return existing.email=lower(address) and existing.actor=person; end if;
 insert into sgi.account_provisions(org_id,employee_id,actor,actor_session,generation,email)
 values(tenant,employee,person,provider,epoch,lower(address)) returning id into job;
 perform pgmq.send('sgi_auth_codes',jsonb_build_object('job',job,'kind','provision'));
 return true;
end $$;

create function sgi.provision_allowed(p sgi.account_provisions) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from sgi.session_scope(p.actor_session,p.actor) s join sgi.companies c on c.id=s.org_id
 where s.role='admin' and s.org_id=p.org_id and c.generation=p.generation and c.status='active');
$$;
drop function public.sgi_read_auth_jobs();
create function public.sgi_read_auth_jobs()
returns table(message bigint, job uuid, kind text) language sql security definer set search_path='' as $$
 select m.msg_id,(m.message->>'job')::uuid,coalesce(m.message->>'kind','code') from pgmq.read('sgi_auth_codes',45,8) m;
$$;
create function public.sgi_begin_provision(job uuid)
returns table(email text, known boolean) language plpgsql security definer set search_path='' as $$
declare p sgi.account_provisions;
begin
 select * into p from sgi.account_provisions where id=job and state='pending' for update;
 if not found then return; end if;
 if not sgi.provision_allowed(p) or p.attempts>=3 then
   update sgi.account_provisions set state='cancelled' where id=job; return;
 end if;
 update sgi.account_provisions set attempts=attempts+1 where id=job;
 return query select p.email,exists(select from auth.users u where lower(u.email)=p.email);
end $$;
create function public.sgi_finish_provision(job uuid, allowed boolean) returns void
language plpgsql security definer set search_path='' as $$
declare p sgi.account_provisions; person uuid; account uuid;
begin
 select * into p from sgi.account_provisions where id=job and state='pending' for update;
 if not found then return; end if;
 perform sgi.lock_auth_context(p.actor,p.org_id);
 if not allowed or not sgi.provision_allowed(p) then
   update sgi.account_provisions set state='cancelled' where id=job; return;
 end if;
 select u.id into person from auth.users u where lower(u.email)=p.email;
 if person is null then raise exception 'Provisionamento pendente'; end if;
 insert into sgi.identities(subject) values(person) on conflict do nothing;
 insert into sgi.accounts(org_id,employee_id,subject) values(p.org_id,p.employee_id,person)
 on conflict do nothing returning id into account;
 update sgi.account_provisions set state=case when account is null then 'failed' else 'done' end where id=job;
 if account is not null then insert into sgi.auth_audit(event,org_id,actor) values('account.provisioned',p.org_id,p.actor); end if;
end $$;
revoke all on function sgi.request_account(uuid,uuid,uuid,text),sgi.provision_allowed(sgi.account_provisions),
 public.sgi_read_auth_jobs(),public.sgi_begin_provision(uuid),public.sgi_finish_provision(uuid,boolean) from public,anon,authenticated;
grant execute on function sgi.request_account(uuid,uuid,uuid,text) to sgi_auth_broker;
grant execute on function public.sgi_read_auth_jobs(),public.sgi_begin_provision(uuid),public.sgi_finish_provision(uuid,boolean) to service_role;
