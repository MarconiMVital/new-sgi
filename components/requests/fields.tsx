import type { z } from 'zod'
import { ReferenceField } from '@/components/directory/fields'
import { Button } from '@/components/ui/button'
import { passengerOption, type UnitOption } from '@/lib/directory/contracts'
import { vehicleOption } from '@/lib/catalogs/contracts'
import { transportOption } from '@/lib/fleet/contracts'
import { requestProjectOption } from '@/lib/requests/contracts'
import { city } from '@/lib/platform/contracts'
import {
  money,
  projectName,
  signedCents,
  stageLabels,
  type Amounts,
  type Assignments,
  type AssignmentChoice,
  transportLabels,
  type Stage,
} from './model'

export const cities = city.transform((c) => ({ id: c.code, name: c.name + ' / ' + c.uf })).array()
export const types = vehicleOption.transform((v) => ({ id: v.code, name: v.label })).array()
export const passengers = passengerOption
  .transform((p) => ({ id: p.employee_id, name: p.label }))
  .array()
export const projects = requestProjectOption
  .transform((p) => ({ id: p.id, name: projectName(p), revision: p.revision }))
  .array()
export const vehicles = transportOption
  .transform((v) => ({ id: v.id, name: [v.plate, v.make, v.model].filter(Boolean).join(' · ') }))
  .array()

export function MultiField<T extends UnitOption>({
  context,
  name,
  label,
  path,
  schema,
  selected,
  update,
  error,
  purpose,
  withRevision,
}: {
  context: string
  name: string
  label: string
  path: string
  schema: z.ZodType<T[]>
  selected: T[]
  update: (v: T[]) => void
  error?: string
  purpose?: string
  withRevision?: boolean
}) {
  return (
    <>
      <ReferenceField
        {...{ context, name, label, path, schema, purpose, error, withRevision }}
        required={false}
        selected={null}
        onSelect={(v) => {
          if (!v) return
          update(
            selected.some((item) => item.id === v.id)
              ? selected.map((item) => (item.id === v.id ? v : item))
              : [...selected, v],
          )
        }}
      />
      {selected.length > 0 && (
        <ul className="request-choices">
          {selected.map((item) => (
            <li key={item.id}>
              <span>{item.name}</span>
              <Button
                variant="ghost"
                aria-label={'Remover ' + item.name}
                onClick={() => update(selected.filter((x) => x.id !== item.id))}
              >
                Remover
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
export function SelectField({
  name,
  label,
  value,
  onChange,
  choices,
  error,
}: {
  name: string
  label: string
  value: string
  onChange: (value: string) => void
  choices: Record<string, string>
  error?: string
}) {
  return (
    <div className="auth-field">
      <label htmlFor={name}>{label}</label>
      <select
        id={name}
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? name + '-error' : undefined}
      >
        <option value="">Selecione</option>
        {Object.entries(choices).map(([key, option]) => (
          <option key={key} value={key}>
            {option}
          </option>
        ))}
      </select>
      {error && (
        <p className="auth-error" id={name + '-error'}>
          {error}
        </p>
      )}
    </div>
  )
}
export function BinaryField({
  name,
  label,
  value,
  onChange,
  error,
}: {
  name: string
  label: string
  value: boolean | null
  onChange: (v: boolean | null) => void
  error?: string
}) {
  return (
    <SelectField
      {...{ name, label, error }}
      choices={{ yes: 'Sim', no: 'Não' }}
      value={value === null ? '' : value ? 'yes' : 'no'}
      onChange={(v) => onChange(v === '' ? null : v === 'yes')}
    />
  )
}
export function AmountField({
  name,
  label,
  value,
  onChange,
  error,
}: {
  name: string
  label: string
  value: string
  onChange: (v: string) => void
  error?: string
}) {
  return (
    <div className="auth-field">
      <label htmlFor={name}>{label}</label>
      <input
        id={name}
        name={name}
        type="text"
        inputMode="decimal"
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
export interface ReviewLine {
  id: string
  name: string
  cents: string
}
export function reviewErrors(
  stages: Stage[],
  selected: Assignments,
  lines: ReviewLine[],
  amounts: Amounts,
) {
  const errors: Record<string, string> = {}
  for (const stage of stages)
    if (
      (selected[stage]?.transport ?? 'company_vehicle') === 'company_vehicle' &&
      !selected[stage]?.vehicle
    )
      errors['vehicle-' + stage] = 'Selecione um veículo ativo da frota.'
  for (const line of lines)
    if (!signedCents(amounts[line.id] ?? ''))
      errors['review-' + line.id] = 'Informe um valor positivo em reais.'
  return errors
}
export function ReviewFields({
  context,
  stages,
  selected,
  onChoose,
  lines,
  amounts,
  onAmount,
  errors,
}: {
  context: string
  stages: Stage[]
  selected: Assignments
  onChoose: (stage: Stage, v: AssignmentChoice) => void
  lines: ReviewLine[]
  amounts: Amounts
  onAmount: (id: string, v: string) => void
  errors: Record<string, string>
}) {
  return (
    <>
      <section className="platform-card">
        <h2>Transporte definido pelo gestor</h2>
        {stages.map((stage) => {
          const choice = selected[stage] ?? { transport: 'company_vehicle', vehicle: null }
          return (
            <div className="request-pair" key={stage}>
              <label className="auth-field">
                Transporte · {stageLabels[stage]}
                <select
                  value={choice.transport}
                  onChange={(event) => {
                    const kind = event.target.value
                    if (Object.hasOwn(transportLabels, kind))
                      onChoose(stage, {
                        transport: kind as AssignmentChoice['transport'],
                        vehicle: null,
                      })
                  }}
                >
                  {Object.entries(transportLabels).map(([code, label]) => (
                    <option value={code} key={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {choice.transport === 'company_vehicle' && (
                <ReferenceField
                  context={context}
                  name={'vehicle-' + stage}
                  label={'Veículo da frota · ' + stageLabels[stage]}
                  purpose="transport"
                  path="vehicles"
                  schema={vehicles}
                  selected={choice.vehicle}
                  onSelect={(vehicle) => onChoose(stage, { ...choice, vehicle })}
                  error={errors['vehicle-' + stage]}
                />
              )}
            </div>
          )
        })}
      </section>
      {lines.length > 0 && (
        <section className="platform-card">
          <h2>Revisão da Logística</h2>
          {lines.map((line) => (
            <div className="request-review-line" key={line.id}>
              <div>
                <strong>{line.name}</strong>
                <p>Verba solicitada · {money(line.cents)}</p>
              </div>
              <AmountField
                name={'review-' + line.id}
                label={'Valor revisado de ' + line.name + ' (R$)'}
                value={amounts[line.id] ?? ''}
                onChange={(v) => onAmount(line.id, v)}
                error={errors['review-' + line.id]}
              />
            </div>
          ))}
        </section>
      )}
    </>
  )
}
