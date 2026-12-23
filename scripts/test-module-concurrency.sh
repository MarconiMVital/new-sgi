#!/bin/sh
set -eu
. ./scripts/local-docker.sh
# As duas sessões precisam de commits reais. Isolar as projeções sintéticas em
# um banco descartável no contêiner local, copiando apenas DDL e o catálogo global.
cat supabase/tests/concurrency/platform_modules.sql supabase/tests/concurrency/employee_directory.sql supabase/tests/concurrency/account_management.sql supabase/tests/concurrency/account_identity_changes.sql supabase/tests/concurrency/permissions.sql supabase/tests/concurrency/catalogs.sql supabase/tests/concurrency/fleet.sql supabase/tests/concurrency/files.sql supabase/tests/concurrency/requests.sql supabase/tests/concurrency/trips.sql supabase/tests/concurrency/allowances.sql supabase/tests/concurrency/settlements.sql supabase/tests/concurrency/spec_recoveries.sql | docker exec -i supabase_db_new-sgi bash -ceu '
  set -o pipefail
  export PGUSER=supabase_admin
  scratch=$(psql -X -qtA -d postgres -c "select gen_random_uuid()")
  db="sgi_module_race_${scratch//-/}"
  createdb -T template0 "$db"
  trap '\''dropdb --force "$db"'\'' EXIT
  run_sql() { psql -X -q -o /dev/null -v ON_ERROR_STOP=1 -d "$db" "$@"; }
  run_sql -c "drop schema public"
  run_sql -c "create schema extensions; create extension btree_gist with schema extensions"
  pg_dump --schema-only --no-owner --no-acl -n auth -n sgi -n public postgres | run_sql
  for catalog in capabilities capability_dependencies permissions permission_scopes; do
    psql -X -q -d postgres -c "copy sgi.$catalog to stdout" | run_sql -c "copy sgi.$catalog from stdin"
  done
  run_sql
'
