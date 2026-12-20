import { z } from 'zod'
import { revisionInput } from '@/lib/platform/contracts'

const id = z.uuid()
const revision = revisionInput.shape.revision
const name = z.string().trim().min(1).max(200)
const code = z.string().regex(/^[a-z][a-z_]*(?:\.[a-z_]+)*$/)
const scope = z.enum(['org', 'unit', 'self', 'own_direct', 'lead', 'party', 'to'])
export const selectorPurpose = z.enum(['group_member', 'administrator', 'lead'])
export const permissionEntry = z.strictObject({ code, scopes: z.array(scope).min(1) })
export const grant = z.strictObject({ permission: code, scope, unit_id: id.nullable() })
export const group = z.strictObject({
  id,
  name,
  revision,
  protected: z.boolean(),
  exclusive_lead: z.boolean(),
  template_code: z.string().nullable(),
  deactivated: z.boolean(),
  member_count: z.number().int().nonnegative(),
  grants: z.array(grant),
  lead_account_id: id.nullable(),
  waiting_count: z.number().int().nonnegative().nullable(),
})
export const member = z.strictObject({
  id,
  full_name: name,
  unit_id: id,
  unit_name: name,
  revision,
  state: z.enum(['pending', 'active', 'inactive']),
  login_enabled: z.boolean(),
})
export const administrator = member.extend({
  can_remove: z.boolean(),
  removal_block: z.enum(['last_admin', 'pending_first', 'self']).nullable(),
})
export const financialSummary = z.strictObject({
  missing_report_read: z.number().int().nonnegative(),
})
export const administratorResult = revisionInput.extend({ id, administrator: z.boolean() })
export const membershipResult = revisionInput.extend({
  id,
  group_id: id,
  account_id: id,
  active: z.boolean(),
})
export const leadResult = revisionInput.extend({
  id,
  lead_account_id: id.nullable(),
  waiting_count: z.number().int().nonnegative(),
})
export const sessionPermissions = z.strictObject({
  admin: z.boolean(),
  lead: z.boolean(),
  actions: z.array(grant.extend({ group_id: id, group_name: name, unit_name: name.nullable() })),
})
export type PermissionEntry = z.infer<typeof permissionEntry>
export type Grant = z.infer<typeof grant>
export type Group = z.infer<typeof group>
export type Administrator = z.infer<typeof administrator>
export type Member = z.infer<typeof member>
export type SessionPermissions = z.infer<typeof sessionPermissions>

const inputGrant = grant
  .extend({ unit_id: id.nullish() })
  .refine((v) => (v.scope === 'unit') === (v.unit_id != null), {
    path: ['unit_id'],
    message: 'Confira a unidade do escopo.',
  })
export const createGroup = z.strictObject({ name, grants: z.array(inputGrant) })
export const editGroup = createGroup
  .partial()
  .extend(revisionInput.shape)
  .refine((v) => v.name !== undefined || v.grants !== undefined)
export const leadChange = revisionInput.extend({
  expected_member_id: id.nullable(),
  next_member_id: id.nullable(),
})
