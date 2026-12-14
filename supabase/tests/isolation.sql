-- Executar somente no banco local descartável. O modelo reduzido existe até o rollback.
begin;
set local plpgsql.check_asserts = on;
set local timezone = 'America/Sao_Paulo';

do $test$
begin
  assert not has_schema_privilege('anon', 'sgi', 'usage');
  assert not has_schema_privilege('authenticated', 'sgi', 'usage');
  assert not has_function_privilege('authenticated', 'sgi.touch_revision()', 'execute');
end;
$test$;

-- A mesma identidade possui vínculos em A e B. O terceiro login não tem sessão no SGI.
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000001');
insert into auth.sessions(id, user_id)
select ('20000000-0000-4000-8000-00000000000' || n)::uuid, '10000000-0000-4000-8000-000000000001'
from generate_series(1,3) n;

create table sgi.probe_companies (id text primary key, active boolean, generation int);
create table sgi.probe_accounts (
  org_id text references sgi.probe_companies, id int, subject uuid, enabled boolean,
  primary key (org_id, id), unique (org_id, subject)
);
create table sgi.probe_sessions (
  provider_session_id uuid primary key, org_id text, account_id int, generation int,
  revoked boolean default false, issued_at timestamptz default now(), activity_at timestamptz default now(),
  foreign key (org_id, account_id) references sgi.probe_accounts
);
create table sgi.probe_records (
  org_id text, id int, account_id int, cents bigint not null,
  revision int not null default 0, created_at timestamptz default now(), updated_at timestamptz default now(),
  primary key (org_id, id),
  foreign key (org_id, account_id) references sgi.probe_accounts
);
create trigger bump_revision before update on sgi.probe_records
  for each row execute function sgi.touch_revision();

insert into sgi.probe_companies values ('A',true,1), ('B',true,1);
insert into sgi.probe_accounts values
  ('A',11,'10000000-0000-4000-8000-000000000001',true),
  ('B',22,'10000000-0000-4000-8000-000000000001',true),
  ('A',33,'10000000-0000-4000-8000-000000000002',true);
insert into sgi.probe_sessions (provider_session_id, org_id, account_id, generation) values
  ('20000000-0000-4000-8000-000000000001','A',11,1),
  ('20000000-0000-4000-8000-000000000002','B',22,1);
insert into sgi.probe_records (org_id,id,account_id,cents) values
  ('A',1,11,1100), ('A',2,11,1200), ('A',3,11,1300), ('A',4,33,4100), ('B',1,22,2200);

-- Sem parâmetros de empresa. A sessão emitida pelo provedor precisa de autorização interna.
create function sgi.probe_scope() returns table(org_id text, account_id int)
language sql stable security definer set search_path = '' as $scope$
  select s.org_id, s.account_id from sgi.probe_sessions s
  join auth.sessions p on p.id = s.provider_session_id
  join sgi.probe_accounts a on (a.org_id, a.id) = (s.org_id, s.account_id)
  join sgi.probe_companies c on c.id = s.org_id
  where p.id::text = (auth.jwt()->>'session_id') and p.user_id = auth.uid()
    and a.subject = p.user_id and a.enabled and c.active and c.generation = s.generation
    and not s.revoked and s.activity_at > statement_timestamp() - interval '30 minutes'
    and s.issued_at > statement_timestamp() - interval '12 hours'
$scope$;

alter table sgi.probe_companies enable row level security;
alter table sgi.probe_accounts enable row level security;
alter table sgi.probe_sessions enable row level security;
alter table sgi.probe_records enable row level security;
create policy own_records on sgi.probe_records for all to authenticated
using ((org_id,account_id) in (select * from sgi.probe_scope()))
with check ((org_id,account_id) in (select * from sgi.probe_scope()));
revoke all on function sgi.probe_scope() from public;
grant usage on schema sgi to authenticated;
grant execute on function sgi.probe_scope() to authenticated;
grant select, update(cents), insert on sgi.probe_records to authenticated;

-- Contrato reduzido de escrita. Os comprovantes, o histórico e a outbox não têm acesso direto.
create table sgi.probe_receipts (
  org_id text, actor int, command_key int, record_id int, expected int, amount bigint, result int,
  primary key (org_id, actor, command_key)
);
create table sgi.probe_audit (org_id text, actor int, record_id int, revision int);
create table sgi.probe_outbox (
  org_id text, record_id int, revision int, unique(org_id,record_id,revision),
  foreign key (org_id,record_id) references sgi.probe_records
);
alter table sgi.probe_receipts enable row level security;
alter table sgi.probe_audit enable row level security;
alter table sgi.probe_outbox enable row level security;

create function sgi.probe_change(target int, expected_revision int, amount_cents bigint, request_key int)
returns int language plpgsql security definer set search_path = '' as $command$
declare
  scope record;
  prior sgi.probe_receipts%rowtype;
  next_revision int;
begin
  select * into scope from sgi.probe_scope();
  if not found then raise insufficient_privilege; end if;
  perform 1 from sgi.probe_records r
    where (r.org_id,r.account_id,r.id) = (scope.org_id, scope.account_id, target) for update;
  if not found then raise insufficient_privilege; end if;

  select * into prior from sgi.probe_receipts
    where (org_id,actor,command_key) = (scope.org_id,scope.account_id,request_key);
  if found then
    if (prior.record_id,prior.expected,prior.amount) is distinct from (target,expected_revision,amount_cents)
      then raise unique_violation; end if;
    return prior.result;
  end if;

  update sgi.probe_records set cents = amount_cents
    where (org_id,account_id,id,revision) = (scope.org_id,scope.account_id,target,expected_revision)
    returning revision into next_revision;
  if not found then raise serialization_failure; end if;
  insert into sgi.probe_receipts values
    (scope.org_id,scope.account_id,request_key,target,expected_revision,amount_cents,next_revision);
  insert into sgi.probe_audit values (scope.org_id,scope.account_id,target,next_revision);
  insert into sgi.probe_outbox values (scope.org_id,target,next_revision);
  return next_revision;
end;
$command$;
revoke all on function sgi.probe_change(int,int,bigint,int) from public;
grant execute on function sgi.probe_change(int,int,bigint,int) to authenticated;
-- Induzir falha no último passo de uma gravação para verificar a atomicidade.
insert into sgi.probe_outbox values ('A',2,1);

do $test$
begin
  begin
    insert into sgi.probe_records(org_id,id,account_id,cents) values ('A',5,11,500),('A',6,22,600);
    raise exception 'Vínculo entre empresas aceito';
  exception when foreign_key_violation then null; end;
  assert not exists (select 1 from sgi.probe_records where id = 5);
  begin
    update sgi.probe_records set org_id = 'B' where id = 2;
    raise exception 'Empresa alterada';
  exception when check_violation then null; end;
end;
$test$;

set local role anon;
do $test$
begin
  begin
    perform 1 from sgi.probe_records;
    raise exception 'Leitura anônima';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","session_id":"20000000-0000-4000-8000-000000000003","org_id":"A"}';
do $test$ begin assert not exists (select 1 from sgi.probe_records); end; $test$;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","session_id":"20000000-0000-4000-8000-000000000001"}';
do $test$ begin assert not exists (select 1 from sgi.probe_records); end; $test$;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","session_id":"20000000-0000-4000-8000-000000000001","org_id":"B","user_metadata":{"admin":true}}';
do $test$
begin
  assert (select count(*)=3 and sum(cents)=3600 from sgi.probe_records);
  assert not exists (select 1 from sgi.probe_records where org_id = 'B' or account_id = 33);
  update sgi.probe_records set cents=1 where org_id = 'B';
  assert not found;
  begin
    insert into sgi.probe_records(org_id,id,account_id,cents) values ('B',7,22,900);
    raise exception 'Escrita entre empresas';
  exception when insufficient_privilege then null; end;
  begin
    perform sgi.probe_change(4,0,700,7);
    raise exception 'Acesso a outro titular';
  exception when insufficient_privilege then null; end;
  assert sgi.probe_change(1,0,1234,1) = 1;
  assert sgi.probe_change(1,0,1234,1) = 1;
  begin
    perform sgi.probe_change(1,0,2000,1);
    raise exception 'Reutilização com conteúdo diferente';
  exception when unique_violation then null; end;
  begin
    perform sgi.probe_change(1,0,2000,2);
    raise exception 'Conflito de revisão ignorado';
  exception when serialization_failure then null; end;
  begin
    perform sgi.probe_change(2,0,2000,3);
    raise exception 'Outbox duplicada';
  exception when unique_violation then null; end;
  assert (select revision=0 and cents=1200 from sgi.probe_records where id=2);
  assert (select revision=1 and cents=1234 from sgi.probe_records where id=1);
end;
$test$;
reset role;

do $test$
begin
  assert (select count(*)=1 from sgi.probe_receipts);
  assert (select count(*)=1 from sgi.probe_audit);
  assert (select count(*)=2 from sgi.probe_outbox);
end;
$test$;
update sgi.probe_accounts set enabled=false where org_id='A';
set local role authenticated;
do $test$
begin
  assert not exists (select 1 from sgi.probe_records);
  begin
    perform sgi.probe_change(1,0,1234,1);
    raise exception 'Replay após revogação';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;

update sgi.probe_accounts set enabled=true where org_id='A';
update sgi.probe_sessions set activity_at=now()-interval '30 minutes' where org_id='A';
set local role authenticated;
do $test$ begin assert not exists (select 1 from sgi.probe_records); end; $test$;
reset role;
update sgi.probe_sessions set activity_at=now(), issued_at=now()-interval '12 hours' where org_id='A';
set local role authenticated;
do $test$ begin assert not exists (select 1 from sgi.probe_records); end; $test$;
reset role;
update sgi.probe_sessions set issued_at=now(), revoked=true where org_id='A';
set local role authenticated;
do $test$ begin assert not exists (select 1 from sgi.probe_records); end; $test$;
reset role;
update sgi.probe_sessions set revoked=false where org_id='A';
update sgi.probe_companies set active=false, generation=generation+1 where id='A';
set local role authenticated;
do $test$
begin
  begin
    perform sgi.probe_change(1,1,2000,4);
    raise exception 'Edição durante suspensão';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
update sgi.probe_companies set active=true where id='A';
set local role authenticated;
do $test$ begin assert not exists (select 1 from sgi.probe_records); end; $test$;

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","session_id":"20000000-0000-4000-8000-000000000002"}';
do $test$
begin
  assert (select count(*)=1 and sum(cents)=2200 from sgi.probe_records);
  assert sgi.probe_change(1,0,2299,1) = 1;
  assert (select cents=2299 from sgi.probe_records where id=1);
end;
$test$;
reset role;
rollback;
