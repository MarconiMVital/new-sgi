-- Consulta de conferência após uma criação sintética identificada na interface do Dev.
-- O operador informa os parâmetros psql request_id e smoke_run.
select r.id as request_id,r.kind,r.state,r.revision,p.id as protocol_id,
  (select count(*)=1 from sgi.protocols x where (x.org_id,x.shipment_id)=(s.org_id,s.id)) as single_protocol,
  p.snapshot#>>'{shipment,recipient,id}'=s.recipient_id::text
    and p.snapshot#>>'{shipment,sender,id}'=s.sender_id::text
    and p.snapshot->>'created_by_name'=e.snapshot->>'created_by_name'
    and p.snapshot->>'creation_mode'=r.creation_mode as frozen_parties,
  not (p.snapshot ?| array['allowances','participants','projects']) as isolated_document,
  p.document_id=p.id and p.document_sha256 is not null and exists(select from storage.objects o
    where o.bucket_id='sgi-documents' and o.name='protocols/'||p.id::text||'.pdf') as rendered_in_private_storage,
  (select count(*) from sgi.deliveries d where (d.org_id,d.request_event_id)=(e.org_id,e.id)
    and d.request_recipient_id<>e.actor_id and d.request_channel='in_app') as party_in_app_obligations,
  (select count(*) from sgi.deliveries d where (d.org_id,d.request_event_id)=(e.org_id,e.id)
    and d.request_recipient_id<>e.actor_id and d.request_channel='email') as email_obligations,
  exists(select from sgi.allowances a where (a.org_id,a.request_id)=(r.org_id,r.id) and a.finance_state='awaiting_finance') as waiting_finance
from sgi.requests r join sgi.companies c on c.id=r.org_id join sgi.shipments s on (s.org_id,s.request_id)=(r.org_id,r.id) and s.active
join sgi.protocols p on (p.org_id,p.shipment_id)=(s.org_id,s.id)
join sgi.request_events e on (e.org_id,e.request_id,e.revision)=(r.org_id,r.id,p.revision)
where c.company_code='F06DEV01' and r.id=:'request_id'::uuid and r.notes=:'smoke_run';
