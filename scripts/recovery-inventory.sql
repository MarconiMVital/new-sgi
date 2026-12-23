-- Executar numa transação somente leitura. A junção completa conserva referências
-- sem bytes e objetos sem vínculo. O manifesto criptografado não contém nomes de pessoas.
with refs as (
  select f.org_id, f.id as entity_id, 'original' as variant, coalesce(d.version,1)::text as revision,
    case f.origin when 'legacy' then 'sgi-legacy-originals' else 'sgi-documents' end as bucket,
    f.approved_key as key, f.digest as hash, f.size_bytes as size,
    case when f.purged_at is not null or f.purge_started_at is not null then 'deleted'
      when c.status<>'active' then 'revoked'
      when f.state='linked' and (f.origin='legacy' or (f.purpose='vehicle_document' and v.deleted_at is null and v.id is not null)
        or (f.purpose='material_attachment' and ((sa.active and sh.active) or exists(
          select from sgi.request_events ev where (ev.org_id,ev.request_id)=(sh.org_id,sh.request_id)
            and ev.shipment_snapshot->'attachments' @> jsonb_build_array(jsonb_build_object('id',f.id)))))) then 'linked'
      else 'private' end as state
  from sgi.files f join sgi.companies c on c.id=f.org_id
  left join sgi.vehicle_documents d on (d.org_id,d.file_id)=(f.org_id,f.id)
  left join sgi.vehicles v on (v.org_id,v.id)=(f.org_id,f.parent_id)
  left join sgi.shipment_attachments sa on (sa.org_id,sa.id,sa.file_id)=(f.org_id,f.parent_id,f.id)
  left join sgi.shipments sh on (sh.org_id,sh.id)=(sa.org_id,sa.shipment_id)
  where f.state in ('approved','linked') or f.purge_started_at is not null or exists(
    select from storage.objects stored where stored.bucket_id in ('sgi-documents','sgi-legacy-originals') and stored.name=f.approved_key)
), all_refs as (
  select * from refs
  union all select r.org_id,r.entity_id,'preview',r.revision,'sgi-documents',f.preview_key,null,f.preview_size,r.state
    from refs r join sgi.files f on (f.org_id,f.id)=(r.org_id,r.entity_id) where f.preview_key is not null
  union all select f.org_id,f.id,'staging',null,'sgi-staging',f.object_key,null,null,
    case when f.purge_started_at is not null or f.staging_disposal_at is not null then 'deleted' else 'private' end
    from sgi.files f join storage.objects o on (o.bucket_id,o.name)=('sgi-staging',f.object_key)
  union all select p.org_id,p.id,'protocol',p.revision::text,'sgi-documents','protocols/'||p.document_id||'.pdf',
    p.document_sha256,null,case when c.status='active' and s.active and c.generation=p.generation then 'linked' else 'revoked' end
    from sgi.protocols p join sgi.companies c on c.id=p.org_id join sgi.shipments s on (s.org_id,s.id)=(p.org_id,p.shipment_id)
    where p.document_id is not null
), objects as (
  select o.* from storage.objects o join storage.buckets b on b.id=o.bucket_id and not b.public
  where o.bucket_id in ('sgi-documents','sgi-staging','sgi-legacy-originals','sgi-reports','sgi-import-evidence')
)
select coalesce(r.bucket,o.bucket_id) as bucket,coalesce(r.key,o.name) as key,r.org_id,r.entity_id,
  coalesce(r.variant,'unassigned') as variant, r.revision, o.id as object_id,o.version as object_version,
  (coalesce(r.size,(o.metadata->>'size')::bigint))::text as size,r.hash,coalesce(r.state,'orphan') as state
from all_refs r full join objects o on (o.bucket_id,o.name)=(r.bucket,r.key)
order by 1,2
