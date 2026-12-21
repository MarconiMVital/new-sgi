-- Dentro da revisão do formulário, um conflito de seleção exige reler somente o projeto.
create or replace function sgi.request_save_form(company uuid,actor uuid,actor_unit uuid,target uuid,body jsonb,direct boolean,resubmitting boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare
  people uuid[]; projects uuid[]; types text[]; selected_code text; city text; known int:=0;
  person_id uuid; funding jsonb:=body->'allowances'; line jsonb;
begin
  if body - array['kind','origin','destination','departure_date','departure_time','return_date','project_ids','project_revisions',
      'employee_ids','same_vehicle','mobilized','common_type','transfer_type','execution_type','needs_lodging','lodging_type',
      'needs_allowance','allowances','notes','assignments','reviewed_allowances','revision'] <> '{}' or
     (body?'revision')<>resubmitting or (not direct and body ?| array['assignments','reviewed_allowances']) then
    raise exception 'INVALID_INPUT';
  end if;
  if body->>'kind' is distinct from 'people' or jsonb_typeof(body->'employee_ids') is distinct from 'array'
    or jsonb_typeof(body->'project_ids') is distinct from 'array' or jsonb_typeof(funding) is distinct from 'array'
    or exists(select from unnest(array['same_vehicle','mobilized','needs_lodging','needs_allowance']) k where jsonb_typeof(body->k) is distinct from 'boolean')
    or coalesce(body->>'departure_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or coalesce(body->>'departure_time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or ((body->>'return_date') is not null and (body->>'return_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then
    raise exception 'VALIDATION_FAILED';
  end if;
  projects:=array(select value::uuid from jsonb_array_elements_text(body->'project_ids'));
  people:=array(select value::uuid from jsonb_array_elements_text(body->'employee_ids'));
  if cardinality(projects)=0 or cardinality(people)=0 or cardinality(people)<>(select count(distinct id) from unnest(people) id)
    or (body->>'needs_allowance')::boolean<>(jsonb_array_length(funding)>0)
    or jsonb_array_length(funding)<>(select count(distinct (f->>'employee_id')::uuid) from jsonb_array_elements(funding) f)
    then raise exception 'VALIDATION_FAILED'; end if;
  -- Mesma ordem de aquisição para entradas compartilhadas em comandos concorrentes.
  for city in select distinct c from unnest(array[body->>'origin',body->>'destination']) c order by c loop
    perform from sgi.municipalities where ibge_code=city and is_active for share;
    if not found then raise exception 'VALIDATION_FAILED'; end if;
  end loop;
  for person_id in select e.id from sgi.employees e where e.org_id=company and e.id=any(people) order by e.id for share loop
    known:=known+1;
  end loop;
  if known<>cardinality(people) then raise exception 'NOT_FOUND'; end if;
  types:=array_remove(array[body->>'common_type',body->>'transfer_type',body->>'execution_type'],null);
  for selected_code in select distinct t from unnest(types) t order by t loop
    perform from sgi.vehicle_catalog_entries e where e.org_id=company and e.kind='vehicle_type' and e.code=selected_code and e.is_active for share;
    if not found then raise exception 'VALIDATION_FAILED'; end if;
  end loop;
  begin
    perform sgi.bind_catalog_projects(company,projects,coalesce(body->'project_revisions','{}'));
  exception when raise_exception then
    if sqlerrm='STALE_REVISION' then raise exception 'PROJECT_CHANGED'; end if;
    raise;
  end;
  if resubmitting then
    update sgi.requests set origin=body->>'origin',destination=body->>'destination',departure_date=(body->>'departure_date')::date,
      departure_time=(body->>'departure_time')::time,return_date=(body->>'return_date')::date,notes=nullif(btrim(body->>'notes'),''),
      state='pending',revision=revision+1,updated_at=clock_timestamp() where (org_id,id)=(company,target);
  else
    insert into sgi.requests(id,org_id,requester_id,created_by,unit_id,kind,creation_mode,state,origin,destination,departure_date,departure_time,return_date,notes)
      values(target,company,actor,actor,actor_unit,'people',case when direct then 'direct' else 'submitted' end,
        case when direct then 'approved' else 'pending' end,body->>'origin',body->>'destination',(body->>'departure_date')::date,
        (body->>'departure_time')::time,(body->>'return_date')::date,nullif(btrim(body->>'notes'),''));
  end if;
  insert into sgi.request_needs(org_id,request_id,same_vehicle,mobilized,common_type,transfer_type,execution_type,needs_lodging,lodging_type,needs_allowance)
    values(company,target,(body->>'same_vehicle')::boolean,(body->>'mobilized')::boolean,body->>'common_type',body->>'transfer_type',
      body->>'execution_type',(body->>'needs_lodging')::boolean,body->>'lodging_type',(body->>'needs_allowance')::boolean)
    on conflict(org_id,request_id) do update set same_vehicle=excluded.same_vehicle,mobilized=excluded.mobilized,common_type=excluded.common_type,
      transfer_type=excluded.transfer_type,execution_type=excluded.execution_type,needs_lodging=excluded.needs_lodging,
      lodging_type=excluded.lodging_type,needs_allowance=excluded.needs_allowance;
  delete from sgi.request_projects where (org_id,request_id)=(company,target) and not project_id=any(projects);
  insert into sgi.request_projects select company,target,p from unnest(projects) p on conflict do nothing;
  delete from sgi.allowances a where (a.org_id,a.request_id)=(company,target)
    and not exists(select from jsonb_array_elements(funding) f where (f->>'employee_id')::uuid=a.employee_id);
  delete from sgi.participants where (org_id,request_id)=(company,target) and not employee_id=any(people);
  insert into sgi.participants select company,target,p from unnest(people) p on conflict do nothing;
  for line in select value from jsonb_array_elements(funding) loop
    if jsonb_typeof(line)<>'object' or line-array['employee_id','requested_cents']<>'{}'
      or not (line->>'employee_id')::uuid=any(people) or coalesce(line->>'requested_cents','') !~ '^[1-9][0-9]{0,18}$' then
      raise exception 'VALIDATION_FAILED';
    end if;
    insert into sgi.allowances(org_id,request_id,employee_id,requested_cents)
      values(company,target,(line->>'employee_id')::uuid,(line->>'requested_cents')::bigint)
      on conflict(org_id,request_id,employee_id) do update set requested_cents=excluded.requested_cents;
  end loop;
end $$;


-- A data de cadastro é imutável durante o fluxo, inclusive nas correções e nas decisões.
create index request_org_recency on sgi.requests(org_id,created_at desc,id desc);
create index request_owner_recency on sgi.requests(org_id,requester_id,created_at desc,id desc);
drop index sgi.request_owner_list;

create or replace function sgi.request_list(company uuid,actor uuid,org_read boolean,input jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare answer jsonb; after_id uuid:=(input->>'after')::uuid; after_time timestamptz;
  company_wide boolean:=org_read and coalesce(input->>'scope','org')='org';
begin
  if input-array['from','to','state','finance_state','scope','after','limit']<>'{}'
    or (input->>'scope') not in ('self','org') or (input->>'state') not in ('pending','returned','approved','rejected')
    or (input->>'finance_state') not in ('none','not_submitted','awaiting_finance')
    or (input->>'from')::date>(input->>'to')::date
    or coalesce((input->>'limit')::int,26) not between 1 and 101 then raise exception 'INVALID_INPUT'; end if;
  if input->>'scope'='org' and not org_read then raise exception 'ACTION_FORBIDDEN'; end if;
  if after_id is not null then
    -- O cursor continua válido se o pedido anterior mudar de estado. O escopo de leitura continua obrigatório.
    select r.created_at into after_time from sgi.requests r where (r.org_id,r.id)=(company,after_id)
      and (company_wide or r.requester_id=actor);
    if not found then raise exception 'INVALID_INPUT'; end if;
  end if;
  with filtered as not materialized (
    select s.*,r.created_at from sgi.requests r join sgi.request_summaries s on (s.org_id,s.id)=(r.org_id,r.id)
    where r.org_id=company and (company_wide or r.requester_id=actor)
      and (input->>'from' is null or r.departure_date>=(input->>'from')::date)
      and (input->>'to' is null or r.departure_date<=(input->>'to')::date)
      and (input->>'state' is null or r.state=input->>'state')
      and (input->>'finance_state' is null or s.finance_state=input->>'finance_state')
  ), page as (
    select * from filtered f where after_id is null or (f.created_at,f.id)<(after_time,after_id)
    order by f.created_at desc,f.id desc limit coalesce((input->>'limit')::int,26)
  )
  select jsonb_build_object('total',(select count(*) from filtered),'items',
    coalesce(jsonb_agg(to_jsonb(p)-array['org_id','requester_id','created_at'] order by p.created_at desc,p.id desc),'[]')) into answer from page p;
  return answer;
end $$;
