'use client'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { SuccessNotice } from '@/components/ui/feedback'
import { usePlatformCommand } from '@/components/platform/data'
import { listReturnHref } from '@/components/ui/list-navigation'
import { money, signedCents } from '@/components/requests/model'
import { formatInstant } from '@/lib/format'
import { allowanceDetail, type AllowanceDetail } from '@/lib/allowances/contracts'
import { allowancesRoot } from './routes'

export type DecisionMode = 'view' | 'adjust' | 'reject' | 'supplement'
export const modeTitle = {
  adjust: 'Ajustar verba',
  reject: 'Reprovar verba?',
  supplement: 'Autorizar complemento?',
}
export const stateTitle = {
  awaiting_finance: 'Avaliar verba',
  approved: 'Verba aprovada',
  adjusted: 'Verba ajustada',
  rejected: 'Verba reprovada',
}

function Value({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

export function AllowanceDecision({
  record,
  context,
  mode,
  change,
  saved,
  reload,
}: {
  record: AllowanceDetail
  context: string
  mode: DecisionMode
  change: (mode: DecisionMode) => void
  saved: (updated: AllowanceDetail) => void
  reload: () => void
}) {
  const command = usePlatformCommand(context, allowanceDetail, true, reload)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<{ amount?: string; reason?: string }>({})
  const [receipt, setReceipt] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const origin = useRef<DecisionMode>('view')
  const waiting = record.finance_state === 'awaiting_finance'
  const canSupplement = record.finance_state === 'approved' || record.finance_state === 'adjusted'
  const supplement = mode === 'supplement'
  function validateAmount(value: string) {
    const cents = signedCents(value)
    const total =
      supplement && cents && record.total_cents !== null
        ? BigInt(record.total_cents) + BigInt(cents)
        : null
    let error: string | undefined
    if (!cents) error = 'Informe um valor positivo com até duas casas decimais.'
    else if (supplement && (total === null || total > 9223372036854775807n))
      error = 'O total ultrapassa o limite de representação.'
    return { cents, total, error }
  }
  const { cents, total, error: amountError } = validateAmount(amount)
  function open(next: DecisionMode) {
    command.reset()
    setErrors({})
    setReason('')
    setAmount('')
    setReceipt('')
    origin.current = next
    change(next)
  }
  function cancel() {
    change('view')
    document.getElementById('allowance-' + origin.current)?.focus()
  }
  async function confirm(action: 'approve' | 'adjust' | 'reject' | 'supplement') {
    const issues: typeof errors = {}
    if ((action === 'adjust' || action === 'supplement') && amountError) issues.amount = amountError
    if ((action === 'adjust' || action === 'reject') && !reason.trim())
      issues.reason = 'Informe o motivo da decisão.'
    flushSync(() => setErrors(issues))
    if (Object.keys(issues).length) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      return
    }
    const path =
      'allowances/' + record.id + (action === 'supplement' ? '/supplements' : '/decisions')
    const body =
      action === 'supplement'
        ? { revision: record.revision, amount_cents: cents }
        : {
            revision: record.revision,
            decision: action,
            ...(action === 'adjust' && { final_cents: cents }),
            ...(action !== 'approve' && { reason: reason.trim() }),
          }
    const updated = await command.send(path, body)
    if (updated) {
      setReceipt(action === 'supplement' ? 'Complemento autorizado.' : 'Decisão registrada.')
      saved(updated)
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (mode !== 'view') void confirm(mode)
  }
  const conflict = [
    'STALE_REVISION',
    'STATE_CONFLICT',
    'ACTION_FORBIDDEN',
    'AUTH_REQUIRED',
    'FEATURE_DISABLED',
    'NOT_FOUND',
  ].includes(command.issue?.code ?? '')
  const issue = command.issue && (
    <div role="alert" className="platform-notice error">
      <p>
        {conflict
          ? 'Os dados ou seu acesso mudaram. Atualize a verba para continuar.'
          : command.issue.message}
      </p>
      {conflict && (
        <Button variant="outline" onClick={reload}>
          Atualizar verba
        </Button>
      )}
    </div>
  )
  if (
    conflict &&
    ['ACTION_FORBIDDEN', 'AUTH_REQUIRED', 'FEATURE_DISABLED', 'NOT_FOUND'].includes(
      command.issue?.code ?? '',
    )
  )
    return issue
  if (mode !== 'view')
    return (
      <div className="allowance-task">
        <form
          ref={form}
          onSubmit={submit}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !command.busy) cancel()
          }}
          className="platform-card"
          noValidate
        >
          <h2>
            {supplement
              ? 'Autorização adicional'
              : mode === 'reject'
                ? 'Reprovação individual'
                : 'Decisão financeira'}
          </h2>
          <dl className="allowance-values allowance-static">
            <Value label={supplement ? 'Autorização inicial' : 'Revisado pela Logística'}>
              {money(supplement ? record.final_cents! : record.reviewed_cents)}
            </Value>
            {supplement && record.supplements.length > 0 && (
              <Value label="Total já autorizado">{money(record.total_cents!)}</Value>
            )}
            {mode === 'reject' && <Value label="Situação da viagem">Aprovada</Value>}
          </dl>
          {mode !== 'reject' && (
            <label className="auth-field">
              {supplement ? 'Acréscimo (R$)' : 'Valor autorizado (R$)'}
              <input
                name="amount"
                inputMode="decimal"
                autoComplete="off"
                disabled={command.busy}
                value={amount}
                onChange={(e) => {
                  const value = e.target.value
                  setAmount(value)
                  if (errors.amount)
                    setErrors((previous) => ({ ...previous, amount: validateAmount(value).error }))
                }}
                aria-invalid={!!errors.amount}
                aria-describedby={errors.amount ? 'amount-error' : undefined}
              />
              {errors.amount && (
                <span id="amount-error" className="auth-error">
                  {errors.amount}
                </span>
              )}
            </label>
          )}
          {!supplement && (
            <label className="auth-field">
              {mode === 'reject' ? 'Motivo obrigatório' : 'Justificativa'}
              <textarea
                name="reason"
                rows={3}
                disabled={command.busy}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value)
                  if (errors.reason && e.target.value.trim())
                    setErrors({ ...errors, reason: undefined })
                }}
                aria-invalid={!!errors.reason}
                aria-describedby={errors.reason ? 'reason-error' : undefined}
              />
              {errors.reason && (
                <span id="reason-error" className="auth-error">
                  {errors.reason}
                </span>
              )}
            </label>
          )}
          {supplement && (
            <aside className="platform-notice warning" aria-live="polite">
              {!amountError && total !== null && (
                <strong>Total autorizado de {money(total.toString())}</strong>
              )}
              <p>
                O complemento ficará registrado separadamente. A autorização inicial será
                preservada.
              </p>
            </aside>
          )}
          {mode === 'reject' && (
            <aside className="platform-notice warning">
              <strong>Sem custo de verba</strong>
              <p>
                A reprovação dispensa a prestação deste beneficiário e mantém a viagem aprovada.
              </p>
            </aside>
          )}
          {issue}
          <div className="platform-actions">
            <Button
              type="submit"
              busy={command.busy}
              disabled={conflict}
              variant={mode === 'reject' ? 'destructive' : 'default'}
            >
              {supplement
                ? cents
                  ? 'Autorizar ' + money(cents)
                  : 'Autorizar complemento'
                : mode === 'reject'
                  ? 'Confirmar reprovação'
                  : 'Confirmar ajuste'}
            </Button>
            <Button disabled={command.busy} variant="outline" onClick={cancel}>
              Cancelar
            </Button>
          </div>
        </form>
        {(supplement || mode === 'reject') && (
          <aside className="platform-card">
            <h2>{supplement ? 'Após a decisão' : 'Comunicação'}</h2>
            <p>
              {supplement
                ? 'O complemento atualiza o total autorizado. O uso é informado na prestação de contas.'
                : 'O solicitante recebe o motivo no aplicativo e por e-mail. A decisão fica registrada com autor e data.'}
            </p>
          </aside>
        )}
      </div>
    )
  return (
    <div className="platform-form">
      {receipt && <SuccessNotice>{receipt}</SuccessNotice>}
      <section className="platform-card">
        <h2>{waiting ? 'Valores da verba' : 'Decisão registrada'}</h2>
        <dl className="allowance-values">
          <Value label="Solicitado">{money(record.requested_cents)}</Value>
          <Value label="Revisado pela Logística">{money(record.reviewed_cents)}</Value>
          <Value label="Projeto">{record.projects.join(' · ')}</Value>
          {!waiting && (
            <>
              <Value label="Autorização inicial">
                {record.final_cents === null ? 'Sem autorização' : money(record.final_cents)}
              </Value>
              <Value label="Situação da logística">Aprovada</Value>
              <Value label="Prestação">
                {
                  { recorded: 'Registrada', pending: 'Pendente', not_required: 'Dispensada' }[
                    record.settlement_state
                  ]
                }
              </Value>
              {record.reason && <Value label="Motivo">{record.reason}</Value>}
              <Value label="Decisão registrada por">
                {record.decided_by_name} · {formatInstant(record.decided_at)}
              </Value>
              <Value label="Comunicação">
                Avisos previstos ao solicitante por e-mail e no aplicativo.
              </Value>
            </>
          )}
        </dl>
      </section>
      {waiting && (
        <aside className="platform-notice">
          <strong>Logística aprovada</strong>
          <p>O Financeiro decide por pessoa. Ajustar ou reprovar exige motivo.</p>
        </aside>
      )}
      {canSupplement && (
        <section className="platform-card">
          <h2>Autorizações</h2>
          <dl className="allowance-values">
            <Value label="Total autorizado">{money(record.total_cents!)}</Value>
          </dl>
          {record.supplements.length > 0 && (
            <ul className="allowance-history" aria-label="Histórico de complementos">
              {record.supplements.map((s, i) => (
                <li key={i}>
                  <strong>Complemento de {money(s.amount_cents)}</strong>
                  <span>
                    {s.author_name} · {formatInstant(s.authorized_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {issue}
      <div className="platform-actions allowance-actions">
        {waiting && (
          <>
            <Button busy={command.busy} disabled={conflict} onClick={() => void confirm('approve')}>
              Aprovar
            </Button>
            <Button
              disabled={command.busy || conflict}
              variant="outline"
              id="allowance-adjust"
              onClick={() => open('adjust')}
            >
              Ajustar valor
            </Button>
            <Button
              disabled={command.busy || conflict}
              variant="outline"
              id="allowance-reject"
              onClick={() => open('reject')}
            >
              Reprovar
            </Button>
          </>
        )}
        {canSupplement && (
          <Button id="allowance-supplement" onClick={() => open('supplement')}>
            Autorizar complemento
          </Button>
        )}
        <Button asChild variant="outline">
          <Link href={listReturnHref(allowancesRoot, record.id)}>Voltar às verbas</Link>
        </Button>
      </div>
    </div>
  )
}
