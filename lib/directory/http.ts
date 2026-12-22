import 'server-only'
import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { AccessError, cookieName, handle } from '@/lib/auth/contracts'
import { db } from '@/lib/auth/database'
import { readJsonBody, sessions } from '@/lib/auth/http'
import { limit } from '@/lib/auth/records'
import { matches, verifier } from '@/lib/auth/vault'
import { municipalityPage } from './municipality-page'
import { city, revisionInput } from '@/lib/platform/contracts'
import {
  createDepartment,
  createEmployee,
  createUnit,
  department,
  departmentOption,
  directoryAccess,
  directoryQuery,
  editEmployee,
  editUnit,
  employee,
  employeeDetail,
  transferResult,
  municipalityQuery,
  mutationResult,
  passengerOption,
  recipientOption,
  unit,
  unitOption,
} from './contracts'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const writes = {
  'units.create': createUnit,
  'units.update': editUnit,
  'departments.create': createDepartment,
  'departments.deactivate': revisionInput,
  'employees.create': createEmployee,
  'employees.update': editEmployee,
}
const pages = {
  'units.list': unit,
  'departments.list': department,
  'employees.list': employee,
  'selectors.units': unitOption,
  'selectors.departments': departmentOption,
  'selectors.municipalities': city,
  'selectors.employees': passengerOption,
  'selectors.accounts': recipientOption,
}
const details = { access: directoryAccess, 'units.get': unit, 'employees.get': employee }
type Operation = keyof typeof writes | keyof typeof pages | keyof typeof details
type Methods = Partial<Record<'GET' | 'POST' | 'PATCH', Operation>>

const routes: Record<string, Methods> = {
  'directory/access': { GET: 'access' },
  units: { GET: 'units.list', POST: 'units.create' },
  'units/:id': { GET: 'units.get', PATCH: 'units.update' },
  employees: { GET: 'employees.list', POST: 'employees.create' },
  'employees/:id': { GET: 'employees.get', PATCH: 'employees.update' },
  departments: { GET: 'departments.list', POST: 'departments.create' },
  'departments/:id/deactivations': { POST: 'departments.deactivate' },
  'selectors/municipalities': { GET: 'selectors.municipalities' },
  'selectors/units': { GET: 'selectors.units' },
  'selectors/departments': { GET: 'selectors.departments' },
  'selectors/employees': { GET: 'selectors.employees' },
  'selectors/accounts': { GET: 'selectors.accounts' },
}
const errors = {
  ACTION_FORBIDDEN: [403, 'Esta ação não está disponível.'],
  FEATURE_DISABLED: [403, 'A seção necessária está desativada.'],
  NOT_FOUND: [404, 'Cadastro indisponível.'],
  METHOD_NOT_ALLOWED: [405, 'Método indisponível.'],
  VALIDATION_FAILED: [422, 'Confira os campos indicados.'],
  LEAD_CONFLICT: [409, 'A titularidade mudou. Reabra o cadastro antes de confirmar.'],
  STALE_REVISION: [409, 'O cadastro foi alterado. Reabra os dados antes de confirmar.'],
  STATE_CONFLICT: [409, 'A ação não está disponível no estado atual.'],
  IDEMPOTENCY_CONFLICT: [409, 'Esta tentativa já foi usada com outros dados.'],
  DEPENDENCY_UNAVAILABLE: [503, 'Não foi possível concluir agora. Tente novamente.'],
} as const
function hasKey<T extends object>(object: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(object, key)
}
const empty = z.strictObject({})
function nextId(item: z.infer<(typeof pages)[keyof typeof pages]>) {
  if ('id' in item) return item.id
  if ('code' in item) return item.code
  return 'employee_id' in item ? item.employee_id : item.recipient_account_id
}
function pageQuery(op: keyof typeof pages, raw: Record<string, string>, context: string) {
  const {
    limit: pageSize,
    q,
    uf,
    cursor,
  } = op === 'selectors.municipalities'
    ? municipalityQuery.parse(raw)
    : { ...directoryQuery.parse(raw), uf: undefined }
  const tag = (id: string) =>
    verifier('directory-list', JSON.stringify([context, op, q, uf, pageSize, id]))
  if (op === 'selectors.municipalities') {
    const page = municipalityPage(pageSize, cursor, tag)
    return {
      restarted: page.restarted,
      payload: { q, uf, limit: pageSize + 1, after: page.after },
      response: (rawResult: unknown) => {
        const { data, next } = page.read(rawResult)
        return { data, nextCursor: next }
      },
    }
  }
  let after: string | undefined
  if (cursor) {
    const [id, signature, ...rest] = cursor.split('.')
    if (
      !id ||
      !signature ||
      rest.length ||
      !z.uuid().safeParse(id).success ||
      !matches(signature, tag(id))
    )
      throw new AccessError('INVALID_INPUT')
    after = id
  }
  return {
    payload: { q, uf, limit: pageSize + 1, after },
    response: (rawResult: unknown) => {
      const checked = z
        .array(pages[op])
        .max(pageSize + 1)
        .safeParse(rawResult)
      if (!checked.success) throw new Error('DEPENDENCY_UNAVAILABLE')
      const data = checked.data.slice(0, pageSize)
      const last = data.at(-1)
      const end = checked.data.length > pageSize && last ? nextId(last) : null
      return { data, nextCursor: end ? end + '.' + tag(end) : null }
    },
  }
}

export async function directoryRoute(req: NextRequest, resource: string, parts: string[]) {
  const requestId = randomUUID()
  let allow: string | undefined
  let operation: Operation | undefined
  try {
    const isItem = ['units', 'employees', 'departments'].includes(resource) && parts.length > 0
    const path = [resource, ...(isItem ? [':id', ...parts.slice(1)] : parts)].join('/')
    const methods = routes[path]
    if (!methods || !hasKey(routes, path)) throw new Error('NOT_FOUND')
    const op = hasKey(methods, req.method) ? methods[req.method] : undefined
    if (!op) {
      allow = [...Object.keys(methods), 'OPTIONS'].join(', ')
      if (req.method === 'OPTIONS')
        return new NextResponse(null, { status: 204, headers: { ...headers, Allow: allow } })
      throw new Error('METHOD_NOT_ALLOWED')
    }
    const write = hasKey(writes, op)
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
    if (!session.view.org_id || session.view.role === 'platform')
      throw new AccessError('ACTION_FORBIDDEN')
    await limit(
      db,
      write ? 'directory-write' : 'directory-read',
      session.view.org_id + ':' + session.subject,
      write ? 30 : 120,
      60,
    )
    const target = isItem ? z.uuid().parse(parts[0]).toLowerCase() : null
    const params = req.nextUrl.searchParams
    if (new Set(params.keys()).size !== params.size) throw new AccessError('INVALID_INPUT')
    const query = Object.fromEntries(params)
    const page = hasKey(pages, op) ? pageQuery(op, query, session.view.context) : null
    const employment = op === 'employees.get' && query.view === 'employment'
    if (employment) z.strictObject({ view: z.literal('employment') }).parse(query)
    else if (!page) empty.parse(query)
    const key = write ? z.uuid().parse(req.headers.get('idempotency-key')) : null
    const payload = write ? writes[op].parse(await readJsonBody(req)) : (page?.payload ?? {})
    const transfer = op === 'employees.update' && 'expected_lead' in payload
    operation = op
    const [row] = employment
      ? await db.rows<{ result: unknown }>(
          'select sgi.directory_employee_detail($1,$2,$3) as result',
          [session.sid, session.subject, target],
        )
      : await db.rows<{ result: unknown }>(
          'select sgi.directory_command($1,$2,$3,$4,$5::text::jsonb,$6) as result',
          [session.sid, session.subject, op, target, JSON.stringify(payload), key],
        )
    let data: unknown
    let nextCursor: string | null = null
    if (page) ({ data, nextCursor } = page.response(row?.result))
    else {
      const schema = employment
        ? employeeDetail
        : transfer
          ? transferResult
          : hasKey(details, op)
            ? details[op]
            : mutationResult
      const result = schema.safeParse(row?.result)
      if (!result.success || (target && (!('id' in result.data) || result.data.id !== target)))
        throw new Error('DEPENDENCY_UNAVAILABLE')
      data = result.data
    }
    return NextResponse.json(
      {
        data,
        meta: {
          request_id: requestId,
          next_cursor: nextCursor,
          cursor_restarted: page?.restarted || undefined,
        },
        error: null,
      },
      { headers, status: op.endsWith('.create') ? 201 : 200 },
    )
  } catch (error) {
    let status: number, code: string, message: string
    let fields: { path: string; code: string }[] | undefined
    if (error instanceof z.ZodError) {
      const unknown = error.issues.some((issue) => issue.code === 'unrecognized_keys')
      status = unknown ? 400 : 422
      code = unknown ? 'INVALID_INPUT' : 'VALIDATION_FAILED'
      message = 'Confira os campos informados.'
      fields = error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code }))
    } else if (error instanceof AccessError) {
      ;({ status, code, message } = error)
    } else {
      const name =
        error instanceof Error && hasKey(errors, error.message)
          ? error.message
          : 'DEPENDENCY_UNAVAILABLE'
      code = name
      ;[status, message] = errors[name]
      if (error instanceof Error && 'detail' in error && typeof error.detail === 'string') {
        const field = error.detail
        const invalid =
          name === 'VALIDATION_FAILED' &&
          ['name', 'city', 'full_name', 'unit_id', 'department_id', 'corporate_email'].includes(
            field,
          )
        const inactiveDepartment =
          name === 'STATE_CONFLICT' &&
          field === 'department_id' &&
          (operation === 'employees.create' || operation === 'employees.update')
        if (invalid || inactiveDepartment) fields = [{ path: field, code: 'invalid_value' }]
      }
    }
    const res = NextResponse.json(
      { data: null, meta: { request_id: requestId }, error: { code, message, fields } },
      { headers, status },
    )
    if (allow) res.headers.set('Allow', allow)
    if (error instanceof AccessError && error.retryAfter)
      res.headers.set('Retry-After', String(error.retryAfter))
    return req.method === 'HEAD' ? new NextResponse(null, { status, headers: res.headers }) : res
  }
}
