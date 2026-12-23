import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { beforeEach, afterEach, expect, test, vi } from 'vitest'
import * as vehicles from '@/app/api/v1/vehicles/[[...path]]/route'
import * as notices from '@/app/api/v1/notifications/[[...path]]/route'
import * as selectors from '@/app/api/v1/selectors/[[...path]]/route'
import { AccessError } from '@/lib/auth/contracts'
import { digest } from '@/lib/auth/vault'

const { read, rows } = vi.hoisted(() => ({ read: vi.fn(), rows: vi.fn() }))
vi.mock('@/lib/auth/sessions', () => ({ makeSessions: () => ({ read }) }))
vi.mock('@/lib/auth/database', () => ({ db: { rows } }))
const origin = 'http://127.0.0.1:3107'
const id = randomUUID(),
  unit = randomUUID(),
  context = randomUUID(),
  key = randomUUID()
const auth = {
  sid: randomUUID(),
  subject: randomUUID(),
  view: { org_id: randomUUID(), context, role: 'member' },
}
const basic = {
  id,
  revision: 1,
  plate: 'ABC-1234',
  make: 'Marca',
  model: 'Modelo',
  unit_id: unit,
  unit_name: 'Filial A',
  municipality: null,
  municipality_name: null,
  ownership: 'owned',
  ownership_label: 'Próprio',
  vehicle_type: null,
  vehicle_type_label: null,
}
const detail = { ...basic, projects: [], documents: [] }
const draft = {
  name: 'CRLV digital',
  kind: 'crlv',
  reference_year: 2026,
  file_id: randomUUID(),
  draft_handle: 'a'.repeat(64),
}
const input = {
  plate: basic.plate,
  make: basic.make,
  model: basic.model,
  unit_id: unit,
  ownership: 'owned',
}
const notice = {
  id,
  vehicle_id: randomUUID(),
  occurred_at: new Date().toISOString(),
  read_at: null,
  email_state: 'pending',
}
const resMutation = { id, revision: 1 }
const endpoints = { vehicles, notifications: notices, selectors }
let result: unknown
let failure: Error | null
function call(
  path: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS' = 'GET',
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const req = new NextRequest(new URL('/api/v1/' + path, origin), {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      Host: new URL(origin).host,
      Cookie: 'sgi_session=' + 'x'.repeat(43),
      'X-SGI-Context': context,
      'Idempotency-Key': key,
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const [resource, ...parts] = req.nextUrl.pathname.slice('/api/v1/'.length).split('/')
  return endpoints[resource as keyof typeof endpoints][method](req, {
    params: Promise.resolve({ path: parts }),
  })
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('SGI_APP_ORIGIN', origin)
  vi.stubEnv('SGI_OTP_PEPPER', 'a'.repeat(64))
  result = resMutation
  failure = null
  read.mockResolvedValue(auth)
  rows.mockImplementation(async (sql: string) => {
    if (sql.includes('sgi.auth_limits')) return [{ count: 1, wait: 1 }]
    if (failure) throw failure
    return [{ result }]
  })
})
afterEach(() => vi.unstubAllEnvs())

test('consulta ficha, edição, histórico e facetas com projeções estritas', async () => {
  result = detail
  for (const [suffix, op] of [
    ['', 'vehicles.get'],
    ['?view=edit', 'vehicles.edit'],
  ]) {
    const response = await call('vehicles/' + id + suffix)
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect((await response.json()).data).toEqual(detail)
    expect(rows.mock.lastCall?.[1]).toEqual([auth.sid, auth.subject, op, id, '{}', null])
  }
  result = []
  expect((await call('vehicles/' + id + '/history')).status).toBe(200)
  result = { units: [], municipalities: [], projects: [], clients: [] }
  expect((await call('vehicles/facets')).status).toBe(200)
  expect((await call('vehicles/' + id + '?view=other')).status).toBe(400)
  expect((await call('vehicles/' + id + '?view=edit&org_id=' + unit)).status).toBe(400)
  result = { ...detail, id: unit }
  expect((await call('vehicles/' + id)).status).toBe(503)
})

test('lista paginada vincula o cursor à conta, à operação e aos filtros', async () => {
  const url = 'vehicles?limit=1&plate=abc&is_internal=false'
  result = { items: [basic, { ...basic, id: unit }], total: 2 }
  const first = await (await call(url)).json()
  expect(first.meta.total).toBe(2)
  expect(first.data).toEqual([basic])
  expect(JSON.parse(rows.mock.lastCall?.[1][4])).toEqual({
    limit: 2,
    plate: 'abc',
    is_internal: false,
  })
  result = { items: [{ ...basic, id: unit }], total: 2 }
  expect(
    (await (await call(url + '&cursor=' + first.meta.next_cursor)).json()).meta.next_cursor,
  ).toBeNull()
  expect(JSON.parse(rows.mock.lastCall?.[1][4]).after).toBe(id)
  expect((await call('vehicles?cursor=' + first.meta.next_cursor)).status).toBe(400)
  expect((await call(url + '&cursor=invalid')).status).toBe(400)
  read.mockResolvedValue({ ...auth, view: { ...auth.view, context: unit } })
  expect((await call(url + '&cursor=' + first.meta.next_cursor)).status).toBe(400)
  result = { items: [basic], total: 0 }
  expect((await call(url)).status).toBe(503)
  result = { items: [] }
  expect((await call(url)).status).toBe(503)
})
test('seletores de unidades e veículos limitam as respostas pela finalidade', async () => {
  result = [{ id: unit, name: 'Filial A', city: null }]
  expect((await call('selectors/units?purpose=fleet&q=filial')).status).toBe(200)
  expect(rows.mock.lastCall?.[1][2]).toBe('selectors.units')
  const project = {
    id,
    code: 'P1',
    label: 'Oficina',
    is_internal: true,
    client_id: null,
    client_name: null,
  }
  result = [{ ...project, revision: 4 }]
  expect((await (await call('selectors/projects?purpose=fleet')).json()).data).toEqual(result)
  expect(rows.mock.lastCall?.[1][2]).toBe('selectors.projects')
  result = [project]
  expect((await call('selectors/projects?purpose=fleet')).status).toBe(503)
  result = [{ id, plate: basic.plate, make: 'Marca', model: 'Modelo' }]
  expect((await call('selectors/vehicles?purpose=transport')).status).toBe(200)
  expect(rows.mock.lastCall?.[1][2]).toBe('selectors.vehicles')
  expect((await call('selectors/vehicles?purpose=fleet')).status).toBe(422)
  result = [basic]
  expect((await call('selectors/vehicles?purpose=transport')).status).toBe(503)
})
test('cria, atualiza, encerra vínculos e acrescenta documento sem expor o handle', async () => {
  expect((await call('vehicles', 'POST', input)).status).toBe(201)
  expect(rows.mock.lastCall?.[1]).toEqual([
    auth.sid,
    auth.subject,
    'vehicles.create',
    null,
    JSON.stringify(input),
    key,
  ])
  const project = { project_id: randomUUID(), valid_from: '2026-12-01', valid_to: '2026-12-21' }
  expect(
    (await call('vehicles', 'POST', { ...input, document: draft, projects: [project] })).status,
  ).toBe(201)
  let command = JSON.parse(rows.mock.lastCall?.[1][4])
  expect(command.document.draft_handle_digest).toBe(digest(draft.draft_handle))
  expect(command.document.draft_handle).toBeUndefined()
  expect(
    (
      await call('vehicles/' + id, 'PATCH', {
        revision: 1,
        end_projects: [{ id: unit, valid_to: '2026-12-22' }],
      })
    ).status,
  ).toBe(200)
  expect(
    (await call('vehicles/' + id + '/documents', 'POST', { ...draft, revision: 1 })).status,
  ).toBe(201)
  command = JSON.parse(rows.mock.lastCall?.[1][4])
  expect(command.draft_handle_digest).toBe(digest(draft.draft_handle))
  expect(command.draft_handle).toBeUndefined()
  for (const body of [
    { ...input, ownership: '' },
    { ...input, plate: ' -- ' },
    { ...input, make: '' },
    { ...input, projects: [{ ...project, valid_to: '2026-11-30' }] },
    { ...input, document: { ...draft, reference_year: null } },
  ]) {
    expect((await call('vehicles', 'POST', body)).status).toBe(422)
  }
  expect((await call('vehicles/' + id, 'PATCH', { revision: 1 })).status).toBe(422)
  expect((await call('vehicles', 'POST', { ...input, org_id: id })).status).toBe(400)
})
test('avisos listam o destinatário e marcam a leitura em seu próprio gateway', async () => {
  result = [notice]
  expect((await (await call('notifications')).json()).data).toEqual([notice])
  expect(rows.mock.lastCall?.[1]).toEqual([auth.sid, auth.subject, 'list', null, 26])
  result = { ...notice, read_at: new Date().toISOString() }
  expect((await call('notifications/' + id + '/read', 'PUT', {})).status).toBe(200)
  expect(rows.mock.lastCall?.[1]).toEqual([auth.sid, auth.subject, 'read', id, 1])
  expect((await call('notifications/' + id + '/read', 'PUT', { recipient_id: unit })).status).toBe(
    400,
  )
})
test('valida sessão, contexto, origem, métodos e campos de busca', async () => {
  for (const path of ['vehicles/no-id', 'vehicles/:id', 'vehicles/' + id + '/services'])
    expect((await call(path)).status).toBe(404)
  expect((await call('vehicles', 'OPTIONS')).headers.get('Allow')).toBe('GET, POST, OPTIONS')
  expect((await call('vehicles/' + id, 'DELETE')).status).toBe(405)
  expect((await call('vehicles?limit=2&limit=3')).status).toBe(400)
  expect((await call('vehicles', 'POST', input, { Origin: 'https://other.example' })).status).toBe(
    403,
  )
  expect((await call('vehicles', 'POST', input, { Host: 'other.example' })).status).toBe(403)
  expect((await call('vehicles', 'POST', input, { 'X-SGI-Context': '' })).status).toBe(422)
  expect((await call('vehicles', 'POST', input, { 'Idempotency-Key': '' })).status).toBe(422)
  expect((await call('vehicles', 'GET', undefined, { Cookie: '' })).status).toBe(401)
  read.mockResolvedValue({ ...auth, view: { ...auth.view, role: 'platform' } })
  expect((await call('vehicles')).status).toBe(403)
})
test('preserva códigos de domínio e mensagens seguras', async () => {
  for (const [code, status, field] of [
    ['PLATE_TAKEN', 409, 'plate'],
    ['PERIOD_OVERLAP', 409, 'projects'],
    ['PROJECT_CHANGED', 409, 'projects'],
    ['STALE_REVISION', 409, null],
    ['STATE_CONFLICT', 409, null],
    ['IDEMPOTENCY_CONFLICT', 409, null],
    ['FEATURE_DISABLED', 403, null],
    ['NOT_FOUND', 404, null],
    ['VALIDATION_FAILED', 422, 'ownership'],
    ['falha interna privada', 503, null],
  ] as const) {
    failure = Object.assign(new Error(code), { detail: 'ownership' })
    const res = await call('vehicles', 'POST', input)
    expect(res.status).toBe(status)
    const error = (await res.json()).error
    expect(error.message).not.toContain('privada')
    if (field) expect(error.fields[0].path).toBe(field)
  }
  failure = Object.assign(new Error('PROJECT_CHANGED'), { detail: unit.toUpperCase() })
  expect((await (await call('vehicles', 'POST', input)).json()).error.fields).toEqual([
    { path: 'projects.' + unit, code: 'stale_revision' },
  ])
  failure = null
  read.mockRejectedValue(new AccessError('RATE_LIMITED', 5))
  expect((await call('vehicles')).headers.get('Retry-After')).toBe('5')
  expect(await (await call('vehicles/missing', 'HEAD')).text()).toBe('')
})

test('caixa combinada restringe a variante e separa o cursor da frota', async () => {
  const item = {
    id,
    source: 'request',
    request_id: unit,
    can_correct: true,
    occurred_at: notice.occurred_at,
    read_at: null,
    email_state: 'pending',
  }
  result = [item, { ...notice, source: 'fleet' }]
  const feed = await (await call('notifications?view=workspace&limit=1')).json()
  expect(feed.data).toEqual([item])
  expect(rows.mock.lastCall?.[0]).toContain('workspace_notifications')
  expect((await call('notifications?limit=1&cursor=' + feed.meta.next_cursor)).status).toBe(400)
  result = { ...item, read_at: notice.occurred_at }
  expect((await call('notifications/' + id + '/read?view=workspace', 'PUT', {})).status).toBe(200)
  expect(rows.mock.lastCall?.[1]).toEqual([auth.sid, auth.subject, 'read', id, 1])
  result = [{ ...item, can_correct: 'true' }]
  expect((await call('notifications?view=workspace')).status).toBe(503)
})

test('a inbox v2 consulta a projeção financeira e rejeita decisão malformada', async () => {
  const decision = {
    id,
    source: 'allowance',
    request_id: unit,
    decision: 'reject',
    beneficiary: 'Participante',
    reason: 'Despesa já coberta.',
    occurred_at: notice.occurred_at,
    read_at: null,
    email_state: 'pending',
  }
  result = [decision]
  expect((await (await call('notifications?view=workspace-v2')).json()).data).toEqual([decision])
  expect(rows.mock.lastCall?.[0]).toContain('workspace_notifications_v2')
  result = { ...decision, read_at: notice.occurred_at }
  expect((await call('notifications/' + id + '/read?view=workspace-v2', 'PUT', {})).status).toBe(
    200,
  )
  result = [{ ...decision, decision: 'returned' }]
  expect((await call('notifications?view=workspace-v2')).status).toBe(503)
})

test('a edição v2 só aceita as chaves mínimas das séries documentais', async () => {
  const series = { document_id: key, name: 'CRLV', kind: 'crlv', reference_year: 2026, version: 1 }
  result = { ...detail, document_series: [series] }
  expect((await call('vehicles/' + id + '?view=edit-v2')).status).toBe(200)
  result = { ...detail, document_series: [{ ...series, file_id: id }] }
  expect((await call('vehicles/' + id + '?view=edit-v2')).status).toBe(503)
})

test('o protocolo de materiais usa exclusivamente a projeção de inbox v3', async () => {
  const protocol = {
    id,
    source: 'material',
    protocol_id: unit,
    creator_name: 'Gestor',
    occurred_at: notice.occurred_at,
    read_at: null,
    email_state: 'pending',
  }
  result = [protocol]
  expect((await (await call('notifications?view=workspace-v3')).json()).data).toEqual([protocol])
  expect(rows.mock.lastCall?.[0]).toContain('workspace_notifications_v3')
  expect((await call('notifications?view=workspace-v2')).status).toBe(503)
  result = { ...protocol, read_at: notice.occurred_at }
  expect((await call('notifications/' + id + '/read?view=workspace-v3', 'PUT', {})).status).toBe(
    200,
  )
})
