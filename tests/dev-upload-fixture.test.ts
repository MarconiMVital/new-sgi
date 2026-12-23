import { afterEach, expect, test, vi } from 'vitest'
import { samplePng, uploadDevFixture } from '@/scripts/files-sample'

afterEach(() => vi.unstubAllGlobals())

test('o ensaio TUS usa a reserva de Dev e envia o arquivo original inteiro', async () => {
  const id = 'fcc374b8-aa51-43bb-aaea-d28ff8568db4'
  const path = '/functions/v1/file-transfer/' + id
  const reservation = {
    id,
    upload_url: 'https://voiwimgnyneiakdcksot.supabase.co' + path,
    ticket: 'synthetic',
  }
  const send = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 201, headers: { Location: path } }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', send)
  const bytes = samplePng(803)
  await uploadDevFixture(reservation, 'https://preview.invalid', bytes)
  expect(send.mock.calls[0]?.[1].headers['Upload-Length']).toBe('803')
  expect(send.mock.calls[1]?.[1].body).toBe(bytes)
  await expect(
    uploadDevFixture(
      { ...reservation, upload_url: 'https://outro.invalid' + path },
      'https://preview.invalid',
      bytes,
    ),
  ).rejects.toThrow()
  expect(send).toHaveBeenCalledTimes(2)
})
