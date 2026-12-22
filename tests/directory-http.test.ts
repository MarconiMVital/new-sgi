import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AccessError } from '@/lib/auth/contracts'
import * as directory from '@/app/api/v1/directory/[[...path]]/route'
import * as departments from '@/app/api/v1/departments/[[...path]]/route'
import * as units from '@/app/api/v1/units/[[...path]]/route'
import * as employees from '@/app/api/v1/employees/[[...path]]/route'
import * as selectors from '@/app/api/v1/selectors/[[...path]]/route'
const { rows, read } = vi.hoisted(() => ({ rows: vi.fn(), read: vi.fn() }))
vi.mock('@/lib/auth/database', () => ({ db: { rows } }))
vi.mock('@/lib/auth/sessions', () => ({ makeSessions: () => ({ read }) }))

const handlers = { directory, departments, units, employees, selectors }
type Method = 'GET' | 'POST' | 'OPTIONS' | 'HEAD' | 'PATCH' | 'PUT' | 'DELETE'
const origin = 'http://127.0.0.1:3107',
  id = randomUUID(),
  key = randomUUID()
const identity = {
  sid: randomUUID(),
  subject: randomUUID(),
  view: { role: 'admin', org_id: randomUUID(), context: randomUUID() },
}
const city = { code: '3550308', name: 'São Paulo', uf: 'SP' }
const unit = { id, name: 'Sede', kind: 'headquarters', city, revision: 1 }
const department = { id, name: 'Financeiro', is_active: true, is_finance: true, revision: 1 }
const employee = {
  id,
  full_name: 'Pessoa',
  unit_id: id,
  unit_name: 'Sede',
  department_id: null,
  department_name: null,
  department_is_finance: false,
  corporate_email: null,
  account_state: 'none',
  revision: 0,
}
const access = { admin: true, employee_read: true, employee_write: true }
let raw: unknown
async function request(
  path: string,
  method: Method = 'GET',
  payload?: unknown,
  overrides: Record<string, string> = {},
) {
  const url = new URL('/api/v1/' + path, origin)
  const [resource, ...parts] = url.pathname.slice('/api/v1/'.length).split('/')
  const req = new NextRequest(url, {
    method,
    headers: {
      origin,
      host: url.host,
      cookie: 'sgi_session=' + 'a'.repeat(43),
      'x-sgi-context': identity.view.context,
      'content-type': 'application/json',
      'idempotency-key': key,
      ...overrides,
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  return handlers[resource as keyof typeof handlers][method](req, {
    params: Promise.resolve(parts.length ? { path: parts } : {}),
  })
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('SGI_APP_ORIGIN', origin)
  vi.stubEnv('SGI_OTP_PEPPER', '1'.repeat(64))
  read.mockResolvedValue(identity)
  raw = undefined
  rows.mockImplementation(async (sql: string) =>
    sql.includes('sgi.auth_limits') ? [{ count: 1, wait: 1 }] : [{ result: raw }],
  )
})
afterEach(() => vi.unstubAllEnvs())

test.each([
  ['units', [unit]],
  ['units/' + id, unit],
  ['departments', [department]],
  ['employees', [employee]],
  ['employees/' + id, employee],
  [
    'employees/' + id + '?view=employment',
    { ...employee, department_active: null, lead_impact: false },
  ],
  ['directory/access', access],
  ['selectors/units', [{ id, name: 'Sede' }]],
  ['selectors/departments', [{ id, name: 'Finanças', is_finance: true }]],
  ['selectors/municipalities?uf=SP&q=sao', [city]],
  ['selectors/employees', [{ employee_id: id, label: 'Pessoa' }]],
  ['selectors/accounts', [{ recipient_account_id: id, label: 'Pessoa' }]],
] as const)('projeta somente o contrato público para %s', async (path, expected) => {
  raw = path.startsWith('selectors/municipalities') ? [{ ...city, match_class: 1 }] : expected
  const response = await request(path)
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(await response.json()).toEqual({
    data: expected,
    meta: { request_id: expect.any(String), next_cursor: null },
    error: null,
  })
  expect(read).toHaveBeenCalledWith('a'.repeat(43), false, false, identity.view.context)
})

test.each([
  ['units', 'POST', { name: 'Filial', kind: 'branch', city: city.code }, 'units.create', 201],
  ['units/' + id, 'PATCH', { name: 'Filial nova', revision: 5 }, 'units.update', 200],
  ['departments', 'POST', { name: 'Setor' }, 'departments.create', 201],
  ['departments/' + id + '/deactivations', 'POST', { revision: 1 }, 'departments.deactivate', 200],
  [
    'employees',
    'POST',
    { full_name: 'Pessoa', unit_id: id, department_id: id },
    'employees.create',
    201,
  ],
  ['employees/' + id, 'PATCH', { corporate_email: null, revision: 0 }, 'employees.update', 200],
] as const)(
  'encaminha o comando de %s pela sessão e chave de intenção',
  async (path, method, input, op, status) => {
    raw = { id, revision: 2 }
    const response = await request(path, method, input)
    expect(response.status).toBe(status)
    expect((await response.json()).data).toEqual(raw)
    expect(rows.mock.lastCall?.[1]).toEqual([
      identity.sid,
      identity.subject,
      op,
      path.includes('/') ? id : null,
      expect.any(String),
      key,
    ])
    expect(JSON.parse(rows.mock.lastCall?.[1][4])).toEqual(input)
    expect(read).toHaveBeenCalledWith('a'.repeat(43), false, true, identity.view.context)
  },
)

test('cursor vincula sessão, ação, consulta e tamanho à página seguinte', async () => {
  raw = [unit, unit]
  const first = await (await request('units?limit=1&q=s')).json()
  expect(first.data).toHaveLength(1)
  const cursor = first.meta.next_cursor
  expect(cursor).toContain(id)
  expect((await request('units?limit=1&q=s&cursor=' + cursor)).status).toBe(200)
  expect(JSON.parse(rows.mock.lastCall?.[1][4])).toEqual({ limit: 2, q: 's', after: id })
  for (const path of ['units?limit=2&q=s', 'units?limit=1&q=z', 'departments?limit=1&q=s'])
    expect((await request(path + '&cursor=' + cursor)).status).toBe(400)
  read.mockResolvedValueOnce({ ...identity, view: { ...identity.view, context: randomUUID() } })
  expect((await request('units?limit=1&q=s&cursor=' + cursor)).status).toBe(400)
  expect((await request('units?cursor=123')).status).toBe(400)
})
test.each([
  ['units', unit, id],
  ['selectors/departments', { id, name: 'setor', is_finance: true }, id],
  ['selectors/employees', { employee_id: id, label: 'Passageiro' }, id],
  ['selectors/accounts', { recipient_account_id: id, label: 'Titular' }, id],
  ['selectors/municipalities', city, city.code],
] as const)('pagina %s pelo identificador próprio do recurso', async (path, row, identifier) => {
  raw = path.endsWith('municipalities')
    ? [
        { ...city, match_class: 0 },
        { ...city, match_class: 0 },
      ]
    : [row, row]
  const next = (await (await request(path + '?limit=1')).json()).meta.next_cursor
  expect(next).toContain(identifier)
  raw = []
  expect((await request(path + '?limit=1&cursor=' + next)).status).toBe(200)
  expect(JSON.parse(rows.mock.lastCall?.[1][4]).after).toEqual(
    path.endsWith('municipalities') ? { version: 2, match_class: 0, code: identifier } : identifier,
  )
})
test('rejeita formas imprevistas antes de devolver SQL e referências divergentes', async () => {
  for (const [path, unexpected] of [
    ['units', [{ ...unit, org_id: id }]],
    ['employees?limit=1', [employee, employee, employee]],
    ['employees/' + id, { ...employee, id: randomUUID() }],
    ['directory/access', { role: 'admin' }],
    ['selectors/employees', [{ ...employee, employee_id: id }]],
  ] as const) {
    raw = unexpected
    const res = await request(path)
    expect(res.status).toBe(503)
    expect((await res.json()).data).toBeNull()
  }
})
test('proíbe campos do sistema, filtro alheio, parâmetros duplicados e índice fora da página', async () => {
  for (const path of [
    'units?org_id=' + id,
    'units?uf=SP',
    'units?limit=1&limit=2',
    'units/' + id + '?q=x',
    'directory/access?role=admin',
  ]) {
    expect((await request(path)).status).toBe(400)
  }
  expect((await request('units?limit=101')).status).toBe(422)
  expect((await request('units/not-a-uuid')).status).toBe(422)
  expect((await request('employees', 'POST', { ...employee, org_id: id })).status).toBe(400)
  expect((await request('departments', 'POST', { name: 'Setor', is_finance: true })).status).toBe(
    400,
  )
  expect(
    (await request('units/' + id, 'PATCH', { revision: 2, kind: 'headquarters' })).status,
  ).toBe(400)
  expect(
    (await request('units', 'POST', { name: 'Matriz', kind: 'headquarters', city: city.code }))
      .status,
  ).toBe(422)
})
test('gravação exige origem, host, contexto, corpo JSON e chave', async () => {
  for (const [headers, status] of [
    [{ origin: 'https://outro.example' }, 403],
    [{ host: 'outra.example' }, 403],
    [{ 'x-sgi-context': '' }, 422],
    [{ 'idempotency-key': '' }, 422],
    [{ 'content-type': 'text/plain' }, 400],
  ] as const)
    expect((await request('departments', 'POST', { name: 'Setor' }, headers)).status).toBe(status)
  vi.stubEnv('SGI_APP_ORIGIN', '')
  expect((await request('departments', 'POST', { name: 'Setor' })).status).toBe(403)
})
test('exige cookie interno e conta com empresa; responde sem expor detalhes do banco', async () => {
  expect(
    (
      await request('directory/access', 'GET', undefined, {
        cookie: 'sgi_platform=' + 'a'.repeat(43),
      })
    ).status,
  ).toBe(401)
  for (const view of [
    { role: 'platform', org_id: id },
    { role: 'member', org_id: null },
  ]) {
    read.mockResolvedValueOnce({ ...identity, view: { ...identity.view, ...view } })
    expect((await request('directory/access')).status).toBe(403)
  }
  for (const [err, status] of [
    [new Error('STALE_REVISION'), 409],
    [new Error('STATE_CONFLICT'), 409],
    [new Error('IDEMPOTENCY_CONFLICT'), 409],
    [new Error('NOT_FOUND'), 404],
    [new Error('FEATURE_DISABLED'), 403],
    [new Error('ACTION_FORBIDDEN'), 403],
    [new Error('private query detail'), 503],
    [new AccessError('RATE_LIMITED', 2), 429],
  ] as const) {
    read.mockRejectedValueOnce(err)
    const response = await request('directory/access')
    expect(response.status).toBe(status)
    if (status === 429) expect(response.headers.get('retry-after')).toBe('2')
    expect(await response.text()).not.toContain('private query detail')
  }
})
test('erros por campo restringem detalhes às referências conhecidas', async () => {
  for (const detail of ['corporate_email', 'registro privado']) {
    read.mockRejectedValueOnce(Object.assign(new Error('VALIDATION_FAILED'), { detail }))
    const { error } = await (await request('employees', 'POST', {})).json()
    expect(error.fields).toEqual(
      detail === 'corporate_email' ? [{ path: detail, code: 'invalid_value' }] : undefined,
    )
  }
})

test.each([
  [
    'employees',
    'POST',
    { full_name: 'Pessoa', unit_id: id, department_id: id },
    'department_id',
    true,
  ],
  ['employees/' + id, 'PATCH', { revision: 2, department_id: id }, 'department_id', true],
  [
    'employees',
    'POST',
    { full_name: 'Pessoa', unit_id: id, department_id: id },
    'detalhe interno',
    false,
  ],
  ['employees/' + id, 'PATCH', { revision: 2, unit_id: id }, 'unit_id', false],
  ['departments/' + id + '/deactivations', 'POST', { revision: 2 }, 'department_id', false],
] as const)(
  'conflito 409 em %s %s expõe somente o campo de setor inativo do colaborador',
  async (path, method, body, detail, known) => {
    rows.mockImplementation(async (sql: string) => {
      if (sql.includes('sgi.auth_limits')) return [{ count: 1, wait: 1 }]
      throw Object.assign(new Error('STATE_CONFLICT'), { detail })
    })
    const response = await request(path, method, body)
    expect(response.status).toBe(409)
    const envelope = await response.json()
    expect(envelope.data).toBeNull()
    expect(envelope.error).toEqual({
      code: 'STATE_CONFLICT',
      message: 'A ação não está disponível no estado atual.',
      ...(known ? { fields: [{ path: 'department_id', code: 'invalid_value' }] } : {}),
    })
  },
)
test('OPTIONS e verbos não suportados respeitam o recurso', async () => {
  for (const [path, methods] of [
    ['units', 'GET, POST, OPTIONS'],
    ['employees/' + id, 'GET, PATCH, OPTIONS'],
    ['departments/' + id + '/deactivations', 'POST, OPTIONS'],
    ['directory/access', 'GET, OPTIONS'],
    ['selectors/accounts', 'GET, OPTIONS'],
  ] as const) {
    const options = await request(path, 'OPTIONS')
    expect(options.status).toBe(204)
    expect(options.headers.get('allow')).toBe(methods)
    for (const method of ['DELETE', 'PUT', 'HEAD'] as const) {
      const res = await request(path, method)
      expect(res.status).toBe(405)
      expect(res.headers.get('allow')).toBe(methods)
      if (method === 'HEAD') expect(await res.text()).toBe('')
    }
  }
  expect((await request('selectors/unknown')).status).toBe(404)
  expect((await request('departments/' + id)).status).toBe(404)
  expect(read).not.toHaveBeenCalled()
})

test('o recibo da transferência contém o efeito conferido no banco e conserva a expectativa no comando', async () => {
  const input = { revision: 2, unit_id: randomUUID(), expected_lead: true }
  raw = { id, revision: 3, lead_vacated: true }
  const saved = await request('employees/' + id, 'PATCH', input)
  expect(saved.status).toBe(200)
  expect((await saved.json()).data).toEqual(raw)
  expect(JSON.parse(rows.mock.lastCall?.[1][4])).toEqual(input)
  raw = { id, revision: 3 }
  expect((await request('employees/' + id, 'PATCH', input)).status).toBe(503)
})

test('cursor municipal anterior autenticado reinicia a consulta e informa a primeira página', async () => {
  const { verifier } = await import('@/lib/auth/vault')
  const tag = verifier(
    'directory-list',
    JSON.stringify([
      identity.view.context,
      'selectors.municipalities',
      'Bom Jesus',
      undefined,
      1,
      city.code,
    ]),
  )
  raw = [{ ...city, match_class: 0 }]
  const old = city.code + '.' + tag
  const response = await request('selectors/municipalities?q=Bom+Jesus&limit=1&cursor=' + old)
  expect(response.status).toBe(200)
  expect((await response.json()).meta.cursor_restarted).toBe(true)
  expect(JSON.parse(rows.mock.lastCall?.[1][4]).after).toEqual({ version: 2 })
  expect((await request('selectors/municipalities?q=outro&limit=1&cursor=' + old)).status).toBe(400)
})
