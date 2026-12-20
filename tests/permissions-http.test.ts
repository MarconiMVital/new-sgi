import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as groups from '@/app/api/v1/groups/[[...path]]/route'
import * as financial from '@/app/api/v1/permissions/financial-summary/route'
import * as permissions from '@/app/api/v1/permissions/route'
import * as accounts from '@/app/api/v1/accounts/[[...path]]/route'
import * as selectors from '@/app/api/v1/selectors/[[...path]]/route'
import { AccessError } from '@/lib/auth/contracts'

const { rows, read } = vi.hoisted(() => ({ rows: vi.fn(), read: vi.fn() }))
vi.mock('@/lib/auth/database', () => ({ db: { rows } }))
vi.mock('@/lib/auth/sessions', () => ({ makeSessions: () => ({ read }) }))
const origin = 'http://127.0.0.1:3107'
const id = randomUUID(),
  person = randomUUID(),
  context = randomUUID(),
  key = randomUUID()
const session = {
  sid: randomUUID(),
  subject: randomUUID(),
  view: { context, org_id: randomUUID(), role: 'admin' },
}
const group = {
  id,
  name: 'Equipe',
  revision: 1,
  protected: false,
  exclusive_lead: false,
  template_code: null,
  deactivated: false,
  member_count: 1,
  grants: [],
  lead_account_id: null,
  waiting_count: null,
}
const member = {
  id: person,
  full_name: 'Pessoa',
  unit_id: randomUUID(),
  unit_name: 'Matriz',
  revision: 2,
  state: 'active',
  login_enabled: true,
}
let result: unknown
function request(
  path: string,
  method: 'GET' | 'HEAD' | 'POST' | 'OPTIONS' | 'PATCH' | 'PUT' | 'DELETE' = 'GET',
  body?: unknown,
  overrides: Record<string, string> = {},
) {
  const req = new NextRequest(new URL('/api/v1/' + path, origin), {
    method,
    headers: {
      origin,
      host: new URL(origin).host,
      cookie: 'sgi_session=' + 'a'.repeat(43),
      'content-type': 'application/json',
      'idempotency-key': key,
      'x-sgi-context': context,
      ...overrides,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const [resource, ...parts] = req.nextUrl.pathname.slice('/api/v1/'.length).split('/')
  const params = Promise.resolve(parts.length ? { path: parts } : {})
  if (resource === 'permissions')
    return (parts[0] === 'financial-summary' ? financial : permissions)[method](req)
  const route = resource === 'groups' ? groups : resource === 'accounts' ? accounts : selectors
  return route[method](req, { params })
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
test('despacha catálogo, detalhes e seletores administrativos sem expor dados extras', async () => {
  for (const [path, data, op] of [
    ['permissions', [{ code: 'report.read', scopes: ['org'] }], 'permissions.list'],
    ['groups/' + id, group, 'groups.get'],
    ['groups?id=' + id, group, 'groups.get'],
    ['groups/lead', { ...group, exclusive_lead: true, protected: true }, 'groups.lead'],
    ['groups/' + id + '/members', [member], 'members.list'],
    [
      'accounts/administrators',
      [{ ...member, can_remove: false, removal_block: 'self' }],
      'admins.list',
    ],
    ['permissions/financial-summary', { missing_report_read: 2 }, 'finance.summary'],
    ['selectors/accounts?purpose=administrator', [member], 'selectors.accounts'],
  ] as const) {
    result = data
    const r = await request(path)
    expect(r.status).toBe(200)
    expect(r.headers.get('cache-control')).toBe('private, no-store')
    expect((await r.json()).data).toEqual(data)
    expect(rows.mock.lastCall?.[1].slice(0, 3)).toEqual([session.sid, session.subject, op])
  }
  result = { ...group, org_id: id }
  expect((await request('groups/' + id)).status).toBe(503)
  result = { ...group, id: person }
  expect((await request('groups/' + id)).status).toBe(503)
  result = [group, { ...group, id: person }]
  const page = await (await request('groups?limit=1')).json()
  expect(page.data).toEqual([group])
  result = []
  expect((await request('groups?limit=1&cursor=' + page.meta.next_cursor)).status).toBe(200)
  expect((await request('groups?q=outro&limit=1&cursor=' + page.meta.next_cursor)).status).toBe(400)
  expect(
    (await request('groups/' + id + '/members?limit=1&cursor=' + page.meta.next_cursor)).status,
  ).toBe(400)
  result = [{ id }]
  expect((await request('groups')).status).toBe(503)
})
test('comandos usam a chave da intenção, revisão e alvos corretos', async () => {
  const revision = { revision: 1 }
  for (const [path, method, body, op, first, second] of [
    [
      'groups',
      'POST',
      { name: 'Equipe', grants: [{ permission: 'service.write', scope: 'unit', unit_id: person }] },
      'groups.create',
      null,
      null,
    ],
    ['groups/' + id, 'PATCH', { ...revision, grants: [] }, 'groups.update', id, null],
    ['groups/' + id + '/deactivations', 'POST', revision, 'groups.deactivate', id, null],
    ['groups/' + id + '/members/' + person, 'PUT', revision, 'members.add', id, person],
    ['groups/' + id + '/members/' + person, 'DELETE', revision, 'members.remove', id, person],
    [
      'groups/' + id + '/lead',
      'PUT',
      { ...revision, expected_member_id: null, next_member_id: person },
      'lead.set',
      id,
      null,
    ],
    ['accounts/' + person + '/administrator', 'PUT', revision, 'admins.add', person, null],
    ['accounts/' + person + '/administrator', 'DELETE', revision, 'admins.remove', person, null],
  ] as const) {
    result = {
      id: first ?? id,
      revision: 2,
      ...(op.startsWith('admins.') ? { administrator: op === 'admins.add' } : {}),
      ...(op.startsWith('members.')
        ? { group_id: first, account_id: second, active: op === 'members.add' }
        : {}),
      ...(op === 'lead.set' ? { lead_account_id: person, waiting_count: 0 } : {}),
    }
    const r = await request(path, method, body)
    expect(r.status).toBe(op === 'groups.create' ? 201 : 200)
    const args = rows.mock.lastCall?.[1]
    expect(JSON.parse(args[5])).toEqual(body)
    expect(args).toEqual([session.sid, session.subject, op, first, second, expect.any(String), key])
    expect(read).toHaveBeenLastCalledWith('a'.repeat(43), false, true, context)
  }
})
test('rejeita entradas desconhecidas e falhas de escopo no servidor', async () => {
  expect((await request('groups/' + id + '/other')).status).toBe(404)
  expect((await request('groups/:id')).status).toBe(404)
  expect((await request('groups?org_id=' + id)).status).toBe(400)
  expect((await request('groups?q=a&q=b')).status).toBe(400)
  expect((await request('groups?id=' + id + '&q=a')).status).toBe(400)
  expect((await request('selectors/accounts?purpose=all')).status).toBe(422)
  expect((await request('permissions', 'OPTIONS')).headers.get('allow')).toBe('GET, OPTIONS')
  expect((await request('permissions', 'POST', {})).status).toBe(405)
  expect((await request('groups', 'GET', undefined, { cookie: '' })).status).toBe(401)
  expect((await request('groups', 'POST', {}, { origin: 'http://outra.invalid' })).status).toBe(403)
  expect((await request('groups', 'POST', {}, { host: 'outra.invalid' })).status).toBe(403)
  expect((await request('groups', 'POST', { name: 'Equipe', grants: [], org_id: id })).status).toBe(
    400,
  )
  expect(
    (
      await request('groups', 'POST', {
        name: 'Equipe',
        grants: [{ permission: 'service.write', scope: 'unit' }],
      })
    ).status,
  ).toBe(422)
  expect(
    (
      await request('groups', 'POST', {
        name: 'Equipe',
        grants: [{ permission: 'report.read', scope: 'org', unit_id: id }],
      })
    ).status,
  ).toBe(422)
  expect(
    (await request('groups/' + id + '/lead', 'PUT', { revision: 1, next_member_id: null })).status,
  ).toBe(422)
  expect((await request('groups/' + id, 'PATCH', { revision: 1 })).status).toBe(422)
  expect(
    (
      await request(
        'groups/' + id + '/members/' + person,
        'DELETE',
        { revision: 1 },
        { 'idempotency-key': '' },
      )
    ).status,
  ).toBe(422)
  read.mockResolvedValueOnce({ ...session, view: { ...session.view, role: 'member' } })
  expect((await request('groups')).status).toBe(403)
  read.mockRejectedValueOnce(new AccessError('RATE_LIMITED', 20))
  expect((await request('groups')).headers.get('retry-after')).toBe('20')
  for (const code of ['LEAD_CONFLICT', 'STALE_REVISION', 'LAST_ADMIN', 'IDEMPOTENCY_CONFLICT']) {
    rows.mockResolvedValueOnce([{ count: 1, wait: 1 }]).mockRejectedValueOnce(Error(code))
    const r = await request('groups/' + id + '/lead', 'PUT', {
      revision: 1,
      next_member_id: null,
      expected_member_id: person,
    })
    expect(r.status).toBe(409)
    expect((await r.json()).error.code).toBe(code)
  }
})

test('confere os dois alvos da associação na resposta e protege a projeção de Admin', async () => {
  result = { id, revision: 4, group_id: id, account_id: randomUUID(), active: false }
  const path = 'groups/' + id + '/members/' + person
  expect((await request(path, 'DELETE', { revision: 3 })).status).toBe(503)
  result = { id, revision: 4, group_id: randomUUID(), account_id: person, active: false }
  expect((await request(path, 'DELETE', { revision: 3 })).status).toBe(503)
  result = [member]
  expect((await request('accounts/administrators')).status).toBe(503)
  result = { missing_report_read: -1 }
  expect((await request('permissions/financial-summary')).status).toBe(503)
  read.mockResolvedValueOnce({ ...session, view: { ...session.view, role: 'member' } })
  expect((await request('permissions/financial-summary')).status).toBe(403)
  read.mockRejectedValueOnce(new AccessError('AUTH_REQUIRED'))
  expect((await request('selectors/accounts?purpose=lead')).status).toBe(401)
  expect((await request('selectors/accounts?purpose=lead&org_id=' + id)).status).toBe(400)
  expect(
    (
      await request(
        'groups/' + id + '/members/' + person,
        'DELETE',
        { revision: 3 },
        { 'x-sgi-context': '-' },
      )
    ).status,
  ).toBe(422)
})

test('aceita grupos com várias filiais e conserva o limite estrito nos comandos pequenos', async () => {
  result = { id, revision: 2 }
  const grants = Array.from({ length: 200 }, () => ({
    permission: 'service.write',
    scope: 'unit',
    unit_id: randomUUID(),
  }))
  const change = { revision: 1, grants }
  expect(Buffer.byteLength(JSON.stringify(change))).toBeGreaterThan(16384)
  expect((await request('groups/' + id, 'PATCH', change)).status).toBe(200)
  expect((await request('groups/' + id + '/deactivations', 'POST', change)).status).toBe(400)
  expect(
    (
      await request('groups', 'POST', {
        name: 'Equipe',
        grants: [],
        extra: 'x'.repeat(1024 * 1024),
      })
    ).status,
  ).toBe(400)
})
