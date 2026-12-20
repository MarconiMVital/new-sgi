import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { beforeEach, afterEach, test, expect, vi } from 'vitest'
import * as route from '@/app/api/v1/accounts/[[...path]]/route'
import { AccessError } from '@/lib/auth/contracts'

const { rows, read } = vi.hoisted(() => ({ rows: vi.fn(), read: vi.fn() }))
vi.mock('@/lib/auth/database', () => ({ db: { rows } }))
vi.mock('@/lib/auth/sessions', () => ({ makeSessions: () => ({ read }) }))
const origin = 'http://127.0.0.1:3107',
  id = randomUUID(),
  key = randomUUID()
const session = {
  sid: randomUUID(),
  subject: randomUUID(),
  view: { role: 'admin', org_id: randomUUID(), context: randomUUID() },
}
const item = {
  id,
  employee_id: randomUUID(),
  full_name: 'Pessoa',
  unit_id: randomUUID(),
  unit_name: 'Matriz',
  email: 'teste@sgi.example',
  state: 'active',
  login_enabled: true,
  revision: 1,
  groups: [],
  missing_report_read: true,
  identity_change: null,
}
let result: unknown
function request(
  path = '',
  method: keyof typeof route = 'GET',
  body?: unknown,
  overrides: Record<string, string> = {},
) {
  const url = new URL('/api/v1/accounts' + path, origin)
  if (method === 'dynamic') throw Error()
  const headers = new Headers({
    host: url.host,
    origin,
    cookie: 'sgi_session=' + 'a'.repeat(43),
    'x-sgi-context': session.view.context,
    'content-type': 'application/json',
    'idempotency-key': key,
    ...overrides,
  })
  if (headers.get('idempotency-key') === '') headers.delete('idempotency-key')
  const parts = url.pathname.slice('/api/v1/accounts'.length).split('/').filter(Boolean)
  return route[method](
    new NextRequest(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve(parts.length ? { path: parts } : {}) },
  )
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('SGI_APP_ORIGIN', origin)
  vi.stubEnv('SGI_OTP_PEPPER', '1'.repeat(64))
  read.mockResolvedValue(session)
  rows.mockImplementation(async (sql: string) =>
    sql.includes('sgi.auth_limits') ? [{ count: 1, wait: 1 }] : [{ result }],
  )
})
afterEach(() => vi.unstubAllEnvs())
test('lista contas com cursor vinculado à consulta e à sessão', async () => {
  result = [item, { ...item, id: randomUUID() }]
  const page = await request('?limit=1')
  expect(page.status).toBe(200)
  const data = await page.json()
  expect(data.data).toEqual([item])
  const cursor = data.meta.next_cursor
  result = []
  expect((await request('?limit=1&cursor=' + cursor)).status).toBe(200)
  expect((await request('?q=outro&limit=1&cursor=' + cursor)).status).toBe(400)
  expect((await request('?q=a&q=b')).status).toBe(400)
  expect((await request('?cursor=x.extra.signature')).status).toBe(400)
  result = [{ subject: id }]
  expect((await request()).status).toBe(503)
})
test('busca detalhe, opções e andamento com a sessão do Admin', async () => {
  for (const [path, expected] of [
    ['/' + id, item],
    ['/options', { groups: [], units: [] }],
    ['/provision-status?employee_id=' + id, { state: 'none', account_id: null }],
  ] as const) {
    result = expected
    const r = await request(path)
    expect(r.status).toBe(200)
    expect(r.headers.get('cache-control')).toBe('private, no-store')
    expect((await r.json()).data).toEqual(expected)
  }
  result = { ...item, id: randomUUID() }
  expect((await request('/' + id)).status).toBe(503)
})
test('preserva o POST existente e encaminha atualização e solicitação de troca com revisão', async () => {
  result = { kind: 'pending' }
  const created = await request(
    '',
    'POST',
    { employee_id: id, email: 'A@sgi.example' },
    { 'idempotency-key': '' },
  )
  expect(created.status).toBe(202)
  expect(await created.json()).toEqual(result)
  result = { id, revision: 2, login_enabled: false, state: 'inactive' }
  expect((await request('/' + id, 'PATCH', { revision: 1, login_enabled: false })).status).toBe(200)
  result = { state: 'pending_verification', revision: 2, target_masked: 'a***@sgi.example' }
  const changed = await request('/' + id + '/identity-changes', 'POST', {
    revision: 1,
    email: 'novo@sgi.example',
  })
  expect(changed.status).toBe(202)
  expect((await changed.json()).data).toEqual(result)
  expect(rows.mock.lastCall?.[0]).toContain('account_delivery_command')
  result = { ...(result as object), challenge_id: 'privado' }
  expect(
    (
      await request('/' + id + '/identity-changes', 'POST', {
        revision: 1,
        email: 'novo@sgi.example',
      })
    ).status,
  ).toBe(503)
})
test('recusa origem, tenant de entrada, papel e referência fora do escopo', async () => {
  const input = { employee_id: id, email: 'teste@sgi.example' }
  expect((await request('', 'POST', input, { origin: 'https://externo.example' })).status).toBe(403)
  expect((await request('', 'POST', input, { host: 'externo.example' })).status).toBe(403)
  expect((await request('', 'POST', { ...input, org_id: id })).status).toBe(400)
  expect((await request('', 'POST', { ...input, email: 'inválido' })).status).toBe(422)
  expect((await request('', 'POST', input, { cookie: '' })).status).toBe(401)
  read.mockResolvedValueOnce({ ...session, view: { ...session.view, role: 'member' } })
  expect((await request()).status).toBe(403)
  read.mockRejectedValueOnce(new AccessError('RATE_LIMITED', 60))
  expect((await request()).headers.get('retry-after')).toBe('60')
  rows
    .mockImplementationOnce(() => [{ count: 1, wait: 1 }])
    .mockRejectedValueOnce(Error('LAST_ADMIN'))
  expect((await request('/' + id, 'PATCH', { login_enabled: false, revision: 1 })).status).toBe(409)
  expect((await request('/unknown')).status).toBe(404)
  expect((await request('/' + id + '/wrong')).status).toBe(404)
  expect((await request('', 'DELETE')).status).toBe(405)
  expect((await request('', 'OPTIONS')).status).toBe(204)
})

test.each([
  ['RECIPIENT_NOT_ALLOWED', 422],
  ['DEPENDENCY_UNAVAILABLE', 503],
] as const)('a recusa de entrega %s preserva a resposta administrativa', async (code, status) => {
  rows.mockImplementation(async (sql: string) => {
    if (sql.includes('sgi.auth_limits')) return [{ count: 1, wait: 1 }]
    throw Error(code)
  })
  const r = await request('', 'POST', { employee_id: id, email: 'a+alias@sgi.example' })
  expect(r.status).toBe(status)
  expect((await r.json()).code).toBe(code)
})
test('detalhe de gestão inclui estado de verificação, entrega e impacto da vacância', async () => {
  result = {
    ...item,
    is_verified: true,
    lead_impact: false,
    identity_change: {
      state: 'pending_verification',
      target_masked: 'n•••@sgi.example',
      delivery: 'uncertain',
    },
  }
  expect((await (await request('/' + id + '?view=management')).json()).data).toEqual(result)
  expect(rows.mock.lastCall?.[0]).toContain('account_detail_v2')
})
