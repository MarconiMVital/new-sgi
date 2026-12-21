import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import type { ZodType } from 'zod'
import { Button } from '@/components/ui/button'
import { Loading, useRead } from '@/components/platform/data'
import { unit, employee } from '@/lib/directory/contracts'
import { accountLabels, kindLabel } from './forms'
const unitRows = unit.array(),
  employeeRows = employee.array()
export function listFilters() {
  const query = new URLSearchParams(window.location.search)
  const filters = new URLSearchParams()
  for (const key of ['q', 'cursor']) {
    const value = query.get(key)
    if (value && value.length <= 160) filters.set(key, value)
  }
  return filters
}
export function returnToList(area: 'units' | 'employees', id: string) {
  const filters = listFilters()
  return '/workspace/' + area + (filters.size ? '?' + filters : '') + '#entry-' + id
}
export function DirectoryList<T extends { id: string }>({
  context,
  area,
  schema,
  caption,
  columns,
  cells,
  rowAction,
  createLabel,
  basePath,
  searchLabel = 'Buscar por nome',
}: {
  context: string
  area: string
  schema: ZodType<T[]>
  caption: string
  columns: string[]
  cells: (item: T) => ReactNode[]
  rowAction?: (item: T) => ReactNode
  createLabel?: string
  basePath?: string
  searchLabel?: string
}) {
  const root = basePath ?? '/workspace/' + area
  const [params, setParams] = useState(listFilters)
  const [search, setSearch] = useState(params.get('q') ?? '')
  function update(next: URLSearchParams) {
    window.history.replaceState(null, '', root + (next.size ? '?' + next : ''))
    setParams(next)
  }
  const rows = useRead(context, area + (params.size ? '?' + params : ''), schema, true)
  useEffect(() => {
    const id = window.location.hash.slice(1)
    if (rows.data && id.startsWith('entry-')) document.getElementById(id)?.focus()
  }, [rows.data])
  return (
    <>
      <section className="platform-card">
        <h2>{caption}</h2>
        <form
          className="directory-filter"
          onSubmit={(e) => {
            e.preventDefault()
            update(new URLSearchParams(search.trim() ? { q: search.trim() } : {}))
          }}
        >
          <div className="auth-field">
            <label htmlFor="directory-search">{searchLabel}</label>
            <input
              type="search"
              id="directory-search"
              value={search}
              maxLength={160}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline">
            Buscar
          </Button>
          {params.has('q') && (
            <Button
              variant="ghost"
              onClick={() => {
                setSearch('')
                update(new URLSearchParams())
              }}
            >
              Limpar filtro
            </Button>
          )}
        </form>
        {!rows.data ? (
          <Loading error={rows.error} retry={rows.retry} />
        ) : rows.data.length === 0 ? (
          <p role="status">
            {params.has('q') ? 'Nenhum resultado para esta busca.' : 'Nenhum registro disponível.'}
          </p>
        ) : (
          <table className="platform-table">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
                {rowAction && <th scope="col">Ação</th>}
              </tr>
            </thead>
            <tbody>
              {rows.data.map((item) => (
                <tr key={item.id}>
                  {cells(item).map((cell, i) =>
                    i === 0 ? (
                      <th key={columns[i]} scope="row">
                        {rowAction ? (
                          cell
                        ) : (
                          <Link
                            id={'entry-' + item.id}
                            href={root + '/' + item.id + (params.size ? '?' + params : '')}
                          >
                            {cell}
                          </Link>
                        )}
                      </th>
                    ) : (
                      <td key={columns[i]}>
                        <span>{columns[i]} · </span>
                        {cell}
                      </td>
                    ),
                  )}
                  {rowAction && <td>{rowAction(item)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {(rows.next || params.has('cursor')) && (
          <div className="directory-page-controls">
            {params.has('cursor') && (
              <Button
                variant="outline"
                onClick={() => {
                  const p = new URLSearchParams(params)
                  p.delete('cursor')
                  update(p)
                }}
              >
                Primeira página
              </Button>
            )}
            {rows.next && (
              <Button
                variant="outline"
                onClick={() => {
                  const p = new URLSearchParams(params)
                  p.set('cursor', rows.next!)
                  update(p)
                }}
              >
                Próxima página
              </Button>
            )}
          </div>
        )}
      </section>
      {createLabel && (
        <div className="platform-actions directory-list-actions">
          <Button asChild>
            <Link href={root + '/new'}>{createLabel}</Link>
          </Button>
        </div>
      )}
    </>
  )
}
export function UnitList({ context, company }: { context: string; company: string }) {
  return (
    <DirectoryList
      context={context}
      area="units"
      schema={unitRows}
      caption={company}
      columns={['Unidade', 'Tipo', 'Município / UF']}
      cells={(item) => [
        item.name,
        kindLabel(item.kind),
        item.city ? item.city.name + ' / ' + item.city.uf : 'Não informado',
      ]}
      createLabel="Adicionar filial"
    />
  )
}
export function EmployeeList({
  context,
  write,
  admin,
}: {
  context: string
  write: boolean
  admin: boolean
}) {
  return (
    <DirectoryList
      context={context}
      area="employees"
      schema={employeeRows}
      caption="Colaboradores"
      columns={['Nome', 'Unidade', 'Setor', 'Acesso']}
      cells={(item) => [
        item.full_name,
        item.unit_name,
        item.department_name ?? 'Não informado',
        accountLabels[item.account_state],
      ]}
      createLabel={write ? (admin ? 'Novo colaborador' : 'Cadastrar colaborador') : undefined}
    />
  )
}
