import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AccessError } from '@/lib/auth/contracts'
const flow = vi.hoisted(() => ({
  signIn: vi.fn(),
  start: vi.fn(),
  resend: vi.fn(),
  verify: vi.fn(),
  cancel: vi.fn(),
  save: vi.fn(),
}))
const session = vi.hoisted(() => ({
  read: vi.fn(),
  active: vi.fn(),
  rights: vi.fn(),
  rightsRevision: vi.fn(),
  suspended: vi.fn(),
  logout: vi.fn(),
  changeStatus: vi.fn(),
  provision: vi.fn(),
}))
vi.mock('@/lib/auth/challenges', () => ({ makeChallenges: () => flow }))
vi.mock('@/lib/auth/sessions', () => ({ makeSessions: () => session }))
import { GET, POST } from '@/app/api/v1/[...path]/route'
const origin = 'http://127.0.0.1:3107',
  token = 'a'.repeat(43),
  context = randomUUID(),
  user = randomUUID(),
  sid = randomUUID()
const view = {
  context,
  org_id: randomUUID(),
  unit_id: randomUUID(),
  role: 'member',
  employee_name: 'Nome',
  company_name: 'Empresa',
}
function request(path: string, data?: unknown, headers: Record<string, string> = {}, query = '') {
  const method = data === undefined ? 'GET' : 'POST'
  const req = new NextRequest(origin + '/api/v1/' + path + query, {
    method,
    headers: { host: new URL(origin).host, origin, 'content-type': 'application/json', ...headers },
    body: method === 'GET' ? undefined : JSON.stringify(data),
  })
  return (method === 'GET' ? GET : POST)(req, {
    params: Promise.resolve({ path: path.split('/') }),
  })
}
const rights = {
  permissions_revision: 'a',
  permissions: { admin: false, lead: false, actions: [] },
}
const cookies = { cookie: 'sgi_session=' + token, 'x-sgi-context': context }
const globalCookies = { ...cookies, cookie: 'sgi_platform=' + token }
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('SGI_APP_ORIGIN', origin)
  session.rights.mockResolvedValue({ ...view, ...rights })
  session.rightsRevision.mockResolvedValue(rights.permissions_revision)
  session.read.mockResolvedValue({ sid, subject: user, view })
})
afterEach(() => vi.unstubAllEnvs())
test('origem, retorno, método, tipo e tamanho dos dados são verificados no limite', async () => {
  const data = { company_code: 'emp', email: 'a@sgi.example', password: 'abc' }
  expect((await request('auth/login', data, { origin: 'https://example.invalid' })).status).toBe(
    403,
  )
  expect(
    (await request('auth/login', data, {}, '?redirect_to=https://example.invalid')).status,
  ).toBe(400)
  expect((await request('auth/login', { ...data, org_id: randomUUID() })).status).toBe(400)
  expect((await request('auth/login', data, { 'content-type': 'text/plain' })).status).toBe(400)
  expect((await request('auth/login', 'x'.repeat(18000))).status).toBe(400)
  expect((await request('auth/callback')).status).toBe(404)
  for (const body of [null, '{']) {
    const r = new NextRequest(origin + '/api/v1/auth/login', {
      method: 'POST',
      headers: { host: new URL(origin).host, origin, 'content-type': 'application/json' },
      body,
    })
    expect((await POST(r, { params: Promise.resolve({ path: ['auth', 'login'] }) })).status).toBe(
      400,
    )
  }
  expect(flow.signIn).not.toHaveBeenCalled()
  flow.signIn.mockRejectedValueOnce(new AccessError('RATE_LIMITED', 60))
  const limited = await request('auth/login', data)
  expect(limited.headers.get('retry-after')).toBe('60')
  flow.signIn.mockRejectedValueOnce(Error('privado'))
  expect((await request('auth/login', data)).status).toBe(503)
})
test('login comum instala cookie opaco e a senha do Admin deixa só o challenge', async () => {
  const data = { company_code: 'EMP', email: 'a@sgi.example', password: 'abc' }
  flow.signIn.mockResolvedValueOnce({ kind: 'session', token, role: 'member' })
  const result = await request('auth/login', data)
  expect(await result.json()).toEqual({ kind: 'session', destination: '/workspace' })
  expect(result.headers.get('set-cookie')).toMatch(/sgi_session=.+HttpOnly/i)
  expect(result.headers.get('cache-control')).toBe('private, no-store')
  flow.signIn.mockResolvedValueOnce({ kind: 'challenge', challenge_id: token, resend_after: 60 })
  vi.stubEnv('VERCEL', '1')
  const global = await request(
    'platform/auth/login',
    { email: data.email, password: data.password },
    { 'x-vercel-forwarded-for': '192.0.2.3' },
  )
  expect(global.status).toBe(202)
  expect(global.headers.get('set-cookie')).toBeNull()
  expect(flow.signIn).toHaveBeenLastCalledWith(null, data.email, data.password, '192.0.2.3')
})
test('emissão, reenvio, cancelamento, grant de senha e OTP exclusivo da plataforma', async () => {
  const h = 'auth/challenges/' + token
  flow.start.mockResolvedValue({ kind: 'challenge', challenge_id: token })
  flow.resend.mockResolvedValue({ kind: 'challenge', challenge_id: token })
  expect(
    (
      await request('auth/challenges', {
        company_code: 'EMP',
        email: 'n@sgi.example',
        purpose: 'activate',
      })
    ).status,
  ).toBe(202)
  expect((await request(h + '/resend', {})).status).toBe(202)
  flow.cancel.mockResolvedValue({ kind: 'done' })
  expect((await request(h + '/cancel', {})).status).toBe(200)
  flow.verify.mockResolvedValueOnce({ kind: 'password', grant: token })
  const grant = await request(h + '/verify', { code: '000001' })
  expect(await grant.json()).toEqual({ kind: 'password' })
  expect(grant.headers.get('set-cookie')).toContain('Path=/api/v1/auth/password')
  const d = { password: 'a1234567', confirmation: 'a1234567' }
  expect((await request('auth/password', d)).status).toBe(422)
  flow.save.mockResolvedValue({ kind: 'done' })
  expect(
    (
      await request('auth/password', d, { cookie: 'sgi_setup=' + token, 'x-sgi-attempt': token })
    ).headers.get('set-cookie'),
  ).toContain('Max-Age=0')
  flow.verify.mockResolvedValueOnce({ kind: 'linked' })
  expect(await (await request(h + '/verify', { code: '012345' })).json()).toEqual({
    kind: 'linked',
  })
  flow.verify.mockResolvedValueOnce({ kind: 'session', role: 'platform', token })
  const result = await request('platform/' + h + '/verify', { code: '012345' })
  expect(await result.json()).toEqual({ kind: 'session', destination: '/platform/companies' })
  expect(result.headers.get('set-cookie')).toContain('sgi_platform=')
})
test('dados, mutações e replay de logout exigem o contexto e acesso vigentes', async () => {
  expect((await request('me')).status).toBe(401)
  expect((await request('auth/refresh', {}, { cookie: cookies.cookie })).status).toBe(400)
  expect(await (await request('me', undefined, cookies)).json()).toEqual({ ...view, ...rights })
  expect((await request('auth/refresh', {}, cookies)).status).toBe(200)
  expect((await request('me/activity', {}, cookies)).status).toBe(200)
  for (const change of ['suspensions', 'reactivations'])
    expect(
      (await request('platform/companies/' + user + '/' + change, {}, globalCookies)).status,
    ).toBe(404)
  expect((await request('companies/' + user + '/suspensions', {}, cookies)).status).toBe(404)
  expect((await request('auth/logout', {}, cookies)).headers.get('set-cookie')).toContain(
    'Max-Age=0',
  )
})
test('o stream privado encerra na revogação e libera a consulta quando cancelado', async () => {
  session.suspended.mockResolvedValueOnce(true)
  session.rightsRevision.mockResolvedValueOnce(null)
  const stream = await request('me/events', undefined, cookies, '?context=' + context)
  expect(stream.headers.get('content-type')).toBe('text/event-stream')
  expect(await stream.text()).toContain('event: revoked\ndata: {"reason":"suspended"}')
  session.rightsRevision.mockRejectedValueOnce(new Error())
  const unavailable = await request('me/events', undefined, cookies, '?context=' + context)
  expect(await unavailable.text()).toBe('')
  session.rightsRevision.mockResolvedValueOnce('novo')
  const next = await request('me/events', undefined, cookies, '?context=' + context)
  const reader = next.body!.getReader()
  expect(new TextDecoder().decode((await reader.read()).value)).toContain(
    'event: verified\ndata: {"permissions_revision":"novo"}',
  )
  await reader.cancel()
})

test('atividade informa suspensão apenas para o cookie e o contexto da sessão da empresa', async () => {
  session.read.mockRejectedValue(new AccessError('AUTH_REQUIRED'))
  session.suspended.mockImplementation(
    async (handle, expected) => handle === token && expected === context,
  )
  const denied = await request('me/activity', {}, cookies)
  expect(denied.status).toBe(403)
  expect(await denied.json()).toMatchObject({ code: 'COMPANY_SUSPENDED' })
  expect(session.read).toHaveBeenCalledWith(token, false, true, context)

  for (const different of [
    { ...cookies, 'x-sgi-context': randomUUID() },
    { ...cookies, cookie: 'sgi_session=' + 'b'.repeat(43) },
  ]) {
    const other = await request('me/activity', {}, different)
    expect(other.status).toBe(401)
    expect(await other.json()).toMatchObject({ code: 'AUTH_REQUIRED' })
  }
  session.suspended.mockClear()
  expect((await request('platform/me/activity', {}, globalCookies)).status).toBe(401)
  expect((await request('me/activity', {}, { cookie: cookies.cookie })).status).toBe(400)
  expect(session.suspended).not.toHaveBeenCalled()
})

test('a troca vincula os três comandos ao propósito e isola o grant de primeira senha', async () => {
  const headers = { 'x-sgi-attempt': token }
  flow.resend.mockResolvedValue({ kind: 'challenge' })
  expect((await request('auth/change-login/resend', {}, headers)).status).toBe(202)
  expect(flow.resend).toHaveBeenCalledWith(token, 'change_login', 'local')
  flow.verify.mockResolvedValue({ kind: 'password', grant: token })
  const checked = await request('auth/change-login/verify', { code: '012345' }, headers)
  expect(flow.verify).toHaveBeenCalledWith(token, '012345', 'change_login')
  expect(checked.headers.get('set-cookie')).toContain('Path=/api/v1/auth/change-login/password')
  const body = { password: 'Titular123', confirmation: 'Titular123' }
  expect(
    (
      await request('auth/change-login/password', body, {
        ...headers,
        cookie: 'sgi_setup=' + token,
      })
    ).status,
  ).toBe(422)
  flow.save.mockResolvedValue({ kind: 'done' })
  expect(
    (
      await request('auth/change-login/password', body, {
        ...headers,
        cookie: 'sgi_change_setup=' + token,
      })
    ).status,
  ).toBe(200)
  expect(flow.save).toHaveBeenCalledWith(token, token, 'Titular123', 'change_login')
})

test('o retrato interno usa a mesma revisão para unidade e direitos e trata revogação durante a leitura', async () => {
  const updatedUnit = randomUUID()
  session.rights.mockResolvedValueOnce({ ...view, ...rights, unit_id: updatedUnit })
  expect((await (await request('me', undefined, cookies)).json()).unit_id).toBe(updatedUnit)
  session.rights.mockRejectedValueOnce(new AccessError('AUTH_REQUIRED'))
  expect((await request('me', undefined, cookies)).status).toBe(401)
  session.rights.mockRejectedValueOnce(new AccessError('AUTH_REQUIRED'))
  session.suspended.mockResolvedValueOnce(true)
  expect(await (await request('me', undefined, cookies)).json()).toMatchObject({
    code: 'COMPANY_SUSPENDED',
  })
  session.rights.mockRejectedValueOnce(new Error('falha de banco'))
  expect((await request('me', undefined, cookies)).status).toBe(503)
})
