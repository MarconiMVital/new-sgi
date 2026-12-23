#!/bin/sh
set -eu
. ./scripts/local-docker.sh
for suite in supabase/tests/*.sql; do
  printf 'Verificando %s\n' "$suite"
  case "$suite" in
    */shipments.sql)
      { echo 'begin;'; cat supabase/tests/fixtures/requests.sql; echo 'create temp view recovery_inventory as'; cat scripts/recovery-inventory.sql; echo ';'; cat "$suite"; } |
        docker exec -i supabase_db_new-sgi psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1 ;;
    */requests.sql|*/protocol_render_recovery.sql|*/request_notices.sql|*/trips.sql|*/allowances.sql|*/settlements.sql|*/allowance_notices.sql)
      { echo 'begin;'; cat supabase/tests/fixtures/requests.sql "$suite"; } |
        docker exec -i supabase_db_new-sgi psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1 ;;
    *) docker exec -i supabase_db_new-sgi psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1 < "$suite" ;;
  esac
done
sh scripts/test-module-concurrency.sh
