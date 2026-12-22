'use client'
import Link from 'next/link'
import { notifySessionChange } from '@/lib/auth/browser'
import Image from 'next/image'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { z } from 'zod'
import { reviewField, showInvalid } from '@/components/directory/fields'
import {
  code,
  companyCode,
  email as emailSchema,
  messages,
  newPassword,
} from '@/lib/auth/contracts'
import { Button } from '@/components/ui/button'
import { AccessLayout, AuthLayout } from './layout'

type Mode = 'login' | 'activate' | 'recover' | 'platform'
type Step = 'entry' | 'code' | 'password' | 'done' | 'linked'
const labels = {
  login: 'Acesso',
  activate: 'Primeiro acesso',
  recover: 'Recuperação de senha',
  platform: 'Plataforma',
}
const entryTitle = {
  login: 'Entre no SGI',
  activate: 'Ative seu acesso',
  recover: 'Recupere sua senha',
  platform: 'Administração global',
}
const entryText = {
  login: 'Informe o código da empresa, o e-mail de acesso e a senha.',
  activate: 'Use o código da empresa e o e-mail vinculado à sua conta.',
  recover: 'Informe o código da empresa e seu e-mail de acesso.',
  platform: 'Entre com sua identidade da plataforma.',
}
const responseSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('challenge'), challenge_id: z.string(), resend_after: z.number() }),
  z.object({
    kind: z.literal('session'),
    destination: z.enum(['/workspace', '/platform/companies']),
  }),
  z.object({ kind: z.enum(['password', 'linked', 'done']) }),
])
const notices = {
  activate:
    'Se o e-mail informado estiver associado a uma conta habilitada, você receberá um código de segurança.',
  recover: 'Se o e-mail estiver cadastrado, você receberá instruções para redefinir sua senha.',
}
const passwordHelp = 'Sua senha deve conter pelo menos 8 caracteres, incluindo letras e números.'
type Fields = Record<string, string>
function Field({
  name,
  label,
  type = 'text',
  autocomplete,
  error,
  defaultValue,
}: {
  name: string
  label: string
  type?: string
  autocomplete: string
  error?: string
  defaultValue?: string
}) {
  return (
    <div className="auth-field">
      <label htmlFor={name}>{label}</label>
      <input
        id={name}
        name={name}
        type={type}
        autoComplete={autocomplete}
        defaultValue={defaultValue}
        required
        aria-invalid={!!error}
        aria-describedby={error ? name + '-error' : undefined}
      />
      {error && (
        <p id={name + '-error'} className="auth-error">
          {error}
        </p>
      )}
    </div>
  )
}
function codeDigits(value: string) {
  return value.replace(/\D/g, '').slice(0, 6)
}
export function CodeInput({
  value,
  onChange,
  error,
  grouped = false,
}: {
  value: string
  onChange: (v: string) => void
  error?: string
  grouped?: boolean
}) {
  const input = (
    <input
      id="code"
      name="code"
      className={grouped ? 'account-code' : undefined}
      autoComplete="one-time-code"
      inputMode="numeric"
      required
      value={value}
      aria-invalid={!!error}
      aria-describedby={error ? 'code-error code-help' : 'code-help'}
      onChange={(event) => onChange(codeDigits(event.target.value))}
    />
  )
  return (
    <div className="auth-field">
      <label className={grouped ? undefined : 'sr-only'} htmlFor="code">
        Código de 6 dígitos
      </label>
      {grouped ? (
        <div className="auth-field account-code-field">
          {input}
          <span aria-hidden="true">
            {[value.slice(0, 3), value.slice(3)].filter(Boolean).join(' ')}
          </span>
        </div>
      ) : (
        <div className="auth-digits">
          <div aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i}>{value[i]}</span>
            ))}
          </div>
          {input}
        </div>
      )}
      {error && (
        <p role="alert" id="code-error" className="auth-error">
          {error}
        </p>
      )}
    </div>
  )
}
export function AuthForm({ mode }: { mode: Mode }) {
  const [step, setStep] = useState<Step>('entry'),
    [localErrors, setErrors] = useState<Fields>({})
  const [serverErrors, setServerErrors] = useState<Fields>({})
  const errors = { ...localErrors, ...serverErrors }
  const [busy, setBusy] = useState(false),
    [token, setToken] = useState(''),
    [digits, setDigits] = useState('')
  const [company, setCompany] = useState(''),
    [address, setAddress] = useState('')
  const [until, setUntil] = useState(0),
    [wait, setWait] = useState(0),
    [resent, setResent] = useState(false)
  const guard = useRef(false),
    headingRef = useRef<HTMLHeadingElement>(null)
  const isLogin = mode === 'login' || mode === 'platform',
    global = mode === 'platform',
    activate = mode === 'activate'
  const prefix = '/api/v1/' + (global ? 'platform/' : '') + 'auth/'
  const loginPath = global ? '/platform/login' : '/login'
  useLayoutEffect(() => {
    if (step !== 'entry') headingRef.current?.focus()
  }, [step])
  useEffect(() => {
    if (!until) return
    const tick = () => setWait(Math.max(0, Math.ceil((until - Date.now()) / 1000)))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [until])
  const title =
    step === 'entry'
      ? entryTitle[mode]
      : step === 'code'
        ? resent && isLogin
          ? 'Novo código enviado'
          : 'Verifique seu e-mail'
        : step === 'password'
          ? activate
            ? 'Defina sua senha'
            : 'Crie uma nova senha'
          : step === 'linked'
            ? 'Empresa vinculada'
            : activate
              ? 'Seu acesso está pronto'
              : 'Senha atualizada'
  const intro =
    step === 'entry'
      ? entryText[mode]
      : step === 'code'
        ? 'Use os 6 dígitos em até 10 min. São 5 tentativas. Reenvie após 60 s para invalidar o anterior.'
        : step === 'password'
          ? activate
            ? 'Use ao menos 8 caracteres com letra e número. Símbolos são permitidos.'
            : 'Use ao menos 8 caracteres com letra e número. A troca encerra suas sessões em todas as empresas.'
          : step === 'linked'
            ? 'O código confirmou o novo vínculo com a empresa.'
            : activate
              ? 'Entre com o código da empresa, o e-mail e a senha.'
              : 'Todas as sessões foram encerradas. Entre novamente com a nova senha.'
  async function perform(action: string, data: object) {
    if (guard.current) return
    guard.current = true
    setBusy(true)
    setErrors({})
    setServerErrors({})
    try {
      const res = await fetch(prefix + action, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...(step === 'password' ? { 'x-sgi-attempt': token } : {}),
        },
        body: JSON.stringify(data),
      })
      const raw: unknown = await res.json()
      if (!res.ok) {
        const key = z
          .object({
            code: z.enum(
              Object.keys(messages) as [keyof typeof messages, ...(keyof typeof messages)[]],
            ),
          })
          .safeParse(raw)
        const msg =
          step === 'password' &&
          (!key.success || key.data.code === 'UNAVAILABLE' || key.data.code === 'CHALLENGE_INVALID')
            ? activate
              ? 'Não foi possível ativar a conta. Tente novamente.'
              : 'Não foi possível redefinir a senha. Tente novamente.'
            : key.success
              ? messages[key.data.code]
              : messages.UNAVAILABLE
        setServerErrors(step === 'code' ? { code: msg } : { form: msg })
        if (step === 'code') document.getElementById('code')?.focus()
        return
      }
      if (action.endsWith('/cancel')) {
        setStep('entry')
        setToken('')
        setDigits('')
        setResent(false)
        return
      }
      const answer = responseSchema.parse(raw)
      if (answer.kind === 'session') {
        notifySessionChange(global)
        window.location.replace(answer.destination)
        return
      }
      if (answer.kind === 'challenge') {
        setResent(action.endsWith('/resend'))
        setToken(answer.challenge_id)
        setDigits('')
        setWait(answer.resend_after)
        setUntil(Date.now() + answer.resend_after * 1000)
        setStep('code')
      } else setStep(answer.kind)
    } catch {
      setServerErrors(
        step === 'code'
          ? { code: messages.CHALLENGE_INVALID }
          : {
              form:
                step === 'password'
                  ? activate
                    ? 'Não foi possível ativar a conta. Tente novamente.'
                    : 'Não foi possível redefinir a senha. Tente novamente.'
                  : messages.UNAVAILABLE,
            },
      )
    } finally {
      guard.current = false
      setBusy(false)
    }
  }
  function fieldErrors(data: FormData) {
    const read = (k: string) => String(data.get(k) ?? '')
    const fields: Fields = {},
      c = read('company').trim().toUpperCase(),
      a = read('email').trim()
    if (step === 'entry') {
      if (!global && !companyCode.safeParse(c).success)
        fields.company = 'Informe o código da empresa com 3 a 12 letras ou números.'
      if (!emailSchema.safeParse(a).success) fields.email = 'Informe um e-mail válido.'
      if (isLogin && !read('password')) fields.password = 'Preencha o campo obrigatório.'
    } else if (step === 'code' && !code.safeParse(codeDigits(read('code'))).success)
      fields.code = 'Preencha todos os dígitos.'
    else if (step === 'password') {
      if (!newPassword.safeParse(read('password')).success) fields.password = passwordHelp
      if (!read('confirmation') || read('confirmation') !== read('password'))
        fields.confirmation = 'A confirmação deve ser igual à nova senha.'
    }
    return fields
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const read = (name: string) => String(data.get(name) ?? '')
    const c = read('company').trim().toUpperCase()
    const a = read('email').trim()
    const fields = fieldErrors(data)
    const first = Object.keys(fields)[0]
    if (first) {
      showInvalid(e.currentTarget, fields, setErrors)
      return
    }
    if (step === 'entry') {
      setCompany(c)
      setAddress(a)
      void perform(isLogin ? 'login' : 'challenges', {
        ...(global ? {} : { company_code: c }),
        email: a,
        ...(isLogin ? { password: read('password') } : { purpose: mode }),
      })
    } else if (step === 'code') void perform('challenges/' + token + '/verify', { code: digits })
    else
      void perform('password', { password: read('password'), confirmation: read('confirmation') })
  }
  const masked = address.slice(0, 1) + '••••@' + (address.split('@')[1] ?? '')
  const resendButton = (
    <Button
      type="button"
      variant="outline"
      disabled={busy || wait > 0}
      onClick={() => void perform('challenges/' + token + '/resend', {})}
    >
      {wait ? 'Reenviar em ' + wait + ' s' : 'Reenviar código'}
    </Button>
  )
  const buttons =
    step === 'done' || step === 'linked' ? (
      <div className="auth-actions">
        <Button asChild>
          <Link href="/login">{step === 'linked' ? 'Ir para o login' : 'Voltar ao login'}</Link>
        </Button>
      </div>
    ) : (
      <div className="auth-actions">
        <Button type="submit" disabled={busy}>
          {busy
            ? 'Processando…'
            : step === 'entry'
              ? isLogin
                ? global
                  ? 'Continuar'
                  : 'Entrar'
                : 'Enviar código'
              : step === 'code'
                ? isLogin
                  ? 'Confirmar e entrar'
                  : 'Confirmar código'
                : 'Salvar senha'}
        </Button>
        {step === 'entry' && mode === 'login' && (
          <>
            <Button asChild variant="soft">
              <Link href="/recover">Esqueci minha senha</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/activate">Primeiro acesso</Link>
            </Button>
          </>
        )}
        {step === 'entry' && mode !== 'login' && (
          <Button asChild variant="outline">
            <Link href="/login">{global ? 'Cancelar' : 'Voltar ao login'}</Link>
          </Button>
        )}
        {step === 'code' && (
          <>
            {!isLogin && resendButton}
            <Button
              variant="soft"
              disabled={busy}
              onClick={() => void perform('challenges/' + token + '/cancel', {})}
            >
              {isLogin ? 'Cancelar' : 'Alterar e-mail'}
            </Button>
          </>
        )}
      </div>
    )
  const form = (
    <form
      method="post"
      key={step}
      noValidate
      aria-busy={busy}
      onSubmit={submit}
      onChange={(event) => {
        const field = event.target
        if (!(field instanceof HTMLInputElement) || !Object.hasOwn(localErrors, field.name)) return
        const message = fieldErrors(new FormData(event.currentTarget))[field.name]
        setErrors((current) => reviewField(current, field.name, message))
      }}
      className="auth-form"
    >
      {global && step === 'entry' && <h2>Identificação</h2>}
      {step === 'linked' && <h2>Use sua senha atual</h2>}
      {step === 'entry' && (
        <>
          {!global && (
            <Field
              name="company"
              label="Código da empresa"
              autocomplete="organization"
              defaultValue={company}
              error={errors.company}
            />
          )}
          <Field
            name="email"
            label={activate ? 'E-mail cadastrado' : global ? 'E-mail de acesso' : 'E-mail'}
            type="email"
            autocomplete="username"
            defaultValue={address}
            error={errors.email}
          />
          {isLogin && (
            <Field
              name="password"
              label="Senha"
              type="password"
              autocomplete="current-password"
              error={errors.password}
            />
          )}
        </>
      )}
      {step === 'code' && (
        <>
          {isLogin && <h2>{resent ? 'Confirme o acesso' : 'Código de acesso'}</h2>}
          {!isLogin && !errors.code && (
            <div className="auth-notice">
              <strong>{isLogin ? 'Código de acesso' : 'Código de segurança'}</strong>
              <p>
                {isLogin
                  ? 'Digite o código enviado ao seu e-mail de acesso.'
                  : notices[activate ? 'activate' : 'recover']}
              </p>
            </div>
          )}
          {isLogin && (
            <span className="sr-only" id="code-help">
              {intro}
            </span>
          )}
          <CodeInput value={digits} onChange={setDigits} error={errors.code} />
          {isLogin && (
            <p>
              {resent
                ? 'O novo código vale por 10 minutos e admite até 5 tentativas.'
                : 'Use o código em até 10 minutos. Você tem até 5 tentativas.'}
            </p>
          )}
        </>
      )}
      {step === 'password' && (
        <>
          <Field
            name="password"
            label="Nova senha"
            type="password"
            autocomplete="new-password"
            error={errors.password}
          />
          <Field
            name="confirmation"
            label="Confirme a senha"
            type="password"
            autocomplete="new-password"
            error={errors.confirmation}
          />
        </>
      )}
      {(step === 'done' || step === 'linked') && (
        <div role="status" className="auth-notice success">
          <strong>{step === 'linked' ? 'Identidade verificada' : 'Confirmação'}</strong>
          <p>
            {step === 'linked'
              ? 'Você já tem uma senha do SGI. Use a mesma senha para entrar nesta empresa.'
              : activate
                ? 'Conta ativada com sucesso.'
                : 'Redefinição concluída.'}
          </p>
        </div>
      )}
      {step === 'linked' && (
        <dl className="auth-summary">
          <dt>Empresa</dt>
          <dd>{company}</dd>
          <dt>E-mail de acesso</dt>
          <dd>{address}</dd>
        </dl>
      )}
      {errors.form && (
        <p role="alert" className="auth-error">
          {errors.form}
        </p>
      )}
      {buttons}
    </form>
  )
  if (global || (isLogin && step === 'code') || step === 'linked')
    return (
      <AccessLayout
        label={global ? 'Plataforma' : company || labels[mode]}
        trail={step === 'code' ? 'Verificação / Acesso' : 'Identificação / Acesso'}
        heading={title}
        headingRef={headingRef}
        description={
          isLogin && step === 'code'
            ? resent
              ? 'Use apenas o código mais recente enviado para ' + masked + '.'
              : 'Digite o código enviado para ' +
                masked +
                ' para concluir o login de ' +
                (global ? 'Superadmin' : 'Admin') +
                '.'
            : intro
        }
        back={loginPath}
        aside={
          step === 'linked' ? (
            <>
              <h2>Outras empresas</h2>
              <p>Suas sessões e permissões nas outras empresas permaneceram como estavam.</p>
              <Link href="/recover">
                Recuperar a senha
                <Image src="/auth/chevron-right.svg" width={22} height={22} alt="" />
              </Link>
              <p>A troca encerra todas as sessões da identidade.</p>
            </>
          ) : step === 'code' ? (
            <>
              <h2>{resent ? 'Proteção da conta' : 'Não recebeu o código?'}</h2>
              <p>
                {resent
                  ? 'Espere 60 segundos para solicitar outro código. Se não iniciou este acesso, cancele.'
                  : 'Confira o spam. Depois de 60 segundos, peça outro código. O anterior deixa de valer.'}
              </p>
              <div className="auth-actions">{resendButton}</div>
            </>
          ) : (
            <>
              <h2>Verificação em duas etapas</h2>
              <strong>Confirme seu acesso</strong>
              <p>Após validar a senha, enviaremos um código de uso único ao seu e-mail.</p>
              <Link href="/login">
                Usar código da empresa
                <Image src="/auth/chevron-right.svg" width={22} height={22} alt="" />
              </Link>
            </>
          )
        }
      >
        {form}
      </AccessLayout>
    )
  return (
    <AuthLayout>
      <div className="auth-heading" data-mode={mode}>
        <p className="auth-kicker">{labels[mode]}</p>
        <h1 ref={headingRef} tabIndex={-1}>
          {title}
        </h1>
        <p id={step === 'code' ? 'code-help' : undefined}>{intro}</p>
      </div>
      {form}
    </AuthLayout>
  )
}
