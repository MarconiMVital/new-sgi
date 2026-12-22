import { z } from 'zod'
import { email } from '@/lib/auth/contracts'
import { directoryQuery, unitOption } from '@/lib/directory/contracts'
import { revisionInput } from '@/lib/platform/contracts'

const state = z.enum(['pending', 'active', 'inactive'])
const changeSummary = z.strictObject({
  state: z.enum([
    'pending_verification',
    'pending_password',
    'confirmed',
    'expired',
    'conflict',
    'invalidated',
    'failed',
  ]),
  target_masked: z.string().min(1).max(254),
})
export const account = z.strictObject({
  id: z.uuid(),
  employee_id: z.uuid(),
  full_name: z.string(),
  unit_id: z.uuid(),
  unit_name: z.string(),
  email,
  state,
  login_enabled: z.boolean(),
  revision: revisionInput.shape.revision,
  groups: z.array(unitOption),
  missing_report_read: z.boolean(),
  identity_change: changeSummary.nullable(),
})
export const accountDetail = account.extend({
  is_verified: z.boolean(),
  lead_impact: z.boolean(),
  identity_change: changeSummary
    .extend({
      delivery: z
        .enum(['pending', 'sending', 'accepted', 'uncertain', 'failed', 'cancelled', 'unverified'])
        .nullable(),
    })
    .nullable(),
})
export type Account = z.infer<typeof account>
export type ManagedAccount = z.infer<typeof accountDetail>
export type AccountChange = NonNullable<ManagedAccount['identity_change']>
export function openChange(change: ManagedAccount['identity_change']) {
  return change?.state === 'pending_verification' || change?.state === 'pending_password'
}
export function changeStatus(change: AccountChange) {
  switch (change.state) {
    case 'confirmed':
      return 'E-mail verificado'
    case 'expired':
      return 'Verificação expirada'
    case 'conflict':
      return 'Conflito no vínculo'
    case 'invalidated':
      return 'Verificação cancelada'
    case 'failed':
      return 'Falha no envio'
    case 'pending_password':
      return 'Aguardando definição de senha'
    case 'pending_verification':
      switch (change.delivery) {
        case 'accepted':
          return 'Aguardando confirmação'
        case 'unverified':
          return 'Referência do provedor indisponível'
        case 'uncertain':
          return 'Aceite do provedor em conciliação'
        case 'failed':
          return 'Falha no envio'
        case 'cancelled':
          return 'Envio cancelado'
        case 'sending':
          return 'Envio em andamento'
        case 'pending':
          return 'Envio em fila'
        case null:
          return 'Situação da entrega indisponível'
      }
  }
}
export const accountOptions = z.strictObject({
  groups: z.array(unitOption),
  units: z.array(unitOption),
})
export const provisionStatus = z.strictObject({
  state: z.enum(['none', 'pending', 'done', 'failed', 'cancelled']),
  account_id: z.uuid().nullable(),
})
export const provisionQuery = z.strictObject({ employee_id: z.uuid() })
export const listQuery = directoryQuery.extend({
  unit_id: z.uuid().optional(),
  group_id: z.uuid().optional(),
})
export const createAccount = z.strictObject({
  employee_id: z.uuid(),
  email,
  group_ids: z
    .array(z.uuid())
    .refine((ids) => new Set(ids).size === ids.length)
    .optional(),
})
export const updateAccount = revisionInput.extend({
  login_enabled: z.boolean(),
  expected_lead: z.boolean().optional(),
})
export const startChange = revisionInput.extend({ email })
export const createResult = z.strictObject({ kind: z.literal('pending') })
export const updateResult = revisionInput.extend({
  id: z.uuid(),
  state,
  login_enabled: z.boolean(),
  lead_vacated: z.boolean().optional(),
})
export const changeResult = changeSummary.extend(revisionInput.shape)
