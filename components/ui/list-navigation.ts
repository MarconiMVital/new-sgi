'use client'
import { useEffect, useRef, useState } from 'react'
import { getListPosition, saveListPosition } from '@/lib/list-navigation'

function pickFilters(search: string, allowed: readonly string[]) {
  const current = new URLSearchParams(search)
  const filters = new URLSearchParams()
  for (const key of allowed) {
    const value = current.get(key)
    if (value && value.length <= (key === 'cursor' ? 4096 : 160)) filters.set(key, value)
  }
  return filters
}

// Converter também o detalhe legado, antes de exibir a árvore privada da sessão.
export function upgradeListLocation(context: string) {
  const { pathname, search, hash } = window.location
  const root = pathname.match(
    /^\/(?:workspace\/(?:accounts|employees|departments|units|groups|catalogs\/(?:clients|projects))|platform\/companies)(?=\/|$)/,
  )?.[0]
  if (!root) return
  const keys = ['q', 'cursor', 'status', 'unit_id', 'group_id']
  if (!keys.some((key) => new URLSearchParams(search).has(key))) return
  const filters = pickFilters(search, keys)
  const token = crypto.randomUUID()
  saveListPosition(token, { root, context, filters: filters.toString() })
  window.history.replaceState(window.history.state, '', pathname + '?view=' + token + hash)
}

export function listReturnHref(root: string, id?: string) {
  const reference = new URLSearchParams(window.location.search).get('view')
  const filters =
    reference && /^[\da-f-]{36}$/i.test(reference)
      ? new URLSearchParams({ view: reference })
      : new URLSearchParams()
  return root + (filters.size ? '?' + filters : '') + (id ? '#entry-' + id : '')
}

export function useListNavigation(context: string, root: string, allowed: readonly string[]) {
  const [token] = useState(() => {
    const existing = new URLSearchParams(window.location.search).get('view')
    return existing && getListPosition(existing, context, root) ? existing : crypto.randomUUID()
  })
  const [params, setParams] = useState(() => {
    const prior = getListPosition(token, context, root)
    if (prior) return pickFilters(prior.filters, allowed)
    if (new URLSearchParams(window.location.search).has('view')) return new URLSearchParams()
    return pickFilters(window.location.search, allowed)
  })
  const detailQuery = '?view=' + token
  function update(next: URLSearchParams) {
    saveListPosition(token, { context, root, filters: next.toString() })
    window.history.replaceState(window.history.state, '', root + '?view=' + token)
    setParams(next)
  }
  function remember(rowId: string) {
    const offset = document.getElementById('entry-' + rowId)?.getBoundingClientRect().top
    saveListPosition(token, { context, root, filters: params.toString(), rowId, offset })
    window.history.replaceState(window.history.state, '', root + '?view=' + token)
  }
  return { params, update, detailQuery, remember, position: getListPosition(token, context, root) }
}

export function useListFocus(ready: boolean, position?: { rowId?: string; offset?: number }) {
  const restored = useRef(false)
  useEffect(() => {
    if (!ready || restored.current) return
    restored.current = true
    const hash = window.location.hash.slice(1)
    const id = hash.startsWith('entry-') ? hash : position?.rowId ? 'entry-' + position.rowId : null
    const row = id && document.getElementById(id)
    if (!row) return
    row.focus()
    if (
      position?.offset !== undefined &&
      position.offset >= 0 &&
      position.offset < window.innerHeight
    ) {
      const delta = row.getBoundingClientRect().top - position.offset
      if (delta) window.scrollBy(0, delta)
    }
  }, [ready, position])
}
