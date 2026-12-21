import { z } from 'zod'
import {
  boundedBody,
  type FileEnvironment,
  fileMime,
  fileProject,
  LimitExceeded,
  localHosts,
  maxBytes,
  storageKey,
} from '../_shared/files.ts'

const chunkBytes = 6 * 1024 * 1024
const accessSchema = z.strictObject({
  object_key: storageKey,
  media_type: fileMime,
  size_bytes: z.number().int().positive().max(maxBytes),
  location: z.string().max(4096).nullable(),
  access_token: z.string().min(1).max(16384),
})
const tus = '/storage/v1/upload/resumable'
const alias = 'https://new-sgi-git-develop-osiris-7bfb.vercel.app'
class TransferError extends Error {
  constructor(readonly status: number) {
    super()
  }
}
function resource(path: string) {
  // Somente o path interno devolvido por Storage é persistido. Nunca encaminhar um destino externo.
  if (!/^\/storage\/v1\/upload\/resumable\/[A-Za-z0-9_+=.%-]{1,3600}$/.test(path)) {
    throw new TransferError(503)
  }
  return path
}

function configuration(env: FileEnvironment) {
  const { base, local } = fileProject(env)
  const origin = new URL(z.url().parse(env.get('SGI_APP_ORIGIN')))
  if (
    local
      ? origin.protocol !== 'http:' || !localHosts.includes(origin.hostname)
      : origin.origin !== alias
  ) throw new TransferError(503)
  const endpoint = new URL(
    env.get('SGI_FILE_ACCESS_URL') ?? '/api/v1/files/transfer-access',
    origin,
  )
  if (
    endpoint.pathname !== '/api/v1/files/transfer-access' || endpoint.search || endpoint.hash ||
    endpoint.username || endpoint.password ||
    (local
      ? endpoint.protocol !== 'http:' || !localHosts.includes(endpoint.hostname)
      : endpoint.origin !== origin.origin)
  ) throw new TransferError(503)
  const secret = z.string().min(32).parse(env.get('SGI_FILE_TRANSFER_SECRET'))
  const publicKey = z.string().min(1).parse(env.get('SUPABASE_ANON_KEY'))
  return { base, origin, endpoint, secret, publicKey, local }
}

export function fileTransfer(env: FileEnvironment, send: typeof fetch = fetch) {
  return async function transfer(request: Request): Promise<Response> {
    const headers = new Headers({
      'Cache-Control': 'private, no-store',
      Vary: 'Origin',
      'Tus-Resumable': '1.0.0',
    })
    const reply = (status: number) => new Response(null, { status, headers })
    try {
      const { base, endpoint, origin, secret, publicKey, local } = configuration(env)
      if (request.headers.get('origin') !== origin.origin) return reply(403)
      headers.set('Access-Control-Allow-Origin', origin.origin)
      headers.set('Access-Control-Allow-Methods', 'POST, HEAD, PATCH, OPTIONS')
      headers.set(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, Tus-Resumable, Upload-Length, Upload-Offset',
      )
      headers.set(
        'Access-Control-Expose-Headers',
        'Location, Upload-Offset, Upload-Length, Tus-Resumable',
      )
      const url = new URL(request.url)
      const id = z.uuid().safeParse(url.pathname.match(/\/file-transfer\/([^/]+)$/)?.[1])
      if (!id.success || url.search) return reply(404)
      if (request.method === 'OPTIONS') return reply(204)
      if (!['HEAD', 'POST', 'PATCH'].includes(request.method)) return reply(405)
      if (request.headers.get('tus-resumable') !== '1.0.0') return reply(412)
      const ticket = request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{32,160})$/)
        ?.[1]
      if (!ticket) return reply(401)
      if (
        ['upload-metadata', 'upload-defer-length', 'upload-concat', 'x-upsert'].some((h) =>
          request.headers.has(h)
        )
      ) return reply(400)
      const access = async (operation: 'get' | 'remember', location?: string) => {
        const h = new Headers({
          'Content-Type': 'application/json',
          'x-sgi-transfer-secret': secret,
        })
        const bypass = env.get('SGI_FILE_VERCEL_PROTECTION_BYPASS')
        if (!local && bypass) h.set('x-vercel-protection-bypass', bypass)
        const r = await send(endpoint, {
          method: 'POST',
          headers: h,
          body: JSON.stringify({ id: id.data, ticket, operation, location }),
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
          cache: 'no-store',
        })
        if (!r.ok) {
          throw new TransferError([401, 403, 404, 409, 429].includes(r.status) ? r.status : 503)
        }
        return accessSchema.parse(await r.json())
      }
      const a = await access('get')
      const h = new Headers({
        Authorization: 'Bearer ' + a.access_token,
        apikey: publicKey,
        'Tus-Resumable': '1.0.0',
      })
      const go = (path: string, method: string, body?: Uint8Array<ArrayBuffer>) =>
        send(new URL(path, base), {
          method,
          headers: h,
          body,
          redirect: 'error',
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(30000)]),
        })
      if (request.method === 'POST') {
        if (
          Number(request.headers.get('upload-length')) !== a.size_bytes ||
          (await boundedBody(request, 0)).length
        ) return reply(400)
        if (!a.location) {
          h.set('Upload-Length', String(a.size_bytes))
          h.set(
            'Upload-Metadata',
            'bucketName ' + btoa('sgi-staging') + ',objectName ' + btoa(a.object_key) +
              ',contentType ' + btoa(a.media_type),
          )
          const created = await go(tus, 'POST')
          if (created.status !== 201) return reply(created.status === 413 ? 413 : 503)
          const loc = created.headers.get('location')
          if (!loc) return reply(503)
          const upstream = new URL(loc, base)
          const path = resource(upstream.pathname.replace(/^\/upload\/resumable\//, tus + '/'))
          const saved = await access('remember', path)
          if (!saved.location) return reply(503)
        }
        headers.set('Location', '/functions/v1/file-transfer/' + id.data)
        return reply(201)
      }
      if (!a.location) return reply(404)
      const path = resource(a.location)
      let part: Uint8Array<ArrayBuffer> | undefined
      if (request.method === 'PATCH') {
        if (request.headers.get('content-type') !== 'application/offset+octet-stream') {
          return reply(415)
        }
        const raw = request.headers.get('upload-offset') ?? ''
        if (!/^\d{1,8}$/.test(raw)) return reply(400)
        const offset = Number(raw)
        if (offset >= a.size_bytes) return reply(409)
        part = await boundedBody(request, Math.min(chunkBytes, a.size_bytes - offset))
        if (!part.length || (part.length !== chunkBytes && offset + part.length !== a.size_bytes)) {
          return reply(400)
        }
        h.set('Content-Type', 'application/offset+octet-stream')
        h.set('Upload-Offset', String(offset))
      }
      const r = await go(path, request.method, part)
      if (!r.ok) {
        return reply([401, 403, 404, 409, 410, 413, 429].includes(r.status) ? r.status : 503)
      }
      const offset = r.headers.get('upload-offset')
      if (!offset || !/^\d{1,8}$/.test(offset) || Number(offset) > a.size_bytes) return reply(503)
      headers.set('Upload-Offset', offset)
      headers.set('Upload-Length', String(a.size_bytes))
      return reply(request.method === 'HEAD' ? 200 : 204)
    } catch (error) {
      return reply(
        error instanceof TransferError ? error.status : error instanceof LimitExceeded ? 413 : 503,
      )
    }
  }
}
