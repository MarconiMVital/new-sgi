import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { OptionSearch } from '@/components/ui/option-search'
import { Search } from 'lucide-react'
import type { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Loading, useRead } from '@/components/platform/data'
import { type UnitOption } from '@/lib/directory/contracts'

export function TextField({
  name,
  label,
  id = name,
  initial,
  error,
  readOnly,
  autoComplete,
  type = 'text',
  required,
  onBlur,
  onChange,
}: {
  name: string
  id?: string
  label: string
  initial?: string | null
  error?: string
  readOnly?: boolean
  type?: string
  autoComplete?: string
  required?: boolean
  onBlur?: (value: string) => void
  onChange?: (value: string) => void
}) {
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        defaultValue={initial ?? ''}
        readOnly={readOnly}
        required={required}
        onBlur={(event) => onBlur?.(event.currentTarget.value)}
        onChange={onChange && ((event) => onChange(event.currentTarget.value))}
        aria-invalid={!!error}
        aria-describedby={error ? id + '-error' : undefined}
      />
      {error && (
        <p id={id + '-error'} className="auth-error">
          {error}
        </p>
      )}
    </div>
  )
}

export function ReferenceField<T extends UnitOption>({
  context,
  path,
  schema,
  selected,
  onSelect,
  label,
  name,
  description,
  purpose,
  kind,
  optionsVersion,
  collection = 'selectors',
  withRevision,
  required = true,
  error,
}: {
  context: string
  path: string
  schema: z.ZodType<T[]>
  selected: T | null
  onSelect: (option: T | null) => void
  label: string
  name: string
  description?: string
  purpose?: string
  kind?: string
  collection?: 'selectors' | 'requests'
  optionsVersion?: number
  withRevision?: boolean
  required?: boolean
  error?: string
}) {
  const [cursor, setCursor] = useState('')
  const [searching, setSearching] = useState(false)
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 180)
    return () => clearTimeout(timer)
  }, [text])
  function closeSearch(restoreFocus = true) {
    setSearching(false)
    setText('')
    setQuery('')
    setCursor('')
    if (restoreFocus) trigger.current?.focus()
  }
  const params = new URLSearchParams({ limit: '100' })
  if (withRevision) params.set('with_revision', 'true')
  if (kind) params.set('kind', kind)
  if (purpose) params.set('purpose', purpose)
  if (query) params.set('q', query)
  if (cursor) params.set('cursor', cursor)
  const rows = useRead(
    context,
    collection + '/' + path + '?' + params,
    schema,
    true,
    optionsVersion,
  )
  const pending = text.trim() !== query
  const options = pending ? [] : (rows.data ?? [])
  const selectedListed = options.some((row) => row.id === selected?.id)
  return (
    <div
      className="auth-field"
      onBlur={(e) => {
        if (searching && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
          closeSearch(false)
      }}
    >
      <label htmlFor={name}>{label}</label>
      <div className="directory-choice">
        <select
          name={name}
          id={name}
          required={required}
          value={selected?.id ?? ''}
          aria-invalid={!!error}
          aria-describedby={
            [description && name + '-note', error && name + '-error'].filter(Boolean).join(' ') ||
            undefined
          }
          onChange={(e) => onSelect(options.find((row) => row.id === e.target.value) ?? null)}
        >
          <option value="">Selecione</option>
          {selected && (searching || !selectedListed) && (
            <option value={selected.id}>{selected.name}</option>
          )}
          {!searching &&
            options.map((row) => (
              <option value={row.id} key={row.id}>
                {row.name}
              </option>
            ))}
        </select>
        <Button
          variant="outline"
          size="icon"
          ref={trigger}
          aria-label={'Buscar ' + label.toLowerCase()}
          aria-expanded={searching}
          aria-controls={name + '-search-box'}
          onClick={() => (searching ? closeSearch() : setSearching(true))}
        >
          <Search size={18} />
        </Button>
      </div>
      {description && <p id={name + '-note'}>{description}</p>}
      <div className="auth-field platform-city" id={name + '-search-box'} hidden={!searching}>
        {searching && (
          <OptionSearch
            id={name + '-filter'}
            label={'Buscar ' + label.toLowerCase() + ' por nome'}
            text={text}
            options={options}
            optionName={(item) => item.name}
            onText={(value) => {
              setText(value)
              setCursor('')
            }}
            onChoose={(row) => {
              onSelect(row)
              closeSearch()
            }}
            onCancel={closeSearch}
          />
        )}
      </div>
      {error && (
        <p id={name + '-error'} className="auth-error">
          {error}
        </p>
      )}
      {(pending || !rows.data) && (
        <Loading error={pending ? undefined : rows.error} retry={rows.retry} />
      )}
      {!pending && rows.data?.length === 0 && (
        <p role="status">
          {query ? 'Nenhum resultado para esta busca.' : 'Nenhuma opção disponível.'}
        </p>
      )}
      {!pending && rows.next && (
        <Button variant="ghost" onClick={() => setCursor(rows.next!)}>
          Mais opções de {label.toLowerCase()}
        </Button>
      )}
      {cursor && (
        <Button variant="ghost" onClick={() => setCursor('')}>
          Primeiras opções de {label.toLowerCase()}
        </Button>
      )}
    </div>
  )
}

interface CommandIssue {
  message: string
  code?: string
}

export function requiresReview(issue?: CommandIssue) {
  return ['STALE_REVISION', 'LEAD_CONFLICT', 'STATE_CONFLICT', 'PROJECT_IN_USE'].includes(
    issue?.code ?? '',
  )
}

export function CommandFeedback({
  issue,
  onReopen,
  reopenLabel = 'Reabrir cadastro',
}: {
  issue?: CommandIssue
  onReopen?: () => void
  reopenLabel?: string
}) {
  if (!issue) return null
  return (
    <div role="alert" className="platform-notice error">
      <p>{issue.message}</p>
      {requiresReview(issue) && (
        <Button variant="outline" onClick={onReopen ?? (() => window.location.reload())}>
          {reopenLabel}
        </Button>
      )}
    </div>
  )
}

interface RevisionProps<T extends { revision: number }> {
  issue?: CommandIssue
  context: string
  path: string | null
  schema: z.ZodType<T>
  values: (record: T) => [string, string][]
  onConfirm: (record: T, form: HTMLFormElement) => void
  previousRevision?: number
  directory?: boolean
  reopenLabel?: string
}

export function RevisionFeedback<T extends { revision: number }>(props: RevisionProps<T>) {
  const { issue, path } = props
  if (!issue || !requiresReview(issue)) return <CommandFeedback issue={issue} />
  if (!path)
    return (
      <div role="alert" className="platform-notice error">
        <p>{issue.message}</p>
        <p>Para continuar, solicite a revisão a alguém com acesso à consulta do cadastro.</p>
      </div>
    )
  return <CurrentRevision {...props} issue={issue} path={path} />
}

function CurrentRevision<T extends { revision: number }>({
  issue,
  context,
  path,
  schema,
  values,
  onConfirm,
  previousRevision,
  directory = true,
  reopenLabel,
}: RevisionProps<T> & { issue: CommandIssue; path: string }) {
  const [open, setOpen] = useState(false)
  const current = useRead(context, open ? path : null, schema, directory)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (current.data) heading.current?.focus()
  }, [current.data])
  if (!open)
    return (
      <CommandFeedback issue={issue} onReopen={() => setOpen(true)} reopenLabel={reopenLabel} />
    )
  const record = current.data
  if (!record) return <Loading error={current.error} retry={current.retry} />
  if (
    issue.code === 'STALE_REVISION' &&
    previousRevision !== undefined &&
    record.revision <= previousRevision
  )
    return (
      <Loading
        error="A consulta ainda não retornou uma revisão mais recente. Atualize o cadastro para continuar."
        retry={current.retry}
      />
    )
  return (
    <section className="platform-notice warning" aria-label="Revisão do cadastro">
      <h3 ref={heading} tabIndex={-1}>
        Revisão atual {record.revision}
      </h3>
      <dl className="platform-fields">
        {values(record).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p>
        Compare os valores atuais com os do formulário. Após confirmar a revisão, confira seu
        rascunho e salve.
      </p>
      <Button
        variant="outline"
        onClick={(event) => {
          const form = event.currentTarget.form
          if (!form) return
          onConfirm(record, form)
          form.querySelector<HTMLElement>('input:not([disabled]):not([readonly])')?.focus()
        }}
      >
        Confirmar revisão
      </Button>
    </section>
  )
}

export function updateUneditedText(
  form: HTMLFormElement,
  name: string,
  previous: string | null,
  current: string | null,
) {
  const input = form.elements.namedItem(name)
  if (input instanceof HTMLInputElement && input.value === (previous ?? ''))
    input.value = current ?? ''
}
export function focusInvalid(form: HTMLFormElement, fields: Record<string, string>) {
  for (const element of form.elements) {
    if (
      (element instanceof HTMLInputElement ||
        element instanceof HTMLSelectElement ||
        element instanceof HTMLTextAreaElement) &&
      !element.disabled &&
      fields[element.name]
    ) {
      element.focus()
      break
    }
  }
}

// Só revalida campos já apontados pelo formulário. Uma correção não move o foco.
export function reviewField(errors: Record<string, string>, field: string, message?: string) {
  if (!Object.hasOwn(errors, field) || errors[field] === (message ?? '')) return errors
  return { ...errors, [field]: message ?? '' }
}

export function showInvalid(
  form: HTMLFormElement,
  fields: Record<string, string>,
  setErrors: (fields: Record<string, string>) => void,
) {
  // Anexar a descrição antes de mover o foco permite a leitura do primeiro erro.
  flushSync(() => setErrors(fields))
  focusInvalid(form, fields)
}

export function applyServerFields(
  form: HTMLFormElement,
  names: string[],
  setErrors: (fields: Record<string, string>) => void,
) {
  const messages: Record<string, string> = {
    name: 'Confira o nome informado.',
    full_name: 'Confira o nome completo.',
    city: 'Selecione um município disponível no catálogo do IBGE.',
    unit_id: 'Selecione uma unidade disponível.',
    department_id: 'Selecione um setor ativo da empresa.',
    corporate_email: 'Informe um e-mail corporativo válido.',
  }
  const errors = Object.fromEntries(
    names.map((name) => [name, messages[name] ?? 'Confira este campo.']),
  )
  showInvalid(form, errors, setErrors)
}
