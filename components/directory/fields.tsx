import { useEffect, useRef, useState } from 'react'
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
  error?: string
}) {
  const [cursor, setCursor] = useState('')
  const [searching, setSearching] = useState(false)
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null),
    trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (searching) input.current?.focus()
  }, [searching])
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 180)
    return () => clearTimeout(timer)
  }, [text])
  function closeSearch() {
    setSearching(false)
    setText('')
    setQuery('')
    setCursor('')
    trigger.current?.focus()
  }
  const params = new URLSearchParams({ limit: '100' })
  if (purpose) params.set('purpose', purpose)
  if (query) params.set('q', query)
  if (cursor) params.set('cursor', cursor)
  const rows = useRead(context, 'selectors/' + path + '?' + params, schema, true)
  const pending = text.trim() !== query
  const options = pending ? [] : (rows.data ?? [])
  const selectedListed = options.some((row) => row.id === selected?.id)
  return (
    <div className="auth-field">
      <label htmlFor={name}>{label}</label>
      <div className="directory-choice">
        <select
          name={name}
          id={name}
          required
          value={selected?.id ?? ''}
          aria-invalid={!!error}
          aria-describedby={
            [description && name + '-note', error && name + '-error'].filter(Boolean).join(' ') ||
            undefined
          }
          onChange={(e) => onSelect(options.find((row) => row.id === e.target.value) ?? null)}
        >
          <option value="">Selecione</option>
          {selected && !selectedListed && <option value={selected.id}>{selected.name}</option>}
          {options.map((row) => (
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
      <div className="auth-field" id={name + '-search-box'} hidden={!searching}>
        {searching && (
          <>
            <label htmlFor={name + '-filter'}>Buscar {label.toLowerCase()} por nome</label>
            <input
              type="search"
              id={name + '-filter'}
              ref={input}
              value={text}
              maxLength={160}
              onChange={(event) => {
                setText(event.target.value)
                setCursor('')
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  closeSearch()
                }
                if (event.key === 'Enter' || event.key === 'ArrowDown') {
                  event.preventDefault()
                  document.getElementById(name)?.focus()
                }
              }}
            />
          </>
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

export function CommandFeedback({
  issue,
  onReopen,
}: {
  issue?: { message: string; code?: string }
  onReopen?: () => void
}) {
  if (!issue) return null
  return (
    <div role="alert" className="platform-notice error">
      <p>{issue.message}</p>
      {['STALE_REVISION', 'LEAD_CONFLICT', 'STATE_CONFLICT', 'PROJECT_IN_USE'].includes(
        issue.code ?? '',
      ) && (
        <Button variant="outline" onClick={onReopen ?? (() => window.location.reload())}>
          Reabrir cadastro
        </Button>
      )}
    </div>
  )
}
export function focusInvalid(form: HTMLFormElement, fields: Record<string, string>) {
  for (const element of form.elements) {
    if (
      (element instanceof HTMLInputElement || element instanceof HTMLSelectElement) &&
      fields[element.name]
    ) {
      element.focus()
      break
    }
  }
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
  setErrors(errors)
  focusInvalid(form, errors)
}
