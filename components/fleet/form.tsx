'use client'
import { useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import Link from 'next/link'
import { fleetUnit, vehicleEdit, type VehicleDetail } from '@/lib/fleet/contracts'
import { city } from '@/lib/platform/contracts'
import { vehicleOption } from '@/lib/catalogs/contracts'
import { mutationResult } from '@/lib/directory/contracts'
import {
  ReferenceField,
  RevisionFeedback,
  requiresReview,
  reviewField,
  showInvalid,
  TextField,
  updateUneditedText,
} from '@/components/directory/fields'
import { usePlatformCommand } from '@/components/platform/data'
import { Button } from '@/components/ui/button'
import { AttachmentPicker, type DraftDocument } from '@/components/files/dialog'
import { cancelFile } from '@/components/files/upload'
import { listReturnHref } from '@/components/ui/list-navigation'
import { fleetRoot } from './routes'
import { projectLabel } from './list'
import { ProjectPeriods, type PeriodDraft } from './projects'

const units = fleetUnit.array()
const cities = city.transform((c) => ({ id: c.code, name: c.name + ' / ' + c.uf })).array()
const options = vehicleOption.transform((o) => ({ id: o.code, name: o.label })).array()
function cityChoice(v?: VehicleDetail) {
  return v?.municipality
    ? { id: v.municipality, name: v.municipality_name ?? v.municipality }
    : null
}
export function documentInput(d: DraftDocument) {
  return {
    name: d.name,
    kind: d.kind ?? 'other',
    file_id: d.id,
    draft_handle: d.draft_handle,
    reference_year: d.reference_year,
  }
}

export function FleetForm({
  context,
  initial,
  onSaved,
  read,
}: {
  context: string
  initial?: VehicleDetail
  onSaved: (id: string) => void
  read: boolean
}) {
  const [base, setBase] = useState(initial)
  const [unit, setUnit] = useState(
    initial
      ? {
          id: initial.unit_id,
          name: initial.unit_name,
          city: null as { code: string; name: string; uf: string } | null,
        }
      : null,
  )
  const [town, setTown] = useState(cityChoice(initial))
  const [townEdited, setTownEdited] = useState(false)
  const [ownership, setOwnership] = useState(
    initial ? { id: initial.ownership, name: initial.ownership_label } : null,
  )
  const [type, setType] = useState(
    initial?.vehicle_type
      ? { id: initial.vehicle_type, name: initial.vehicle_type_label ?? initial.vehicle_type }
      : null,
  )
  const [draft, setDraft] = useState<DraftDocument>()
  const [seriesId, setSeriesId] = useState('')
  const selectedSeries = base?.document_series?.find((s) => s.document_id === seriesId)
  const [periods, setPeriods] = useState<PeriodDraft[]>([])
  const [endings, setEndings] = useState<Record<string, string>>({})
  const [localErrors, setErrors] = useState<Record<string, string>>({})
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})
  const errors = { ...localErrors, ...serverErrors }
  const command = usePlatformCommand(context, mutationResult, true)
  const projectChanged = command.issue?.code === 'PROJECT_CHANGED' && periods.some((p) => p.project)
  const selectedProjects = new Map(
    periods.flatMap((p) => (p.project ? [[p.project.id, p.project.name] as const] : [])),
  )
  const conflictingProjects = [...selectedProjects].filter(([id]) =>
    command.issue?.invalidFields.includes('projects.' + id),
  )
  const needsReview = projectChanged || requiresReview(command.issue)
  const target = base ? 'vehicles/' + base.id : 'vehicles'
  function identificationError(key: 'plate' | 'make' | 'model', raw: string) {
    const value = raw.trim()
    if (!value && (!base || base[key])) return 'Preencha este campo.'
    if (key === 'plate' && !value.replace(/[\s-]/g, '')) return 'Informe a placa.'
    if (value.length > (key === 'plate' ? 40 : 200)) return 'Reduza o tamanho deste campo.'
  }
  function review(name: string, message?: string) {
    setErrors((current) => reviewField(current, name, message))
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (needsReview) return
    const form = e.currentTarget,
      values = new FormData(form)
    const fields: Record<string, string> = {}
    const changes: Record<string, unknown> = {}
    for (const key of ['plate', 'make', 'model'] as const) {
      const value = String(values.get(key) ?? '').trim()
      const message = identificationError(key, value)
      if (message) fields[key] = message
      if (!base || value !== (base[key] ?? '')) changes[key] = value
    }
    if (!unit) fields.unit_id = 'Selecione uma unidade.'
    if (!ownership) fields.ownership = 'Selecione a propriedade.'
    if (!base || unit?.id !== base.unit_id) changes.unit_id = unit?.id
    if (!base || ownership?.id !== base.ownership) changes.ownership = ownership?.id
    if (!base || (type?.id ?? null) !== base.vehicle_type) changes.vehicle_type = type?.id ?? null
    if (!base || (town?.id ?? null) !== base.municipality) changes.municipality = town?.id ?? null
    for (const period of periods) {
      if (!period.project) fields['project-' + period.key] = 'Selecione um projeto cadastrado.'
      if (!period.start) fields['from-' + period.key] = 'Informe o início da vigência.'
      if (period.end && period.end < period.start)
        fields['to-' + period.key] = 'O fim deve ser igual ou posterior ao início.'
    }
    for (const [id, date] of Object.entries(endings)) {
      const start = base?.projects.find((p) => p.id === id)?.valid_from
      if (!date || !start || date < start) fields['end-' + id] = 'Confira o último dia da vigência.'
    }
    if (Object.keys(fields).length) return showInvalid(form, fields, setErrors)
    if (periods.length)
      changes.projects = periods.map((p) => ({
        project_id: p.project!.id,
        expected_revision: p.project!.revision,
        valid_from: p.start,
        valid_to: p.end || null,
      }))
    if (Object.keys(endings).length)
      changes.end_projects = Object.entries(endings).map(([id, valid_to]) => ({ id, valid_to }))
    if (draft)
      changes.document = {
        ...documentInput(draft),
        ...(selectedSeries && { document_id: seriesId }),
      }
    if (base && !Object.keys(changes).length) {
      setErrors({ form: 'Altere os dados antes de salvar.' })
      return
    }
    setErrors({})
    setServerErrors({})
    const result = await command.send(
      target,
      { ...changes, ...(base && { revision: base.revision }) },
      base ? 'PATCH' : 'POST',
      (names) =>
        showInvalid(
          form,
          Object.fromEntries(
            names.map((name) => [
              name,
              name === 'plate' ? 'Confira a placa do veículo.' : 'Confira este campo.',
            ]),
          ),
          setServerErrors,
        ),
    )
    if (result) onSaved(result.id)
  }
  return (
    <form className="platform-form fleet-stack" noValidate onSubmit={save}>
      <section className="platform-card">
        <h2>{base ? 'Dados cadastrais' : 'Identificação'}</h2>
        {(['plate', 'make', 'model'] as const).map((key, i) => (
          <TextField
            key={key}
            name={key}
            label={['Placa', 'Marca', 'Modelo'][i]!}
            required
            initial={base?.[key] ?? undefined}
            error={errors[key]}
            onChange={(value) => review(key, identificationError(key, value))}
          />
        ))}
        <ReferenceField
          context={context}
          path="units"
          purpose="fleet"
          schema={units}
          selected={unit}
          onSelect={(u) => {
            setUnit(u)
            review('unit_id', u ? undefined : 'Selecione uma unidade.')
            if (!base && !townEdited)
              setTown(u?.city ? { id: u.city.code, name: u.city.name + ' / ' + u.city.uf } : null)
          }}
          label={base ? 'Unidade' : 'Unidade vinculada'}
          name="unit_id"
          error={errors.unit_id}
        />
        {base && unit && unit.id !== base.unit_id && (
          <p className="platform-notice" role="status">
            Transferência de {base.unit_name} para {unit.name}. O município do veículo permanece
            independente.
          </p>
        )}
        <ProjectPeriods
          {...{ context, periods, setPeriods, endings, setEndings, errors }}
          existing={base?.projects ?? []}
        />
      </section>
      <section className="platform-card">
        <ReferenceField
          context={context}
          path="municipalities"
          purpose="fleet"
          schema={cities}
          selected={town}
          onSelect={(c) => {
            setTownEdited(true)
            setTown(c)
          }}
          label="Município / UF · IBGE"
          name="municipality"
          required={false}
        />
        <div className="fleet-pair">
          <ReferenceField
            context={context}
            path="vehicle-catalogs"
            kind="vehicle_type"
            purpose="fleet"
            schema={options}
            selected={type}
            onSelect={setType}
            label="Tipo do veículo"
            name="vehicle_type"
            required={false}
          />
          <ReferenceField
            context={context}
            path="vehicle-catalogs"
            kind="ownership"
            purpose="fleet"
            schema={options}
            selected={ownership}
            onSelect={(option) => {
              setOwnership(option)
              review('ownership', option ? undefined : 'Selecione a propriedade.')
            }}
            label="Propriedade"
            name="ownership"
            error={errors.ownership}
          />
        </div>
      </section>
      <section className="platform-card">
        <h2>Documentos</h2>
        {!!base?.document_series?.length && (
          <label>
            Série documental
            <select
              value={seriesId}
              onChange={(event) => setSeriesId(event.target.value)}
              disabled={!!draft}
            >
              <option value="">Novo documento</option>
              {base.document_series.map((series) => (
                <option key={series.document_id} value={series.document_id}>
                  {series.name} · {series.reference_year ? series.reference_year + ' · ' : ''}Versão{' '}
                  {series.version}
                </option>
              ))}
            </select>
          </label>
        )}
        {draft ? (
          <>
            <p>
              {draft.name}
              {draft.reference_year && ' · ' + draft.reference_year}
            </p>
            <Button
              variant="outline"
              onClick={() => {
                void cancelFile(context, draft.id).catch(() => undefined)
                setDraft(undefined)
              }}
            >
              Remover anexo do rascunho
            </Button>
          </>
        ) : (
          <AttachmentPicker
            context={context}
            purpose="vehicle_document"
            parentRef={base?.id}
            replacing={selectedSeries}
            vehicleMetadata
            onReady={setDraft}
          />
        )}
      </section>
      {projectChanged && (
        <div role="alert" className="platform-notice error">
          <p>
            Um projeto mudou desde a seleção. Confira o cliente ou a classificação e selecione o
            projeto novamente.
          </p>
          {(conflictingProjects.length ? conflictingProjects : [...selectedProjects]).map(
            ([id, label]) => (
              <Button
                key={id}
                variant="outline"
                onClick={({ currentTarget }) => {
                  const form = currentTarget.form
                  flushSync(() => {
                    setPeriods(
                      periods.map((p) =>
                        p.project?.id === id
                          ? { ...p, optionsVersion: (p.optionsVersion ?? 0) + 1, project: null }
                          : p,
                      ),
                    )
                    command.reset()
                  })
                  const field = form?.elements.namedItem(
                    'project-' + periods.find((p) => p.project?.id === id)?.key,
                  )
                  if (field instanceof HTMLSelectElement) field.focus()
                }}
              >
                Rever {label}
              </Button>
            ),
          )}
        </div>
      )}
      <RevisionFeedback
        issue={projectChanged ? undefined : command.issue}
        context={context}
        path={base ? target + '?view=edit-v2' : null}
        schema={vehicleEdit}
        previousRevision={base?.revision}
        values={(v) => [
          ['Placa', v.plate],
          ...(selectedSeries
            ? [
                [
                  'Série documental',
                  v.document_series.find((s) => s.document_id === seriesId)?.version.toString() ??
                    'Indisponível',
                ] as [string, string],
              ]
            : []),
          ['Unidade', v.unit_name],
          ['Município', v.municipality_name ?? 'Não informado'],
          ['Marca', v.make ?? 'Não informada'],
          ['Modelo', v.model ?? 'Não informado'],
          ['Propriedade', v.ownership_label],
          ['Tipo', v.vehicle_type_label ?? 'Não informado'],
          [
            'Vínculos',
            v.projects
              .map(
                (p) => projectLabel(p) + ' · ' + p.valid_from + ' — ' + (p.valid_to ?? 'Em aberto'),
              )
              .join(', ') || 'Sem vínculos',
          ],
        ]}
        onConfirm={(v, form) => {
          if (!base) return
          for (const key of ['plate', 'make', 'model'] as const)
            updateUneditedText(form, key, base[key], v[key])
          if (unit?.id === base.unit_id) setUnit({ id: v.unit_id, name: v.unit_name, city: null })
          if ((town?.id ?? null) === base.municipality) setTown(cityChoice(v))
          if (ownership?.id === base.ownership)
            setOwnership({ id: v.ownership, name: v.ownership_label })
          if ((type?.id ?? null) === base.vehicle_type)
            setType(
              v.vehicle_type
                ? { id: v.vehicle_type, name: v.vehicle_type_label ?? v.vehicle_type }
                : null,
            )
          setEndings(
            Object.fromEntries(
              Object.entries(endings).filter(([id]) =>
                v.projects.some((p) => p.id === id && !p.valid_to),
              ),
            ),
          )
          setBase(v)
          command.reset()
        }}
      />
      {errors.form && (
        <p className="auth-error" role="alert">
          {errors.form}
        </p>
      )}
      <div className="platform-actions">
        <Button type="submit" busy={command.busy} disabled={needsReview}>
          {base ? 'Salvar alterações' : 'Salvar cadastro'}
        </Button>
        <Button variant="outline" asChild>
          <Link
            href={
              read ? listReturnHref(base ? fleetRoot + '/' + base.id : fleetRoot) : '/workspace'
            }
          >
            Cancelar
          </Link>
        </Button>
      </div>
    </form>
  )
}
