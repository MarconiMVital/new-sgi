import 'server-only'
import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { AccessError, cookieName, handle } from '@/lib/auth/contracts'
import { db } from '@/lib/auth/database'
import { readJsonBody, sessions } from '@/lib/auth/http'
import { limit } from '@/lib/auth/records'
import { matches, verifier } from '@/lib/auth/vault'
import { privateHeaders } from '@/lib/files/content'
import {
  createRequest,
  decideRequest,
  requestDetail,
  requestList,
  requestQuery,
  requestResult,
  resubmitRequest,
} from './contracts'

import { transportWrites, tripDetail, tripOption, tripOptionsQuery } from './transport'

const writes = {
  create: createRequest,
  resubmit: resubmitRequest,
  decide: decideRequest,
  ...transportWrites,
}
const routes = {
  '': { GET: 'list', POST: 'create' },
  ':id': { GET: 'get' },
  'transport-options': { GET: 'tripOptions' },
  ':id/resubmissions': { POST: 'resubmit' },
  ':id/decisions': { POST: 'decide' },
  ':id/transport': { GET: 'transport' },
  ':id/transport-replacements': { POST: 'replace' },
  ':id/usage/:day/:vehicle': { PUT: 'usage' },
  ':id/extension': { PUT: 'extend' },
  ':id/final-date': { PUT: 'finish' },
} as const
const errors = {
  NOT_FOUND: [404, 'Solicitação ou referência indisponível.'],
  INVALID_INPUT: [400, 'Confira os campos informados.'],
  VALIDATION_FAILED: [422, 'Confira os campos indicados.'],
  ACTION_FORBIDDEN: [403, 'Esta ação não está disponível.'],
  FEATURE_DISABLED: [403, 'A seção necessária está desativada.'],
  PROJECT_CHANGED: [409, 'Os dados do projeto mudaram. Selecione o projeto novamente.'],
  STALE_REVISION: [409, 'A revisão mudou. Confira o pedido antes de confirmar.'],
  STATE_CONFLICT: [409, 'A situação atual do pedido impede esta alteração.'],
  IDEMPOTENCY_CONFLICT: [409, 'Esta tentativa já foi usada com outros dados.'],
  DEPENDENCY_UNAVAILABLE: [503, 'Não foi possível concluir agora. Tente novamente.'],
} as const
const fieldNames = new Set([
  ...Object.keys(createRequest.shape),
  'revision',
  'decision',
  'reason',
  'day',
  'entries',
  'effective_at',
  'vehicle_id',
  'assignment_id',
  'extended_until',
  'final_date',
])
function has<T extends object>(obj: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(obj, key)
}

function readList(query: Record<string, string>, context: string, tripOptions: boolean) {
  const { cursor, ...filters } = (tripOptions ? tripOptionsQuery : requestQuery).parse(query)
  const sign = (id: string) =>
    verifier(tripOptions ? 'trip-options' : 'request-list', JSON.stringify([context, filters, id]))
  const items = tripOptions ? z.array(tripOption) : requestList
  let after: string | undefined
  if (cursor) {
    const [id, signature, ...extra] = cursor.split('.')
    if (
      !id ||
      !z.uuid().safeParse(id).success ||
      !signature ||
      extra.length ||
      !matches(signature, sign(id))
    )
      throw new AccessError('INVALID_INPUT')
    after = id
  }
  return {
    input: { ...filters, after, limit: filters.limit + 1 },
    read(value: unknown) {
      const result = z
        .strictObject({ items: items.max(filters.limit + 1), total: z.int().nonnegative() })
        .safeParse(value)
      if (!result.success || result.data.items.length > result.data.total)
        throw new Error('DEPENDENCY_UNAVAILABLE')
      const data = result.data.items.slice(0, filters.limit)
      const last = data.at(-1)
      return {
        data,
        meta: {
          total: result.data.total,
          next_cursor:
            last && result.data.items.length > data.length ? last.id + '.' + sign(last.id) : null,
        },
      }
    },
  }
}
function failure(req: NextRequest, error: unknown, requestId: string) {
  let code: string, status: number, message: string
  let fields: { path: string; code: string }[] | undefined
  if (error instanceof AccessError) ({ code, status, message } = error)
  else {
    let key: keyof typeof errors = 'DEPENDENCY_UNAVAILABLE'
    if (error instanceof z.ZodError) {
      key = error.issues.some((i) => i.code === 'unrecognized_keys')
        ? 'INVALID_INPUT'
        : 'VALIDATION_FAILED'
      fields = error.issues.map((i) => ({ path: i.path.join('.'), code: i.code }))
    } else if (error instanceof Error && has(errors, error.message)) {
      key = error.message
      if (
        key === 'VALIDATION_FAILED' &&
        'detail' in error &&
        typeof error.detail === 'string' &&
        fieldNames.has(error.detail)
      )
        fields = [{ path: error.detail, code: 'invalid_value' }]
      if (key === 'PROJECT_CHANGED') fields = [{ path: 'project_ids', code: 'stale_revision' }]
    }
    code = key
    ;[status, message] = errors[key]
  }
  const headers = new Headers(privateHeaders)
  if (error instanceof AccessError && error.retryAfter)
    headers.set('Retry-After', String(error.retryAfter))
  return req.method === 'HEAD'
    ? new NextResponse(null, { status, headers })
    : NextResponse.json(
        { data: null, meta: { request_id: requestId }, error: { code, message, fields } },
        { status, headers },
      )
}
export async function requestRoute(req: NextRequest, parts: string[]) {
  const requestId = randomUUID()
  try {
    const target = parts.length ? z.uuid().safeParse(parts[0]).data?.toLowerCase() : null
    const options = parts.length === 1 && parts[0] === 'transport-options'
    if (parts.length && !target && !options) throw new Error('NOT_FOUND')
    const usagePath = parts.length === 4 && parts[1] === 'usage'
    const path = options
      ? 'transport-options'
      : usagePath
        ? ':id/usage/:day/:vehicle'
        : target
          ? [':id', ...parts.slice(1)].join('/')
          : ''
    if (!has(routes, path)) throw new Error('NOT_FOUND')
    const methods: Partial<
      Record<string, 'list' | 'get' | 'transport' | 'tripOptions' | keyof typeof writes>
    > = routes[path]
    const operation = has(methods, req.method) ? methods[req.method] : undefined
    if (!operation)
      return new NextResponse(null, {
        status: req.method === 'OPTIONS' ? 204 : 405,
        headers: { ...privateHeaders, Allow: [...Object.keys(methods), 'OPTIONS'].join(', ') },
      })
    const write = has(writes, operation)
    const origin = process.env.SGI_APP_ORIGIN
    if (
      write &&
      (!origin ||
        req.headers.get('origin') !== origin ||
        (req.headers.get('host') ?? req.nextUrl.host) !== new URL(origin).host)
    )
      throw new AccessError('ACTION_FORBIDDEN')
    const token = handle.safeParse(req.cookies.get(cookieName(false))?.value)
    if (!token.success) throw new AccessError('AUTH_REQUIRED')
    const context = req.headers.get('x-sgi-context')
    const session = await sessions.read(
      token.data,
      false,
      write,
      write || context !== null ? z.uuid().parse(context) : undefined,
    )
    if (!session.view.org_id || session.view.role === 'platform')
      throw new AccessError('ACTION_FORBIDDEN')
    await limit(
      db,
      write ? 'request-write' : 'request-read',
      session.view.org_id + ':' + session.subject,
      write ? 30 : 120,
      60,
    )
    const params = req.nextUrl.searchParams
    if (new Set(params.keys()).size !== params.size) throw new AccessError('INVALID_INPUT')
    const list =
      operation === 'list' || options
        ? readList(Object.fromEntries(params), session.view.context, options)
        : null
    if (!list && params.size) throw new AccessError('INVALID_INPUT')
    const key = write ? z.uuid().parse(req.headers.get('idempotency-key')) : null
    const input = write ? writes[operation].parse(await readJsonBody(req)) : (list?.input ?? {})
    const payload =
      operation === 'usage'
        ? {
            ...input,
            day: z.iso.date().parse(parts[2]),
            vehicle_id: z.uuid().parse(parts[3]).toLowerCase(),
          }
        : input
    let sql = 'select sgi.request_command($1,$2,$3,$4,$5::text::jsonb,$6) as result'
    let operationName = 'requests.' + operation
    if (operation === 'transport' || has(transportWrites, operation)) {
      sql = 'select sgi.trip_command($1,$2,$3,$4,$5::text::jsonb,$6) as result'
      operationName = operation === 'transport' ? 'trips.get' : 'trips.' + operation
    }
    const caller = [session.sid, session.subject]
    let args: (string | null)[] = [
      ...caller,
      operationName,
      target ?? null,
      JSON.stringify(payload),
      key,
    ]
    if (operation === 'get') {
      sql = 'select sgi.request_detail_v2($1,$2,$3) as result'
      args = [...caller, target ?? null]
    } else if (options) {
      sql = 'select sgi.trip_options($1,$2,$3::text::jsonb) as result'
      args = [...caller, JSON.stringify(payload)]
    }
    const [row] = await db.rows<{ result: unknown }>(sql, args)
    if (list) {
      const { data, meta } = list.read(row?.result)
      return NextResponse.json(
        { data, meta: { request_id: requestId, ...meta }, error: null },
        { headers: privateHeaders },
      )
    }
    const schema = operation === 'transport' ? tripDetail : write ? requestResult : requestDetail
    const result = schema.safeParse(row?.result)
    if (!result.success || (target && result.data.id !== target))
      throw new Error('DEPENDENCY_UNAVAILABLE')
    return NextResponse.json(
      { data: result.data, meta: { request_id: requestId }, error: null },
      { headers: privateHeaders, status: operation === 'create' ? 201 : 200 },
    )
  } catch (error) {
    return failure(req, error, requestId)
  }
}
