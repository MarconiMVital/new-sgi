#!/bin/sh
set -eu
. ./scripts/local-docker.sh
# Apenas as credenciais do emulador, sem imprimir chaves nem aceitar uma URL externa.
supabase status -o env | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=' | \
  deno run --config supabase/functions/deno.json --frozen --allow-net=127.0.0.1:55421 \
  --allow-env=SGI_ENV,SGI_REPORT_PROBE_KEY --allow-run=docker \
  --env-file="${SGI_PROBE_FILE:-.env.local}" supabase/functions/tests/local.ts "$@"
