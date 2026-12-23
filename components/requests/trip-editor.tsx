'use client'
import { useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import {
  CommandFeedback,
  ReferenceField,
  reviewField,
  showInvalid,
} from '@/components/directory/fields'
import { ConfirmDialog } from '@/components/permissions/common'
import { usePlatformCommand } from '@/components/platform/data'
import type { UnitOption } from '@/lib/directory/contracts'
import { requestResult } from '@/lib/requests/contracts'
import { transportWrites, type TripDetail } from '@/lib/requests/transport'
import { formatBusinessDate } from '@/lib/format'
import { AmountField, SelectField, vehicles } from './fields'
import { dateLabel, transportLabels } from './model'
import type { TripMode } from './routes'
import { tripStage } from './trip-overview'
import { saoPauloTime, tripInstant, vehiclesOnDay } from './trip-time'

function projectLabel(project?: TripDetail['projects'][number]) {
  return project
    ? [project.code, project.name, project.client_name ?? 'Interno'].join(' · ')
    : 'Projeto indisponível'
}

interface EditorProps {
  mode: TripMode
  data: TripDetail
  context: string
  back: string
  onTitle: (title: string) => void
  onRefresh: (revision: number) => void
  retry: () => void
}

interface FormProps {
  data: TripDetail
  busy: boolean
  feedback: ReactNode
  cancel: ReactNode
  send: (path: string, body: object, message: string, method?: 'POST' | 'PUT') => void
}

function DateField({
  name,
  label,
  value,
  onChange,
  error,
  type = 'date',
}: {
  name: string
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  type?: 'date' | 'datetime-local'
}) {
  return (
    <div className="auth-field">
      <label htmlFor={name}>{label}</label>
      <input
        id={name}
        name={name}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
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

export function TripEditor({ data, mode, context, back, onTitle, onRefresh, retry }: EditorProps) {
  const command = usePlatformCommand(context, requestResult, true)
  const [revision, setRevision] = useState(data.revision)
  const [checking, setChecking] = useState(false)
  const allowed = mode === 'usage' ? data.can_use : data.can_review
  if (!allowed || (mode === 'transport' && data.status === 'ended'))
    return (
      <p role="alert" className="platform-notice warning">
        Esta operação não está disponível para a viagem.
      </p>
    )
  const busy = command.busy || checking
  const feedback = (
    <>
      <CommandFeedback
        issue={command.issue}
        reopenLabel="Conferir revisão atual"
        onReopen={() => {
          setChecking(true)
          retry()
        }}
      />
      {checking && (
        <div className="platform-notice warning" role="status">
          <p>
            Revisão atual {data.revision} · Último dia {dateLabel(data.effective_end)}.
          </p>
          {data.assignments
            .filter((a) => !a.valid_until)
            .map((a) => (
              <p key={a.id}>
                {tripStage[a.stage]} · {a.plate ?? transportLabels[a.transport]}
              </p>
            ))}
          {mode === 'usage' &&
            data.usage.map((row) => (
              <p key={[row.day, row.vehicle_id, row.project_id].join('/')}>
                {dateLabel(row.day)} ·{' '}
                {data.assignments.find((a) => a.vehicle_id === row.vehicle_id)?.plate} ·{' '}
                {projectLabel(data.projects.find((p) => p.id === row.project_id))} ·{' '}
                {row.km.replace('.', ',')} km
              </p>
            ))}
          <Button
            variant="outline"
            disabled={data.revision === revision && command.issue?.code === 'STALE_REVISION'}
            onClick={() => {
              setRevision(data.revision)
              setChecking(false)
              command.reset()
            }}
          >
            Rever meu preenchimento
          </Button>
        </div>
      )}
    </>
  )
  const cancel = (
    <Button asChild variant="outline">
      <Link href={back}>Cancelar</Link>
    </Button>
  )
  async function send(path: string, body: object, message: string, method: 'POST' | 'PUT' = 'PUT') {
    const result = await command.send(
      'requests/' + data.id + '/' + path,
      { revision, ...body },
      method,
    )
    if (result) {
      onTitle(message)
      onRefresh(result.revision)
    }
  }
  const shared = { data, busy, feedback, cancel, send }
  if (mode === 'usage') return <UsageEditor {...shared} />
  if (mode === 'return-date') return <ReturnEditor {...shared} onTitle={onTitle} />
  return <ReplacementEditor {...shared} context={context} />
}

function ReplacementEditor({
  data,
  busy,
  feedback,
  cancel,
  send,
  context,
}: FormProps & { context: string }) {
  const assignments = data.assignments.filter((a) => !a.valid_until)
  const [selection, setSelection] = useState(assignments.length === 1 ? assignments[0]!.id : '')
  const [vehicle, setVehicle] = useState<UnitOption | null>(null)
  const [local, setLocal] = useState(''),
    [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const stage = assignments.find((a) => a.id === selection)
  const choices = Object.fromEntries(assignments.map((a) => [a.id, tripStage[a.stage]]))
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const issues: Record<string, string> = {}
    if (!stage) issues.assignment_id = 'Selecione a etapa da troca.'
    if (!vehicle || vehicle.id === stage?.vehicle_id)
      issues.vehicle_id = 'Selecione outro veículo da frota.'
    const instant = tripInstant(local)
    if (!instant) issues.effective_at = 'Informe data e hora válidas de São Paulo.'
    else if (Date.parse(instant) > Date.now())
      issues.effective_at = 'O instante da troca não pode estar no futuro.'
    if (!reason.trim()) issues.reason = 'Informe o motivo da troca.'
    if (Object.keys(issues).length) return showInvalid(e.currentTarget, issues, setErrors)
    send(
      'transport-replacements',
      {
        assignment_id: selection,
        vehicle_id: vehicle!.id,
        effective_at: instant,
        reason: reason.trim(),
      },
      'Veículo substituído',
      'POST',
    )
  }
  return (
    <div className="platform-grid request-form trip-grid">
      <form className="platform-card" noValidate onSubmit={submit}>
        <h2>Registrar a troca</h2>
        <SelectField
          name="assignment_id"
          label="Etapa"
          value={selection}
          choices={choices}
          onChange={setSelection}
          error={errors.assignment_id}
        />
        <div className="auth-field">
          <label htmlFor="previous-vehicle">Veículo anterior</label>
          <input
            id="previous-vehicle"
            value={stage ? (stage.plate ?? transportLabels[stage.transport]) : ''}
            readOnly
          />
        </div>
        <ReferenceField
          context={context}
          label="Novo veículo"
          name="vehicle_id"
          path="vehicles"
          purpose="transport"
          schema={vehicles}
          selected={vehicle}
          onSelect={setVehicle}
          error={errors.vehicle_id}
        />
        <DateField
          name="effective_at"
          label="Data e hora da troca (São Paulo)"
          value={local}
          onChange={setLocal}
          type="datetime-local"
          error={errors.effective_at}
        />
        <div className="auth-field">
          <label htmlFor="reason">Motivo obrigatório</label>
          <textarea
            name="reason"
            id="reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={!!errors.reason}
            aria-describedby={errors.reason ? 'reason-error' : undefined}
          />
          {errors.reason && (
            <p className="auth-error" id="reason-error">
              {errors.reason}
            </p>
          )}
        </div>
        {feedback}
        <div className="platform-actions">
          <Button type="submit" busy={busy}>
            Confirmar troca
          </Button>
          {cancel}
        </div>
      </form>
      <aside className="platform-card">
        <h2>Etapa afetada</h2>
        <div className="platform-notice warning">
          <strong>{stage ? tripStage[stage.stage] : 'Selecione a etapa'}</strong>
          <p>Registre os km de cada veículo separadamente.</p>
        </div>
        <p>A aprovação e as decisões de verba serão preservadas.</p>
      </aside>
    </div>
  )
}

interface UsageSelection {
  day: string
  vehicle: string
}

function kmError(km: string) {
  if (km && !transportWrites.usage.shape.entries.element.shape.km.safeParse(km).success)
    return 'Informe km não negativos com até três casas decimais.'
}

function UsageEditor({ data, busy, feedback, cancel, send }: FormProps) {
  const today = saoPauloTime(new Date()).slice(0, 10)
  const initialDay =
    today < data.departure_date
      ? data.departure_date
      : data.effective_end && today > data.effective_end
        ? data.effective_end
        : today
  const [day, setDay] = useState(initialDay)
  const options = day > today ? {} : vehiclesOnDay(data, day, new Date())
  const [selected, setSelected] = useState('')
  const vehicle = Object.hasOwn(options, selected)
    ? selected
    : !selected && Object.keys(options).length === 1
      ? Object.keys(options)[0]!
      : ''
  const [pending, setPending] = useState<UsageSelection | null>(null)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const usage = new Map(
    data.usage
      .filter((u) => u.day === day && u.vehicle_id === vehicle)
      .map((u) => [u.project_id, u.km.replace('.', ',')]),
  )
  const value = (id: string) => draft[id] ?? usage.get(id) ?? ''
  function select(next: UsageSelection) {
    setDay(next.day)
    setSelected(next.vehicle)
    setDraft({})
    setErrors({})
    setPending(null)
  }
  function requestSelection(next: UsageSelection) {
    if (busy || pending) return
    if (Object.keys(draft).length) {
      setPending(next)
    } else select(next)
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || pending) return
    const issues: Record<string, string> = {}
    if (!day || day < data.departure_date || (data.effective_end && day > data.effective_end))
      issues.day = 'Informe um dia da viagem.'
    if (!vehicle) issues.vehicle_id = 'Selecione um veículo atribuído neste dia.'
    const entries = data.projects.flatMap((p) => {
      const km = value(p.id).trim().replace(',', '.')
      if (!km) return []
      const error = kmError(km)
      if (error) issues['km-' + p.id] = error
      return [{ project_id: p.id, km }]
    })
    if (Object.keys(issues).length) return showInvalid(e.currentTarget, issues, setErrors)
    send('usage/' + day + '/' + vehicle, { entries }, 'Quilômetros registrados')
  }
  return (
    <form className="request-form trip-form" onSubmit={submit} noValidate>
      <fieldset disabled={busy} className="platform-card min-w-0">
        <legend className="sr-only">Quilometragem</legend>
        <h2>Quilometragem</h2>
        <div className="request-pair">
          <DateField
            label="Dia de uso"
            name="day"
            value={day}
            onChange={(v) => requestSelection({ day: v, vehicle: '' })}
            error={errors.day}
          />
          <SelectField
            label="Veículo atribuído"
            name="vehicle_id"
            value={vehicle}
            choices={options}
            onChange={(v) => requestSelection({ day, vehicle: v })}
            error={errors.vehicle_id}
          />
        </div>
        {vehicle ? (
          <div className="request-pair">
            {data.projects.map((p) => (
              <AmountField
                key={p.id}
                name={'km-' + p.id}
                label={projectLabel(p) + ' (km)'}
                value={value(p.id)}
                onChange={(v) => {
                  setSelected(vehicle)
                  const next = { ...draft, [p.id]: v }
                  if (v === (usage.get(p.id) ?? '')) delete next[p.id]
                  setDraft(next)
                  const error = kmError(v.trim().replace(',', '.'))
                  setErrors((current) => reviewField(current, 'km-' + p.id, error))
                }}
                error={errors['km-' + p.id]}
              />
            ))}
          </div>
        ) : (
          <p>
            {Object.keys(options).length
              ? 'Selecione o veículo para conferir os quilômetros.'
              : 'Nenhum veículo atribuído neste dia.'}
          </p>
        )}
      </fieldset>
      {pending && (
        <ConfirmDialog
          title="Descartar alterações de quilometragem?"
          label="Descartar alterações"
          busy={busy}
          onCancel={() => setPending(null)}
          onConfirm={() => select(pending)}
        >
          As alterações em {dateLabel(day)} para {options[vehicle] ?? 'o veículo anterior'} serão
          descartadas.
        </ConfirmDialog>
      )}
      <aside className="platform-notice">
        <strong>Odômetro independente</strong>
        <p>Os quilômetros por projeto não alteram a leitura manual do veículo.</p>
      </aside>
      {feedback}
      <div className="platform-actions">
        <Button type="submit" busy={busy} disabled={!vehicle}>
          Salvar quilômetros
        </Button>
        {cancel}
      </div>
    </form>
  )
}

function ReturnEditor({
  data,
  busy,
  feedback,
  cancel,
  send,
  onTitle,
}: FormProps & { onTitle: (v: string) => void }) {
  const [day, setDay] = useState(''),
    [confirm, setConfirm] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const extension = !!data.effective_end && day > data.effective_end
  const action = extension ? 'prorrogação' : 'antecipação'
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const issues: Record<string, string> = {}
    if (!day || day < data.departure_date)
      issues.return_day =
        'Use ' + dateLabel(data.departure_date) + ' ou uma data posterior à saída.'
    else if (day === data.effective_end)
      issues.return_day = 'Informe um dia diferente do fim atual.'
    else if (!extension && data.status === 'scheduled')
      issues.return_day = 'A viagem precisa ter começado para antecipar o retorno.'
    if (Object.keys(issues).length) return showInvalid(e.currentTarget, issues, setErrors)
    if (data.effective_end && !confirm) {
      setConfirm(true)
      onTitle(extension ? 'Prorrogar viagem?' : 'Antecipar retorno?')
      return
    }
    send(
      extension ? 'extension' : 'final-date',
      extension ? { extended_until: day } : { final_date: day },
      extension
        ? 'Viagem prorrogada'
        : data.effective_end
          ? 'Retorno antecipado'
          : 'Data final registrada',
    )
  }
  const change = () => {
    setConfirm(false)
    setErrors({})
    onTitle('Alterar retorno')
  }
  return (
    <div className="platform-grid request-form trip-grid">
      <form className="platform-card" onSubmit={submit} noValidate>
        <h2>{confirm ? 'Novo prazo' : 'Término da viagem'}</h2>
        <dl className="platform-fields">
          <div>
            <dt>Saída</dt>
            <dd>
              {formatBusinessDate(data.departure_date)} · {data.departure_time}
            </dd>
          </div>
          <div>
            <dt>Retorno previsto</dt>
            <dd>{data.return_date ? formatBusinessDate(data.return_date) : 'Sem previsão'}</dd>
          </div>
          {data.effective_end && (
            <div>
              <dt>Fim anterior</dt>
              <dd>{formatBusinessDate(data.effective_end)}</dd>
            </div>
          )}
          {confirm && (
            <div>
              <dt>Novo fim</dt>
              <dd>{formatBusinessDate(day)}</dd>
            </div>
          )}
        </dl>
        {!confirm && (
          <DateField
            name="return_day"
            label="Data final"
            value={day}
            onChange={(v) => {
              setDay(v)
              setErrors({})
            }}
            error={errors.return_day}
          />
        )}
        {feedback}
        <div className="platform-actions">
          <Button type="submit" busy={busy}>
            {confirm
              ? 'Confirmar ' + action
              : data.effective_end
                ? 'Revisar alteração'
                : 'Confirmar data'}
          </Button>
          {confirm ? (
            <Button variant="outline" onClick={change}>
              Cancelar
            </Button>
          ) : (
            cancel
          )}
        </div>
      </form>
      <aside className="platform-card">
        <h2>{confirm ? 'Veículo' : 'Competência da saída'}</h2>
        <p>
          {confirm
            ? extension
              ? 'A atribuição continua em vigor durante a prorrogação.'
              : 'O SGI verifica as demais atribuições antes de liberar o veículo.'
            : 'A verba permanece na competência de ' +
              data.departure_date.slice(5, 7) +
              '/' +
              data.departure_date.slice(0, 4) +
              '.'}
        </p>
      </aside>
    </div>
  )
}
