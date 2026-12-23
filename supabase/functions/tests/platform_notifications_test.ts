import { platformWorker } from '../platform-notifications/handler.ts'

const job = 'c3f3fd46-418f-4866-97d9-94f75c9347d7'
const email = 'sintetico@sgi.example'
const secret = 's'.repeat(40)
const source = {
  kind: 'first_access',
  email,
  company_code: 'NOVA',
  level: null,
  percent: null,
  measured_at: null,
}
function check(value: unknown) {
  if (!value) throw new Error('Contrato de notificação divergente')
}

interface Scenario {
  mode?: string
  claim?: Record<string, unknown> | null
  allowed?: boolean
  ack?: Record<string, unknown>
  status?: number
  code?: string
  error?: boolean
  providerMessage?: string
  extra?: Record<string, string>
}
async function run(opts: Scenario = {}) {
  const env: Record<string, string> = {
    SGI_JOB_SECRET: secret,
    SGI_ENV: opts.mode ?? 'local',
    SUPABASE_URL: opts.mode === 'development'
      ? 'https://voiwimgnyneiakdcksot.supabase.co'
      : 'http://kong:8000',
    SGI_DEV_PROJECT_REF: 'voiwimgnyneiakdcksot',
    SUPABASE_SERVICE_ROLE_KEY: 'teste',
    SGI_ALLOWED_RECIPIENTS: opts.allowed === false ? '' : email,
    SGI_APP_ORIGIN: 'http://localhost:3107',
    BREVO_ACCESS_FROM: 'acesso@sgi.example',
    BREVO_NOTIFICATIONS_FROM: 'avisos@sgi.example',
    BREVO_API_KEY: 'sintética',
    ...opts.extra,
  }
  const calls: string[] = [],
    saved: Record<string, unknown>[] = [],
    letters: Record<string, unknown>[] = []
  const send: typeof fetch = async (u, init) => {
    const r = new Request(u, init), payload = await r.json()
    calls.push(r.url)
    if (r.url.endsWith('sgi_read_platform_jobs')) return Response.json([{ job, message: 1 }])
    if (r.url.endsWith('sgi_claim_platform_delivery')) {
      return Response.json(opts.claim === null ? [] : [opts.claim ?? source])
    }
    if (r.url.endsWith('sgi_finish_platform_delivery_v2')) {
      saved.push(payload)
      return Response.json(null)
    }
    if (r.url.endsWith('sgi_ack_platform_job')) return Response.json(true)
    letters.push(payload)
    if (opts.error) throw new Error('Falha sintética')
    return Response.json(
      opts.providerMessage
        ? { message: opts.providerMessage }
        : opts.ack ?? (opts.mode === 'development'
          ? { messageId: 'aceite-sintético' }
          : { ID: 'aceite-sintético' }),
      { status: opts.status ?? 201 },
    )
  }
  const response = await platformWorker({ get: (k) => env[k] }, send)(
    new Request('http://local', {
      method: 'POST',
      headers: { 'x-sgi-job-secret': opts.code ?? secret },
    }),
  )
  return { calls, saved, letters, status: response.status }
}

Deno.test('o convite local só vai ao capturador e permite ao titular iniciar sua tentativa', async () => {
  const r = await run()
  check(r.status === 204 && r.calls.includes('http://supabase_inbucket_new-sgi:8025/api/v1/send'))
  check(
    JSON.stringify(r.letters).includes('http://localhost:3107/activate') &&
      JSON.stringify(r.letters).includes('NOVA'),
  )
  check(r.saved[0]?.outcome === 'accepted' && r.saved[0]?.reference === 'aceite-sintético')
})
Deno.test('alertas hospedados identificam o recurso, o percentual e a gravidade', async () => {
  for (const level of ['warning', 'critical']) {
    const claim = {
      kind: 'capacity',
      email,
      company_code: null,
      level,
      percent: 95,
      measured_at: '2026-12-20T15:00:00+00:00',
    }
    const r = await run({ mode: 'development', claim })
    check(r.calls.includes('https://api.brevo.com/v3/smtp/email'))
    check(r.letters[0]?.templateId === 12 && !('textContent' in r.letters[0]))
    check(
      JSON.stringify(r.letters).includes('95%') &&
        JSON.stringify(r.letters).includes('armazenamento compartilhado'),
    )
    check(JSON.stringify(r.letters).includes(level === 'critical' ? 'Crítico' : 'Atenção'))
  }
})
Deno.test('instrução hospedada usa o modelo Brevo existente e o código da empresa', async () => {
  const r = await run({ mode: 'development' })
  check(r.letters[0]?.templateId === 12)
  check(
    JSON.stringify(r.letters[0]?.params).includes(
      'https://new-sgi-git-develop-osiris-7bfb.vercel.app/activate',
    ),
  )
  check(!JSON.stringify(r.letters[0]?.params).includes('localhost'))
  check(JSON.stringify(r.letters[0]?.params).includes('NOVA'))
})
Deno.test('somente instruções de primeiro acesso usam os destinatários adicionais do Dev', async () => {
  const extra = { SGI_ALLOWED_RECIPIENTS: 'base@sgi.example', SGI_EXTRA_ALLOWED_RECIPIENTS: email }
  const invite = await run({ mode: 'development', extra })
  check(invite.letters.length === 1 && invite.saved[0]?.outcome === 'accepted')
  const capacity = await run({
    mode: 'development',
    extra,
    claim: {
      kind: 'capacity',
      email,
      company_code: null,
      level: 'warning',
      percent: 95,
      measured_at: '2026-12-20T15:00:00+00:00',
    },
  })
  check(capacity.letters.length === 0 && capacity.saved[0]?.reason === 'recipient_denied')
})
Deno.test('nega chamadas e ambientes incompatíveis antes de acessar a fila', async () => {
  const h = platformWorker({ get: () => undefined })
  check((await h(new Request('http://local'))).status === 405)
  const invalidCases: Scenario[] = [{ code: 'inválido' }, { mode: 'production' }, {
    mode: 'development',
    extra: { SGI_DEV_PROJECT_REF: 'errado' },
  }, { extra: { SUPABASE_URL: 'https://example.org' } }]
  for (const opts of invalidCases) {
    const r = await run(opts)
    check(r.status !== 204 && r.calls.length === 0)
  }
})
Deno.test('diagnostica recusa do provedor com status e categoria fechada', async () => {
  const entries: unknown[][] = []
  const previous = console.warn
  try {
    console.warn = (...args: unknown[]) => entries.push(args)
    for (
      const [message, category] of [
        ['Using an unrecognised IP address 192.0.2.10', 'ip_denied'],
        ['Unexpected reason including a private address', 'rejected'],
      ] as const
    ) {
      const r = await run({ mode: 'development', status: 401, providerMessage: message })
      check(
        r.saved[0]?.outcome === 'failed' && r.saved[0]?.reason === category &&
          !JSON.stringify(r.saved).includes(message),
      )
      check(
        JSON.stringify(entries.pop()) ===
          JSON.stringify(['sgi.platform.delivery.provider', 401, category]),
      )
    }
  } finally {
    console.warn = previous
  }
})
Deno.test('registra o resultado sem redirecionar destinatários nem repetir aceite incerto', async () => {
  for (
    const [options, outcome] of [
      [{ status: 429 }, 'retry'],
      [{ status: 403 }, 'failed'],
      [{ status: 504 }, 'uncertain'],
      [{ error: true }, 'uncertain'],
      [{ allowed: false }, 'failed'],
    ] as const
  ) {
    const r = await run(options)
    check(r.saved[0]?.outcome === outcome)
  }
  check((await run({ allowed: false })).letters.length === 0)
  check((await run({ claim: null })).saved.length === 0)
  check((await run({ claim: { ...source, url: 'interna' } })).status === 503)
})

Deno.test('aceite HTTPS exige referência do provedor e o worker não reenvia ao perder a resposta', async () => {
  for (const ack of [{}, { messageId: '' }, { ID: 'apenas-local' }]) {
    const r = await run({ mode: 'development', ack })
    check(
      r.saved[0]?.outcome === 'uncertain' && r.saved[0]?.reason === 'unknown_acceptance' &&
        r.letters.length === 1,
    )
  }
})
