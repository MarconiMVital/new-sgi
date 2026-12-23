'use client'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { useListFocus, useListNavigation } from '@/components/ui/list-navigation'
import { Loading, useRead } from '@/components/platform/data'
import { uiRequestList as requestList } from '@/lib/requests/contracts'
import { kindLabels, financeLabels, logisticsLabels, reference } from './model'
import { requestsRoot } from './routes'

const filters = ['scope', 'from', 'to', 'state', 'finance_state'] as const
export function RequestsList({
  context,
  queue,
  org,
  self,
  create,
}: {
  context: string
  queue: boolean
  org: boolean
  self: boolean
  create: boolean
}) {
  const base = queue ? requestsRoot + '/queue' : requestsRoot
  const nav = useListNavigation(context, base, [...filters, 'cursor'])
  const [expanded, setExpanded] = useState(nav.params.size > 0)
  const params = new URLSearchParams(nav.params)
  params.set(
    'scope',
    queue ? 'org' : org ? (params.get('scope') ?? (self ? 'self' : 'org')) : 'self',
  )
  if (queue && !params.has('state')) params.set('state', 'pending')
  const page = useRead(context, 'requests?' + params, requestList, true)
  useListFocus(!!page.data, nav.position)
  function filter(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget),
      next = new URLSearchParams()
    for (const key of filters) {
      const v = data.get(key)
      if (typeof v === 'string' && v) next.set(key, v)
    }
    nav.update(next)
  }
  function cursor(next: string | null) {
    const updated = new URLSearchParams(nav.params)
    if (next) updated.set('cursor', next)
    else updated.delete('cursor')
    nav.update(updated)
  }
  return (
    <div className="request-form">
      <section className="platform-card">
        <div className="request-head">
          <h2>{queue ? 'Pedidos para revisão' : 'Pedidos recentes'}</h2>
          <Button variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            Filtros
          </Button>
        </div>
        {expanded && (
          <form className="request-pair" onSubmit={filter} key={params.toString()}>
            {org && !queue && (
              <label className="auth-field">
                Escopo
                <select name="scope" defaultValue={params.get('scope') ?? 'org'}>
                  <option value="org">Toda a empresa</option>
                  <option value="self">Meus pedidos</option>
                </select>
              </label>
            )}
            <label className="auth-field">
              Ida a partir de
              <input type="date" name="from" defaultValue={params.get('from') ?? ''} />
            </label>
            <label className="auth-field">
              Ida até
              <input type="date" name="to" defaultValue={params.get('to') ?? ''} />
            </label>
            <label className="auth-field">
              Status da logística
              <select name="state" defaultValue={params.get('state') ?? ''}>
                {!queue && <option value="">Todos</option>}
                {Object.entries(logisticsLabels).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="auth-field">
              Status da verba
              <select name="finance_state" defaultValue={params.get('finance_state') ?? ''}>
                <option value="">Todos</option>
                {Object.entries(financeLabels).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <div className="platform-actions">
              <Button type="submit" variant="outline">
                Aplicar filtros
              </Button>
              {nav.params.size > 0 && (
                <Button variant="ghost" onClick={() => nav.update(new URLSearchParams())}>
                  Limpar filtros
                </Button>
              )}
            </div>
          </form>
        )}
        {!page.data ? (
          <Loading error={page.error} retry={page.retry} />
        ) : page.data.length === 0 ? (
          <div role="status">
            <p>
              {nav.params.size
                ? 'Nenhum pedido para estes filtros.'
                : queue
                  ? 'Nenhum pedido aguardando revisão.'
                  : 'Nenhuma solicitação.'}
            </p>
            {nav.params.size > 0 && !expanded && (
              <Button variant="outline" onClick={() => nav.update(new URLSearchParams())}>
                Limpar filtros
              </Button>
            )}
          </div>
        ) : (
          <>
            <table className="platform-table request-table">
              <caption className="sr-only">{queue ? 'Fila da matriz' : 'Solicitações'}</caption>
              <thead>
                <tr>
                  {[
                    'Solicitação',
                    'Origem',
                    'Destino',
                    'Status da logística',
                    'Status da verba',
                  ].map((c) => (
                    <th key={c} scope="col">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {page.data.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">
                      <Link
                        id={'entry-' + r.id}
                        href={requestsRoot + '/' + r.id + nav.detailQuery}
                        onNavigate={() => nav.remember(r.id)}
                      >
                        {reference(r.id)}
                      </Link>
                      <small> · {kindLabels[r.kind ?? 'people']}</small>
                    </th>
                    <td>
                      <span>Origem · </span>
                      {r.origin_label}
                    </td>
                    <td>
                      <span>Destino · </span>
                      {r.destination_label}
                    </td>
                    <td>
                      <span>Status da logística · </span>
                      <strong className={'request-status ' + r.state}>
                        {logisticsLabels[r.state]}
                      </strong>
                    </td>
                    <td>
                      <span>Status da verba · </span>
                      {financeLabels[r.finance_state]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              {page.total} {page.total === 1 ? 'solicitação' : 'solicitações'}
            </p>
          </>
        )}
        {(page.next || nav.params.has('cursor')) && (
          <div className="platform-actions">
            {nav.params.has('cursor') && (
              <Button variant="outline" onClick={() => cursor(null)}>
                Primeira página
              </Button>
            )}
            {page.next && (
              <Button variant="outline" onClick={() => cursor(page.next!)}>
                Próxima página
              </Button>
            )}
          </div>
        )}
      </section>
      {create && (
        <div className="platform-actions">
          <Button asChild>
            <Link href={requestsRoot + '/new'}>Nova solicitação</Link>
          </Button>
        </div>
      )}
    </div>
  )
}
