import 'server-only'
import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { AccessError, cookieName, handle } from '@/lib/auth/contracts'
import { readJsonBody, sessions } from '@/lib/auth/http'
import { db, type Parameter } from '@/lib/auth/database'
import { limit } from '@/lib/auth/records'
import { verifier, matches } from '@/lib/auth/vault'
import {
  city,
  cityQuery,
  company,
  createCompany,
  editCompany,
  initialAdministrator,
  listQuery,
  moduleIssueFields,
  modulesResult,
  modulesSnapshot,
  revisionInput,
  setModules,
  setupStatus,
  usage,
} from './contracts'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const errors = {
  INVALID_INPUT: [400, 'Confira os campos informados.'],
  COMPANY_SUSPENDED: [403, 'O acesso a esta empresa está suspenso.'],
  NOT_FOUND: [404, 'Cadastro indisponível.'],
  METHOD_NOT_ALLOWED: [405, 'Método indisponível.'],
  VALIDATION_FAILED: [422, 'Confira os campos indicados.'],
  COMPANY_CODE_TAKEN: [409, 'Esse código de acesso já está cadastrado.'],
  STALE_REVISION: [409, 'O cadastro foi alterado. Reabra os dados antes de confirmar.'],
  STATE_CONFLICT: [409, 'A ação não está disponível no estado atual.'],
  DEPENDENCY_REQUIRED: [409, 'Confira os módulos e seções que dependem desta seleção.'],
  WORK_PENDING: [409, 'Esta alteração impediria a conclusão de operações em aberto.'],
  INITIAL_SETUP_COMPLETE: [409, 'A configuração inicial desta empresa já foi concluída.'],
  IDEMPOTENCY_CONFLICT: [409, 'Esta tentativa já foi usada com outros dados.'],
  ACCOUNT_LINKED: [409, 'A configuração precisa de conciliação.'],
  ACTION_FORBIDDEN: [403, 'Esta ação não está disponível.'],
  DEPENDENCY_UNAVAILABLE: [503, 'Não foi possível concluir agora. Tente novamente.'],
} as const
class PlatformError extends Error {
  constructor(readonly code: keyof typeof errors) {
    super(code)
  }
}
function cursorTag(subject: string, status: string | undefined, id: string) {
  return verifier('platform-company-list', JSON.stringify([subject, status ?? null, id]))
}
function decodeCursor(value: string, subject: string, status?: string) {
  const match = /^([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(value)
  if (
    !match ||
    !z.uuid().safeParse(match[1]).success ||
    !matches(match[2]!, cursorTag(subject, status, match[1]!))
  )
    throw new AccessError('INVALID_INPUT')
  return match[1]!
}
const writes = {
  create: createCompany,
  edit: editCompany,
  setup: initialAdministrator,
  suspend: revisionInput,
  reactivate: revisionInput,
  resume: revisionInput,
  setModules,
}
function operation(method: string, route: string, municipalities: boolean) {
  if (municipalities) return method === 'GET' ? 'cities' : null
  if (method === 'GET') {
    if (route === 'collection') return 'list'
    if (route === 'item') return 'detail'
    if (route === 'initial-administrator/status') return 'setupStatus'
    if (route === 'storage-usage') return 'usage'
    if (route === 'modules') return 'modules'
  }
  if (method === 'PUT' && route === 'modules') return 'setModules'
  if (method === 'PATCH' && route === 'item') return 'edit'
  if (method === 'POST') {
    switch (route) {
      case 'collection':
        return 'create'
      case 'initial-administrator':
        return 'setup'
      case 'initial-administrator/resume':
        return 'resume'
      case 'suspensions':
        return 'suspend'
      case 'reactivations':
        return 'reactivate'
    }
  }
  return null
}

function queryPlatform(
  op: string,
  sid: string,
  actor: string,
  target: string | null,
  payload: Record<string, unknown>,
  key: string | null,
) {
  const args: Parameter[] = [sid, actor, target]
  let sql: string
  switch (op) {
    case 'setupStatus':
      sql = 'select sgi.platform_setup_status($1,$2,$3) as result'
      break
    case 'modules':
      sql = 'select sgi.platform_modules($1,$2,$3) as result'
      break
    case 'setModules':
      sql = 'select sgi.set_platform_modules($1,$2,$3,$4::text::jsonb,$5) as result'
      args.push(JSON.stringify(payload), key)
      break
    case 'usage':
      sql = 'select sgi.platform_usage($1,$2,$3) as result'
      break
    default:
      return db.rows<{ result: unknown }>(
        'select sgi.platform_command($1,$2,$3,$4,$5::text::jsonb,$6) as result',
        [sid, actor, op, target, JSON.stringify(payload), key],
      )
  }
  return db.rows<{ result: unknown }>(sql, args)
}

export async function platformRoute(req: NextRequest, segments: string[], municipalities = false) {
  const requestId = randomUUID()
  let allow: string | undefined
  try {
    const [id, ...rest] = segments
    if (rest.includes('collection') || rest.includes('item')) throw new PlatformError('NOT_FOUND')
    const route = id ? rest.join('/') || 'item' : 'collection'
    const op = operation(req.method, route, municipalities)
    if (!op) {
      const methods = ['GET', 'POST', 'PATCH', 'PUT'].filter((method) =>
        operation(method, route, municipalities),
      )
      allow = [...methods, 'OPTIONS'].join(', ')
      if (req.method === 'OPTIONS') {
        return new NextResponse(null, { status: 204, headers: { ...headers, Allow: allow } })
      }
      throw new PlatformError('METHOD_NOT_ALLOWED')
    }
    const target = id ? z.uuid().parse(id).toLowerCase() : null
    const write = op in writes
    const origin = process.env.SGI_APP_ORIGIN
    if (
      write &&
      (!origin ||
        req.headers.get('origin') !== origin ||
        (req.headers.get('host') ?? req.nextUrl.host) !== new URL(origin).host)
    )
      throw new AccessError('ACTION_FORBIDDEN')
    const token = handle.safeParse(req.cookies.get(cookieName(true))?.value)
    if (!token.success) throw new AccessError('AUTH_REQUIRED')
    const context = req.headers.get('x-sgi-context')
    const session = await sessions.read(
      token.data,
      true,
      write,
      write || context !== null ? z.uuid().parse(context) : undefined,
    )
    if (session.view.role !== 'platform') throw new AccessError('ACTION_FORBIDDEN')
    await limit(
      db,
      write ? 'platform-write' : 'platform-read',
      session.subject,
      write ? 30 : 120,
      60,
    )
    const params = req.nextUrl.searchParams
    if (new Set(params.keys()).size !== params.size) throw new AccessError('INVALID_INPUT')
    const query = Object.fromEntries(params)
    let payload: Record<string, unknown> = {}
    let key: string | null = null
    if (op === 'list') {
      const q = listQuery.parse(query)
      payload = {
        ...q,
        cursor: q.cursor ? decodeCursor(q.cursor, session.subject, q.status) : undefined,
      }
    } else if (op === 'cities') {
      const q = cityQuery.parse(query)
      payload = { query: q.q, uf: q.uf }
    } else {
      z.strictObject({}).parse(query)
      if (write) {
        key = z.uuid().parse(req.headers.get('Idempotency-Key'))
        payload = writes[op as keyof typeof writes].parse(await readJsonBody(req))
      }
    }
    const [row] = await queryPlatform(op, session.sid, session.subject, target, payload, key)
    const raw = row?.result
    let nextCursor: string | null = null
    let data: unknown
    // Uma divergência da projeção SQL é falha de serviço. Não devolver o registro bruto.
    try {
      if (op === 'list') {
        const page = z
          .strictObject({ items: z.array(company), next_cursor: z.uuid().nullable() })
          .parse(raw)
        data = page.items
        if (page.next_cursor)
          nextCursor =
            page.next_cursor + '.' + cursorTag(session.subject, query.status, page.next_cursor)
      } else if (op === 'cities') data = z.strictObject({ items: z.array(city) }).parse(raw).items
      else if (op === 'modules' || op === 'setModules') {
        const config = (op === 'modules' ? modulesSnapshot : modulesResult).parse(raw)
        if (config.id !== target) throw new PlatformError('DEPENDENCY_UNAVAILABLE')
        data = config
      } else if (op === 'setupStatus') {
        const status = setupStatus.parse(raw)
        if (status.id !== target) throw new PlatformError('DEPENDENCY_UNAVAILABLE')
        data = status
      } else data = (op === 'usage' ? usage : company).parse(raw)
    } catch {
      throw new PlatformError('DEPENDENCY_UNAVAILABLE')
    }
    return NextResponse.json(
      { data, meta: { request_id: requestId, next_cursor: nextCursor }, error: null },
      { headers, status: op === 'create' ? 201 : op === 'setup' || op === 'resume' ? 202 : 200 },
    )
  } catch (error) {
    let code: string, message: string, status: number
    let fields: { path: string; code: string }[] | undefined
    if (error instanceof z.ZodError) {
      fields = error.issues.map((i) => ({ path: i.path.join('.'), code: i.code }))
      code = error.issues.some((i) => i.code === 'unrecognized_keys')
        ? 'INVALID_INPUT'
        : 'VALIDATION_FAILED'
      message = 'Confira os campos informados.'
      status = code === 'INVALID_INPUT' ? 400 : 422
    } else if (error instanceof AccessError) {
      ;({ code, message, status } = error)
    } else {
      const name = error instanceof Error ? error.message : ''
      const known = Object.hasOwn(errors, name)
        ? (name as keyof typeof errors)
        : 'DEPENDENCY_UNAVAILABLE'
      code = known
      ;[status, message] = errors[known]
      if (
        (known === 'DEPENDENCY_REQUIRED' || known === 'WORK_PENDING') &&
        error instanceof Error &&
        'detail' in error &&
        typeof error.detail === 'string'
      ) {
        try {
          fields = moduleIssueFields(known, JSON.parse(error.detail))
        } catch {
          // Uma mensagem interna do banco nunca faz parte da resposta de plataforma.
        }
      }
    }
    // Somente a exceção explícita da transação comprova que a retirada foi recusada.
    const reason =
      req.method === 'PUT' &&
      segments[1] === 'modules' &&
      error instanceof Error &&
      error.message === 'DEPENDENCY_UNAVAILABLE' &&
      'code' in error &&
      error.code === 'P0001'
        ? 'obligations_unavailable'
        : undefined
    const res = NextResponse.json(
      { data: null, meta: { request_id: requestId }, error: { code, message, fields, reason } },
      { status, headers },
    )
    if (error instanceof AccessError && error.retryAfter)
      res.headers.set('Retry-After', String(error.retryAfter))
    if (allow) res.headers.set('Allow', allow)
    if (req.method === 'HEAD') return new NextResponse(null, { status, headers: res.headers })
    return res
  }
}
