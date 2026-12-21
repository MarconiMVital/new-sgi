import { authCodeWorker } from '../auth-code/handler.ts'
const job = 'f7e88aab-1b91-46bc-85d8-de736886ca35'
const secret = 's'.repeat(40), recipient = 'sintetico@sgi.example'
function check(condition: unknown) {
  if (!condition) throw new Error('Contrato do worker divergente')
}
interface Options {
  mode?: string
  native?: string | null
  kind?: string
  known?: boolean
  allow?: boolean
  syncFailed?: boolean
  claim?: boolean
  status?: number
  fail?: boolean
  env?: Record<string, string>
}
async function run(o: Options = {}) {
  const mode = o.mode ?? 'local', requests: { url: string; body: Record<string, unknown> }[] = []
  const conf: Record<string, string> = {
    SGI_ENV: mode,
    SGI_JOB_SECRET: secret,
    SUPABASE_SERVICE_ROLE_KEY: 'serviço',
    SUPABASE_URL: mode === 'development'
      ? 'https://voiwimgnyneiakdcksot.supabase.co'
      : 'http://kong:8000',
    SGI_DEV_PROJECT_REF: 'voiwimgnyneiakdcksot',
    SUPABASE_ANON_KEY: 'pública',
    SGI_ALLOWED_RECIPIENTS: o.allow === false ? '' : recipient,
    ...o.env,
  }
  const send: typeof fetch = async (url, init) => {
    const r = new Request(url, init), body = await r.json() as Record<string, unknown>
    requests.push({ url: r.url, body })
    if (r.url.endsWith('sgi_sync_account_recipients') && o.syncFailed) {
      return new Response(null, { status: 503 })
    }
    if (r.url.endsWith('sgi_read_auth_jobs')) {
      return Response.json([{ job, message: 1, kind: o.kind ?? 'code' }])
    }
    if (r.url.endsWith('sgi_claim_auth_delivery')) {
      return Response.json(
        o.claim === false ? [] : [{
          email: recipient,
          native_kind: o.native === undefined ? 'signup' : o.native,
        }],
      )
    }
    if (r.url.endsWith('sgi_begin_provision')) {
      return Response.json(o.claim === false ? [] : [{ email: recipient, known: o.known ?? false }])
    }
    if (r.url.endsWith('sgi_change_destination')) {
      return Response.json([{ email: recipient, known: true }])
    }
    if (r.url.endsWith('sgi_claim_change_code')) {
      return Response.json([{ email: recipient, subject: job, native_kind: 'magiclink' }])
    }
    if (r.url.endsWith('/admin/generate_link')) {
      return Response.json({
        id: job,
        email: recipient,
        verification_type: 'magiclink',
        hashed_token: 'sintético',
        email_otp: '000019',
      })
    }
    if (r.url === 'https://api.brevo.com/v3/smtp/email') {
      return Response.json({ messageId: 'aceite-sintético' }, { status: 201 })
    }
    if (r.url.includes('/rpc/')) return Response.json(true)
    if (o.fail) throw new Error('Tempo esgotado')
    return Response.json({}, { status: o.status ?? 200 })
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
    const { status, requests } = await run({ native: kind })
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
Deno.test('o código de acesso usa exclusivamente o Auth do projeto nos dois ambientes', async () => {
  for (const mode of ['local', 'development']) {
    const { status, requests } = await run({ mode, native: 'magiclink' })
    check(status === 204)
    const sent = requests.filter((r) => !r.url.includes('/rpc/'))
    check(sent.length === 1)
    const base = mode === 'local' ? 'http://kong:8000' : 'https://voiwimgnyneiakdcksot.supabase.co'
    check(sent[0]!.url === base + '/auth/v1/otp')
    check(sent[0]!.body.create_user === false)
    check(
      requests.filter((r) => r.body.outcome === 'accepted' && r.body.reference === null).length ===
        1,
    )
    const claim = requests.find((r) => r.url.endsWith('sgi_claim_auth_delivery'))
    check(claim?.body.job === job && Object.keys(claim.body).length === 1)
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

Deno.test('o tick publica somente resumos dos destinatários e preserva o SMTP quando a projeção falha', async () => {
  const { requests, status } = await run({ syncFailed: true })
  check(status === 503)
  const digest = requests.find((r) => r.url.endsWith('sgi_sync_account_recipients'))?.body
    .recipient_digests
  check(Array.isArray(digest) && digest.length === 1 && /^[a-f0-9]{64}$/.test(digest[0]))
  check(requests.some((r) => r.url.endsWith('sgi_ack_auth_job')))
  const empty = await run({ allow: false })
  check(
    empty.requests.find((r) => r.url.endsWith('sgi_sync_account_recipients'))?.body
      .recipient_digests === null,
  )
})

Deno.test('a conta adicional no Dev entra na projeção, no provisionamento e no envio nativo', async () => {
  const env = {
    SGI_ALLOWED_RECIPIENTS: 'base@sgi.example',
    SGI_EXTRA_ALLOWED_RECIPIENTS: recipient,
  }
  const provision = await run({ mode: 'development', kind: 'provision', env })
  check(
    provision.requests.some((r) => r.url.endsWith('/admin/users') && r.body.email === recipient),
  )
  const synced = provision.requests.find((r) => r.url.endsWith('sgi_sync_account_recipients'))
  const digests = synced?.body.recipient_digests
  check(
    Array.isArray(digests) && digests.length === 2 &&
      digests.every((d) => /^[a-f0-9]{64}$/.test(d)),
  )
  for (
    const [native, endpoint] of [['signup', 'resend'], ['magiclink', 'otp'], [
      'recovery',
      'recover',
    ]] as const
  ) {
    const sent = await run({ mode: 'development', native, env })
    check(
      sent.requests.some((r) =>
        r.url.endsWith('/auth/v1/' + endpoint) && r.body.email === recipient
      ),
    )
  }
  const invalid = await run({ mode: 'development', env: { ...env, SGI_ALLOWED_RECIPIENTS: '' } })
  check(invalid.requests.every((r) => r.url.includes('/rpc/')))
  check(
    invalid.requests.find((r) => r.url.endsWith('sgi_sync_account_recipients'))?.body
      .recipient_digests === null,
  )
})

Deno.test('a troca de login no Dev confirma o mesmo alias exato admitido na reserva', async () => {
  const env = {
    SGI_ALLOWED_RECIPIENTS: 'base@sgi.example',
    SGI_EXTRA_ALLOWED_RECIPIENTS: recipient,
    BREVO_ACCESS_FROM: 'acesso@sgi.example',
    BREVO_API_KEY: 'sintética',
  }
  for (const allowed of [true, false]) {
    const result = await run({
      mode: 'development',
      kind: 'change_login',
      env: { ...env, SGI_EXTRA_ALLOWED_RECIPIENTS: allowed ? recipient : 'outra@sgi.example' },
    })
    check(result.status === 204)
    const mails = result.requests.filter((r) => r.url === 'https://api.brevo.com/v3/smtp/email')
    check(mails.length === (allowed ? 1 : 0))
    if (allowed) {
      check(JSON.stringify(mails[0]?.body.to) === JSON.stringify([{ email: recipient }]))
      check(result.requests.some((r) => r.url.endsWith('sgi_prepare_change_mail')))
    }
    const settled = result.requests.find((r) => r.url.endsWith('sgi_finish_change_mail'))
    check(settled?.body.outcome === (allowed ? 'accepted' : 'failed'))
  }
})
