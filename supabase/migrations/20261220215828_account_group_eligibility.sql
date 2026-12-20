-- A reserva, o seletor e a finalização do primeiro acesso usam o mesmo
-- conjunto de grupos comuns. Um vínculo reservado só nasce de seu comando.
create view sgi.assignable_groups with(security_invoker=true) as
  select g.org_id,g.id,g.name from sgi.groups g
  where g.deactivated_at is null and not g.protected and not g.exclusive_lead;
revoke all on sgi.assignable_groups from public,anon,authenticated,sgi_auth_broker;

create or replace function sgi.assignable_account_groups(company uuid,group_ids uuid[])
returns boolean language sql security invoker set search_path='' as $$
  select cardinality(group_ids)=(select count(*) from (
    select g.id from sgi.assignable_groups g where g.org_id=company and g.id=any(group_ids) order by g.id for share) eligible)
$$;

alter function sgi.account_read(uuid,text,uuid,jsonb) rename to account_directory_read;
create function sgi.account_read(company uuid,op text,target uuid,payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if op<>'options' then return sgi.account_directory_read(company,op,target,payload); end if;
  if target is not null or payload<>'{}'::jsonb then raise exception 'INVALID_INPUT'; end if;
  return jsonb_build_object(
    'groups',(select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) order by g.name,g.id),'[]')
      from sgi.assignable_groups g where g.org_id=company),
    'units',(select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'name',u.name) order by u.name,u.id),'[]')
      from sgi.units u where u.org_id=company));
end $$;
revoke all on function sgi.account_directory_read(uuid,text,uuid,jsonb),sgi.account_read(uuid,text,uuid,jsonb),
  sgi.assignable_account_groups(uuid,uuid[]) from public,anon,authenticated,sgi_auth_broker;
