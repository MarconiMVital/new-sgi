-- Preparar a infraestrutura sem agendar envios nem registrar credenciais.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pgmq;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;
revoke usage on schema cron, pgmq from public, anon, authenticated;
