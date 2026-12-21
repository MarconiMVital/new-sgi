import type { SettlementOption } from '@/lib/settlements/contracts'
import { id as allowanceId, initial, permissions as evaluator } from '../allowances-browser/fixture'
import type { SessionPermissions } from '@/lib/permissions/contracts'
export { initial, allowanceId }
export function permissions(grants: string[]): SessionPermissions {
  return {
    ...evaluator,
    actions: grants.map((permission) => ({ ...evaluator.actions[0]!, permission })),
  }
}
export function option(): SettlementOption {
  return {
    id: allowanceId,
    employee_name: 'Ana Ribeiro',
    revision: 2,
    authorized_cents: '10000',
    used_cents: null,
    returned_cents: null,
  }
}
