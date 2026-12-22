import { afterEach, expect, test, vi } from 'vitest'
import { finishFile, reserveFile, transferFile, type Reservation } from '@/components/files/upload'

const id = '0094be45-586b-4452-a15b-e00546d118b8'
const url = 'http://127.0.0.1:55421/functions/v1/file-transfer/' + id
const reservation: Reservation = {
  id,
  state: 'reserved',
  expires_at: '2030-01-01T00:00:00Z',
  ticket: 'ticket',
  draft_handle: 'draft',
  upload_url: url,
}
const signal = new AbortController().signal
const file = new File([new Uint8Array(10_000_000)], 'certificado.pdf', { type: 'application/pdf' })
afterEach(() => vi.unstubAllGlobals())

test('reserva com nome original e a conclusão usa a mesma chave ao repetir', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ data: reservation }))
    .mockResolvedValueOnce(Response.json({ data: { id, state: 'pending' } }, { status: 202 }))
    .mockResolvedValueOnce(Response.json({ data: { id, state: 'approved' } }))
  vi.stubGlobal('fetch', fetch)
  expect(await reserveFile('ctx', 'vehicle_document', undefined, file, 'reserve-key')).toEqual(
    reservation,
  )
  const opt = fetch.mock.calls[0]![1]
  expect(JSON.parse(opt.body)).toEqual({
    purpose: 'vehicle_document',
    name: file.name,
    media_type: file.type,
    size_bytes: 10_000_000,
  })
  expect(await finishFile('ctx', id, 'key', signal)).toBe(false)
  expect(await finishFile('ctx', id, 'key', signal)).toBe(true)
  expect(fetch.mock.calls[1]![1].headers.get('Idempotency-Key')).toBe('key')
  expect(fetch.mock.calls[2]![1].headers.get('Idempotency-Key')).toBe('key')
})

test('retoma a partir do offset confirmado e transfere apenas os bytes restantes', async () => {
  const received = 6 * 1024 * 1024
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(new Response(null, { headers: { 'Upload-Offset': String(received) } }))
  vi.stubGlobal('fetch', fetch)
  vi.stubGlobal('window', { location: new URL('http://127.0.0.1:3107') })
  const chunks: number[] = []
  class Transport {
    upload: { onprogress?: (event: { loaded: number }) => void } = {}
    status = 204
    headers = new Headers()
    onload?: () => void
    onloadend?: () => void
    open(method: string, dest: string) {
      expect([method, dest]).toEqual(['PATCH', url])
    }
    setRequestHeader(key: string, value: string) {
      this.headers.set(key, value)
    }
    getResponseHeader(key: string) {
      return key === 'Upload-Offset' ? '10000000' : null
    }
    send(chunk: Blob) {
      expect(this.headers.get('Upload-Offset')).toBe(String(received))
      expect(this.headers.get('Authorization')).toBe('Bearer ticket')
      chunks.push(chunk.size)
      this.upload.onprogress?.({ loaded: chunk.size / 2 })
      this.onload?.()
      this.onloadend?.()
    }
  }
  vi.stubGlobal('XMLHttpRequest', Transport)
  const progress = vi.fn()
  await transferFile(reservation, file, signal, progress)
  expect(chunks).toEqual([file.size - received])
  expect(progress.mock.calls.flat()).toEqual([
    received,
    received + (file.size - received) / 2,
    file.size,
  ])
  expect(fetch.mock.calls[0]![1]).toMatchObject({
    credentials: 'omit',
    method: 'POST',
    headers: { 'Upload-Length': String(file.size) },
  })
})

test('recusa URL inesperada antes de transmitir e offset fora do arquivo antes do PATCH', async () => {
  vi.stubGlobal('window', { location: new URL('http://127.0.0.1:3107') })
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(new Response(null, { headers: { 'Upload-Offset': '10000001' } }))
  vi.stubGlobal('fetch', fetch)
  await expect(
    transferFile(
      { ...reservation, upload_url: 'https://example.org/files' },
      file,
      signal,
      vi.fn(),
    ),
  ).rejects.toThrow()
  expect(fetch).not.toHaveBeenCalled()
  await expect(transferFile(reservation, file, signal, vi.fn())).rejects.toThrow()
})

test('distingue queda da conexão e resposta definitiva antes de consultar a reserva novamente', async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce(Response.json({ error: { code: 'ACTION_FORBIDDEN' } }, { status: 403 }))
  vi.stubGlobal('fetch', fetch)
  await expect(finishFile('ctx', id, 'key', signal)).rejects.toMatchObject({
    code: 'TRANSFER_INTERRUPTED',
  })
  await expect(finishFile('ctx', id, 'key', signal)).rejects.toMatchObject({
    code: 'ACTION_FORBIDDEN',
  })
})
