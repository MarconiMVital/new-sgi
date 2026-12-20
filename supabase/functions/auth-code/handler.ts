import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { reconcileChange, sendChange } from './change_login.ts'

interface Config {
  get(key: string): string | undefined
}
type Transport = typeof fetch
const jobs = z.array(
  z.object({
    message: z.number().int(),
    job: z.uuid(),
    kind: z.enum(['code', 'provision', 'change_login', 'reconcile_change_login']),
  }),
)
const claim = z.array(
  z.object({
    email: z.email(),
    native_kind: z.enum(['signup', 'magiclink', 'recovery']),
  }),
).max(1)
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
      const addresses = z.array(z.email()).nonempty().safeParse([...list])
      const digests = addresses.success
        ? addresses.data.map((email) => createHash('sha256').update(email).digest('hex'))
        : null
      // Uma indisponibilidade da projeção administrativa não interrompe os códigos
      // de autenticação já reservados, cujo destino é sempre conferido abaixo.
      const synchronized = await rpc('sgi_sync_account_recipients', { recipient_digests: digests })
        .then(() => true, () => false)
      const batch = jobs.parse(await (await rpc('sgi_read_auth_jobs', {})).json())
      const admin = (path: string, body: Record<string, unknown>) =>
        send(base + '/auth/v1/admin/' + path, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
          headers: {
            apikey: service,
            Authorization: 'Bearer ' + service,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        })
      await Promise.all(batch.map(async ({ message, job, kind }) => {
        if (kind === 'change_login' || kind === 'reconcile_change_login') {
          const worker = {
            local: environment === 'local',
            get: (name: string) => env.get(name),
            send,
            recipients: list,
            admin,
            rpc,
          }
          if (kind === 'change_login') await sendChange(worker, job)
          else await reconcileChange(worker, job)
          await rpc('sgi_ack_auth_job', { message })
          return
        }
        if (kind === 'provision') {
          const [p] = z.array(z.object({ email: z.email(), known: z.boolean() })).max(1).parse(
            await (await rpc('sgi_begin_provision', { job })).json(),
          )
          if (p) {
            const allowed = list.has(p.email.toLowerCase())
            if (allowed && !p.known) {
              // O índice único do Auth permite conciliar a criação pelo endereço após uma falha.
              const created = await admin('users', { email: p.email, email_confirm: false })
              if (!created.ok && created.status !== 422) throw new Error('Provisionamento pendente')
            }
            await rpc('sgi_finish_provision', { job, allowed })
          }
          await rpc('sgi_ack_auth_job', { message })
          return
        }
        const [target] = claim.parse(
          await (await rpc('sgi_claim_auth_delivery', { job })).json(),
        )
        if (target) {
          let outcome = 'failed'
          if (list.has(target.email.toLowerCase())) {
            const kind = target.native_kind
            const path = { signup: 'resend', magiclink: 'otp', recovery: 'recover' }[kind]
            const options = kind === 'signup'
              ? { type: 'signup' }
              : kind === 'magiclink'
              ? { create_user: false }
              : {}
            try {
              const r = await send(base + '/auth/v1/' + path, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  apikey: z.string().min(1).parse(env.get('SUPABASE_ANON_KEY')),
                },
                body: JSON.stringify({ email: target.email, ...options }),
                redirect: 'error',
                signal: AbortSignal.timeout(8000),
              })
              outcome = r.ok ? 'accepted' : r.status >= 500 ? 'uncertain' : 'failed'
            } catch {
              outcome = 'uncertain'
            }
          }
          await rpc('sgi_finish_auth_delivery', { job, outcome, reference: null })
        }
        await rpc('sgi_ack_auth_job', { message })
      }))
      return response(synchronized ? 204 : 503)
    } catch {
      return response(503)
    }
  }
}
