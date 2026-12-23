import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { formatInstant } from '@/lib/format'
import { z } from 'zod'
import { saoPauloTime } from './trip-time'
import { transportWrites, type TripDetail } from '@/lib/requests/transport'
import { dateLabel, transportLabels } from './model'
import { requestsRoot } from './routes'

export const tripStage = {
  common: 'Deslocamento e execução',
  transfer: 'Deslocamento',
  execution: 'Execução',
}
const statusLabels = { scheduled: 'Programada', in_progress: 'Em andamento', ended: 'Encerrada' }
const actions = {
  'trips.replace': 'Veículo substituído',
  'trips.finish': 'Data final informada',
  'trips.extend': 'Viagem prorrogada',
  'trips.usage': 'Quilômetros atualizados',
}

export function TripOverview({ data }: { data: TripDetail }) {
  const path = requestsRoot + '/' + data.id
  return (
    <div className="platform-grid trip-grid">
      <section className="platform-card">
        <h2>Transporte da viagem</h2>
        <dl className="platform-fields request-details">
          <div>
            <dt>Situação da viagem</dt>
            <dd>{statusLabels[data.status]}</dd>
          </div>
          <div>
            <dt>Previsão original de retorno</dt>
            <dd>{dateLabel(data.return_date)}</dd>
          </div>
          {data.effective_end && (
            <div>
              <dt>Último dia da viagem</dt>
              <dd>{dateLabel(data.effective_end)}</dd>
            </div>
          )}
          {data.assignments
            .filter((a) => !a.valid_until)
            .map((a) => (
              <div key={a.id}>
                <dt>{tripStage[a.stage]}</dt>
                <dd>{[transportLabels[a.transport], a.plate].filter(Boolean).join(' · ')}</dd>
              </div>
            ))}
        </dl>
        <div className="platform-actions">
          {data.can_review && data.status !== 'ended' && (
            <Button asChild variant="outline">
              <Link href={path + '/transport'}>Substituir veículo</Link>
            </Button>
          )}
          {data.can_use && data.assignments.some((a) => a.vehicle_id) && (
            <Button asChild variant="outline">
              <Link href={path + '/usage'}>Uso por projeto</Link>
            </Button>
          )}
          {data.can_review && (
            <Button asChild>
              <Link href={path + '/return-date'}>
                {data.effective_end ? 'Alterar retorno' : 'Informar data final'}
              </Link>
            </Button>
          )}
        </div>
      </section>
      <section className="platform-card">
        <h2>Histórico da viagem</h2>
        {data.assignments.map((a) => (
          <details key={a.id}>
            <summary>
              {tripStage[a.stage]} · {a.plate ?? transportLabels[a.transport]}
            </summary>
            <p>
              {a.actor_name} · {formatInstant(a.recorded_at)}
            </p>
            <p>
              {a.valid_until === a.valid_from
                ? 'Substituído antes da partida'
                : 'Desde ' +
                  formatInstant(a.valid_from) +
                  (a.valid_until ? ' até ' + formatInstant(a.valid_until) : '')}
            </p>
            {a.reason && <p>Motivo · {a.reason}</p>}
            {a.effective_at && <p>Instante da troca · {formatInstant(a.effective_at)}</p>}
            {a.vehicle_id && data.can_review && (
              <p>{a.reserved ? 'Veículo reservado' : 'Veículo liberado'}</p>
            )}
          </details>
        ))}
        {data.events.map((event) => (
          <p key={event.revision}>
            {actions[event.operation]} · {event.actor_name} · {formatInstant(event.at)} · Revisão{' '}
            {event.revision}
          </p>
        ))}
      </section>
    </div>
  )
}

export function TripReceipt({
  data,
  revision,
  mode,
  back,
}: {
  data: TripDetail
  revision: number
  mode: 'transport' | 'usage' | 'return-date'
  back: string
}) {
  const event = data.events.find((e) => e.revision === revision)
  const done = (
    <Button asChild>
      <Link href={back}>{mode === 'usage' ? 'Voltar à fila' : 'Ir para Logística'}</Link>
    </Button>
  )
  if (mode === 'usage') {
    const snapshot = transportWrites.usage.shape.entries.safeParse(
      event?.operation === 'trips.usage' ? event.changes.after : undefined,
    )
    if (!snapshot.success)
      return (
        <div className="request-form">
          <p>Quilometragem indisponível nesta revisão.</p>
          <div className="platform-actions">{done}</div>
        </div>
      )
    const lines = snapshot.data
    const total = lines.reduce(
      (sum, line) =>
        sum +
        BigInt(line.km.split('.')[0]!) * 1000n +
        BigInt((line.km.split('.')[1] ?? '').padEnd(3, '0')),
      0n,
    )
    return (
      <div className="request-form">
        <p>
          {(total / 1000n).toLocaleString('pt-BR')}
          {total % 1000n
            ? ',' + (total % 1000n).toString().padStart(3, '0').replace(/0+$/, '')
            : ''}{' '}
          km distribuídos · {lines.length} {lines.length === 1 ? 'projeto' : 'projetos'}
        </p>
        <div className="platform-actions">{done}</div>
      </div>
    )
  }
  const dates = z
    .object({ return_date: z.iso.date().nullable(), effective_end: z.iso.date() })
    .safeParse(
      event?.operation === 'trips.finish' || event?.operation === 'trips.extend'
        ? event.changes
        : undefined,
    )
  const moment = event && saoPauloTime(new Date(event.at))
  const status =
    dates.success && moment
      ? moment < data.departure_date + 'T' + data.departure_time
        ? 'scheduled'
        : moment.slice(0, 10) > dates.data.effective_end
          ? 'ended'
          : 'in_progress'
      : null
  const missing = 'Indisponível nesta revisão'
  const replacement = data.assignments.find((a) => a.id === event?.changes.assignment_id)
  const previous = data.assignments.find((a) => a.id === replacement?.replaces_id)
  const current = data.assignments.filter((a) => a.vehicle_id && !a.valid_until)
  return (
    <div className="request-form platform-grid trip-grid">
      <section className="platform-card">
        <h2>{mode === 'transport' ? 'Troca registrada' : 'Término registrado'}</h2>
        <dl className="platform-fields">
          {mode === 'transport' ? (
            <>
              <div>
                <dt>Veículo anterior</dt>
                <dd>
                  {previous?.plate ??
                    (previous ? transportLabels[previous.transport] : 'Não informado')}
                </dd>
              </div>
              <div>
                <dt>Novo veículo</dt>
                <dd>{replacement?.plate}</dd>
              </div>
              <div>
                <dt>Etapa</dt>
                <dd>{replacement && tripStage[replacement.stage]}</dd>
              </div>
              <div>
                <dt>Data e hora da troca</dt>
                <dd>{formatInstant(replacement?.effective_at ?? null)}</dd>
              </div>
            </>
          ) : (
            <>
              <div>
                <dt>Situação</dt>
                <dd>{status ? statusLabels[status] : missing}</dd>
              </div>
              <div>
                <dt>Retorno efetivo</dt>
                <dd>{dates.success ? dateLabel(dates.data.effective_end) : missing}</dd>
              </div>
              <div>
                <dt>Previsão original</dt>
                <dd>{dates.success ? dateLabel(dates.data.return_date) : missing}</dd>
              </div>
            </>
          )}
        </dl>
        {replacement?.reason && (
          <p className="platform-notice">
            <strong>Motivo da troca</strong>
            <br />
            {replacement.reason}
          </p>
        )}
        <div className="platform-actions">{done}</div>
      </section>
      <aside className="platform-card">
        <h2>Disponibilidade atual</h2>
        {(mode === 'transport' && previous ? [previous] : current)
          .filter((a) => a.vehicle_id)
          .map((a) => (
            <p key={a.id}>
              {a.plate} · {a.reserved ? 'Veículo reservado' : 'Veículo liberado'}
            </p>
          ))}
        <p>
          {mode === 'transport'
            ? 'O veículo é liberado quando não há outra atribuição atual ou futura.'
            : 'A competência da verba permanece a da saída.'}
        </p>
      </aside>
    </div>
  )
}
