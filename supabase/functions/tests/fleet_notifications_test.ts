import { strict as assert } from 'node:assert'
import { fleetNotifications } from '../fleet-notifications/handler.ts'

const secret = 's'.repeat(40)
const item = {
  email: 'titular@sgi.example',
  attempt_id: crypto.randomUUID(),
  delivery_id: crypto.randomUUID(),
}
const development = {
  SGI_ENV: 'development',
  SGI_DEV_PROJECT_REF: 'voiwimgnyneiakdcksot',
  SUPABASE_URL: 'https://voiwimgnyneiakdcksot.supabase.co',
  SGI_FLEET_TEMPLATE_ID: '42',
  SGI_FLEET_TEMPLATE_VERSION: 'aviso.frota.v3',
  BREVO_NOTIFICATIONS_FROM: 'avisos@sgi.example',
  BREVO_API_KEY: 'key',
}
interface Options {
  env?: Record<string, string>
  credential?: string
  method?: string
  empty?: boolean
  noAck?: boolean
  failFinish?: boolean
  status?: number
  network?: boolean
}
async function process(opts: Options = {}) {
  const env = new Map(Object.entries({
    SGI_JOB_SECRET: secret,
    SGI_ENV: 'local',
    SUPABASE_URL: 'http://kong:8000',
    SGI_ALLOWED_RECIPIENTS: item.email,
    SUPABASE_SERVICE_ROLE_KEY: 'service',
    ...opts.env,
  }))
  const operations: { url: string; value: Record<string, unknown> }[] = []
  const mock: typeof fetch = async (url, init) => {
    const request = new Request(url, init)
    const value = await request.json()
    operations.push({ url: request.url, value })
    if (request.url.endsWith('sgi_claim_fleet_notice')) {
      return Response.json(opts.empty ? [] : [item])
    }
    if (request.url.endsWith('sgi_finish_fleet_notice')) {
      return new Response(null, { status: opts.failFinish ? 500 : 204 })
    }
    if (opts.network) throw new Error('Teste sem resposta')
    return Response.json(
      opts.noAck
        ? {}
        : opts.status === 401
        ? { code: 'ip_denied' }
        : { ID: 'local-ref', messageId: 'dev-ref' },
      { status: opts.status ?? 201 },
    )
  }
  const res = await fleetNotifications(env, mock)(
    new Request('http://local', {
      method: opts.method ?? 'POST',
      headers: { 'x-sgi-job-secret': opts.credential ?? secret },
    }),
  )
  return { operations, status: res.status, last: operations.at(-1)?.value }
}

Deno.test('o consumidor de frota autentica o agendador e fixa o projeto Dev', async () => {
  for (
    const [opts, status] of [[{ method: 'GET' }, 405], [{ credential: 'errada' }, 403], [{
      env: { ...development, SUPABASE_URL: 'https://outside.example' },
    }, 503]] as const
  ) {
    const trial = await process(opts)
    assert.equal(trial.status, status)
    assert.equal(trial.operations.length, 0)
  }
})
Deno.test('a ausência de modelo mantém o app em operação e o e-mail sem reserva', async () => {
  const trial = await process({ env: { ...development, SGI_FLEET_TEMPLATE_ID: '' }, empty: true })
  assert.equal(trial.status, 204)
  assert.deepEqual(trial.operations.map((i) => i.value), [{ mail_version: null }])
})
Deno.test('o aviso de frota permite o endereço adicional exato só com base válida no Dev', async () => {
  const extra = {
    SGI_ALLOWED_RECIPIENTS: 'base@sgi.example',
    SGI_EXTRA_ALLOWED_RECIPIENTS: item.email,
  }
  const allowed = await process({ env: { ...development, ...extra } })
  assert.equal(allowed.last?.outcome, 'accepted')
  const local = await process({ env: extra })
  assert.equal(local.last?.reason_code, 'recipient_denied')
  const invalid = await process({
    env: { ...development, ...extra, SGI_ALLOWED_RECIPIENTS: '*@sgi.example' },
    empty: true,
  })
  assert.deepEqual(invalid.operations.map((i) => i.value), [{ mail_version: null }])
})
Deno.test('a versão Dev e a tentativa seguem até o modelo e o recibo sem dados do veículo', async () => {
  const trial = await process({ env: development })
  assert.deepEqual(trial.operations[0]?.value, { mail_version: 'aviso.frota.v3' })
  assert.equal(trial.operations[1]?.url, 'https://api.brevo.com/v3/smtp/email')
  assert.equal(trial.operations[1]?.value.templateId, 42)
  assert.deepEqual(trial.operations[1]?.value.tags, [
    'sgi-' + item.delivery_id,
    'tentativa-' + item.attempt_id,
  ])
  assert.deepEqual(trial.last, {
    attempt: item.attempt_id,
    outcome: 'accepted',
    reason_code: null,
    reference: 'dev-ref',
  })
  const local = await process()
  assert.match(local.operations[1]?.url ?? '', /supabase_inbucket_new-sgi/)
  assert.equal(local.last?.reference, 'local-ref')
})
Deno.test('a lista de destinos do Dev fecha o envio e o retorno incerto exige conciliação', async () => {
  const denied = await process({
    env: { ...development, SGI_ALLOWED_RECIPIENTS: 'outra@sgi.example' },
  })
  assert.equal(denied.operations.length, 2)
  assert.equal(denied.last?.reason_code, 'recipient_denied')
  for (
    const [opts, outcome, reason] of [
      [{ status: 401 }, 'failed', 'ip_denied'],
      [{ status: 400 }, 'failed', 'rejected'],
      [{ status: 429 }, 'retry', 'rate_limited'],
      [{ status: 500 }, 'uncertain', 'unknown_acceptance'],
      [{ network: true }, 'uncertain', 'unknown_acceptance'],
      [{ noAck: true }, 'uncertain', 'unknown_acceptance'],
    ] as const
  ) {
    const trial = await process({ env: development, ...opts })
    assert.equal(trial.last?.outcome, outcome)
    assert.equal(trial.last?.reason_code, reason)
    assert.equal(trial.last?.reference, null)
  }
  const interrupted = await process({ failFinish: true })
  assert.equal(interrupted.status, 503)
  assert.equal(interrupted.operations.length, 3)
})
