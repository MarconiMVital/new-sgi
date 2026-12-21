import { beforeEach, afterEach, expect, test, vi } from 'vitest'
import { openPrivateFile } from '@/components/files/content'
import { maxRangeBytes } from '@/lib/files/contracts'

const id = '0094be45-586b-4452-a15b-e00546d118b8'
beforeEach(() => vi.stubGlobal('window', new EventTarget()))
afterEach(() => vi.unstubAllGlobals())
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
