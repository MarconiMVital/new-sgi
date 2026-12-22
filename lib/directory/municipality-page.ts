import 'server-only'
import { z } from 'zod'
import { AccessError } from '@/lib/auth/contracts'
import { matches } from '@/lib/auth/vault'
import { city } from '@/lib/platform/contracts'

const rankedCity = city.extend({ match_class: z.int().min(0).max(2) })
interface Boundary {
  version: 2
  match_class?: number
  code?: string
}

/** Uma página antiga autenticada reinicia na primeira página da nova ordenação. */
export function municipalityPage(
  limit: number,
  cursor: string | undefined,
  tag: (key: string) => string,
) {
  let after: Boundary = { version: 2 }
  if (cursor) {
    const [key, signature, ...extra] = cursor.split('.')
    if (!key || !signature || extra.length || !matches(signature, tag(key)))
      throw new AccessError('INVALID_INPUT')
    const boundary = /^m2:([012]):(\d{7})$/.exec(key)
    if (boundary) after = { version: 2, match_class: Number(boundary[1]), code: boundary[2]! }
    else if (!city.shape.code.safeParse(key).success) throw new AccessError('INVALID_INPUT')
  }

  function read(value: unknown) {
    const parsed = z
      .array(rankedCity)
      .max(limit + 1)
      .safeParse(value)
    if (!parsed.success) throw new Error('DEPENDENCY_UNAVAILABLE')
    const page = parsed.data.slice(0, limit)
    const last = page.at(-1)
    const key = last && parsed.data.length > limit ? `m2:${last.match_class}:${last.code}` : null
    return {
      data: page.map(({ code, name, uf }) => ({ code, name, uf })),
      next: key ? key + '.' + tag(key) : null,
    }
  }

  return { after, read, restarted: !!cursor && after.code === undefined }
}
