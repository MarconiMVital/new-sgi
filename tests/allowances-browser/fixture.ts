import type { AllowanceCounts, AllowanceDetail, AllowanceItem } from '@/lib/allowances/contracts'
import type { SessionPermissions } from '@/lib/permissions/contracts'
import { initial as company } from '../requests-browser/fixture'

export const id = '68e9e6ff-79b6-4298-b2db-df23086f1069'
export const initial = { ...company, employee_name: 'Bruno Santos' }
export const permissions: SessionPermissions = {
  admin: false,
  lead: false,
  actions: [
    {
      permission: 'allowance.decide',
      scope: 'org',
      group_id: id,
      group_name: 'Financeiro',
      unit_id: null,
      unit_name: null,
    },
  ],
}
export const item: AllowanceItem = {
  id,
  request_id: company.context,
  employee_name: 'Ana Ribeiro',
  unit_name: 'Campinas',
  logistics_approved_at: '2026-01-01T02:59:59Z',
  departure_date: '2026-01-30',
  reviewed_cents: '10000',
}
export const counts: AllowanceCounts = {
  awaiting_finance: 1,
  pending_settlement: 0,
  recorded_settlement: 0,
  rejected: 0,
  none: 0,
}
export function detail(): AllowanceDetail {
  return {
    ...item,
    employee_name: 'Ana Ribeiro',
    reviewed_cents: '10000',
    requested_cents: '12000',
    final_cents: null,
    revision: 1,
    finance_state: 'awaiting_finance',
    settlement_state: 'not_required',
    total_cents: null,
    reason: null,
    supplements: [],
    projects: ['P-104 · Expansão Sul · Vale'],
    decided_by_name: null,
    decided_at: null,
  }
}
