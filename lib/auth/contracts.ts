import { z } from 'zod'

export const roleSchema = z.enum(['member', 'admin', 'platform'])
export type Role = z.infer<typeof roleSchema>
export const flowSchema = z.enum(['activate', 'recover'])
export type Flow = z.infer<typeof flowSchema>
export type NativeKind = 'signup' | 'magiclink' | 'recovery'
export type Purpose = Flow | 'admin_login' | 'platform_login' | 'change_login'
export const companyCode = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9]{3,12}$/)
  .toUpperCase()
export const email = z.string().trim().toLowerCase().pipe(z.email().max(254))
export const code = z.string().regex(/^\d{6}$/)
export const handle = z.string().regex(/^[\w-]{43}$/)
export const login = z.strictObject({
  company_code: companyCode,
  email,
  password: z.string().min(1).max(4096),
})
export const platformLogin = login.omit({ company_code: true })
export const requestCode = login.omit({ password: true }).extend({ purpose: flowSchema })
export const newPassword = z.string().min(8).max(1024).regex(/\p{L}/u).regex(/[0-9]/)
export const savePassword = z
  .strictObject({ password: newPassword, confirmation: z.string() })
  .refine((v) => v.password === v.confirmation)
export const scope = z.object({
  context: z.uuid(),
  org_id: z.uuid().nullable(),
  company_name: z.string().nullable(),
  employee_name: z.string().nullable(),
  unit_id: z.uuid().nullable(),
  unit_name: z.string().nullable().optional(),
  role: roleSchema,
})
export type Scope = z.infer<typeof scope>
export const destination = (role: Role) =>
  role === 'platform' ? '/platform/companies' : '/workspace'
export const cookieName = (platform: boolean) => (platform ? 'sgi_platform' : 'sgi_session')
export const messages = {
  INVALID_INPUT: 'Confira os campos informados.',
  INVALID_CREDENTIALS: 'Não foi possível entrar. Tente novamente.',
  COMPANY_SUSPENDED: 'O acesso a esta empresa está suspenso.',
  AUTH_REQUIRED: 'Sua sessão terminou. Entre novamente para continuar.',
  ACTION_FORBIDDEN: 'Esta ação não está disponível.',
  CHALLENGE_INVALID: 'Não foi possível verificar o código. Tente novamente.',
  RATE_LIMITED: 'O limite de tentativas foi atingido. Aguarde para tentar novamente.',
  UNAVAILABLE: 'Não foi possível concluir agora. Tente novamente.',
} as const
export type ErrorCode = keyof typeof messages
const status = {
  INVALID_INPUT: 400,
  INVALID_CREDENTIALS: 401,
  COMPANY_SUSPENDED: 403,
  AUTH_REQUIRED: 401,
  ACTION_FORBIDDEN: 403,
  CHALLENGE_INVALID: 422,
  RATE_LIMITED: 429,
  UNAVAILABLE: 503,
}
export class AccessError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly retryAfter?: number,
  ) {
    super(messages[code])
  }
  get status() {
    return status[this.code]
  }
}
