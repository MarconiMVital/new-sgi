-- O runner carrega a fixture em transação. Os dois tenants existem somente no ensaio.
create function pg_temp.deny_request(who text,op text,target uuid,body jsonb,key uuid,expected text)
returns void language plpgsql as $$
begin
  begin perform pg_temp.request_as(who,op,target,body,key);
  exception when raise_exception then if sqlerrm=expected then return; end if; raise; end;
  raise exception 'Comando % deveria retornar %',op,expected;
end $$;
do $$
declare t request_tenants:=(select x from request_tenants x where n='X');
  y request_tenants:=(select x from request_tenants x where n='Y');
  form jsonb:=pg_temp.people_form(); command uuid:=gen_random_uuid();
  record_id uuid; d jsonb; approval jsonb; assigned jsonb; intent jsonb; rows_count integer;
  body jsonb; review_id uuid; direct_id uuid; other_id uuid; round integer; rev integer:=1;
begin
  assert not has_table_privilege('authenticated','sgi.requests','SELECT');
  assert not has_table_privilege('sgi_auth_login','sgi.request_events','UPDATE');
  assert not has_function_privilege('service_role','sgi.request_command(uuid,uuid,text,uuid,jsonb,uuid)','EXECUTE');
  assert has_function_privilege('sgi_auth_login','sgi.request_command(uuid,uuid,text,uuid,jsonb,uuid)','EXECUTE');
  foreach body in array array[form-'origin',form-'departure_time',form||'{"project_ids":[]}',form||'{"return_date":"2025-12-31"}',
    form||'{"needs_lodging":true}',form||'{"needs_allowance":false}',form||'{"same_vehicle":false}',
    jsonb_set(form,'{allowances,0,requested_cents}','"0"'),form||jsonb_build_object('allowances',(form->'allowances')||(form->'allowances')),
    jsonb_set(form,'{allowances,0,employee_id}',to_jsonb(y.traveler))] loop
    perform pg_temp.deny_request('requester','requests.create',null,body,command,'VALIDATION_FAILED');
  end loop;
  perform pg_temp.deny_request('requester','requests.create',null,form||jsonb_build_object('project_ids',array[y.project]),command,'NOT_FOUND');
  perform pg_temp.deny_request('requester','requests.create',null,form||jsonb_build_object('employee_ids',array[y.traveler]),command,'NOT_FOUND');
  assert (select first_used_at is null from sgi.projects where id=t.project);
  d:=pg_temp.request_as('requester','requests.create',null,form,command);
  record_id:=(d->>'id')::uuid;
  assert d=pg_temp.request_as('requester','requests.create',null,form,command);
  perform pg_temp.deny_request('requester','requests.create',null,form||'{"notes":"Outra"}',command,'IDEMPOTENCY_CONFLICT');
  assert (select first_used_at is not null from sgi.projects where id=t.project);
  other_id:=(pg_temp.request_as('requester','requests.create',null,pg_temp.people_form('Y'),gen_random_uuid(),'Y')->>'id')::uuid;
  assert (pg_temp.request_as('local','requests.list',null,'{"scope":"org"}')->>'total')::int=1;
  perform pg_temp.deny_request('lead','requests.get',other_id,'{}',null,'NOT_FOUND');
  perform pg_temp.deny_request('passenger','requests.get',record_id,'{}',null,'NOT_FOUND');
  perform pg_temp.deny_request('finance','requests.get',record_id,'{}',null,'ACTION_FORBIDDEN');
  perform pg_temp.deny_request('local','requests.decide',record_id,'{"revision":1,"decision":"return","reason":"Rever"}',command,'ACTION_FORBIDDEN');
  perform pg_temp.deny_request('requester','requests.list',null,'{"scope":"org"}',null,'ACTION_FORBIDDEN');
  assert pg_temp.request_as('passenger','requests.list',null,'{}')->>'total'='0';
  assert pg_temp.request_as('local','requests.get',record_id,'{}')->>'can_review'='false';
  assert pg_temp.request_as('lead','requests.get',record_id,'{}')->>'can_review'='true';
  for round in 1..2 loop
    perform pg_temp.deny_request('lead','requests.decide',record_id,jsonb_build_object('revision',rev,'decision','return','reason',' '),command,'VALIDATION_FAILED');
    perform pg_temp.request_as('lead','requests.decide',record_id,jsonb_build_object('revision',rev,'decision','return','reason','Confira a equipe'),gen_random_uuid());
    rev:=rev+1;
    body:=form||jsonb_build_object('revision',rev,'notes','Correção '||round);
    if round=1 then
      -- Representa pedido devolvido vindo da importação. Não existe comando público para criar esta exceção.
      update sgi.requests set legacy_without_project=true where id=record_id;
      delete from sgi.request_projects where request_id=record_id;
      assert pg_temp.request_as('requester','requests.get',record_id,'{}')->'projects'='[]';
      perform pg_temp.deny_request('requester','requests.resubmit',record_id,body||'{"project_ids":[]}',command,'VALIDATION_FAILED');
    end if;
    perform pg_temp.deny_request('passenger','requests.resubmit',record_id,body,gen_random_uuid(),'NOT_FOUND');
    perform pg_temp.request_as('requester','requests.resubmit',record_id,body,gen_random_uuid());
    rev:=rev+1;
  end loop;
  d:=pg_temp.request_as('lead','requests.get',record_id,'{}');
  assert jsonb_array_length(d->'events')=5 and d->'events'->0->'snapshot'->>'notes' is null
    and d->'events'->2->'snapshot'->>'notes'='Correção 1' and d->'events'->4->'snapshot'->>'notes'='Correção 2';
  review_id:=(d#>>'{allowances,0,id}')::uuid;
  assigned:=jsonb_build_array(jsonb_build_object('stage','common','transport','company_vehicle','vehicle_id',t.vehicle));
  approval:=jsonb_build_object('decision','approve','revision',rev,'assignments',assigned,
    'reviewed_allowances',jsonb_build_array(jsonb_build_object('allowance_id',review_id,'reviewed_cents','10000')));
  perform pg_temp.deny_request('lead','requests.decide',record_id,approval||'{"revision":1}',command,'STALE_REVISION');
  perform pg_temp.deny_request('lead','requests.decide',record_id,approval||'{"reviewed_allowances":[]}',command,'VALIDATION_FAILED');
  perform pg_temp.deny_request('lead','requests.decide',record_id,jsonb_set(approval,'{assignments,0,vehicle_id}',to_jsonb(y.vehicle)),command,'NOT_FOUND');
  assert not exists(select from sgi.transport_assignments where request_id=record_id);
  d:=pg_temp.request_as('lead','requests.decide',record_id,approval,command);
  assert d=pg_temp.request_as('lead','requests.decide',record_id,approval,command) and d->>'state'='approved';
  assert pg_temp.request_as('local','requests.list',null,'{"state":"approved","finance_state":"awaiting_finance","from":"2026-01-01","to":"2026-01-31"}')->>'total'='1';
  assert pg_temp.request_as('local','requests.list',null,'{"scope":"self"}')->>'total'='0';
  assert (select requested_cents=12000 and reviewed_cents=10000 and finance_state='awaiting_finance' and final_cents is null from sgi.allowances where id=review_id);
  assert not exists(select from sgi.module_open_requests where org_id=t.org);
  assert exists(select from sgi.module_open_requests where org_id=y.org);
  -- A direta já nasce aprovada e usa duas etapas sem escolher propriedade.
  assigned:=jsonb_build_array(assigned->0||'{"stage":"execution"}',assigned->0||'{"stage":"transfer"}');
  body:=(form-'common_type')||jsonb_build_object('same_vehicle',false,'transfer_type','car','execution_type','bus','assignments',assigned,
    'reviewed_allowances',jsonb_build_array(jsonb_build_object('employee_id',t.traveler,'reviewed_cents','11000')));
  direct_id:=(pg_temp.request_as('lead','requests.create',null,body,gen_random_uuid())->>'id')::uuid;
  assert (select count(*)=1 and min(event)='direct_created' from sgi.request_events where request_id=direct_id);
  assert (select count(*)=2 from sgi.transport_assignments where request_id=direct_id);
  d:=pg_temp.request_as('lead','requests.get',direct_id,'{}');
  assert d->>'creation_mode'='direct' and d->>'requester_id'=d->>'created_by' and d->>'created_by_name'='lead';
  record_id:=(pg_temp.request_as('requester','requests.create',null,form,gen_random_uuid())->>'id')::uuid;
  perform pg_temp.request_as('lead','requests.decide',record_id,'{"revision":1,"decision":"reject","reason":"Viagem cancelada"}',gen_random_uuid());
  assert (select reviewed_cents is null and final_cents is null and finance_state is null from sgi.allowances where request_id=record_id);
  assert not exists(select from sgi.transport_assignments where request_id=record_id);
end $$;
-- Datas invertidas em relação ao UUID, empate de data e mudança de estado entre páginas.
do $$
declare reqs uuid[]; generated uuid[]:='{}'; foreign_id uuid; response jsonb; i int;
  form jsonb:=pg_temp.people_form()||'{"departure_date":"2044-06-14"}';
  filters jsonb:='{"scope":"self","state":"pending","from":"2044-06-14","to":"2044-06-14","limit":1}';
begin
  for i in 1..3 loop
    generated:=array_append(generated,(pg_temp.request_as('requester','requests.create',null,form,gen_random_uuid())->>'id')::uuid);
  end loop;
  select array_agg(item order by item) into reqs from unnest(generated) item;
  update sgi.requests r set created_at=case when r.id=reqs[2] then '2026-06-10T13:00:00Z'::timestamptz else '2026-06-11T13:00:00Z'::timestamptz end
    where r.id=any(reqs);
  response:=pg_temp.request_as('requester','requests.list',null,filters);
  assert response->>'total'='3' and (response#>>'{items,0,id}')::uuid=reqs[3] and jsonb_array_length(response->'items')=1;
  -- Após sair do filtro, o UUID do último item segue resolvendo o ponto da paginação da conta.
  perform pg_temp.request_as('lead','requests.decide',reqs[3],'{"revision":1,"decision":"reject","reason":"Alteração"}',gen_random_uuid());
  response:=pg_temp.request_as('requester','requests.list',null,filters||jsonb_build_object('after',reqs[3]));
  assert response->>'total'='2' and (response#>>'{items,0,id}')::uuid=reqs[1] and not (response->'items'->0 ? 'created_at');
  response:=pg_temp.request_as('requester','requests.list',null,filters||jsonb_build_object('after',reqs[1]));
  assert (response#>>'{items,0,id}')::uuid=reqs[2];
  assert pg_temp.request_as('requester','requests.list',null,filters||jsonb_build_object('after',reqs[2]))->'items'='[]';
  select r.id into strict foreign_id from sgi.requests r join request_tenants t on t.org=r.org_id and t.n='Y' limit 1;
  perform pg_temp.deny_request('local','requests.list',null,jsonb_build_object('scope','org','after',foreign_id),null,'INVALID_INPUT');
  perform pg_temp.deny_request('passenger','requests.list',null,filters||jsonb_build_object('after',reqs[1]),null,'INVALID_INPUT');
end $$;

-- Falha depois de persistir viagem, auditoria e outbox. A repetição pode usar a mesma intenção.
create function pg_temp.abort_request_receipt() returns trigger language plpgsql as $$
begin
  if new.operation='requests.decide' then raise exception 'TEST_ABORT_RECEIPT'; end if;
  return new;
end $$;
create trigger request_rollback_test before insert on sgi.command_receipts
  for each row execute function pg_temp.abort_request_receipt();
do $$
declare request_key uuid; key uuid:=gen_random_uuid(); receipt jsonb; rejection jsonb:='{"revision":1,"decision":"reject","reason":"Sem deslocamento"}';
begin
  request_key:=(pg_temp.request_as('requester','requests.create',null,pg_temp.people_form(),gen_random_uuid())->>'id')::uuid;
  perform pg_temp.deny_request('lead','requests.decide',request_key,rejection,key,'TEST_ABORT_RECEIPT');
  assert (select r.state='pending' and r.revision=1 from sgi.requests r where r.id=request_key);
  assert not exists(select from sgi.request_events e where e.request_id=request_key and e.event='rejected');
  assert not exists(select from sgi.audit_events a where a.command_key=key);
  assert not exists(select from sgi.deliveries d join sgi.request_events e on d.request_event_id=e.id where e.request_id=request_key);
  drop trigger request_rollback_test on sgi.command_receipts;
  receipt:=pg_temp.request_as('lead','requests.decide',request_key,rejection,key);
  assert receipt->>'state'='rejected' and receipt->>'revision'='2';
  -- O ex-titular perde também o acesso ao resultado idempotente da mesma decisão.
  update sgi.memberships set revoked_at=clock_timestamp() where account_id=(select u.account from request_users u where n='X' and label='lead')
    and exclusive_lead and revoked_at is null;
  perform pg_temp.deny_request('lead','requests.decide',request_key,rejection,key,'ACTION_FORBIDDEN');
end $$;
-- O rótulo do cabeçalho e as revisões dos projetos seguem o subject e a sessão do provedor.
do $$
declare author request_users; outsider request_users; financer request_users; tenant request_tenants; options jsonb;
  selection integer; id uuid; returned_snapshot jsonb; resubmission jsonb; observed jsonb;
begin
  select * into strict author from request_users where n='X' and label='requester';
  select * into strict outsider from request_users where n='Y' and label='requester';
  select * into strict financer from request_users where n='X' and label='finance';
  select * into strict tenant from request_tenants where n='X';
  update sgi.units u set name='Filial da outra empresa' where (u.org_id,u.id)=(outsider.org,outsider.unit);
  assert sgi.session_unit_name(author.sid,author.subject)='Filial';
  assert sgi.session_unit_name(outsider.sid,outsider.subject)='Filial da outra empresa';
  assert sgi.session_unit_name(author.sid,outsider.subject) is null;
  assert not has_function_privilege('authenticated','sgi.session_unit_name(uuid,uuid)','EXECUTE');
  assert not has_function_privilege('anon','sgi.request_project_options(uuid,uuid,jsonb)','EXECUTE');
  options:=sgi.request_project_options(author.sid,author.subject,'{"q":"REQ-1","limit":10}');
  assert jsonb_array_length(options)=1 and (options->0->>'id')::uuid=tenant.project;
  selection:=(options->0->>'revision')::int;
  assert selection=(select revision from sgi.projects where projects.id=tenant.project);
  begin
    perform sgi.request_project_options(financer.sid,financer.subject,'{}');
    raise exception 'Financeiro obteve seletor de pedido sem concessão';
  exception when raise_exception then if sqlerrm<>'ACTION_FORBIDDEN' then raise; end if; end;
  update sgi.projects set label='Projeto renomeado' where projects.id=tenant.project;
  perform pg_temp.deny_request('requester','requests.create',null,pg_temp.people_form()||
    jsonb_build_object('project_revisions',jsonb_build_object(upper(tenant.project::text),selection)),gen_random_uuid(),'PROJECT_CHANGED');

  -- Restauração sintética de uma revisão legada sem projeto, com metadados e autoria originais.
  insert into sgi.requests(org_id,requester_id,created_by,unit_id,kind,creation_mode,state,origin,destination,
    departure_date,departure_time,legacy_without_project,notes)
    values(author.org,author.account,author.account,author.unit,'people','submitted','returned','3550308','3509502',
      '2025-07-01','09:00',true,'Texto do legado') returning requests.id into id;
  insert into sgi.request_needs(org_id,request_id,same_vehicle,mobilized,common_type,needs_lodging,needs_allowance)
    values(author.org,id,true,false,'car',false,false);
  insert into sgi.participants values(author.org,id,tenant.traveler);
  returned_snapshot:=sgi.request_snapshot(author.org,id);
  insert into sgi.request_events(org_id,request_id,revision,event,actor_id,actor_name,at,reason,snapshot)
    select author.org,id,1,'returned',u.account,'Autoria preservada','2025-06-30T10:00:00Z','Faltou projeto',returned_snapshot
    from request_users u where n='X' and label='lead';
  resubmission:=pg_temp.people_form()||'{"revision":1,"project_ids":[]}';
  perform pg_temp.deny_request('requester','requests.resubmit',id,resubmission,gen_random_uuid(),'VALIDATION_FAILED');
  resubmission:=resubmission||jsonb_build_object('project_ids',array[tenant.project]);
  perform pg_temp.request_as('requester','requests.resubmit',id,resubmission,gen_random_uuid());
  observed:=pg_temp.request_as('requester','requests.get',id,'{}');
  assert observed->'events'->0->'snapshot'=returned_snapshot and returned_snapshot->'projects'='[]' and
    observed#>>'{events,0,actor_name}'='Autoria preservada' and observed#>>'{events,0,reason}'='Faltou projeto';
  assert observed->>'state'='pending' and observed->>'revision'='2' and observed->>'legacy_without_project'='true'
    and (observed#>>'{projects,0,id}')::uuid=tenant.project and observed#>>'{events,1,event}'='resubmitted';
  update sgi.sessions set revoked_at=clock_timestamp() where provider_session_id=author.sid;
  assert sgi.session_unit_name(author.sid,author.subject) is null;
end $$;
rollback;
