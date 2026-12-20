'use client'
import { useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { CityField } from '@/components/platform/city'
import { usePlatformCommand } from '@/components/platform/data'
import {
  createUnit,
  editUnit,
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
  CommandFeedback,
  focusInvalid,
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
  item,
  onSaved,
}: {
  context: string
  company: string
  item?: Unit
  onSaved: (data: Saved) => void
}) {
  const [city, setCity] = useState<City | null>(item?.city ?? null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const command = usePlatformCommand(context, mutationResult, true)
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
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
      setErrors(failures)
      focusInvalid(form, failures)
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
        directory
        initial={item?.city}
        context={context}
        onSelect={setCity}
        error={errors.city}
      />
      {errors.form && (
        <p role="alert" className="auth-error">
          {errors.form}
        </p>
      )}
      <CommandFeedback issue={command.issue} />
      <div className="platform-actions">
        <Button type="submit" disabled={command.busy}>
          {command.busy ? 'Salvando…' : 'Salvar unidade'}
        </Button>
      </div>
    </form>
  )
}
export function EmployeeForm({
  context,
  admin,
  item,
  onSaved,
}: {
  context: string
  admin: boolean
  item?: Employee
  onSaved: (data: Saved) => void
}) {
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
      setErrors(fields)
      focusInvalid(form, fields)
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
      (fields) => applyServerFields(form, fields, setErrors),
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
      <Button type="submit" disabled={command.busy || command.issue?.code === 'LEAD_CONFLICT'}>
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
          <Link href="/workspace/employees">Cancelar</Link>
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
              context={context}
              schema={units}
              selected={unit}
              onSelect={setUnit}
              name="unit_id"
              label="Unidade"
              path="units"
              error={errors.unit_id}
            />
            <ReferenceField
              context={context}
              schema={departments}
              selected={
                historical && department
                  ? { ...department, name: department.name + ' · Inativo · vínculo histórico' }
                  : department
              }
              onSelect={(option) => {
                setDepartment(option)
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
          <CommandFeedback issue={command.issue} />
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
