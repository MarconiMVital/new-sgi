-- A web anterior conserva o contrato de paginação por código durante a atualização.
alter function sgi.directory_list(uuid,text,jsonb) rename to directory_list_by_id;

create function sgi.directory_list(company uuid,operation text,payload jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  boundary jsonb := payload->'after';
  page_size integer := coalesce((payload->>'limit')::integer,25);
  term text := sgi.search_name(coalesce(payload->>'q',''));
  last_class integer;
  last_code text;
begin
  if operation <> 'selectors.municipalities' or jsonb_typeof(boundary) is distinct from 'object' then
    return sgi.directory_list_by_id(company,operation,payload);
  end if;
  if (payload - array['limit','after','q','uf']) <> '{}' or length(term)>160 or page_size not between 1 and 101
    or boundary->'version' is distinct from '2'::jsonb
    or (boundary - array['version','match_class','code']) <> '{}'
    or (boundary ? 'code') <> (boundary ? 'match_class') then raise exception 'VALIDATION_FAILED'; end if;
  if boundary ? 'code' then
    if jsonb_typeof(boundary->'code') <> 'string' or (boundary->>'code') !~ '^[0-9]{7}$'
      or boundary->'match_class' not in ('0'::jsonb,'1'::jsonb,'2'::jsonb)
      then raise exception 'VALIDATION_FAILED'; end if;
    last_code := boundary->>'code';
    last_class := (boundary->>'match_class')::integer;
  end if;
  return (
    with matches as (
      select m.ibge_code as code,m.name,m.uf,
        case when term='' or m.ibge_code=term or sgi.search_name(m.name)=term then 0
             when starts_with(m.ibge_code,term) or starts_with(sgi.search_name(m.name),term) then 1
             else 2 end as match_class
      from sgi.municipalities m
      where m.is_active and (not (payload?'uf') or m.uf=payload->>'uf')
        and (starts_with(m.ibge_code,term) or position(term in sgi.search_name(m.name))>0)
    ), page as (
      select * from matches where last_code is null or (match_class,code)>(last_class,last_code)
      order by match_class,code limit page_size
    )
    select coalesce(jsonb_agg(to_jsonb(page) order by match_class,code),'[]'::jsonb) from page
  );
end $$;

revoke all on function sgi.directory_list(uuid,text,jsonb) from public,anon,authenticated,sgi_auth_broker;
