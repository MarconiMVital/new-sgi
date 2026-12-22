import 'server-only'
import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { AccessError, cookieName, handle } from '@/lib/auth/contracts'
import { db } from '@/lib/auth/database'
import { readJsonBody, sessions } from '@/lib/auth/http'
import { limit } from '@/lib/auth/records'
import { matches, verifier } from '@/lib/auth/vault'
import { directoryQuery, mutationResult } from '@/lib/directory/contracts'
import { revisionInput } from '@/lib/platform/contracts'
import {
  administrator,
  administratorResult,
  membershipResult,
  leadResult,
  financialSummary,
  createGroup,
  editGroup,
  group,
  leadChange,
  member,
  permissionEntry,
  selectorPurpose,
} from './contracts'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const empty = z.strictObject({})
const writes = {
  'groups.create': createGroup,
  'groups.update': editGroup,
  'groups.deactivate': revisionInput,
  'members.add': revisionInput,
  'members.remove': revisionInput,
  'lead.set': leadChange,
  'admins.add': revisionInput,
  'admins.remove': revisionInput,
}
const pages = {
  'groups.list': group,
  'members.list': member,
  'admins.list': administrator,
  'selectors.accounts': member,
}
const results = {
  'admins.add': administratorResult,
  'admins.remove': administratorResult,
  'lead.set': leadResult,
  'members.add': membershipResult,
  'members.remove': membershipResult,
}
const reads = {
  'finance.summary': financialSummary,
  'permissions.list': permissionEntry.array(),
  'groups.get': group,
  'groups.lead': group,
}
type Operation = keyof typeof writes | keyof typeof pages | keyof typeof reads
type Resource = 'permissions' | 'groups' | 'accounts' | 'selectors'
const routes: Record<string, Record<string, Operation>> = {
  permissions: { GET: 'permissions.list' },
  'permissions/financial-summary': { GET: 'finance.summary' },
  groups: { GET: 'groups.list', POST: 'groups.create' },
  'groups/lead': { GET: 'groups.lead' },
  'groups/:id': { GET: 'groups.get', PATCH: 'groups.update' },
  'groups/:id/deactivations': { POST: 'groups.deactivate' },
  'groups/:id/members': { GET: 'members.list' },
  'groups/:id/members/:id': { PUT: 'members.add', DELETE: 'members.remove' },
  'groups/:id/lead': { PUT: 'lead.set' },
  'accounts/administrators': { GET: 'admins.list' },
  'accounts/:id/administrator': { PUT: 'admins.add', DELETE: 'admins.remove' },
  'selectors/accounts': { GET: 'selectors.accounts' },
}
const errors = {
  ACTION_FORBIDDEN: [403, 'Você não tem acesso a esta ação.'],
  FEATURE_DISABLED: [403, 'A funcionalidade está desativada nesta empresa.'],
  NOT_FOUND: [404, 'Registro indisponível.'],
  LAST_ADMIN: [409, 'Mantenha pelo menos um administrador ativo na empresa.'],
  LEAD_CONFLICT: [409, 'O titular mudou. Confira a designação atual antes de prosseguir.'],
  STALE_REVISION: [409, 'Os dados mudaram. Confira a versão atual antes de prosseguir.'],
  STATE_CONFLICT: [409, 'A situação atual impede esta alteração.'],
  IDEMPOTENCY_CONFLICT: [409, 'Esta tentativa já foi usada com outros dados.'],
  INVALID_INPUT: [400, 'Confira os campos informados.'],
  VALIDATION_FAILED: [422, 'Confira os campos informados.'],
  DEPENDENCY_UNAVAILABLE: [503, 'Não foi possível concluir agora. Tente novamente.'],
} as const

function has<T extends object>(table: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(table, key)
}
function pagination(
  op: keyof typeof pages,
  raw: Record<string, string>,
  context: string,
  target: string | null,
) {
  const filters =
    op === 'selectors.accounts'
      ? directoryQuery.extend({ purpose: selectorPurpose }).parse(raw)
      : directoryQuery.parse(raw)
  const { cursor, ...rest } = filters
  const sign = (id: string) =>
    verifier('permissions-page', JSON.stringify([context, op, target, rest, id]))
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
    payload: { ...rest, limit: rest.limit + 1, after },
    read(input: unknown) {
      const result = z
        .array(pages[op])
        .max(rest.limit + 1)
        .safeParse(input)
      if (!result.success) throw new Error('DEPENDENCY_UNAVAILABLE')
      const data = result.data.slice(0, rest.limit)
      const last = data.at(-1)
      const next = result.data.length > rest.limit && last ? last.id + '.' + sign(last.id) : null
      return { data, next }
    },
  }
}
export async function permissionRoute(req: NextRequest, resource: Resource, parts: string[]) {
  const requestId = randomUUID()
  try {
    if (parts.includes(':id')) throw new Error('NOT_FOUND')
    const detailQuery =
      resource === 'groups' &&
      !parts.length &&
      req.method === 'GET' &&
      req.nextUrl.searchParams.has('id')
    const segments = detailQuery ? [z.uuid().parse(req.nextUrl.searchParams.get('id'))] : parts
    const path = [
      resource,
      ...segments.map((part) => (z.uuid().safeParse(part).success ? ':id' : part)),
    ].join('/')
    if (!has(routes, path)) throw new Error('NOT_FOUND')
    const methods = routes[path]!
    const op = has(methods, req.method) && methods[req.method]
    if (!op)
      return new NextResponse(null, {
        status: req.method === 'OPTIONS' ? 204 : 405,
        headers: { ...headers, Allow: [...Object.keys(methods), 'OPTIONS'].join(', ') },
      })
    const write = has(writes, op)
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
    const expected = req.headers.get('x-sgi-context')
    const session = await sessions.read(
      token.data,
      false,
      write,
      write || expected !== null ? z.uuid().parse(expected) : undefined,
    )
    if (session.view.role !== 'admin' || !session.view.org_id)
      throw new AccessError('ACTION_FORBIDDEN')
    await limit(
      db,
      write ? 'permissions-write' : 'permissions-read',
      session.view.org_id + '/' + session.subject,
      write ? 30 : 120,
      60,
    )
    const ids = segments
      .filter((part) => z.uuid().safeParse(part).success)
      .map((id) => id.toLowerCase())
    const target = ids[0] ?? null
    const params = req.nextUrl.searchParams
    if (new Set(params.keys()).size !== params.size) throw new AccessError('INVALID_INPUT')
    const raw = Object.fromEntries(params)
    if (detailQuery) delete raw.id
    const page = has(pages, op) ? pagination(op, raw, session.view.context, target) : null
    if (!page) empty.parse(raw)
    // A substituição carrega os grants das filiais em uma única transação.
    const grantBudget = op === 'groups.create' || op === 'groups.update' ? 1024 * 1024 : undefined
    const payload = write
      ? writes[op].parse(await readJsonBody(req, grantBudget))
      : (page?.payload ?? {})
    const key = write ? z.uuid().parse(req.headers.get('idempotency-key')) : null
    const [row] = await db.rows<{ result: unknown }>(
      'select sgi.permissions_command($1,$2,$3,$4,$5,$6::text::jsonb,$7) as result',
      [session.sid, session.subject, op, target, ids[1] ?? null, JSON.stringify(payload), key],
    )
    let data: unknown
    let next: string | null = null
    if (page) ({ data, next } = page.read(row?.result))
    else {
      const output = has(reads, op) ? reads[op] : has(results, op) ? results[op] : mutationResult
      const result = output.safeParse(row?.result)
      if (!result.success || (target && (!('id' in result.data) || result.data.id !== target)))
        throw new Error('DEPENDENCY_UNAVAILABLE')
      data = result.data
      if (
        has(results, op) &&
        'account_id' in result.data &&
        (!('group_id' in result.data) ||
          result.data.account_id !== ids[1] ||
          result.data.group_id !== target)
      )
        throw new Error('DEPENDENCY_UNAVAILABLE')
    }
    return NextResponse.json(
      { data, meta: { request_id: requestId, next_cursor: next }, error: null },
      { headers, status: op === 'groups.create' ? 201 : 200 },
    )
  } catch (e) {
    let code: string, message: string, status: number
    let fields: { path: string; code: string }[] | undefined
    if (e instanceof AccessError) {
      ;({ code, message, status } = e)
    } else {
      let kind: keyof typeof errors = 'DEPENDENCY_UNAVAILABLE'
      if (e instanceof z.ZodError) {
        kind = e.issues.some((issue) => issue.code === 'unrecognized_keys')
          ? 'INVALID_INPUT'
          : 'VALIDATION_FAILED'
        fields = e.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code }))
      } else if (e instanceof Error && has(errors, e.message)) {
        kind = e.message
      }
      code = kind
      ;[status, message] = errors[kind]
    }
    const res = NextResponse.json(
      { data: null, meta: { request_id: requestId }, error: { code, message, fields } },
      { status, headers },
    )
    if (e instanceof AccessError && e.retryAfter)
      res.headers.set('Retry-After', String(e.retryAfter))
    return req.method === 'HEAD' ? new NextResponse(null, { status, headers: res.headers }) : res
  }
}
