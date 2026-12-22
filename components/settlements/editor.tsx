'use client'
import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Button } from '@/components/ui/button'
import { AllowanceDecision } from '@/components/allowances/detail'
import { Loading, useRead, usePlatformCommand } from '@/components/platform/data'
import { PlatformError, request, errorMessage } from '@/components/platform/request'
import { brlInput, money, nonnegativeCentsInput } from '@/components/requests/model'
import { allowanceDetail } from '@/lib/allowances/contracts'
import { settlementOption, type SettlementOption } from '@/lib/settlements/contracts'
import { balance, Totals, Value } from './summary'

type Step = 'use' | 'confirm' | 'shortfall' | 'supplement' | 'receipt' | 'return' | 'returned'
const options = settlementOption.array()
interface Props {
  initial: SettlementOption
  context: string
  actor: string
  finalCents?: string
  canDecide: boolean
  title: (s: string) => void
  close: () => void
  lost: () => void
}
export function SettlementEditor({
  initial,
  context,
  actor,
  canDecide,
  finalCents,
  title,
  close,
  lost,
}: Props) {
  const [record, setRecord] = useState(initial)
  const [step, setStep] = useState<Step>(initial.used_cents === null ? 'use' : 'receipt')
  const [amount, setAmount] = useState(
    initial.used_cents === null ? '' : brlInput(initial.used_cents),
  )
  const [returned, setReturned] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [refreshNotice, setRefreshNotice] = useState('')
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const command = usePlatformCommand(context, settlementOption, true, lost)
  const allowance = useRead(
    context,
    canDecide && step === 'supplement' ? 'allowances/' + record.id : null,
    allowanceDetail,
    true,
  )
  const used = nonnegativeCentsInput(amount)
  const auth = BigInt(record.authorized_cents)
  const previousReturn = BigInt(record.returned_cents ?? '0')
  const declared = used === null ? null : BigInt(used)
  const excess = declared !== null && declared > auth ? declared - auth : 0n
  const remaining = balance(record)
  const nextBalance = declared === null ? null : auth - declared - previousReturn
  const busy = command.busy || refreshing
  const stale =
    needsRefresh ||
    ['STALE_REVISION', 'STATE_CONFLICT', 'SUPPLEMENT_REQUIRED'].includes(command.issue?.code ?? '')
  function go(next: Step, heading: string) {
    flushSync(() => {
      setStep(next)
      setError('')
      setRefreshNotice('')
    })
    title(heading)
  }
  function issue(message: string) {
    flushSync(() => setError(message))
    input.current?.focus()
  }
  async function refresh(heading?: string) {
    let focusValue = false
    setRefreshing(true)
    try {
      const r = await request(
        context,
        'selectors/allowances?purpose=settlement&id=' + record.id,
        options,
        { directory: true },
      )
      const current = r.data[0]
      if (!current || current.id !== record.id) {
        lost()
        return
      }
      const editingReturn = step === 'return' && current.used_cents !== null
      const changedUse = current.used_cents !== record.used_cents
      if (changedUse) setAmount(current.used_cents === null ? '' : brlInput(current.used_cents))
      if (editingReturn) {
        setReturned(current.returned_cents === null ? '' : brlInput(current.returned_cents))
        setNote('')
      }
      setRecord(current)
      setNeedsRefresh(false)
      command.reset()
      go(
        editingReturn ? 'return' : 'use',
        heading ?? (editingReturn ? 'Registrar devolução' : 'Prestação de contas'),
      )
      if (editingReturn || changedUse) {
        setRefreshNotice(
          editingReturn
            ? 'Seu rascunho de devolução foi descartado. Confira o total devolvido na revisão atual.'
            : 'Seu rascunho de uso foi descartado. Confira o uso efetivo na revisão atual.',
        )
        focusValue = true
      }
    } catch (e) {
      if (
        e instanceof PlatformError &&
        ['ACTION_FORBIDDEN', 'FEATURE_DISABLED', 'NOT_FOUND', 'AUTH_REQUIRED'].includes(e.code)
      )
        lost()
      else setError(errorMessage(e))
    } finally {
      flushSync(() => setRefreshing(false))
      if (focusValue) input.current?.focus()
    }
  }
  function reviewUse() {
    if (used === null) {
      issue(
        amount.trim()
          ? 'Informe um valor não negativo com até duas casas decimais.'
          : 'Informe o uso efetivo, inclusive quando for zero.',
      )
      return
    }
    if (excess) {
      go('shortfall', 'Uso acima da autorização')
      return
    }
    if (nextBalance !== null && nextBalance < 0n) {
      issue(
        'O uso informado e o total já devolvido superam a autorização. Confira a devolução registrada.',
      )
      return
    }
    go(
      'confirm',
      used === '0'
        ? 'Confirmar uso zero?'
        : declared === auth
          ? 'Confirmar uso integral?'
          : 'Confirmar uso?',
    )
  }
  async function save(isReturn: boolean) {
    const total = nonnegativeCentsInput(returned)
    if (
      isReturn &&
      (total === null ||
        record.used_cents === null ||
        BigInt(total) > auth - BigInt(record.used_cents))
    ) {
      issue('Informe o total devolvido entre zero e a sobra autorizada.')
      return
    }
    if (isReturn && total === '0' && record.returned_cents === null && note.trim()) {
      issue('Informe o valor efetivamente devolvido antes de registrar uma observação.')
      return
    }
    const saved = await command.send(
      'allowances/' + record.id + '/settlements',
      {
        revision: record.revision,
        used_cents: isReturn ? record.used_cents : used,
        ...(isReturn && {
          returned_cents: total,
          ...(note.trim() && { return_note: note.trim() }),
        }),
      },
      'POST',
      (fields) => {
        if (!isReturn) go('use', 'Prestação de contas')
        if (fields.includes(isReturn ? 'returned_cents' : 'used_cents'))
          issue('Confira o valor e a cobertura da verba.')
      },
    )
    if (!saved) return
    if (isReturn && saved.revision === record.revision) {
      setRecord(saved)
      go(
        'receipt',
        saved.returned_cents === null
          ? 'Sem devolução registrada'
          : 'Total devolvido já registrado',
      )
      return
    }
    setRecord(saved)
    setAmount(brlInput(saved.used_cents!))
    go(
      isReturn ? 'returned' : 'receipt',
      isReturn
        ? 'Devolução registrada'
        : used === '0'
          ? 'Uso zero registrado'
          : declared === auth
            ? 'Uso integral registrado'
            : 'Uso registrado',
    )
  }
  function enterReturn() {
    setReturned(record.returned_cents === null ? '' : brlInput(record.returned_cents))
    setNote('')
    command.reset()
    go('return', 'Registrar devolução')
  }
  function enterUse() {
    command.reset()
    go('use', 'Prestação de contas')
  }
  const issuePanel = (error || command.issue || stale) && (
    <div role="alert" className="platform-notice error">
      <p id="settlement-error">
        {error || command.issue?.message || 'A cobertura mudou. Atualize antes de confirmar.'}
      </p>
      {stale && (
        <Button variant="outline" busy={refreshing} onClick={() => void refresh()}>
          Atualizar valores
        </Button>
      )}
    </div>
  )
  if (step === 'supplement' && canDecide)
    return allowance.data ? (
      <AllowanceDecision
        context={context}
        record={allowance.data}
        mode="supplement"
        change={() => go('shortfall', 'Uso acima da autorização')}
        saved={() => {
          // O avaliador pode ter lido outra revisão durante a autorização.
          setNeedsRefresh(true)
          go('use', 'Confirmar uso após complemento')
          void refresh('Confirmar uso após complemento')
        }}
        reload={() => {
          setNeedsRefresh(true)
          go('use', 'Prestação de contas')
        }}
      />
    ) : (
      <Loading error={allowance.error} retry={allowance.retry} />
    )
  if (step === 'receipt' || step === 'returned') {
    const pending = remaining !== null && remaining !== '0'
    return (
      <div className="settlement-task">
        <section className="platform-card">
          <h2>{step === 'returned' ? 'Prestação concluída' : 'Conferência'}</h2>
          <p>
            <span className={'platform-badge ' + (pending ? 'warning' : 'ok')}>
              {pending ? 'Devolução pendente' : 'Regularizada'}
            </span>
          </p>
          <Totals record={record} />
          <div className="platform-actions">
            {(pending || record.returned_cents !== null) && (
              <Button onClick={enterReturn}>
                {pending ? 'Registrar devolução' : 'Corrigir devolução'}
              </Button>
            )}
            <Button variant={pending ? 'outline' : 'default'} onClick={close}>
              Concluir
            </Button>
          </div>
        </section>
        <aside className="platform-card">
          <h2>{step === 'returned' ? 'Custo do projeto' : 'Fechamento'}</h2>
          <div className="platform-notice ok">
            <strong>Custo de {money(record.used_cents!)}</strong>
            <p>
              {step === 'returned'
                ? 'O registro da devolução mantém o custo pelo uso efetivo.'
                : 'A pendência de devolução não bloqueia o fechamento.'}
            </p>
          </div>
          <Button variant="outline" onClick={enterUse}>
            Corrigir uso
          </Button>
        </aside>
      </div>
    )
  }
  if (step === 'shortfall')
    return (
      <div className="settlement-task">
        <section className="platform-card">
          <h2>Conferir diferença</h2>
          <dl className="allowance-values allowance-static">
            <Value label="Autorizado">{money(record.authorized_cents)}</Value>
            <Value label="Uso informado">{money(used!)}</Value>
          </dl>
          <p className="auth-error">
            Faltam {money(excess.toString())} de autorização.{' '}
            {canDecide
              ? 'Confira o complemento antes de registrar.'
              : 'Solicite o complemento ao avaliador autorizado.'}
          </p>
          {issuePanel}
          <div className="platform-actions">
            {canDecide ? (
              <Button onClick={() => go('supplement', 'Autorizar complemento?')}>
                Revisar complemento
              </Button>
            ) : (
              <Button busy={refreshing} onClick={() => void refresh()}>
                Atualizar cobertura
              </Button>
            )}
            <Button variant="outline" onClick={enterUse}>
              Corrigir uso
            </Button>
          </div>
        </section>
        <aside className="platform-card">
          <h2>Prestação</h2>
          <p>
            <span className="platform-badge error">Registro bloqueado</span>
          </p>
          <p>O uso só pode ser confirmado depois de coberto pela autorização.</p>
        </aside>
      </div>
    )
  if (step === 'confirm')
    return (
      <div className="settlement-task">
        <section className="platform-card">
          <h2>Conferir prestação</h2>
          <Totals record={{ ...record, used_cents: used }} />
          {issuePanel}
          <div className="platform-actions">
            <Button
              busy={command.busy}
              disabled={stale || refreshing}
              onClick={() => void save(false)}
            >
              {used === '0'
                ? 'Registrar uso zero'
                : declared === auth
                  ? 'Registrar uso integral'
                  : 'Confirmar uso'}
            </Button>
            <Button variant="outline" disabled={busy} onClick={enterUse}>
              Cancelar
            </Button>
          </div>
        </section>
        <aside className="platform-card">
          <h2>Devolução</h2>
          <div className="platform-notice">
            <strong>Devolução fora do SGI</strong>
            <p>
              O Financeiro registra o ocorrido após a devolução externa. A pendência não impede o
              fechamento.
            </p>
          </div>
        </aside>
      </div>
    )
  const isReturn = step === 'return'
  return (
    <div className="settlement-task">
      <form
        className="platform-card"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && !stale) {
            if (isReturn) void save(true)
            else reviewUse()
          }
        }}
      >
        <h2>{isReturn ? 'Registro da devolução' : 'Valor utilizado'}</h2>
        {!isReturn && (
          <dl className="allowance-values allowance-static">
            <Value label={finalCents ? 'Autorização inicial' : 'Total autorizado'}>
              {money(finalCents ?? record.authorized_cents)}
            </Value>
            {finalCents && (
              <Value label="Complementos">{money((auth - BigInt(finalCents)).toString())}</Value>
            )}
            {record.used_cents !== null && (
              <Value label="Utilizado na revisão atual">{money(record.used_cents)}</Value>
            )}
          </dl>
        )}
        {refreshNotice && (
          <p role="status" id="settlement-refresh" className="platform-notice">
            {refreshNotice}
          </p>
        )}
        <label className="auth-field">
          {isReturn ? 'Valor devolvido (R$)' : 'Uso efetivo (R$)'}
          <input
            ref={input}
            inputMode="decimal"
            autoComplete="off"
            value={isReturn ? returned : amount}
            onChange={(e) => {
              if (isReturn) setReturned(e.target.value)
              else setAmount(e.target.value)
              setError('')
            }}
            disabled={busy}
            aria-invalid={!!error}
            aria-describedby={
              [
                isReturn && 'return-help',
                error && 'settlement-error',
                refreshNotice && 'settlement-refresh',
              ]
                .filter(Boolean)
                .join(' ') || undefined
            }
          />
        </label>
        {isReturn ? (
          <>
            <p id="return-help">
              Informe o total já devolvido fora do SGI, incluindo devoluções anteriores.
            </p>
            <dl className="allowance-values allowance-static">
              <Value label="Responsável">{actor}</Value>
              <Value label="Beneficiário">{record.employee_name}</Value>
            </dl>
            <label className="auth-field">
              Observação (opcional)
              <textarea
                rows={2}
                value={note}
                disabled={busy}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <div className="platform-notice warning">
              <strong>Ação de registro</strong>
              <p>
                O SGI não executa a transferência. O Financeiro é responsável pela devolução
                externa.
              </p>
            </div>
          </>
        ) : declared !== null && nextBalance !== null && nextBalance >= 0n ? (
          <div className="platform-notice">
            <strong>Saldo a devolver de {money(nextBalance.toString())}</strong>
            <p>Uso efetivo na competência da saída: {money(used!)}.</p>
          </div>
        ) : null}
        {issuePanel}
        <div className="platform-actions">
          <Button type="submit" busy={command.busy} disabled={stale || refreshing}>
            {isReturn ? 'Confirmar registro' : excess ? 'Conferir diferença' : 'Registrar uso'}
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => (isReturn ? go('receipt', 'Conferência da prestação') : close())}
          >
            Cancelar
          </Button>
        </div>
      </form>
      <aside className="platform-card">
        <h2>{isReturn ? 'Valor do rateio' : 'Outros valores'}</h2>
        {isReturn ? (
          <dl className="allowance-values allowance-static">
            <Value label="Uso efetivo">{money(record.used_cents!)}</Value>
            <Value label="Total autorizado">{money(record.authorized_cents)}</Value>
            <Value label="Devolução já registrada">
              {record.returned_cents === null ? 'Sem registro' : money(record.returned_cents)}
            </Value>
          </dl>
        ) : (
          <>
            <strong>Uso superior ao autorizado</strong>
            <p>Confira a diferença e a autorização do complemento antes de registrar.</p>
            <p>Uso integral e uso zero também precisam de prestação.</p>
          </>
        )}
      </aside>
    </div>
  )
}
