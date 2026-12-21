import { z } from 'zod'
import { directoryQuery } from '@/lib/directory/contracts'
import { revisionInput } from '@/lib/platform/contracts'
import { positiveCents } from '@/lib/requests/contracts'

export const settlementCents = z.union([z.literal('0'), positiveCents])
const revision = revisionInput.shape.revision.positive()
const id = z.uuid()
const name = z.string().min(1)
const instant = z.iso.datetime({ offset: true })
const page = directoryQuery.pick({ cursor: true, limit: true }).extend({
  q: z.string().trim().max(120).optional(),
})
export const settlementQuery = page.extend({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  state: z.enum(['pending', 'recorded']).optional(),
})
export const settlementSelectorQuery = page.extend({
  id: id.toLowerCase().optional(),
  purpose: z.literal('settlement'),
})

export const settlementRecord = revisionInput.extend({
  revision,
  used_cents: settlementCents,
  returned_cents: settlementCents.optional(),
  return_note: z.string().trim().min(1).optional(),
})
const optionFields = z.strictObject({
  id,
  employee_name: name,
  revision,
  authorized_cents: positiveCents,
  used_cents: settlementCents.nullable(),
  returned_cents: settlementCents.nullable(),
})
type Amounts = Pick<
  z.infer<typeof optionFields>,
  'used_cents' | 'returned_cents' | 'authorized_cents'
>
function covered(row: Amounts) {
  if (row.used_cents === null) return row.returned_cents === null
  return BigInt(row.used_cents) + BigInt(row.returned_cents ?? '0') <= BigInt(row.authorized_cents)
}
// A validação numérica só começa após validar a sintaxe e a faixa de cada campo monetário.
export const settlementOption = optionFields.pipe(optionFields.refine(covered))
const itemFields = optionFields.extend({ departure_date: z.iso.date(), request_id: id })
export const settlementItem = itemFields.pipe(itemFields.refine(covered))
const historyRow = z.strictObject({
  id,
  previous_id: id.nullable(),
  sequence: revision,
  revision,
  authorized_cents: positiveCents,
  used_cents: settlementCents,
  returned_cents: settlementCents.nullable(),
  return_note: z.string().nullable(),
  recorded_at: instant,
  author_name: name,
})
const detailFields = itemFields.extend({
  final_cents: positiveCents,
  supplements: z.array(
    z.strictObject({ amount_cents: positiveCents, authorized_at: instant, author_name: name }),
  ),
  history: z.array(historyRow),
})
export const settlementDetail = detailFields.pipe(
  detailFields.refine((row) => {
    const total = row.supplements.reduce(
      (sum, s) => sum + BigInt(s.amount_cents),
      BigInt(row.final_cents),
    )
    if (total !== BigInt(row.authorized_cents) || !covered(row)) return false
    const current = row.history[0]
    if (!current) return row.used_cents === null
    if (
      current.revision > row.revision ||
      current.used_cents !== row.used_cents ||
      current.returned_cents !== row.returned_cents
    )
      return false
    return row.history.every((entry, index) => {
      const previous = row.history[index + 1]
      return (
        covered(entry) &&
        entry.sequence === row.history.length - index &&
        entry.previous_id === (previous?.id ?? null) &&
        (!previous || entry.revision > previous.revision)
      )
    })
  }),
)
export type SettlementOption = z.infer<typeof settlementOption>
export type SettlementItem = z.infer<typeof settlementItem>
export type SettlementDetail = z.infer<typeof settlementDetail>
