#!/bin/sh
set -eu
. ./scripts/local-docker.sh
for suite in supabase/tests/*.sql; do
  printf 'Verificando %s\n' "$suite"
  case "$suite" in
    */requests.sql|*/shipments.sql|*/request_notices.sql|*/trips.sql|*/allowances.sql|*/settlements.sql|*/allowance_notices.sql)
      { echo 'begin;'; cat supabase/tests/fixtures/requests.sql "$suite"; } |
        docker exec -i supabase_db_new-sgi psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1 ;;
    *) docker exec -i supabase_db_new-sgi psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1 < "$suite" ;;
  esac
done
sh scripts/test-module-concurrency.sh
