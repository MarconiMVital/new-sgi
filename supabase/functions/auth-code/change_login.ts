import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'

interface Worker {
  local: boolean
  get: (name: string) => string | undefined
  send: typeof fetch
  recipients: Set<string>
  admin: (path: string, body: Record<string, unknown>) => Promise<Response>
  rpc: (name: string, body: Record<string, unknown>) => Promise<Response>
}
const destination = z.object({ email: z.email(), known: z.boolean() })
const claim = z.object({
  email: z.email(),
  subject: z.uuid(),
  native_kind: z.enum(['signup', 'magiclink']),
})
const generated = z.object({
  id: z.uuid(),
  email: z.email(),
  verification_type: claim.shape.native_kind,
  hashed_token: z.string().min(1),
  email_otp: z.string().regex(/^\d{6}$/),
})
const stamp = (value: string) => createHash('sha256').update(value).digest('hex')
const brevo = 'https://api.brevo.com/v3/smtp/'
const subject = 'SGI · Confirme seu novo e-mail de acesso'
const tag = (job: string) => 'sgi-change-' + job

function mailConfig(worker: Worker) {
  const configured = worker.get('SGI_APP_ORIGIN')
  const origin = worker.local
    ? z.url({ protocol: /^http$/, hostname: /^(localhost|127\.0\.0\.1)$/ }).parse(
      configured ?? 'http://127.0.0.1:3107',
    )
    : 'https://new-sgi-git-develop-osiris-7bfb.vercel.app'
  if (new URL(origin).origin !== origin) throw new Error('Origem de acesso inválida')
  return {
    origin,
    from: worker.local ? 'acesso@sgi.example' : z.email().parse(worker.get('BREVO_ACCESS_FROM')),
    apiKey: worker.local ? '' : z.string().min(1).parse(worker.get('BREVO_API_KEY')),
  }
}

export async function sendChange(worker: Worker, job: string) {
  const finish = (outcome: string, reference: string | null = null) =>
    worker.rpc('sgi_finish_change_mail', { job, outcome, reference })
  const [target] = z.array(destination).max(1).parse(
    await (await worker.rpc('sgi_change_destination', { job })).json(),
  )
  if (!target) return
  if (!worker.recipients.has(target.email.toLowerCase())) {
    await finish('failed')
    return
  }
  // Validar a configuração antes de reservar o desafio ou alterar o estado do provedor.
  const config = mailConfig(worker)
  if (!target.known) {
    const created = await worker.admin('users', { email: target.email, email_confirm: false })
    if (!created.ok && created.status !== 422) throw new Error('Identidade pendente')
  }
  const handle = randomBytes(32).toString('base64url')
  const [reserved] = z.array(claim).max(1).parse(
    await (await worker.rpc('sgi_claim_change_code', { job, handle_stamp: stamp(handle) })).json(),
  )
  if (!reserved) return
  if (reserved.email !== target.email) {
    await finish('failed')
    return
  }
  // GenerateLink só emite o OTP. A mensagem abaixo contém o contexto do SGI.
  const generation = await worker.admin('generate_link', {
    type: reserved.native_kind,
    email: reserved.email,
  })
  if (!generation.ok) {
    await finish('failed')
    return
  }
  const proof = generated.safeParse(await generation.json())
  if (
    !proof.success || proof.data.id !== reserved.subject || proof.data.email !== reserved.email ||
    proof.data.verification_type !== reserved.native_kind
  ) {
    await finish('failed')
    return
  }
  const ready = z.boolean().parse(
    await (await worker.rpc('sgi_prepare_change_mail', {
      job,
      person: reserved.subject,
      token_stamp: stamp(proof.data.hashed_token),
    })).json(),
  )
  if (!ready) return
  const text = 'Foi solicitada a troca do seu e-mail de acesso em uma empresa do SGI.\n\n' +
    'Abra ' + config.origin + '/confirm-login-email#' + handle + ' e digite o código ' +
    proof.data.email_otp +
    '. Ele vale por 10 minutos. O acesso anterior permanece válido até a confirmação. Se você não reconhece a solicitação, ignore esta mensagem.'
  const body = worker.local
    ? {
      From: { Email: config.from },
      To: [{ Email: reserved.email }],
      Subject: subject,
      Text: text,
    }
    : {
      sender: { email: config.from, name: 'SGI' },
      to: [{ email: reserved.email }],
      subject,
      textContent: text,
      tags: [tag(job)],
    }
  let outcome = 'uncertain'
  let reference: string | null = null
  try {
    const res = await worker.send(
      worker.local ? 'http://supabase_inbucket_new-sgi:8025/api/v1/send' : brevo + 'email',
      {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: worker.local
          ? { 'Content-Type': 'application/json' }
          : { 'Content-Type': 'application/json', 'api-key': config.apiKey },
        body: JSON.stringify(body),
      },
    )
    if (res.ok) {
      const parsed = z.object({
        messageId: z.string().trim().min(1).optional(),
        ID: z.string().trim().min(1).optional(),
      })
        .safeParse(await res.json().catch(() => null))
      if (parsed.success) reference = parsed.data.messageId ?? parsed.data.ID ?? null
      if (reference) outcome = 'accepted'
    } else if (res.status < 500 && res.status !== 408) outcome = 'failed'
  } catch { /* O provedor pode ter aceitado antes da interrupção da resposta. */ }
  await finish(outcome, reference)
}

export async function reconcileChange(worker: Worker, job: string) {
  if (
    worker.local ||
    !z.boolean().parse(await (await worker.rpc('sgi_change_mail_uncertain', { job })).json())
  ) return
  const url = new URL(brevo + 'statistics/events')
  url.search = new URLSearchParams({ tags: JSON.stringify([tag(job)]), days: '1', limit: '50' })
    .toString()
  const res = await worker.send(url, {
    headers: { 'api-key': z.string().min(1).parse(worker.get('BREVO_API_KEY')) },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) return
  const result = z.object({
    events: z.array(
      z.object({ tag: z.string().optional(), messageId: z.string().min(1), event: z.string() }),
    ),
  }).safeParse(await res.json())
  const event = result.data?.events.find((e) =>
    e.tag === tag(job) &&
    ['requests', 'request', 'sent', 'delivered', 'opened', 'clicks', 'deferred'].includes(e.event)
  )
  if (event) {
    await worker.rpc('sgi_finish_change_mail', {
      job,
      outcome: 'accepted',
      reference: event.messageId,
    })
  }
}
