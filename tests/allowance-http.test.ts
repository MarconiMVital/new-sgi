import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as routes from '@/app/api/v1/allowances/[[...path]]/route'
import { allowanceDecision, allowanceDetail, allowanceSupplement } from '@/lib/allowances/contracts'
import { AccessError } from '@/lib/auth/contracts'

const { rows, read } = vi.hoisted(() => ({ rows: vi.fn(), read: vi.fn() }))
vi.mock('@/lib/auth/database', () => ({ db: { rows } }))
vi.mock('@/lib/auth/sessions', () => ({ makeSessions: () => ({ read }) }))
const origin = 'http://127.0.0.1:3107'
const id = randomUUID(),
  context = randomUUID(),
  key = randomUUID()
const actor = {
  sid: randomUUID(),
  subject: randomUUID(),
  view: { org_id: randomUUID(), context, role: 'member' },
}
const item = {
  id,
  request_id: randomUUID(),
  employee_name: 'Pessoa',
  unit_name: 'Filial',
  logistics_approved_at: '2026-01-01T02:59:59Z',
  departure_date: '2026-01-30',
  reviewed_cents: '10000',
}
const detail = {
  ...item,
  revision: 1,
  projects: ['P-001'],
  requested_cents: '12000',
  finance_state: 'awaiting_finance',
  settlement_state: 'not_required',
  reason: null,
  final_cents: null,
  total_cents: null,
  decided_by_name: null,
  decided_at: null,
  supplements: [],
}
const list = {
  items: [item, { ...item, id: randomUUID() }],
  counts: { awaiting_finance: 2, pending_settlement: 0, rejected: 0, none: 0 },
  total: 2,
  pending_cents: '20000',
}
let result: unknown
async function call(
  suffix: string,
  method: keyof typeof methods = 'GET',
  body?: object,
  headers: Record<string, string> = {},
) {
  const req = new NextRequest(origin + '/api/v1/allowances' + suffix, {
    method,
    headers: {
      origin,
      host: '127.0.0.1:3107',
      cookie: 'sgi_session=' + 'a'.repeat(43),
      'x-sgi-context': context,
      'idempotency-key': key,
      'content-type': 'application/json',
      ...headers,
    },
    body: body && JSON.stringify(body),
  })
  return methods[method](req, {
    params: Promise.resolve({ path: req.nextUrl.pathname.split('/').slice(4).filter(Boolean) }),
  })
}
const methods = {
  GET: routes.GET,
  POST: routes.POST,
  HEAD: routes.HEAD,
  OPTIONS: routes.OPTIONS,
  PUT: routes.PUT,
  DELETE: routes.DELETE,
  PATCH: routes.PATCH,
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('SGI_APP_ORIGIN', origin)
  vi.stubEnv('SGI_OTP_PEPPER', 'a'.repeat(64))
  read.mockResolvedValue(actor)
  result = detail
  rows.mockImplementation(async (sql: string) =>
    sql.includes('auth_limits') ? [{ count: 1, wait: 1 }] : [{ result }],
  )
})
afterEach(() => vi.unstubAllEnvs())
test('aplica contratos estritos e transporta centavos exatos em cada comando', async () => {
  for (const [op, endpoint, body] of [
    ['decide', 'decisions', { revision: 1, decision: 'approve' }],
    [
      'decide',
      'decisions',
      { revision: 1, decision: 'adjust', final_cents: '8500', reason: 'Período' },
    ],
    ['decide', 'decisions', { revision: 1, decision: 'reject', reason: 'Cobertura existente' }],
    ['supplement', 'supplements', { revision: 2, amount_cents: '1000' }],
  ] as const) {
    const res = await call('/' + id + '/' + endpoint, 'POST', body)
    expect(res.status).toBe(200)
    expect(rows.mock.lastCall?.[1]).toEqual([
      actor.sid,
      actor.subject,
      'allowances.' + op,
      id,
      JSON.stringify(body),
      key,
    ])
  }
  for (const body of [
    { decision: 'adjust', final_cents: '0', reason: 'x' },
    { decision: 'adjust', final_cents: '10', reason: ' ' },
    { decision: 'reject', reason: ' ' },
    { decision: 'approve', final_cents: '1000' },
    { decision: 'reject', reason: 'x', org_id: id },
  ])
    expect(allowanceDecision.safeParse({ revision: 1, ...body }).success).toBe(false)
  for (const amount_cents of ['0', '-1', '1.5', '9223372036854775808', 10])
    expect(allowanceSupplement.safeParse({ revision: 1, amount_cents }).success).toBe(false)
  expect(
    allowanceSupplement.parse({ revision: 1, amount_cents: '9223372036854775807' }).amount_cents,
  ).toBe('9223372036854775807')
})
test('lista, contagens e cursor vinculados à sessão e à categoria', async () => {
  result = list
  const first = await call('?limit=1')
  expect(first.status).toBe(200)
  expect(first.headers.get('cache-control')).toBe('private, no-store')
  const { data, meta } = await first.json()
  expect(data).toEqual([item])
  expect(meta.counts).toEqual(list.counts)
  const link = '?limit=1&cursor=' + meta.next_cursor
  result = { ...list, items: [] }
  expect((await call(link)).status).toBe(200)
  expect(JSON.parse(rows.mock.lastCall?.[1][4])).toMatchObject({
    after: id,
    category: 'awaiting_finance',
    limit: 2,
  })
  expect((await call(link + '&category=rejected')).status).toBe(400)
  read.mockResolvedValue({ ...actor, view: { ...actor.view, context: randomUUID() } })
  expect((await call(link)).status).toBe(400)
  for (const bad of ['?cursor=invalido', '?org_id=x', '?category=none&category=none'])
    expect((await call(bad)).status).toBe(400)
  for (const broken of [
    { ...list, total: 0 },
    { ...list, items: [{}] },
    { ...list, items: [{ ...item, logistics_approved_at: '2026-01-01' }] },
    { ...list, counts: { ...list.counts, awaiting_finance: 3 } },
  ]) {
    result = broken
    expect((await call('')).status).toBe(503)
  }
})
test('detalhe e erros da API preservam limites de acesso e falham fechados', async () => {
  const path = '/' + id
  expect((await (await call(path)).json()).data).toEqual(detail)
  result = { ...detail, id: randomUUID() }
  expect((await call(path)).status).toBe(503)
  expect((await call(path + '?unknown=1')).status).toBe(400)
  expect((await call('/invalid')).status).toBe(404)
  expect((await call(path + '/another')).status).toBe(404)
  expect((await call('', 'OPTIONS')).status).toBe(204)
  expect((await call(path, 'DELETE')).status).toBe(405)
  expect((await call('', 'GET', undefined, { cookie: '' })).status).toBe(401)
  const write = path + '/decisions',
    body = { decision: 'approve', revision: 1 }
  expect((await call(write, 'POST', body, { origin: 'https://outra.invalid' })).status).toBe(403)
  expect((await call(write, 'POST', body, { 'x-sgi-context': '' })).status).toBe(422)
  expect((await call(write, 'POST', body, { 'idempotency-key': 'inválida' })).status).toBe(422)
  expect((await call(write, 'POST', { ...body, actor_id: id })).status).toBe(400)
  read.mockResolvedValue({ ...actor, view: { ...actor.view, role: 'platform' } })
  expect((await call('')).status).toBe(403)
  read.mockRejectedValue(new AccessError('RATE_LIMITED', 5))
  expect((await call(path)).headers.get('Retry-After')).toBe('5')
})

test('a resposta separa autorização original, soma dos complementos, reprovação e ausência de decisão', () => {
  const approved = {
    ...detail,
    finance_state: 'approved',
    settlement_state: 'pending',
    decided_at: '2026-12-21T10:00:00Z',
    decided_by_name: 'Avaliador',
    final_cents: '10000',
    total_cents: '11000',
    supplements: [
      { amount_cents: '1000', authorized_at: '2026-12-21T10:05:00Z', author_name: 'Avaliador' },
    ],
  }
  expect(allowanceDetail.safeParse(approved).success).toBe(true)
  expect(
    allowanceDetail.safeParse({
      ...approved,
      finance_state: 'adjusted',
      final_cents: '8500',
      total_cents: '9500',
      reason: 'Ajuste',
    }).success,
  ).toBe(true)
  expect(
    allowanceDetail.safeParse({
      ...detail,
      finance_state: 'rejected',
      decided_at: approved.decided_at,
      decided_by_name: 'Avaliador',
      reason: 'Cobertura',
    }).success,
  ).toBe(true)
  for (const patch of [
    { total_cents: '12000' },
    { finance_state: 'rejected' },
    { final_cents: null },
    { final_cents: '8000' },
    { decided_at: null },
    { decided_by_name: null },
    { settlement_state: 'not_required' },
    { finance_state: 'adjusted' },
  ])
    expect(allowanceDetail.safeParse({ ...approved, ...patch }).success).toBe(false)
})
test('apenas a versão de prestação entrega a quinta categoria e grava nas verbas registradas', async () => {
  const current = { 'X-SGI-Allowance-View': '2' }
  result = { ...list, total: 1, items: [item], counts: { ...list.counts, recorded_settlement: 1 } }
  expect((await call('?category=recorded_settlement', 'GET', undefined, current)).status).toBe(200)
  expect(rows.mock.lastCall?.[0]).toContain('sgi.allowance_command_v2')
  expect((await call('?category=recorded_settlement')).status).toBe(422)
  expect((await call('')).status).toBe(503)
  result = {
    ...detail,
    finance_state: 'approved',
    settlement_state: 'recorded',
    final_cents: '10000',
    total_cents: '10000',
    decided_at: '2026-02-02T15:00:00Z',
    decided_by_name: 'Avaliadora',
  }
  expect((await call('/' + id, 'GET', undefined, current)).status).toBe(200)
  expect((await call('/' + id)).status).toBe(503)
  const body = { revision: 2, amount_cents: '1000' }
  expect((await call('/' + id + '/supplements', 'POST', body, current)).status).toBe(200)
  expect(rows.mock.lastCall?.[0]).toContain('sgi.allowance_command_v2')
  expect(rows.mock.lastCall?.[1][2]).toBe('allowances.supplement')
})
