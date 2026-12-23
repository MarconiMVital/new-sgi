-- Consultas somente de leitura para reproduzir o inventário no emulador e no Dev.
-- Cada linha representa a relação e o papel efetivo, inclusive privilégios herdados.
with roles(role_name) as (values ('anon'),('authenticated'),('sgi_auth_broker'),('service_role')),
relations as (
  select c.oid,c.relname,c.relrowsecurity,c.relkind from pg_class c join pg_namespace n on c.relnamespace=n.oid
  where n.nspname='sgi' and c.relkind in ('r','p','v','m')
)
select r.relname,role_name,r.relkind,r.relrowsecurity,
  array(select op from unnest(array['SELECT','INSERT','UPDATE','DELETE']) op
    where has_table_privilege(role_name,r.oid,op)) as grants,
  array(select concat_ws(' ',p.policyname,p.cmd,'USING',p.qual,'WITH CHECK',p.with_check)
    from pg_policies p where p.schemaname='sgi' and p.tablename=r.relname order by p.policyname) policies
from relations r cross join roles order by r.relname,role_name;

-- Operações realmente executáveis por cada papel e localização da definição autorizadora.
with roles(role_name) as (values ('anon'),('authenticated'),('sgi_auth_broker'),('service_role'))
select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as signature,
  p.prosecdef as security_definer,p.proconfig as function_settings,
  array(select role_name from roles where has_function_privilege(role_name,p.oid,'EXECUTE') order by role_name) as executable_by
from pg_proc p join pg_namespace n on p.pronamespace=n.oid
where n.nspname='sgi' or (n.nspname='public' and p.proname like 'sgi\_%' escape '\')
order by n.nspname,p.proname,signature;
