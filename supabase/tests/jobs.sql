-- Exercitar pgmq sem conexão de saída e sem criar um agendamento permanente.
begin;
set local plpgsql.check_asserts = on;
do $test$
declare
  message_id bigint;
  delivery record;
begin
  assert not has_schema_privilege('anon', 'pgmq', 'usage');
  assert not has_schema_privilege('authenticated', 'pgmq', 'usage');
  assert not has_schema_privilege('authenticated', 'cron', 'usage');
  assert (select count(*)=4 from pg_extension where extname in ('pg_net','pg_cron','supabase_vault','pgmq'));
  perform pgmq.create('sgi_stage0_probe');
  select pgmq.send('sgi_stage0_probe','{"id":"synthetic-1"}'::jsonb) into message_id;
  select * into strict delivery from pgmq.read('sgi_stage0_probe',30,1);
  assert delivery.msg_id = message_id and delivery.message->>'id' = 'synthetic-1';
  assert not exists(select 1 from pgmq.read('sgi_stage0_probe',30,1));
  perform pgmq.set_vt('sgi_stage0_probe',message_id,0);
  select * into strict delivery from pgmq.read('sgi_stage0_probe',30,1);
  assert delivery.read_ct = 2;
  assert pgmq.archive('sgi_stage0_probe',message_id);
  assert not exists(select 1 from pgmq.read('sgi_stage0_probe',30,1));
end;
$test$;
rollback;
