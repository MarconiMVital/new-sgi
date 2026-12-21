import { strict as assert } from 'node:assert'
import { allowanceNotifications } from '../allowance-notifications/handler.ts'

const key = 'k'.repeat(36)
const account = 'solicitante@sgi.example'
const headers = { 'x-sgi-job-secret': key }
const attempt = crypto.randomUUID()
const id = crypto.randomUUID()
const item = {
  attempt_id: attempt,
  delivery_id: id,
  email: account,
  decision: 'reject',
  event_kind: 'decision',
  beneficiary: 'Sofia',
  reason: 'Despesa já coberta <em viagem> & aprovada.',
  month: null,
  quantity: null,
}
async function run(
  job: Record<string, unknown>,
  overrides: Record<string, string> = {},
  code = 201,
) {
  const env = new Map(
    Object.entries({
      SGI_ENV: 'development',
      SGI_DEV_PROJECT_REF: 'voiwimgnyneiakdcksot',
      SUPABASE_URL: 'https://voiwimgnyneiakdcksot.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'fixture',
      SGI_JOB_SECRET: key,
      SGI_ALLOWED_RECIPIENTS: account,
      BREVO_NOTIFICATIONS_FROM: 'sgi@sgi.example',
      BREVO_API_KEY: 'fixture',
      ...overrides,
    }),
  )
  const calls: Record<string, unknown>[] = []
  const send: typeof fetch = async (url, options) => {
    const req = new Request(url, options)
    const body = await req.json()
    calls.push(body)
    if (req.url.endsWith('sgi_allowance_notice_templates')) {
      return Response.json([
        { event_kind: 'decision', template_id: 31, template_version: 'aviso.verba.v1' },
        { event_kind: 'summary', template_id: 32, template_version: 'aviso.resumo.v1' },
      ])
    }
    if (req.url.endsWith('sgi_claim_allowance_notice')) {
      return Response.json(body.mail_versions[String(job.event_kind)] ? [job] : [])
    }
    if (req.url.endsWith('sgi_finish_allowance_notice')) return new Response(null, { status: 204 })
    assert.equal(req.url, 'https://api.brevo.com/v3/smtp/email')
    return Response.json({ messageId: 'referencia de teste' }, { status: code })
  }
  const handler = allowanceNotifications(env, send)
  assert.equal((await handler(new Request('https://sgi.example', { method: 'POST' }))).status, 403)
  const response = await handler(new Request('https://sgi.example', { method: 'POST', headers }))
  return { calls, status: response.status }
}
Deno.test('decisões têm destino e versão próprios com motivo da reprovação em texto', async () => {
  for (const decision of ['approve', 'adjust', 'reject']) {
    const { calls, status } = await run({
      ...item,
      decision,
      reason: decision === 'reject' ? item.reason : null,
    })
    assert.equal(status, 204)
    assert.deepEqual(calls[1]?.mail_versions, {
      decision: 'aviso.verba.v1',
      summary: 'aviso.resumo.v1',
    })
    assert.equal(calls[2]?.templateId, 31)
    const params = calls[2]?.params as { title: string; message: string }
    assert.ok(params.title.startsWith('Verba '))
    assert.ok(params.message.includes('Sofia'))
    assert.equal(params.message.includes(item.reason), decision === 'reject')
    assert.deepEqual(calls[2]?.tags, ['sgi-' + id, 'tentativa-' + attempt])
    assert.equal(calls[3]?.outcome, 'accepted')
  }
})
Deno.test('o resumo inclui competência e quantidade de decisões sem listar pessoas', async () => {
  const { calls, status } = await run({
    ...item,
    event_kind: 'summary',
    decision: null,
    reason: null,
    beneficiary: null,
    month: '2026-01-01',
    quantity: 2,
  })
  assert.equal(status, 204)
  assert.equal(calls[2]?.templateId, 32)
  const params = calls[2]?.params as { message: string }
  assert.ok(params.message.includes('01/2026'))
  assert.ok(params.message.includes('decisão: 2'))
  assert.ok(!params.message.includes('Sofia'))
})
Deno.test('recusa, modelo incompleto e perda de resposta preservam desfechos distintos', async () => {
  assert.equal(
    (await run(item, { SGI_ALLOWED_RECIPIENTS: 'outro@sgi.example' })).calls.at(-1)?.reason_code,
    'recipient_denied',
  )
  assert.equal((await run(item, {}, 503)).calls.at(-1)?.outcome, 'uncertain')
  assert.equal((await run(item, { SGI_ALLOWANCE_DECISION_TEMPLATE_ID: '30' })).calls.length, 2)
  assert.equal((await run({ ...item, reason: null })).status, 503)
})
