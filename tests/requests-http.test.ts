import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as routes from '@/app/api/v1/requests/[[...path]]/route'
import {
  createRequest,
  decideRequest,
  positiveCents,
  resubmitRequest,
} from '@/lib/requests/contracts'
import { AccessError } from '@/lib/auth/contracts'

const { read, rows } = vi.hoisted(() => ({ read: vi.fn(), rows: vi.fn() }))
vi.mock('@/lib/auth/sessions', () => ({ makeSessions: () => ({ read }) }))
vi.mock('@/lib/auth/database', () => ({ db: { rows } }))
const origin = 'http://127.0.0.1:3107'
const id = randomUUID(),
  emp = randomUUID(),
  project = randomUUID(),
  context = randomUUID(),
  key = randomUUID()
const actor = {
  sid: randomUUID(),
  subject: randomUUID(),
  view: { org_id: randomUUID(), context, role: 'member' },
}
const result = { id, revision: 1, state: 'pending' }
const trip = {
  kind: 'people',
  origin: '3550308',
  destination: '3304557',
  departure_date: '2026-12-21',
  departure_time: '15:10',
  project_ids: [project],
  employee_ids: [emp],
  same_vehicle: true,
  mobilized: false,
  common_type: 'car',
  needs_lodging: false,
  needs_allowance: true,
  allowances: [{ employee_id: emp, requested_cents: '12000' }],
}
const summary = {
  ...result,
  origin: trip.origin,
  destination: trip.destination,
  origin_label: 'São Paulo / SP',
  destination_label: 'Rio de Janeiro / RJ',
  departure_date: trip.departure_date,
  departure_time: trip.departure_time,
  return_date: null,
  requester_name: 'Solicitante',
  unit_name: 'Filial',
  creation_mode: 'submitted',
  finance_state: 'not_submitted',
}
const detail = {
  ...summary,
  requester_id: emp,
  created_by: emp,
  unit_id: project,
  created_by_name: 'Solicitante',
  legacy_without_project: false,
  projects: [],
  participants: [],
  same_vehicle: true,
  mobilized: false,
  common_type: 'car',
  transfer_type: null,
  execution_type: null,
  common_type_label: 'Automóvel',
  transfer_type_label: null,
  execution_type_label: null,
  needs_lodging: false,
  lodging_type: null,
  needs_allowance: true,
  notes: null,
  allowances: [],
  assignments: [],
  can_correct: false,
  can_review: true,
  events: [],
}
let returned: unknown = result
let dbError: Error | undefined
function call(
  path: string,
  method: keyof typeof methods = 'GET',
  body?: unknown,
  overrides: Record<string, string> = {},
) {
  const req = new NextRequest(origin + '/api/v1/requests' + path, {
    method,
    headers: {
      Origin: origin,
      Host: new URL(origin).host,
      Cookie: 'sgi_session=' + 'x'.repeat(43),
      'Content-Type': 'application/json',
      'X-SGI-Context': context,
      'Idempotency-Key': key,
      ...overrides,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const pieces = req.nextUrl.pathname.split('/').slice(4).filter(Boolean)
  return methods[method](req, { params: Promise.resolve(pieces.length ? { path: pieces } : {}) })
}
const methods = {
  GET: routes.GET,
  POST: routes.POST,
  HEAD: routes.HEAD,
  PUT: routes.PUT,
  OPTIONS: routes.OPTIONS,
  DELETE: routes.DELETE,
  PATCH: routes.PATCH,
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('SGI_APP_ORIGIN', origin)
  vi.stubEnv('SGI_OTP_PEPPER', 'a'.repeat(64))
  read.mockResolvedValue(actor)
  dbError = undefined
  returned = result
  rows.mockImplementation(async (sql: string) => {
    if (sql.includes('sgi.auth_limits')) return [{ count: 1, wait: 1 }]
    if (dbError) throw dbError
    return [{ result: returned }]
  })
})
afterEach(() => vi.unstubAllEnvs())

test('escritas usam identidade autenticada, chave da intenção e revisão', async () => {
  for (const [path, body, op, status] of [
    ['', trip, 'create', 201],
    ['/' + id + '/resubmissions', { ...trip, revision: 2 }, 'resubmit', 200],
    [
      '/' + id + '/decisions',
      { revision: 2, decision: 'return', reason: 'Conferir hospedagem' },
      'decide',
      200,
    ],
  ] as const) {
    const res = await call(path, 'POST', body)
    expect(res.status).toBe(status)
    expect((await res.json()).data).toEqual(result)
    expect(rows.mock.lastCall?.[1]).toEqual([
      actor.sid,
      actor.subject,
      'requests.' + op,
      path ? id : null,
      expect.any(String),
      key,
    ])
    expect(JSON.parse(rows.mock.lastCall?.[1][4])).toEqual(body)
  }
})
test('formulário valida condições, projetos e valores exatos nos dois níveis da jornada', () => {
  expect(createRequest.parse(trip)).toEqual(trip)
  const selected = 'abcd0123-4567-4abc-8def-0123456789ab'
  const selectedTrip = { ...trip, project_ids: [selected] }
  const upper = selected.toUpperCase()
  expect(
    createRequest.parse({ ...selectedTrip, project_revisions: { [upper]: 2 } }).project_revisions,
  ).toEqual({ [selected]: 2 })
  expect(
    resubmitRequest.safeParse({
      ...selectedTrip,
      revision: 2,
      project_revisions: { [selected]: 1, [upper]: 2 },
    }).success,
  ).toBe(false)
  const split = {
    ...trip,
    same_vehicle: false,
    common_type: null,
    transfer_type: 'car',
    execution_type: 'van',
    needs_lodging: true,
    lodging_type: 'hotel',
    return_date: trip.departure_date,
  }
  expect(resubmitRequest.safeParse({ ...split, revision: 2 }).success).toBe(true)
  for (const patch of [
    { project_ids: [] },
    { employee_ids: [] },
    { project_ids: [project, project] },
    { project_revisions: { [emp]: 1 } },
    { departure_time: '24:00' },
    { origin: '12' },
    { return_date: '2026-12-20' },
    { same_vehicle: false },
    { common_type: null },
    { execution_type: 'car' },
    { transfer_type: 'van' },
    { needs_lodging: true },
    { needs_allowance: false },
    { allowances: [] },
    { allowances: [{ employee_id: project, requested_cents: '100' }] },
    { allowances: trip.allowances.concat(trip.allowances) },
    { org_id: emp },
    { kind: 'mixed' },
    { file_ids: [project] },
  ]) {
    expect(createRequest.safeParse({ ...trip, ...patch }).success).toBe(false)
  }
  for (const cents of ['0', '-1', '1.1', '9223372036854775808', '10000000000000000000'])
    expect(positiveCents.safeParse(cents).success).toBe(false)
  expect(positiveCents.parse('9223372036854775807')).toBe('9223372036854775807')
  const assign = { vehicle_id: project, transport: 'company_vehicle' }
  for (const stages of [['common'], ['transfer', 'execution'], ['execution', 'transfer']])
    expect(
      decideRequest.safeParse({
        revision: 3,
        decision: 'approve',
        assignments: stages.map((stage) => ({ ...assign, stage })),
        reviewed_allowances: [{ allowance_id: emp, reviewed_cents: '10000' }],
      }).success,
    ).toBe(true)
  for (const stages of [[], ['common', 'transfer'], ['execution', 'execution'], ['other']])
    expect(
      decideRequest.safeParse({
        revision: 3,
        decision: 'approve',
        assignments: stages.map((stage) => ({ ...assign, stage })),
        reviewed_allowances: [],
      }).success,
    ).toBe(false)
})
test('consulta valida resposta, escopo e cursor vinculado aos filtros e sessão', async () => {
  returned = { items: [summary, { ...summary, id: project }], total: 3 }
  const first = await call('?limit=1&scope=self')
  expect(first.status).toBe(200)
  expect(first.headers.get('Cache-Control')).toBe('private, no-store')
  const page = await first.json()
  expect(page.data).toHaveLength(1)
  expect(page.meta.total).toBe(3)
  returned = { items: [], total: 3 }
  expect((await call('?limit=1&scope=self&cursor=' + page.meta.next_cursor)).status).toBe(200)
  expect(JSON.parse(rows.mock.lastCall?.[1][4])).toMatchObject({ after: id, scope: 'self' })
  expect((await call('?limit=1&scope=org&cursor=' + page.meta.next_cursor)).status).toBe(400)
  for (const suffix of [
    '?cursor=bad',
    '?cursor=' + id,
    '?cursor=' + page.meta.next_cursor + '.extra',
    '?state=pending&state=returned',
    '?org_id=' + context,
  ])
    expect((await call(suffix)).status).toBe(400)
  expect((await call('?from=2026-12-31&to=2026-12-01')).status).toBe(422)
  for (const broken of [
    { items: [summary], total: 0 },
    { items: [{ secret: 'wrong' }], total: 1 },
  ]) {
    returned = broken
    expect((await call('')).status).toBe(503)
  }
  returned = detail
  expect((await (await call('/' + id)).json()).data).toEqual(detail)
  returned = { ...detail, id: project }
  expect((await call('/' + id)).status).toBe(503)
})
test('erros e limites preservam a resposta privada e os campos corrigíveis', async () => {
  for (const code of [
    'NOT_FOUND',
    'STALE_REVISION',
    'PROJECT_CHANGED',
    'STATE_CONFLICT',
    'IDEMPOTENCY_CONFLICT',
    'FEATURE_DISABLED',
    'ACTION_FORBIDDEN',
    'DEPENDENCY_UNAVAILABLE',
  ]) {
    dbError = new Error(code)
    const res = await call('/' + id)
    expect((await res.json()).error.code).toBe(code)
  }
  dbError = Object.assign(new Error('VALIDATION_FAILED'), { detail: 'project_ids' })
  expect((await (await call('', 'POST', trip)).json()).error.fields[0].path).toBe('project_ids')
  dbError = new Error('detalhe privado')
  expect((await (await call('/' + id)).json()).error.code).toBe('DEPENDENCY_UNAVAILABLE')
  dbError = undefined
  expect((await call('/' + id + '?test=1')).status).toBe(400)
  const invalidOrigins: Record<string, string>[] = [
    { Origin: 'https://outra.invalid' },
    { Host: 'outro.invalid' },
  ]
  for (const header of invalidOrigins)
    expect((await call('', 'POST', trip, header)).status).toBe(403)
  expect((await call('', 'POST', trip, { Cookie: '' })).status).toBe(401)
  expect((await call('', 'POST', { ...trip, org_id: id })).status).toBe(400)
  expect((await call('', 'POST', { ...trip, project_ids: [] })).status).toBe(422)
  expect((await call('', 'POST', trip, { 'Idempotency-Key': 'bad' })).status).toBe(422)
  expect((await call('', 'POST', trip, { 'X-SGI-Context': '' })).status).toBe(422)
  for (const bad of ['/invalid', '/' + id + '/unknown', '/:id'])
    expect((await call(bad)).status).toBe(404)
  expect((await call('', 'OPTIONS')).status).toBe(204)
  expect((await call('', 'DELETE')).status).toBe(405)
  expect(await (await call('/no', 'HEAD')).text()).toBe('')
  read.mockResolvedValue({ ...actor, view: { ...actor.view, role: 'platform' } })
  expect((await call('')).status).toBe(403)
  read.mockRejectedValue(new AccessError('RATE_LIMITED', 30))
  expect((await call('')).headers.get('Retry-After')).toBe('30')
})
