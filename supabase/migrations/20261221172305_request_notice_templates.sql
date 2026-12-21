-- Modelos transacionais do projeto. O operador provisiona os IDs depois de
-- conferir a conta e os modelos no provedor. A migration não configura remetentes.
create table sgi.request_notice_templates (
  event_kind text primary key check (event_kind in ('approved','returned','rejected')),
  template_id integer not null check (template_id>0),
  template_version text not null,
  check ((event_kind='approved' and template_version ~ '^aviso[.]aprovar[.]v[1-9][0-9]{0,5}$')
    or (event_kind='returned' and template_version ~ '^aviso[.]corrigir[.]v[1-9][0-9]{0,5}$')
    or (event_kind='rejected' and template_version ~ '^aviso[.]reprovar[.]v[1-9][0-9]{0,5}$'))
);
alter table sgi.request_notice_templates enable row level security;
revoke all on sgi.request_notice_templates from public,anon,authenticated,sgi_auth_broker,service_role;

create function public.sgi_request_notice_templates()
returns table(event_kind text,template_id integer,template_version text)
language sql stable security definer set search_path='' as $$
  select t.event_kind,t.template_id,t.template_version from sgi.request_notice_templates t order by t.event_kind
$$;
revoke all on function public.sgi_request_notice_templates() from public,anon,authenticated,sgi_auth_broker,service_role;
grant execute on function public.sgi_request_notice_templates() to service_role;
