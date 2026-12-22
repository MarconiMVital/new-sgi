import 'server-only'
import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { AccessError, cookieName, handle } from '@/lib/auth/contracts'
import { db } from '@/lib/auth/database'
import { sessions, readJsonBody } from '@/lib/auth/http'
import { limit } from '@/lib/auth/records'
import { digest, verifier, matches } from '@/lib/auth/vault'
import {
  checkUpload,
  contentQuery,
  fileResult,
  reserveFile,
  reservedFile,
  storageObject,
  transferContext,
  transferObject,
  transferRequest,
} from './contracts'
import { contentResponse, fileStorage, privateHeaders } from './content'

const failures = {
  INVALID_INPUT: [400, 'Confira os campos informados.'],
  NOT_FOUND: [404, 'Arquivo indisponível.'],
  ACTION_FORBIDDEN: [403, 'Esta ação não está disponível.'],
  FEATURE_DISABLED: [403, 'A funcionalidade está desativada.'],
  AUTH_REQUIRED: [401, 'Entre novamente para continuar.'],
  COMPANY_SUSPENDED: [403, 'O acesso a esta empresa está suspenso.'],
  STALE_REVISION: [409, 'O registro mudou. Reabra os dados antes de salvar.'],
  STATE_CONFLICT: [409, 'A reserva não permite esta operação.'],
  IDEMPOTENCY_CONFLICT: [409, 'Esta tentativa já foi usada com outros dados.'],
  FILE_TOO_LARGE: [413, 'O arquivo excede 10.000.000 bytes.'],
  FILE_TYPE_REJECTED: [415, 'O tipo ou o conteúdo do arquivo é incompatível.'],
  FILE_UNSAFE: [422, 'O arquivo foi recusado pela inspeção.'],
  VALIDATION_FAILED: [422, 'Confira o arquivo e os campos informados.'],
  DEPENDENCY_UNAVAILABLE: [503, 'Não foi possível concluir agora. Tente novamente.'],
} as const
const empty = z.strictObject({})
function result<T>(schema: z.ZodType<T>, value: unknown): T {
  const checked = schema.safeParse(value)
  if (!checked.success) throw new Error('DEPENDENCY_UNAVAILABLE')
  return checked.data
}
function destination(parts: string[]) {
  if (!parts.length) return { op: 'reserve', target: null } as const
  if (parts.length === 1 && parts[0] === 'transfer-access')
    return { op: 'transfer', target: null } as const
  const id = z.uuid().safeParse(parts[0])
  if (parts.length !== 2 || !id.success) throw new Error('NOT_FOUND')
  const target = id.data.toLowerCase()
  switch (parts[1]) {
    case 'completion':
      return { op: 'complete', target } as const
    case 'cancellation':
      return { op: 'cancel', target } as const
    case 'content':
      return { op: 'content', target } as const
    default:
      throw new Error('NOT_FOUND')
  }
}
async function transferAccess(req: NextRequest) {
  const secret = process.env.SGI_FILE_TRANSFER_SECRET
  const supplied = req.headers.get('x-sgi-transfer-secret')
  if (!secret || secret.length < 32 || !supplied || !matches(secret, supplied))
    throw new AccessError('ACTION_FORBIDDEN')
  const input = transferRequest.parse(await readJsonBody(req))
  if (
    input.operation === 'remember' &&
    !/^\/storage\/v1\/upload\/resumable\/[A-Za-z0-9_+=.%-]{1,3600}$/.test(input.location)
  )
    throw new AccessError('INVALID_INPUT')
  const ticketDigest = digest(input.ticket)
  const [record] = await db.rows<{ result: unknown }>(
    'select sgi.file_transfer_session($1,$2) as result',
    [input.id, ticketDigest],
  )
  if (!record?.result) throw new Error('NOT_FOUND')
  const context = result(transferContext, record.result)
  const session = await sessions.fileSession(context.handle_digest, context.context)
  const [row] = await db.rows<{ result: unknown }>(
    'select sgi.file_transfer($1,$2,$3,$4,$5,$6) as result',
    [
      session.sid,
      session.subject,
      input.id,
      ticketDigest,
      input.operation,
      input.operation === 'remember' ? input.location : null,
    ],
  )
  if (!row?.result) throw new Error('NOT_FOUND')
  return NextResponse.json(
    { ...result(transferObject, row.result), access_token: session.accessToken },
    { headers: privateHeaders },
  )
}
export async function fileRoute(req: NextRequest, parts: string[]) {
  const requestId = randomUUID()
  try {
    const { op, target } = destination(parts)
    const read = op === 'content'
    const methods = read ? ['GET', 'HEAD'] : ['POST']
    if (!methods.includes(req.method))
      return new NextResponse(null, {
        status: req.method === 'OPTIONS' ? 204 : 405,
        headers: { ...privateHeaders, Allow: [...methods, 'OPTIONS'].join(', ') },
      })
    if (req.nextUrl.searchParams.size && !read) throw new AccessError('INVALID_INPUT')
    if (op === 'transfer') return await transferAccess(req)
    const origin = process.env.SGI_APP_ORIGIN
    if (
      !read &&
      (!origin ||
        req.headers.get('origin') !== origin ||
        (req.headers.get('host') ?? req.nextUrl.host) !== new URL(origin).host)
    )
      throw new AccessError('ACTION_FORBIDDEN')
    const cookie = handle.safeParse(req.cookies.get(cookieName(false))?.value)
    if (!cookie.success) throw new AccessError('AUTH_REQUIRED')
    const supplied = req.headers.get('x-sgi-context')
    const context = read && supplied === null ? undefined : z.uuid().parse(supplied)
    const storageSession = read ? await sessions.fileSession(digest(cookie.data), context) : null
    const session = storageSession ?? (await sessions.read(cookie.data, false, true, context))
    if (!session.view.org_id || session.view.role === 'platform')
      throw new AccessError('ACTION_FORBIDDEN')
    await limit(
      db,
      op === 'reserve' ? 'file-reserve' : read ? 'file-read' : 'file-write',
      session.view.org_id + ':' + session.subject,
      op === 'reserve' ? 10 : 30,
      60,
    )
    const key = read ? null : z.uuid().parse(req.headers.get('idempotency-key'))
    const body = read ? undefined : await readJsonBody(req)
    let input: Record<string, unknown>
    let credentials: { ticket: string; draft_handle: string } | undefined
    let uploadBase: string | undefined
    if (op === 'reserve') {
      const file = reserveFile.parse(body)
      checkUpload(file)
      if ((process.env.SGI_FILE_TRANSFER_SECRET?.length ?? 0) < 32)
        throw new Error('DEPENDENCY_UNAVAILABLE')
      uploadBase = fileStorage().url
      const scope = JSON.stringify([session.view.context, session.view.org_id, key])
      credentials = {
        ticket: verifier('file-upload', scope),
        draft_handle: verifier('file-draft', scope),
      }
      input = {
        ...file,
        ticket_digest: digest(credentials.ticket),
        draft_handle_digest: digest(credentials.draft_handle),
      }
    } else if (read) {
      const params = req.nextUrl.searchParams
      if (new Set(params.keys()).size !== params.size) throw new AccessError('INVALID_INPUT')
      input = contentQuery.parse(Object.fromEntries(params))
    } else input = empty.parse(body)
    const [row] = await db.rows<{ result: unknown }>(
      'select sgi.file_command($1,$2,$3,$4,$5::text::jsonb,$6) as result',
      [session.sid, session.subject, op, target, JSON.stringify(input), key],
    )
    if (read && storageSession)
      return await contentResponse(
        req,
        result(storageObject, row?.result),
        storageSession.accessToken,
        input.variant === 'preview',
      )
    let data: unknown, status: number
    if (op === 'reserve' && credentials && uploadBase) {
      const reservation = result(reservedFile, row?.result)
      data = {
        ...reservation,
        ...credentials,
        upload_url: new URL('/functions/v1/file-transfer/' + reservation.id, uploadBase).href,
      }
      status = 201
    } else {
      const current = result(fileResult, row?.result)
      if (current.id !== target) throw new Error('DEPENDENCY_UNAVAILABLE')
      if (current.state === 'rejected') throw new Error(current.error_code ?? 'FILE_TYPE_REJECTED')
      if (op === 'complete' && ['expired', 'cancelled'].includes(current.state))
        throw new Error('STATE_CONFLICT')
      data = current
      status = op === 'complete' && !['approved', 'linked'].includes(current.state) ? 202 : 200
    }
    return NextResponse.json(
      { data, meta: { request_id: requestId }, error: null },
      { status, headers: privateHeaders },
    )
  } catch (error) {
    const name =
      error instanceof z.ZodError ? 'INVALID_INPUT' : error instanceof Error ? error.message : ''
    const code =
      name in failures && Object.hasOwn(failures, name)
        ? (name as keyof typeof failures)
        : 'DEPENDENCY_UNAVAILABLE'
    const [status, message] = failures[code]
    const fault = error instanceof AccessError ? error : { status, message, code }
    const headers = new Headers(privateHeaders)
    if (error instanceof AccessError && error.retryAfter)
      headers.set('Retry-After', String(error.retryAfter))
    return req.method === 'HEAD'
      ? new NextResponse(null, { status: fault.status, headers })
      : NextResponse.json(
          {
            data: null,
            meta: { request_id: requestId },
            error: { code: fault.code, message: fault.message },
          },
          { status: fault.status, headers },
        )
  }
}
