import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as routes from '@/app/api/v1/requests/[[...path]]/route'
import {
  createRequest,
  decideRequest,
  positiveCents,
  legacyRequestDetail,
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
      'X-SGI-Request-View': '3',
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
  expect(JSON.parse(rows.mock.lastCall?.[1][2])).toMatchObject({ after: id, scope: 'self' })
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

test('aprovação e criação direta aceitam as quatro escolhas e vinculam UUID somente à frota', () => {
  for (const transport of ['company_vehicle', 'rental', 'bus', 'requester_vehicle']) {
    const choice = {
      stage: 'common',
      transport,
      ...(transport === 'company_vehicle' ? { vehicle_id: emp } : {}),
    }
    const assignments = [choice]
    expect(createRequest.safeParse({ ...trip, assignments, reviewed_allowances: [] }).success).toBe(
      true,
    )
    expect(
      decideRequest.safeParse({
        decision: 'approve',
        revision: 1,
        assignments,
        reviewed_allowances: [],
      }).success,
    ).toBe(true)
    const invalid =
      transport === 'company_vehicle'
        ? { stage: 'common', transport }
        : { ...choice, vehicle_id: emp }
    expect(createRequest.safeParse({ ...trip, assignments: [invalid] }).success).toBe(false)
  }
})
test('gateway da viagem valida escopo do recurso e preserva revisão, instante e decimais', async () => {
  const tripResult = { ...result, state: 'approved' }
  returned = tripResult
  const prefix = '/' + id + '/'
  const selection = {
    revision: 1,
    assignment_id: key,
    vehicle_id: emp,
    effective_at: '2026-12-20T12:00:00-03:00',
    reason: 'Troca na etapa',
  }
  const entries = [{ project_id: project, km: '30.125' }]
  const usage = { revision: 1, entries }
  const day = '2026-12-20'
  for (const [operation, method, suffix, body, input] of [
    ['replace', 'POST', 'transport-replacements', selection, selection],
    ['usage', 'PUT', 'usage/' + day + '/' + emp, usage, { ...usage, day, vehicle_id: emp }],
    [
      'extend',
      'PUT',
      'extension',
      { revision: 1, extended_until: day },
      { revision: 1, extended_until: day },
    ],
    [
      'finish',
      'PUT',
      'final-date',
      { revision: 1, final_date: day },
      { revision: 1, final_date: day },
    ],
  ] as const) {
    expect((await call(prefix + suffix, method, body)).status).toBe(200)
    expect(rows.mock.lastCall?.[0]).toContain('sgi.trip_command')
    expect(rows.mock.lastCall?.[1]).toEqual([
      actor.sid,
      actor.subject,
      'trips.' + operation,
      id,
      JSON.stringify(input),
      key,
    ])
    expect((await call(prefix + suffix, method, body, { Cookie: '' })).status).toBe(401)
  }
  for (const bad of ['-1', '0.0001', '1,0', '1e3', '1000000000', false]) {
    expect(
      (
        await call(prefix + 'usage/' + day + '/' + emp, 'PUT', {
          revision: 1,
          entries: [{ project_id: project, km: bad }],
        })
      ).status,
    ).toBe(422)
  }
  expect(
    (
      await call(prefix + 'usage/' + day + '/' + emp, 'PUT', {
        revision: 1,
        entries: [...entries, ...entries],
      })
    ).status,
  ).toBe(422)
  expect((await call(prefix + 'usage/2026-02-30/' + emp, 'PUT', usage)).status).toBe(422)
  expect((await call(prefix + 'usage/' + day + '/invalid', 'PUT', usage)).status).toBe(422)
  expect(
    (await call(prefix + 'transport-replacements', 'POST', { ...selection, reason: ' ' })).status,
  ).toBe(422)
  expect((await call(prefix + 'usage/' + day + '/' + emp, 'PUT', { ...usage, day })).status).toBe(
    400,
  )
})
test('aba anterior recebe a fotografia estrita e pagina somente os pedidos compatíveis', async () => {
  const legacy = { 'X-SGI-Request-View': '' }
  const line = {
    id,
    employee_id: emp,
    requested_cents: '12000',
    reviewed_cents: '10000',
    finance_state: 'awaiting_finance',
  }
  returned = { ...detail, allowances: [line] }
  const old = await call('/' + id, 'GET', undefined, legacy)
  expect(old.status).toBe(200)
  const photo = legacyRequestDetail.parse((await old.json()).data)
  expect(photo.allowances[0]).not.toHaveProperty('final_cents')
  expect(rows.mock.lastCall?.[0]).toContain('sgi.request_detail_v2')
  returned = { ...detail, allowances: [{ ...line, final_cents: null }] }
  expect((await call('/' + id, 'GET', undefined, legacy)).status).toBe(503)
  expect((await call('/' + id)).status).toBe(200)
  returned = { items: [summary], total: 1 }
  expect((await call('?scope=self', 'GET', undefined, legacy)).status).toBe(200)
  expect(rows.mock.lastCall?.[1][2]).toBe('requests.list')
  expect(JSON.parse(rows.mock.lastCall?.[1][4])).toMatchObject({ scope: 'self' })
})
test('leitor versionado e detalhe operacional validam a representação antes da resposta', async () => {
  returned = {
    ...detail,
    assignments: [
      {
        stage: 'common',
        transport: 'rental',
        vehicle_id: null,
        plate: null,
        make: null,
        model: null,
      },
    ],
  }
  expect((await call('/' + id)).status).toBe(200)
  expect(rows.mock.lastCall?.[0]).toContain('sgi.request_detail_v3')
  expect(rows.mock.lastCall?.[1]).toEqual([actor.sid, actor.subject, id])
  returned = {
    id,
    revision: 2,
    departure_date: '2026-12-20',
    departure_time: '09:00',
    return_date: null,
    extended_until: null,
    final_date: null,
    effective_end: null,
    status: 'in_progress',
    can_review: true,
    can_use: true,
    assignments: [],
    usage: [],
    projects: [],
    events: [],
  }
  expect((await call('/' + id + '/transport')).status).toBe(200)
  expect(rows.mock.lastCall?.[1][2]).toBe('trips.get')
  returned = result
  expect((await call('/' + id + '/transport')).status).toBe(503)
})

test('seletor de viagens usa projeção mínima, paginação própria e o total autorizado', async () => {
  const option = {
    id,
    departure_date: trip.departure_date,
    origin_label: 'São Paulo',
    destination_label: 'Campinas',
    can_use: true,
    can_review: false,
  }
  returned = { total: 2, items: [option, { ...option, id: project }] }
  const first = await call('/transport-options?limit=1')
  expect(first.status).toBe(200)
  const page = await first.json()
  expect(page.data).toEqual([option])
  expect(page.meta.total).toBe(2)
  expect(rows.mock.lastCall?.[0]).toContain('sgi.trip_options')
  returned = { total: 2, items: [{ ...option, id: project }] }
  expect((await call('/transport-options?limit=1&cursor=' + page.meta.next_cursor)).status).toBe(
    200,
  )
  expect(JSON.parse(rows.mock.lastCall?.[1][2])).toEqual({ after: id, limit: 2 })
  expect((await call('?limit=1&cursor=' + page.meta.next_cursor)).status).toBe(400)
  expect((await call('/transport-options?scope=org')).status).toBe(400)
  returned = { total: 1, items: [{ ...option, finance_state: 'awaiting_finance' }] }
  expect((await call('/transport-options')).status).toBe(503)
})
test('a versão 4 distingue prestação registrada por beneficiário e mantém a fotografia das outras versões', async () => {
  const current = { 'X-SGI-Request-View': '4' }
  const query = '?finance_state=recorded_settlement'
  returned = { items: [{ ...summary, finance_state: 'recorded_settlement' }], total: 1 }
  expect((await call(query, 'GET', undefined, current)).status).toBe(200)
  expect(rows.mock.lastCall?.[0]).toContain('sgi.request_list_v4')
  expect((await call(query)).status).toBe(400)
  expect((await call('')).status).toBe(503)
  const line = {
    id,
    employee_id: emp,
    requested_cents: '12000',
    reviewed_cents: '10000',
    final_cents: '10000',
    finance_state: 'approved',
    settlement_state: 'recorded',
  }
  returned = { ...detail, finance_state: 'recorded_settlement', allowances: [line] }
  expect((await call('/' + id, 'GET', undefined, current)).status).toBe(200)
  expect(rows.mock.lastCall?.[0]).toContain('sgi.request_detail_v4')
  expect((await call('/' + id)).status).toBe(503)
  const previousLine = { ...line }
  Reflect.deleteProperty(previousLine, 'settlement_state')
  returned = { ...detail, allowances: [previousLine] }
  expect((await call('/' + id, 'GET', undefined, current)).status).toBe(503)
  expect((await call('/' + id)).status).toBe(200)
})

test('v5 valida e transmite materiais, preservando o segredo do rascunho no broker', async () => {
  const v5 = { 'X-SGI-Request-View': '5' }
  const file_id = randomUUID(),
    draft_handle = 'a'.repeat(64)
  const shipment = {
    transport_need: 'Refrigeração',
    items: [{ description: 'Amostras', quantity: 2 }],
    recipient_account_id: emp,
    attachments: [{ file_id, draft_handle }],
  }
  const common = {
    origin: trip.origin,
    destination: trip.destination,
    departure_date: trip.departure_date,
    departure_time: trip.departure_time,
    project_ids: [project],
  }
  const materials = { ...common, kind: 'materials', shipment }
  expect((await call('', 'POST', materials, v5)).status).toBe(201)
  expect(rows.mock.lastCall?.[0]).toContain('request_command_v5')
  const sqlBody = JSON.parse(rows.mock.lastCall?.[1][4])
  expect(sqlBody.shipment.attachments[0]).toEqual({
    file_id,
    draft_handle_digest: expect.stringMatching(/^[a-f0-9]{64}$/),
  })
  expect(sqlBody.shipment.attachments[0].draft_handle_digest).not.toBe(draft_handle)
  const optionalShipment = { ...shipment, attachments: undefined }
  expect((await call('', 'POST', { ...materials, shipment: optionalShipment }, v5)).status).toBe(
    201,
  )
  expect(JSON.parse(rows.mock.lastCall?.[1][4]).shipment.attachments).toEqual([])
  expect(
    (
      await call(
        '/' + id + '/resubmissions',
        'POST',
        {
          ...materials,
          revision: 3,
          shipment: optionalShipment,
        },
        v5,
      )
    ).status,
  ).toBe(200)
  expect(JSON.parse(rows.mock.lastCall?.[1][4]).shipment).not.toHaveProperty('attachments')
  expect(
    (
      await call(
        '/' + id + '/resubmissions',
        'POST',
        {
          ...materials,
          revision: 3,
          shipment: { ...shipment, attachments: [] },
        },
        v5,
      )
    ).status,
  ).toBe(200)
  expect(JSON.parse(rows.mock.lastCall?.[1][4]).shipment.attachments).toEqual([])
  expect((await call('', 'POST', { ...trip, kind: 'mixed', shipment }, v5)).status).toBe(201)
  for (const invalid of [
    { ...materials, employee_ids: [emp] },
    { ...materials, shipment: { ...shipment, items: [] } },
    { ...materials, shipment: { ...shipment, items: [{ description: 'Item', quantity: 0 }] } },
    { ...materials, shipment: { ...shipment, attachments: [{ file_id }, { file_id }] } },
    { ...materials, return_date: '2026-01-01' },
    { ...materials, kind: 'mixed' },
  ])
    expect((await call('', 'POST', invalid, v5)).status).toBeGreaterThanOrEqual(400)
  expect((await call('', 'POST', materials)).status).toBeGreaterThanOrEqual(400)
  expect(
    (
      await call(
        '/' + id + '/resubmissions',
        'POST',
        { ...materials, revision: 3, shipment: { ...shipment, sender_account_id: project } },
        v5,
      )
    ).status,
  ).toBe(400)
  returned = { items: [{ id: emp, name: 'Remetente' }], total: 1 }
  expect((await call('/shipment-parties?limit=2&q=Rem', 'GET', undefined, v5)).status).toBe(200)
  expect(rows.mock.lastCall?.[0]).toContain('request_shipment_parties')
  returned = { items: [{ ...summary, kind: 'mixed' }], total: 1 }
  expect((await call('', 'GET', undefined, v5)).status).toBe(200)
  expect(rows.mock.lastCall?.[0]).toContain('request_list_v5')
  returned = { ...detail, kind: 'people', shipment: null }
  expect((await call('/' + id, 'GET', undefined, v5)).status).toBe(200)
  expect(rows.mock.lastCall?.[0]).toContain('request_detail_v5')
})
