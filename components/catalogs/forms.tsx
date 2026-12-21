'use client'
import Image from 'next/image'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import {
  TextField,
  ReferenceField,
  showInvalid,
  RevisionFeedback,
  requiresReview,
  updateUneditedText,
} from '@/components/directory/fields'
import { listReturnHref } from '@/components/ui/list-navigation'
import { SuccessNotice } from '@/components/ui/feedback'
import { usePlatformCommand, useRead } from '@/components/platform/data'
import { ActionLink, ReadFailure } from '@/components/permissions/common'
import { client, project, clientOption, type Client, type Project } from '@/lib/catalogs/contracts'
import { mutationResult, type UnitOption } from '@/lib/directory/contracts'
import { catalogRoot } from './routes'

const options = clientOption.array(),
  projects = project.array()
const projectsRoot = catalogRoot + '/projects',
  clientsRoot = catalogRoot + '/clients'

function Saved({ message, href }: { message: string; href: string }) {
  return (
    <section className="platform-card">
      <SuccessNotice>{message}</SuccessNotice>
      <div className="platform-actions">
        <ActionLink href={href}>Consultar cadastro</ActionLink>
        <ActionLink href={catalogRoot} secondary>
          Concluir
        </ActionLink>
      </div>
    </section>
  )
}
interface EditorProps {
  context: string
  id?: string
  onHeading: (title: string) => void
}
export function ClientEditor({ context, id, onHeading }: EditorProps) {
  const detail = useRead(context, id ? 'clients/' + id : null, client, true)
  const command = usePlatformCommand(context, mutationResult, true)
  const [reviewed, setReviewed] = useState<Client>()
  const item = reviewed ?? detail.data
  const [error, setError] = useState(''),
    [saved, setSaved] = useState('')
  if (id && !detail.data) return <ReadFailure {...detail} />
  if (saved)
    return (
      <div className="platform-grid">
        <section className="platform-card">
          <h2>Dados do cliente</h2>
          <SuccessNotice>
            <strong>{saved} disponível</strong>
            <p>Você já pode selecionar o cliente nos projetos da empresa.</p>
          </SuccessNotice>
          <div className="platform-actions">
            <ActionLink href={catalogRoot}>Ir para cadastros</ActionLink>
          </div>
        </section>
        <aside className="platform-card">
          <h2>Classificação</h2>
          <p>Um projeto interno não possui cliente vinculado.</p>
        </aside>
      </div>
    )
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (requiresReview(command.issue)) return
    const form = event.currentTarget
    const name = String(new FormData(form).get('name') ?? '').trim()
    function invalid() {
      showInvalid(form, { name: 'Informe o nome do cliente.' }, (errors) =>
        setError(errors.name ?? ''),
      )
    }
    if (!name) return invalid()
    setError('')
    const result = await command.send(
      id ? 'clients/' + id : 'clients',
      id ? { revision: item?.revision, name } : { name },
      id ? 'PATCH' : 'POST',
      invalid,
    )
    if (result) {
      onHeading(id ? 'Cliente atualizado' : 'Cliente cadastrado')
      setSaved(name)
    }
  }
  return (
    <div className="platform-grid">
      <form className="platform-card platform-form" onSubmit={submit} noValidate>
        <h2>Identificação</h2>
        <TextField
          label="Nome do cliente"
          name="name"
          required
          initial={item?.name}
          error={error}
          onChange={(value) => {
            if (error && client.shape.name.safeParse(value).success) setError('')
          }}
        />
        <RevisionFeedback
          issue={command.issue}
          context={context}
          path={id ? 'clients/' + id : null}
          schema={client}
          previousRevision={item?.revision}
          values={(current) => [['Nome', current.name]]}
          onConfirm={(current, form) => {
            if (item) updateUneditedText(form, 'name', item.name, current.name)
            setReviewed(current)
            command.reset()
          }}
        />
        <div className="platform-actions">
          <Button type="submit" disabled={command.busy || requiresReview(command.issue)}>
            {command.busy ? 'Salvando…' : 'Salvar cliente'}
          </Button>
          <ActionLink href={id ? listReturnHref(clientsRoot, id) : catalogRoot} secondary>
            Cancelar
          </ActionLink>
        </div>
      </form>
      <aside className="platform-card">
        <h2>Projeto externo</h2>
        <p>
          Use um cliente existente ao cadastrar o projeto. A classificação fica protegida após a
          primeira movimentação.
        </p>
      </aside>
    </div>
  )
}
export function ProjectEditor({ context, id, onHeading }: EditorProps) {
  const detail = useRead(context, id ? 'projects/' + id : null, project, true)
  if (id && !detail.data) return <ReadFailure {...detail} />
  return <ProjectForm onHeading={onHeading} context={context} item={detail.data} />
}
function ProjectForm({
  context,
  item: initial,
  onHeading,
}: {
  context: string
  item?: Project
  onHeading: (title: string) => void
}) {
  const [reviewed, setReviewed] = useState<Project>()
  const item = reviewed ?? initial
  const formRef = useRef<HTMLFormElement>(null)
  const [code, setCode] = useState(item?.code ?? ''),
    [internal, setInternal] = useState(item?.is_internal ?? false)
  const [customer, setCustomer] = useState<UnitOption | null>(
    item?.client_id && item.client_name ? { id: item.client_id, name: item.client_name } : null,
  )
  const [errors, setErrors] = useState<Record<string, string>>({}),
    [saved, setSaved] = useState('')
  const [verification, setVerification] = useState(''),
    [submitted, setSubmitted] = useState('')
  const command = usePlatformCommand(context, mutationResult, true)
  const query = new URLSearchParams({ code: code.trim(), is_internal: String(internal) })
  if (customer) query.set('client_id', customer.id)
  const eligible = !!code.trim() && (internal || !!customer)
  const checkPath = 'projects?' + query
  const checked = useRead(
    context,
    eligible &&
      (verification === checkPath ||
        (submitted === checkPath && command.issue?.code === 'PROJECT_CODE_TAKEN'))
      ? checkPath
      : null,
    projects,
    true,
  )
  const conflict = !requiresReview(command.issue) && checked.data?.find((p) => p.id !== item?.id)
  const [draftName, setDraftName] = useState(item?.label ?? '')
  const returnFocus = useRef(false)
  useEffect(() => {
    if (conflict) {
      onHeading('Código já cadastrado')
    } else if (returnFocus.current) {
      returnFocus.current = false
      formRef.current?.querySelector<HTMLInputElement>('[name=code]')?.focus()
    }
  }, [conflict, onHeading])
  function editAfterConflict() {
    returnFocus.current = true
    setSubmitted('')
    setVerification('')
    command.reset()
    onHeading('')
  }
  const locked = !!item?.first_used_at
  function invalidate(fields: Record<string, string>) {
    if (formRef.current) showInvalid(formRef.current, fields, setErrors)
  }
  function clearError(field: string) {
    setErrors((previous) => {
      if (!previous[field]) return previous
      const remaining = { ...previous }
      delete remaining[field]
      return remaining
    })
  }
  function review(includeLabel: boolean) {
    const fields: Record<string, string> = {}
    if (!code.trim()) fields.code = 'Informe o código do projeto.'
    const label = String(
      formRef.current ? (new FormData(formRef.current).get('label') ?? '') : '',
    ).trim()
    setDraftName(label)
    if (includeLabel && !label) fields.label = 'Informe o nome do projeto.'
    if (!internal && !customer) fields.client_id = 'Selecione um cliente cadastrado.'
    invalidate(fields)
    return { valid: !Object.keys(fields).length, label }
  }
  function check() {
    if (requiresReview(command.issue)) return
    if (!review(false).valid) return
    if (verification === checkPath) checked.retry()
    setVerification(checkPath)
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (requiresReview(command.issue)) return
    const { valid, label } = review(true)
    if (!valid) return
    setSubmitted(checkPath)
    const data = {
      code: code.trim(),
      label,
      is_internal: internal,
      client_id: internal ? null : customer?.id,
    }
    const result = await command.send(
      item ? 'projects/' + item.id : 'projects',
      item ? { ...data, revision: item.revision } : data,
      item ? 'PATCH' : 'POST',
      (fields) =>
        invalidate(Object.fromEntries(fields.map((field) => [field, 'Confira este campo.']))),
    )
    if (result) setSaved(result.id)
  }
  if (conflict)
    return (
      <div className="platform-grid">
        <section className="platform-card">
          <h2>Dados do projeto</h2>
          <div className="auth-field">
            <label htmlFor="duplicate-code">Código</label>
            <input
              id="duplicate-code"
              value={code}
              readOnly
              aria-invalid="true"
              aria-describedby="duplicate-note"
            />
          </div>
          <div role="alert" className="platform-notice error" id="duplicate-note">
            <strong>Código já utilizado</strong>
            <p>
              {internal
                ? 'Já existe um projeto interno com este código.'
                : (customer?.name ?? 'O cliente') +
                  ' já possui o projeto ' +
                  conflict.code +
                  '.'}{' '}
              Use outro código ou consulte o cadastro.
            </p>
          </div>
          <dl className="platform-fields">
            <div>
              <dt>Cliente</dt>
              <dd>{customer?.name ?? 'Interno'}</dd>
            </div>
            <div>
              <dt>Nome</dt>
              <dd>{draftName || 'Não informado'}</dd>
            </div>
          </dl>
          <div className="platform-actions">
            <ActionLink href={projectsRoot + '/' + conflict.id}>Consultar cadastro</ActionLink>
            <Button variant="outline" onClick={editAfterConflict}>
              Voltar à edição
            </Button>
          </div>
        </section>
        <aside className="platform-card">
          <h2>Pesquisa</h2>
          <p>
            O SGI verifica se o código normalizado é único no cadastro desse cliente ou no conjunto
            de projetos internos.
          </p>
        </aside>
      </div>
    )
  if (saved)
    return (
      <Saved
        message={item ? 'Projeto atualizado' : 'Projeto cadastrado'}
        href={projectsRoot + '/' + saved}
      />
    )
  return (
    <div className="platform-grid">
      <form className="platform-card platform-form" ref={formRef} onSubmit={submit} noValidate>
        <h2>Dados do projeto</h2>
        <div className="auth-field">
          <label htmlFor="catalog-code">Código</label>
          <input
            id="catalog-code"
            name="code"
            required
            value={code}
            onChange={(e) => {
              setCode(e.target.value)
              if (project.shape.code.safeParse(e.target.value).success) clearError('code')
            }}
            aria-invalid={!!errors.code}
            aria-describedby={errors.code ? 'code-error' : undefined}
          />
          {errors.code && (
            <p className="auth-error" id="code-error">
              {errors.code}
            </p>
          )}
        </div>
        <TextField
          label="Nome"
          name="label"
          required
          initial={draftName}
          error={errors.label}
          onChange={(value) => {
            if (project.shape.label.safeParse(value).success) clearError('label')
          }}
        />
        <label className="catalog-check">
          <input
            type="checkbox"
            name="is_internal"
            checked={internal}
            disabled={locked}
            onChange={(e) => {
              setInternal(e.target.checked)
              setCustomer(null)
              if (e.target.checked) clearError('client_id')
            }}
          />
          Projeto interno
        </label>
        {internal || locked ? (
          <div className="auth-field">
            <label htmlFor="fixed-client">Cliente</label>
            <input
              disabled
              id="fixed-client"
              value={internal ? 'Interno' : (customer?.name ?? '')}
              readOnly
            />
          </div>
        ) : (
          <ReferenceField
            context={context}
            path="clients"
            purpose="project"
            schema={options}
            selected={customer}
            onSelect={(option) => {
              setCustomer(option)
              if (option) clearError('client_id')
            }}
            label="Cliente obrigatório"
            name="client_id"
            error={errors.client_id}
          />
        )}
        <RevisionFeedback
          issue={command.issue}
          context={context}
          path={item ? 'projects/' + item.id : null}
          schema={project}
          previousRevision={item?.revision}
          values={(current) => [
            ['Código', current.code],
            ['Nome', current.label],
            ['Classificação', current.is_internal ? 'Interno' : 'Externo'],
            ['Cliente', current.client_name ?? 'Sem cliente'],
            [
              'Vínculo',
              current.first_used_at
                ? 'Cliente e classificação protegidos pelo primeiro uso.'
                : 'Sem utilização.',
            ],
          ]}
          onConfirm={(current, form) => {
            if (!item) return
            updateUneditedText(form, 'label', item.label, current.label)
            setDraftName(String(new FormData(form).get('label') ?? ''))
            if (code === item.code) setCode(current.code)
            if (
              current.first_used_at ||
              (internal === item.is_internal && (customer?.id ?? null) === item.client_id)
            ) {
              setInternal(current.is_internal)
              setCustomer(
                current.client_id && current.client_name
                  ? { id: current.client_id, name: current.client_name }
                  : null,
              )
            }
            setSubmitted('')
            setVerification('')
            setReviewed(current)
            command.reset()
          }}
        />
        <div className="platform-actions">
          <Button type="submit" disabled={command.busy || requiresReview(command.issue)}>
            {command.busy ? 'Salvando…' : 'Salvar projeto'}
          </Button>
          <ActionLink href={item ? listReturnHref(projectsRoot, item.id) : catalogRoot} secondary>
            Cancelar
          </ActionLink>
        </div>
      </form>
      <aside className="platform-card">
        <h2>{locked ? 'Primeiro vínculo' : 'Antes de salvar'}</h2>
        {locked ? (
          <p>
            Cliente e classificação protegidos desde{' '}
            {new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(
              new Date(item.first_used_at!),
            )}
            . Para alterar a classificação, cadastre um novo projeto.
          </p>
        ) : (
          <p>O código pode se repetir entre clientes diferentes e em um projeto interno.</p>
        )}
        {locked && <ActionLink href={projectsRoot + '/new'}>Novo projeto</ActionLink>}
        <button
          type="button"
          className="platform-task-link catalog-verify"
          onClick={check}
          disabled={requiresReview(command.issue)}
        >
          <span>
            Verificar código <small>Consultar projeto em uso</small>
          </span>
          <Image alt="" src="/auth/chevron-right.svg" width={22} height={22} />
        </button>
        {eligible &&
          (verification === checkPath ||
            (submitted === checkPath && command.issue?.code === 'PROJECT_CODE_TAKEN')) &&
          (checked.data ? (
            <p role="status">Código disponível nesta classificação.</p>
          ) : (
            <ReadFailure {...checked} />
          ))}
      </aside>
    </div>
  )
}
