import 'server-only'
import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { AccessError, cookieName, handle } from '@/lib/auth/contracts'
import { db } from '@/lib/auth/database'
import { readJsonBody, sessions } from '@/lib/auth/http'
import { limit } from '@/lib/auth/records'
import { digest, matches, verifier } from '@/lib/auth/vault'
import { directoryQuery, mutationResult } from '@/lib/directory/contracts'
import { privateHeaders } from '@/lib/files/content'
import {
  createVehicle,
  editVehicle,
  fleetFacets,
  fleetProjectOption,
  fleetUnit,
  transportOption,
  vehicle,
  vehicleDetail,
  vehicleEdit,
  vehicleDocument,
  vehicleHistory,
  vehicleQuery,
} from './contracts'
import { fleetNotification, workspaceNotification, workspaceNotificationV2 } from './notifications'

type Area = 'vehicles' | 'selectors' | 'notifications'
const empty = z.strictObject({})
const listParams = directoryQuery.pick({ limit: true, cursor: true })
const routes = {
  vehicles: { GET: 'vehicles.list', POST: 'vehicles.create' },
  'vehicles/facets': { GET: 'vehicles.facets' },
  'vehicles/:id': { GET: 'vehicles.get', PATCH: 'vehicles.update' },
  'vehicles/:id/history': { GET: 'vehicles.history' },
  'vehicles/:id/documents': { POST: 'vehicles.document' },
  'selectors/units': { GET: 'selectors.units' },
  'selectors/projects': { GET: 'selectors.projects' },
  'selectors/vehicles': { GET: 'selectors.vehicles' },
  notifications: { GET: 'notifications.list' },
  'notifications/:id/read': { PUT: 'notifications.read' },
} as const
const paged = {
  'vehicles.list': { query: vehicleQuery, item: vehicle },
  'selectors.projects': {
    query: directoryQuery.extend({ purpose: z.literal('fleet') }),
    item: fleetProjectOption,
  },
  'selectors.units': {
    query: directoryQuery.extend({ purpose: z.literal('fleet') }),
    item: fleetUnit,
  },
  'selectors.vehicles': {
    query: directoryQuery.extend({ purpose: z.literal('transport') }),
    item: transportOption,
  },
  'notifications.list': { query: listParams, item: fleetNotification },
  'workspace.list': {
    query: listParams.extend({ view: z.enum(['workspace', 'workspace-v2', 'workspace-v3']) }),
    item: workspaceNotification,
  },
}
const responses = {
  'vehicles.get': vehicleDetail,
  'vehicles.edit': vehicleDetail,
  'vehicles.edit-v2': vehicleEdit,
  'vehicles.history': z.array(vehicleHistory),
  'vehicles.facets': fleetFacets,
  'vehicles.create': mutationResult,
  'vehicles.update': mutationResult,
  'vehicles.document': mutationResult,
  'notifications.read': fleetNotification,
  'workspace.read': workspaceNotification,
}
type Operation = keyof typeof paged | keyof typeof responses
const failures = {
  NOT_FOUND: [404, 'Registro indisponível.'],
  INVALID_INPUT: [400, 'Confira os campos informados.'],
  VALIDATION_FAILED: [422, 'Confira os campos indicados.'],
  ACTION_FORBIDDEN: [403, 'Esta ação não está disponível.'],
  FEATURE_DISABLED: [403, 'A seção necessária está desativada.'],
  STALE_REVISION: [409, 'O registro mudou. Confira a revisão atual antes de salvar.'],
  PLATE_TAKEN: [409, 'A placa já pertence a um veículo ativo da empresa.'],
  PERIOD_OVERLAP: [409, 'Já existe um vínculo com esse projeto no período.'],
  PROJECT_CHANGED: [409, 'Os dados do projeto mudaram. Selecione o projeto novamente.'],
  STATE_CONFLICT: [409, 'A situação atual impede esta alteração.'],
  IDEMPOTENCY_CONFLICT: [409, 'Esta tentativa já foi usada com outros dados.'],
  DEPENDENCY_UNAVAILABLE: [503, 'Não foi possível concluir agora. Tente novamente.'],
} as const
function has<T extends object>(obj: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(obj, key)
}
function resolveRoute(area: Area, parts: string[]) {
  const parsed = z.uuid().safeParse(parts[0])
  const target = area !== 'selectors' && parsed.success ? parsed.data.toLowerCase() : null
  const path = [area, ...(target ? [':id', ...parts.slice(1)] : parts)].join('/')
  if ((!target && parts.includes(':id')) || !has(routes, path)) throw new Error('NOT_FOUND')
  return { methods: routes[path] as Partial<Record<string, Operation>>, target }
}
function documentInput(
  draft: z.infer<typeof vehicleDocument> | NonNullable<z.infer<typeof createVehicle>['document']>,
) {
  const { draft_handle, ...fields } = draft
  return { ...fields, draft_handle_digest: digest(draft_handle) }
}
async function writeInput(req: NextRequest, op: Operation) {
  const body = await readJsonBody(req)
  if (op === 'notifications.read' || op === 'workspace.read') return empty.parse(body)
  if (op === 'vehicles.document') return documentInput(vehicleDocument.parse(body))
  const data = (op === 'vehicles.create' ? createVehicle : editVehicle).parse(body)
  return data.document ? { ...data, document: documentInput(data.document) } : data
}

function readPage(op: keyof typeof paged, raw: Record<string, string>, context: string) {
  const { cursor, ...filters } = paged[op].query.parse(raw)
  const sign = (id: string) => verifier('fleet-list', JSON.stringify([context, op, filters, id]))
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
    input: { ...filters, limit: filters.limit + 1, after },
    envelope(value: unknown) {
      let total: number | undefined
      let items = value
      if (op === 'vehicles.list') {
        const row = z
          .strictObject({ items: z.array(z.unknown()), total: z.int().nonnegative() })
          .safeParse(value)
        if (!row.success) throw new Error('DEPENDENCY_UNAVAILABLE')
        items = row.data.items
        total = row.data.total
      }
      const schema =
        op === 'workspace.list' && raw.view !== 'workspace-v3'
          ? workspaceNotificationV2
          : paged[op].item
      const list = z
        .array(schema)
        .max(filters.limit + 1)
        .safeParse(items)
      if (!list.success || (total !== undefined && total < list.data.length))
        throw new Error('DEPENDENCY_UNAVAILABLE')
      const data = list.data.slice(0, filters.limit)
      const last = data.at(-1)
      const next = last && data.length < list.data.length ? last.id + '.' + sign(last.id) : null
      return { data, meta: { next_cursor: next, total } }
    },
  }
}

function failure(req: NextRequest, error: unknown, requestId: string) {
  let issue: { code: string; status: number; message: string }
  let fields: { path: string; code: string }[] | undefined
  if (error instanceof AccessError) issue = error
  else {
    const code =
      error instanceof z.ZodError
        ? error.issues.some((item) => item.code === 'unrecognized_keys')
          ? 'INVALID_INPUT'
          : 'VALIDATION_FAILED'
        : error instanceof Error && has(failures, error.message)
          ? error.message
          : 'DEPENDENCY_UNAVAILABLE'
    const [status, message] = failures[code]
    issue = { code, status, message }
    if (error instanceof z.ZodError)
      fields = error.issues.map((item) => ({ path: item.path.join('.'), code: item.code }))
    if (code === 'PLATE_TAKEN') fields = [{ path: 'plate', code: 'duplicate' }]
    if (code === 'PERIOD_OVERLAP') fields = [{ path: 'projects', code: 'overlap' }]
    if (code === 'PROJECT_CHANGED') {
      const project = z
        .uuid()
        .safeParse(error instanceof Error && 'detail' in error ? error.detail : null)
      fields = [
        {
          path: project.success ? 'projects.' + project.data.toLowerCase() : 'projects',
          code: 'stale_revision',
        },
      ]
    }
    if (
      code === 'VALIDATION_FAILED' &&
      error instanceof Error &&
      'detail' in error &&
      typeof error.detail === 'string' &&
      [
        'unit_id',
        'municipality',
        'ownership',
        'vehicle_type',
        'projects',
        'file_id',
        'reference_year',
      ].includes(error.detail)
    )
      fields = [{ path: error.detail, code: 'invalid_value' }]
  }
  const { status, code, message } = issue
  const headers = new Headers(privateHeaders)
  if (error instanceof AccessError && error.retryAfter)
    headers.set('Retry-After', String(error.retryAfter))
  return req.method === 'HEAD'
    ? new NextResponse(null, { status, headers })
    : NextResponse.json(
        { data: null, error: { code, message, fields }, meta: { request_id: requestId } },
        { status, headers },
      )
}

export async function fleetRoute(req: NextRequest, area: Area, parts: string[]) {
  const requestId = randomUUID()
  try {
    const { methods, target } = resolveRoute(area, parts)
    let operation = has(methods, req.method) ? methods[req.method] : undefined
    if (!operation)
      return new NextResponse(null, {
        status: req.method === 'OPTIONS' ? 204 : 405,
        headers: { ...privateHeaders, Allow: [...Object.keys(methods), 'OPTIONS'].join(', ') },
      })
    const write = req.method !== 'GET'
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
      write ? 'fleet-write' : 'fleet-read',
      session.view.org_id + ':' + session.subject,
      write ? 30 : 120,
      60,
    )
    const params = req.nextUrl.searchParams
    if (new Set(params.keys()).size !== params.size) throw new AccessError('INVALID_INPUT')
    const query = Object.fromEntries(params)
    const combinedInbox =
      area === 'notifications' &&
      (query.view === 'workspace' || query.view === 'workspace-v2' || query.view === 'workspace-v3')
    if (combinedInbox) operation = write ? 'workspace.read' : 'workspace.list'
    const page = has(paged, operation) ? readPage(operation, query, session.view.context) : null
    if (!page) {
      if (operation === 'vehicles.get' && (query.view === 'edit' || query.view === 'edit-v2')) {
        z.strictObject({ view: z.enum(['edit', 'edit-v2']) }).parse(query)
        operation = query.view === 'edit' ? 'vehicles.edit' : 'vehicles.edit-v2'
      } else if (operation === 'workspace.read')
        z.strictObject({ view: z.enum(['workspace', 'workspace-v2', 'workspace-v3']) }).parse(query)
      else empty.parse(query)
    }
    const key = write ? z.uuid().parse(req.headers.get('idempotency-key')) : null
    const input = write ? await writeInput(req, operation) : (page?.input ?? {})
    const actor = [session.sid, session.subject]
    const [row] =
      area === 'notifications'
        ? await db.rows<{ result: unknown }>(
            query.view === 'workspace-v3'
              ? 'select sgi.workspace_notifications_v3($1,$2,$3,$4,$5) as result'
              : query.view === 'workspace-v2'
                ? 'select sgi.workspace_notifications_v2($1,$2,$3,$4,$5) as result'
                : combinedInbox
                  ? 'select sgi.workspace_notifications($1,$2,$3,$4,$5) as result'
                  : 'select sgi.fleet_notifications($1,$2,$3,$4,$5) as result',
            [
              ...actor,
              write ? 'read' : 'list',
              target ?? page?.input.after ?? null,
              page?.input.limit ?? 1,
            ],
          )
        : operation === 'vehicles.edit-v2'
          ? await db.rows<{ result: unknown }>('select sgi.fleet_edit_v2($1,$2,$3) as result', [
              ...actor,
              target,
            ])
          : await db.rows<{ result: unknown }>(
              'select sgi.fleet_command($1,$2,$3,$4,$5::text::jsonb,$6) as result',
              [...actor, operation, target, JSON.stringify(input), key],
            )
    let data: unknown
    let meta: { next_cursor?: string | null; total?: number } = {}
    if (page) ({ data, meta } = page.envelope(row?.result))
    else if (has(responses, operation)) {
      const schema =
        operation === 'workspace.read' && query.view !== 'workspace-v3'
          ? workspaceNotificationV2
          : responses[operation]
      const checked = schema.safeParse(row?.result)
      if (!checked.success || (target && 'id' in checked.data && checked.data.id !== target))
        throw new Error('DEPENDENCY_UNAVAILABLE')
      data = checked.data
    }
    return NextResponse.json(
      { data, meta: { request_id: requestId, ...meta }, error: null },
      {
        headers: privateHeaders,
        status: operation === 'vehicles.create' || operation === 'vehicles.document' ? 201 : 200,
      },
    )
  } catch (error) {
    return failure(req, error, requestId)
  }
}
