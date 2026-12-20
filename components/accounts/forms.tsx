'use client'
import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Loading, useRead, usePlatformCommand } from '@/components/platform/data'
import { CommandFeedback, TextField, focusInvalid } from '@/components/directory/fields'
import {
  accountOptions,
  changeResult,
  createResult,
  provisionStatus,
  type Account,
} from '@/lib/accounts/contracts'
import { employee } from '@/lib/directory/contracts'
import { email } from '@/lib/auth/contracts'
const root = '/workspace/accounts'
const employees = employee.array()
function Back({ children = 'Cancelar' }: { children?: string }) {
  return (
    <Button asChild variant="outline">
      <Link href={root}>{children}</Link>
    </Button>
  )
}
export function LinkAccount({
  context,
  preset,
  onTitle,
}: {
  context: string
  preset?: string
  onTitle: (s: string) => void
}) {
  const [employeeId, setEmployeeId] = useState(preset ?? '')
  const [q, setQ] = useState('')
  const [cursor, setCursor] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const options = useRead(context, 'accounts/options', accountOptions, true)
  const search = new URLSearchParams({ limit: '100' })
  if (q.trim()) search.set('q', q.trim())
  if (cursor) search.set('cursor', cursor)
  const people = useRead(context, !preset ? 'employees?' + search : null, employees, true)
  const person = useRead(context, employeeId ? 'employees/' + employeeId : null, employee, true)
  const progress = useRead(
    context,
    employeeId ? 'accounts/provision-status?employee_id=' + employeeId : null,
    provisionStatus,
    true,
  )
  const retry = progress.retry
  const command = usePlatformCommand(context, createResult, true)
  const failed = progress.data?.state === 'cancelled' || progress.data?.state === 'failed'
  const waiting = !failed && (accepted || progress.data?.state === 'pending')
  const completed = progress.data?.state === 'done'
  useEffect(() => {
    if (completed) onTitle('Conta vinculada')
    else if (waiting) onTitle('Vínculo em processamento')
    else onTitle('')
  }, [completed, onTitle, waiting])
  useEffect(() => {
    if (!waiting || completed || progress.error) return
    const timer = setInterval(retry, 3000)
    return () => clearInterval(timer)
  }, [waiting, completed, progress.error, retry])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    const parsed = email.safeParse(data.get('email'))
    const failed: Record<string, string> = {}
    if (!person.data || person.data.account_state !== 'none')
      failed.employee_id = 'Selecione um colaborador sem conta.'
    if (!parsed.success) failed.email = 'Informe um e-mail de acesso válido.'
    setErrors(failed)
    if (!parsed.success || Object.keys(failed).length) {
      focusInvalid(form, failed)
      return
    }
    const group_id = data.get('group_id')
    const r = await command.send('accounts', {
      employee_id: employeeId,
      email: parsed.data,
      ...(group_id ? { group_ids: [group_id] } : {}),
    })
    if (r) {
      setAccepted(true)
      retry()
    }
  }
  if (completed)
    return (
      <section className="platform-card">
        <h2>Conta de acesso</h2>
        <div className="platform-notice ok" role="status">
          <strong>{person.data?.full_name ?? 'Conta vinculada'}</strong>
          <p>A pessoa poderá usar Primeiro acesso no login.</p>
        </div>
        <div className="platform-actions">
          <Button asChild>
            <Link href={root}>Ver usuários</Link>
          </Button>
        </div>
      </section>
    )
  if (waiting)
    return (
      <section className="platform-card">
        <h2>Conta de acesso</h2>
        <p role="status">Aguarde enquanto o vínculo é confirmado.</p>
        {progress.error && <Loading error={progress.error} retry={retry} />}
        <div className="platform-actions">
          <Back>Voltar às contas</Back>
        </div>
      </section>
    )
  const available = people.data?.filter((p) => p.account_state === 'none') ?? []
  const unavailable = employeeId && !progress.data
  return (
    <div className={preset ? 'platform-grid' : ''}>
      <section className="platform-card">
        <h2>{preset ? 'Conta interna' : 'Conta'}</h2>
        <form className="platform-form" noValidate onSubmit={submit} aria-busy={command.busy}>
          {preset ? (
            <TextField
              key={person.data?.id}
              name="employee_id"
              label="Colaborador"
              initial={person.data ? person.data.full_name + ' · ' + person.data.unit_name : ''}
              readOnly
            />
          ) : (
            <>
              <label className="auth-field">
                Buscar colaborador
                <input
                  type="search"
                  value={q}
                  maxLength={160}
                  onChange={(e) => {
                    setQ(e.target.value)
                    setCursor('')
                  }}
                />
              </label>
              <div className="auth-field">
                <label htmlFor="employee_id">Colaborador</label>
                <select
                  id="employee_id"
                  name="employee_id"
                  value={employeeId}
                  onChange={(e) => {
                    setEmployeeId(e.target.value)
                    setAccepted(false)
                    setErrors({})
                    command.reset()
                  }}
                  required
                  aria-invalid={!!errors.employee_id}
                  aria-describedby={errors.employee_id ? 'employee-error' : undefined}
                >
                  <option value="">Selecione um colaborador sem conta</option>
                  {person.data && !available.some((p) => p.id === employeeId) && (
                    <option value={employeeId}>{person.data.full_name}</option>
                  )}
                  {available.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              {people.data && available.length === 0 && (
                <p role="status">Nenhum colaborador sem conta nesta página.</p>
              )}
              {people.error && <Loading error={people.error} retry={people.retry} />}
              {(people.next || cursor) && (
                <div className="platform-actions">
                  {cursor && (
                    <Button variant="ghost" onClick={() => setCursor('')}>
                      Primeira página
                    </Button>
                  )}
                  {people.next && (
                    <Button variant="ghost" onClick={() => setCursor(people.next!)}>
                      Mais colaboradores
                    </Button>
                  )}
                </div>
              )}
              {person.data && (
                <TextField
                  key={person.data.id}
                  name="unit"
                  label="Unidade"
                  initial={person.data.unit_name}
                  readOnly
                />
              )}
            </>
          )}
          {errors.employee_id && (
            <p role="alert" id="employee-error" className="auth-error">
              {errors.employee_id}
            </p>
          )}
          {employeeId && !person.data && <Loading error={person.error} retry={person.retry} />}
          {unavailable && progress.error && <Loading error={progress.error} retry={retry} />}
          <TextField
            name="email"
            label="E-mail de acesso"
            type="email"
            autoComplete="off"
            required
            error={errors.email}
          />
          <label className="auth-field">
            Grupo inicial
            <select name="group_id" defaultValue="">
              <option value="">Sem grupo inicial</option>
              {options.data?.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          {options.error && <Loading error={options.error} retry={options.retry} />}
          {failed && (
            <p role="alert" className="auth-error">
              Não foi possível concluir o vínculo. Confira os dados antes de tentar novamente.
            </p>
          )}
          <CommandFeedback issue={command.issue} />
          <div className="platform-actions">
            <Button type="submit" disabled={command.busy || !!unavailable || !options.data}>
              {command.busy ? 'Processando…' : 'Confirmar vínculo'}
            </Button>
            <Back />
          </div>
        </form>
      </section>
      {preset && (
        <aside className="platform-card">
          <h2>Ativação</h2>
          <div className="platform-notice">
            <strong>Acesso após verificação</strong>
            <p>
              Ao iniciar Primeiro acesso, o titular receberá o código por e-mail. As ações são
              definidas pelo grupo.
            </p>
          </div>
        </aside>
      )}
    </div>
  )
}

export function ChangeLogin({
  context,
  item,
  onTitle,
}: {
  context: string
  item: Account
  onTitle: (s: string) => void
}) {
  const [error, setError] = useState('')
  const [sent, setSent] = useState('')
  const cmd = usePlatformCommand(context, changeResult, true)
  const current = item.identity_change
  const masked =
    sent ||
    (current && ['pending_password', 'pending_verification'].includes(current.state)
      ? current.target_masked
      : '')
  useEffect(() => onTitle(masked ? 'Verificação solicitada' : ''), [masked, onTitle])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const address = email.safeParse(new FormData(form).get('email'))
    if (!address.success || address.data === item.email) {
      setError('Informe um novo e-mail de acesso válido.')
      form.querySelector<HTMLInputElement>('[name=email]')?.focus()
      return
    }
    setError('')
    const r = await cmd.send('accounts/' + item.id + '/identity-changes', {
      revision: item.revision,
      email: address.data,
    })
    if (r) setSent(r.target_masked)
  }
  return (
    <div className="platform-grid">
      <section className="platform-card">
        {masked ? (
          <>
            <h2>Novo endereço em verificação</h2>
            <p>
              <span className="platform-badge">Aguardando confirmação</span>
            </p>
            <dl className="platform-fields">
              <div>
                <dt>Destino</dt>
                <dd>{masked}</dd>
              </div>
              <div>
                <dt>Vínculo atual</dt>
                <dd>Mantido até a verificação</dd>
              </div>
            </dl>
            <p>O próprio titular deve verificar o endereço. Não solicite o código a ele.</p>
            <div className="platform-actions">
              <Button asChild>
                <Link href={root}>Voltar às contas</Link>
              </Button>
            </div>
          </>
        ) : (
          <>
            <h2>Solicitar alteração</h2>
            <form onSubmit={submit} className="platform-form" noValidate aria-busy={cmd.busy}>
              <TextField
                name="account"
                label="Conta da empresa"
                initial={item.full_name + ' · ' + item.unit_name}
                readOnly
              />
              <TextField
                name="email"
                label="Novo e-mail de acesso"
                type="email"
                autoComplete="off"
                required
                error={error}
              />
              <div className="platform-notice">
                <strong>Vínculo atual preservado</strong>
                <p>
                  A mudança só ocorre após a verificação do novo e-mail. Se o código vencer, o
                  acesso atual continua válido.
                </p>
              </div>
              <CommandFeedback issue={cmd.issue} />
              <div className="platform-actions">
                <Button type="submit" disabled={cmd.busy}>
                  {cmd.busy ? 'Enviando…' : 'Enviar verificação'}
                </Button>
                <Back />
              </div>
            </form>
          </>
        )}
      </section>
      <aside className="platform-card">
        <h2>{masked ? 'Ativação' : 'O que permanece'}</h2>
        <p>
          {masked
            ? 'Quando a alteração for concluída, as sessões dessa conta na empresa serão encerradas e o histórico será mantido.'
            : 'O cadastro, os grupos, a autoria, o histórico e o e-mail corporativo não mudam. Os acessos em outras empresas também não são alterados.'}
        </p>
      </aside>
    </div>
  )
}
