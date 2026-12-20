import 'server-only'
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto'
import { z } from 'zod'
import { AccessError } from './contracts'

const privateCookies = z.array(z.object({ name: z.string(), value: z.string() }))
export const newHandle = () => randomBytes(32).toString('base64url')
export const digest = (value: string) => createHash('sha256').update(value).digest('hex')
// Referência do OTP digitado no formato de GoTrue GenerateTokenHash e de sgi.native_stamp.
// O Supabase Auth ainda verifica e consome o código antes de qualquer concessão.
export function nativeCodeStamp(email: string, code: string) {
  return digest(createHash('sha224').update(email.toLowerCase()).update(code).digest('hex'))
}
function key(name: 'SGI_SESSION_ENCRYPTION_KEY' | 'SGI_OTP_PEPPER') {
  const secret = z
    .string()
    .regex(/^[a-f\d]{64}$/i)
    .safeParse(process.env[name])
  if (!secret.success) throw new AccessError('UNAVAILABLE')
  return Buffer.from(secret.data, 'hex')
}
export function verifier(label: string, value: string) {
  return createHmac('sha256', key('SGI_OTP_PEPPER'))
    .update(label)
    .update('\0')
    .update(value)
    .digest('hex')
}
export function matches(left: string, right: string) {
  const a = Buffer.from(left),
    b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}
export function openStore(sealed?: string | null) {
  const values = new Map<string, string>()
  if (sealed) {
    const bytes = Buffer.from(sealed, 'base64url')
    const cipher = createDecipheriv(
      'aes-256-gcm',
      key('SGI_SESSION_ENCRYPTION_KEY'),
      bytes.subarray(0, 12),
    )
    cipher.setAuthTag(bytes.subarray(12, 28))
    const data = Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8')
    for (const c of privateCookies.parse(JSON.parse(data))) values.set(c.name, c.value)
  }
  const entries = () => Array.from(values, ([name, value]) => ({ name, value }))
  return {
    read: async () => entries(),
    write: async (changes: { name: string; value: string; remove: boolean }[]) => {
      for (const c of changes) {
        if (c.remove) values.delete(c.name)
        else values.set(c.name, c.value)
      }
    },
    seal: () => {
      const iv = randomBytes(12),
        cipher = createCipheriv('aes-256-gcm', key('SGI_SESSION_ENCRYPTION_KEY'), iv)
      const raw = Buffer.concat([cipher.update(JSON.stringify(entries()), 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), raw]).toString('base64url')
    },
  }
}
