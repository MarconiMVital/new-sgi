import { authCodeWorker } from '../auth-code/handler.ts'
const job = 'f7e88aab-1b91-46bc-85d8-de736886ca35'
const secret = 's'.repeat(40), recipient = 'sintetico@sgi.example'
function check(condition: unknown) {
  if (!condition) throw new Error('Contrato do worker divergente')
}
interface Options {
  mode?: string
  purpose?: string
  native?: string | null
  kind?: string
  known?: boolean
  allow?: boolean
  claim?: boolean
  status?: number
  fail?: boolean
}
async function run(o: Options = {}) {
  const mode = o.mode ?? 'local', requests: { url: string; body: Record<string, unknown> }[] = []
  const conf: Record<string, string> = {
    SGI_ENV: mode,
    SGI_JOB_SECRET: secret,
    SGI_OTP_PEPPER: 'ab'.repeat(32),
    SUPABASE_SERVICE_ROLE_KEY: 'serviço',
    SUPABASE_URL: mode === 'development'
      ? 'https://voiwimgnyneiakdcksot.supabase.co'
      : 'http://kong:8000',
    SGI_DEV_PROJECT_REF: 'voiwimgnyneiakdcksot',
    SUPABASE_ANON_KEY: 'pública',
    BREVO_API_KEY: 'sintética',
    BREVO_ACCESS_FROM: 'acesso@sgi.example',
    BREVO_ADMIN_TEMPLATE_ID: '3',
    SGI_ALLOWED_RECIPIENTS: o.allow === false ? '' : recipient,
  }
  const send: typeof fetch = async (url, init) => {
    const r = new Request(url, init), body = await r.json() as Record<string, unknown>
    requests.push({ url: r.url, body })
    if (r.url.endsWith('sgi_read_auth_jobs')) {
      return Response.json([{ job, message: 1, kind: o.kind ?? 'code' }])
    }
    if (r.url.endsWith('sgi_claim_auth_delivery')) {
      return Response.json(
        o.claim === false ? [] : [{
          email: recipient,
          purpose: o.purpose ?? 'activate',
          native_kind: o.native === undefined ? 'signup' : o.native,
        }],
      )
    }
    if (r.url.endsWith('sgi_begin_provision')) {
      return Response.json(o.claim === false ? [] : [{ email: recipient, known: o.known ?? false }])
    }
    if (r.url.includes('/rpc/')) return Response.json(true)
    if (o.fail) throw new Error('Tempo esgotado')
    return Response.json({ messageId: 'recibo' }, { status: o.status ?? 200 })
  }
  const endpoint = authCodeWorker({ get: (k) => conf[k] }, send)
  const response = await endpoint(
    new Request('http://sgi/auth-code', {
      method: 'POST',
      headers: { 'x-sgi-job-secret': secret },
    }),
  )
  return { requests, status: response.status }
}
Deno.test('a função exige segredo dedicado, método e projeto de desenvolvimento', async () => {
  const h = authCodeWorker({ get: () => undefined })
  check((await h(new Request('http://sgi'))).status === 405)
  check((await h(new Request('http://sgi', { method: 'POST' }))).status === 403)
  check((await run({ mode: 'production' })).status === 503)
})
Deno.test('um único transporte nativo para confirmação, novo vínculo e recuperação', async () => {
  for (
    const [kind, path] of [['signup', 'resend'], ['magiclink', 'otp'], [
      'recovery',
      'recover',
    ]] as const
  ) {
    const { status, requests } = await run({
      purpose: kind === 'recovery' ? 'recover' : 'activate',
      native: kind,
    })
    check(status === 204)
    const sent = requests.filter((r) => !r.url.includes('/rpc/'))
    check(sent.length === 1)
    check(sent[0]?.url.endsWith('/auth/v1/' + path))
    check(sent[0]?.body.email === recipient)
    if (kind === 'magiclink') check(sent[0]?.body.create_user === false)
    if (kind === 'signup') check(sent[0]?.body.type === 'signup')
    check(requests.some((r) => r.body.outcome === 'accepted'))
  }
})
Deno.test('OTP administrativo usa caixa local ou API Brevo e finaliza a entrega uma única vez', async () => {
  for (const mode of ['local', 'development']) {
    const { status, requests } = await run({ mode, purpose: 'admin_login', native: null })
    check(status === 204)
    const sent = requests.filter((r) => !r.url.includes('/rpc/'))
    check(sent.length === 1)
    check(sent[0]!.url.includes(mode === 'local' ? 'supabase_inbucket_new-sgi' : 'api.brevo.com'))
    if (mode === 'development') {
      check(sent[0]!.body.templateId === 3)
      check(/^\d{6}$/.test(String((sent[0]!.body.params as { code: string }).code)))
      check(requests.some((r) => r.body.reference === 'recibo'))
    }
    const claim = requests.find((r) => r.url.endsWith('sgi_claim_auth_delivery'))
    check(typeof claim?.body.digest === 'string' && claim.body.digest.length === 64)
  }
})
Deno.test('a allowlist, falta de claim e falhas do provedor impedem disparos repetidos', async () => {
  for (const option of [{ allow: false }, { claim: false }]) {
    const { requests } = await run(option)
    check(requests.every((r) => r.url.includes('/rpc/')))
  }
  for (
    const [o, outcome] of [[{ fail: true }, 'uncertain'], [{ status: 503 }, 'uncertain'], [{
      status: 422,
    }, 'failed']] as const
  ) {
    const { requests } = await run(o)
    check(requests.some((r) => r.body.outcome === outcome))
    check(requests.filter((r) => r.url.endsWith('sgi_ack_auth_job')).length === 1)
  }
})
Deno.test('provisionamento concilia a identidade antes de criar e preserva a senha existente', async () => {
  for (const known of [false, true]) {
    const { requests, status } = await run({ kind: 'provision', known })
    check(status === 204)
    const admin = requests.filter((r) => r.url.endsWith('/admin/users'))
    check(admin.length === (known ? 0 : 1))
    if (!known) check(!('password' in admin[0]!.body) && admin[0]!.body.email_confirm === false)
    check(requests.some((r) => r.url.endsWith('sgi_finish_provision') && r.body.allowed))
  }
  const blocked = await run({ kind: 'provision', allow: false })
  check(!blocked.requests.some((r) => r.url.endsWith('/admin/users')))
})
