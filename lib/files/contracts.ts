import { z } from 'zod'

export const maxFileBytes = 10_000_000
export const maxRangeBytes = 2 * 1024 * 1024
export const filePurpose = z.enum([
  'vehicle_document',
  'material_attachment',
  'maintenance_evidence',
])
const uploadName = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine(
    (name) =>
      !/[\\/]/.test(name) &&
      !Array.from(name).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127),
  )
export const reserveFile = z.strictObject({
  purpose: filePurpose,
  parent_ref: z.uuid().optional(),
  name: uploadName,
  media_type: z.string().min(1).max(120),
  size_bytes: z.int().nonnegative(),
})
export function checkUpload(file: z.infer<typeof reserveFile>) {
  if (file.size_bytes > maxFileBytes) throw new Error('FILE_TOO_LARGE')
  const types = new Map([
    ['pdf', 'application/pdf'],
    ['jpg', 'image/jpeg'],
    ['jpeg', 'image/jpeg'],
    ['png', 'image/png'],
  ])
  const extension = /\.([a-z]+)$/i.exec(file.name)?.[1]?.toLowerCase()
  if (!extension || types.get(extension) !== file.media_type) throw new Error('FILE_TYPE_REJECTED')
  if (!file.size_bytes) throw new Error('VALIDATION_FAILED')
}

export const fileState = z.enum([
  'reserved',
  'quarantined',
  'pending',
  'approved',
  'linked',
  'rejected',
  'cancelled',
  'expired',
])
export const fileResult = z.object({
  id: z.uuid(),
  state: fileState,
  error_code: z
    .enum([
      'FILE_TOO_LARGE',
      'FILE_TYPE_REJECTED',
      'FILE_UNSAFE',
      'STATE_CONFLICT',
      'VALIDATION_FAILED',
    ])
    .nullish(),
})
export const reservedFile = fileResult.extend({ expires_at: z.iso.datetime({ offset: true }) })
export const contentQuery = z.strictObject({
  variant: z.enum(['original', 'preview']).default('original'),
})
export const storageObject = z.object({
  read_ticket: z.string().regex(/^[a-f0-9]{64}$/),
  bucket: z.enum(['sgi-documents', 'sgi-legacy-originals']),
  object_key: z
    .string()
    .min(1)
    .max(512)
    .regex(/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/),
  media_type: z.string().regex(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/),
  size_bytes: z.int().positive(),
  name: uploadName,
})
const ticket = z.string().regex(/^[\da-f]{64}$/)
export const transferRequest = z.discriminatedUnion('operation', [
  z.strictObject({ id: z.uuid(), ticket, operation: z.literal('get') }),
  z.strictObject({
    id: z.uuid(),
    ticket,
    operation: z.literal('remember'),
    location: z.string().min(1).max(3700),
  }),
])
export const transferContext = z.object({ handle_digest: ticket, context: z.uuid() })
export const transferObject = z.object({
  object_key: storageObject.shape.object_key,
  media_type: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
  size_bytes: z.int().positive().max(maxFileBytes),
  location: z.string().max(3700).nullable(),
})
