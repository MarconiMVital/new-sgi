import { z } from 'zod'
import { companyCode, email } from '@/lib/auth/contracts'

const name = z.string().trim().min(1).max(200)
const revision = z.number().int().nonnegative().safe()
const digits = z.string().regex(/^\d+$/)
const status = z.enum(['active', 'suspended'])

function validCnpj(value: string) {
  if (/^(.)\1{13}$/.test(value)) return false
  for (const length of [12, 13]) {
    let sum = 0
    for (let i = 0; i < length; i++) {
      const weight = 2 + ((length - i - 1) % 8)
      sum += (value.charCodeAt(i) - 48) * weight
    }
    const remainder = sum % 11
    if (Number(value[length]) !== (remainder < 2 ? 0 : 11 - remainder)) return false
  }
  return true
}

export const companyCnpj = z
  .string()
  .trim()
  .regex(
    /^(?:[a-zA-Z0-9]{12}\d{2}|[a-zA-Z0-9]{2}\.[a-zA-Z0-9]{3}\.[a-zA-Z0-9]{3}\/[a-zA-Z0-9]{4}-\d{2})$/,
  )
  .transform((value) => value.replace(/[./-]/g, '').toUpperCase())
  .refine(validCnpj, 'Confira os dígitos verificadores do CNPJ.')
export const createCompany = z.strictObject({ name, cnpj: companyCnpj, company_code: companyCode })
export const revisionInput = z.strictObject({ revision })
export const editCompany = revisionInput
  .extend({ name: name.optional(), cnpj: companyCnpj.optional() })
  .refine((value) => value.name !== undefined || value.cnpj !== undefined)
export const initialAdministrator = revisionInput.extend({
  headquarters: z.strictObject({ name, city: z.string().regex(/^\d{7}$/) }),
  employee: z.strictObject({ full_name: name, email }),
})
export const company = z.strictObject({
  id: z.uuid(),
  company_code: companyCode,
  name,
  cnpj: z.string().nullable(),
  status,
  revision,
  provisioning_state: z.enum(['new', 'reserved', 'complete', 'reconciliation']),
  delivery_state: z.enum([
    'none',
    'pending',
    'sending',
    'accepted',
    'uncertain',
    'failed',
    'cancelled',
  ]),
  activated: z.boolean(),
})
export type Company = z.infer<typeof company>
export const city = z.strictObject({
  code: z.string().regex(/^\d{7}$/),
  name,
  uf: z.string().regex(/^[A-Z]{2}$/),
})
export type City = z.infer<typeof city>
export const usage = z.strictObject({
  measured_at: z.iso.datetime({ offset: true }).nullable(),
  categories: z.array(
    z.strictObject({
      category: z.enum([
        'vehicle_documents',
        'maintenance_evidence',
        'materials_protocols',
        'reports',
        'fuel_imports',
        'migration_evidence',
      ]),
      total_bytes: digits,
      file_count: digits,
    }),
  ),
  total_bytes: digits.nullable(),
  file_count: digits.nullable(),
  resource_scope: z.literal('shared').nullable(),
  resource_used_bytes: digits.nullable(),
  capacity_bytes: digits.nullable(),
  percent: z.number().nonnegative().nullable(),
  level: z.enum(['unavailable', 'normal', 'info', 'warning', 'critical']),
})
export type Usage = z.infer<typeof usage>
export const listQuery = z.strictObject({
  status: status.optional(),
  cursor: z.string().max(160).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
})
export const cityQuery = z.strictObject({
  q: z.string().trim().max(160).default(''),
  uf: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
})
