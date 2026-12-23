-- Executado com os dois tenants, solicitante e gestor das fixtures de solicitações.
update pgmq.q_sgi_request_notices set vt='infinity';
update sgi.protocol_render_jobs set available_at='infinity';
create function pg_temp.material_as(who text,op text,target uuid,body jsonb,key uuid default null) returns jsonb language sql as $$
  select sgi.request_command_v5(sid,subject,op,target,body,key) from request_users where label=who and n='X'
$$;
do $$
declare common jsonb:=pg_temp.people_form(); material jsonb; shipment jsonb; output jsonb; detail jsonb;
  direct_form jsonb; lead record; owner record; recipient record; signature uuid:=gen_random_uuid(); trip uuid; mixed uuid;
  receipt uuid; attach uuid; pending uuid; other uuid; delivery record; rounds int; review jsonb; job jsonb; correction jsonb; replay_key uuid;
begin
  select * into strict lead from request_users where n='X' and label='lead';
  select * into strict owner from request_users where n='X' and label='requester';
  select * into strict recipient from request_users where n='X' and label='passenger';
  select account into strict other from request_users where n='Y' and label='passenger';
  shipment:=jsonb_build_object('recipient_account_id',recipient.account,'transport_need','Baú fechado',
    'items','[{"description":"Peças","quantity":2}]'::jsonb,'attachments','[]'::jsonb);
  material:=(common-array['employee_ids','same_vehicle','mobilized','common_type','needs_lodging','needs_allowance','allowances'])
    ||jsonb_build_object('kind','materials','shipment',shipment);
  begin
    perform pg_temp.material_as('requester','requests.create',null,jsonb_set(material,'{shipment,items,0,quantity}','0'),gen_random_uuid());
    raise exception 'QUANTIDADE_ACEITA';
  exception when raise_exception then assert sqlerrm='VALIDATION_FAILED',sqlerrm; end;
  begin
    perform pg_temp.material_as('requester','requests.create',null,jsonb_set(material,'{shipment,recipient_account_id}',to_jsonb(other)),gen_random_uuid());
    raise exception 'CONTA_FORA_DO_TENANT';
  exception when raise_exception then assert sqlerrm='NOT_FOUND',sqlerrm; end;
  detail:=sgi.request_shipment_parties(owner.sid,owner.subject,'{"q":"pass","limit":5}');
  assert detail->>'total'='1' and detail#>>'{items,0,id}'=recipient.account::text;
  -- Reservar pelo mesmo gateway da interface. O scanner é substituído aqui pelo estado aprovado.
  for rounds in 1..2 loop
    output:=sgi.file_command(owner.sid,owner.subject,'reserve',null,jsonb_build_object('purpose','material_attachment',
      'name','Guia.pdf','media_type','application/pdf','size_bytes',12,'ticket_digest',encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),
      'draft_handle_digest',repeat('a',64)),gen_random_uuid());
    if rounds=1 then
      attach:=(output->>'id')::uuid;
      update sgi.files set state='approved',digest=repeat('b',64),inspected_at=clock_timestamp() where id=attach;
    else pending:=(output->>'id')::uuid; end if;
  end loop;
  material:=jsonb_set(material,'{shipment,attachments}',jsonb_build_array(jsonb_build_object('file_id',attach,'draft_handle_digest',repeat('a',64))));
  output:=pg_temp.material_as('requester','requests.create',null,material,signature);
  trip:=(output->>'id')::uuid;
  assert output=pg_temp.material_as('requester','requests.create',null,material,signature);
  detail:=sgi.request_detail_v5(owner.sid,owner.subject,trip);
  assert detail->>'kind'='materials' and detail#>>'{shipment,sender,id}'=owner.account::text and detail#>>'{shipment,attachments,0,id}'=attach::text;
  assert detail#>>'{shipment,protocol_id}' is null and detail->'allowances'='[]';
  assert sgi.request_list_v4(owner.sid,owner.subject,'{}')->>'total'='0';
  assert sgi.request_list_v5(owner.sid,owner.subject,'{}')#>>'{items,0,kind}'='materials';
  begin
    perform sgi.request_detail_v4(owner.sid,owner.subject,trip);
    raise exception 'LEITOR_ANTIGO_ACEITO';
  exception when raise_exception then assert sqlerrm='NOT_FOUND',sqlerrm; end;
  for rounds in 1..2 loop
    perform pg_temp.material_as('lead','requests.decide',trip,jsonb_build_object('decision','return','revision',rounds*2-1,'reason','Conferir'),gen_random_uuid());
    begin
      perform pg_temp.material_as('requester','requests.resubmit',trip,jsonb_set(material,'{shipment,attachments}',
        jsonb_build_array(jsonb_build_object('file_id',pending,'draft_handle_digest',repeat('a',64))))||jsonb_build_object('revision',rounds*2),gen_random_uuid());
      raise exception 'ANEXO_NAO_APROVADO';
    exception when raise_exception then assert sqlerrm='STATE_CONFLICT',sqlerrm; end;
    correction:=(case when rounds=1 then material#-'{shipment,attachments}'
      else jsonb_set(material,'{shipment,attachments}','[]') end)||jsonb_build_object('revision',rounds*2);
    replay_key:=gen_random_uuid();
    output:=pg_temp.material_as('requester','requests.resubmit',trip,correction,replay_key);
    assert output=pg_temp.material_as('requester','requests.resubmit',trip,correction,replay_key);
    if rounds=1 then
      detail:=sgi.request_detail_v5(owner.sid,owner.subject,trip);
      assert detail#>>'{shipment,attachments,0,id}'=attach::text, 'Omissão removeu anexo vigente';
    end if;
  end loop;
  detail:=sgi.request_detail_v5(owner.sid,owner.subject,trip);
  assert jsonb_array_length(detail->'events')=5 and detail#>>'{events,2,snapshot,shipment,attachments,0,id}'=attach::text;
  assert detail#>'{shipment,attachments}'='[]' and detail#>>'{shipment,protocol_id}' is null;
  -- A cópia isolada precisa reconstruir os bytes do histórico mesmo após retirada do anexo.
  update sgi.files set preview_key=preview_destination,preview_type='image/png',preview_size=12 where id=attach;
  assert (select count(*)=2 and bool_and(state='linked') from recovery_inventory where entity_id=attach
    and variant in ('original','preview')), 'Anexo histórico ausente do inventário';
  perform sgi.authorize_file(owner.sid,owner.subject,owner.org,'material_attachment',
    (select parent_id from sgi.files where id=attach),false);
  begin
    perform sgi.authorize_file(recipient.sid,recipient.subject,recipient.org,'material_attachment',
      (select parent_id from sgi.files where id=attach),false);
    raise exception 'ANEXO_HISTORICO_DA_PARTE';
  exception when raise_exception then assert sqlerrm='NOT_FOUND',sqlerrm; end;
  review:='{"decision":"approve","revision":5,"assignments":[{"stage":"common","transport":"bus"}],"reviewed_allowances":[]}';
  begin
    perform pg_temp.request_as('lead','requests.decide',trip,review,gen_random_uuid());
    raise exception 'COMANDO_ANTIGO_ACEITO';
  exception when raise_exception then assert sqlerrm='NOT_FOUND',sqlerrm; end;
  perform pg_temp.material_as('lead','requests.decide',trip,review,gen_random_uuid());
  detail:=sgi.request_detail_v5(owner.sid,owner.subject,trip);
  receipt:=(detail#>>'{shipment,protocol_id}')::uuid;
  assert receipt is not null and detail#>>'{events,5,snapshot,shipment,protocol_id}'=receipt::text;
  assert exists(select from sgi.protocol_render_jobs where protocol_id=receipt);
  assert not exists(select from sgi.protocols p where p.id=receipt and p.snapshot?'allowances');
  begin
    perform pg_temp.material_as('passenger','requests.get',trip,'{}');
    raise exception 'ACESSO_AO_PEDIDO_COMPLETO';
  exception when raise_exception then assert sqlerrm='NOT_FOUND',sqlerrm; end;
  -- Na criação mista a aprovação de logística não decide a verba.
  direct_form:=common||jsonb_build_object('kind','mixed','shipment',shipment||jsonb_build_object('sender_account_id',owner.account),
    'assignments',review->'assignments','reviewed_allowances',jsonb_build_array(jsonb_build_object('employee_id',common#>>'{allowances,0,employee_id}','reviewed_cents','12000')));
  signature:=gen_random_uuid();
  output:=pg_temp.material_as('lead','requests.create',null,direct_form,signature);
  assert output=pg_temp.material_as('lead','requests.create',null,direct_form,signature);
  mixed:=(output->>'id')::uuid;
  detail:=sgi.request_detail_v5(lead.sid,lead.subject,mixed);
  assert detail->>'state'='approved' and detail#>>'{allowances,0,finance_state}'='awaiting_finance' and detail#>>'{shipment,protocol_id}' is not null;
  assert detail->>'created_by_name'='lead' and detail#>>'{shipment,sender,id}'=owner.account::text;
  assert (select count(*)=4 from sgi.deliveries d join sgi.request_events e on e.id=d.request_event_id where e.request_id=mixed and d.request_recipient_id<>lead.account);
  -- Uma Edge anterior que encontra a criação direta deixa a obrigação para a próxima versão.
  update pgmq.q_sgi_request_notices q set vt='infinity' where not exists(
    select from sgi.deliveries d join sgi.request_events e on e.id=d.request_event_id
    where e.request_id=mixed and d.id::text=q.message->>'job');
  assert not exists(select from public.sgi_claim_request_notice('{"approved":"aviso.aprovar.v1"}'));
  assert (select count(*)=4 from sgi.deliveries d join sgi.request_events e on e.id=d.request_event_id where e.request_id=mixed and d.state='pending');
  update pgmq.q_sgi_request_notices q set vt=now() where exists(
    select from sgi.deliveries d join sgi.request_events e on e.id=d.request_event_id where e.request_id=mixed and d.id::text=q.message->>'job');
  -- Processar a fila, incluindo os dois canais destinados a cada parte.
  for rounds in 1..20 loop
    for delivery in select * from public.sgi_claim_request_notice_v2('{"returned":"aviso.corrigir.v1","approved":"aviso.aprovar.v1","direct_created":"aviso.material.v1"}') loop
      if delivery.event_kind='direct_created' then assert delivery.creator_name='lead'; end if;
      perform public.sgi_finish_request_notice(delivery.attempt_id,'accepted',null,'synthetic-test');
    end loop;
  end loop;
  detail:=sgi.workspace_notifications_v3(recipient.sid,recipient.subject,'list',null,25);
  assert detail#>>'{0,source}'='material' and detail#>>'{0,creator_name}'='lead';
  assert sgi.workspace_notifications_v2(recipient.sid,recipient.subject,'list',null,25)='[]';
  -- Um envio direto cujo remetente é o próprio autor gera somente os dois avisos do destinatário.
  output:=pg_temp.material_as('lead','requests.create',null,direct_form #- '{shipment,sender_account_id}',gen_random_uuid());
  assert (select count(*)=2 and bool_and(d.request_recipient_id=recipient.account) from sgi.deliveries d
    join sgi.request_events e on e.id=d.request_event_id where e.request_id=(output->>'id')::uuid);
  -- A reprovação não solicita geração de documento nem avalia beneficiários.
  output:=pg_temp.material_as('requester','requests.create',null,material||jsonb_build_object('shipment',shipment-'attachments'),gen_random_uuid());
  detail:=sgi.request_detail_v5(owner.sid,owner.subject,(output->>'id')::uuid);
  assert detail#>'{shipment,attachments}'='[]', 'Criação sem lista deve começar sem anexos';
  perform pg_temp.material_as('lead','requests.decide',(output->>'id')::uuid,'{"revision":1,"decision":"reject","reason":"Sem demanda"}',gen_random_uuid());
  assert not exists(select from sgi.shipments s join sgi.protocols p on p.shipment_id=s.id where s.request_id=(output->>'id')::uuid);
  -- Alterar o tipo na correção remove conjuntos antigos apenas da revisão vigente.
  update sgi.files set state='approved',digest=repeat('b',64),inspected_at=clock_timestamp() where id=pending;
  shipment:=jsonb_set(shipment,'{attachments}',jsonb_build_array(jsonb_build_object('file_id',pending,'draft_handle_digest',repeat('a',64))));
  output:=pg_temp.material_as('requester','requests.create',null,common||jsonb_build_object('kind','mixed','shipment',shipment),gen_random_uuid());
  perform pg_temp.material_as('lead','requests.decide',(output->>'id')::uuid,'{"revision":1,"decision":"return","reason":"Corrigir tipo"}',gen_random_uuid());
  perform pg_temp.material_as('requester','requests.resubmit',(output->>'id')::uuid,common||'{"revision":2}',gen_random_uuid());
  detail:=sgi.request_detail_v5(owner.sid,owner.subject,(output->>'id')::uuid);
  assert detail->>'kind'='people' and detail->'shipment'='null' and detail#>>'{events,0,snapshot,kind}'='mixed';
  assert (select count(*)=1 and bool_and(state='linked') from recovery_inventory where entity_id=pending
    and variant='original'), 'Anexo de revisão anterior à troca de tipo ausente do inventário';
  assert sgi.request_list_v4(owner.sid,owner.subject,'{}')->>'total'='0';
  -- Um pedido exclusivamente Pessoas continua visível no legado sem os campos da v5.
  output:=pg_temp.material_as('requester','requests.create',null,common,gen_random_uuid());
  detail:=sgi.request_list_v4(owner.sid,owner.subject,'{}');
  assert detail->>'total'='1' and not (detail#>'{items,0}'?'kind') and detail#>>'{items,0,id}'=output->>'id';
  job:=public.sgi_claim_protocol_render();
  assert job is not null and public.sgi_protocol_render_authorized((job#>>'{snapshot,id}')::uuid,(job->>'lease')::uuid);
  assert not public.sgi_finish_protocol_render((job#>>'{snapshot,id}')::uuid,(job->>'lease')::uuid,repeat('a',64));
end $$;
rollback;
