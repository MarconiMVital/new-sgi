import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

interface Config {
  get(key: string): string | undefined
}
type Transport = typeof fetch
const jobs = z.array(
  z.object({ message: z.number().int(), job: z.uuid(), kind: z.enum(['code', 'provision']) }),
)
const claim = z.array(
  z.object({
    email: z.email(),
    native_kind: z.enum(['signup', 'magiclink', 'recovery']).nullable(),
    purpose: z.enum(['activate', 'recover', 'admin_login', 'platform_login']),
  }),
).max(1)
const ref = z.object({ messageId: z.string() })
function response(status: number) {
  return new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } })
}
function authorized(secret: string | undefined, received: string | null) {
  if (!secret || secret.length < 32 || !received) return false
  const encoder = new TextEncoder(), a = encoder.encode(secret), b = encoder.encode(received)
  return a.length === b.length && timingSafeEqual(a, b)
}
export function authCodeWorker(env: Config, send: Transport = fetch) {
  return async (request: Request) => {
    if (request.method !== 'POST') return response(405)
    if (!authorized(env.get('SGI_JOB_SECRET'), request.headers.get('x-sgi-job-secret'))) {
      return response(403)
    }
    const environment = env.get('SGI_ENV')
    if (environment !== 'local' && environment !== 'development') return response(503)
    try {
      const base = z.url().parse(env.get('SUPABASE_URL')),
        service = z.string().min(1).parse(env.get('SUPABASE_SERVICE_ROLE_KEY'))
      if (
        environment === 'development' &&
        (base !== 'https://voiwimgnyneiakdcksot.supabase.co' ||
          env.get('SGI_DEV_PROJECT_REF') !== 'voiwimgnyneiakdcksot')
      ) return response(503)
      if (
        environment === 'local' &&
        !['kong', '127.0.0.1', 'localhost', 'supabase_kong_new-sgi'].includes(
          new URL(base).hostname,
        )
      ) return response(503)
      const pepper = z.string().regex(/^[0-9a-f]{64}$/i).parse(env.get('SGI_OTP_PEPPER'))
      const list = new Set(
        (env.get('SGI_ALLOWED_RECIPIENTS') ?? '').split(',').map((a) => a.trim().toLowerCase())
          .filter(Boolean),
      )
      const rpc = async (name: string, body: Record<string, unknown>) => {
        const r = await send(base + '/rest/v1/rpc/' + name, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
          headers: {
            apikey: service,
            Authorization: 'Bearer ' + service,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        })
        if (!r.ok) throw new Error('Banco de autenticação indisponível')
        return r
      }
      const batch = jobs.parse(await (await rpc('sgi_read_auth_jobs', {})).json())
      await Promise.all(batch.map(async ({ message, job, kind }) => {
        if (kind === 'provision') {
          const [p] = z.array(z.object({ email: z.email(), known: z.boolean() })).max(1).parse(
            await (await rpc('sgi_begin_provision', { job })).json(),
          )
          if (p) {
            const allowed = list.has(p.email.toLowerCase())
            if (allowed && !p.known) {
              // O índice único do Auth permite conciliar a criação pelo endereço após uma falha.
              const created = await send(base + '/auth/v1/admin/users', {
                method: 'POST',
                redirect: 'error',
                signal: AbortSignal.timeout(8000),
                headers: {
                  apikey: service,
                  Authorization: 'Bearer ' + service,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({ email: p.email, email_confirm: false }),
              })
              if (!created.ok && created.status !== 422) throw new Error('Provisionamento pendente')
            }
            await rpc('sgi_finish_provision', { job, allowed })
          }
          await rpc('sgi_ack_auth_job', { message })
          return
        }
        const code = String(randomInt(0, 1000000)).padStart(6, '0')
        const bytes = Uint8Array.from(pepper.match(/../g) ?? [], (s) => parseInt(s, 16))
        const digest = createHmac('sha256', bytes).update(job).update('\0').update(code).digest(
          'hex',
        )
        const [target] = claim.parse(
          await (await rpc('sgi_claim_auth_delivery', { job, digest })).json(),
        )
        if (target) {
          let outcome = 'failed', reference: string | null = null
          if (list.has(target.email.toLowerCase())) {
            let req: Request
            if (target.purpose === 'activate' || target.purpose === 'recover') {
              const kind = target.native_kind
              if (!kind) throw new Error('Finalidade de envio ausente')
              const path = { signup: 'resend', magiclink: 'otp', recovery: 'recover' }[kind]
              const options = kind === 'signup'
                ? { type: 'signup' }
                : kind === 'magiclink'
                ? { create_user: false }
                : {}
              req = new Request(base + '/auth/v1/' + path, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  apikey: z.string().min(1).parse(env.get('SUPABASE_ANON_KEY')),
                },
                body: JSON.stringify({ email: target.email, ...options }),
              })
            } else if (environment === 'local') {
              // Caixa Mailpit do emulador. O modo local nunca chama o transporte externo.
              req = new Request('http://supabase_inbucket_new-sgi:8025/api/v1/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  From: { Email: 'acesso@sgi.example' },
                  To: [{ Email: target.email }],
                  Subject: 'SGI · Código de acesso administrativo',
                  Text: 'Seu código de acesso é ' + code + '. Validade de 10 minutos.',
                }),
              })
            } else {
              const template = z.coerce.number().int().positive().parse(
                env.get('BREVO_ADMIN_TEMPLATE_ID'),
              )
              req = new Request('https://api.brevo.com/v3/smtp/email', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'api-key': z.string().min(1).parse(env.get('BREVO_API_KEY')),
                },
                body: JSON.stringify({
                  sender: { email: z.email().parse(env.get('BREVO_ACCESS_FROM')) },
                  to: [{ email: target.email }],
                  templateId: template,
                  params: { code, minutes: 10 },
                  tags: ['sgi-auth', job],
                }),
              })
            }
            try {
              const r = await send(req, { redirect: 'error', signal: AbortSignal.timeout(8000) })
              outcome = r.ok ? 'accepted' : r.status >= 500 ? 'uncertain' : 'failed'
              if (r.ok && req.url.startsWith('https://api.brevo.com/')) {
                reference = ref.parse(await r.json()).messageId
              }
            } catch {
              outcome = 'uncertain'
            }
          }
          await rpc('sgi_finish_auth_delivery', { job, outcome, reference })
        }
        await rpc('sgi_ack_auth_job', { message })
      }))
      return response(204)
    } catch {
      return response(503)
    }
  }
}
