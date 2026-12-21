'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useRead, Loading } from '@/components/platform/data'
import { useListNavigation, useListFocus } from '@/components/ui/list-navigation'
import { Button } from '@/components/ui/button'
import { OptionSearch } from '@/components/ui/option-search'
import { reference, money } from '@/components/requests/model'
import { formatBusinessDate } from '@/lib/format'
import { settlementItem, settlementOption } from '@/lib/settlements/contracts'
import { settlementsRoot } from './routes'

const items = settlementItem.array()
const options = settlementOption.array()

export function SettlementSelector({
  context,
  choose,
}: {
  context: string
  choose: (id: string) => void
}) {
  const [search, setSearch] = useState('')
  const [cursor, setCursor] = useState('')
  const params = new URLSearchParams({ purpose: 'settlement' })
  if (search.trim()) params.set('q', search.trim())
  if (cursor) params.set('cursor', cursor)
  const result = useRead(context, 'selectors/allowances?' + params, options, true)
  function reset(value: string) {
    setSearch(value.slice(0, 120))
    setCursor('')
  }
  return (
    <section className="platform-card settlement-picker">
      <h2>Selecionar verba</h2>
      <OptionSearch
        id="settlement-option"
        label="Buscar beneficiário ou código da verba"
        text={search}
        options={result.data ?? []}
        optionName={(v) =>
          v.employee_name +
          ' · ' +
          'Verba ' +
          v.id.slice(0, 8).toUpperCase() +
          ' · ' +
          money(v.authorized_cents)
        }
        onText={reset}
        onChoose={(v) => choose(v.id)}
        onCancel={() => reset('')}
      />
      {!result.data ? (
        <Loading error={result.error} retry={result.retry} />
      ) : !result.data.length ? (
        <p role="status">Nenhuma verba aprovada ou ajustada encontrada.</p>
      ) : null}
      <div className="platform-actions">
        {search && (
          <Button variant="outline" onClick={() => reset('')}>
            Limpar busca
          </Button>
        )}
        {cursor && (
          <Button variant="outline" onClick={() => setCursor('')}>
            Primeira página
          </Button>
        )}
        {result.next && (
          <Button variant="outline" onClick={() => setCursor(result.next!)}>
            Próxima página
          </Button>
        )}
      </div>
    </section>
  )
}

export function SettlementQueue({ context }: { context: string }) {
  const nav = useListNavigation(context, settlementsRoot, ['state', 'month', 'q', 'cursor'])
  const result = useRead(context, 'settlements?' + nav.params, items, true)
  useListFocus(!!result.data, nav.position)
  function filter(key: string, value: string) {
    const p = new URLSearchParams(nav.params)
    p.delete('cursor')
    if (value) p.set(key, value)
    else p.delete(key)
    nav.update(p)
  }
  return (
    <section className="platform-card allowance-list">
      <h2>Fila de prestações</h2>
      <div className="platform-fields settlement-filters">
        <label className="auth-field">
          Beneficiário ou código da verba
          <input
            type="search"
            value={nav.params.get('q') ?? ''}
            maxLength={120}
            onChange={(e) => filter('q', e.target.value)}
          />
        </label>
        <label className="auth-field">
          Competência da saída
          <input
            type="month"
            value={nav.params.get('month') ?? ''}
            onChange={(e) => filter('month', e.target.value)}
          />
        </label>
        <label className="auth-field">
          Situação
          <select
            value={nav.params.get('state') ?? ''}
            onChange={(e) => filter('state', e.target.value)}
          >
            <option value="">Todas</option>
            <option value="pending">Pendente</option>
            <option value="recorded">Registrada</option>
          </select>
        </label>
      </div>
      {!result.data ? (
        <Loading error={result.error} retry={result.retry} />
      ) : result.data.length ? (
        <>
          <p>
            {result.total} {result.total === 1 ? 'verba' : 'verbas'}
          </p>
          <table className="platform-table" aria-label="Prestações por beneficiário">
            <thead>
              <tr>
                {['Beneficiário', 'Logística', 'Saída', 'Situação', 'Autorizado', 'Utilizado'].map(
                  (v) => (
                    <th key={v} scope="col">
                      {v}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {result.data.map((v) => (
                <tr key={v.id}>
                  <th scope="row">
                    <Link
                      id={'entry-' + v.id}
                      href={settlementsRoot + '/' + v.id + nav.detailQuery}
                      onClick={() => nav.remember(v.id)}
                    >
                      {v.employee_name}
                    </Link>
                    <small className="settlement-ref type-code">
                      {v.id.slice(0, 8).toUpperCase()}
                    </small>
                  </th>
                  <td>
                    <span>Logística · </span>
                    {reference(v.request_id)}
                  </td>
                  <td>
                    <span>Saída · </span>
                    {formatBusinessDate(v.departure_date)}
                  </td>
                  <td>
                    <span>Situação · </span>
                    {v.used_cents === null ? 'Pendente' : 'Registrada'}
                  </td>
                  <td>
                    <span>Autorizado · </span>
                    {money(v.authorized_cents)}
                  </td>
                  <td>
                    <span>Utilizado · </span>
                    {v.used_cents === null ? 'Não informado' : money(v.used_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p role="status">
          {nav.params.size
            ? 'Nenhuma prestação corresponde aos filtros.'
            : 'Nenhuma verba aprovada ou ajustada.'}
        </p>
      )}
      <div className="platform-actions">
        {nav.params.size > 0 && (
          <Button variant="outline" onClick={() => nav.update(new URLSearchParams())}>
            Limpar filtros
          </Button>
        )}
        {nav.params.has('cursor') && (
          <Button variant="outline" onClick={() => filter('cursor', '')}>
            Primeira página
          </Button>
        )}
        {result.next && (
          <Button variant="outline" onClick={() => filter('cursor', result.next!)}>
            Próxima página
          </Button>
        )}
      </div>
    </section>
  )
}
