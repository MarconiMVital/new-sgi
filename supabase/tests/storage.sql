-- Somente no Supabase local. Os buckets vêm de config.toml, sem objetos de negócio.
begin;
set local plpgsql.check_asserts = on;

do $test$
declare
  attachments text[] := array['application/pdf', 'image/jpeg', 'image/png'];
  reports text[] := array[
    'application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ];
begin
  assert (
    select count(*) = 2 and bool_and(relrowsecurity)
    from pg_class where oid in ('storage.buckets'::regclass, 'storage.objects'::regclass)
  ), 'RLS obrigatório nas tabelas do Storage';

  assert (
    select count(*) = 2 from storage.buckets
    where id in ('sgi-staging', 'sgi-documents') and public is false
      and file_size_limit = 10000000
      and allowed_mime_types @> attachments and allowed_mime_types <@ attachments
  ), 'Conferir a quarentena e os documentos validados';
  assert exists (
    select 1 from storage.buckets where id = 'sgi-reports' and public is false
      and allowed_mime_types @> reports and allowed_mime_types <@ reports
  ), 'Conferir o armazenamento privado de PDF e XLSX';
  assert exists (
    select 1 from storage.buckets where id = 'sgi-import-evidence' and public is false
      and file_size_limit = 26214400 and allowed_mime_types = array['text/csv']
  ), 'Conferir as evidências restritas dos ensaios de CSV';
end;
$test$;

set local role anon;
do $test$
begin
  if has_table_privilege(current_user, 'storage.buckets', 'select') then
    assert not exists (select 1 from storage.buckets where id like 'sgi-%'),
      'O papel anônimo conseguiu listar buckets do SGI';
  end if;
end;
$test$;

set local role authenticated;
do $test$
begin
  if has_table_privilege(current_user, 'storage.buckets', 'select') then
    assert not exists (select 1 from storage.buckets where id like 'sgi-%'),
      'O papel authenticated sem sessão conseguiu listar buckets do SGI';
  end if;
end;
$test$;
rollback;
