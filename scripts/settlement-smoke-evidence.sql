-- Consulta exclusiva do operador em sgi-dev. Usar os IDs e a marca de uma mesma execução autenticada.
-- Uma linha com todas as verificações verdadeiras complementa o recibo de interface da A34.
select r.id as request_id, a.id as allowance_id, r.notes as smoke_run,
  exists(select from sgi.participants p where (p.org_id,p.request_id,p.employee_id)=(r.org_id,r.id,a.employee_id))
    and not exists(select from sgi.accounts ac where (ac.org_id,ac.employee_id)=(a.org_id,a.employee_id))
    as participant_without_account,
  not ('allocation'=any(sgi.enabled_capability_codes(r.org_id))) as allocation_disabled,
  exists(select from sgi.transport_assignments t join sgi.vehicles v on (v.org_id,v.id)=(t.org_id,t.vehicle_id)
    where (t.org_id,t.request_id)=(r.org_id,r.id)) as registered_vehicle,
  r.state='approved' and e.event='approved' and a.finance_state='approved' and a.final_cents=10000 as approvals,
  r.final_date=date '2026-02-02' and r.departure_date=date '2026-01-30' as logistics_finished,
  s.authorized_cents=10000 and s.used_cents=8500 and s.returned_cents is null as settlement_and_balance,
  (select count(*)=1 and min(cost.used_cents)=8500 and min(cost.departure_date)=date '2026-01-30'
    from sgi.settlement_cost_sources cost where (cost.org_id,cost.allowance_id)=(a.org_id,a.id)) as single_january_source,
  exists(select from sgi.audit_events aud where (aud.org_id,aud.target_id,aud.actor_id)=(s.org_id,a.id,s.recorded_by)
    and aud.action='settlements.use') as audited,
  not exists(select from sgi.audit_events aud where (aud.org_id,aud.target_id)=(s.org_id,a.id)
    and aud.action='settlements.return') as no_fictitious_return
from sgi.requests r join sgi.companies c on c.id=r.org_id
join sgi.allowances a on (a.org_id,a.request_id)=(r.org_id,r.id)
join sgi.request_events e on (e.org_id,e.request_id,e.id)=(a.org_id,a.request_id,a.approval_event_id)
join sgi.allowance_settlements s on (s.org_id,s.allowance_id,s.id)=(a.org_id,a.id,a.current_settlement_id)
where c.company_code='F06DEV01' and r.id=:'request_id'::uuid and a.id=:'allowance_id'::uuid
  and s.id=:'settlement_id'::uuid and r.notes=:'smoke_run' and r.notes like 'SPEC16-%';
