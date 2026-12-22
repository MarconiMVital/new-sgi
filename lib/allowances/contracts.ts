import { z } from 'zod'
import { positiveCents } from '@/lib/requests/contracts'
import { directoryQuery } from '@/lib/directory/contracts'
import { revisionInput } from '@/lib/platform/contracts'

const legacyCategory = z.enum(['awaiting_finance', 'pending_settlement', 'rejected', 'none'])
export const allowanceCategory = z.enum([...legacyCategory.options, 'recorded_settlement'])
export const allowanceQuery = directoryQuery.pick({ limit: true, cursor: true }).extend({
  category: allowanceCategory.default('awaiting_finance'),
})
export const legacyAllowanceQuery = allowanceQuery.extend({
  category: legacyCategory.default('awaiting_finance'),
})
const count = z.int().nonnegative()
const legacyCounts = z.strictObject({
  awaiting_finance: count,
  pending_settlement: count,
  rejected: count,
  none: count,
})
export const allowanceCounts = legacyCounts.extend({ recorded_settlement: count })
const name = z.string().min(1)
const instant = z.iso.datetime({ offset: true })
export const allowanceItem = z.strictObject({
  id: z.uuid(),
  request_id: z.uuid(),
  employee_name: name.nullable(),
  logistics_approved_at: instant.nullable(),
  departure_date: z.iso.date(),
  unit_name: name,
  reviewed_cents: positiveCents.nullable(),
})
export const allowancePage = z.strictObject({
  items: z.array(allowanceItem),
  total: count,
  counts: allowanceCounts,
  // O indicador agrega várias autorizações bigint e pode exceder o limite de uma verba.
  pending_cents: z.string().regex(/^(0|[1-9]\d*)$/),
})
export const legacyAllowancePage = allowancePage.extend({ counts: legacyCounts })
export const allowanceDetail = allowanceItem
  .extend({
    employee_name: name,
    projects: z.array(name),
    revision: revisionInput.shape.revision,
    requested_cents: positiveCents,
    reviewed_cents: positiveCents,
    final_cents: positiveCents.nullable(),
    finance_state: z.enum(['awaiting_finance', 'approved', 'adjusted', 'rejected']),
    settlement_state: z.enum(['not_required', 'pending', 'recorded']),
    total_cents: positiveCents.nullable(),
    reason: z.string().nullable(),
    supplements: z.array(
      z.strictObject({ amount_cents: positiveCents, authorized_at: instant, author_name: name }),
    ),
    decided_at: instant.nullable(),
    decided_by_name: name.nullable(),
  })
  .refine((value) => {
    const decided = value.finance_state !== 'awaiting_finance'
    if (decided !== (value.decided_at !== null) || decided !== (value.decided_by_name !== null))
      return false
    const authorized = value.finance_state === 'approved' || value.finance_state === 'adjusted'
    if (!authorized) {
      return (
        value.settlement_state === 'not_required' &&
        value.final_cents === null &&
        value.total_cents === null &&
        value.supplements.length === 0 &&
        (decided ? Boolean(value.reason?.trim()) : value.reason === null)
      )
    }
    if (!value.final_cents || !value.total_cents || value.settlement_state === 'not_required')
      return false
    if (
      value.finance_state === 'approved'
        ? value.final_cents !== value.reviewed_cents
        : !value.reason?.trim()
    )
      return false
    const total = value.supplements.reduce(
      (sum, item) => sum + BigInt(item.amount_cents),
      BigInt(value.final_cents),
    )
    return total === BigInt(value.total_cents)
  }, 'Combinação de valores e situação financeira inválida.')
export const legacyAllowanceDetail = allowanceDetail.refine(
  (value) => value.settlement_state !== 'recorded',
)
const reason = z.string().trim().min(1)
export const allowanceDecision = z.discriminatedUnion('decision', [
  revisionInput.extend({ decision: z.literal('approve'), reason: reason.optional() }),
  revisionInput.extend({ decision: z.literal('adjust'), final_cents: positiveCents, reason }),
  revisionInput.extend({ decision: z.literal('reject'), reason }),
])
export const allowanceSupplement = revisionInput.extend({ amount_cents: positiveCents })
export type AllowanceDetail = z.infer<typeof allowanceDetail>
export type AllowanceItem = z.infer<typeof allowanceItem>
export type AllowanceCounts = z.infer<typeof allowanceCounts>
export type AllowanceCategory = z.infer<typeof allowanceCategory>
