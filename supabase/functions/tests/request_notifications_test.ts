import { strict as assert } from 'node:assert'
import { requestNotifications } from '../request-notifications/handler.ts'

const events = {
  approved: ['aviso.aprovar.v1', 'Logística aprovada'],
  returned: ['aviso.corrigir.v1', 'Solicitação devolvida'],
  rejected: ['aviso.reprovar.v1', 'Solicitação reprovada'],
} as const

async function run(
  kind: keyof typeof events,
  overrides: Record<string, string> = {},
  unknown = false,
) {
  const secret = 's'.repeat(32)
  const env = new Map(Object.entries({
    SGI_ENV: 'development',
    SGI_DEV_PROJECT_REF: 'voiwimgnyneiakdcksot',
    SUPABASE_URL: 'https://voiwimgnyneiakdcksot.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'local-fixture',
    SGI_JOB_SECRET: secret,
    SGI_ALLOWED_RECIPIENTS: 'solicitante@sgi.example',
    BREVO_NOTIFICATIONS_FROM: 'teste@sgi.example',
    BREVO_API_KEY: 'teste',
    ['SGI_REQUEST_' + kind.toUpperCase() + '_TEMPLATE_ID']: '32',
    ['SGI_REQUEST_' + kind.toUpperCase() + '_TEMPLATE_VERSION']: events[kind][0],
    ...overrides,
  }))
  const calls: Record<string, unknown>[] = []
  const claimed = {
    attempt_id: crypto.randomUUID(),
    delivery_id: crypto.randomUUID(),
    event_kind: kind,
    email: 'solicitante@sgi.example',
  }
  const handler = requestNotifications(env, async (url, options) => {
    const req = new Request(url, options)
    const args = await req.json()
    calls.push(args)
    if (req.url.endsWith('sgi_claim_request_notice')) {
      return Response.json(args.mail_versions[kind] ? [claimed] : [])
    }
    if (req.url.endsWith('sgi_finish_request_notice')) return new Response(null, { status: 204 })
    assert.equal(req.url, 'https://api.brevo.com/v3/smtp/email')
    return unknown
      ? new Response(null, { status: 503 })
      : Response.json({ messageId: 'aceite controlado' })
  })
  const result = await handler(
    new Request('https://sgi.example', { method: 'POST', headers: { 'x-sgi-job-secret': secret } }),
  )
  assert.equal(result.status, 204)
  return { calls, claimed }
}

Deno.test('cada decisão reserva sua versão e envia o modelo do evento ao destino controlado', async () => {
  for (const kind of ['approved', 'returned', 'rejected'] as const) {
    const { calls, claimed } = await run(kind)
    assert.deepEqual(calls[0]?.mail_versions, {
      approved: null,
      returned: null,
      rejected: null,
      [kind]: events[kind][0],
    })
    assert.equal(calls[1]?.templateId, 32)
    assert.equal((calls[1]?.params as { title: string }).title, events[kind][1])
    assert.deepEqual(calls[1]?.tags, [
      'sgi-' + claimed.delivery_id,
      'tentativa-' + claimed.attempt_id,
    ])
    assert.equal(calls[2]?.outcome, 'accepted')
  }
})

Deno.test('modelo ausente preserva obrigação; endereço inelegível e aceite incerto têm estados distintos', async () => {
  assert.equal((await run('returned', { SGI_REQUEST_RETURNED_TEMPLATE_ID: '' })).calls.length, 1)
  assert.equal(
    (await run('approved', { SGI_ALLOWED_RECIPIENTS: 'outra@sgi.example' })).calls.at(-1)
      ?.reason_code,
    'recipient_denied',
  )
  assert.equal((await run('rejected', {}, true)).calls.at(-1)?.outcome, 'uncertain')
})
