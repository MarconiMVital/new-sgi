import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as clients from '@/app/api/v1/clients/[[...path]]/route'
import * as projects from '@/app/api/v1/projects/[[...path]]/route'
import * as entries from '@/app/api/v1/vehicle-catalogs/[[...path]]/route'
import * as selectors from '@/app/api/v1/selectors/[[...path]]/route'
import { AccessError } from '@/lib/auth/contracts'

const { read, rows } = vi.hoisted(() => ({ read: vi.fn(), rows: vi.fn() }))
vi.mock('@/lib/auth/sessions', () => ({ makeSessions: () => ({ read }) }))
vi.mock('@/lib/auth/database', () => ({ db: { rows } }))
const origin = 'http://127.0.0.1:3107'
const context = randomUUID(),
  id = randomUUID(),
  other = randomUUID(),
  key = randomUUID()
const session = {
  sid: randomUUID(),
  subject: randomUUID(),
  view: { context, org_id: randomUUID(), role: 'admin' },
}
const routes = { clients, projects, 'vehicle-catalogs': entries, selectors }
const client = { id, name: 'Cliente Alfa', revision: 1 }
const entry = {
  id,
  kind: 'vehicle_type',
  code: 'car',
  label: 'Automóvel',
  is_active: true,
  revision: 3,
}
const project = {
  id,
  client_id: other,
  client_name: 'Cliente Beta',
  label: 'Reforma',
  code: 'P-104',
  is_internal: false,
  first_used_at: null,
  revision: 1,
}
const city = { code: '2201903', name: 'Bom Jesus', uf: 'PI' }
let result: unknown
function request(
  path: string,
  method: 'GET' | 'HEAD' | 'OPTIONS' | 'PATCH' | 'DELETE' | 'POST' = 'GET',
  body?: unknown,
  extra: Record<string, string> = {},
) {
  const req = new NextRequest(new URL('/api/v1/' + path, origin), {
    method,
    headers: {
      cookie: 'sgi_session=' + '0'.repeat(43),
      origin,
      host: new URL(origin).host,
      'content-type': 'application/json',
      'x-sgi-context': context,
      'idempotency-key': key,
      ...extra,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const [resource, ...parts] = req.nextUrl.pathname.slice(8).split('/')
  const route = routes[resource as keyof typeof routes]
  return route[method](req, { params: Promise.resolve({ path: parts }) })
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('SGI_APP_ORIGIN', origin)
  vi.stubEnv('SGI_OTP_PEPPER', '0'.repeat(64))
  read.mockResolvedValue(session)
  result = []
  rows.mockImplementation(async (sql: string) =>
    sql.includes('sgi.auth_limits') ? [{ count: 1, wait: 1 }] : [{ result }],
  )
})
afterEach(() => vi.unstubAllEnvs())

test('as três áreas publicam listas e detalhes autorizados com dados internos mínimos', async () => {
  for (const [path, record, op] of [
    ['clients', client, 'clients'],
    ['projects', project, 'projects'],
    ['vehicle-catalogs/vehicle_type', entry, 'vehicle_catalogs'],
  ] as const) {
    result = [record]
    const list = await request(path)
    expect(list.status).toBe(200)
    expect(list.headers.get('cache-control')).toBe('private, no-store')
    expect((await list.json()).data).toEqual(result)
    expect(rows.mock.lastCall?.[1].slice(0, 4)).toEqual([
      session.sid,
      session.subject,
      op + '.list',
      null,
    ])
    result = record
    expect((await (await request(path + '/' + id)).json()).data).toEqual(record)
    expect(rows.mock.lastCall?.[1].slice(2, 4)).toEqual([op + '.get', id])
  }
  result = [project]
  await request('projects?code=P-104&is_internal=false&client_id=' + other)
  expect(JSON.parse(rows.mock.lastCall?.[1][4])).toMatchObject({
    code: 'P-104',
    is_internal: false,
    client_id: other,
  })
})

test('projeções de seletores são próprias de cada finalidade e não concedem gestão', async () => {
  read.mockResolvedValue({ ...session, view: { ...session.view, role: 'member' } })
  for (const [path, item, op] of [
    ['clients?purpose=project', { id, name: client.name }, 'clients'],
    [
      'projects?purpose=request',
      {
        id,
        client_id: other,
        client_name: project.client_name,
        label: project.label,
        code: project.code,
        is_internal: false,
      },
      'projects',
    ],
    [
      'vehicle-catalogs?purpose=fleet&kind=vehicle_type',
      { id, kind: entry.kind, code: entry.code, label: entry.label },
      'vehicle_catalogs',
    ],
    ['municipalities?purpose=request&uf=PI', city, 'municipalities'],
  ] as const) {
    result = [op === 'municipalities' ? { ...item, match_class: 0 } : item]
    const res = await request('selectors/' + path)
    expect(res.status).toBe(200)
    expect((await res.json()).data).toEqual([item])
    expect(rows.mock.lastCall?.[1][2]).toBe('selectors.' + op)
  }
  result = [client]
  expect((await request('selectors/clients?purpose=project')).status).toBe(503)
  expect((await request('vehicle-catalogs/vehicle_type')).status).toBe(403)
  expect((await request('selectors/clients')).status).toBe(422)
  expect((await request('selectors/projects?purpose=project')).status).toBe(422)
  result = [{ ...city, match_class: 0 }]
  expect((await request('selectors/municipalities')).status).toBe(200)
  expect(rows.mock.lastCall?.[0]).toContain('sgi.directory_command')
})

test('cursores são vinculados à sessão, à finalidade, à categoria e aos filtros', async () => {
  result = [entry, { ...entry, id: other }]
  const page = await (await request('vehicle-catalogs/vehicle_type?limit=1')).json()
  expect(page.data).toEqual([entry])
  const cursor = page.meta.next_cursor
  expect(cursor.split('.')[0]).toBe(id)
  result = []
  expect((await request('vehicle-catalogs/vehicle_type?limit=1&cursor=' + cursor)).status).toBe(200)
  expect(JSON.parse(rows.mock.lastCall?.[1][4])).toMatchObject({
    kind: 'vehicle_type',
    after: id,
    limit: 2,
  })
  for (const path of [
    'vehicle-catalogs/ownership?',
    'projects?',
    'vehicle-catalogs/vehicle_type?q=x&',
  ])
    expect((await request(path + 'limit=1&cursor=' + cursor)).status).toBe(400)
  result = [
    { ...city, match_class: 0 },
    { code: '4302303', name: 'Bom Jesus', uf: 'RS', match_class: 0 },
  ]
  const cities = await (await request('selectors/municipalities?purpose=fleet&limit=1')).json()
  expect(cities.data).toEqual([city])
  expect(cities.meta.next_cursor.split('.')[0]).toBe('m2:0:' + city.code)
  expect(
    (
      await request(
        'selectors/municipalities?purpose=request&limit=1&cursor=' + cities.meta.next_cursor,
      )
    ).status,
  ).toBe(400)
  result = []
  expect(
    (
      await request(
        'selectors/municipalities?purpose=fleet&limit=1&cursor=' + cities.meta.next_cursor,
      )
    ).status,
  ).toBe(200)
  read.mockResolvedValue({ ...session, view: { ...session.view, context: randomUUID() } })
  expect((await request('vehicle-catalogs/vehicle_type?limit=1&cursor=' + cursor)).status).toBe(400)
})

test('escritas carregam o contexto, revisão e chave da intenção sem aceitar a empresa do navegador', async () => {
  result = { id, revision: 2 }
  for (const [path, method, body, op, target, kind] of [
    ['clients', 'POST', { name: 'Alfa' }, 'clients.create', null, null],
    ['clients/' + id, 'PATCH', { name: 'Beta', revision: 1 }, 'clients.update', id, null],
    [
      'projects',
      'POST',
      { code: 'P-104', label: 'Oficina', is_internal: true },
      'projects.create',
      null,
      null,
    ],
    [
      'projects/' + id,
      'PATCH',
      { client_id: other, is_internal: false, revision: 1 },
      'projects.update',
      id,
      null,
    ],
    [
      'vehicle-catalogs/vehicle_type',
      'POST',
      { label: 'Furgão' },
      'vehicle_catalogs.create',
      null,
      'vehicle_type',
    ],
    [
      'vehicle-catalogs/ownership/' + id,
      'PATCH',
      { revision: 1, is_active: false },
      'vehicle_catalogs.update',
      id,
      'ownership',
    ],
  ] as const) {
    const res = await request(path, method, body)
    expect(res.status).toBe(method === 'POST' ? 201 : 200)
    expect((await res.json()).data).toEqual(result)
    const args = rows.mock.lastCall?.[1]
    expect(args).toEqual([session.sid, session.subject, op, target, expect.any(String), key])
    expect(JSON.parse(args[4])).toEqual(kind ? { ...body, kind } : body)
    expect(read).toHaveBeenLastCalledWith('0'.repeat(43), false, true, context)
  }
})

test('valida classificação inclusive na API, vínculos, revisões e campos de servidor', async () => {
  for (const [path, method, body, status] of [
    ['projects', 'POST', { ...{ code: 'X', label: 'A' }, is_internal: false }, 422],
    ['projects', 'POST', { ...{ code: 'X', label: 'A' }, is_internal: true, client_id: id }, 422],
    ['projects', 'POST', { code: 'P', label: 'A' }, 422],
    ['projects/' + id, 'PATCH', { revision: 1 }, 422],
    ['projects/' + id, 'PATCH', { revision: 1, is_internal: false, client_id: null }, 422],
    ['projects/' + id, 'PATCH', { revision: 1, first_used_at: null }, 400],
    ['clients', 'POST', { name: 'Alfa', org_id: id }, 400],
    ['vehicle-catalogs/ownership', 'POST', { label: 'Exemplo', kind: 'vehicle_type' }, 400],
    ['vehicle-catalogs/ownership/' + id, 'PATCH', { code: 'outro', revision: 1 }, 400],
    ['vehicle-catalogs/ownership/' + id, 'PATCH', { revision: 1 }, 422],
  ] as const)
    expect((await request(path, method, body)).status).toBe(status)
  expect((await request('clients?org_id=' + id)).status).toBe(400)
  expect((await request('clients?q=A&q=B')).status).toBe(400)
  expect((await request('clients/' + id + '?q=A')).status).toBe(400)
  expect((await request('vehicle-catalogs/invalid')).status).toBe(404)
  expect((await request('clients/' + id + '/extra')).status).toBe(404)
  expect((await request('clients/__proto__')).status).toBe(404)
  expect((await request('clients', 'OPTIONS')).headers.get('allow')).toContain('POST')
  expect((await request('projects/' + id, 'DELETE')).status).toBe(405)
})

test('a fronteira HTTP recusa origem, sessão e resposta divergentes sem divulgar o erro interno', async () => {
  expect((await request('clients', 'GET', undefined, { cookie: '' })).status).toBe(401)
  for (const headers of [
    { origin: 'https://example.invalid' },
    { host: 'example.invalid' },
  ] as Record<string, string>[])
    expect((await request('clients', 'POST', { name: 'Alfa' }, headers)).status).toBe(403)
  expect((await request('clients', 'POST', { name: 'Alfa' }, { 'x-sgi-context': '' })).status).toBe(
    422,
  )
  expect(
    (await request('clients', 'POST', { name: 'Alfa' }, { 'idempotency-key': '' })).status,
  ).toBe(422)
  read.mockResolvedValueOnce({ ...session, view: { ...session.view, role: 'platform' } })
  expect((await request('clients')).status).toBe(403)
  result = { ...project, id: other }
  expect((await request('projects/' + id)).status).toBe(503)
  result = [{ ...project, client_name: null }]
  expect((await request('projects')).status).toBe(503)
  result = [entry]
  expect((await request('vehicle-catalogs/ownership')).status).toBe(503)
  result = entry
  expect((await request('vehicle-catalogs/ownership/' + id)).status).toBe(503)
  for (const [error, status] of [
    ['FEATURE_DISABLED', 403],
    ['ACTION_FORBIDDEN', 403],
    ['NOT_FOUND', 404],
    ['PROJECT_IN_USE', 409],
    ['PROJECT_CODE_TAKEN', 409],
    ['STALE_REVISION', 409],
    ['IDEMPOTENCY_CONFLICT', 409],
    ['STATE_CONFLICT', 409],
  ] as const) {
    rows.mockResolvedValueOnce([{ count: 1, wait: 1 }]).mockRejectedValueOnce(Error(error))
    const res = await request('projects/' + id, 'PATCH', { label: 'Obra', revision: 1 })
    expect(res.status).toBe(status)
    expect((await res.json()).error.code).toBe(error)
  }
  rows
    .mockResolvedValueOnce([{ count: 1, wait: 1 }])
    .mockRejectedValueOnce(Object.assign(Error('VALIDATION_FAILED'), { detail: 'client_id' }))
  expect((await (await request('projects')).json()).error.fields[0].path).toBe('client_id')
  rows
    .mockResolvedValueOnce([{ count: 1, wait: 1 }])
    .mockRejectedValueOnce(Error('detalhe-interno'))
  expect((await (await request('clients')).json()).error.code).toBe('DEPENDENCY_UNAVAILABLE')
  read.mockRejectedValueOnce(new AccessError('RATE_LIMITED', 20))
  expect((await request('projects')).headers.get('Retry-After')).toBe('20')
})

test('seletor de pedido versionado conserva a projeção original para os clientes existentes', async () => {
  const opt = {
    id,
    client_id: other,
    client_name: project.client_name,
    label: project.label,
    code: project.code,
    is_internal: false,
  }
  result = [{ ...opt, revision: 3 }]
  const versioned = await request('selectors/projects?purpose=request&with_revision=true')
  expect((await versioned.json()).data).toEqual(result)
  expect(rows.mock.lastCall?.[0]).toContain('request_project_options')
  result = [opt]
  expect((await request('selectors/projects?purpose=request&with_revision=true')).status).toBe(503)
  expect((await request('selectors/projects?purpose=request')).status).toBe(200)
})

test('municípios paginam por classe e IBGE, preservando a projeção do seletor', async () => {
  const first = { ...city, match_class: 0 }
  result = [first, { ...first, code: '4302303', uf: 'RS' }]
  const path = 'selectors/municipalities?purpose=request&q=Bom+Jesus&limit=1'
  const response = await request(path)
  expect(response.status).toBe(200)
  const page = await response.json()
  expect(page.data).toEqual([city])
  const cursor = page.meta.next_cursor
  expect(cursor).toMatch(/^m2:0:2201903\./)
  result = []
  expect((await request(path + '&cursor=' + cursor)).status).toBe(200)
  expect(JSON.parse(rows.mock.lastCall?.[1][4]).after).toEqual({
    version: 2,
    match_class: 0,
    code: city.code,
  })
})
