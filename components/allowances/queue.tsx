'use client'
import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { z } from 'zod'
import { Loading, useRead } from '@/components/platform/data'
import { Button } from '@/components/ui/button'
import { useListFocus, useListNavigation } from '@/components/ui/list-navigation'
import { money, reference } from '@/components/requests/model'
import {
  allowanceCategory,
  allowanceItem,
  type AllowanceCategory,
} from '@/lib/allowances/contracts'
import { formatBusinessDate } from '@/lib/format'
import { allowancesRoot } from './routes'

const categories: Record<AllowanceCategory, string> = {
  awaiting_finance: 'Aguardando avaliação',
  pending_settlement: 'Prestação pendente',
  recorded_settlement: 'Prestação registrada',
  rejected: 'Verbas reprovadas',
  none: 'Pedidos sem verba',
}
const items = z.array(allowanceItem)
const approvalDate = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
})

export function AllowanceQueue({
  context,
  dashboard = false,
}: {
  context: string
  dashboard?: boolean
}) {
  const nav = useListNavigation(context, dashboard ? '/workspace/finance' : allowancesRoot, [
    'category',
    'cursor',
  ])
  const category = dashboard
    ? 'awaiting_finance'
    : (allowanceCategory.safeParse(nav.params.get('category')).data ?? 'awaiting_finance')
  const params = new URLSearchParams({ category })
  if (dashboard) params.set('limit', '3')
  else if (nav.params.get('cursor')) params.set('cursor', nav.params.get('cursor')!)
  const result = useRead(context, 'allowances?' + params, items, true)
  useListFocus(!!result.data, nav.position)
  const label = useRef<HTMLHeadingElement>(null)
  const restore = useRef(true)
  useEffect(() => {
    if (dashboard || !result.data || !restore.current) return
    restore.current = false
    const entry = nav.position?.rowId ?? window.location.hash.match(/^#entry-([\da-f-]{36})$/i)?.[1]
    if (entry && !document.getElementById('entry-' + entry)) label.current?.focus()
  }, [dashboard, result.data, nav.position?.rowId])
  const loading = (
    <Loading
      error={
        result.error ??
        (result.data ? 'Não foi possível carregar os totais das verbas.' : undefined)
      }
      retry={result.retry}
    />
  )
  const rows = result.data
  if (dashboard) {
    if (!rows || !result.counts || result.pendingCents === undefined) return loading
    return (
      <div className="allowance-dashboard">
        <dl className="allowance-metrics">
          <div className="platform-card">
            <dt>Em avaliação</dt>
            <dd>
              {result.counts.awaiting_finance}
              <small>Todas as competências</small>
            </dd>
          </div>
          <div className="platform-card">
            <dt>Valor em análise</dt>
            <dd>
              {money(result.pendingCents)}
              <small>Competência atual</small>
            </dd>
          </div>
        </dl>
        <section className="platform-card">
          <h2>Prioridades da área</h2>
          {rows.length ? (
            rows.map((row) => (
              <Link
                key={row.id}
                href={allowancesRoot + '/' + row.id}
                className="platform-task-link"
              >
                <span>
                  {reference(row.request_id)} · {row.employee_name}
                </span>
                <ChevronRight size={18} aria-hidden />
              </Link>
            ))
          ) : (
            <p>Nenhuma verba aguardando avaliação.</p>
          )}
        </section>
      </div>
    )
  }
  return (
    <section className="platform-card allowance-list">
      <div className="platform-list-heading">
        <h2 ref={label} tabIndex={-1}>
          {categories[category]}
        </h2>
        <label className="platform-filter">
          Situação
          <select
            value={category}
            onChange={(e) => nav.update(new URLSearchParams({ category: e.target.value }))}
          >
            {allowanceCategory.options.map((key) => (
              <option value={key} key={key}>
                {categories[key]}
                {result.counts && ' (' + result.counts[key] + ')'}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!rows || !result.counts || result.pendingCents === undefined ? (
        loading
      ) : !rows.length ? (
        <p>Nenhum registro nesta situação.</p>
      ) : (
        <table className="platform-table" aria-label={categories[category]}>
          <thead>
            <tr>
              {(category === 'none'
                ? ['Logística', 'Filial', 'Logística aprovada', 'Saída']
                : [
                    'Colaborador',
                    'Logística',
                    'Filial',
                    'Logística aprovada',
                    'Saída',
                    'Valor revisado',
                  ]
              ).map((s) => (
                <th key={s} scope="col">
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">
                  {category === 'none' ? (
                    reference(row.request_id)
                  ) : (
                    <Link
                      href={allowancesRoot + '/' + row.id + nav.detailQuery}
                      id={'entry-' + row.id}
                      onClick={() => nav.remember(row.id)}
                    >
                      {row.employee_name}
                    </Link>
                  )}
                </th>
                {category !== 'none' && (
                  <td>
                    <span>Logística · </span>
                    {reference(row.request_id)}
                  </td>
                )}
                <td>
                  <span>Filial · </span>
                  {row.unit_name}
                </td>
                <td>
                  <span>Logística aprovada · </span>
                  {row.logistics_approved_at === null ? (
                    'Não identificada'
                  ) : (
                    <time dateTime={row.logistics_approved_at}>
                      {approvalDate.format(new Date(row.logistics_approved_at))}
                    </time>
                  )}
                </td>
                <td>
                  <span>Saída · </span>
                  <time dateTime={row.departure_date}>
                    {formatBusinessDate(row.departure_date)}
                  </time>
                </td>
                {category !== 'none' && (
                  <td>
                    <span>Valor revisado · </span>
                    {row.reviewed_cents === null ? 'Não informado' : money(row.reviewed_cents)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(result.next || params.has('cursor')) && (
        <div className="platform-actions">
          {params.has('cursor') && (
            <Button variant="outline" onClick={() => nav.update(new URLSearchParams({ category }))}>
              Primeira página
            </Button>
          )}
          {result.next && (
            <Button
              variant="outline"
              onClick={() => nav.update(new URLSearchParams({ category, cursor: result.next! }))}
            >
              Próxima página
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
