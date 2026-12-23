#!/usr/bin/env bash
# Ensaio local entre dois bancos descartáveis. Só DDL e catálogos autorizados
# saem do banco do SGI. O dump de dados contém exclusivamente a fixture criada aqui.
set -euo pipefail
. ./scripts/local-docker.sh
umask 077
container=supabase_db_new-sgi
tag=$(uuidgen | tr -d '-' | tr '[:upper:]' '[:lower:]')
[[ $tag =~ ^[a-f0-9]{32}$ ]]
source_db=sgi_recovery_source_$tag
target_db=sgi_recovery_target_$tag
scratch=$(mktemp -d)
pg() { docker exec -i -e PGUSER=supabase_admin "$container" "$@"; }
cleanup() {
  pg dropdb --if-exists "$target_db"
  pg dropdb --if-exists "$source_db"
  rm -rf -- "$scratch"
}
trap cleanup EXIT
query() { pg psql -X -v ON_ERROR_STOP=1 -q -d "$1" -c "$2"; }
for db in "$source_db" "$target_db"; do
  pg createdb -T template0 "$db"
  query "$db" 'drop schema public; create schema extensions; create extension btree_gist with schema extensions'
done
pg pg_dump --schema-only --no-owner -n auth -n sgi -n public postgres | pg psql -X -q -o /dev/null -v ON_ERROR_STOP=1 -d "$source_db"
query "$source_db" "create extension pgmq; select pgmq.create('sgi_request_notices'); select pgmq.create('sgi_allowance_notices');"
for catalog in capabilities capability_dependencies permissions permission_scopes; do
  pg psql -X -q -d postgres -c "copy sgi.$catalog to stdout" |
    pg psql -X -q -v ON_ERROR_STOP=1 -d "$source_db" -c "copy sgi.$catalog from stdin"
done
query "$source_db" "insert into sgi.municipalities(ibge_code,name,uf,source_version) values('3550308','São Paulo','SP','ensaio'),('3509502','Campinas','SP','ensaio')"
{ echo 'begin;'; cat supabase/tests/fixtures/requests.sql scripts/recovery-fixture.sql; } |
  pg psql -X -q -o /dev/null -v ON_ERROR_STOP=1 -d "$source_db"
# Chaves efêmeras apenas para esta prova sintética. O operador guarda a chave de restauração separadamente.
ssl=${SGI_RECOVERY_OPENSSL:-openssl}
"$ssl" req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=SGI-local -keyout "$scratch/key" -out "$scratch/cert" 2>/dev/null
snapshot=$(date +%s)
pg pg_dump -Fc --no-owner -n auth -n sgi -n public "$source_db" |
  "$ssl" cms -encrypt -binary -stream -outform DER -aes-256-gcm -out "$scratch/database.cms" "$scratch/cert"
# Simular revogação posterior ao snapshot. Exportar somente as referências correntes necessárias.
query "$source_db" "update sgi.memberships set revoked_at=clock_timestamp() where group_id in(select id from sgi.groups where name='Prestação sintética')"
pg psql -X -At -q -d "$source_db" -c 'copy (select id,revoked_at from sgi.memberships where revoked_at is not null) to stdout' > "$scratch/revoked"
started=$(date +%s)
# Nenhum Cron, segredo, executor, fila ou endpoint é copiado. Só o processo do teste conecta-se ao destino.
"$ssl" cms -decrypt -binary -inform DER -inkey "$scratch/key" -in "$scratch/database.cms" |
  pg pg_restore --exit-on-error --no-owner -d "$target_db"
{
  echo 'begin; create temp table revoked_members(id uuid,revoked_at timestamptz); copy revoked_members from stdin;'
  cat "$scratch/revoked"
  echo '\.'
  cat <<'SQL'
do $$begin
  if current_database() !~ '^sgi_recovery_target_[a-f0-9]{32}$' or to_regnamespace('cron') is not null
    or to_regnamespace('pgmq') is not null then raise exception 'Isolamento obrigatório'; end if;
end $$;
update sgi.memberships m set revoked_at=r.revoked_at from revoked_members r where m.id=r.id;
update sgi.sessions set revoked_at=coalesce(revoked_at,clock_timestamp()),vault=null,refresh_lease=null,refresh_until=null;
update sgi.auth_challenges set state='invalid',verifier=null,vault=null,grant_digest=null where state not in ('invalid','used');
delete from sgi.file_read_tickets;
delete from auth.sessions;
do $$declare a sgi.allowances; s sgi.allowance_settlements; prior sgi.allowance_settlements;
begin
  select * into strict a from sgi.allowances;
  select * into strict s from sgi.allowance_settlements where id=a.current_settlement_id and org_id=a.org_id;
  select * into strict prior from sgi.allowance_settlements where id=s.previous_id and org_id=s.org_id;
  if (s.authorized_cents,s.used_cents,s.returned_cents)<>(10000,8500,1000) or prior.used_cents<>8500 or
    s.usage_source_id<>prior.id or s.departure_date<>date '2026-01-30' then raise exception 'Prestação divergente'; end if;
  if (select count(*) from sgi.settlement_cost_sources where allowance_id=a.id and used_cents=8500)<>1 or
    not exists(select from sgi.audit_events where org_id=s.org_id and target_id=a.id and action='settlements.use' and actor_id=s.recorded_by)
    then raise exception 'Custo ou autoria divergente'; end if;
  if exists(select from sgi.memberships m join revoked_members r using(id) where m.revoked_at is null)
    or not exists(select from revoked_members) or exists(select from sgi.sessions old cross join lateral
      sgi.session_scope(old.provider_session_id,old.subject)) then raise exception 'Acesso anterior restaurado'; end if;
end $$;
commit;
SQL
} | pg psql -X -q -v ON_ERROR_STOP=1 -d "$target_db"
finished=$(date +%s)
printf 'Prestação, revisão anterior, devolução, competência, autoria, custo único e revogação conferidos. Idade do ponto: %ss. Restauração e conciliação: %ss.\n' "$((started-snapshot))" "$((finished-started))"
