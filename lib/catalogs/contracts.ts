import { z } from 'zod'
import { directoryQuery, municipalityQuery, unitOption } from '@/lib/directory/contracts'
import { revisionInput } from '@/lib/platform/contracts'

const id = z.uuid()
const name = unitOption.shape.name
const code = z.string().trim().min(1).max(80)
export const vehicleKind = z.enum(['vehicle_type', 'ownership'])
export type VehicleKind = z.infer<typeof vehicleKind>

export const clientOption = unitOption
export const client = clientOption.extend(revisionInput.shape)
export type Client = z.infer<typeof client>
export const projectOption = z
  .strictObject({
    id,
    code,
    label: name,
    is_internal: z.boolean(),
    client_id: id.nullable(),
    client_name: name.nullable(),
  })
  .refine(
    (p) => p.is_internal === (p.client_id === null) && p.is_internal === (p.client_name === null),
  )
export const project = projectOption.safeExtend({
  ...revisionInput.shape,
  first_used_at: z.iso.datetime({ offset: true }).nullable(),
})
export type Project = z.infer<typeof project>
export const vehicleOption = z.strictObject({ id, kind: vehicleKind, code, label: name })
export const vehicleEntry = vehicleOption.extend({
  ...revisionInput.shape,
  is_active: z.boolean(),
})
export type VehicleEntry = z.infer<typeof vehicleEntry>

export const createClient = z.strictObject({ name })
export const editClient = createClient.extend(revisionInput.shape)
const projectFields = z.strictObject({
  code,
  label: name,
  is_internal: z.boolean(),
  client_id: id.nullish(),
})
export const createProject = projectFields.refine((p) => p.is_internal === (p.client_id == null), {
  path: ['client_id'],
  message: 'Escolha um cliente para o projeto externo.',
})
export const editProject = projectFields
  .partial()
  .extend(revisionInput.shape)
  .refine((p) => Object.keys(p).some((key) => key !== 'revision'))
  .refine((p) => p.is_internal === undefined || p.is_internal === (p.client_id == null), {
    path: ['client_id'],
    message: 'Confira a classificação e o cliente.',
  })
export const createVehicleEntry = z.strictObject({ code: code.optional(), label: name })
export const editVehicleEntry = revisionInput
  .extend({ label: name.optional(), is_active: z.boolean().optional() })
  .refine((p) => p.label !== undefined || p.is_active !== undefined)

const activeForm = z.enum(['fleet', 'request'])
export const projectQuery = directoryQuery.extend({
  code: code.optional(),
  is_internal: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  client_id: id.optional(),
})
export const clientSelectorQuery = directoryQuery.extend({ purpose: z.literal('project') })
export const projectSelectorQuery = directoryQuery.extend({ purpose: activeForm })
export const vehicleSelectorQuery = directoryQuery.extend({
  purpose: activeForm,
  kind: vehicleKind,
})
export const citySelectorQuery = municipalityQuery.extend({
  purpose: z.enum(['unit', 'fleet', 'request']),
})
