import 'server-only'
import { z } from 'zod'

type Source = Readonly<Record<string, string | undefined>>
const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]'])

export function showReportSample(env: Source) {
  if (env.VERCEL_ENV === 'production' || env.SGI_ENV === 'production') return false
  if (env.VERCEL || env.VERCEL_ENV)
    return env.VERCEL_ENV === 'preview' && env.SGI_ENV === 'development'
  return (
    (!env.SGI_ENV && env.NODE_ENV !== 'production') ||
    env.SGI_ENV === 'local' ||
    env.SGI_ENV === 'development'
  )
}

const config = z
  .object({
    environment: z.enum(['local', 'development', 'production']),
    url: z.url({ protocol: /^https?$/ }),
    key: z.string().trim().min(1),
  })
  .superRefine(({ environment, url, key }, ctx) => {
    const parsed = URL.parse(url)
    if (!parsed) return
    const local = localHosts.has(parsed.hostname)
    if (
      parsed.pathname !== '/' ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash ||
      (environment === 'local' ? !local : local || parsed.protocol !== 'https:')
    ) {
      ctx.addIssue({ code: 'custom', message: 'Endereço incompatível com o ambiente' })
    }
    // A fábrica interativa aceita apenas a chave publicável ou o JWT legado de anon.
    if (/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key)) return
    const parts = key.split('.')
    try {
      if (
        parts.length === 3 &&
        parts[0] &&
        parts[1] &&
        parts[2] &&
        z
          .object({ role: z.literal('anon') })
          .safeParse(JSON.parse(Buffer.from(parts[1], 'base64url').toString())).success
      )
        return
    } catch {
      // Ignorar detalhes de decodificação para nunca registrar a credencial.
    }
    ctx.addIssue({ code: 'custom', message: 'Chave de aplicação inválida' })
  })

export function getSupabaseConfig(env: Source = process.env) {
  const parsed = config.safeParse({
    environment: env.SGI_ENV,
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    key: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  })
  if (
    !parsed.success ||
    (env.VERCEL_ENV === 'production' && parsed.data.environment !== 'production') ||
    (env.VERCEL_ENV === 'preview' && parsed.data.environment !== 'development')
  ) {
    throw new Error('Confira o ambiente, a URL e a chave pública do Supabase.')
  }
  return parsed.data
}
