import 'server-only'
import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { AccessError, cookieName, handle } from '@/lib/auth/contracts'
import { readJsonBody, sessions } from '@/lib/auth/http'
import { db } from '@/lib/auth/database'
import { limit } from '@/lib/auth/records'
import { matches, verifier } from '@/lib/auth/vault'
import { directoryQuery, mutationResult } from '@/lib/directory/contracts'
import { municipalityPage } from '@/lib/directory/municipality-page'
import { city } from '@/lib/platform/contracts'
import { requestProjectOption } from '@/lib/requests/contracts'
import {
  client,
  clientOption,
  clientSelectorQuery,
  createClient,
  createProject,
  createVehicleEntry,
  editClient,
  editProject,
  editVehicleEntry,
  project,
  projectOption,
  projectQuery,
  projectSelectorQuery,
  vehicleEntry,
  vehicleKind,
  vehicleOption,
  vehicleSelectorQuery,
  citySelectorQuery,
  type VehicleKind,
} from './contracts'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const empty = z.strictObject({})
const writes = {
  'clients.create': createClient,
  'clients.update': editClient,
  'projects.create': createProject,
  'projects.update': editProject,
  'vehicle_catalogs.create': createVehicleEntry,
  'vehicle_catalogs.update': editVehicleEntry,
}
const pages = {
  'clients.list': { query: directoryQuery, item: client },
  'projects.list': { query: projectQuery, item: project },
  'vehicle_catalogs.list': { query: directoryQuery, item: vehicleEntry },
  'selectors.clients': { query: clientSelectorQuery, item: clientOption },
  'selectors.projects': { query: projectSelectorQuery, item: projectOption },
  'selectors.vehicle_catalogs': { query: vehicleSelectorQuery, item: vehicleOption },
  'selectors.municipalities': { query: citySelectorQuery, item: city },
}
const details = {
  'clients.get': client,
  'projects.get': project,
  'vehicle_catalogs.get': vehicleEntry,
}
type Operation = keyof typeof writes | keyof typeof pages | keyof typeof details
type Resource = 'clients' | 'projects' | 'vehicle-catalogs' | 'selectors'
const methods: Record<string, Partial<Record<'GET' | 'POST' | 'PATCH', Operation>>> = {
  clients: { GET: 'clients.list', POST: 'clients.create' },
  'clients/:id': { GET: 'clients.get', PATCH: 'clients.update' },
  projects: { GET: 'projects.list', POST: 'projects.create' },
  'projects/:id': { GET: 'projects.get', PATCH: 'projects.update' },
  'vehicle-catalogs': { GET: 'vehicle_catalogs.list', POST: 'vehicle_catalogs.create' },
  'vehicle-catalogs/:id': { GET: 'vehicle_catalogs.get', PATCH: 'vehicle_catalogs.update' },
  'selectors/clients': { GET: 'selectors.clients' },
  'selectors/projects': { GET: 'selectors.projects' },
  'selectors/vehicle-catalogs': { GET: 'selectors.vehicle_catalogs' },
  'selectors/municipalities': { GET: 'selectors.municipalities' },
}

const errors = {
  NOT_FOUND: [404, 'Cadastro indisponível.'],
  INVALID_INPUT: [400, 'Confira os campos informados.'],
  VALIDATION_FAILED: [422, 'Confira os campos indicados.'],
  ACTION_FORBIDDEN: [403, 'Esta ação não está disponível.'],
  FEATURE_DISABLED: [403, 'A seção necessária está desativada.'],
  STALE_REVISION: [409, 'O cadastro mudou. Reabra os dados antes de confirmar.'],
  PROJECT_CODE_TAKEN: [
    409,
    'Já existe um projeto com este código para a classificação e o cliente informados.',
  ],
  PROJECT_IN_USE: [
    409,
    'O projeto já tem uma associação. Para mudar o cliente ou a classificação, cadastre outro projeto.',
  ],
  STATE_CONFLICT: [409, 'A opção já existe ou a situação atual impede a alteração.'],
  IDEMPOTENCY_CONFLICT: [409, 'Esta tentativa já foi usada com outros dados.'],
  DEPENDENCY_UNAVAILABLE: [503, 'Não foi possível concluir agora. Tente novamente.'],
} as const
function has<T extends object>(table: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(table, key)
}

function destination(resource: Resource, parts: string[]) {
  let kind: VehicleKind | undefined
  if (resource === 'vehicle-catalogs') {
    const parsed = vehicleKind.safeParse(parts[0])
    if (!parsed.success) throw new Error('NOT_FOUND')
    kind = parsed.data
    parts = parts.slice(1)
  }
  if (resource === 'selectors') return { path: [resource, ...parts].join('/'), target: null, kind }
  if (parts.length === 0) return { path: resource, target: null, kind }
  const id = z.uuid().safeParse(parts[0])
  if (!id.success || parts.length !== 1) throw new Error('NOT_FOUND')
  return { path: resource + '/:id', target: id.data.toLowerCase(), kind }
}

function listPage(
  op: keyof typeof pages,
  raw: Record<string, string>,
  context: string,
  kind?: VehicleKind,
) {
  const versioned = op === 'selectors.projects' && raw.with_revision === 'true'
  const schema = versioned
    ? directoryQuery.extend({ purpose: z.literal('request'), with_revision: z.literal('true') })
    : pages[op].query
  const { cursor, ...filters } = schema.parse(raw)
  const expectedKind = kind ?? ('kind' in filters ? filters.kind : undefined)
  const tag = (key: string) =>
    verifier('catalog-list', JSON.stringify([context, op, kind, filters, key]))
  if (op === 'selectors.municipalities') {
    const page = municipalityPage(filters.limit, cursor, tag)
    return {
      versioned,
      restarted: page.restarted,
      payload: { ...filters, limit: filters.limit + 1, after: page.after },
      read: page.read,
    }
  }
  let after: string | undefined
  if (cursor) {
    const [key, signature, ...extra] = cursor.split('.')
    if (
      !key ||
      !z.uuid().safeParse(key).success ||
      !signature ||
      extra.length ||
      !matches(signature, tag(key))
    )
      throw new AccessError('INVALID_INPUT')
    after = key
  }
  return {
    versioned,
    payload: { ...filters, limit: filters.limit + 1, after },
    read(value: unknown) {
      const result = z
        .array(versioned ? requestProjectOption : pages[op].item)
        .max(filters.limit + 1)
        .safeParse(value)
      if (
        !result.success ||
        result.data.some((item) => 'kind' in item && item.kind !== expectedKind)
      )
        throw new Error('DEPENDENCY_UNAVAILABLE')
      const data = result.data.slice(0, filters.limit)
      const last = data.at(-1)
      const key = last && result.data.length > data.length ? last.id : null
      return { data, next: key ? key + '.' + tag(key) : null }
    },
  }
}

export async function catalogRoute(req: NextRequest, resource: Resource, parts: string[]) {
  const requestId = randomUUID()
  try {
    const { path, target, kind } = destination(resource, parts)
    const allowed = methods[path]
    if (!allowed || !has(methods, path)) throw new Error('NOT_FOUND')
    const op = has(allowed, req.method) ? allowed[req.method] : undefined
    if (!op)
      return new NextResponse(null, {
        status: req.method === 'OPTIONS' ? 204 : 405,
        headers: { ...headers, Allow: [...Object.keys(allowed), 'OPTIONS'].join(', ') },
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
    if (
      !session.view.org_id ||
      session.view.role === 'platform' ||
      (resource === 'vehicle-catalogs' && session.view.role !== 'admin')
    )
      throw new AccessError('ACTION_FORBIDDEN')
    await limit(
      db,
      write ? 'catalog-write' : 'catalog-read',
      session.view.org_id + ':' + session.subject,
      write ? 30 : 120,
      60,
    )
    const params = req.nextUrl.searchParams
    if (new Set(params.keys()).size !== params.size) throw new AccessError('INVALID_INPUT')
    const query = Object.fromEntries(params)
    const page = has(pages, op) ? listPage(op, query, session.view.context, kind) : null
    if (!page) empty.parse(query)
    const key = write ? z.uuid().parse(req.headers.get('idempotency-key')) : null
    const input = write ? writes[op].parse(await readJsonBody(req)) : (page?.payload ?? {})
    const [row] = page?.versioned
      ? await db.rows<{ result: unknown }>(
          "select sgi.request_project_options($1,$2,$3::text::jsonb - 'with_revision') as result",
          [session.sid, session.subject, JSON.stringify(input)],
        )
      : await db.rows<{ result: unknown }>(
          'select sgi.catalog_command($1,$2,$3,$4,$5::text::jsonb,$6) as result',
          [
            session.sid,
            session.subject,
            op,
            target,
            JSON.stringify(kind ? { ...input, kind } : input),
            key,
          ],
        )
    let data: unknown
    let next: string | null = null
    if (page) ({ data, next } = page.read(row?.result))
    else {
      const schema = has(details, op) ? details[op] : mutationResult
      const result = schema.safeParse(row?.result)
      if (
        !result.success ||
        (target && result.data.id !== target) ||
        ('kind' in result.data && result.data.kind !== kind)
      )
        throw new Error('DEPENDENCY_UNAVAILABLE')
      data = result.data
    }
    return NextResponse.json(
      {
        data,
        meta: {
          request_id: requestId,
          next_cursor: next,
          cursor_restarted: page?.restarted || undefined,
        },
        error: null,
      },
      { headers, status: op.endsWith('.create') ? 201 : 200 },
    )
  } catch (error) {
    let code: string, status: number, message: string
    let fields: { path: string; code: string }[] | undefined
    if (error instanceof AccessError) ({ code, status, message } = error)
    else {
      let name: keyof typeof errors = 'DEPENDENCY_UNAVAILABLE'
      if (error instanceof z.ZodError) {
        name = error.issues.some((issue) => issue.code === 'unrecognized_keys')
          ? 'INVALID_INPUT'
          : 'VALIDATION_FAILED'
        fields = error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code }))
      } else if (error instanceof Error && has(errors, error.message)) {
        name = error.message
        if (name === 'PROJECT_CODE_TAKEN') fields = [{ path: 'code', code: 'duplicate' }]
        if (
          name === 'VALIDATION_FAILED' &&
          'detail' in error &&
          typeof error.detail === 'string' &&
          ['name', 'code', 'label', 'is_internal', 'client_id', 'is_active'].includes(error.detail)
        )
          fields = [{ path: error.detail, code: 'invalid_value' }]
      }
      code = name
      ;[status, message] = errors[name]
    }
    const res = NextResponse.json(
      { data: null, meta: { request_id: requestId }, error: { code, message, fields } },
      { headers, status },
    )
    if (error instanceof AccessError && error.retryAfter)
      res.headers.set('Retry-After', String(error.retryAfter))
    return req.method === 'HEAD' ? new NextResponse(null, { status, headers: res.headers }) : res
  }
}
