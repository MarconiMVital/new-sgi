import { z } from 'zod'
import { money } from '@/components/requests/model'
import { allowanceCounts } from '@/lib/allowances/contracts'
import { moduleIssueFields, type ModuleIssueField } from '@/lib/platform/contracts'
export const companiesPath = '/platform/companies'
const errors: Record<string, string> = {
  INVALID_INPUT: 'Confira os campos informados.',
  VALIDATION_FAILED: 'Confira os campos informados.',
  COMPANY_CODE_TAKEN: 'Este código de acesso já está em uso.',
  STALE_REVISION: 'Os dados mudaram. Atualize a empresa e confira antes de confirmar.',
  IDEMPOTENCY_CONFLICT: 'O conteúdo desta tentativa mudou. Confira os dados.',
  STATE_CONFLICT: 'A situação da empresa mudou. Atualize para conferir.',
  DEPENDENCY_REQUIRED: 'Há módulos ou seções que dependem desta seleção.',
  WORK_PENDING: 'A empresa tem operações em aberto que precisam desta funcionalidade.',
  DEPENDENCY_UNAVAILABLE: 'Não foi possível verificar a configuração agora. Tente novamente.',
  INITIAL_SETUP_COMPLETE: 'O primeiro acesso já foi configurado para esta empresa.',
  ACTION_FORBIDDEN: 'Você não tem acesso a esta ação.',
  AUTH_REQUIRED: 'Sua sessão terminou. Entre novamente.',
  NOT_FOUND: 'Empresa indisponível.',
  RATE_LIMITED: 'Aguarde um momento antes de tentar novamente.',
}
export class PlatformError extends Error {
  constructor(
    readonly code: string,
    readonly fields: ModuleIssueField[] = [],
    message = errors[code],
    readonly invalidFields: string[] = [],
  ) {
    super(message ?? 'Não foi possível concluir agora. Tente novamente.')
  }
}
export async function request<T>(
  context: string,
  path: string,
  schema: z.ZodType<T>,
  options?: {
    method?: 'POST' | 'PATCH' | 'PUT' | 'DELETE'
    body?: object
    key?: string
    directory?: boolean
    signal?: AbortSignal
  },
) {
  const headers = new Headers({ 'x-sgi-context': context })
  if (options?.directory && !options.method && /^requests(?:[/?]|$)/.test(path))
    headers.set('X-SGI-Request-View', '4')
  if (options?.directory && /^allowances(?:[/?]|$)/.test(path))
    headers.set('X-SGI-Allowance-View', '2')
  if (options?.body) headers.set('Content-Type', 'application/json')
  if (options?.key) headers.set('Idempotency-Key', options.key)
  const response = await fetch((options?.directory ? '/api/v1/' : '/api/v1/platform/') + path, {
    method: options?.method,
    body: options?.body && JSON.stringify(options.body),
    headers,
    cache: 'no-store',
    signal: options?.signal,
  })
  const value: unknown = await response.json()
  if (!response.ok) {
    const failure = z
      .object({
        error: z.object({
          code: z.string(),
          fields: z.unknown().optional(),
          reason: z.string().optional(),
          missing_cents: z
            .string()
            .regex(/^[1-9]\d{0,18}$/)
            .optional(),
        }),
      })
      .safeParse(value)
    if (!failure.success) throw new PlatformError('UNAVAILABLE')
    const { code, fields, reason, missing_cents } = failure.data.error
    if (code === 'SUPPLEMENT_REQUIRED' && missing_cents)
      throw new PlatformError(code, [], 'Faltam ' + money(missing_cents) + ' de autorização.')
    if (code === 'DEPENDENCY_UNAVAILABLE' && reason === 'obligations_unavailable')
      throw new PlatformError('OBLIGATIONS_UNAVAILABLE')
    const directoryErrors: Record<string, string> = {
      NOT_FOUND: 'Cadastro indisponível.',
      STALE_REVISION: 'O cadastro mudou. Reabra os dados antes de confirmar.',
      STATE_CONFLICT: 'A situação do cadastro mudou. Reabra os dados.',
      RECIPIENT_NOT_ALLOWED:
        'Este ambiente não permite entrega para esse endereço. Confira a caixa autorizada.',
      ACCOUNT_LINKED: 'Já existe uma conta vinculada a este colaborador ou endereço nesta empresa.',
      PROJECT_IN_USE:
        'O cliente e a classificação estão protegidos após a primeira utilização. Cadastre outro projeto para alterá-los.',
      PLATE_TAKEN: 'Uma placa igual já está cadastrada na frota ativa.',
      PERIOD_OVERLAP: 'Os períodos deste projeto se sobrepõem.',
      PROJECT_CODE_TAKEN: 'Já existe um projeto com este código nesta classificação e cliente.',
      LAST_ADMIN: 'A empresa precisa manter pelo menos um administrador ativo.',
      LEAD_CONFLICT: 'A titularidade mudou. Reabra os dados antes de confirmar.',
      PROTECTED_RESOURCE: 'Este cadastro é protegido.',
      FEATURE_DISABLED: 'A seção está desativada para esta empresa.',
    }
    const inactiveDepartment =
      options?.directory &&
      code === 'STATE_CONFLICT' &&
      z
        .tuple([
          z.strictObject({ path: z.literal('department_id'), code: z.literal('invalid_value') }),
        ])
        .safeParse(fields).success
    const staleProjects =
      code === 'PROJECT_CHANGED'
        ? z
            .array(
              z.object({
                path: z.templateLiteral(['projects.', z.uuid()]),
                code: z.literal('stale_revision'),
              }),
            )
            .safeParse(fields)
            .data?.map((f) => f.path)
        : undefined
    const requestFields =
      options?.directory &&
      (path === 'requests' || path.startsWith('requests/')) &&
      (code === 'VALIDATION_FAILED' || code === 'PROJECT_CHANGED')
        ? z
            .array(
              z.object({
                path: z
                  .string()
                  .max(160)
                  .regex(/^[a-z_]+(?:\.[a-z_0-9-]+)*$/),
              }),
            )
            .safeParse(fields)
            .data?.map((field) => field.path)
        : undefined
    const invalidFields =
      requestFields ??
      staleProjects ??
      (code === 'PLATE_TAKEN'
        ? ['plate']
        : inactiveDepartment
          ? ['department_id']
          : options?.directory && code === 'VALIDATION_FAILED'
            ? z
                .array(
                  z.object({
                    path: z.enum([
                      'name',
                      'label',
                      'client_id',
                      'code',
                      'city',
                      'plate',
                      'make',
                      'model',
                      'municipality',
                      'ownership',
                      'vehicle_type',
                      'reference_year',
                      'returned_cents',
                      'used_cents',
                      'full_name',
                      'unit_id',
                      'department_id',
                      'corporate_email',
                    ]),
                  }),
                )
                .safeParse(fields)
                .data?.map((field) => field.path)
            : undefined)
    throw new PlatformError(
      code,
      moduleIssueFields(code, fields),
      options?.directory ? (directoryErrors[code] ?? errors[code]) : errors[code],
      invalidFields,
    )
  }
  if (options?.directory && path === 'accounts' && options.method === 'POST')
    return { data: schema.parse(value), meta: undefined }
  return z
    .object({
      data: schema,
      meta: z
        .object({
          next_cursor: z.string().nullable().optional(),
          cursor_restarted: z.boolean().optional(),
          total: z.int().nonnegative().optional(),
          counts: allowanceCounts.optional(),
          pending_cents: z.string().regex(/^\d+$/).optional(),
        })
        .optional(),
    })
    .parse(value)
}
export function errorMessage(error: unknown) {
  return error instanceof PlatformError
    ? error.message
    : 'Não foi possível concluir agora. Tente novamente.'
}
