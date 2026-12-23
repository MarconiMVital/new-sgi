import assert from 'node:assert/strict'
import { crc32 } from 'node:zlib'

// PNG sintético com chunk auxiliar de preenchimento e CRC válido para o teto decimal.
export function samplePng(size: number) {
  const original = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWP4DwQACfsD/c8LaHIAAAAASUVORK5CYII=',
    'base64',
  )
  const extra = Buffer.alloc(size - original.length)
  extra.writeUInt32BE(extra.length - 12)
  extra.write('paDd', 4)
  extra.writeUInt32BE(crc32(extra.subarray(4, -4)), extra.length - 4)
  return Buffer.concat([original.subarray(0, 33), extra, original.subarray(33)])
}

/** Transferência TUS do arquivo sintético ao projeto pessoal já conferido pela CLI de aceite. */
export async function uploadDevFixture(
  reserved: { id: string; upload_url: string; ticket: string },
  origin: string,
  original: Buffer<ArrayBuffer>,
) {
  const url = new URL(reserved.upload_url)
  assert.equal(
    url.href,
    'https://voiwimgnyneiakdcksot.supabase.co/functions/v1/file-transfer/' + reserved.id,
  )
  const tus = async (
    method: string,
    status: number,
    headers: Record<string, string>,
    bytes?: Buffer<ArrayBuffer>,
  ) => {
    const res = await fetch(url, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: {
        Origin: origin,
        Authorization: 'Bearer ' + reserved.ticket,
        'Tus-Resumable': '1.0.0',
        ...headers,
      },
      body: bytes,
    })
    await res.body?.cancel()
    assert.equal(res.status, status)
    return res.headers
  }
  assert.equal(
    (await tus('POST', 201, { 'Upload-Length': String(original.length) })).get('location'),
    url.pathname,
  )
  await tus(
    'PATCH',
    204,
    { 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': '0' },
    original,
  )
}
