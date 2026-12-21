'use client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

interface SearchProps<T extends { id: string }> {
  id: string
  label: string
  text: string
  options: T[]
  optionName: (item: T) => string
  onText: (text: string) => void
  onChoose: (item: T) => void
  onCancel: () => void
}

export function useActiveOptionScroll(active: number) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const container = list.current
    const item = container?.children.item(active)
    if (!container || !item) return
    const top = container.getBoundingClientRect().top + container.clientTop
    const bottom = top + container.clientHeight
    const row = item.getBoundingClientRect()
    if (row.bottom > bottom) container.scrollTop += row.bottom - bottom
    else if (row.top < top) container.scrollTop -= top - row.top
  }, [active])
  return list
}

export function OptionSearch<T extends { id: string }>({
  id,
  label,
  text,
  options,
  optionName,
  onText,
  onChoose,
  onCancel,
}: SearchProps<T>) {
  const [activeId, setActiveId] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const active = options.findIndex((item) => item.id === activeId)
  const list = useActiveOptionScroll(active)
  useLayoutEffect(() => {
    const popup = list.current
    if (
      !popup?.closest('dialog[open]') ||
      !popup.showPopover ||
      !globalThis.CSS?.supports('anchor-scope: --sgi-search') ||
      !CSS.supports('top: anchor(bottom)')
    )
      return
    popup.setAttribute('popover', 'manual')
    popup.showPopover()
    return () => {
      popup.hidePopover()
      popup.removeAttribute('popover')
    }
  }, [list])
  useEffect(() => {
    input.current?.focus()
  }, [])
  return (
    <div className="auth-field platform-city directory-search-options">
      <label htmlFor={id}>{label}</label>
      <input
        type="search"
        ref={input}
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded="true"
        aria-controls={id + '-results'}
        maxLength={160}
        value={text}
        aria-activedescendant={active === -1 ? undefined : id + '-option-' + activeId}
        onChange={(e) => {
          setActiveId('')
          onText(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onCancel()
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            const next =
              e.key === 'ArrowDown'
                ? Math.min(options.length - 1, active + 1)
                : Math.max(0, active - 1)
            setActiveId(options[next]?.id ?? '')
          } else if (e.key === 'Enter') {
            e.preventDefault()
            const option = options[active]
            if (option) onChoose(option)
          }
        }}
      />
      <div
        ref={list}
        role="listbox"
        aria-label={'Resultados · ' + label}
        id={id + '-results'}
        className="platform-options"
      >
        {options.map((item) => (
          <div
            key={item.id}
            role="option"
            aria-selected={item.id === activeId}
            id={id + '-option-' + item.id}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChoose(item)}
          >
            {optionName(item)}
          </div>
        ))}
      </div>
    </div>
  )
}
