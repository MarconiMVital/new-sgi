import 'server-only'
import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { AccessError } from '@/lib/auth/contracts'
import { db } from '@/lib/auth/database'
import { readJsonBody } from '@/lib/auth/http'
import { privateHeaders } from '@/lib/files/content'
import { failure, requestAccess, pageCursor } from '@/lib/requests/boundary'
import {
  allowanceDecision,
  allowanceDetail,
  allowancePage,
  allowanceQuery,
  legacyAllowanceQuery,
  legacyAllowancePage,
  legacyAllowanceDetail,
  allowanceSupplement,
} from './contracts'

function route(parts: string[]) {
  if (!parts.length) return { op: 'list', method: 'GET', id: null } as const
  const id = z.uuid().safeParse(parts[0]).data?.toLowerCase()
  if (id && parts.length === 1) return { op: 'get', method: 'GET', id } as const
  if (id && parts.length === 2) {
    if (parts[1] === 'decisions') return { op: 'decide', method: 'POST', id } as const
    if (parts[1] === 'supplements') return { op: 'supplement', method: 'POST', id } as const
  }
  throw new Error('NOT_FOUND')
}
export async function allowanceRoute(req: NextRequest, parts: string[]) {
  const requestId = randomUUID()
  try {
    const { op, method, id } = route(parts)
    if (req.method !== method)
      return new NextResponse(null, {
        status: req.method === 'OPTIONS' ? 204 : 405,
        headers: { ...privateHeaders, Allow: method + ', OPTIONS' },
      })
    const write = method === 'POST'
    const { session, params } = await requestAccess(req, write, 'allowance')
    if (op !== 'list' && params.size) throw new AccessError('INVALID_INPUT')
    const current = req.headers.get('x-sgi-allowance-view') === '2'
    const filter =
      op === 'list'
        ? (current ? allowanceQuery : legacyAllowanceQuery).parse(Object.fromEntries(params))
        : null
    const cursor = filter
      ? pageCursor(
          current ? 'allowance-list-v2' : 'allowance-list',
          session.view.context,
          { category: filter.category, limit: filter.limit },
          filter.cursor,
        )
      : null
    const key = write ? z.uuid().parse(req.headers.get('idempotency-key')) : null
    let input: object = {}
    if (filter && cursor)
      input = { category: filter.category, limit: filter.limit + 1, after: cursor.after }
    if (write)
      input = (op === 'decide' ? allowanceDecision : allowanceSupplement).parse(
        await readJsonBody(req),
      )
    const [row] = await db.rows<{ result: unknown }>(
      current
        ? 'select sgi.allowance_command_v2($1,$2,$3,$4,$5::text::jsonb,$6) as result'
        : 'select sgi.allowance_command($1,$2,$3,$4,$5::text::jsonb,$6) as result',
      [session.sid, session.subject, 'allowances.' + op, id, JSON.stringify(input), key],
    )
    if (filter && cursor) {
      const parsed = (current ? allowancePage : legacyAllowancePage).safeParse(row?.result)
      if (!parsed.success) throw new Error('DEPENDENCY_UNAVAILABLE')
      const { items, total, counts, pending_cents } = parsed.data
      const countsByCategory: Partial<Record<string, number>> = counts
      if (
        items.length > filter.limit + 1 ||
        items.length > total ||
        total !== countsByCategory[filter.category]
      )
        throw new Error('DEPENDENCY_UNAVAILABLE')
      const data = items.slice(0, filter.limit)
      const last = data.at(-1)
      const next_cursor =
        last && items.length > data.length ? last.id + '.' + cursor.sign(last.id) : null
      return NextResponse.json(
        {
          data,
          meta: { request_id: requestId, total, counts, pending_cents, next_cursor },
          error: null,
        },
        { headers: privateHeaders },
      )
    }
    const parsed = (current ? allowanceDetail : legacyAllowanceDetail).safeParse(row?.result)
    if (!parsed.success || parsed.data.id !== id) throw new Error('DEPENDENCY_UNAVAILABLE')
    return NextResponse.json(
      { data: parsed.data, meta: { request_id: requestId }, error: null },
      { headers: privateHeaders },
    )
  } catch (error) {
    return failure(req, error, requestId)
  }
}
