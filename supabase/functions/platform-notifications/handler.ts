import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { recipientPolicy } from '../_shared/recipients.ts'

interface Config {
  get(key: string): string | undefined
}
const jobSchema = z.strictObject({ job: z.uuid(), message: z.number().int().positive() })
const claimSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('first_access'),
    email: z.email(),
    company_code: z.string().regex(/^[A-Z0-9]{3,12}$/),
    level: z.null(),
    percent: z.null(),
    measured_at: z.null(),
  }),
  z.strictObject({
    kind: z.literal('capacity'),
    email: z.email(),
    company_code: z.null(),
    level: z.enum(['warning', 'critical']),
    percent: z.number().nonnegative(),
    measured_at: z.iso.datetime({ offset: true }),
  }),
])
type Claim = z.infer<typeof claimSchema>

function message(claim: Claim, origin: string) {
  if (claim.kind === 'first_access') {
    return {
      title: 'Instruções de primeiro acesso',
      text:
        `Acesse ${origin}/activate e informe o código ${claim.company_code} e este e-mail. Você receberá o código de confirmação na sua caixa de entrada.`,
    }
  }
  const level = claim.level === 'critical' ? 'Crítico' : 'Atenção'
  const instant = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(claim.measured_at))
  const percent = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(claim.percent)
  return {
    title: `${level} no armazenamento compartilhado`,
    text:
      `A medição de ${instant} (horário de Brasília) registrou ${percent}% da capacidade técnica do armazenamento compartilhado. Consulte o painel da administração global.`,
  }
}

function authenticated(env: Config, request: Request) {
  const value = env.get('SGI_JOB_SECRET')
  const header = request.headers.get('x-sgi-job-secret')
  if (!value || value.length < 32 || !header) return false
  const bytes = new TextEncoder()
  const a = bytes.encode(value), b = bytes.encode(header)
  return a.length === b.length && timingSafeEqual(a, b)
}

function response(status: number) {
  return new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export function platformWorker(env: Config, send: typeof fetch = fetch) {
  return async (request: Request) => {
    if (request.method !== 'POST') return response(405)
    if (!authenticated(env, request)) return response(403)
    try {
      const mode = z.enum(['local', 'development']).parse(env.get('SGI_ENV'))
      const local = mode === 'local'
      const base = new URL(z.url().parse(env.get('SUPABASE_URL')))
      if (
        local
          ? ![
            'http://kong:8000',
            'http://supabase_kong_new-sgi:8000',
            'http://127.0.0.1:55421',
            'http://localhost:55421',
          ].includes(base.origin)
          : env.get('SGI_DEV_PROJECT_REF') !== 'voiwimgnyneiakdcksot' ||
            base.origin !== 'https://voiwimgnyneiakdcksot.supabase.co'
      ) return response(503)
      const service = z.string().min(1).parse(env.get('SUPABASE_SERVICE_ROLE_KEY'))
      const originSchema = local
        ? z.url({ protocol: /^http$/, hostname: /^127\.0\.0\.1$|^localhost$/ }).refine((v) =>
          new URL(v).origin === v
        )
        : z.enum([
          'http://127.0.0.1:3107',
          'http://localhost:3107',
          'https://new-sgi-git-develop-osiris-7bfb.vercel.app',
        ])
      const origin = originSchema.parse(
        env.get('SGI_APP_ORIGIN') ?? (local ? 'http://127.0.0.1:3107' : undefined),
      )
      const recipients = recipientPolicy(env, local)
      const sender = (name: string) => z.email().parse(local ? 'acesso@sgi.example' : env.get(name))
      const accessFrom = sender('BREVO_ACCESS_FROM')
      const alertsFrom = sender('BREVO_NOTIFICATIONS_FROM')
      const apiKey = local ? '' : z.string().min(1).parse(env.get('BREVO_API_KEY'))

      const rpc = async (name: string, params: Record<string, unknown>) => {
        const res = await send(new URL('/rest/v1/rpc/' + name, base), {
          method: 'POST',
          body: JSON.stringify(params),
          headers: {
            'Content-Type': 'application/json',
            apikey: service,
            Authorization: 'Bearer ' + service,
          },
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        })
        if (!res.ok) throw new Error('Operação de entrega indisponível')
        return res
      }
      const deliver = async (job: string, claim: Claim) => {
        const allowed = claim.kind === 'first_access' ? recipients.permitted : recipients.base
        if (!allowed.has(claim.email.toLowerCase())) {
          console.warn('sgi.platform.delivery.recipient_denied')
          return { outcome: 'failed', reference: null, reason: 'recipient_denied' }
        }
        const { title, text } = message(claim, origin)
        const from = claim.kind === 'first_access' ? accessFrom : alertsFrom
        const body = local
          ? {
            From: { Email: from },
            To: [{ Email: claim.email }],
            Subject: 'SGI · ' + title,
            Text: text,
          }
          : {
            sender: { email: from, name: 'SGI' },
            to: [{ email: claim.email }],
            // Modelo transacional da conta Brevo do sgi-dev, comum às duas finalidades de F06.
            templateId: 12,
            params: { title, message: text },
            tags: ['sgi-' + job],
          }
        try {
          // No emulador, só o capturador local recebe a mensagem. A API externa é fixa.
          const res = await send(
            local
              ? 'http://supabase_inbucket_new-sgi:8025/api/v1/send'
              : 'https://api.brevo.com/v3/smtp/email',
            {
              method: 'POST',
              body: JSON.stringify(body),
              headers: local
                ? { 'Content-Type': 'application/json' }
                : { 'Content-Type': 'application/json', 'api-key': apiKey },
              redirect: 'error',
              signal: AbortSignal.timeout(8000),
            },
          )
          if (res.ok) {
            const reference = z.string().trim().min(1).max(256)
            const result = await res.json().catch(() => null)
            const ack = local
              ? z.object({ ID: reference }).transform((v) => v.ID).safeParse(result)
              : z.object({ messageId: reference }).transform((v) => v.messageId).safeParse(result)
            if (ack.success) return { outcome: 'accepted', reference: ack.data, reason: null }
            return { outcome: 'uncertain', reference: null, reason: 'unknown_acceptance' }
          }
          if (res.status === 429) {
            return { outcome: 'retry', reference: null, reason: 'rate_limited' }
          }
          if (res.status >= 500 || res.status === 408) {
            return { outcome: 'uncertain', reference: null, reason: 'unknown_acceptance' }
          }
          // A resposta externa pode conter dados pessoais. Persistir somente a categoria.
          const detail = z.object({
            code: z.string().optional(),
            message: z.string().max(4096).optional(),
          })
            .safeParse(await res.json().catch(() => null))
          const ipDenied = !local && res.status === 401 && detail.success && (
            detail.data.code === 'ip_denied' ||
            /(?:unauthori[sz]ed|unrecognised|unrecognized) IP|IP address.*not.*authori[sz]ed/i
              .test(detail.data.message ?? '')
          )
          const reason = ipDenied ? 'ip_denied' : 'rejected'
          console.warn('sgi.platform.delivery.provider', res.status, reason)
          return { outcome: 'failed', reference: null, reason }
        } catch {
          return { outcome: 'uncertain', reference: null, reason: 'unknown_acceptance' }
        }
      }
      const jobs = z.array(jobSchema).max(8).parse(
        await (await rpc('sgi_read_platform_jobs', {})).json(),
      )
      await Promise.all(jobs.map(async ({ job, message }) => {
        const [claim] = z.array(claimSchema).max(1).parse(
          await (await rpc('sgi_claim_platform_delivery', { job })).json(),
        )
        if (claim) {
          await rpc('sgi_finish_platform_delivery_v2', { job, ...await deliver(job, claim) })
        }
        await rpc('sgi_ack_platform_job', { message })
      }))
      return response(204)
    } catch {
      return response(503)
    }
  }
}
