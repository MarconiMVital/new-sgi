import type { Dispatch, SetStateAction } from 'react'
import { fleetProjectOption, type ProjectLink } from '@/lib/fleet/contracts'
import { ReferenceField } from '@/components/directory/fields'
import { Button } from '@/components/ui/button'
import { formatBusinessDate } from '@/lib/format'
import { projectLabel } from './list'

const options = fleetProjectOption
  .transform((p) => ({ id: p.id, name: projectLabel(p), revision: p.revision }))
  .array()
const dayInSaoPaulo = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
export interface PeriodDraft {
  key: string
  project: { id: string; name: string; revision: number } | null
  optionsVersion?: number
  start: string
  end: string
}
interface Props {
  context: string
  existing: ProjectLink[]
  periods: PeriodDraft[]
  setPeriods: Dispatch<SetStateAction<PeriodDraft[]>>
  endings: Record<string, string>
  setEndings: Dispatch<SetStateAction<Record<string, string>>>
  errors: Record<string, string>
}
function DateField({
  name,
  label,
  value,
  change,
  error,
}: {
  name: string
  label: string
  value: string
  change: (date: string) => void
  error?: string
}) {
  return (
    <div className="auth-field">
      <label htmlFor={name}>{label}</label>
      <input
        id={name}
        name={name}
        type="date"
        value={value}
        onChange={(e) => change(e.target.value)}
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
export function ProjectPeriods({
  context,
  existing,
  periods,
  setPeriods,
  endings,
  setEndings,
  errors,
}: Props) {
  function update(key: string, change: Partial<Omit<PeriodDraft, 'key'>>) {
    setPeriods((items) => items.map((p) => (p.key === key ? { ...p, ...change } : p)))
  }
  return (
    <fieldset className="fleet-periods">
      <legend>Projetos vinculados</legend>
      {existing.map((p) => (
        <div key={p.id} className="fleet-period">
          <strong>{projectLabel(p)}</strong>
          <p>
            {formatBusinessDate(p.valid_from)} ·{' '}
            {p.valid_to ? formatBusinessDate(p.valid_to) : 'Em aberto'}
          </p>
          {p.id in endings ? (
            <>
              <DateField
                name={'end-' + p.id}
                label="Último dia do vínculo"
                value={endings[p.id]!}
                error={errors['end-' + p.id]}
                change={(value) => setEndings({ ...endings, [p.id]: value })}
              />
              <Button
                variant="ghost"
                onClick={() =>
                  setEndings(
                    Object.fromEntries(Object.entries(endings).filter(([id]) => id !== p.id)),
                  )
                }
              >
                Manter vínculo aberto
              </Button>
            </>
          ) : (
            !p.valid_to && (
              <Button
                variant="ghost"
                onClick={() => setEndings({ ...endings, [p.id]: dayInSaoPaulo.format(new Date()) })}
              >
                Encerrar vínculo
              </Button>
            )
          )}
        </div>
      ))}
      {periods.map((p) => (
        <div key={p.key} className="fleet-period">
          <ReferenceField
            context={context}
            schema={options}
            purpose="fleet"
            path="projects"
            name={'project-' + p.key}
            label="Projeto"
            selected={p.project}
            optionsVersion={p.optionsVersion}
            onSelect={(project) => update(p.key, { project })}
            error={errors['project-' + p.key]}
          />
          <div className="fleet-pair">
            <DateField
              label="Primeiro dia"
              name={'from-' + p.key}
              value={p.start}
              change={(start) => update(p.key, { start })}
              error={errors['from-' + p.key]}
            />
            <DateField
              label="Último dia (opcional)"
              name={'to-' + p.key}
              value={p.end}
              change={(end) => update(p.key, { end })}
              error={errors['to-' + p.key]}
            />
          </div>
          <Button
            variant="ghost"
            onClick={() => setPeriods((items) => items.filter((item) => item.key !== p.key))}
          >
            Remover projeto do rascunho
          </Button>
        </div>
      ))}
      <Button
        variant="outline"
        onClick={() =>
          setPeriods((items) => [
            ...items,
            {
              key: crypto.randomUUID(),
              project: null,
              start: dayInSaoPaulo.format(new Date()),
              end: '',
            },
          ])
        }
      >
        Vincular projeto
      </Button>
    </fieldset>
  )
}
