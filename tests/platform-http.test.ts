import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { beforeEach, afterEach, test, expect, vi } from 'vitest'
import {
  capabilityCode,
  companyCnpj,
  createCompany,
  initialAdministrator,
} from '@/lib/platform/contracts'
import { AccessError } from '@/lib/auth/contracts'
const { rows, read } = vi.hoisted(() => ({ rows: vi.fn(), read: vi.fn() }))
vi.mock('@/lib/auth/database', () => ({ db: { rows } }))
vi.mock('@/lib/auth/sessions', () => ({ makeSessions: () => ({ read }) }))
import * as companies from '@/app/api/v1/platform/companies/[[...path]]/route'
import * as municipalities from '@/app/api/v1/platform/municipalities/route'
const origin = 'http://127.0.0.1:3107',
  id = randomUUID(),
  actor = randomUUID(),
  ctx = randomUUID(),
  sid = randomUUID(),
  key = randomUUID()
const org = {
  id,
  name: 'Matriz',
  company_code: 'ABC',
  cnpj: '04252011000110',
  revision: 1,
  status: 'active',
  provisioning_state: 'new',
  delivery_state: 'none',
  activated: false,
}
const identity = { subject: actor, sid, view: { context: ctx, role: 'platform' } }
const defaults = {
  origin,
  host: new URL(origin).host,
  cookie: 'sgi_platform=' + 'a'.repeat(43),
  'x-sgi-context': ctx,
  'content-type': 'application/json',
  'idempotency-key': key,
}
let result: unknown
type HttpMethod = 'GET' | 'HEAD' | 'OPTIONS' | 'PATCH' | 'POST' | 'PUT' | 'DELETE'
function request(
  path = '',
  method: HttpMethod = 'GET',
  input?: unknown,
  headers: Record<string, string> = {},
) {
  const req = new NextRequest(
    origin + '/api/v1/platform/' + (path.startsWith('municipalities') ? path : 'companies/' + path),
    {
      method,
      headers: { ...defaults, ...headers },
      body: input === undefined ? undefined : JSON.stringify(input),
    },
  )
  if (path.startsWith('municipalities')) return municipalities[method](req)
  const parts = path.split('?')[0]!.split('/').filter(Boolean)
  return companies[method](req, {
    params: Promise.resolve(parts.length ? { path: parts } : {}),
  })
}
beforeEach(() => {
  vi.stubEnv('SGI_APP_ORIGIN', origin)
  vi.stubEnv('SGI_OTP_PEPPER', '1'.repeat(64))
  vi.resetAllMocks()
  read.mockResolvedValue(identity)
  result = org
  rows.mockImplementation(async (q: string) =>
    q.includes('auth_limits') ? [{ count: 1, wait: 1 }] : [{ result }],
  )
})
afterEach(() => vi.unstubAllEnvs())
test('CNPJ preserva zeros e valida formatos numérico e alfanumérico, com ou sem máscara', () => {
  for (const cnpj of ['04.252.011/0001-10', '04252011000110', '12.ABC.345/01DE-35'])
    expect(companyCnpj.safeParse(cnpj).success).toBe(true)
  for (const cnpj of ['00.000.000/0000-00', '04.252.011/0001-11', '04@252011000110'])
    expect(companyCnpj.safeParse(cnpj).success).toBe(false)
  const input = { name: ' Empresa ', cnpj: org.cnpj, company_code: 'abc' }
  expect(createCompany.parse(input)).toMatchObject({ name: 'Empresa', company_code: 'ABC' })
  for (const company_code of ['AB', 'Z'.repeat(13), 'abß', 'ÁBC'])
    expect(createCompany.safeParse({ ...input, company_code }).success).toBe(false)
  expect(createCompany.parse({ ...input, company_code: 'Z'.repeat(12) }).company_code).toHaveLength(
    12,
  )
})
test('lista protege cursor por autor e filtro e valida dados externos', async () => {
  result = { items: [org], next_cursor: id }
  const page = await (await request('?status=active')).json()
  expect(page.data).toEqual([org])
  expect(page.meta.next_cursor).toContain(id)
  expect((await request('?status=active&cursor=' + page.meta.next_cursor)).status).toBe(200)
  expect((await request('?status=suspended&cursor=' + page.meta.next_cursor)).status).toBe(400)
  read.mockResolvedValue({ ...identity, subject: randomUUID() })
  expect((await request('?status=active&cursor=' + page.meta.next_cursor)).status).toBe(400)
  expect((await request('?cursor=invalid')).status).toBe(400)
  result = { items: [{ ...org, employee_id: id }], next_cursor: null }
  expect((await request()).status).toBe(503)
})
test('acompanhamento valida a projeção da empresa e mantém privados os dados do provedor', async () => {
  const path = id + '/initial-administrator/status'
  const status = {
    ...org,
    provision_job_state: 'done',
    delivery_reason: 'ip_denied',
    acceptance_confirmed: false,
    retry_allowed: true,
  }
  result = status
  const response = await request(path)
  expect((await response.json()).data).toEqual(status)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(rows).toHaveBeenCalledWith(expect.stringContaining('platform_setup_status'), [
    sid,
    actor,
    id,
  ])
  for (const extra of [
    { id: randomUUID() },
    { provider_ref: 'private' },
    { delivery_reason: 'unknown' },
  ]) {
    result = { ...status, ...extra }
    expect((await request(path)).status).toBe(503)
  }
})
test('cidade, detalhe e consumo usam projeções reduzidas', async () => {
  expect((await (await request(id)).json()).data).toEqual(org)
  const items = [{ code: '3550308', name: 'São Paulo', uf: 'SP' }]
  result = { items }
  expect((await (await request('municipalities?q=sao&uf=SP')).json()).data).toEqual(items)
  result = {
    measured_at: null,
    categories: [],
    total_bytes: null,
    file_count: null,
    resource_scope: null,
    resource_used_bytes: null,
    capacity_bytes: null,
    percent: null,
    level: 'unavailable',
  }
  expect((await (await request(id + '/storage-usage')).json()).data).toEqual(result)
})
test('comandos exigem contexto, origem e chave e chamam operação específica', async () => {
  const create = { name: org.name, cnpj: org.cnpj, company_code: org.company_code }
  const setup = {
    revision: 1,
    headquarters: { name: 'Sede', city: '3550308' },
    employee: { full_name: 'Primeiro Admin', email: 'empresa@sgi.example' },
  }
  expect(initialAdministrator.parse(setup)).toEqual(setup)
  for (const [op, path, method, data, status] of [
    ['create', '', 'POST', create, 201],
    ['edit', id, 'PATCH', { name: 'Outro nome', revision: 1 }, 200],
    ['setup', id + '/initial-administrator', 'POST', setup, 202],
    ['resume', id + '/initial-administrator/resume', 'POST', { revision: 2 }, 202],
    ['suspend', id + '/suspensions', 'POST', { revision: 2 }, 200],
    ['reactivate', id + '/reactivations', 'POST', { revision: 3 }, 200],
  ] as const) {
    const res = await request(path, method, data)
    expect(res.status).toBe(status)
    expect(rows.mock.lastCall?.[1]).toEqual([
      sid,
      actor,
      op,
      path ? id : null,
      expect.any(String),
      key,
    ])
    expect(res.headers.get('cache-control')).toContain('no-store')
  }
  expect((await request('', 'POST', create, { origin: 'https://outro.example' })).status).toBe(403)
  expect((await request('', 'POST', create, { 'x-sgi-context': '' })).status).toBe(422)
  expect((await request('', 'POST', create, { 'idempotency-key': '' })).status).toBe(422)
  expect((await request(id, 'PATCH', { revision: 1 })).status).toBe(422)
  expect((await request(id, 'PATCH', { company_code: 'XYZ', revision: 1 })).status).toBe(400)
})
test.each([
  ['', ['GET', 'POST']],
  [id, ['GET', 'PATCH']],
  [id + '/storage-usage', ['GET']],
  [id + '/modules', ['GET', 'PUT']],
  [id + '/initial-administrator', ['POST']],
  [id + '/initial-administrator/resume', ['POST']],
  [id + '/suspensions', ['POST']],
  [id + '/reactivations', ['POST']],
  ['municipalities', ['GET']],
] as const)('OPTIONS e métodos recusados respeitam o recurso %s', async (path, supported) => {
  const allowed: readonly string[] = [...supported, 'OPTIONS']
  const options = await request(path, 'OPTIONS')
  expect(options.status).toBe(204)
  expect(await options.text()).toBe('')
  expect(options.headers.get('allow')?.split(', ').sort()).toEqual([...allowed].sort())
  expect(options.headers.get('cache-control')).toBe('private, no-store')
  for (const method of ['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE'] as const) {
    if (allowed.includes(method)) continue
    const res = await request(path, method)
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe(options.headers.get('allow'))
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('vary')).toBe('Cookie')
    if (method === 'HEAD') expect(await res.text()).toBe('')
    else
      expect(await res.json()).toEqual({
        data: null,
        meta: { request_id: expect.any(String) },
        error: { code: 'METHOD_NOT_ALLOWED', message: expect.any(String) },
      })
  }
  expect(read).not.toHaveBeenCalled()
  expect(rows).not.toHaveBeenCalled()
})
test('nega alvo, filtro, acesso interno e falhas privadas', async () => {
  expect((await request(id + '/unknown')).status).toBe(405)
  expect((await request('wrong')).status).toBe(422)
  expect((await request('?limit=2&limit=5')).status).toBe(400)
  expect((await request(id + '?org_id=' + id)).status).toBe(400)
  expect((await request('', 'GET', undefined, { cookie: '' })).status).toBe(401)
  read.mockResolvedValueOnce({ ...identity, view: { role: 'admin' } })
  expect((await request()).status).toBe(403)
  for (const [e, status] of [
    [new Error('STALE_REVISION'), 409],
    [new Error('erro privado'), 503],
    [new AccessError('RATE_LIMITED', 30), 429],
  ] as const) {
    read.mockRejectedValueOnce(e)
    const res = await request()
    expect(res.status).toBe(status)
    if (status === 429) expect(res.headers.get('retry-after')).toBe('30')
    expect(await res.text()).not.toContain('erro privado')
  }
})

const modulePath = id + '/modules'
const configured = {
  id,
  revision: 3,
  capability_codes: ['vehicle_registry', 'finance', 'allocation'],
}
const moduleSelection = { revision: 2, capability_codes: configured.capability_codes }
const moduleCatalog = capabilityCode.options.map((code) => ({
  code,
  label: code,
  level: 1,
  parent_code: null,
  requires: [],
}))

test('GET de módulos lê uma projeção restrita à empresa da URL', async () => {
  result = { ...configured, capabilities: moduleCatalog }
  const reply = await request(id.toUpperCase() + '/modules')
  expect(reply.status).toBe(200)
  expect(reply.headers.get('cache-control')).toBe('private, no-store')
  expect((await reply.json()).data).toEqual(result)
  expect(read).toHaveBeenCalledWith('a'.repeat(43), true, false, ctx)
  expect(rows.mock.lastCall).toEqual([
    'select sgi.platform_modules($1,$2,$3) as result',
    [sid, actor, id],
  ])

  for (const invalid of [
    { ...configured, id: randomUUID(), capabilities: moduleCatalog },
    { ...configured, capabilities: moduleCatalog.slice(1) },
    { ...configured, capabilities: [...moduleCatalog.slice(1), moduleCatalog[1]] },
    { ...configured, capabilities: moduleCatalog.map((item) => ({ ...item, account_id: actor })) },
  ]) {
    result = invalid
    const res = await request(modulePath)
    expect(res.status).toBe(503)
    expect((await res.json()).data).toBeNull()
  }
})

test('PUT repassa conjunto completo, revisão, identidade vigente e chave somente ao comando de módulos', async () => {
  result = configured
  for (const selection of [moduleSelection, { revision: 3, capability_codes: [] }]) {
    result = { id, revision: selection.revision + 1, capability_codes: selection.capability_codes }
    const res = await request(modulePath, 'PUT', selection)
    expect(res.status).toBe(200)
    expect((await res.json()).data).toEqual(result)
    expect(read).toHaveBeenCalledWith('a'.repeat(43), true, true, ctx)
    const [sql, params] = rows.mock.lastCall!
    expect(sql).toBe('select sgi.set_platform_modules($1,$2,$3,$4::text::jsonb,$5) as result')
    expect(params.slice(0, 3)).toEqual([sid, actor, id])
    expect(JSON.parse(params[3])).toEqual(selection)
    expect(params[4]).toBe(key)
  }
  result = { ...configured, employee_id: actor }
  expect((await request(modulePath, 'PUT', moduleSelection)).status).toBe(503)
})

test('PUT de módulos exige sessão global, contexto, origem e chave, antes de gravar', async () => {
  for (const [headers, status] of [
    [{ cookie: 'sgi_session=' + 'a'.repeat(43) }, 401],
    [{ 'x-sgi-context': '' }, 422],
    [{ 'idempotency-key': '' }, 422],
    [{ origin: 'https://outra.example' }, 403],
    [{ host: 'outra.example' }, 403],
    [{ 'content-type': 'text/plain' }, 400],
  ] as const) {
    expect((await request(modulePath, 'PUT', moduleSelection, headers)).status).toBe(status)
  }
  for (const role of ['admin', 'member']) {
    read.mockResolvedValueOnce({ ...identity, view: { role } })
    expect((await request(modulePath, 'PUT', moduleSelection)).status).toBe(403)
  }
  read.mockRejectedValueOnce(new AccessError('AUTH_REQUIRED'))
  expect((await request(modulePath, 'PUT', moduleSelection)).status).toBe(401)
  expect(rows.mock.calls.every(([sql]) => sql.includes('auth_limits'))).toBe(true)
})

test('PUT de módulos rejeita campos desconhecidos, códigos inválidos/repetidos e revisão inválida', async () => {
  for (const invalid of [
    { ...moduleSelection, capability_codes: ['unlisted'] },
    { ...moduleSelection, capability_codes: ['finance', 'finance'] },
    { ...moduleSelection, capability_codes: null },
    { ...moduleSelection, revision: -1 },
    { ...moduleSelection, revision: 1.5 },
    { capability_codes: [] },
  ]) {
    expect((await request(modulePath, 'PUT', invalid)).status).toBe(422)
  }
  expect((await request(modulePath, 'PUT', { ...moduleSelection, org_id: id })).status).toBe(400)
  expect((await request(modulePath + '?grant=admin')).status).toBe(400)
  expect(rows.mock.calls.every(([sql]) => sql.includes('auth_limits'))).toBe(true)
})

test.each([
  ['DEPENDENCY_REQUIRED', [{ path: 'allocation', code: 'finance' }], 409],
  ['WORK_PENDING', [{ path: 'logistics_expenses', code: 'settlement' }], 409],
  ['STALE_REVISION', undefined, 409],
  ['IDEMPOTENCY_CONFLICT', undefined, 409],
  ['DEPENDENCY_UNAVAILABLE', undefined, 503],
] as const)(
  'conflito %s resulta em resposta privada com dados permitidos',
  async (code, fields, status) => {
    rows
      .mockResolvedValueOnce([{ count: 1, wait: 1 }])
      .mockRejectedValueOnce(Object.assign(new Error(code), { detail: JSON.stringify(fields) }))
    const reply = await request(modulePath, 'PUT', moduleSelection)
    expect(reply.status).toBe(status)
    const body = await reply.json()
    expect(body.data).toBeNull()
    expect(body.error.code).toBe(code)
    expect(body.error.fields).toEqual(fields)
  },
)

test('só a recusa transacional do PUT identifica a fonte de obrigações indisponível', async () => {
  rows
    .mockResolvedValueOnce([{ count: 1, wait: 1 }])
    .mockRejectedValueOnce(Object.assign(new Error('DEPENDENCY_UNAVAILABLE'), { code: 'P0001' }))
  const denied = await request(modulePath, 'PUT', moduleSelection)
  expect((await denied.json()).error.reason).toBe('obligations_unavailable')
  rows.mockResolvedValueOnce([{ count: 1, wait: 1 }]).mockResolvedValueOnce([{ result: {} }])
  const unknown = await request(modulePath, 'PUT', moduleSelection)
  expect(unknown.status).toBe(503)
  expect((await unknown.json()).error.reason).toBeUndefined()
})

test('conteúdo inválido de DETAIL nunca sai da plataforma', async () => {
  for (const detail of [
    'mensagem privada',
    JSON.stringify([{ path: 'finance', code: 'settlement', note: 'mensagem privada' }]),
    JSON.stringify([{ path: 'empresa privada', code: 'settlement' }]),
    JSON.stringify([{ path: 'finance', code: 'mensagem privada' }]),
  ]) {
    rows
      .mockResolvedValueOnce([{ count: 1, wait: 1 }])
      .mockRejectedValueOnce(Object.assign(new Error('WORK_PENDING'), { detail }))
    const reply = await request(modulePath, 'PUT', moduleSelection)
    expect(reply.status).toBe(409)
    const { error } = await reply.json()
    expect(error.code).toBe('WORK_PENDING')
    expect(error.fields ?? []).toEqual([])
    expect(JSON.stringify(error)).not.toContain('privada')
  }
})
