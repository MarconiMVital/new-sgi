-- A fixture de solicitações e o runner abrem uma transação que termina em rollback.
set local plpgsql.check_asserts=on;
update sgi.protocol_render_jobs set available_at='infinity';
do $$
declare l request_users; party request_users; form jsonb; result jsonb; trip_id uuid; protocol uuid; job jsonb; stale_lease uuid;
  photo jsonb; command uuid:=gen_random_uuid(); hash text:=repeat('a',64); attempt int;
begin
  select * into strict l from request_users where n='X' and label='lead';
  select * into strict party from request_users where n='X' and label='requester';
  assert not has_function_privilege('service_role','sgi.retry_protocol_render(uuid,text,uuid)','EXECUTE');
  assert not has_function_privilege('sgi_auth_broker','sgi.retry_protocol_render(uuid,text,uuid)','EXECUTE');
  assert not has_function_privilege('authenticated','sgi.retry_protocol_render(uuid,text,uuid)','EXECUTE');
  assert not has_function_privilege('anon','sgi.retry_protocol_render(uuid,text,uuid)','EXECUTE');
  assert not has_table_privilege('sgi_auth_broker','sgi.protocol_render_inventory','SELECT');
  assert not has_table_privilege('service_role','sgi.protocol_render_recoveries','INSERT');
  form:=(pg_temp.people_form()-array['employee_ids','same_vehicle','mobilized','common_type','needs_lodging','needs_allowance','allowances'])
    ||jsonb_build_object('kind','materials','assignments','[{"stage":"common","transport":"bus"}]'::jsonb,'reviewed_allowances','[]'::jsonb,
      'shipment',jsonb_build_object('transport_need','Baú','recipient_account_id',party.account,'items','[{"description":"Peça","quantity":1}]'::jsonb));
  result:=sgi.request_command_v5(l.sid,l.subject,'requests.create',null,form,gen_random_uuid());
  trip_id:=(result->>'id')::uuid;
  select p.id,p.snapshot into strict protocol,photo from sgi.protocols p join sgi.shipments s on s.id=p.shipment_id where s.request_id=trip_id;
  for attempt in 1..6 loop
    job:=public.sgi_claim_protocol_render();
    assert (job#>>'{snapshot,id}')::uuid=protocol and job->'snapshot'=photo;
    assert (select state='leased' and attempts=attempt from sgi.protocol_render_inventory where protocol_id=protocol);
    begin
      perform sgi.retry_protocol_render(protocol,'worker_restored',command);
      raise exception 'LEASE_INTERROMPIDO';
    exception when raise_exception then assert sqlerrm='STATE_CONFLICT',sqlerrm; end;
    -- A Edge caiu sem concluir; avançar só o vencimento do lease desta fixture.
    update sgi.protocol_render_jobs set available_at=clock_timestamp()-interval '1 second' where protocol_id=protocol;
  end loop;
  stale_lease:=(job->>'lease')::uuid;
  assert public.sgi_claim_protocol_render() is null;
  assert (select state='exhausted' and attempts=6 from sgi.protocol_render_inventory where protocol_id=protocol);
  -- Mudanças do tenant acontecem em um sub-bloco revertido para restaurar a própria fixture.
  begin
    update sgi.companies set status='suspended',generation=generation+1 where id=l.org;
    assert (select state='ineligible' from sgi.protocol_render_inventory where protocol_id=protocol);
    begin
      perform sgi.retry_protocol_render(protocol,'renderer_restored',command);
      raise exception 'SUSPENSA_ACEITA';
    exception when raise_exception then assert sqlerrm='STATE_CONFLICT',sqlerrm; end;
    update sgi.companies set status='active' where id=l.org;
    assert (select c.generation<>p.generation from sgi.companies c join sgi.protocols p on p.org_id=c.id where p.id=protocol);
    begin
      perform sgi.retry_protocol_render(protocol,'renderer_restored',command);
      raise exception 'GERACAO_DIVERGENTE_ACEITA';
    exception when raise_exception then assert sqlerrm='STATE_CONFLICT',sqlerrm; end;
    raise exception 'RESTAURAR_FIXTURE';
  exception when raise_exception then if sqlerrm<>'RESTAURAR_FIXTURE' then raise; end if; end;
  assert not exists(select from sgi.protocol_render_recoveries where protocol_id=protocol);

  perform sgi.retry_protocol_render(protocol,'renderer_restored',command);
  assert (select state='ready' and attempts=0 and last_recovery_at is not null from sgi.protocol_render_inventory where protocol_id=protocol);
  job:=public.sgi_claim_protocol_render();
  assert job->'snapshot'=photo and (job->>'lease')::uuid<>stale_lease;
  -- Repetição do comando anterior não mexe na nova tentativa.
  perform sgi.retry_protocol_render(protocol,'renderer_restored',command);
  assert (select count(*)=1 from sgi.protocol_render_recoveries where protocol_id=protocol and operator_name=session_user and exhausted_attempts=6);
  assert (select attempts=1 and state='leased' from sgi.protocol_render_inventory where protocol_id=protocol);
  begin
    perform sgi.retry_protocol_render(protocol,'storage_restored',command);
    raise exception 'RECIBO_DIVERGENTE';
  exception when raise_exception then assert sqlerrm='IDEMPOTENCY_CONFLICT',sqlerrm; end;

  -- Metadado do upload privado, como nos testes do Storage. A geração dos bytes e
  -- a conciliação do mesmo PDF após resposta perdida também são exercitadas em Deno.
  insert into storage.objects(bucket_id,name,metadata)
    values('sgi-documents','protocols/'||protocol||'.pdf','{"size":300,"mimetype":"application/pdf"}');
  assert not public.sgi_finish_protocol_render(protocol,stale_lease,hash);
  assert public.sgi_finish_protocol_render(protocol,(job->>'lease')::uuid,hash);
  perform sgi.retry_protocol_render(protocol,'renderer_restored',command);
  begin
    perform sgi.retry_protocol_render(protocol,'renderer_restored',gen_random_uuid());
    raise exception 'DOCUMENTO_REABERTO';
  exception when raise_exception then assert sqlerrm='STATE_CONFLICT',sqlerrm; end;
  assert (select state='rendered' from sgi.protocol_render_inventory where protocol_id=protocol);
  assert (select snapshot=photo and document_id=protocol and document_sha256=hash from sgi.protocols where id=protocol);
  assert (select count(*)=1 from storage.objects where (bucket_id,name)=('sgi-documents','protocols/'||protocol||'.pdf'));
  assert not exists(select from sgi.protocol_render_jobs where protocol_id=protocol);
end $$;
rollback;
