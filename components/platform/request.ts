import { z } from 'zod'
export const companiesPath = '/platform/companies'
const errors: Record<string, string> = {
  INVALID_INPUT: 'Confira os campos informados.',
  VALIDATION_FAILED: 'Confira os campos informados.',
  COMPANY_CODE_TAKEN: 'Este código de acesso já está em uso.',
  STALE_REVISION: 'Os dados mudaram. Atualize a empresa e confira antes de confirmar.',
  IDEMPOTENCY_CONFLICT: 'O conteúdo desta tentativa mudou. Confira os dados.',
  STATE_CONFLICT: 'A situação da empresa mudou. Atualize para conferir.',
  INITIAL_SETUP_COMPLETE: 'O primeiro acesso já foi configurado para esta empresa.',
  ACTION_FORBIDDEN: 'Você não tem acesso a esta ação.',
  AUTH_REQUIRED: 'Sua sessão terminou. Entre novamente.',
  NOT_FOUND: 'Empresa indisponível.',
  RATE_LIMITED: 'Aguarde um momento antes de tentar novamente.',
}
export class PlatformError extends Error {
  constructor(readonly code: string) {
    super(errors[code] ?? 'Não foi possível concluir agora. Tente novamente.')
  }
}
export async function request<T>(
  context: string,
  path: string,
  schema: z.ZodType<T>,
  options?: {
    method?: 'POST' | 'PATCH'
    body?: object
    key?: string
    signal?: AbortSignal
  },
) {
  const headers = new Headers({ 'x-sgi-context': context })
  if (options?.body) headers.set('Content-Type', 'application/json')
  if (options?.key) headers.set('Idempotency-Key', options.key)
  const response = await fetch('/api/v1/platform/' + path, {
    method: options?.method,
    body: options?.body && JSON.stringify(options.body),
    headers,
    cache: 'no-store',
    signal: options?.signal,
  })
  const value: unknown = await response.json()
  if (!response.ok) {
    const failure = z.object({ error: z.object({ code: z.string() }) }).safeParse(value)
    throw new PlatformError(failure.success ? failure.data.error.code : 'UNAVAILABLE')
  }
  return z
    .object({
      data: schema,
      meta: z.object({ next_cursor: z.string().nullable().optional() }).optional(),
    })
    .parse(value)
}
export function errorMessage(error: unknown) {
  return error instanceof PlatformError
    ? error.message
    : 'Não foi possível concluir agora. Tente novamente.'
}
