'use client'
import { useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { listReturnHref } from '@/components/ui/list-navigation'
import { CityField } from '@/components/platform/city'
import { usePlatformCommand } from '@/components/platform/data'
import {
  createUnit,
  editUnit,
  unit as unitRecord,
  employeeDetail,
  createEmployee,
  editEmployee,
  unitOption,
  departmentOption,
  transferResult,
  mutationResult,
  type Employee,
  type Unit,
  type UnitOption,
  type DepartmentOption,
} from '@/lib/directory/contracts'
import type { City } from '@/lib/platform/contracts'
import {
  applyServerFields,
  RevisionFeedback,
  requiresReview,
  updateUneditedText,
  showInvalid,
  ReferenceField,
  TextField,
} from './fields'
const units = unitOption.array(),
  departments = departmentOption.array()
export const accountLabels = {
  none: 'Sem conta',
  pending: 'Pendente',
  active: 'Ativa',
  inactive: 'Inativa',
}
export const kindLabel = (kind: Unit['kind']) =>
  kind === 'headquarters' ? 'Matriz' : kind === 'branch' ? 'Filial' : 'Não informado'
export interface Saved {
  name: string
  detail?: string
  vacated?: boolean
  submitted?: Employee
}
export function UnitForm({
  context,
  company,
  item: initial,
  onSaved,
}: {
  context: string
  company: string
  item?: Unit
  onSaved: (data: Saved) => void
}) {
  const [reviewed, setReviewed] = useState<Unit>()
  const item = reviewed ?? initial
  const [cityVersion, setCityVersion] = useState(0)
  const [city, setCity] = useState<City | null>(item?.city ?? null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const command = usePlatformCommand(context, mutationResult, true)
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (requiresReview(command.issue) || (item && item.kind !== 'branch')) return
    const form = e.currentTarget
    const name = String(new FormData(form).get('name') ?? '').trim()
    const parsed = item
      ? editUnit.safeParse({
          revision: item.revision,
          ...(name !== item.name ? { name } : {}),
          ...(city?.code !== item.city?.code ? { city: city?.code ?? '' } : {}),
        })
      : createUnit.safeParse({ name, city: city?.code, kind: 'branch' })
    if (!parsed.success) {
      const failures: Record<string, string> = {}
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? 'form')
        failures[field] =
          field === 'name'
            ? 'Informe o nome da filial, com até 200 caracteres.'
            : field === 'city'
              ? 'Selecione um município do IBGE.'
              : 'Altere um campo antes de salvar.'
      }
      showInvalid(form, failures, setErrors)
      return
    }
    setErrors({})
    if (
      await command.send(
        item ? 'units/' + item.id : 'units',
        parsed.data,
        item ? 'PATCH' : 'POST',
        (fields) => applyServerFields(form, fields, setErrors),
      )
    )
      onSaved({ name, detail: city ? city.name + ' / ' + city.uf : undefined })
  }
  return (
    <form className="platform-form" noValidate onSubmit={save} aria-busy={command.busy}>
      <section className="platform-card">
        <h2>Identificação</h2>
        <div className="platform-fields">
          <TextField name="name" label="Nome" initial={item?.name} error={errors.name} required />
          <TextField name="kind" label="Tipo" initial="Filial" readOnly />
          <TextField name="company" label="Empresa" initial={company} readOnly />
        </div>
      </section>
      <CityField
        key={cityVersion}
        directory
        initial={city}
        context={context}
        onSelect={setCity}
        error={errors.city}
      />
      {errors.form && (
        <p role="alert" className="auth-error">
          {errors.form}
        </p>
      )}
      <RevisionFeedback
        issue={command.issue}
        context={context}
        path={item ? 'units/' + item.id : null}
        schema={unitRecord}
        previousRevision={item?.revision}
        values={(current) => [
          ['Nome', current.name],
          ['Tipo', kindLabel(current.kind)],
          [
            'Município / UF',
            current.city ? current.city.name + ' / ' + current.city.uf : 'Não informado',
          ],
        ]}
        onConfirm={(current, form) => {
          if (!item) return
          updateUneditedText(form, 'name', item.name, current.name)
          const cityInput = form.elements.namedItem('city')
          const originalCity = item.city ? item.city.name + ' / ' + item.city.uf : ''
          if (
            cityInput instanceof HTMLInputElement &&
            cityInput.value === originalCity &&
            current.city?.code !== item.city?.code
          ) {
            setCity(current.city)
            setCityVersion((version) => version + 1)
          }
          setReviewed(current)
          command.reset()
        }}
      />
      <div className="platform-actions">
        <Button
          type="submit"
          disabled={
            command.busy || requiresReview(command.issue) || (!!item && item.kind !== 'branch')
          }
        >
          {command.busy ? 'Salvando…' : 'Salvar unidade'}
        </Button>
      </div>
    </form>
  )
}
export function EmployeeForm({
  context,
  admin,
  item: initial,
  canRead = admin,
  onSaved,
}: {
  context: string
  admin: boolean
  canRead?: boolean
  item?: Employee
  onSaved: (data: Saved) => void
}) {
  const [reviewed, setReviewed] = useState<Employee>()
  const item = reviewed ?? initial
  const formRef = useRef<HTMLFormElement>(null)
  const [unit, setUnit] = useState<UnitOption | null>(
    item ? { id: item.unit_id, name: item.unit_name } : null,
  )
  const [department, setDepartment] = useState<DepartmentOption | null>(
    item?.department_id && item.department_name
      ? {
          id: item.department_id,
          name: item.department_name,
          is_finance: item.department_is_finance,
        }
      : null,
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const transfer = !!(item && unit && item.unit_id !== unit.id)
  const vacating = transfer && item?.lead_impact === true
  const historical =
    !!department && item?.department_id === department.id && item.department_active === false
  const command = usePlatformCommand(context, transfer ? transferResult : mutationResult, true)
  const [selectorVersion, setSelectorVersion] = useState({ unit_id: 0, department_id: 0 })
  const rejectedFields = command.issue?.invalidFields ?? []
  const reviewIssue =
    command.issue?.code === 'STATE_CONFLICT' && rejectedFields.includes('department_id')
      ? undefined
      : command.issue
  const blocked =
    requiresReview(reviewIssue) ||
    (rejectedFields.includes('unit_id') && !unit) ||
    (rejectedFields.includes('department_id') && !department)
  function clearField(name: string) {
    setErrors((previous) => {
      if (!previous[name]) return previous
      const next = { ...previous }
      delete next[name]
      return next
    })
  }
  function validateEmail(value: string, sector: DepartmentOption | null) {
    const address = value.trim() || null
    const message =
      sector?.is_finance && !address
        ? 'O Financeiro exige um e-mail corporativo válido.'
        : !createEmployee.shape.corporate_email.safeParse(address).success
          ? 'Informe um e-mail corporativo válido.'
          : undefined
    setErrors((previous) => {
      const updated = { ...previous }
      if (message) updated.corporate_email = message
      else delete updated.corporate_email
      return updated
    })
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (blocked) return
    const form = e.currentTarget
    const data = new FormData(form)
    const name = String(data.get('full_name') ?? '').trim()
    const email = String(data.get('corporate_email') ?? '').trim() || null
    const body = {
      full_name: name,
      unit_id: unit?.id,
      department_id: department?.id,
      corporate_email: email,
    }
    const validated = createEmployee.safeParse(body)
    const fields: Record<string, string> = {}
    if (!validated.success) {
      const messages: Record<string, string> = {
        full_name: 'Informe o nome completo, com até 200 caracteres.',
        unit_id: 'Selecione uma unidade.',
        department_id: 'Selecione um setor.',
        corporate_email: 'Informe um e-mail corporativo válido.',
      }
      for (const issue of validated.error.issues) {
        const field = String(issue.path[0])
        fields[field] = messages[field] ?? 'Confira este campo.'
      }
    }
    if (department?.is_finance && !email)
      fields.corporate_email = 'O Financeiro exige um e-mail corporativo válido.'
    if (Object.keys(fields).length || !validated.success) {
      showInvalid(form, fields, setErrors)
      return
    }
    const change = item
      ? editEmployee.safeParse({
          revision: item.revision,
          ...(transfer ? { expected_lead: item.lead_impact === true } : {}),
          ...Object.fromEntries(
            Object.entries(validated.data).filter(([k, v]) => v !== item[k as keyof Employee]),
          ),
        })
      : validated
    if (!change.success) {
      setErrors({ form: 'Altere um campo antes de salvar.' })
      return
    }
    setErrors({})
    const receipt = await command.send(
      item ? 'employees/' + item.id : 'employees',
      change.data,
      item ? 'PATCH' : 'POST',
      (fields) => {
        // Uma resposta tardia pertence à referência enviada, não à próxima escolha.
        const invalid = fields.filter((field) => {
          if (field !== 'unit_id' && field !== 'department_id') return true
          const select = form.elements.namedItem(field)
          return select instanceof HTMLSelectElement && select.value === body[field]
        })
        applyServerFields(form, invalid, (messages) => {
          if (invalid.includes('unit_id')) setUnit(null)
          if (invalid.includes('department_id')) setDepartment(null)
          setSelectorVersion((version) => ({
            unit_id: version.unit_id + Number(fields.includes('unit_id')),
            department_id: version.department_id + Number(fields.includes('department_id')),
          }))
          setErrors(messages)
        })
      },
    )
    if (receipt && unit && department)
      onSaved({
        name,
        detail: unit.name,
        vacated: 'lead_vacated' in receipt && receipt.lead_vacated === true,
        submitted: {
          id: receipt.id,
          revision: receipt.revision,
          full_name: validated.data.full_name,
          unit_id: unit.id,
          unit_name: unit.name,
          department_id: department.id,
          department_name: department.name,
          department_is_finance: department.is_finance,
          department_active: !historical,
          lead_impact: transfer ? false : (item?.lead_impact ?? false),
          corporate_email: validated.data.corporate_email ?? null,
          account_state: item?.account_state ?? 'none',
        },
      })
  }
  const actions = (
    <div className="platform-actions">
      <Button type="submit" disabled={command.busy || blocked}>
        {command.busy
          ? 'Salvando…'
          : vacating
            ? 'Confirmar transferência'
            : admin
              ? 'Salvar colaborador'
              : 'Salvar cadastro'}
      </Button>
      {(admin || vacating) && (
        <Button asChild variant="outline">
          <Link href={listReturnHref('/workspace/employees', item?.id)}>Cancelar</Link>
        </Button>
      )}
    </div>
  )
  return (
    <div className={admin ? 'platform-grid' : undefined}>
      <form
        ref={formRef}
        className="platform-form"
        noValidate
        onSubmit={save}
        aria-busy={command.busy}
      >
        <section className="platform-card">
          <h2>Dados do colaborador</h2>
          <div className={admin ? 'platform-form' : 'platform-fields'}>
            <TextField
              name="full_name"
              label="Nome completo"
              initial={item?.full_name}
              error={errors.full_name}
              required
            />
            <ReferenceField
              key={'unit-' + selectorVersion.unit_id}
              context={context}
              schema={units}
              selected={unit}
              onSelect={(option) => {
                setUnit(option)
                if (option) clearField('unit_id')
              }}
              name="unit_id"
              label="Unidade"
              path="units"
              error={errors.unit_id}
            />
            <ReferenceField
              key={'department-' + selectorVersion.department_id}
              context={context}
              schema={departments}
              selected={department}
              description={historical ? 'Inativo · vínculo histórico' : undefined}
              onSelect={(option) => {
                setDepartment(option)
                if (option) clearField('department_id')
                const field = formRef.current?.elements.namedItem('corporate_email')
                if (field instanceof HTMLInputElement) validateEmail(field.value, option)
              }}
              name="department_id"
              label="Setor"
              path="departments"
              error={errors.department_id}
            />
            {!admin && (
              <TextField
                name="access"
                label="Acesso ao SGI"
                initial={accountLabels[item?.account_state ?? 'none']}
                readOnly
              />
            )}
            <TextField
              type="email"
              name="corporate_email"
              label="E-mail corporativo"
              initial={item?.corporate_email}
              error={errors.corporate_email}
              required={department?.is_finance}
              onBlur={(value) => validateEmail(value, department)}
            />
          </div>
          {errors.form && (
            <p role="alert" className="auth-error">
              {errors.form}
            </p>
          )}
          {vacating && (
            <p role="status" className="platform-notice warning">
              A transferência para outra unidade encerrará a designação de Gestor Geral da matriz. A
              função ficará sem titular.
            </p>
          )}
          <RevisionFeedback
            issue={reviewIssue}
            context={context}
            path={canRead && item ? 'employees/' + item.id + '?view=employment' : null}
            schema={employeeDetail}
            previousRevision={item?.revision}
            values={(current) => [
              ['Nome completo', current.full_name],
              ['Unidade', current.unit_name],
              ['Setor', current.department_name ?? 'Não informado'],
              ['E-mail corporativo', current.corporate_email ?? 'Não informado'],
              ['Acesso ao SGI', accountLabels[current.account_state]],
              [
                'Gestor Geral',
                current.lead_impact === null
                  ? 'Não informado'
                  : current.lead_impact
                    ? 'Titular'
                    : 'Sem titularidade',
              ],
            ]}
            onConfirm={(current, form) => {
              if (!item) return
              updateUneditedText(form, 'full_name', item.full_name, current.full_name)
              updateUneditedText(
                form,
                'corporate_email',
                item.corporate_email,
                current.corporate_email,
              )
              if (unit?.id === item.unit_id)
                setUnit({ id: current.unit_id, name: current.unit_name })
              if ((department?.id ?? null) === item.department_id)
                setDepartment(
                  current.department_id && current.department_name
                    ? {
                        id: current.department_id,
                        name: current.department_name,
                        is_finance: current.department_is_finance,
                      }
                    : null,
                )
              setReviewed(current)
              command.reset()
            }}
          />
          {admin && actions}
        </section>
        {!admin && actions}
      </form>
      {admin && (
        <aside className="platform-card">
          <h2>Acesso separado</h2>
          <div className="platform-notice">
            <strong>{item ? accountLabels[item.account_state] : 'Cadastro sem login'}</strong>
            <p>O colaborador pode participar de uma viagem. Só o Admin cria a conta de acesso.</p>
          </div>
          <p>Se o RH estiver ativo, quem tiver permissão também pode manter este cadastro.</p>
        </aside>
      )}
    </div>
  )
}
