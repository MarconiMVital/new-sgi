-- A função que consome a frota na decisão de transporte relê e trava o UUID ativo.
create function sgi.active_transport_vehicle(provider uuid,person uuid,vehicle uuid) returns uuid
language plpgsql security invoker set search_path='' as $$
declare company uuid:=sgi.require_session_capability(provider,person,'vehicle_registry'); selected uuid;
begin
  perform sgi.require_session_capability(provider,person,'logistics');
  if not sgi.permission_allows(provider,person,'request.review',company) or
    sgi.current_lead(company) is distinct from (select s.account_id from sgi.sessions s join
      sgi.session_scope(provider,person) sc on sc.context=s.id)
    then raise exception 'ACTION_FORBIDDEN'; end if;
  select v.id into selected from sgi.vehicles v where (v.org_id,v.id)=(company,vehicle) and v.deleted_at is null for share;
  if selected is null then raise exception 'NOT_FOUND'; end if;
  return selected;
end $$;

create function sgi.fleet_facets(company uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 with active as (select * from sgi.fleet_records where org_id=$1),
 links as (select distinct p.project_id from active v join sgi.vehicle_projects p on (p.org_id,p.vehicle_id)=(v.org_id,v.id)
   where daterange(p.valid_from,p.valid_to,'[]') @> (now() at time zone 'America/Sao_Paulo')::date),
 projects as (select p.* from sgi.catalog_projects p join links l on l.project_id=p.id where p.org_id=$1)
 select jsonb_build_object(
   'units',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',u.name) order by u.name,u.id)
     from sgi.units u where u.org_id=$1 and u.id in (select unit_id from active)),'[]'),
   'municipalities',coalesce((select jsonb_agg(jsonb_build_object('ibge_code',m.ibge_code,'name',m.name,'uf',m.uf) order by m.name,m.uf)
     from sgi.municipalities m where m.ibge_code in (select municipality from active)),'[]'),
   'projects',coalesce((select jsonb_agg(to_jsonb(p)-'org_id'-'normalized_code'-'revision'-'first_used_at' order by p.code,p.label,p.id) from projects p),'[]'),
   'clients',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name) order by c.name,c.id) from sgi.clients c
     where c.org_id=$1 and c.id in (select client_id from projects)),'[]'))
$$;

create function sgi.fleet_list(company uuid,input jsonb) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare unit uuid:=(input->>'unit_id')::uuid; project uuid:=(input->>'project_id')::uuid; client uuid:=(input->>'client_id')::uuid;
  city text:=input->>'municipality'; internal boolean:=(input->>'is_internal')::boolean;
  plate_filter text:=sgi.normalize_plate(input->>'plate'); result jsonb;
begin
  if input-array['unit_id','project_id','client_id','municipality','is_internal','plate','limit','after']<>'{}'
    or coalesce((input->>'limit')::int,25) not between 1 and 101 then raise exception 'INVALID_INPUT'; end if;
  if (unit is not null and not exists(select from sgi.units u where (u.org_id,u.id)=(company,unit))) or
    (project is not null and not exists(select from sgi.projects p where (p.org_id,p.id)=(company,project))) or
    (client is not null and not exists(select from sgi.clients c where (c.org_id,c.id)=(company,client))) or
    (city is not null and not exists(select from sgi.municipalities m where m.ibge_code=city)) then raise exception 'NOT_FOUND'; end if;
  with matching as materialized (select r.* from sgi.fleet_records r where r.org_id=company and
    (plate_filter is null or strpos(sgi.normalize_plate(r.plate),plate_filter)>0) and (unit is null or r.unit_id=unit)
    and (city is null or r.municipality=city) and ((project is null and client is null and internal is null) or exists(
      select from sgi.fleet_project_links l where (l.org_id,l.vehicle_id)=(company,r.id)
      and daterange(l.valid_from,l.valid_to,'[]') @> (now() at time zone 'America/Sao_Paulo')::date
      and (project is null or l.project_id=project) and (client is null or l.client_id=client)
      and (internal is null or l.is_internal=internal)))),
  page as (select * from matching where input->>'after' is null or id>(input->>'after')::uuid order by id limit coalesce((input->>'limit')::int,25))
  select jsonb_build_object('total',(select count(*) from matching),'items',coalesce(
    (select jsonb_agg(to_jsonb(p)-'org_id' order by p.id) from page p),'[]')) into result;
  return result;
end $$;

create function sgi.fleet_selector(company uuid,op text,input jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare maximum int:=coalesce((input->>'limit')::int,25); previous uuid:=(input->>'after')::uuid;
  query_text text:=coalesce(input->>'q',''); result jsonb;
begin
  if input-array['purpose','limit','after','q']<>'{}' or maximum not between 1 and 101 then raise exception 'INVALID_INPUT'; end if;
  if op='selectors.units' and input->>'purpose'='fleet' then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.id),'[]') into result from (
      select u.id,u.name,case when m.ibge_code is not null then jsonb_build_object('code',m.ibge_code,'name',m.name,'uf',m.uf) end city
      from sgi.units u left join sgi.municipalities m on m.ibge_code=u.city and m.is_active
      where u.org_id=company and (previous is null or u.id>previous) and strpos(sgi.search_name(u.name),sgi.search_name(query_text))>0
      order by u.id limit maximum) t;
  elsif op='selectors.projects' and input->>'purpose'='fleet' then
    -- O seletor da 08 expõe a identidade do projeto; a revisão da mesma fotografia
    -- impede que a classificação seja trocada entre a escolha e o primeiro uso.
    select coalesce(jsonb_agg(x.item||jsonb_build_object('revision',p.revision) order by x.position),'[]') into result
      from jsonb_array_elements(sgi.catalog_list(company,'projects',true,input)) with ordinality x(item,position)
      join sgi.projects p on (p.org_id,p.id)=(company,(x.item->>'id')::uuid);
  elsif op='selectors.vehicles' and input->>'purpose'='transport' then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.id),'[]') into result from (
      select v.id,v.plate,v.make,v.model from sgi.vehicles v where v.org_id=company and v.deleted_at is null and (previous is null or v.id>previous)
      and (strpos(v.normalized_plate,sgi.normalize_plate(query_text))>0 or strpos(sgi.search_name(v.make||' '||v.model),sgi.search_name(query_text))>0)
      order by v.id limit maximum) t;
  else raise exception 'ACTION_FORBIDDEN'; end if;
  return result;
end $$;

create function sgi.fleet_project_changes(company uuid,vehicle uuid,input jsonb) returns boolean
language plpgsql security invoker set search_path='' as $$
declare added jsonb:=coalesce(input->'projects','[]'); ended jsonb:=coalesce(input->'end_projects','[]'); item jsonb; revisions jsonb; changed_project uuid;
begin
  if jsonb_typeof(added) is distinct from 'array' or jsonb_typeof(ended) is distinct from 'array' then raise exception 'INVALID_INPUT'; end if;
  for item in select value from jsonb_array_elements(ended) loop
    if jsonb_typeof(item)<>'object' or item-array['id','valid_to']<>'{}' or item->>'valid_to' is null then raise exception 'VALIDATION_FAILED'; end if;
    update sgi.vehicle_projects l set valid_to=(item->>'valid_to')::date
    where (l.org_id,l.vehicle_id,l.id)=(company,vehicle,(item->>'id')::uuid) and l.valid_to is null;
    if not found then raise exception 'STATE_CONFLICT'; end if;
  end loop;
  if jsonb_array_length(added)>0 then
    if exists(select from jsonb_array_elements(added) x where jsonb_typeof(x)<>'object' or x-array['project_id','valid_from','valid_to','expected_revision']<>'{}'
      or x->>'project_id' is null or x->>'valid_from' is null) then raise exception 'VALIDATION_FAILED'; end if;
    if exists(select from jsonb_array_elements(added) x group by (x->>'project_id')::uuid having count(distinct x->>'expected_revision')>1)
      then raise exception 'VALIDATION_FAILED'; end if;
    select coalesce(jsonb_object_agg((x->>'project_id')::uuid::text,x->'expected_revision') filter(where x->>'expected_revision' is not null),'{}') into revisions
      from jsonb_array_elements(added) x;
    begin
      perform sgi.bind_catalog_projects(company,array(select distinct (x->>'project_id')::uuid from jsonb_array_elements(added) x),revisions);
    exception when raise_exception then
      if sqlerrm='STALE_REVISION' then
        select p.id into changed_project from jsonb_each_text(revisions) expected
          join sgi.projects p on p.org_id=company and p.id=expected.key::uuid
          where p.revision<>expected.value::bigint order by p.id limit 1;
        if found then raise exception 'PROJECT_CHANGED' using detail=changed_project::text; end if;
        raise exception 'PROJECT_CHANGED';
      end if;
      raise;
    end;
    insert into sgi.vehicle_projects(org_id,vehicle_id,project_id,valid_from,valid_to)
      select company,vehicle,(x->>'project_id')::uuid,(x->>'valid_from')::date,(x->>'valid_to')::date from jsonb_array_elements(added) x;
  end if;
  return jsonb_array_length(added)+jsonb_array_length(ended)>0;
end $$;

create function sgi.fleet_data(company uuid,vehicle uuid,with_documents boolean,editing boolean default false) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
  select (to_jsonb(r)-'org_id')||jsonb_build_object('projects',coalesce((select jsonb_agg(to_jsonb(p)-'org_id'-'vehicle_id'
      order by p.valid_from desc,p.id) from sgi.fleet_project_links p where (p.org_id,p.vehicle_id)=(company,vehicle)
      and (not editing or p.valid_to is null or p.valid_to>=(now() at time zone 'America/Sao_Paulo')::date)),'[]')) into result
    from sgi.fleet_records r where (r.org_id,r.id)=(company,vehicle);
  if result is null then raise exception 'NOT_FOUND'; end if;
  return result||jsonb_build_object('documents',case when with_documents then sgi.fleet_documents(company,vehicle) else '[]'::jsonb end);
end $$;

-- As opções mantidas em edições alheias preservam o rótulo gravado, mesmo depois de desativadas.
create function sgi.fleet_options(company uuid,previous sgi.vehicles,ownership_code text,type_code text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb; ownership_label text:=previous.ownership_label; type_label text:=previous.vehicle_type_label;
begin
 if previous.id is null or (ownership_code is distinct from previous.ownership and type_code is distinct from previous.vehicle_type) then
   result:=sgi.bind_vehicle_options(company,type_code,ownership_code);
   return jsonb_build_object('ownership_label',result#>>'{ownership,label}','vehicle_type_label',result#>>'{vehicle_type,label}');
 end if;
 if ownership_code is distinct from previous.ownership then
   select e.label into ownership_label from sgi.vehicle_catalog_entries e where (e.org_id,e.kind,e.code)=(company,'ownership',ownership_code) and e.is_active for share;
   if not found then raise exception 'VALIDATION_FAILED'; end if;
 end if;
 if type_code is distinct from previous.vehicle_type then
   select e.label into type_label from sgi.vehicle_catalog_entries e where (e.org_id,e.kind,e.code)=(company,'vehicle_type',type_code) and e.is_active for share;
   if not found and type_code is not null then raise exception 'VALIDATION_FAILED'; end if;
 end if;
 return jsonb_build_object('ownership_label',ownership_label,'vehicle_type_label',type_label);
end $$;

create function sgi.fleet_save(provider uuid,person uuid,company uuid,actor uuid,op text,vehicle uuid,input jsonb,intent uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 old_row sgi.vehicles; new_row sgi.vehicles; labels jsonb; changed boolean; links_changed boolean;
 old_data jsonb; new_data jsonb; doc jsonb; document_target uuid; event uuid;
 actor_unit uuid; unit_kind text; unit_city text; unit_label text; at_time timestamptz;
begin
 if vehicle is not null then
   select v.* into old_row from sgi.vehicles v where (v.org_id,v.id)=(company,vehicle) and v.deleted_at is null for update;
   if not found then raise exception 'NOT_FOUND'; end if;
   if (input->>'revision')::bigint is distinct from old_row.revision then raise exception 'STALE_REVISION'; end if;
   old_data:=sgi.fleet_data(company,vehicle,true);
 end if;
 if op='vehicles.document' then doc:=input-'revision';
 else
   if input-array['plate','make','model','unit_id','ownership','vehicle_type','municipality','revision','projects','end_projects','document']<>'{}'
     or (op='vehicles.create' and input ?| array['revision','end_projects']) then raise exception 'INVALID_INPUT'; end if;
   doc:=input->'document';
 end if;
 new_row:=old_row;
 if op<>'vehicles.document' then
   new_row:=jsonb_populate_record(old_row,input-array['projects','end_projects','document','revision']);
 end if;
 if ((old_row.id is null or input?'make') and length(btrim(coalesce(new_row.make,''))) not between 1 and 200)
   or ((old_row.id is null or input?'model') and length(btrim(coalesce(new_row.model,''))) not between 1 and 200)
   or length(coalesce(new_row.plate,'')) not between 1 and 40 or sgi.normalize_plate(new_row.plate)=''
   or new_row.unit_id is null or new_row.ownership is null then raise exception 'VALIDATION_FAILED'; end if;
 new_row.make:=btrim(new_row.make); new_row.model:=btrim(new_row.model);
 select u.city,u.name into unit_city,unit_label from sgi.units u where (u.org_id,u.id)=(company,new_row.unit_id) for share;
 if not found then raise exception 'NOT_FOUND'; end if;
 if old_row.id is null and not input?'municipality' then new_row.municipality:=unit_city; end if;
 if new_row.municipality is distinct from old_row.municipality and new_row.municipality is not null then
   perform from sgi.municipalities m where m.ibge_code=new_row.municipality and m.is_active for share;
   if not found then raise exception 'VALIDATION_FAILED'; end if;
 end if;
 labels:=sgi.fleet_options(company,old_row,new_row.ownership,new_row.vehicle_type);
 changed:=old_row.id is null or
   (new_row.plate,new_row.make,new_row.model,new_row.unit_id,new_row.municipality,new_row.vehicle_type,new_row.ownership) is distinct from
   (old_row.plate,old_row.make,old_row.model,old_row.unit_id,old_row.municipality,old_row.vehicle_type,old_row.ownership);
 if old_row.id is null then
   insert into sgi.vehicles(org_id,plate,make,model,unit_id,municipality,ownership,ownership_label,vehicle_type,vehicle_type_label)
   values(company,new_row.plate,new_row.make,new_row.model,new_row.unit_id,new_row.municipality,new_row.ownership,
     labels->>'ownership_label',new_row.vehicle_type,labels->>'vehicle_type_label') returning id into vehicle;
 end if;
 links_changed:=sgi.fleet_project_changes(company,vehicle,case when op='vehicles.document' then '{}'::jsonb else input end);
 if doc is not null then document_target:=sgi.fleet_add_document(provider,person,company,vehicle,actor,doc,intent); end if;
 if not changed and not links_changed and doc is null then
   return jsonb_build_object('id',vehicle,'revision',old_row.revision);
 end if;
 if old_row.id is not null then
   update sgi.vehicles set plate=new_row.plate,make=new_row.make,model=new_row.model,unit_id=new_row.unit_id,municipality=new_row.municipality,
     ownership=new_row.ownership,ownership_label=labels->>'ownership_label',vehicle_type=new_row.vehicle_type,vehicle_type_label=labels->>'vehicle_type_label'
     where org_id=company and id=vehicle;
 end if;
 if changed then
   at_time:=clock_timestamp();
   update sgi.vehicle_history h set valid_until=at_time where (h.org_id,h.vehicle_id)=(company,vehicle) and h.valid_until is null;
   insert into sgi.vehicle_history(org_id,vehicle_id,plate,make,model,unit_id,unit_name,municipality,ownership,ownership_label,vehicle_type,vehicle_type_label,effective_at)
     values(company,vehicle,new_row.plate,new_row.make,new_row.model,new_row.unit_id,unit_label,new_row.municipality,new_row.ownership,
       labels->>'ownership_label',new_row.vehicle_type,labels->>'vehicle_type_label',at_time);
 end if;
 new_data:=sgi.fleet_data(company,vehicle,true);
 select u.id,u.kind into strict actor_unit,unit_kind from sgi.accounts a
   join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id) join sgi.units u on (u.org_id,u.id)=(e.org_id,e.unit_id)
   where (a.org_id,a.id)=(company,actor) for share of e,u;
 insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
 values(company,actor,op,case when op='vehicles.document' then document_target else vehicle end,(new_data->>'revision')::bigint,intent,
   jsonb_build_object('previous',old_data,'current',new_data,'vehicle_id',vehicle,'document_version_id',document_target,'actor_unit_id',actor_unit))
 returning id into event;
 if unit_kind='branch' then perform sgi.record_lead_obligation(company,event,'fleet.change',actor); end if;
 return jsonb_build_object('id',vehicle,'revision',(new_data->>'revision')::bigint);
end $$;

create function sgi.fleet_command(provider uuid,person uuid,operation text,target uuid,input jsonb,command_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 company uuid; actor uuid; action text; unit uuid; writing boolean:=operation in ('vehicles.create','vehicles.update','vehicles.document');
 saved sgi.command_receipts; fingerprint bytea; result jsonb; row_id uuid; specific_constraint text; attachment jsonb;
begin
 if operation is null or operation not in ('vehicles.create','vehicles.update','vehicles.document','vehicles.get','vehicles.edit','vehicles.history',
   'vehicles.list','vehicles.facets','selectors.units','selectors.projects','selectors.vehicles') or jsonb_typeof(input) is distinct from 'object' or
   (writing<>(command_key is not null)) or ((target is not null)<>(operation in ('vehicles.update','vehicles.document','vehicles.get','vehicles.edit','vehicles.history')))
   then raise exception 'INVALID_INPUT'; end if;
 company:=sgi.require_session_capability(provider,person,'vehicle_registry');
 select s.account_id into strict actor from sgi.sessions s join sgi.session_scope(provider,person) sc on sc.context=s.id;
 action:=case when operation='selectors.vehicles' then 'request.review' when writing or operation in ('selectors.units','selectors.projects','vehicles.edit') then 'fleet.write' else 'fleet.read' end;
 if not sgi.permission_allows(provider,person,action,company) then raise exception 'ACTION_FORBIDDEN'; end if;
 if operation='selectors.vehicles' then
   perform sgi.require_session_capability(provider,person,'logistics');
   if sgi.current_lead(company) is distinct from actor then raise exception 'ACTION_FORBIDDEN'; end if;
 end if;
 -- O vínculo toma o arquivo antes do veículo, assim como a conclusão e o cancelamento da 09.
 -- O comando de reserva em replay e a finalização da inspeção podem vir do pai;
 -- nesse encontro, não manter o lock da reserva enquanto espera por ele.
 if writing then
   attachment:=case when operation='vehicles.document' then input else input->'document' end;
   if attachment is not null then
     perform from sgi.files f where (f.org_id,f.id)=(company,(attachment->>'file_id')::uuid)
       and f.reserved_by=actor and f.purpose='vehicle_document' and f.origin='upload'
       and f.draft_handle_digest=attachment->>'draft_handle_digest' for update;
     if not found then raise exception 'NOT_FOUND'; end if;
   end if;
 end if;
 if target is not null then
   if writing and attachment is not null then
     begin
       select v.unit_id into unit from sgi.vehicles v where (v.org_id,v.id)=(company,target) and v.deleted_at is null for update nowait;
     exception when lock_not_available then raise exception 'STATE_CONFLICT';
     end;
   elsif writing then
     select v.unit_id into unit from sgi.vehicles v where (v.org_id,v.id)=(company,target) and v.deleted_at is null for update;
   else
     select v.unit_id into unit from sgi.vehicles v where (v.org_id,v.id)=(company,target) and (operation='vehicles.history' or v.deleted_at is null) for share;
   end if;
   if not found then raise exception 'NOT_FOUND'; end if;
   if not sgi.permission_allows(provider,person,action,company,unit) then raise exception 'ACTION_FORBIDDEN'; end if;
 end if;
 if not writing then
   if operation in ('vehicles.get','vehicles.edit','vehicles.facets','vehicles.history') and input<>'{}' then raise exception 'INVALID_INPUT'; end if;
   case operation
     when 'vehicles.get' then return sgi.fleet_data(company,target,true);
     when 'vehicles.edit' then return sgi.fleet_data(company,target,sgi.permission_allows(provider,person,'fleet.read',company,unit),true);
     when 'vehicles.facets' then return sgi.fleet_facets(company);
     when 'vehicles.list' then return sgi.fleet_list(company,input);
     when 'vehicles.history' then
       select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'effective_at',h.effective_at,'valid_until',h.valid_until,
         'unit_id',h.unit_id,'unit_name',h.unit_name,'plate',h.plate,'municipality',h.municipality,
         'municipality_name',m.name||' / '||m.uf,'ownership',h.ownership,'ownership_label',h.ownership_label) order by h.effective_at desc),'[]')
         into result from sgi.vehicle_history h left join sgi.municipalities m on m.ibge_code=h.municipality
         where (h.org_id,h.vehicle_id)=(company,target);
       return result;
     else return sgi.fleet_selector(company,operation,input);
   end case;
 end if;
 fingerprint:=sha256(convert_to(jsonb_build_array(target,input)::text,'UTF8'));
 perform pg_advisory_xact_lock(hashtextextended(actor::text||operation||command_key::text,0));
 delete from sgi.command_receipts r where r.org_id=company and r.actor_id=actor and r.created_at<=clock_timestamp()-interval '24 hours';
 select r.* into saved from sgi.command_receipts r where (r.org_id,r.actor_id,r.operation,r.command_key)=
   (company,actor,fleet_command.operation,fleet_command.command_key);
 if found then
   if saved.input_digest<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
   row_id:=(saved.result->>'id')::uuid;
   select v.unit_id into unit from sgi.vehicles v where (v.org_id,v.id)=(company,row_id) and v.deleted_at is null for share;
   if not found then raise exception 'NOT_FOUND'; end if;
   if not sgi.permission_allows(provider,person,action,company,unit) then raise exception 'ACTION_FORBIDDEN'; end if;
   return saved.result;
 end if;
 result:=sgi.fleet_save(provider,person,company,actor,operation,target,input,command_key);
 insert into sgi.command_receipts(org_id,actor_id,operation,command_key,input_digest,result)
   values(company,actor,operation,command_key,fingerprint,result);
 return result;
exception when unique_violation then
  get stacked diagnostics specific_constraint=constraint_name;
  if specific_constraint='fleet_active_plate' then raise exception 'PLATE_TAKEN'; end if;
  raise;
when exclusion_violation then raise exception 'PERIOD_OVERLAP';
when invalid_text_representation or numeric_value_out_of_range or check_violation or not_null_violation or
  datetime_field_overflow or invalid_datetime_format or data_exception then raise exception 'VALIDATION_FAILED';
end $$;
revoke all on function sgi.active_transport_vehicle(uuid,uuid,uuid),sgi.fleet_facets(uuid),sgi.fleet_list(uuid,jsonb),
 sgi.fleet_selector(uuid,text,jsonb),sgi.fleet_project_changes(uuid,uuid,jsonb),sgi.fleet_options(uuid,sgi.vehicles,text,text),
 sgi.fleet_data(uuid,uuid,boolean,boolean),sgi.fleet_save(uuid,uuid,uuid,uuid,text,uuid,jsonb,uuid),
 sgi.fleet_command(uuid,uuid,text,uuid,jsonb,uuid) from public,anon,authenticated,sgi_auth_broker,service_role;

-- A SPEC 19 chamará este contrato no próprio commit do serviço. Abrir a ficha em B
-- não conserva o direito local se o veículo já passou à unidade A.
create function sgi.require_vehicle_service_scope(provider uuid,person uuid,vehicle uuid) returns uuid
language plpgsql security invoker set search_path='' as $$
declare company uuid:=sgi.require_session_capability(provider,person,'maintenance'); current_unit uuid;
begin
  select v.unit_id into current_unit from sgi.vehicles v where (v.org_id,v.id)=(company,vehicle) and v.deleted_at is null for share;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not sgi.permission_allows(provider,person,'service.write',company,current_unit) then raise exception 'ACTION_FORBIDDEN'; end if;
  return current_unit;
end $$;
revoke all on function sgi.require_vehicle_service_scope(uuid,uuid,uuid) from public,anon,authenticated,sgi_auth_broker,service_role;
