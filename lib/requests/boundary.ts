import 'server-only'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { AccessError, cookieName, handle } from '@/lib/auth/contracts'
import { sessions } from '@/lib/auth/http'
import { db } from '@/lib/auth/database'
import { limit } from '@/lib/auth/records'
import { privateHeaders } from '@/lib/files/content'
import { positiveCents, createRequest } from './contracts'
import { matches, verifier } from '@/lib/auth/vault'

const errors = {
  NOT_FOUND: [404, 'Registro ou referência indisponível.'],
  INVALID_INPUT: [400, 'Confira os campos informados.'],
  VALIDATION_FAILED: [422, 'Confira os campos indicados.'],
  ACTION_FORBIDDEN: [403, 'Esta ação não está disponível.'],
  FEATURE_DISABLED: [403, 'A seção necessária está desativada.'],
  SUPPLEMENT_REQUIRED: [409, 'O uso excede a autorização. Confira o complemento necessário.'],
  PROJECT_CHANGED: [409, 'Os dados do projeto mudaram. Selecione o projeto novamente.'],
  STALE_REVISION: [409, 'A revisão mudou. Confira os dados antes de confirmar.'],
  STATE_CONFLICT: [409, 'A situação atual do registro impede esta alteração.'],
  IDEMPOTENCY_CONFLICT: [409, 'Esta tentativa já foi usada com outros dados.'],
  DEPENDENCY_UNAVAILABLE: [503, 'Não foi possível concluir agora. Tente novamente.'],
} as const
const fieldNames = new Set([
  ...Object.keys(createRequest.shape),
  'shipment',
  'shipment.recipient_account_id',
  'shipment.sender_account_id',
  'shipment.attachments',
  'used_cents',
  'returned_cents',
  'return_note',
  'amount_cents',
  'final_cents',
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
export function has<T extends object>(obj: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(obj, key)
}

export function failure(req: NextRequest, error: unknown, requestId: string) {
  let code: string, status: number, message: string
  let missing_cents: string | undefined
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
      if (key === 'SUPPLEMENT_REQUIRED' && 'detail' in error)
        missing_cents = positiveCents.safeParse(error.detail).data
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
        {
          data: null,
          meta: { request_id: requestId },
          error: { code, message, fields, missing_cents },
        },
        { status, headers },
      )
}
export async function requestAccess(
  req: NextRequest,
  write: boolean,
  area: 'request' | 'allowance' | 'settlement',
) {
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
    area + (write ? '-write' : '-read'),
    session.view.org_id + ':' + session.subject,
    write ? 30 : 120,
    60,
  )
  const params = req.nextUrl.searchParams
  if (new Set(params.keys()).size !== params.size) throw new AccessError('INVALID_INPUT')
  return { session, params }
}
export function pageCursor(label: string, context: string, filters: object, cursor?: string) {
  const sign = (id: string) => verifier(label, JSON.stringify([context, filters, id]))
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
  return { after, sign }
}
