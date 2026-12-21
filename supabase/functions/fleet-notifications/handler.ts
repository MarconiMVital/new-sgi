import { z } from 'zod'
import { type FileEnvironment, fileProject, sameSecret } from '../_shared/files.ts'

const claim = z.strictObject({ attempt_id: z.uuid(), delivery_id: z.uuid(), email: z.email() })
type Claim = z.infer<typeof claim>
interface Outcome {
  outcome: 'accepted' | 'retry' | 'failed' | 'uncertain'
  reason_code: string | null
  reference: string | null
}
const unknown: Outcome = {
  outcome: 'uncertain',
  reason_code: 'unknown_acceptance',
  reference: null,
}

function mailConfig(env: FileEnvironment, local: boolean) {
  const parsed = z.object({
    template: z.coerce.number().int().positive(),
    version: z.string().regex(/^aviso\.frota\.v[1-9][0-9]{0,5}$/),
    from: z.email(),
    recipients: z.array(z.email()).min(1),
    apiKey: z.string().min(1),
  }).safeParse({
    template: local ? 1 : env.get('SGI_FLEET_TEMPLATE_ID'),
    version: local ? 'aviso.frota.v1' : env.get('SGI_FLEET_TEMPLATE_VERSION'),
    from: local ? 'avisos@sgi.example' : env.get('BREVO_NOTIFICATIONS_FROM'),
    recipients: env.get('SGI_ALLOWED_RECIPIENTS')?.split(',').map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    apiKey: local ? 'local' : env.get('BREVO_API_KEY'),
  })
  return parsed.success ? parsed.data : null
}

async function submit(
  send: typeof fetch,
  config: NonNullable<ReturnType<typeof mailConfig>>,
  local: boolean,
  item: Claim,
): Promise<Outcome> {
  if (!config.recipients.includes(item.email.toLowerCase())) {
    return { outcome: 'failed', reason_code: 'recipient_denied', reference: null }
  }
  const title = 'Alteração na filial'
  const text = 'Uma filial atualizou o registro veicular. Consulte o aviso ao entrar no SGI.'
  const letter = local
    ? { From: { Email: config.from }, To: [{ Email: item.email }], Subject: title, Text: text }
    : {
      sender: { email: config.from, name: 'SGI' },
      to: [{ email: item.email }],
      templateId: config.template,
      params: { title, message: text },
      tags: ['sgi-' + item.delivery_id, 'tentativa-' + item.attempt_id],
    }
  try {
    const res = await send(
      local
        ? 'http://supabase_inbucket_new-sgi:8025/api/v1/send'
        : 'https://api.brevo.com/v3/smtp/email',
      {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: local
          ? { 'Content-Type': 'application/json' }
          : { 'Content-Type': 'application/json', 'api-key': config.apiKey },
        body: JSON.stringify(letter),
      },
    )
    if (res.ok) {
      const ack = z.record(z.string(), z.unknown()).safeParse(await res.json())
      const reference = z.string().trim().min(1).max(256).safeParse(
        ack.success && ack.data[local ? 'ID' : 'messageId'],
      )
      return reference.success
        ? { outcome: 'accepted', reason_code: null, reference: reference.data }
        : unknown
    }
    if (res.status === 429) {
      return { outcome: 'retry', reason_code: 'rate_limited', reference: null }
    }
    if (res.status >= 500 || res.status === 408) return unknown
    const error = z.object({
      code: z.string().optional(),
      message: z.string().max(4096).optional(),
    })
      .safeParse(await res.json().catch(() => null))
    const denied = res.status === 401 && error.success &&
      (error.data.code === 'ip_denied' ||
        /(?:unauthori[sz]ed|unrecogni[sz]ed) IP/i.test(error.data.message ?? ''))
    return { outcome: 'failed', reason_code: denied ? 'ip_denied' : 'rejected', reference: null }
  } catch {
    return unknown
  }
}

export function fleetNotifications(env: FileEnvironment, send: typeof fetch = fetch) {
  const response = (status: number) =>
    new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } })
  return async (request: Request) => {
    if (request.method !== 'POST') return response(405)
    if (!sameSecret(env.get('SGI_JOB_SECRET'), request.headers.get('x-sgi-job-secret'))) {
      return response(403)
    }
    try {
      const { base, local } = fileProject(env)
      const key = z.string().min(1).parse(env.get('SUPABASE_SERVICE_ROLE_KEY'))
      const config = mailConfig(env, local)
      const rpc = async (name: string, args: Record<string, unknown>) => {
        const res = await send(new URL('/rest/v1/rpc/' + name, base), {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + key,
            apikey: key,
          },
          body: JSON.stringify(args),
        })
        if (!res.ok) throw new Error('Operação de entrega indisponível')
        return res
      }
      const rows = await rpc('sgi_claim_fleet_notice', { mail_version: config?.version ?? null })
      const [item] = z.array(claim).max(1).parse(await rows.json())
      if (item && config) {
        const result = await submit(send, config, local, item)
        await rpc('sgi_finish_fleet_notice', { attempt: item.attempt_id, ...result })
      }
      return response(204)
    } catch {
      return response(503)
    }
  }
}
