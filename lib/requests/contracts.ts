import { z } from 'zod'
import { transportKind, transportStage as stage } from './transport'
import { projectOption } from '@/lib/catalogs/contracts'
import { directoryQuery, passengerOption } from '@/lib/directory/contracts'
import { city, revisionInput } from '@/lib/platform/contracts'

const id = z.uuid()
const name = z.string().min(1)
const revision = revisionInput.shape.revision
const date = z.iso.date()
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const typeCode = z.string().trim().min(1).max(80)
const lodging = z.enum(['hotel', 'other'])

const state = z.enum(['pending', 'returned', 'approved', 'rejected'])
const finance = z.enum([
  'none',
  'not_submitted',
  'awaiting_finance',
  'pending_settlement',
  'recorded_settlement',
  'rejected',
  'mixed',
])
// A representação decimal conserva todos os centavos aceitos por bigint no PostgreSQL.
export const positiveCents = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .refine((v) => v.length !== 19 || v <= '9223372036854775807', 'Confira o valor informado.')
const uniqueIds = z
  .array(id)
  .min(1)
  .refine((values) => new Set(values.map((v) => v.toLowerCase())).size === values.length)
const companyAssignment = z.strictObject({
  stage,
  transport: z.literal('company_vehicle'),
  vehicle_id: id,
})
const externalAssignment = z.strictObject({
  stage,
  transport: transportKind.exclude(['company_vehicle']),
})
const assignment = z.discriminatedUnion('transport', [companyAssignment, externalAssignment])
const assignments = z
  .array(assignment)
  .min(1)
  .max(2)
  .refine((rows) => {
    const stages = new Set(rows.map((row) => row.stage))
    return rows.length === 1
      ? stages.has('common')
      : stages.has('transfer') && stages.has('execution')
  }, 'Confira as etapas de transporte.')
const requestedAllowance = z.strictObject({ employee_id: id, requested_cents: positiveCents })
const directReview = z.strictObject({ employee_id: id, reviewed_cents: positiveCents })
const review = z.strictObject({ allowance_id: id, reviewed_cents: positiveCents })
const requestInput = z.strictObject({
  kind: z.literal('people'),
  origin: city.shape.code,
  destination: city.shape.code,
  departure_date: date,
  departure_time: time,
  return_date: date.nullish(),
  project_ids: uniqueIds,
  project_revisions: z
    .record(id, revision)
    .refine((values) => {
      const keys = Object.keys(values)
      return new Set(keys.map((k) => k.toLowerCase())).size === keys.length
    }, 'Cada projeto deve ter uma única revisão.')
    .transform((values) =>
      Object.fromEntries(Object.entries(values).map(([key, value]) => [key.toLowerCase(), value])),
    )
    .optional(),
  employee_ids: uniqueIds,
  same_vehicle: z.boolean(),
  mobilized: z.boolean(),
  common_type: typeCode.nullish(),
  transfer_type: typeCode.nullish(),
  execution_type: typeCode.nullish(),
  needs_lodging: z.boolean(),
  lodging_type: lodging.nullish(),
  needs_allowance: z.boolean(),
  allowances: z.array(requestedAllowance),
  notes: z.string().trim().nullish(),
})
function checkTrip(v: Omit<z.infer<typeof requestInput>, 'kind'>, ctx: z.RefinementCtx) {
  const invalid = (field: keyof typeof v) =>
    ctx.addIssue({ code: 'custom', path: [field], message: 'Confira o campo informado.' })
  if (v.return_date && v.return_date < v.departure_date) invalid('return_date')
  if (v.same_vehicle !== Boolean(v.common_type)) invalid('common_type')
  if (v.same_vehicle === Boolean(v.transfer_type)) invalid('transfer_type')
  if (v.same_vehicle === Boolean(v.execution_type)) invalid('execution_type')
  if (v.needs_lodging !== Boolean(v.lodging_type)) invalid('lodging_type')
  const team = new Set(v.employee_ids.map((value) => value.toLowerCase()))
  const beneficiaries = v.allowances.map((a) => a.employee_id.toLowerCase())
  if (
    v.needs_allowance !== Boolean(beneficiaries.length) ||
    new Set(beneficiaries).size !== beneficiaries.length ||
    beneficiaries.some((employee) => !team.has(employee))
  )
    invalid('allowances')
  const projects = new Set(v.project_ids.map((value) => value.toLowerCase()))
  if (Object.keys(v.project_revisions ?? {}).some((key) => !projects.has(key.toLowerCase())))
    invalid('project_revisions')
}
export const createRequest = requestInput
  .extend({
    assignments: assignments.optional(),
    reviewed_allowances: z.array(directReview).optional(),
  })
  .superRefine(checkTrip)
export const resubmitRequest = requestInput.extend({ revision }).superRefine(checkTrip)
export const requestKind = z.enum(['people', 'materials', 'mixed'])
export type RequestKind = z.infer<typeof requestKind>
export const shipmentParty = z.strictObject({ id, name })
export const shipmentPartiesQuery = directoryQuery.pick({ q: true, limit: true, cursor: true })
const shipmentItem = z.strictObject({
  description: z.string().trim().min(1),
  quantity: z.int().positive().max(2147483647),
})
const attachmentInput = z.strictObject({
  file_id: id,
  draft_handle: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
})
const shipmentInput = z.strictObject({
  transport_need: z.string().trim().min(1),
  items: z.array(shipmentItem).min(1),
  recipient_account_id: id,
  sender_account_id: id.optional(),
  shipment_notes: z.string().trim().nullish(),
  attachments: z
    .array(attachmentInput)
    .refine((values) => new Set(values.map((v) => v.file_id.toLowerCase())).size === values.length)
    .optional(),
})
const shipmentSnapshot = z.strictObject({
  transport_need: name,
  items: z.array(shipmentItem).min(1),
  recipient: shipmentParty,
  sender: shipmentParty,
  shipment_notes: z.string().nullable(),
  attachments: z.array(shipmentParty),
  protocol_id: id.nullable(),
})
const materials = requestInput
  .pick({
    origin: true,
    destination: true,
    departure_date: true,
    departure_time: true,
    return_date: true,
    project_ids: true,
    project_revisions: true,
    notes: true,
  })
  .extend({ kind: z.literal('materials'), shipment: shipmentInput })
const mixed = requestInput.extend({ kind: z.literal('mixed'), shipment: shipmentInput })
const directFields = {
  assignments: assignments.optional(),
  reviewed_allowances: z.array(directReview).optional(),
}
function checkMaterials(v: z.infer<typeof materials>, ctx: z.RefinementCtx) {
  if (v.return_date && v.return_date < v.departure_date)
    ctx.addIssue({ code: 'custom', path: ['return_date'], message: 'Confira a data de retorno.' })
  const projects = new Set(v.project_ids.map((id) => id.toLowerCase()))
  if (Object.keys(v.project_revisions ?? {}).some((key) => !projects.has(key)))
    ctx.addIssue({ code: 'custom', path: ['project_revisions'], message: 'Confira os projetos.' })
}
export const v5CreateRequest = z.discriminatedUnion('kind', [
  createRequest,
  mixed.extend(directFields).superRefine(checkTrip),
  materials
    .extend({
      assignments: z
        .array(companyAssignment.or(externalAssignment).refine((a) => a.stage === 'common'))
        .length(1)
        .optional(),
      reviewed_allowances: z.array(directReview).length(0).optional(),
    })
    .superRefine(checkMaterials),
])
export const v5ResubmitRequest = z.discriminatedUnion('kind', [
  resubmitRequest,
  mixed
    .extend({ revision, shipment: shipmentInput.omit({ sender_account_id: true }) })
    .superRefine(checkTrip),
  materials
    .extend({ revision, shipment: shipmentInput.omit({ sender_account_id: true }) })
    .superRefine(checkMaterials),
])
export const decideRequest = z.discriminatedUnion('decision', [
  z.strictObject({
    revision,
    decision: z.literal('approve'),
    assignments,
    reviewed_allowances: z.array(review),
  }),
  z.strictObject({
    revision,
    decision: z.enum(['return', 'reject']),
    reason: z.string().trim().min(1),
  }),
])
export const requestQuery = directoryQuery
  .pick({ cursor: true, limit: true })
  .extend({
    from: date.optional(),
    to: date.optional(),
    state: state.optional(),
    finance_state: finance.optional(),
    scope: z.enum(['org', 'self']).optional(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    path: ['to'],
    message: 'O fim deve ser igual ou posterior ao início.',
  })

export const requestResult = z.strictObject({ id, revision, state })
export const requestSummary = requestResult.extend({
  origin: city.shape.code,
  destination: city.shape.code,
  origin_label: name,
  destination_label: name,
  departure_date: date,
  departure_time: time,
  return_date: date.nullable(),
  requester_name: name,
  unit_name: name,
  creation_mode: z.enum(['submitted', 'direct']),
  finance_state: finance,
})
const v3Finance = finance.exclude(['recorded_settlement'])
const legacyFinance = finance.extract(['none', 'not_submitted', 'awaiting_finance'])
export const requestList = z.array(requestSummary)
export const v3RequestList = z.array(requestSummary.extend({ finance_state: v3Finance }))
export const legacyRequestList = z.array(requestSummary.extend({ finance_state: legacyFinance }))
export const requestProjectOption = projectOption.safeExtend({ revision })
const requestSnapshot = requestSummary.extend({
  requester_id: id,
  created_by: id,
  unit_id: id,
  created_by_name: name,
  legacy_without_project: z.boolean(),
  projects: z.array(requestProjectOption),
  participants: z.array(passengerOption),
  same_vehicle: z.boolean(),
  mobilized: z.boolean(),
  common_type: typeCode.nullable(),
  transfer_type: typeCode.nullable(),
  execution_type: typeCode.nullable(),
  common_type_label: name.nullable(),
  transfer_type_label: name.nullable(),
  execution_type_label: name.nullable(),
  needs_lodging: z.boolean(),
  lodging_type: lodging.nullable(),
  needs_allowance: z.boolean(),
  notes: z.string().nullable(),
  allowances: z.array(
    requestedAllowance.extend({
      id,
      reviewed_cents: positiveCents.nullable(),
      finance_state: z.enum(['awaiting_finance', 'approved', 'adjusted', 'rejected']).nullable(),
      final_cents: positiveCents.nullable().optional(),
    }),
  ),
  assignments: z.array(
    z.discriminatedUnion('transport', [
      companyAssignment.extend({ plate: name, make: name.nullable(), model: name.nullable() }),
      externalAssignment.extend({
        vehicle_id: z.null().optional(),
        plate: z.null().optional(),
        make: z.null().optional(),
        model: z.null().optional(),
      }),
    ]),
  ),
})
const settledLine = requestSnapshot.shape.allowances.element.extend({
  settlement_state: z.enum(['not_required', 'pending', 'recorded']),
})
export const requestDetail = requestSnapshot.extend({
  allowances: z.array(settledLine.partial({ settlement_state: true })),
  can_review: z.boolean(),
  can_correct: z.boolean(),
  events: z.array(
    z.strictObject({
      revision,
      event: z.enum([
        'submitted',
        'direct_created',
        'returned',
        'resubmitted',
        'approved',
        'rejected',
      ]),
      actor_id: id,
      actor_name: name,
      at: z.iso.datetime({ offset: true }),
      reason: z.string().nullable(),
      snapshot: requestSnapshot,
    }),
  ),
})
export const v4RequestDetail = requestDetail.extend({ allowances: z.array(settledLine) })
const v3Snapshot = requestSnapshot.extend({ finance_state: v3Finance })
export const v3RequestDetail = requestDetail.extend({
  ...v3Snapshot.shape,
  events: z.array(requestDetail.shape.events.element.extend({ snapshot: v3Snapshot })),
})
const legacySnapshot = requestSnapshot.extend({
  finance_state: legacyFinance,
  allowances: z.array(
    requestSnapshot.shape.allowances.element.omit({ final_cents: true }).extend({
      finance_state: z.literal('awaiting_finance').nullable(),
    }),
  ),
})
export const legacyRequestDetail = requestDetail.extend({
  ...legacySnapshot.shape,
  events: z.array(requestDetail.shape.events.element.extend({ snapshot: legacySnapshot })),
})
export const v5RequestList = z.array(requestSummary.extend({ kind: requestKind }))
const v5SnapshotFields = { kind: requestKind, shipment: shipmentSnapshot.nullable() }
const v5Snapshot = requestSnapshot.extend(v5SnapshotFields)
export const v5RequestDetail = v4RequestDetail.extend({
  ...v5SnapshotFields,
  events: z.array(requestDetail.shape.events.element.extend({ snapshot: v5Snapshot })),
})
// As versões anteriores preservam seus contratos estritos na negociação HTTP.
const uiShipment = { kind: requestKind.optional(), shipment: shipmentSnapshot.nullish() }
export const uiRequestDetail = requestDetail.extend({
  ...uiShipment,
  events: z.array(
    requestDetail.shape.events.element.extend({ snapshot: requestSnapshot.extend(uiShipment) }),
  ),
})
export const uiRequestList = z.array(requestSummary.extend({ kind: requestKind.optional() }))
export type RequestResult = z.infer<typeof requestResult>
export type RequestDetail = z.infer<typeof uiRequestDetail>
export type RequestSummary = z.infer<typeof requestSummary>
export type CreateRequest = z.infer<typeof createRequest>
export type ResubmitRequest = z.infer<typeof resubmitRequest>
export type DecideRequest = z.infer<typeof decideRequest>
