'use client'
import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import {
  CommandFeedback,
  ReferenceField,
  reviewField,
  showInvalid,
  TextField,
} from '@/components/directory/fields'
import { usePlatformCommand } from '@/components/platform/data'
import {
  requestKind,
  requestResult,
  type RequestKind,
  type RequestDetail,
  type RequestResult,
} from '@/lib/requests/contracts'
import {
  AmountField,
  BinaryField,
  cities,
  MultiField,
  passengers,
  projects,
  ReviewFields,
  reviewErrors,
  SelectField,
  types,
} from './fields'
import {
  assignmentBody,
  changeKind,
  kindLabels,
  requestSteps,
  dateLabel,
  draftBody,
  draftErrors,
  draftFrom,
  money,
  signedCents,
  stageKeys,
  stageLabels,
  type Amounts,
  type Assignments,
  type Draft,
} from './model'
import { DocumentViewer } from '@/components/files/viewer'
import { ShipmentFields } from './shipment'
import { requestsRoot } from './routes'

export function TripSummary({
  d,
  context,
  senderName,
}: {
  d: Draft
  context?: string
  senderName?: string | null
}) {
  const [viewing, setViewing] = useState<{ file_id: string; name: string }>()
  const values: [string, string][] = [
    ['Origem', d.origin?.name ?? '—'],
    ['Destino', d.destination?.name ?? '—'],
    ['Data da ida', dateLabel(d.departure_date)],
    ['Horário de saída', d.departure_time],
    ['Previsão de retorno', dateLabel(d.return_date)],
    ['Projetos', d.projects.map((p) => p.name).join(', ') || 'Registro migrado sem projeto'],
  ]
  if (d.kind !== 'materials')
    values.push(
      ['Pessoas que vão viajar', d.team.map((p) => p.name).join(', ')],
      ...stageKeys(d.same_vehicle).map(
        (stage) =>
          [
            stageLabels[stage],
            d[(stage + '_type') as 'common_type' | 'transfer_type' | 'execution_type']?.name ?? '—',
          ] as [string, string],
      ),
      ['Mobilização no local', d.mobilized ? 'Sim' : 'Não'],
      ['Hospedagem', d.needs_lodging ? (d.lodging_type === 'hotel' ? 'Hotel' : 'Outra') : 'Não'],
      ['Verba para a viagem', d.needs_allowance ? 'Sim' : 'Não'],
      ...d.team
        .filter((p) => d.needs_allowance && signedCents(d.amounts[p.id] ?? ''))
        .map((p) => [p.name, money(signedCents(d.amounts[p.id])!)] as [string, string]),
    )
  if (d.kind !== 'people') {
    values.push(
      ['Necessidade de transporte', d.shipment.transport_need],
      ['Destinatário', d.shipment.recipient?.name ?? '—'],
      ['Remetente', d.shipment.sender?.name ?? senderName ?? 'Sua conta'],
      ...d.shipment.items.map((item): [string, string] => [
        item.description,
        'Quantidade · ' + item.quantity,
      ]),
    )
    if (d.shipment.shipment_notes) values.push(['Observações do envio', d.shipment.shipment_notes])
    if (!context && d.shipment.attachments.length)
      values.push(['Anexos do envio', d.shipment.attachments.map((f) => f.name).join(', ')])
    if (d.shipment.protocol_id) values.push(['Protocolo', d.shipment.protocol_id])
  }
  return (
    <>
      <dl className="platform-fields request-details">
        {values.map(([label, value], i) => (
          <div key={i}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {context && d.shipment.attachments.length > 0 && (
        <div>
          <h3>Anexos do envio</h3>
          <ul className="request-choices">
            {d.shipment.attachments.map((file) => (
              <li key={file.id}>
                <span>{file.name}</span>
                <Button
                  variant="outline"
                  aria-label={'Abrir ' + file.name}
                  onClick={() => setViewing({ file_id: file.id, name: file.name })}
                >
                  Abrir
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {context && viewing && (
        <DocumentViewer context={context} doc={viewing} close={() => setViewing(undefined)} />
      )}
    </>
  )
}

export function RequestWizard({
  context,
  unitName,
  senderName,
  onKindChange,
  initial,
  direct,
  step,
  onStep,
  onSaved,
}: {
  context: string
  unitName?: string | null
  senderName?: string | null
  onKindChange?: (kind: RequestKind) => void
  initial?: RequestDetail
  direct: boolean
  step: number
  onStep: (s: number) => void
  onSaved: (r: RequestResult) => void
}) {
  const [draft, setDraft] = useState(() => draftFrom(initial))
  const [compact, setCompact] = useState(() =>
    Boolean(
      initial?.legacy_without_project &&
      !initial.projects.length &&
      Object.keys(draftErrors(draft, 0)).every((field) => field === 'project_ids') &&
      !Object.keys(draftErrors(draft, 1)).length &&
      !Object.keys(draftErrors(draft, 2)).length,
    ),
  )
  const [localErrors, setErrors] = useState<Record<string, string>>({})
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})
  const errors = { ...localErrors, ...serverErrors }
  const [vehicles, setVehicles] = useState<Assignments>({})
  const [reviewed, setReviewed] = useState<Amounts>({})
  const cmd = usePlatformCommand(context, requestResult, true)
  const steps = requestSteps[draft.kind]
  const stages = stageKeys(draft.kind === 'materials' ? true : draft.same_vehicle)
  const lines = draft.team
    .filter((p) => draft.needs_allowance && signedCents(draft.amounts[p.id] ?? ''))
    .map((p) => ({ id: p.id, name: p.name, cents: signedCents(draft.amounts[p.id])! }))
  const amounts = Object.fromEntries(
    lines.map((line) => [line.id, reviewed[line.id] ?? draft.amounts[line.id] ?? '']),
  )
  function update<K extends keyof Draft>(k: K, v: Draft[K], field: string = k) {
    const next = { ...draft, [k]: v }
    setDraft(next)
    if (Object.hasOwn(localErrors, field)) {
      const message = draftErrors(next, step)[field]
      setErrors((current) => reviewField(current, field, message))
    }
  }
  function go(s: number) {
    setErrors({})
    setServerErrors({})
    onStep(s)
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const issues =
      step === 3 && direct
        ? reviewErrors(stages, vehicles, lines, amounts)
        : draftErrors(draft, step)
    if (Object.keys(issues).length) {
      showInvalid(form, issues, setErrors)
      return
    }
    if (step !== 3) {
      go(compact ? 3 : steps[steps.indexOf(step) + 1]!)
      return
    }
    const body = {
      ...draftBody(draft, direct),
      ...(initial && { revision: initial.revision }),
      ...(direct && {
        assignments: assignmentBody(stages, vehicles),
        reviewed_allowances: lines.map((line) => ({
          employee_id: line.id,
          reviewed_cents: signedCents(amounts[line.id]),
        })),
      }),
    }
    const result = await cmd.send(
      initial ? 'requests/' + initial.id + '/resubmissions' : 'requests',
      body,
      'POST',
      (names) => {
        const shipmentError = names[0]?.split('.')[0] === 'shipment'
        const normalized = names.map((n) => {
          const [prefix, field, index, item] = n.split('.')
          if (prefix !== 'shipment') return prefix ?? ''
          if (field === 'items' && index && item) return item + '-' + index
          return field ?? 'transport_need'
        })
        const first = normalized[0] ?? ''
        const group = shipmentError
          ? 4
          : [
                'origin',
                'destination',
                'departure_date',
                'departure_time',
                'return_date',
                'project_ids',
                'project_revisions',
              ].includes(first)
            ? 0
            : [
                  'employee_ids',
                  'same_vehicle',
                  'mobilized',
                  'common_type',
                  'transfer_type',
                  'execution_type',
                ].includes(first)
              ? 1
              : ['needs_lodging', 'lodging_type', 'needs_allowance', 'allowances'].includes(first)
                ? 2
                : 3
        if (!['project_revisions', 'project_ids'].includes(first)) setCompact(false)
        onStep(group)
        showInvalid(
          form,
          Object.fromEntries(
            normalized.map((n) => [
              n === 'project_revisions' ? 'project_ids' : n === 'allowances' ? 'beneficiaries' : n,
              'Confira esta seleção.',
            ]),
          ),
          setServerErrors,
        )
      },
    )
    if (result) onSaved(result)
  }
  return (
    <form className="request-form" noValidate onSubmit={submit} aria-busy={cmd.busy}>
      {initial && initial.state === 'returned' && step === 0 && (
        <div className="platform-notice warning">
          <strong>Motivo da devolução</strong>
          <p>{initial.events.filter((e) => e.event === 'returned').at(-1)?.reason}</p>
        </div>
      )}
      {initial?.legacy_without_project && !draft.projects.length && (
        <div className="platform-notice warning">
          <strong>Registro migrado sem projeto</strong>
          <p>Selecione ao menos um projeto para reenviar o pedido.</p>
        </div>
      )}
      {step === 0 && (
        <>
          {!compact && (
            <section className="platform-card">
              <h2>Trajeto</h2>
              <SelectField
                name="kind"
                label="Modalidade da solicitação"
                choices={kindLabels}
                value={draft.kind}
                onChange={(value) => {
                  const next = requestKind.safeParse(value)
                  if (!next.success || next.data === draft.kind) return
                  setDraft(changeKind(draft, next.data))
                  setVehicles({})
                  setReviewed({})
                  setErrors({})
                  setServerErrors({})
                  onKindChange?.(next.data)
                }}
              />
              <div className="request-pair">
                {(['origin', 'destination'] as const).map((k) => (
                  <ReferenceField
                    key={k}
                    context={context}
                    name={k}
                    label={
                      k === 'origin' ? 'Município de origem / UF' : 'Município de destino / UF'
                    }
                    path="municipalities"
                    purpose="request"
                    schema={cities}
                    selected={draft[k]}
                    onSelect={(v) => update(k, v)}
                    error={errors[k]}
                  />
                ))}
                <TextField
                  label="Data da ida"
                  type="date"
                  name="departure_date"
                  initial={draft.departure_date}
                  onChange={(v) => update('departure_date', v)}
                  error={errors.departure_date}
                  required
                />
                <TextField
                  label="Horário de saída"
                  type="time"
                  name="departure_time"
                  initial={draft.departure_time}
                  onChange={(v) => update('departure_time', v)}
                  error={errors.departure_time}
                  required
                />
                <TextField
                  label="Previsão de retorno · opcional"
                  type="date"
                  name="return_date"
                  initial={draft.return_date}
                  onChange={(v) => update('return_date', v)}
                  error={errors.return_date}
                />
                {(initial || unitName) && (
                  <TextField
                    label="Unidade do solicitante"
                    name="unit"
                    initial={initial?.unit_name ?? unitName}
                    readOnly
                  />
                )}
              </div>
            </section>
          )}
          <section className="platform-card">
            <h2>{compact ? 'Correção' : 'Projetos'}</h2>
            <MultiField
              context={context}
              label="Selecionar projeto"
              name="project_ids"
              path="projects"
              purpose="request"
              withRevision
              schema={projects}
              selected={draft.projects}
              update={(v) => update('projects', v, 'project_ids')}
              error={errors.project_ids}
            />
            {compact && (
              <>
                <p>Pedido original e histórico preservados.</p>
                <Button variant="outline" onClick={() => setCompact(false)}>
                  Editar outros dados da viagem
                </Button>
              </>
            )}
          </section>
        </>
      )}
      {step === 1 && (
        <>
          <section className="platform-card">
            <h2>Pessoas que vão viajar</h2>
            <MultiField
              context={context}
              name="employee_ids"
              label="Selecionar colaborador"
              path="employees"
              schema={passengers}
              selected={draft.team}
              update={(team) =>
                setDraft({
                  ...draft,
                  team,
                  amounts: Object.fromEntries(
                    Object.entries(draft.amounts).filter(([id]) => team.some((p) => p.id === id)),
                  ),
                })
              }
              error={errors.employee_ids}
            />
          </section>
          <section className="platform-card">
            <h2>Necessidade de veículo</h2>
            <BinaryField
              name="same_vehicle"
              label="O mesmo veículo será usado no translado e na execução?"
              value={draft.same_vehicle}
              onChange={(v) => update('same_vehicle', v)}
              error={errors.same_vehicle}
            />
            {stages.map((stage) => {
              const k = (stage + '_type') as 'common_type' | 'transfer_type' | 'execution_type'
              return (
                <ReferenceField
                  key={k}
                  context={context}
                  name={k}
                  label={'Tipo de veículo · ' + stageLabels[stage]}
                  purpose="request"
                  path="vehicle-catalogs"
                  kind="vehicle_type"
                  schema={types}
                  selected={draft[k]}
                  onSelect={(v) => update(k, v)}
                  error={errors[k]}
                />
              )
            })}
            <BinaryField
              name="mobilized"
              label="O veículo de execução precisa estar mobilizado?"
              value={draft.mobilized}
              onChange={(v) => update('mobilized', v)}
              error={errors.mobilized}
            />
          </section>
        </>
      )}
      {step === 2 && (
        <>
          <section className="platform-card">
            <h2>Hospedagem</h2>
            <BinaryField
              name="needs_lodging"
              label="A equipe precisa de hospedagem?"
              value={draft.needs_lodging}
              onChange={(v) => update('needs_lodging', v)}
              error={errors.needs_lodging}
            />
            {draft.needs_lodging && (
              <SelectField
                name="lodging_type"
                label="Tipo de hospedagem"
                value={draft.lodging_type}
                choices={{ hotel: 'Hotel', other: 'Outra' }}
                onChange={(v) => update('lodging_type', v as Draft['lodging_type'])}
                error={errors.lodging_type}
              />
            )}
          </section>
          <section className="platform-card">
            <h2>Verba para a viagem</h2>
            <BinaryField
              name="needs_allowance"
              label="Solicitar verba?"
              value={draft.needs_allowance}
              onChange={(v) => update('needs_allowance', v)}
              error={errors.needs_allowance}
            />
            {draft.needs_allowance && (
              <fieldset className="request-beneficiaries">
                <legend>Beneficiários</legend>
                {draft.team.map((p) => (
                  <div className="request-review-line" key={p.id}>
                    <label className="request-check">
                      <input
                        type="checkbox"
                        name="beneficiaries"
                        checked={p.id in draft.amounts}
                        aria-invalid={!!errors.beneficiaries}
                        aria-describedby={errors.beneficiaries ? 'beneficiary-error' : undefined}
                        onChange={(e) => {
                          const next = { ...draft.amounts }
                          if (e.target.checked) next[p.id] = ''
                          else delete next[p.id]
                          update('amounts', next, 'beneficiaries')
                        }}
                      />
                      {p.name}
                    </label>
                    {p.id in draft.amounts && (
                      <AmountField
                        label={'Verba de ' + p.name + ' (R$)'}
                        name={'amount-' + p.id}
                        value={draft.amounts[p.id] ?? ''}
                        onChange={(v) =>
                          update('amounts', { ...draft.amounts, [p.id]: v }, 'amount-' + p.id)
                        }
                        error={errors['amount-' + p.id]}
                      />
                    )}
                  </div>
                ))}
                {errors.beneficiaries && (
                  <p className="auth-error" id="beneficiary-error">
                    {errors.beneficiaries}
                  </p>
                )}
              </fieldset>
            )}
          </section>
        </>
      )}
      {step === 4 && (
        <ShipmentFields
          context={context}
          direct={direct}
          senderName={senderName}
          shipment={draft.shipment}
          errors={errors}
          update={(shipment) => {
            setDraft({ ...draft, shipment })
            setServerErrors({})
            setErrors((current) => {
              const next = draftErrors({ ...draft, shipment }, 4)
              return Object.fromEntries(
                Object.keys(current)
                  .filter((key) => next[key])
                  .map((key) => [key, next[key]!]),
              )
            })
          }}
        />
      )}
      {step === 3 && (
        <>
          <section className="platform-card">
            <h2>{initial ? 'Dados revisados' : 'Resumo da viagem'}</h2>
            <TripSummary d={draft} senderName={senderName} />
            <label className="auth-field">
              Observações · opcional
              <textarea value={draft.notes} onChange={(e) => update('notes', e.target.value)} />
            </label>
          </section>
          {direct && (
            <ReviewFields
              context={context}
              stages={stages}
              selected={vehicles}
              onChoose={(stage, v) => setVehicles({ ...vehicles, [stage]: v })}
              lines={lines}
              amounts={amounts}
              onAmount={(id, v) => setReviewed({ ...reviewed, [id]: v })}
              errors={errors}
            />
          )}
        </>
      )}
      <CommandFeedback issue={cmd.issue} reopenLabel="Recarregar solicitação" />
      <div className="platform-actions">
        {step > 0 ? (
          <Button
            variant="outline"
            disabled={cmd.busy}
            onClick={() => go(compact ? 0 : steps[steps.indexOf(step) - 1]!)}
          >
            Voltar
          </Button>
        ) : (
          <Button variant="outline" asChild>
            <Link href={initial ? requestsRoot + '/' + initial.id : '/workspace'}>Voltar</Link>
          </Button>
        )}
        <Button busy={cmd.busy} type="submit">
          {step !== 3
            ? 'Continuar'
            : initial
              ? 'Reenviar à matriz'
              : direct
                ? 'Criar logística aprovada'
                : 'Enviar para revisão'}
        </Button>
      </div>
    </form>
  )
}
