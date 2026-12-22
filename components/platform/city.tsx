'use client'
import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useActiveOptionScroll } from '@/components/ui/option-search'
import { city, type City } from '@/lib/platform/contracts'
import { useRead, Loading } from './data'
const choices = city.array()

export function CityField({
  context,
  onSelect,
  error,
  initial,
  directory = false,
  catalog = false,
}: {
  context: string
  onSelect: (city: City | null) => void
  initial?: City | null
  directory?: boolean
  catalog?: boolean
  error?: string
}) {
  const [text, setText] = useState(initial ? initial.name + ' / ' + initial.uf : ''),
    [open, setOpen] = useState(false)
  const [query, setQuery] = useState(''),
    [active, setActive] = useState(-1)
  const [uf, setUf] = useState(''),
    [cursor, setCursor] = useState('')
  const previous = useRef(initial ?? null)
  const id = useId(),
    input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 180)
    return () => clearTimeout(timer)
  }, [text])
  const hasFilter = !!text.trim() || (catalog && !!uf)
  const searchOpen = open && hasFilter
  const settled = query === text.trim()
  const found = useRead(
    context,
    searchOpen && settled
      ? (directory ? 'selectors/municipalities?q=' : 'municipalities?q=') +
          encodeURIComponent(query) +
          (catalog
            ? '&purpose=unit' +
              (uf ? '&uf=' + encodeURIComponent(uf) : '') +
              (cursor ? '&cursor=' + encodeURIComponent(cursor) : '')
            : '')
      : null,
    choices,
    directory,
  )
  const items = found.data
  const list = useActiveOptionScroll(open && items?.[active] ? active : -1)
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
      {catalog && (
        <details>
          <summary>Filtrar por UF</summary>
          <label htmlFor={id + '-uf'}>UF</label>
          <select
            id={id + '-uf'}
            value={uf}
            onChange={(e) => {
              setUf(e.target.value)
              setCursor('')
              setOpen(true)
              setActive(-1)
              input.current?.focus()
            }}
          >
            <option value="">Todas as UFs</option>
            {'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'
              .split(' ')
              .map((state) => (
                <option key={state}>{state}</option>
              ))}
          </select>
        </details>
      )}
      <label htmlFor={id}>
        {catalog ? 'Município' : directory ? 'Catálogo de municípios' : 'Município / UF · IBGE'}
      </label>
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
          setCursor('')
          onSelect(null)
          setOpen(true)
          setActive(-1)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.stopPropagation()
            if (previous.current) choose(previous.current)
            else setText('')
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
        ref={list}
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
      {open && found.cursorRestarted && (
        <p role="status">A ordenação mudou. Exibindo a primeira página.</p>
      )}
      {catalog && open && (found.next || cursor) && (
        <div className="platform-actions">
          {cursor && (
            <Button
              variant="ghost"
              onClick={() => {
                setCursor('')
                setActive(-1)
                input.current?.focus()
              }}
            >
              Primeira página
            </Button>
          )}
          {found.next && (
            <Button
              variant="ghost"
              onClick={() => {
                setCursor(found.next!)
                setActive(-1)
                input.current?.focus()
              }}
            >
              Mais municípios
            </Button>
          )}
        </div>
      )}
      {open && !hasFilter && <p>Digite o nome do município.</p>}
      {searchOpen && !items && <Loading error={found.error} retry={found.retry} />}
      {open && items?.length === 0 && <p role="status">Nenhum município encontrado.</p>}
    </div>
  )
}
