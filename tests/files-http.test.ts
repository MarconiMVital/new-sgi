import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { NextRequest } from 'next/server'
import * as route from '@/app/api/v1/files/[[...path]]/route'
import type * as authHttp from '@/lib/auth/http'
import { AccessError } from '@/lib/auth/contracts'
import { digest } from '@/lib/auth/vault'
import { maxRangeBytes } from '@/lib/files/contracts'
const { read, fileSession, rows } = vi.hoisted(() => ({
  read: vi.fn(),
  fileSession: vi.fn(),
  rows: vi.fn(),
}))
vi.mock('@/lib/auth/http', async (importOriginal) => ({
  ...(await importOriginal<typeof authHttp>()),
  sessions: { read, fileSession },
}))
vi.mock('@/lib/auth/database', () => ({ db: { rows } }))
const origin = 'http://127.0.0.1:3107',
  context = randomUUID(),
  id = randomUUID(),
  key = randomUUID()
const actor = {
  sid: randomUUID(),
  subject: randomUUID(),
  view: { org_id: randomUUID(), context, role: 'member' },
}
const input = {
  purpose: 'vehicle_document',
  name: 'CRLV.PDF',
  media_type: 'application/pdf',
  size_bytes: 10_000_000,
}
const object = {
  bucket: 'sgi-documents',
  object_key: 'internal-object',
  media_type: 'application/pdf',
  size_bytes: 4,
  name: 'CRLV.pdf',
  read_ticket: '2'.repeat(64),
}
const secret = 's'.repeat(43),
  token = 'sessao-testada'
let sqlResult: unknown
const send = vi.fn<typeof fetch>()
function req(
  path = '',
  method: keyof typeof route = 'POST',
  body?: unknown,
  extra: Record<string, string> = {},
) {
  if (method === 'dynamic') throw new Error('Método inválido')
  const request = new NextRequest(origin + '/api/v1/files' + path, {
    method,
    headers: {
      host: '127.0.0.1:3107',
      origin,
      'content-type': 'application/json',
      'idempotency-key': key,
      'x-sgi-context': context,
      cookie: 'sgi_session=' + 'a'.repeat(43),
      ...extra,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return route[method](request, {
    params: Promise.resolve({ path: request.nextUrl.pathname.split('/').slice(4).filter(Boolean) }),
  })
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('SGI_ENV', 'local')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:55421')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_teste')
  vi.stubEnv('SGI_APP_ORIGIN', origin)
  vi.stubEnv('SGI_OTP_PEPPER', '1'.repeat(64))
  vi.stubEnv('SGI_FILE_TRANSFER_SECRET', secret)
  vi.stubGlobal('fetch', send)
  read.mockResolvedValue(actor)
  fileSession.mockResolvedValue({ ...actor, accessToken: token })
  sqlResult = { id, state: 'reserved', expires_at: '2026-12-22T12:00:00Z' }
  rows.mockImplementation(async (sql: string) =>
    sql.includes('sgi.auth_limits') ? [{ count: 1, wait: 1 }] : [{ result: sqlResult }],
  )
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

test('reserva opaca, repetível e restrita aos quatro formatos no limite', async () => {
  for (const [ext, type] of [
    ['pdf', 'application/pdf'],
    ['jpg', 'image/jpeg'],
    ['JPEG', 'image/jpeg'],
    ['png', 'image/png'],
  ]) {
    const res = await req('', 'POST', { ...input, name: 'arquivo.' + ext, media_type: type })
    expect(res.status).toBe(201)
    const { data } = await res.json()
    expect(data.upload_url).toBe('http://127.0.0.1:55421/functions/v1/file-transfer/' + id)
    expect(data.draft_handle).not.toBe(data.ticket)
    const stored = JSON.parse(rows.mock.lastCall?.[1][4])
    expect(stored.ticket_digest).toBe(digest(data.ticket))
    expect(stored.draft_handle_digest).toBe(digest(data.draft_handle))
    expect(JSON.stringify(stored)).not.toContain(data.ticket)
    const again = await req('', 'POST', { ...input, name: 'arquivo.' + ext, media_type: type })
    expect((await again.json()).data.ticket).toBe(data.ticket)
  }
})
test('recusa tamanho excedente, tipo divergente, caminho, entrada de autorização e origem', async () => {
  for (const [change, code] of [
    [{ size_bytes: 10000001 }, 413],
    [{ size_bytes: 0 }, 422],
    [{ media_type: 'image/png' }, 415],
    [{ name: 'arquivo' }, 415],
    [{ name: 'a/b.pdf' }, 400],
    [{ org_id: id }, 400],
  ] as const) {
    expect((await req('', 'POST', { ...input, ...change })).status).toBe(code)
  }
  expect((await req('', 'POST', input, { origin: 'https://example.invalid' })).status).toBe(403)
  expect((await req('', 'POST', input, { cookie: '' })).status).toBe(401)
  expect(
    (await req('/' + id + '/completion', 'POST', {}, { 'x-sgi-context': 'inválido' })).status,
  ).toBe(400)
  expect((await req('?outro=1', 'POST', input)).status).toBe(400)
  read.mockResolvedValue({ ...actor, view: { ...actor.view, role: 'platform' } })
  expect((await req('', 'POST', input)).status).toBe(403)
})
test('segura a reserva antes do commit enquanto o transporte permanece sem credencial', async () => {
  vi.stubEnv('SGI_FILE_TRANSFER_SECRET', '')
  expect((await req('', 'POST', input)).status).toBe(503)
  expect(rows.mock.calls.some(([sql]) => sql.includes('sgi.file_command'))).toBe(false)
})

test('reautoriza as conclusões e preserva pendência, recusa e cancelamento', async () => {
  for (const [state, status] of [
    ['pending', 202],
    ['approved', 200],
    ['linked', 200],
    ['expired', 409],
    ['cancelled', 409],
    ['rejected', 422],
  ] as const) {
    sqlResult = { id, state, error_code: state === 'rejected' ? 'FILE_UNSAFE' : null }
    const res = await req('/' + id + '/completion', 'POST', {})
    expect(res.status).toBe(status)
    if (state === 'rejected') expect((await res.json()).error.code).toBe('FILE_UNSAFE')
  }
  sqlResult = { id, state: 'cancelled' }
  expect((await req('/' + id + '/cancellation', 'POST', {})).status).toBe(200)
  sqlResult = { id: randomUUID(), state: 'approved' }
  expect((await req('/' + id + '/completion', 'POST', {})).status).toBe(503)
  rows.mockRejectedValueOnce(new AccessError('RATE_LIMITED', 21))
  expect((await req('', 'POST', input)).headers.get('retry-after')).toBe('21')
  for (const [path, method, status] of [
    ['', 'GET', 405],
    ['', 'OPTIONS', 204],
    ['/invalid', 'POST', 404],
    ['/' + id + '/unknown', 'GET', 404],
  ] as const)
    expect((await req(path, method)).status).toBe(status)
})
test('entrega só a faixa autorizada do original ou prévia e revalida entre duas leituras', async () => {
  sqlResult = object
  const url = '/' + id + '/content'
  const metadata = await req(url, 'HEAD')
  expect(metadata.headers.get('content-length')).toBe('4')
  expect(metadata.headers.get('x-sgi-file-size')).toBe('4')
  send.mockResolvedValueOnce(
    new Response('12', {
      status: 206,
      headers: { 'content-range': 'bytes 1-2/4', 'content-length': '2' },
    }),
  )
  const res = await req(url + '?variant=preview', 'GET', undefined, { range: 'bytes=1-2' })
  expect(res.status).toBe(206)
  expect(await res.text()).toBe('12')
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  expect(res.headers.get('content-disposition')).toContain('inline')
  expect(JSON.stringify([...res.headers])).not.toContain(object.object_key)
  expect(send.mock.lastCall?.[1]?.headers).toMatchObject({
    Authorization: 'Bearer ' + token,
    Range: 'bytes=1-2',
    'x-sgi-file-read': object.read_ticket,
  })
  fileSession.mockRejectedValueOnce(new AccessError('AUTH_REQUIRED'))
  expect((await req(url, 'GET', undefined, { range: 'bytes=3-3' })).status).toBe(401)
  expect(send).toHaveBeenCalledTimes(1)
  send.mockResolvedValueOnce(new Response('1234'))
  expect(await (await req(url, 'GET')).text()).toBe('1234')
  expect((await req(url + '?variant=original&variant=preview', 'GET')).status).toBe(400)
})
test('faixas excessivas ou múltiplas e respostas de Storage inconsistentes falham fechadas', async () => {
  const url = '/' + id + '/content'
  sqlResult = { ...object, size_bytes: maxRangeBytes + 1 }
  for (const range of ['', 'bytes=0-2097152', 'bytes=100-0', 'bytes=0-1,2-3', 'bytes=0-3000000'])
    expect((await req(url, 'GET', undefined, range ? { range } : {})).status).toBe(416)
  expect(send).not.toHaveBeenCalled()
  sqlResult = object
  for (const upstream of [
    new Response(null, { status: 403 }),
    new Response('12345'),
    new Response('12'),
    new Response('1234', { headers: { 'content-length': '9' } }),
  ]) {
    send.mockResolvedValueOnce(upstream)
    expect((await req(url, 'GET')).status).toBe(503)
  }
  sqlResult = { ...object, object_key: '../arquivo' }
  expect((await req(url, 'HEAD')).status).toBe(503)
})
test('a consulta de transporte exige credencial interna e a sessão específica do ticket', async () => {
  const transfer = { id, ticket: 'f'.repeat(64), operation: 'get' }
  const headers = { 'x-sgi-transfer-secret': secret }
  expect((await req('/transfer-access', 'POST', transfer)).status).toBe(403)
  sqlResult = null
  expect((await req('/transfer-access', 'POST', transfer, headers)).status).toBe(404)
  rows
    .mockResolvedValueOnce([{ result: { context, handle_digest: '1'.repeat(64) } }])
    .mockResolvedValueOnce([{ result: { ...object, location: null } }])
  const lookup = await req('/transfer-access', 'POST', transfer, headers)
  expect(lookup.status).toBe(200)
  expect(await lookup.json()).toEqual({
    access_token: token,
    object_key: object.object_key,
    size_bytes: 4,
    media_type: 'application/pdf',
    location: null,
  })
  expect(fileSession).toHaveBeenCalledWith('1'.repeat(64), context)
  expect(
    (
      await req(
        '/transfer-access',
        'POST',
        { ...transfer, operation: 'remember', location: 'https://example.invalid/' },
        headers,
      )
    ).status,
  ).toBe(400)
  rows
    .mockResolvedValueOnce([{ result: { context, handle_digest: '1'.repeat(64) } }])
    .mockResolvedValueOnce([{ result: null }])
  expect(
    (
      await req(
        '/transfer-access',
        'POST',
        { ...transfer, operation: 'remember', location: '/storage/v1/upload/resumable/abc' },
        headers,
      )
    ).status,
  ).toBe(404)
})
