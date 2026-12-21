import 'server-only'
import { randomUUID } from 'node:crypto'
import { type NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { AccessError } from '@/lib/auth/contracts'
import { db } from '@/lib/auth/database'
import { readJsonBody } from '@/lib/auth/http'
import { privateHeaders } from '@/lib/files/content'
import { failure, pageCursor, requestAccess } from '@/lib/requests/boundary'
import {
  settlementDetail,
  settlementItem,
  settlementOption,
  settlementQuery,
  settlementRecord,
  settlementSelectorQuery,
} from './contracts'

type Operation = 'list' | 'options' | 'get' | 'record'
const listResult = z.strictObject({ items: z.array(settlementItem), total: z.int().nonnegative() })
const optionsResult = z
  .strictObject({ items: z.array(settlementOption) })
  .transform((page) => ({ ...page, total: undefined }))

function readPage(op: 'list' | 'options', params: URLSearchParams, context: string) {
  const query = Object.fromEntries(params)
  const filters =
    op === 'list' ? settlementQuery.parse(query) : settlementSelectorQuery.parse(query)
  const { cursor, limit, ...search } = filters
  const input = Object.fromEntries(Object.entries(search).filter(([field]) => field !== 'purpose'))
  const { after, sign } = pageCursor('settlements-' + op, context, { ...search, limit }, cursor)
  return {
    input: { ...input, limit: limit + 1, after },
    read(value: unknown) {
      const parsed = (op === 'list' ? listResult : optionsResult).safeParse(value)
      if (!parsed.success) throw new Error('DEPENDENCY_UNAVAILABLE')
      const { items, total } = parsed.data
      if ('id' in search && items.some((row) => row.id !== search.id))
        throw new Error('DEPENDENCY_UNAVAILABLE')
      if (items.length > limit + 1 || (total !== undefined && items.length > total))
        throw new Error('DEPENDENCY_UNAVAILABLE')
      const data = items.slice(0, limit)
      const last = data.at(-1)
      return {
        data,
        meta: {
          total,
          next_cursor: last && items.length > limit ? last.id + '.' + sign(last.id) : null,
        },
      }
    },
  }
}

export async function settlementRoute(
  req: NextRequest,
  resource: 'list' | 'options' | 'allowance',
  target?: string,
) {
  const requestId = randomUUID()
  try {
    const write = resource === 'allowance' && req.method === 'POST'
    const id = resource === 'allowance' ? z.uuid().safeParse(target).data?.toLowerCase() : null
    if (resource === 'allowance' && !id) throw new Error('NOT_FOUND')
    if (!write && req.method !== 'GET')
      return new NextResponse(null, {
        status: req.method === 'OPTIONS' ? 204 : 405,
        headers: {
          ...privateHeaders,
          Allow: resource === 'allowance' ? 'GET, POST, OPTIONS' : 'GET, OPTIONS',
        },
      })
    const op: Operation = resource === 'allowance' ? (write ? 'record' : 'get') : resource
    const { session, params } = await requestAccess(req, write, 'settlement')
    const page =
      op === 'list' || op === 'options' ? readPage(op, params, session.view.context) : null
    if (!page && params.size) throw new AccessError('INVALID_INPUT')
    const key = write ? z.uuid().parse(req.headers.get('idempotency-key')) : null
    const input = write ? settlementRecord.parse(await readJsonBody(req)) : (page?.input ?? {})
    const [row] = await db.rows<{ result: unknown }>(
      'select sgi.settlement_command($1,$2,$3,$4,$5::text::jsonb,$6) as result',
      [session.sid, session.subject, 'settlements.' + op, id ?? null, JSON.stringify(input), key],
    )
    if (page) {
      const { data, meta } = page.read(row?.result)
      return NextResponse.json(
        { data, meta: { request_id: requestId, ...meta }, error: null },
        { headers: privateHeaders },
      )
    }
    const parsed = (write ? settlementOption : settlementDetail).safeParse(row?.result)
    if (!parsed.success || parsed.data.id !== id || (write && parsed.data.used_cents === null))
      throw new Error('DEPENDENCY_UNAVAILABLE')
    return NextResponse.json(
      { data: parsed.data, meta: { request_id: requestId }, error: null },
      { headers: privateHeaders },
    )
  } catch (error) {
    return failure(req, error, requestId)
  }
}
