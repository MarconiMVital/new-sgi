import { strict as assert } from 'node:assert'
import { requestNotifications } from '../request-notifications/handler.ts'

const events = {
  direct_created: ['aviso.material.v1', 'Envio de materiais'],
  approved: ['aviso.aprovar.v1', 'Logística aprovada'],
  returned: ['aviso.corrigir.v1', 'Solicitação devolvida'],
  rejected: ['aviso.reprovar.v1', 'Solicitação reprovada'],
} as const

async function run(
  kind: keyof typeof events,
  overrides: Record<string, string> = {},
  unknown = false,
  templates: { event_kind: keyof typeof events; template_id: number; template_version: string }[] =
    [],
  missingPair = false,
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
  if (missingPair) {
    env.delete('SGI_REQUEST_' + kind.toUpperCase() + '_TEMPLATE_ID')
    env.delete('SGI_REQUEST_' + kind.toUpperCase() + '_TEMPLATE_VERSION')
  }
  const calls: Record<string, unknown>[] = []
  let templateQueries = 0
  const claimed = {
    attempt_id: crypto.randomUUID(),
    delivery_id: crypto.randomUUID(),
    event_kind: kind,
    creator_name: kind === 'direct_created' ? 'Pessoa Gestora' : null,
    email: 'solicitante@sgi.example',
  }
  const handler = requestNotifications(env, async (url, options) => {
    const req = new Request(url, options)
    const args = await req.json()
    if (req.url.endsWith('sgi_request_notice_templates_v2')) {
      templateQueries++
      assert.deepEqual(args, {})
      return Response.json(templates)
    }
    calls.push(args)
    if (req.url.endsWith('sgi_claim_request_notice_v2')) {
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
  return { calls, claimed, templateQueries }
}

Deno.test('cada decisão reserva sua versão e envia o modelo do evento ao destino controlado', async () => {
  for (const kind of ['approved', 'returned', 'rejected', 'direct_created'] as const) {
    const { calls, claimed } = await run(kind)
    assert.deepEqual(calls[0]?.mail_versions, {
      direct_created: null,
      approved: null,
      returned: null,
      rejected: null,
      [kind]: events[kind][0],
    })
    if (kind === 'direct_created') {
      assert.match((calls[1]?.params as { message: string }).message, /Gestor Geral Pessoa Gestora/)
    }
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

Deno.test('na ausência do par na Edge, a reserva usa o modelo da decisão configurado no projeto', async () => {
  const project = [{
    event_kind: 'returned' as const,
    template_id: 45,
    template_version: 'aviso.corrigir.v4',
  }]
  const { calls, templateQueries } = await run('returned', {}, false, project, true)
  assert.equal(templateQueries, 1)
  assert.equal((calls[0]?.mail_versions as Record<string, string>).returned, 'aviso.corrigir.v4')
  assert.equal(calls[1]?.templateId, 45)
  assert.equal(calls[2]?.outcome, 'accepted')
  const blocked = await run(
    'returned',
    { SGI_ALLOWED_RECIPIENTS: '*@sgi.example' },
    false,
    project,
    true,
  )
  assert.equal(blocked.calls.length, 1)
  const denied = await run(
    'returned',
    { SGI_ALLOWED_RECIPIENTS: 'outra@sgi.example' },
    false,
    project,
    true,
  )
  assert.equal(denied.calls.at(-1)?.reason_code, 'recipient_denied')
  const wrong = await run('returned', {}, false, [{
    ...project[0]!,
    template_version: 'aviso.reprovar.v1',
  }], true)
  assert.equal(wrong.calls.length, 1)
})
Deno.test('pares existentes na Edge prevalecem e configuração parcial não mistura ID e versão', async () => {
  const project = [{
    event_kind: 'returned' as const,
    template_id: 45,
    template_version: 'aviso.corrigir.v4',
  }]
  const full = await run(
    'returned',
    {
      SGI_REQUEST_APPROVED_TEMPLATE_ID: '35',
      SGI_REQUEST_APPROVED_TEMPLATE_VERSION: 'aviso.aprovar.v1',
      SGI_REQUEST_DIRECT_CREATED_TEMPLATE_ID: '37',
      SGI_REQUEST_DIRECT_CREATED_TEMPLATE_VERSION: 'aviso.material.v1',
      SGI_REQUEST_REJECTED_TEMPLATE_ID: '36',
      SGI_REQUEST_REJECTED_TEMPLATE_VERSION: 'aviso.reprovar.v1',
    },
    false,
    project,
  )
  assert.equal(full.templateQueries, 0)
  assert.equal(full.calls[1]?.templateId, 32)
  const partial = await run(
    'returned',
    { SGI_REQUEST_RETURNED_TEMPLATE_VERSION: '' },
    false,
    project,
  )
  assert.equal(partial.calls.length, 1)
  assert.equal((partial.calls[0]?.mail_versions as Record<string, string | null>).returned, null)
})
