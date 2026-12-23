'use client'
import { useEffect, useRef, useState, type ReactNode, type FormEvent } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { keepDialogFocus } from '@/components/ui/dialog-focus'
import { getListPosition } from '@/lib/list-navigation'
import { listReturnHref } from '@/components/ui/list-navigation'
import { requestResult, type RequestDetail, type RequestResult } from '@/lib/requests/contracts'
import { usePlatformCommand } from '@/components/platform/data'
import { CommandFeedback, showInvalid } from '@/components/directory/fields'
import { formatInstant } from '@/lib/format'
import { ReviewFields, reviewErrors } from './fields'
import {
  assignmentBody,
  brlInput,
  draftFrom,
  eventLabels,
  financeLabels,
  logisticsLabels,
  money,
  signedCents,
  stageKeys,
  kindLabels,
  stageLabels,
  transportLabels,
  type Amounts,
  type Assignments,
} from './model'
import { TripSummary } from './wizard'
import { requestsRoot } from './routes'

function ReasonDialog({
  decision,
  close,
  busy,
  submit,
  issue,
}: {
  decision: 'return' | 'reject'
  close: () => void
  busy: boolean
  submit: (reason: string) => void
  issue?: { message: string; code?: string }
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [reason, setReason] = useState(''),
    [error, setError] = useState('')
  const reject = decision === 'reject'
  useEffect(() => {
    const target = document.activeElement
    const node = dialog.current!
    node.showModal()
    node.querySelector('button')?.focus()
    return () => {
      node.close()
      if (target instanceof HTMLElement) target.focus()
    }
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby="reason-title"
      className="directory-dialog request-dialog"
      onKeyDown={keepDialogFocus}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          if (!reason.trim()) {
            setError('Informe o motivo.')
            dialog.current?.querySelector('textarea')?.focus()
            return
          }
          submit(reason.trim())
        }}
      >
        <h2 id="reason-title">{reject ? 'Reprovar solicitação' : 'Devolver para correção'}</h2>
        <p>
          {reject
            ? 'O pedido será encerrado e o solicitante receberá a decisão por e-mail.'
            : 'O solicitante receberá o motivo e poderá corrigir e reenviar o pedido.'}
        </p>
        <label className="auth-field">
          Motivo
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            aria-invalid={!!error}
            aria-describedby={error ? 'reason-error' : undefined}
          />
        </label>
        {error && (
          <p className="auth-error" id="reason-error">
            {error}
          </p>
        )}
        <CommandFeedback issue={issue} reopenLabel="Recarregar solicitação" />
        <div className="platform-actions">
          <Button variant="outline" disabled={busy} onClick={close}>
            Cancelar
          </Button>
          <Button type="submit" busy={busy} variant={reject ? 'destructive' : 'default'}>
            {reject ? 'Confirmar reprovação' : 'Confirmar devolução'}
          </Button>
        </div>
      </form>
    </dialog>
  )
}
function Decision({
  d,
  context,
  onSaved,
}: {
  d: RequestDetail
  context: string
  onSaved: (r: RequestResult) => void
}) {
  const cmd = usePlatformCommand(context, requestResult, true)
  const [reason, setReason] = useState<'return' | 'reject' | null>(null),
    [vehicles, setVehicles] = useState<Assignments>({}),
    [amounts, setAmounts] = useState<Amounts>(() =>
      Object.fromEntries(
        d.allowances.map((a) => [a.id, brlInput(a.reviewed_cents ?? a.requested_cents)]),
      ),
    ),
    [errors, setErrors] = useState<Record<string, string>>({})
  const stages = stageKeys(d.kind === 'materials' ? true : d.same_vehicle)
  const lines = d.allowances.map((a) => ({
    id: a.id,
    name: d.participants.find((p) => p.employee_id === a.employee_id)?.label ?? 'Beneficiário',
    cents: a.requested_cents,
  }))
  async function send(body: object) {
    const r = await cmd.send('requests/' + d.id + '/decisions', { revision: d.revision, ...body })
    if (r) onSaved(r)
  }
  function approve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const invalid = reviewErrors(stages, vehicles, lines, amounts)
    if (Object.keys(invalid).length) {
      showInvalid(event.currentTarget, invalid, setErrors)
      return
    }
    void send({
      decision: 'approve',
      assignments: assignmentBody(stages, vehicles),
      reviewed_allowances: lines.map((l) => ({
        allowance_id: l.id,
        reviewed_cents: signedCents(amounts[l.id]),
      })),
    })
  }
  return (
    <>
      <form className="request-form" onSubmit={approve} noValidate>
        <ReviewFields
          {...{ context, stages, lines, amounts, errors }}
          selected={vehicles}
          onChoose={(s, v) => setVehicles({ ...vehicles, [s]: v })}
          onAmount={(id, v) => setAmounts({ ...amounts, [id]: v })}
        />
        {!reason && <CommandFeedback issue={cmd.issue} reopenLabel="Recarregar solicitação" />}
        <div className="platform-actions">
          <Button type="submit" busy={cmd.busy}>
            Aprovar logística
          </Button>
          <Button
            variant="outline"
            disabled={cmd.busy}
            onClick={() => {
              cmd.reset()
              setReason('return')
            }}
          >
            Devolver
          </Button>
          <Button
            variant="destructive"
            disabled={cmd.busy}
            onClick={() => {
              cmd.reset()
              setReason('reject')
            }}
          >
            Reprovar
          </Button>
        </div>
      </form>
      {reason && (
        <ReasonDialog
          decision={reason}
          busy={cmd.busy}
          issue={cmd.issue}
          close={() => setReason(null)}
          submit={(text) => void send({ decision: reason, reason: text })}
        />
      )}
    </>
  )
}

export function RequestDetails({
  d,
  context,
  review,
  transportOverview,
  onSaved,
}: {
  d: RequestDetail
  context: string
  review: boolean
  transportOverview?: ReactNode
  onSaved: (r: RequestResult) => void
}) {
  const view = new URLSearchParams(window.location.search).get('view')
  const backToQueue = review && (!view || !!getListPosition(view, context, requestsRoot + '/queue'))
  return (
    <div className="request-form">
      {transportOverview}
      <section className="platform-card">
        <h2>Solicitação</h2>
        <dl className="platform-fields request-details">
          <div>
            <dt>Solicitante</dt>
            <dd>
              {d.requester_name} · {d.unit_name}
            </dd>
          </div>
          <div>
            <dt>Modalidade</dt>
            <dd>{kindLabels[d.kind ?? 'people']}</dd>
          </div>
          <div>
            <dt>Status da logística</dt>
            <dd>{logisticsLabels[d.state]}</dd>
          </div>
          <div>
            <dt>Status da verba</dt>
            <dd>{financeLabels[d.finance_state]}</dd>
          </div>
          {d.creation_mode === 'direct' && (
            <div>
              <dt>Criado pelo Gestor Geral</dt>
              <dd>{d.created_by_name}</dd>
            </div>
          )}
        </dl>
      </section>
      <section className="platform-card">
        <h2>Dados da viagem</h2>
        <TripSummary context={context} d={draftFrom(d)} />
        {d.notes && <p>Observações · {d.notes}</p>}
      </section>
      {!transportOverview && d.assignments.length > 0 && (
        <section className="platform-card">
          <h2>Transporte definido pelo gestor</h2>
          {d.assignments.map((a) => (
            <p key={a.stage}>
              {[stageLabels[a.stage], transportLabels[a.transport], a.plate, a.make, a.model]
                .filter(Boolean)
                .join(' · ')}
            </p>
          ))}
        </section>
      )}
      {d.state === 'approved' && d.allowances.length > 0 && (
        <section className="platform-card">
          <h2>Revisão da Logística</h2>
          {d.allowances.map((a) => (
            <p key={a.id}>
              {d.participants.find((p) => p.employee_id === a.employee_id)?.label} · Solicitado{' '}
              {money(a.requested_cents)} · Revisado{' '}
              {a.reviewed_cents ? money(a.reviewed_cents) : 'A definir'}
              {a.finance_state === 'rejected' && ' · Verba reprovada'}
              {(a.finance_state === 'approved' || a.finance_state === 'adjusted') &&
                a.final_cents &&
                ' · ' +
                  (a.finance_state === 'approved' ? 'Aprovada' : 'Ajustada') +
                  ' · Autorização inicial ' +
                  money(a.final_cents)}
              {a.settlement_state === 'pending' && ' · Prestação pendente'}
              {a.settlement_state === 'recorded' && ' · Prestação registrada'}
              {a.finance_state === 'awaiting_finance' && ' · Aguardando Financeiro'}
            </p>
          ))}
        </section>
      )}
      <section className="platform-card">
        <h2>Histórico</h2>
        {d.events.map((e) => (
          <details key={e.revision}>
            <summary>
              {eventLabels[e.event]} · Revisão {e.revision}
            </summary>
            <p>
              {e.actor_name} · {formatInstant(e.at)}
            </p>
            {e.reason && <p>Motivo · {e.reason}</p>}
            <TripSummary context={context} d={draftFrom(e.snapshot)} />
            {e.snapshot.assignments.map((a) => (
              <p key={a.stage}>
                {[stageLabels[a.stage], transportLabels[a.transport], a.plate]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ))}
            {e.snapshot.notes && <p>Observações · {e.snapshot.notes}</p>}
          </details>
        ))}
      </section>
      {d.state === 'returned' && (
        <div className="platform-notice warning">
          <strong>Motivo da devolução</strong>
          <p>{d.events.filter((e) => e.event === 'returned').at(-1)?.reason}</p>
          {d.can_correct && (
            <Button asChild>
              <Link href={requestsRoot + '/' + d.id + '/correct'}>Corrigir e reenviar</Link>
            </Button>
          )}
        </div>
      )}
      {review && d.can_review && d.state === 'pending' && <Decision {...{ context, d, onSaved }} />}
      <div className="platform-actions">
        <Button asChild variant="outline">
          <Link href={listReturnHref(requestsRoot + (backToQueue ? '/queue' : ''), d.id)}>
            {backToQueue ? 'Voltar à fila' : 'Voltar aos pedidos'}
          </Link>
        </Button>
      </div>
    </div>
  )
}
