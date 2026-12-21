import { z } from 'zod'
import {
  boundedBody,
  type FileEnvironment,
  fileMime,
  fileProject,
  LimitExceeded,
  maxBytes,
  sameSecret,
  storageKey,
} from '../_shared/files.ts'
import { ContentError, renderPreview, sha256, verifyContent } from './content.ts'

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const jobSchema = z.object({
  id: z.uuid(),
  lease: z.uuid(),
  operation: z.enum(['inspect', 'purge', 'purge_staging', 'preview']),
  object_key: storageKey,
  approved_key: storageKey,
  preview_key: storageKey.nullish(),
  media_type: fileMime,
  size_bytes: z.number().int().positive().max(maxBytes),
  name: z.string().max(512),
  digest: digest.nullish(),
})
type Job = z.infer<typeof jobSchema>
type Fetch = typeof fetch
type Outcome =
  | 'clean'
  | 'unsafe'
  | 'invalid'
  | 'retry'
  | 'purged'
  | 'staging_purged'
  | 'preview_ready'
  | 'preview_unavailable'
const headers = { 'Cache-Control': 'private, no-store' }
const response = (status: number) => new Response(null, { status, headers })
async function inspect(
  env: FileEnvironment,
  send: Fetch,
  bytes: Uint8Array<ArrayBuffer>,
  hash: string,
  job: Job,
  decoding: Awaited<ReturnType<typeof verifyContent>>,
) {
  const endpoint = env.get('SGI_FILE_SCANNER_URL'), token = env.get('SGI_FILE_SCANNER_TOKEN')
  if (!endpoint || !token) return 'retry' as const
  const url = new URL(endpoint)
  if (
    url.origin !== env.get('SGI_FILE_SCANNER_APPROVED_ORIGIN') || url.protocol !== 'https:' ||
    url.username || url.password || url.hash || url.search
  ) return 'retry' as const
  const requestId = job.id + '-' + hash
  const r = await send(url, {
    method: 'POST',
    body: bytes,
    headers: {
      'Content-Type': 'application/octet-stream',
      Authorization: 'Bearer ' + token,
      'X-Content-SHA256': hash,
      'Idempotency-Key': requestId,
      'X-SGI-Content-Check': decoding,
    },
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  if (!r.ok) return 'retry' as const
  const scanned = z.strictObject({
    request_id: z.literal(requestId),
    digest: z.literal(hash),
    verdict: z.enum(['clean', 'unsafe', 'pending']),
    decoded_type: fileMime.optional(),
  })
    .parse(JSON.parse(new TextDecoder().decode(await boundedBody(r, 4096))))
  if (
    scanned.verdict === 'clean' && decoding === 'provider_decode' &&
    scanned.decoded_type !== job.media_type
  ) return 'retry' as const
  return scanned.verdict
}

export function fileWorker(env: FileEnvironment, send: Fetch = fetch) {
  return async (req: Request) => {
    if (req.method !== 'POST') return response(405)
    if (!sameSecret(env.get('SGI_JOB_SECRET'), req.headers.get('x-sgi-job-secret'))) {
      return response(403)
    }
    try {
      const { base } = fileProject(env)
      const service = z.string().min(1).parse(env.get('SUPABASE_SERVICE_ROLE_KEY'))
      const h = { apikey: service, Authorization: 'Bearer ' + service }
      const call = async (path: string, init: RequestInit = {}) => {
        return await send(new URL(path, base), {
          ...init,
          headers: { ...h, ...init.headers },
          redirect: 'error',
          signal: AbortSignal.timeout(20000),
        })
      }
      const rpc = async (name: string, input: Record<string, unknown>) => {
        const r = await call('/rest/v1/rpc/' + name, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        })
        if (!r.ok) throw new Error('Operação indisponível')
        return await r.json() as unknown
      }
      const claimed = await rpc('sgi_claim_file_job', {})
      if (claimed === null) return response(204)
      const job = jobSchema.parse(claimed)
      const authorized = async () =>
        (await rpc('sgi_file_job_authorized', { file_id: job.id, lease_id: job.lease })) === true
      const staging = '/storage/v1/object/sgi-staging/' + job.object_key
      const final = '/storage/v1/object/sgi-documents/' + job.approved_key
      let measured: string | null = null,
        size: number | null = null,
        outcome: Outcome = 'retry',
        reason: string | null = null
      // A operação em lote do SDK aceita chave ausente e remove o conjunto exato solicitado.
      const discard = async (bucket: string, key: string) => {
        const r = await call('/storage/v1/object/' + bucket, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefixes: [key] }),
        })
        if (!r.ok) throw new Error('Descarte pendente')
      }
      const persist = async (
        path: string,
        bytes: Uint8Array<ArrayBuffer>,
        type: string,
        expected: string,
      ) => {
        const write = await call(path, {
          method: 'POST',
          headers: { 'Content-Type': type, 'x-upsert': 'false' },
          body: bytes,
        })
        if (!write.ok && ![400, 409].includes(write.status)) {
          throw new Error('Promoção pendente')
        }
        const saved = await call(path)
        if (!saved.ok || sha256(await boundedBody(saved, maxBytes)) !== expected) {
          throw new Error('Integridade da cópia divergente')
        }
      }
      try {
        if (job.operation === 'preview') {
          if (
            !job.digest || !job.preview_key || job.media_type === 'application/pdf' ||
            !await authorized()
          ) throw new Error('Prévia indisponível')
          const source = await call(final)
          if (!source.ok) throw new Error('Arquivo indisponível')
          const bytes = await boundedBody(source, maxBytes)
          measured = sha256(bytes)
          if (measured !== job.digest || bytes.length !== job.size_bytes) {
            throw new Error('Integridade do original divergente')
          }
          const image = renderPreview(bytes, job.media_type)
          if (image === null) {
            outcome = 'preview_unavailable'
          } else {
            if (!await authorized()) throw new Error('Prévia perdeu a autorização')
            await persist(
              '/storage/v1/object/sgi-documents/' + job.preview_key,
              image,
              'image/png',
              sha256(image),
            )
            size = image.length
            outcome = 'preview_ready'
          }
        } else if (job.operation === 'purge_staging') {
          await discard('sgi-staging', job.object_key)
          outcome = 'staging_purged'
        } else if (job.operation === 'purge') {
          await discard('sgi-staging', job.object_key)
          await discard('sgi-documents', job.approved_key)
          if (job.preview_key) await discard('sgi-documents', job.preview_key)
          outcome = 'purged'
        } else {
          const original = await call(staging)
          if (!original.ok) throw new Error('Quarentena indisponível')
          const bytes = await boundedBody(original, maxBytes).catch((error) => {
            if (error instanceof LimitExceeded) throw new ContentError('FILE_TOO_LARGE')
            throw error
          })
          measured = sha256(bytes)
          size = bytes.length
          if (job.digest && job.digest !== measured) throw new ContentError('FILE_TYPE_REJECTED')
          const decoding = await verifyContent(bytes, job.name, job.media_type, job.size_bytes)
          if (!await authorized()) throw new Error('Inspeção perdeu a autorização')
          const verdict = await inspect(env, send, bytes, measured, job, decoding)
          if (verdict === 'unsafe') {
            outcome = 'unsafe'
            reason = 'FILE_UNSAFE'
          } else if (verdict === 'clean') {
            // Nova chave imutável. Uma interrupção após persistir é conciliada lendo a mesma chave.
            if (!await authorized()) throw new Error('Promoção perdeu a autorização')
            await persist(final, bytes, job.media_type, measured)
            outcome = 'clean'
          }
        }
      } catch (error) {
        if (error instanceof ContentError) {
          reason = error.code
          outcome = 'invalid'
        }
      }
      const finished = await rpc('sgi_finish_file_job', {
        file_id: job.id,
        lease_id: job.lease,
        outcome,
        measured_digest: measured,
        measured_size: size,
        error_code: reason,
      })
      if (finished !== true) return response(202)
      return response(outcome === 'retry' ? 202 : 204)
    } catch {
      return response(503)
    }
  }
}
