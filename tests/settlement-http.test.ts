import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as collection from '@/app/api/v1/settlements/route'
import * as allowances from '@/app/api/v1/allowances/[[...path]]/route'
import * as selectors from '@/app/api/v1/selectors/[[...path]]/route'
import { settlementDetail, settlementRecord } from '@/lib/settlements/contracts'

const { rows, read } = vi.hoisted(() => ({ rows: vi.fn(), read: vi.fn() }))
vi.mock('@/lib/auth/database', () => ({ db: { rows } }))
vi.mock('@/lib/auth/sessions', () => ({ makeSessions: () => ({ read }) }))
const origin = 'http://127.0.0.1:3107'
const id = randomUUID()
const actor = {
  sid: randomUUID(),
  subject: randomUUID(),
  view: { org_id: randomUUID(), context: randomUUID(), role: 'member' },
}
const key = randomUUID()
const option = {
  id,
  employee_name: 'Beneficiária',
  revision: 3,
  authorized_cents: '10000',
  used_cents: '8500',
  returned_cents: null,
}
const item = { ...option, departure_date: '2026-01-30', request_id: randomUUID() }
const recorded = {
  id: randomUUID(),
  previous_id: null,
  sequence: 1,
  revision: 3,
  authorized_cents: '10000',
  used_cents: '8500',
  returned_cents: null,
  return_note: null,
  recorded_at: '2026-02-02T15:00:00Z',
  author_name: 'Financeiro',
}
const detail = { ...item, final_cents: '10000', supplements: [], history: [recorded] }
const detailPath = 'allowances/' + id + '/settlements'
const selectorPath = 'selectors/allowances?purpose=settlement'
const input = { revision: 2, used_cents: '8500' }
type Method = 'GET' | 'POST' | 'HEAD' | 'OPTIONS' | 'PUT'
let result: unknown
let failure: Error | undefined
async function call(
  path: string,
  method: Method = 'GET',
  body?: object,
  headers: Record<string, string> = {},
) {
  const req = new NextRequest(origin + '/api/v1/' + path, {
    method,
    headers: {
      host: '127.0.0.1:3107',
      origin,
      cookie: 'sgi_session=' + 'x'.repeat(43),
      'x-sgi-context': actor.view.context,
      'Idempotency-Key': key,
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body && JSON.stringify(body),
  })
  const [area, ...parts] = req.nextUrl.pathname.slice('/api/v1/'.length).split('/')
  if (area === 'settlements') return collection[method](req)
  const handle = area === 'selectors' ? selectors[method] : allowances[method]
  return handle(req, { params: Promise.resolve({ path: parts }) })
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('SGI_APP_ORIGIN', origin)
  vi.stubEnv('SGI_OTP_PEPPER', 'a'.repeat(64))
  read.mockResolvedValue(actor)
  failure = undefined
  result = detail
  rows.mockImplementation(async (sql: string) => {
    if (sql.includes('auth_limits')) return [{ count: 1, wait: 1 }]
    if (failure) throw failure
    return [{ result }]
  })
})
afterEach(() => vi.unstubAllEnvs())

test('declara inclusive zero, transporta centavos sem truncar e distingue total omitido', async () => {
  result = option
  for (const body of [
    input,
    { ...input, used_cents: '0' },
    { ...input, used_cents: '9223372036854775807' },
    { ...input, returned_cents: '1500', return_note: 'Devolução externa' },
  ]) {
    result = {
      ...option,
      authorized_cents: body.used_cents === '9223372036854775807' ? body.used_cents : '10000',
      used_cents: body.used_cents,
      returned_cents: 'returned_cents' in body ? body.returned_cents : null,
    }
    const response = await call(detailPath, 'POST', body)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect((await response.json()).data).toEqual(result)
    expect(rows.mock.lastCall?.[0]).toContain('sgi.settlement_command')
    expect(rows.mock.lastCall?.[1]).toEqual([
      actor.sid,
      actor.subject,
      'settlements.record',
      id,
      JSON.stringify(body),
      key,
    ])
  }
  for (const v of [null, '', 0, '00', '1.0', '-1', '9223372036854775808']) {
    expect(settlementRecord.safeParse({ ...input, used_cents: v }).success).toBe(false)
    expect(settlementRecord.safeParse({ ...input, returned_cents: v }).success).toBe(false)
  }
  for (const [body, status] of [
    [{ revision: 1 }, 422],
    [{ ...input, org_id: id }, 400],
    [{ ...input, revision: 0 }, 422],
    [{ ...input, return_note: '  ' }, 422],
  ] as const)
    expect((await call(detailPath, 'POST', body)).status).toBe(status)
})
test('autoriza cada operação no gateway e mantém a resposta do escritor mínima', async () => {
  const old = await call(detailPath)
  expect((await old.json()).data).toEqual(detail)
  expect(rows.mock.lastCall?.[1][2]).toBe('settlements.get')
  result = detail
  expect((await call(detailPath, 'POST', input)).status).toBe(503)
  result = { items: [{ ...option, used_cents: '0' }] }
  const chosen = await call(selectorPath + '&id=' + id.toUpperCase())
  expect((await chosen.json()).meta).toEqual({ request_id: expect.any(String), next_cursor: null })
  expect(rows.mock.lastCall?.[1][2]).toBe('settlements.options')
  expect(JSON.parse(rows.mock.lastCall?.[1][4])).toEqual({ limit: 26, id })
  result = { items: [option], total: 1 }
  expect((await call(selectorPath)).status).toBe(503)
  result = { items: [detail] }
  expect((await call(selectorPath)).status).toBe(503)
  result = { items: [{ ...option, id: randomUUID() }] }
  expect((await call(selectorPath + '&id=' + id)).status).toBe(503)
  result = { ...detail, id: randomUUID() }
  expect((await call(detailPath)).status).toBe(503)
  result = { ...option, used_cents: null }
  expect((await call(detailPath, 'POST', input)).status).toBe(503)
})
test('assina paginação e confere o filtro, a sessão, o tipo de leitura e os totais', async () => {
  result = { items: [item, { ...item, id: randomUUID() }], total: 2 }
  const path = 'settlements?limit=1&state=recorded&month=2026-01&q=Ana'
  const { data, meta } = await (await call(path)).json()
  expect(data).toEqual([item])
  expect(meta.total).toBe(2)
  expect(rows.mock.lastCall?.[1][2]).toBe('settlements.list')
  const page = path + '&cursor=' + meta.next_cursor
  result = { items: [], total: 2 }
  expect((await call(page)).status).toBe(200)
  expect(JSON.parse(rows.mock.lastCall?.[1][4])).toMatchObject({
    after: id,
    limit: 2,
    q: 'Ana',
    month: '2026-01',
    state: 'recorded',
  })
  expect((await call(page.replace('2026-01', '2026-02'))).status).toBe(400)
  expect((await call(selectorPath + '&cursor=' + meta.next_cursor)).status).toBe(400)
  read.mockResolvedValue({ ...actor, view: { ...actor.view, context: randomUUID() } })
  expect((await call(page)).status).toBe(400)
  result = { items: [item], total: 0 }
  expect((await call('settlements')).status).toBe(503)
  for (const path of ['settlements?org_id=' + id, 'settlements?q=1&q=2', detailPath + '?id=' + id])
    expect((await call(path)).status).toBe(400)
  expect((await call('settlements?month=2026-13')).status).toBe(422)
  expect((await call('selectors/allowances')).status).toBe(422)
})
test('valida capa, uso e total devolvido de cada revisão antes de mostrar o histórico', () => {
  const second = {
    ...recorded,
    id: randomUUID(),
    previous_id: recorded.id,
    revision: 4,
    sequence: 2,
    returned_cents: '1500',
    return_note: 'Devolução fora do SGI',
  }
  const history = [second, recorded]
  const regular = {
    ...detail,
    revision: 5,
    returned_cents: '1500',
    history,
    authorized_cents: '11000',
    supplements: [
      { amount_cents: '1000', authorized_at: recorded.recorded_at, author_name: 'Avaliadora' },
    ],
  }
  expect(settlementDetail.safeParse(regular).success).toBe(true)
  expect(settlementDetail.safeParse({ ...detail, used_cents: null, history: [] }).success).toBe(
    true,
  )
  for (const patch of [
    { history: [] },
    { history: [{ ...second, previous_id: null }, recorded] },
    { history: [{ ...second, sequence: 5 }, recorded] },
    { used_cents: '8501' },
    { returned_cents: '0' },
    { history: [second, { ...recorded, revision: 6 }] },
    { history: [second, { ...recorded, returned_cents: '2000' }] },
    { revision: 3 },
    { authorized_cents: '12000' },
    { authorized_cents: 'inválido' },
    { used_cents: null },
    { returned_cents: '15000' },
  ])
    expect(settlementDetail.safeParse({ ...regular, ...patch }).success).toBe(false)
})
test('recusa acesso e comandos concorrentes e expõe somente a diferença autorizada no excedente', async () => {
  for (const [code, status] of [
    ['ACTION_FORBIDDEN', 403],
    ['NOT_FOUND', 404],
    ['IDEMPOTENCY_CONFLICT', 409],
    ['STALE_REVISION', 409],
  ] as const) {
    failure = new Error(code)
    expect((await call(detailPath, 'POST', input)).status).toBe(status)
  }
  failure = Object.assign(new Error('SUPPLEMENT_REQUIRED'), { detail: '1000' })
  const short = await call(detailPath, 'POST', input)
  expect(short.status).toBe(409)
  expect((await short.json()).error).toMatchObject({
    code: 'SUPPLEMENT_REQUIRED',
    missing_cents: '1000',
  })
  failure = Object.assign(new Error('SUPPLEMENT_REQUIRED'), { detail: 'informação interna' })
  expect(await (await call(detailPath, 'POST', input)).text()).not.toContain('informação interna')
  failure = Object.assign(new Error('VALIDATION_FAILED'), { detail: 'returned_cents' })
  expect((await (await call(detailPath, 'POST', input)).json()).error.fields).toEqual([
    { path: 'returned_cents', code: 'invalid_value' },
  ])
  expect((await call(detailPath, 'GET', undefined, { cookie: '' })).status).toBe(401)
  expect((await call(detailPath, 'POST', input, { origin: 'https://outra.invalid' })).status).toBe(
    403,
  )
  expect((await call(detailPath, 'POST', input, { 'x-sgi-context': '' })).status).toBe(422)
  expect((await call(detailPath, 'POST', input, { 'idempotency-key': '' })).status).toBe(422)
  expect((await call('allowances/sem-referencia/settlements')).status).toBe(404)
  expect((await call('settlements', 'POST')).status).toBe(405)
  expect((await call(detailPath, 'OPTIONS')).headers.get('allow')).toBe('GET, POST, OPTIONS')
  expect((await call(selectorPath, 'OPTIONS')).status).toBe(204)
})
