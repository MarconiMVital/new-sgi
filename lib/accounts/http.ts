import 'server-only'
import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { AccessError, handle } from '@/lib/auth/contracts'
import { db, type Parameter } from '@/lib/auth/database'
import { sessions, readJsonBody } from '@/lib/auth/http'
import { limit } from '@/lib/auth/records'
import { verifier, matches } from '@/lib/auth/vault'
import {
  account,
  accountOptions,
  accountDetail,
  changeResult,
  createAccount,
  createResult,
  listQuery,
  provisionQuery,
  provisionStatus,
  startChange,
  updateAccount,
  updateResult,
} from './contracts'

const privateHeaders = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const empty = z.strictObject({})
const reads = { get: account, options: accountOptions, provision_status: provisionStatus }
const writes = {
  create: { input: createAccount, output: createResult },
  update: { input: updateAccount, output: updateResult },
  change: { input: startChange, output: changeResult },
}
type Operation = keyof typeof reads | keyof typeof writes | 'list'
const errors = {
  NOT_FOUND: [404, 'Conta ou colaborador indisponível.'],
  ACTION_FORBIDDEN: [403, 'Esta ação está disponível apenas para o Admin da empresa.'],
  ACCOUNT_LINKED: [409, 'Já existe um vínculo para este colaborador ou endereço nesta empresa.'],
  LEAD_CONFLICT: [409, 'A titularidade mudou. Atualize os dados antes de confirmar.'],
  RECIPIENT_NOT_ALLOWED: [
    422,
    'Este ambiente não permite entrega para esse endereço. Confira a caixa autorizada.',
  ],
  LAST_ADMIN: [409, 'Mantenha pelo menos um administrador ativo na empresa.'],
  STALE_REVISION: [409, 'A conta foi alterada. Atualize os dados antes de continuar.'],
  IDEMPOTENCY_CONFLICT: [409, 'Esta tentativa já foi usada com outros dados.'],
  STATE_CONFLICT: [409, 'A situação atual da conta impede esta alteração.'],
  VALIDATION_FAILED: [422, 'Confira os campos informados.'],
  RATE_LIMITED: [429, 'O limite de solicitações foi atingido. Aguarde para tentar novamente.'],
  INVALID_INPUT: [400, 'Confira os campos informados.'],
  DEPENDENCY_UNAVAILABLE: [503, 'Não foi possível concluir agora. Tente novamente.'],
} as const
function route(parts: string[]): Partial<Record<string, Operation>> {
  if (!parts.length) return { GET: 'list', POST: 'create' }
  if (parts.length === 1 && parts[0] === 'options') return { GET: 'options' }
  if (parts.length === 1 && parts[0] === 'provision-status') return { GET: 'provision_status' }
  if (!z.uuid().safeParse(parts[0]).success) throw new Error('NOT_FOUND')
  if (parts.length === 1) return { GET: 'get', PATCH: 'update' }
  if (parts.length === 2 && parts[1] === 'identity-changes') return { POST: 'change' }
  throw new Error('NOT_FOUND')
}
function pagination(raw: Record<string, string>, context: string) {
  const { cursor, ...filters } = listQuery.parse(raw)
  const sign = (id: string) => verifier('account-page', JSON.stringify([context, filters, id]))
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
    payload: { ...filters, after, limit: filters.limit + 1 },
    result(rawRows: unknown) {
      const rows = z
        .array(account)
        .max(filters.limit + 1)
        .safeParse(rawRows)
      if (!rows.success) throw new Error('DEPENDENCY_UNAVAILABLE')
      const data = rows.data.slice(0, filters.limit)
      const last = data.at(-1)
      const next = rows.data.length > data.length && last ? last.id + '.' + sign(last.id) : null
      return { data, next }
    },
  }
}

export async function accountsRoute(req: NextRequest, parts: string[]) {
  const requestId = randomUUID()
  try {
    const methods = route(parts)
    const op = methods[req.method]
    if (!op) {
      const allow = [...Object.keys(methods), 'OPTIONS'].join(', ')
      return new NextResponse(null, {
        status: req.method === 'OPTIONS' ? 204 : 405,
        headers: { ...privateHeaders, Allow: allow },
      })
    }
    const write = op === 'create' || op === 'update' || op === 'change'
    const origin = process.env.SGI_APP_ORIGIN
    if (
      write &&
      (!origin ||
        req.headers.get('origin') !== origin ||
        (req.headers.get('host') ?? req.nextUrl.host) !== new URL(origin).host)
    )
      throw new AccessError('ACTION_FORBIDDEN')
    const token = handle.safeParse(req.cookies.get('sgi_session')?.value)
    if (!token.success) throw new AccessError('AUTH_REQUIRED')
    const context = req.headers.get('x-sgi-context')
    const session = await sessions.read(
      token.data,
      false,
      write,
      write || context !== null ? z.uuid().parse(context) : undefined,
    )
    if (session.view.role !== 'admin' || !session.view.org_id)
      throw new AccessError('ACTION_FORBIDDEN')
    await limit(
      db,
      write ? 'accounts-write' : 'accounts-read',
      session.view.org_id + '/' + session.subject,
      write ? 30 : 120,
      60,
    )
    const params = req.nextUrl.searchParams
    if (new Set(params.keys()).size !== params.size) throw new AccessError('INVALID_INPUT')
    const raw = Object.fromEntries(params)
    const page = op === 'list' ? pagination(raw, session.view.context) : null
    const byEmployee = op === 'provision_status' ? provisionQuery.parse(raw) : null
    const management = op === 'get' && raw.view === 'management'
    if (management) z.strictObject({ view: z.literal('management') }).parse(raw)
    else if (!page && !byEmployee) empty.parse(raw)
    const target =
      byEmployee?.employee_id ?? (['get', 'update', 'change'].includes(op) ? parts[0]! : null)
    const payload = write ? writes[op].input.parse(await readJsonBody(req)) : (page?.payload ?? {})
    const keyHeader = req.headers.get('idempotency-key')
    const key = write
      ? op === 'create' && keyHeader === null
        ? randomUUID()
        : z.uuid().parse(keyHeader)
      : null
    const args = [session.sid, session.subject, op, target, JSON.stringify(payload), key]
    let query = 'select sgi.account_command($1,$2,$3,$4,$5::text::jsonb,$6) as result'
    let parameters: Parameter[] = args
    if (management) {
      query = 'select sgi.account_detail_v2($1,$2,$3) as result'
      parameters = [session.sid, session.subject, target]
    } else if (op === 'create' || op === 'change') {
      query = 'select sgi.account_delivery_command($1,$2,$3,$4,$5::text::jsonb,$6) as result'
    }
    const [row] = await db.rows<{ result: unknown }>(query, parameters)
    let data: unknown
    let next: string | null = null
    if (op === 'list' && page) ({ data, next } = page.result(row?.result))
    else if (op !== 'list') {
      const result = (management ? accountDetail : write ? writes[op].output : reads[op]).safeParse(
        row?.result,
      )
      if (
        !result.success ||
        ((op === 'get' || op === 'update') && (!('id' in result.data) || result.data.id !== target))
      )
        throw new Error('DEPENDENCY_UNAVAILABLE')
      data = result.data
    }
    const body =
      op === 'create'
        ? data
        : { data, meta: { request_id: requestId, next_cursor: next }, error: null }
    return NextResponse.json(body, {
      status: op === 'create' || op === 'change' ? 202 : 200,
      headers: privateHeaders,
    })
  } catch (e) {
    const fallback =
      e instanceof Error && Object.hasOwn(errors, e.message)
        ? (e.message as keyof typeof errors)
        : 'DEPENDENCY_UNAVAILABLE'
    let [status, message]: [number, string] = [...errors[fallback]]
    let code: string = fallback
    if (e instanceof AccessError) ({ status, message, code } = e)
    if (e instanceof z.ZodError) {
      const malformed = e.issues.some((x) => x.code === 'unrecognized_keys')
      status = malformed ? 400 : 422
      code = malformed ? 'INVALID_INPUT' : 'VALIDATION_FAILED'
      message = 'Confira os campos informados.'
    }
    const fields =
      e instanceof z.ZodError
        ? e.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code }))
        : undefined
    const res = NextResponse.json(
      {
        code,
        message,
        data: null,
        meta: { request_id: requestId },
        error: { code, message, fields },
      },
      { status, headers: privateHeaders },
    )
    if (e instanceof AccessError && e.retryAfter)
      res.headers.set('Retry-After', String(e.retryAfter))
    else if (
      code === 'RATE_LIMITED' &&
      e instanceof Error &&
      'detail' in e &&
      typeof e.detail === 'string' &&
      /^[1-9]\d{0,3}$/.test(e.detail)
    )
      res.headers.set('Retry-After', e.detail)
    return res
  }
}
