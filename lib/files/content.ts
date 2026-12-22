import 'server-only'
import { getSupabaseConfig } from '@/lib/environment'
import { maxRangeBytes, type storageObject } from './contracts'
import type { z } from 'zod'

export const privateHeaders = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
  'X-Content-Type-Options': 'nosniff',
}

export function fileStorage() {
  const config = getSupabaseConfig()
  const url = new URL(config.url)
  if (
    !(config.environment === 'local' && url.port === '55421') &&
    !(
      config.environment === 'development' &&
      url.origin === 'https://voiwimgnyneiakdcksot.supabase.co' &&
      process.env.SGI_DEV_PROJECT_REF === 'voiwimgnyneiakdcksot'
    )
  )
    throw new Error('DEPENDENCY_UNAVAILABLE')
  return config
}
function rangeBounds(header: string, size: number) {
  const match = /^bytes=(\d+)-(\d+)$/.exec(header)
  if (!match) return null
  const start = Number(match[1]),
    end = Number(match[2])
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start > end ||
    end >= size ||
    end - start >= maxRangeBytes
  )
    return null
  return { start, end }
}
export async function contentResponse(
  req: Request,
  object: z.infer<typeof storageObject>,
  accessToken: string,
  preview: boolean,
) {
  const name = encodeURIComponent(object.name).replace(
    /['()*]/g,
    (c) => '%' + c.charCodeAt(0).toString(16),
  )
  const headers = new Headers({
    ...privateHeaders,
    'Content-Disposition': (preview ? 'inline' : 'attachment') + "; filename*=UTF-8''" + name,
    'Content-Type': object.media_type,
    'Content-Security-Policy': "sandbox; default-src 'none'",
    'Content-Length': String(object.size_bytes),
    'X-SGI-File-Size': String(object.size_bytes),
    'Accept-Ranges': 'bytes',
  })
  if (req.method === 'HEAD') return new Response(null, { headers })
  const range = req.headers.get('range')
  const bounds = range === null ? null : rangeBounds(range, object.size_bytes)
  if ((range !== null && !bounds) || (!bounds && object.size_bytes > maxRangeBytes))
    return new Response(null, {
      status: 416,
      headers: {
        ...privateHeaders,
        'Content-Range': 'bytes */' + object.size_bytes,
        'Accept-Ranges': 'bytes',
      },
    })
  const { url, key } = fileStorage()
  const expected = bounds ? bounds.end - bounds.start + 1 : object.size_bytes
  const partial = bounds && 'bytes ' + bounds.start + '-' + bounds.end + '/' + object.size_bytes
  const upstream = await fetch(
    new URL('/storage/v1/object/authenticated/' + object.bucket + '/' + object.object_key, url),
    {
      headers: {
        Authorization: 'Bearer ' + accessToken,
        apikey: key,
        'x-sgi-file-read': object.read_ticket,
        ...(bounds ? { Range: 'bytes=' + bounds.start + '-' + bounds.end } : {}),
      },
      cache: 'no-store',
      redirect: 'error',
      signal: req.signal,
    },
  )
  if (
    upstream.status !== (bounds ? 206 : 200) ||
    (partial && upstream.headers.get('content-range') !== partial) ||
    (upstream.headers.has('content-length') &&
      upstream.headers.get('content-length') !== String(expected)) ||
    !upstream.body
  ) {
    await upstream.body?.cancel()
    throw new Error('DEPENDENCY_UNAVAILABLE')
  }
  // Leitura limitada mesmo se o Storage omitir o tamanho ou ignorar o intervalo.
  const bytes = new Uint8Array(expected)
  const reader = upstream.body.getReader()
  let offset = 0
  try {
    for (;;) {
      const result = await reader.read()
      if (result.done) break
      if (offset + result.value.length > expected) {
        await reader.cancel()
        throw new Error('DEPENDENCY_UNAVAILABLE')
      }
      bytes.set(result.value, offset)
      offset += result.value.length
    }
  } finally {
    reader.releaseLock()
  }
  if (offset !== expected) throw new Error('DEPENDENCY_UNAVAILABLE')
  headers.set('Content-Length', String(expected))
  if (partial) headers.set('Content-Range', partial)
  return new Response(bytes, { status: bounds ? 206 : 200, headers })
}
