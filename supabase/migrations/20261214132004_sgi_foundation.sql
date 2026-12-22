-- Base privada. Somente contratos explicitamente autorizados devem receber grants.
create schema sgi;
revoke all on schema sgi from public, anon, authenticated;
alter default privileges in schema sgi revoke all on tables from public, anon, authenticated;
alter default privileges in schema sgi revoke all on sequences from public, anon, authenticated;
-- Privilégios globais do proprietário prevalecem sobre REVOKE por schema.
-- Revogar EXECUTE de cada função criada e liberar apenas a assinatura necessária.
create function sgi.touch_revision()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.id is distinct from old.id or new.org_id is distinct from old.org_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Referência imutável' using errcode = '23514';
  end if;
  new.updated_at := statement_timestamp();
  new.revision := old.revision + 1;
  return new;
end;
$$;
revoke all on function sgi.touch_revision() from public, anon, authenticated;
