'use client'
import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import {
  company,
  createCompany,
  editCompany,
  initialAdministrator,
  type Company,
  type City,
} from '@/lib/platform/contracts'
import { Button } from '@/components/ui/button'
import { listReturnHref } from '@/components/ui/list-navigation'
import {
  RevisionFeedback,
  requiresReview,
  showInvalid,
  updateUneditedText,
} from '@/components/directory/fields'
import { CityField } from './city'
import { CommandError, useCompanyCommand } from './data'
import { formatCnpj } from './list'
import { companiesPath } from './request'

function Field({
  name,
  label,
  initial,
  error,
  type = 'text',
  readOnly = false,
}: {
  name: string
  label: string
  initial?: string
  error?: string
  type?: string
  readOnly?: boolean
}) {
  return (
    <div className="auth-field">
      <label htmlFor={'field-' + name}>{label}</label>
      <input
        id={'field-' + name}
        name={name}
        type={type}
        defaultValue={initial}
        aria-invalid={!!error}
        aria-describedby={error ? 'error-' + name : undefined}
        readOnly={readOnly}
      />
      {error && (
        <p id={'error-' + name} className="auth-error">
          {error}
        </p>
      )}
    </div>
  )
}

export function TaskLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link className="platform-task-link" href={href}>
      <span>{children}</span>
      <Image src="/auth/chevron-right.svg" width={22} height={22} alt="" />
    </Link>
  )
}
export function CompanyForm({
  context,
  item: initial,
  onSaved,
}: {
  context: string
  item?: Company
  onSaved: (c: Company) => void
}) {
  const [reviewed, setReviewed] = useState<Company>()
  const item = reviewed ?? initial
  const command = useCompanyCommand(context)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const detail = companiesPath + '/' + item?.id
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (requiresReview(command.issue)) return
    const form = e.currentTarget
    const input = Object.fromEntries(new FormData(form))
    const changedName = item && input.name !== item.name ? input.name : undefined
    const changedCnpj =
      item && input.cnpj !== (item.cnpj ? formatCnpj(item.cnpj) : '') ? input.cnpj : undefined
    if (item && changedName === undefined && changedCnpj === undefined) {
      setErrors({ form: 'Altere o nome ou o CNPJ antes de salvar.' })
      return
    }
    const parsed = item
      ? editCompany.safeParse({ name: changedName, cnpj: changedCnpj, revision: item.revision })
      : createCompany.safeParse({
          name: input.name,
          cnpj: input.cnpj,
          company_code: input.company_code,
        })
    if (!parsed.success) {
      const failures: Record<string, string> = {}
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0])
        failures[key] =
          {
            name: 'Informe o nome da empresa.',
            cnpj: 'Informe um CNPJ válido.',
            company_code: 'Use de 3 a 12 letras ou números.',
          }[key] ?? 'Confira este campo.'
      }
      showInvalid(form, failures, setErrors)
      return
    }
    setErrors({})
    const result = await command.send(
      item ? 'companies/' + item.id : 'companies',
      parsed.data,
      item ? 'PATCH' : 'POST',
    )
    if (result) onSaved(result)
  }
  return (
    <form noValidate onSubmit={save} className="platform-form" aria-busy={command.busy}>
      <section className="platform-card">
        <h2>Dados cadastrais</h2>
        <div className="platform-fields">
          <Field name="name" label="Nome" initial={item?.name} error={errors.name} />
          <Field
            name="cnpj"
            label="CNPJ"
            initial={item?.cnpj ? formatCnpj(item.cnpj) : ''}
            error={errors.cnpj}
          />
          <Field
            name="status"
            label="Situação"
            initial={item?.status === 'suspended' ? 'Suspensa' : 'Ativa'}
            readOnly
          />
        </div>
      </section>
      <Field
        name="company_code"
        label="Código de acesso"
        initial={item?.company_code}
        readOnly={!!item}
        error={
          errors.company_code ??
          (command.issue?.code === 'COMPANY_CODE_TAKEN'
            ? 'Este código de acesso já está em uso.'
            : undefined)
        }
      />
      {item && (
        <div className="platform-links">
          <TaskLink href={detail + '/modules'}>Módulos contratados</TaskLink>
          <TaskLink href={detail + '/initial-administrator'}>
            {item.provisioning_state === 'new' ? 'Configurar primeiro acesso' : 'Primeiro acesso'}
          </TaskLink>
          <TaskLink href={detail + '/storage-usage'}>Consumo de arquivos</TaskLink>
        </div>
      )}
      {errors.form && (
        <p role="alert" className="auth-error">
          {errors.form}
        </p>
      )}
      {item && requiresReview(command.issue) ? (
        <RevisionFeedback
          issue={command.issue}
          context={context}
          path={'companies/' + item.id}
          schema={company}
          previousRevision={item.revision}
          directory={false}
          reopenLabel="Atualizar empresa"
          values={companyValues}
          onConfirm={(record, form) => {
            updateUneditedText(form, 'name', item.name, record.name)
            updateUneditedText(
              form,
              'cnpj',
              item.cnpj ? formatCnpj(item.cnpj) : '',
              record.cnpj ? formatCnpj(record.cnpj) : '',
            )
            setReviewed(record)
            command.reset()
          }}
        />
      ) : (
        <CommandError issue={command.issue} />
      )}
      <div className="platform-actions">
        <Button type="submit" disabled={command.busy || requiresReview(command.issue)}>
          Salvar cadastro
        </Button>
        {item && (
          <Button
            asChild
            variant="outline"
            className={item.status === 'active' ? 'platform-danger' : ''}
          >
            <Link href={detail + '/' + (item.status === 'active' ? 'suspend' : 'reactivate')}>
              {item.status === 'active' ? 'Suspender empresa' : 'Reativar empresa'}
            </Link>
          </Button>
        )}
        {item && (
          <Button asChild variant="outline">
            <Link href={listReturnHref(companiesPath, item.id)}>Voltar às empresas</Link>
          </Button>
        )}
        {!item && (
          <Button asChild variant="outline">
            <Link href={companiesPath}>Cancelar</Link>
          </Button>
        )}
      </div>
    </form>
  )
}

function companyValues(record: Company): [string, string][] {
  return [
    ['Nome', record.name],
    ['CNPJ', record.cnpj ? formatCnpj(record.cnpj) : 'Não informado'],
    ['Situação', record.status === 'active' ? 'Ativa' : 'Suspensa'],
  ]
}

export function AdminForm({
  context,
  item,
  onSaved,
}: {
  context: string
  item: Company
  onSaved: (c: Company) => void
}) {
  const [revision, setRevision] = useState(item.revision)
  const [city, setCity] = useState<City | null>(null),
    [errors, setErrors] = useState<Record<string, string>>({})
  const command = useCompanyCommand(context)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (requiresReview(command.issue)) return
    const form = e.currentTarget
    const f = new FormData(form)
    const result = initialAdministrator.safeParse({
      headquarters: { name: f.get('headquarters'), city: city?.code },
      employee: { full_name: f.get('full_name'), email: f.get('email') },
      revision,
    })
    if (!result.success) {
      const failures: Record<string, string> = {}
      for (const issue of result.error.issues) {
        const key = issue.path.at(-1) === 'name' ? 'headquarters' : String(issue.path.at(-1))
        failures[key] =
          {
            city: 'Selecione um município da lista.',
            email: 'Informe um e-mail válido.',
            full_name: 'Informe o nome do primeiro colaborador.',
            headquarters: 'Informe o nome da matriz.',
          }[key] ?? 'Confira este campo.'
      }
      showInvalid(form, failures, setErrors)
      return
    }
    setErrors({})
    const c = await command.send('companies/' + item.id + '/initial-administrator', result.data)
    if (c) onSaved(c)
  }
  return (
    <div className="platform-grid">
      <section className="platform-card">
        <h2>Matriz e administrador</h2>
        <form noValidate className="platform-form" onSubmit={submit} aria-busy={command.busy}>
          <Field name="headquarters" label="Nome da matriz" error={errors.headquarters} />
          <CityField context={context} onSelect={setCity} error={errors.city} />
          <Field name="full_name" label="Primeiro colaborador" error={errors.full_name} />
          <Field name="email" label="E-mail de acesso" type="email" error={errors.email} />
          {requiresReview(command.issue) ? (
            <RevisionFeedback
              issue={command.issue}
              context={context}
              path={'companies/' + item.id}
              schema={company}
              previousRevision={revision}
              directory={false}
              reopenLabel="Atualizar empresa"
              values={companyValues}
              onConfirm={(record) => {
                if (record.provisioning_state !== 'new' || record.status !== 'active')
                  onSaved(record)
                else {
                  setRevision(record.revision)
                  command.reset()
                }
              }}
            />
          ) : (
            <CommandError issue={command.issue} />
          )}
          <div className="platform-actions">
            <Button type="submit" disabled={command.busy || requiresReview(command.issue)}>
              Criar e enviar ativação
            </Button>
            <Button asChild variant="outline">
              <Link href={companiesPath + '/' + item.id}>Cancelar</Link>
            </Button>
          </div>
        </form>
      </section>
      <aside className="platform-card">
        <h2>Configuração única</h2>
        <div className="platform-notice warning">
          <strong>Confira os dados</strong>
          <p>
            A primeira conta será Admin. O convite irá para o e-mail informado. Esta operação não dá
            acesso ao Superadmin.
          </p>
        </div>
        <p>
          Se o envio falhar, retome a mesma configuração. A matriz, a pessoa e a conta serão
          preservadas.
        </p>
      </aside>
    </div>
  )
}
