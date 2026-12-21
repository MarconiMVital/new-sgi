import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

export interface FileEnvironment {
  get(name: string): string | undefined
}
export const maxBytes = 10_000_000
export const fileMime = z.enum(['application/pdf', 'image/jpeg', 'image/png'])
export const storageKey = z.string().min(1).max(512).regex(/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/)
export const localHosts = ['127.0.0.1', 'localhost', 'host.docker.internal']
export function fileProject(env: FileEnvironment) {
  const mode = z.enum(['local', 'development']).parse(env.get('SGI_ENV'))
  const base = new URL(z.url().parse(env.get('SUPABASE_URL')))
  const ref = 'voiwimgnyneiakdcksot'
  const local = mode === 'local'
  const accepted = local
    ? [
      'http://kong:8000',
      'http://supabase_kong_new-sgi:8000',
      'http://127.0.0.1:55421',
      'http://localhost:55421',
    ].includes(base.origin)
    : env.get('SGI_DEV_PROJECT_REF') === ref && base.origin === 'https://' + ref + '.supabase.co'
  if (!accepted || base.href !== base.origin + '/') throw new Error('Ambiente indisponível')
  return { base, local }
}

export function sameSecret(secret: string | undefined, candidate: string | null) {
  if (!secret || secret.length < 32 || !candidate || candidate.length > 512) return false
  const left = new TextEncoder().encode(secret), right = new TextEncoder().encode(candidate)
  return left.length === right.length && timingSafeEqual(left, right)
}

export class LimitExceeded extends Error {}
export async function boundedBody(message: Request | Response, limit: number) {
  if (Number(message.headers.get('content-length')) > limit) throw new LimitExceeded()
  const reader = message.body?.getReader()
  if (!reader) return new Uint8Array()
  let size = 0
  const parts: Uint8Array[] = []
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (size > limit) {
        await reader.cancel()
        throw new LimitExceeded()
      }
      parts.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const result = new Uint8Array(size)
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}
