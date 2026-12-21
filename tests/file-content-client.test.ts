import { beforeEach, afterEach, expect, test, vi } from 'vitest'
import { openPrivateFile } from '@/components/files/content'
import { maxRangeBytes } from '@/lib/files/contracts'

const id = '0094be45-586b-4452-a15b-e00546d118b8'
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const meta = (size: number) =>
  new Response(null, { headers: { 'Content-Length': String(size), 'Content-Type': 'image/png' } })
const range = (count: number, interval: string) =>
  new Response(new Uint8Array(count), { status: 206, headers: { 'Content-Range': interval } })
test('lê a prévia por intervalos reautorizados e elimina sua URL ao revogar', async () => {
  const size = maxRangeBytes + 1
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(meta(size))
    .mockResolvedValueOnce(range(maxRangeBytes, 'bytes 0-2097151/2097153'))
    .mockResolvedValueOnce(range(1, 'bytes 2097152-2097152/2097153'))
  vi.stubGlobal('fetch', fetch)
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  const control = new AbortController()
  const invalidate = vi.fn()
  const preview = await openPrivateFile('ctx', id, 'preview', control.signal, invalidate)
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(fetch.mock.calls[2]).toEqual([
    '/api/v1/files/' + id + '/content?variant=preview',
    expect.objectContaining({
      headers: { Range: 'bytes=2097152-2097152', 'x-sgi-context': 'ctx' },
    }),
  ])
  window.dispatchEvent(new CustomEvent('sgi:private-access-check', { detail: 'different' }))
  expect(invalidate).not.toHaveBeenCalled()
  window.dispatchEvent(new CustomEvent('sgi:private-access-check', { detail: 'ctx' }))
  expect(invalidate).toHaveBeenCalledOnce()
  control.abort()
  expect(revoke).toHaveBeenCalledWith(preview.url)
})
test.each([
  [new Response(null, { status: 401 })],
  [meta(0)],
  [meta(1), new Response(null, { status: 403 })],
  [meta(2), range(1, 'bytes 0-1/2')],
])('nega entrega incompleta, revogada ou sem metadados', async (...responses) => {
  const fetch = vi.fn()
  responses.forEach((r) => fetch.mockResolvedValueOnce(r))
  vi.stubGlobal('fetch', fetch)
  await expect(
    openPrivateFile('ctx', id, 'original', new AbortController().signal, vi.fn()),
  ).rejects.toThrow()
})

function open(context = 'ctx', control = new AbortController(), invalidate = vi.fn()) {
  return openPrivateFile(context, id, 'original', control.signal, invalidate)
}
const quota = (after: string) =>
  new Response(null, { status: 429, headers: { 'Retry-After': after } })
const validRead = () =>
  vi.fn().mockResolvedValueOnce(meta(1)).mockResolvedValueOnce(range(1, 'bytes 0-0/1'))

test.each([401, 403, 404, 429, 503])(
  'descarta o blob ao receber %i no HEAD do próprio arquivo',
  async (status) => {
    vi.useFakeTimers()
    const fetch = validRead()
      .mockResolvedValueOnce(meta(1))
      .mockResolvedValueOnce(new Response(null, { status }))
    vi.stubGlobal('fetch', fetch)
    const invalidate = vi.fn()
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const view = await open('ctx', new AbortController(), invalidate)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(invalidate).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetch.mock.calls[3]).toEqual([
      '/api/v1/files/' + id + '/content',
      expect.objectContaining({
        method: 'HEAD',
        cache: 'no-store',
        headers: { 'x-sgi-context': 'ctx' },
      }),
    ])
    expect(revoke).toHaveBeenCalledWith(view.url)
    expect(invalidate).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fetch).toHaveBeenCalledTimes(4)
  },
)

test('vence em 15 s se a reautorização travar, inclusive quando a resposta atrasada for positiva', async () => {
  vi.useFakeTimers()
  let finish!: (response: Response) => void
  const fetch = validRead().mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve
    }),
  )
  vi.stubGlobal('fetch', fetch)
  const invalidate = vi.fn()
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  const view = await open('ctx', new AbortController(), invalidate)
  await vi.advanceTimersByTimeAsync(14_999)
  expect(invalidate).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(revoke).toHaveBeenCalledWith(view.url)
  expect(invalidate).toHaveBeenCalledOnce()
  expect(fetch.mock.calls[2]?.[1].signal.aborted).toBe(true)
  finish(meta(1))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(fetch).toHaveBeenCalledTimes(3)
})

test.each(['rede', 'tamanho'])(
  'fecha imediatamente em falha de %s durante a renovação',
  async (problem) => {
    vi.useFakeTimers()
    const fetch = validRead()
    if (problem === 'rede') fetch.mockRejectedValueOnce(new TypeError('offline'))
    else fetch.mockResolvedValueOnce(meta(2))
    vi.stubGlobal('fetch', fetch)
    const invalidate = vi.fn()
    await open('ctx', new AbortController(), invalidate)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(invalidate).toHaveBeenCalledOnce()
  },
)

test.each(['freeze', 'pagehide', 'visibilitychange', 'offline'])(
  'descarta ao suspender a página por %s',
  async (event) => {
    vi.useFakeTimers()
    const fetch = validRead()
    vi.stubGlobal('fetch', fetch)
    const invalidate = vi.fn()
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const view = await open('ctx', new AbortController(), invalidate)
    if (event === 'visibilitychange') Object.assign(document, { hidden: true })
    const target = ['pagehide', 'offline'].includes(event) ? window : document
    target.dispatchEvent(new Event(event))
    expect(invalidate).toHaveBeenCalledOnce()
    expect(revoke).toHaveBeenCalledWith(view.url)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(fetch).toHaveBeenCalledTimes(2)
  },
)

test('respeita Retry-After em segundos e data no HEAD e na faixa histórica, sem repetir bytes anteriores', async () => {
  vi.useFakeTimers({ now: new Date('2026-12-21T10:00:00Z') })
  const size = maxRangeBytes + 1
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(quota('2'))
    .mockResolvedValueOnce(meta(size))
    .mockResolvedValueOnce(range(maxRangeBytes, 'bytes 0-2097151/2097153'))
    .mockResolvedValueOnce(quota('Mon, 21 Dec 2026 10:00:05 GMT'))
    .mockResolvedValueOnce(range(1, 'bytes 2097152-2097152/2097153'))
  vi.stubGlobal('fetch', fetch)
  const create = vi.spyOn(URL, 'createObjectURL')
  const reading = open()
  await vi.advanceTimersByTimeAsync(1999)
  expect(fetch).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(3000)
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(create).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  const view = await reading
  expect(fetch.mock.calls[0]).toEqual(fetch.mock.calls[1])
  expect(fetch.mock.calls[3]).toEqual(fetch.mock.calls[4])
  expect(create.mock.calls[0]?.[0]).toMatchObject({ size })
  view.release()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(fetch).toHaveBeenCalledTimes(5)
})

test('aborta a espera pelo orçamento sem pedir outra faixa nem criar URL', async () => {
  vi.useFakeTimers()
  const fetch = vi.fn().mockResolvedValueOnce(meta(1)).mockResolvedValueOnce(quota('30'))
  vi.stubGlobal('fetch', fetch)
  const control = new AbortController()
  const create = vi.spyOn(URL, 'createObjectURL')
  const result = expect(open('ctx', control)).rejects.toThrow()
  await vi.advanceTimersByTimeAsync(1000)
  control.abort()
  await result
  await vi.advanceTimersByTimeAsync(60_000)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(create).not.toHaveBeenCalled()
})

test.each([
  ['2', null, true],
  ['2', '2', true],
  ['3', '2', false],
  ['0', null, false],
  ['+2', '2', false],
])('valida o tamanho da aplicação %s e o Content-Length %s', async (appSize, httpSize, allowed) => {
  const headers = new Headers({ 'Content-Type': 'image/png', 'x-sgi-file-size': String(appSize) })
  if (httpSize !== null) headers.set('Content-Length', String(httpSize))
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { headers }))
    .mockResolvedValueOnce(range(2, 'bytes 0-1/2'))
  vi.stubGlobal('fetch', fetch)
  if (allowed) (await open()).release()
  else {
    await expect(open()).rejects.toThrow()
    expect(fetch).toHaveBeenCalledTimes(1)
  }
})

test('recupera um histórico maior que 30 faixas usando a próxima janela incluindo o custo do HEAD', async () => {
  vi.useFakeTimers({ now: 0 })
  const size = maxRangeBytes * 30 + 1
  const fullPart = new Blob([new Uint8Array(maxRangeBytes)])
  const finalPart = new Blob(['x'])
  let accepted = 0
  const fetch = vi.fn(async (_path: string, options: RequestInit) => {
    if (accepted === 30 && Date.now() < 60_000) return quota('60')
    accepted++
    if (options.method === 'HEAD') return meta(size)
    const requested = new Headers(options.headers).get('range')!
    const interval = requested.replace('bytes=', '')
    const final = interval === `${size - 1}-${size - 1}`
    const response = new Response(null, {
      status: 206,
      headers: { 'Content-Range': `bytes ${interval}/${size}` },
    })
    vi.spyOn(response, 'blob').mockResolvedValue(final ? finalPart : fullPart)
    return response
  })
  vi.stubGlobal('fetch', fetch)
  const create = vi.spyOn(URL, 'createObjectURL')
  const reading = open()
  await vi.advanceTimersByTimeAsync(59_999)
  expect(accepted).toBe(30)
  expect(fetch).toHaveBeenCalledTimes(31)
  expect(create).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  const view = await reading
  expect(fetch.mock.calls[30]).toEqual(fetch.mock.calls[31])
  expect(accepted).toBe(32)
  expect(create.mock.calls[0]?.[0]).toMatchObject({ size })
  view.release()
})
