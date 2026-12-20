import { z } from 'zod'
import { email } from '@/lib/auth/contracts'
import { city, cityQuery, revisionInput } from '@/lib/platform/contracts'

const id = z.uuid()
const name = z.string().trim().min(1).max(200)
const cityCode = city.shape.code

export const directoryAccess = z.strictObject({
  admin: z.boolean(),
  employee_read: z.boolean(),
  employee_write: z.boolean(),
})
export const unitOption = z.strictObject({ id, name })
export const departmentOption = unitOption.extend({ is_finance: z.boolean() })
export const mutationResult = revisionInput.extend({ id })
export const unit = unitOption.extend({
  kind: z.enum(['headquarters', 'branch']).nullable(),
  city: city.nullable(),
  revision: revisionInput.shape.revision,
})
export const department = departmentOption.extend({
  is_active: z.boolean(),
  revision: revisionInput.shape.revision,
})
export const employee = mutationResult.extend({
  full_name: name,
  unit_id: id,
  unit_name: name,
  department_id: id.nullable(),
  department_name: name.nullable(),
  department_is_finance: z.boolean(),
  corporate_email: email.nullable(),
  account_state: z.enum(['none', 'pending', 'active', 'inactive']),
})
export const employeeDetail = employee.extend({
  department_active: z.boolean().nullable(),
  lead_impact: z.boolean().nullable(),
})
export const transferResult = mutationResult.extend({ lead_vacated: z.boolean() })
export const passengerOption = z.strictObject({ employee_id: id, label: name })
export const recipientOption = z.strictObject({ recipient_account_id: id, label: name })

export type DirectoryAccess = z.infer<typeof directoryAccess>
export type Unit = z.infer<typeof unit>
export type Department = z.infer<typeof department>
export type Employee = z.infer<typeof employeeDetail>
export type UnitOption = z.infer<typeof unitOption>
export type DepartmentOption = z.infer<typeof departmentOption>
export type MutationResult = z.infer<typeof mutationResult>

export const createUnit = z.strictObject({
  name,
  city: cityCode,
  kind: z.literal('branch').default('branch'),
})
export const editUnit = createUnit
  .omit({ kind: true })
  .partial()
  .extend(revisionInput.shape)
  .refine((v) => v.name !== undefined || v.city !== undefined)
export const createDepartment = z.strictObject({ name })
export const createEmployee = z.strictObject({
  full_name: name,
  unit_id: id,
  department_id: id,
  corporate_email: email.nullable().optional(),
})
export const editEmployee = createEmployee
  .partial()
  .extend({ ...revisionInput.shape, expected_lead: z.boolean().optional() })
  .refine((v) => v.expected_lead === undefined || !!v.unit_id)
  .refine((v) => Object.keys(v).some((k) => k !== 'revision' && k !== 'expected_lead'))

export const directoryQuery = cityQuery.omit({ uf: true }).extend({
  cursor: z.string().min(1).max(160).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
})
export const municipalityQuery = directoryQuery.extend({ uf: cityQuery.shape.uf })
