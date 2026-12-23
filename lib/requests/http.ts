import 'server-only'
import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { AccessError } from '@/lib/auth/contracts'
import { digest } from '@/lib/auth/vault'
import { db } from '@/lib/auth/database'
import { readJsonBody } from '@/lib/auth/http'
import { failure, has, pageCursor, requestAccess } from './boundary'
import { privateHeaders } from '@/lib/files/content'
import {
  createRequest,
  decideRequest,
  v4RequestDetail,
  v5CreateRequest,
  v5ResubmitRequest,
  v5RequestDetail,
  v5RequestList,
  shipmentParty,
  shipmentPartiesQuery,
  v3RequestDetail,
  v3RequestList,
  legacyRequestDetail,
  legacyRequestList,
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
  'shipment-parties': { GET: 'shipmentParties' },
  'transport-options': { GET: 'tripOptions' },
  ':id/resubmissions': { POST: 'resubmit' },
  ':id/decisions': { POST: 'decide' },
  ':id/transport': { GET: 'transport' },
  ':id/transport-replacements': { POST: 'replace' },
  ':id/usage/:day/:vehicle': { PUT: 'usage' },
  ':id/extension': { PUT: 'extend' },
  ':id/final-date': { PUT: 'finish' },
} as const
const readers = {
  original: {
    cursor: 'request-list',
    items: legacyRequestList,
    detail: legacyRequestDetail,
    sql: 'select sgi.request_detail_v2($1,$2,$3) as result',
  },
  '3': {
    cursor: 'request-list-v3',
    items: v3RequestList,
    detail: v3RequestDetail,
    sql: 'select sgi.request_detail_v3($1,$2,$3) as result',
  },
  '5': {
    cursor: 'request-list-v5',
    items: v5RequestList,
    detail: v5RequestDetail,
    sql: 'select sgi.request_detail_v5($1,$2,$3) as result',
  },
  '4': {
    cursor: 'request-list-v4',
    items: requestList,
    detail: v4RequestDetail,
    sql: 'select sgi.request_detail_v4($1,$2,$3) as result',
  },
}
function readList(
  query: Record<string, string>,
  context: string,
  selector: 'transport-options' | 'shipment-parties' | null,
  view: keyof typeof readers,
) {
  const { cursor, ...filters } = (
    selector === 'shipment-parties'
      ? shipmentPartiesQuery
      : selector
        ? tripOptionsQuery
        : requestQuery
  ).parse(query)
  if (
    !selector &&
    'finance_state' in filters &&
    filters.finance_state === 'recorded_settlement' &&
    view !== '4' &&
    view !== '5'
  )
    throw new AccessError('INVALID_INPUT')
  const { after, sign } = pageCursor(
    selector === 'transport-options' ? 'trip-options' : (selector ?? readers[view].cursor),
    context,
    filters,
    cursor,
  )
  const items =
    selector === 'shipment-parties'
      ? z.array(shipmentParty)
      : selector
        ? z.array(tripOption)
        : readers[view].items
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
export async function requestRoute(req: NextRequest, parts: string[]) {
  const requestId = randomUUID()
  try {
    const target = parts.length ? z.uuid().safeParse(parts[0]).data?.toLowerCase() : null
    const options =
      parts.length === 1 && (parts[0] === 'transport-options' || parts[0] === 'shipment-parties')
        ? parts[0]
        : null
    if (parts.length && !target && !options) throw new Error('NOT_FOUND')
    const usagePath = parts.length === 4 && parts[1] === 'usage'
    const path = options
      ? options
      : usagePath
        ? ':id/usage/:day/:vehicle'
        : target
          ? [':id', ...parts.slice(1)].join('/')
          : ''
    if (!has(routes, path)) throw new Error('NOT_FOUND')
    const methods: Partial<
      Record<
        string,
        'list' | 'get' | 'transport' | 'tripOptions' | 'shipmentParties' | keyof typeof writes
      >
    > = routes[path]
    const operation = has(methods, req.method) ? methods[req.method] : undefined
    if (!operation)
      return new NextResponse(null, {
        status: req.method === 'OPTIONS' ? 204 : 405,
        headers: { ...privateHeaders, Allow: [...Object.keys(methods), 'OPTIONS'].join(', ') },
      })
    const write = has(writes, operation)
    const { session, params } = await requestAccess(req, write, 'request')
    const version = req.headers.get('x-sgi-request-view')
    const view = version === '3' || version === '4' || version === '5' ? version : 'original'
    const list =
      operation === 'list' || options
        ? readList(Object.fromEntries(params), session.view.context, options, view)
        : null
    if (!list && params.size) throw new AccessError('INVALID_INPUT')
    const key = write ? z.uuid().parse(req.headers.get('idempotency-key')) : null
    let input: object = list?.input ?? {}
    if (write) {
      const body = await readJsonBody(req)
      if (view === '5' && (operation === 'create' || operation === 'resubmit')) {
        const data = (operation === 'create' ? v5CreateRequest : v5ResubmitRequest).parse(body)
        input =
          data.kind === 'people'
            ? data
            : {
                ...data,
                shipment: {
                  ...data.shipment,
                  attachments: (
                    data.shipment.attachments ?? (operation === 'create' ? [] : undefined)
                  )?.map(({ file_id, draft_handle }) => ({
                    file_id,
                    ...(draft_handle && { draft_handle_digest: digest(draft_handle) }),
                  })),
                },
              }
      } else input = writes[operation].parse(body)
    }
    const payload =
      operation === 'usage'
        ? {
            ...input,
            day: z.iso.date().parse(parts[2]),
            vehicle_id: z.uuid().parse(parts[3]).toLowerCase(),
          }
        : input
    let sql =
      view === '5'
        ? 'select sgi.request_command_v5($1,$2,$3,$4,$5::text::jsonb,$6) as result'
        : 'select sgi.request_command($1,$2,$3,$4,$5::text::jsonb,$6) as result'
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
      sql = readers[view].sql
      args = [...caller, target ?? null]
    } else if (operation === 'list' && view !== 'original') {
      sql =
        view === '5'
          ? 'select sgi.request_list_v5($1,$2,$3::text::jsonb) as result'
          : view === '4'
            ? 'select sgi.request_list_v4($1,$2,$3::text::jsonb) as result'
            : 'select sgi.request_list_v3($1,$2,$3::text::jsonb) as result'
      args = [...caller, JSON.stringify(payload)]
    } else if (options) {
      sql =
        options === 'shipment-parties'
          ? 'select sgi.request_shipment_parties($1,$2,$3::text::jsonb) as result'
          : 'select sgi.trip_options($1,$2,$3::text::jsonb) as result'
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
    const schema =
      operation === 'transport' ? tripDetail : write ? requestResult : readers[view].detail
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
