'use client'
import Link from 'next/link'
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { AccessLayout } from '@/components/auth/layout'
import { code, handle, messages, savePassword } from '@/lib/auth/contracts'
import { focusInvalid, TextField } from '@/components/directory/fields'
import './screens.css'

type Step = 'code' | 'password' | 'done' | 'resent'
const titles = {
  code: 'Confirmar novo e-mail',
  password: 'Defina sua senha',
  done: 'E-mail verificado',
  resent: 'Nova verificação solicitada',
}
const descriptions = {
  code: 'Informe o código enviado ao novo e-mail de acesso.',
  password: 'Use ao menos 8 caracteres com letra e número. Símbolos são permitidos.',
  done: 'A alteração do e-mail de acesso foi concluída nesta empresa.',
  resent: 'Abra a mensagem mais recente para continuar.',
}
const challengeAnswer = z.object({ kind: z.enum(['linked', 'password']) })
function subscribeHash(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}
function readAttempt() {
  return handle.safeParse(window.location.hash.slice(1)).data ?? ''
}
export function ConfirmLoginEmail() {
  const attempt = useSyncExternalStore(subscribeHash, readAttempt, () => null)
  const [step, setStep] = useState<Step>('code')
  const [digits, setDigits] = useState('')
  const [busy, setBusy] = useState(false)
  const guard = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (step !== 'code') heading.current?.focus()
  }, [step])
  useEffect(() => {
    if (seconds <= 0) return
    const timer = setTimeout(() => setSeconds((s) => Math.max(0, s - 1)), 1000)
    return () => clearTimeout(timer)
  }, [seconds])
  async function send(action: 'verify' | 'resend' | 'password', body: object) {
    if (!attempt || guard.current) return
    guard.current = true
    setBusy(true)
    setErrors({})
    try {
      const res = await fetch('/api/v1/auth/change-login/' + action, {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'x-sgi-attempt': attempt },
        body: JSON.stringify(body),
      })
      const value: unknown = await res.json()
      if (!res.ok) {
        const err = z.object({ code: z.string() }).safeParse(value)
        const name = err.success ? err.data.code : ''
        if (res.status === 429) {
          const retry = Number(res.headers.get('retry-after') ?? 60)
          if (action === 'resend')
            setSeconds(Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : 60)
        }
        const field = action === 'verify' ? 'code' : 'form'
        setErrors({
          [field]:
            name === 'CHALLENGE_INVALID'
              ? 'Código inválido ou expirado. Confira a mensagem mais recente.'
              : res.status === 429
                ? messages.RATE_LIMITED
                : messages.UNAVAILABLE,
        })
        if (field === 'code') document.getElementById('code')?.focus()
        return
      }
      if (action === 'resend') {
        z.object({
          kind: z.literal('challenge'),
          resend_after: z.number().int().nonnegative(),
        }).parse(value)
        setStep('resent')
      } else {
        const result =
          action === 'password'
            ? z.object({ kind: z.literal('done') }).parse(value)
            : challengeAnswer.parse(value)
        setStep(result.kind === 'password' ? 'password' : 'done')
      }
      setDigits('')
      if (
        action === 'resend' ||
        action === 'password' ||
        challengeAnswer.safeParse(value).data?.kind !== 'password'
      ) {
        history.replaceState(history.state, '', location.pathname)
      }
    } catch {
      setErrors({ form: messages.UNAVAILABLE })
    } finally {
      guard.current = false
      setBusy(false)
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    if (step === 'password') {
      const fields = Object.fromEntries(new FormData(form))
      const parsed = savePassword.safeParse(fields)
      if (!parsed.success) {
        const err =
          fields.password !== fields.confirmation
            ? { confirmation: 'As senhas devem ser iguais.' }
            : { password: 'Use pelo menos 8 caracteres com letras e números.' }
        const failures: Record<string, string> = Object.fromEntries(Object.entries(err))
        setErrors(failures)
        focusInvalid(form, failures)
        return
      }
      void send('password', parsed.data)
    } else if (!code.safeParse(digits).success) {
      setErrors({ code: 'Informe o código de 6 dígitos.' })
      document.getElementById('code')?.focus()
    } else void send('verify', { code: digits })
  }
  const completion = step === 'done' || step === 'resent'
  return (
    <AccessLayout
      className="account-confirm"
      label="Verificação de acesso"
      trail={
        <>
          <span className="account-desktop-trail">
            Identificação <span aria-hidden="true">/</span>{' '}
          </span>
          Acesso
        </>
      }
      heading={titles[step]}
      headingRef={heading}
      description={descriptions[step]}
      aside={
        <>
          <h2>{step === 'done' ? 'Histórico' : 'Sua senha'}</h2>
          <p>
            {step === 'done'
              ? 'Cadastro, grupos e autoria permanecem vinculados à mesma conta da empresa.'
              : 'Se esta identidade já tem senha, use a mesma. Na primeira ativação será necessário cadastrar uma senha.'}
          </p>
        </>
      }
    >
      {completion ? (
        <>
          <h2>{step === 'done' ? 'Vínculo atualizado' : 'Confira seu novo e-mail'}</h2>
          <div className="account-notice">
            <strong>{step === 'done' ? 'Entre novamente' : 'Novo código'}</strong>
            <p>
              {step === 'done'
                ? 'Use o novo e-mail com a senha desta identidade. As sessões anteriores desta conta foram encerradas.'
                : 'Use o link e o código da mensagem mais recente. O acesso atual continua válido até a confirmação.'}
            </p>
          </div>
          <div className="auth-actions">
            <Button asChild>
              <Link href="/login">Ir ao login</Link>
            </Button>
          </div>
        </>
      ) : attempt === null ? (
        <p role="status">Carregando…</p>
      ) : !attempt ? (
        <>
          <h2>Verificação indisponível</h2>
          <p role="alert">Abra o link recebido no novo e-mail para continuar.</p>
          <Link href="/login">Voltar ao login</Link>
        </>
      ) : (
        <form method="post" className="auth-form" aria-busy={busy} noValidate onSubmit={submit}>
          <h2>{step === 'password' ? 'Nova senha' : 'Verifique o novo endereço'}</h2>
          {step === 'password' ? (
            <>
              <TextField
                name="password"
                label="Nova senha"
                type="password"
                autoComplete="new-password"
                required
                error={errors.password}
              />
              <TextField
                name="confirmation"
                label="Confirme a senha"
                type="password"
                autoComplete="new-password"
                required
                error={errors.confirmation}
              />
            </>
          ) : (
            <>
              <div className="auth-field">
                <label htmlFor="code">Código de 6 dígitos</label>
                <input
                  id="code"
                  className="account-code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  value={digits.replace(/^(\d{3})(\d+)/, '$1 $2')}
                  onChange={(e) => {
                    setDigits(e.target.value.replace(/\D/g, '').slice(0, 6))
                    if (errors.code) setErrors({})
                  }}
                  aria-invalid={!!errors.code}
                  aria-describedby={errors.code ? 'code-error' : 'code-help'}
                />
                {errors.code && (
                  <p id="code-error" role="alert" className="auth-error">
                    {errors.code}
                  </p>
                )}
              </div>
              <p id="code-help">
                O código vale por 10 minutos e admite até 5 tentativas. Reenvie após 60 segundos.{' '}
                <button
                  type="button"
                  className="account-text-action"
                  disabled={busy || seconds > 0}
                  onClick={() => void send('resend', {})}
                >
                  {seconds ? 'Reenviar em ' + seconds + ' s' : 'Reenviar código'}
                </button>
              </p>
              <div className="account-notice">
                <strong>Apenas nesta empresa</strong>
                <p>
                  Após a confirmação, será necessário entrar novamente nesta empresa. Os outros
                  vínculos serão preservados.
                </p>
              </div>
            </>
          )}
          {errors.form && (
            <p className="auth-error" role="alert">
              {errors.form}
            </p>
          )}
          <div className="auth-actions">
            <Button type="submit" disabled={busy}>
              {step === 'password' ? 'Salvar senha' : 'Confirmar endereço'}
            </Button>
            <Button variant="outline" asChild>
              <Link href="/login">Cancelar</Link>
            </Button>
          </div>
        </form>
      )}
    </AccessLayout>
  )
}
