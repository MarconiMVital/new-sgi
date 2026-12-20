-- F06 confirma a matriz sob lock da empresa. Uma unidade legada sem tipo
-- continua disponível para conciliação e não satisfaz esse pré-requisito.
create function sgi.require_branch_headquarters() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='UPDATE' and old.kind='branch' then return new; end if;
  perform from sgi.companies where id=new.org_id for share;
  perform from sgi.units where org_id=new.org_id and kind='headquarters' for share;
  if not found then raise exception 'STATE_CONFLICT'; end if;
  return new;
end $$;

create trigger require_headquarters_before_branch before insert or update of kind on sgi.units
  for each row when (new.kind='branch') execute function sgi.require_branch_headquarters();
revoke all on function sgi.require_branch_headquarters() from public,anon,authenticated,sgi_auth_broker;
