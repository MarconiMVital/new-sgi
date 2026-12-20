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
export type Account = z.infer<typeof account>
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
export const updateAccount = revisionInput.extend({ login_enabled: z.boolean() })
export const startChange = revisionInput.extend({ email })
export const createResult = z.strictObject({ kind: z.literal('pending') })
export const updateResult = updateAccount.extend({ id: z.uuid(), state })
export const changeResult = changeSummary.extend(revisionInput.shape)
