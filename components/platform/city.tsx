'use client'
import { useEffect, useId, useRef, useState } from 'react'
import { city, type City } from '@/lib/platform/contracts'
import { useRead, Loading } from './data'
const choices = city.array()

export function CityField({
  context,
  onSelect,
  error,
  initial,
  directory = false,
}: {
  context: string
  onSelect: (city: City | null) => void
  initial?: City | null
  directory?: boolean
  error?: string
}) {
  const [text, setText] = useState(initial ? initial.name + ' / ' + initial.uf : ''),
    [open, setOpen] = useState(false)
  const [query, setQuery] = useState(''),
    [active, setActive] = useState(-1)
  const previous = useRef(initial ?? null)
  const id = useId(),
    input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 180)
    return () => clearTimeout(timer)
  }, [text])
  const found = useRead(
    context,
    open && query
      ? (directory ? 'selectors/municipalities?q=' : 'municipalities?q=') +
          encodeURIComponent(query)
      : null,
    choices,
    directory,
  )
  const items = query === text.trim() ? found.data : undefined
  function choose(c: City) {
    previous.current = c
    setText(c.name + ' / ' + c.uf)
    onSelect(c)
    setOpen(false)
    input.current?.focus()
  }
  return (
    <div
      className="auth-field platform-city"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <label htmlFor={id}>{directory ? 'Catálogo de municípios' : 'Município / UF · IBGE'}</label>
      <input
        id={id}
        name="city"
        ref={input}
        value={text}
        autoComplete="off"
        role="combobox"
        aria-controls={id + '-items'}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-activedescendant={open && items?.[active] ? id + '-' + active : undefined}
        aria-invalid={!!error}
        aria-describedby={error ? id + '-error' : undefined}
        onChange={(e) => {
          setText(e.target.value)
          onSelect(null)
          setOpen(true)
          setActive(-1)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            if (open && previous.current) choose(previous.current)
            e.preventDefault()
            setOpen(false)
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setOpen(true)
            if (items?.length)
              setActive((idx) =>
                e.key === 'ArrowDown' ? Math.min(idx + 1, items.length - 1) : Math.max(0, idx - 1),
              )
          }
          if (open && e.key === 'Enter') {
            e.preventDefault()
            if (items?.[active]) choose(items[active])
          }
        }}
      />
      {error && (
        <p className="auth-error" id={id + '-error'}>
          {error}
        </p>
      )}
      <div
        role="listbox"
        aria-label="Municípios"
        id={id + '-items'}
        hidden={!open}
        className="platform-options"
      >
        {open &&
          items?.map((c, i) => (
            <div
              role="option"
              id={id + '-' + i}
              aria-selected={i === active}
              key={c.code}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(c)}
            >
              {c.name} / {c.uf} <span>{c.code}</span>
            </div>
          ))}
      </div>
      {open && !text.trim() && <p>Digite o nome do município.</p>}
      {open && !!text.trim() && !items && <Loading error={found.error} retry={found.retry} />}
      {open && items?.length === 0 && <p role="status">Nenhum município encontrado.</p>}
    </div>
  )
}
