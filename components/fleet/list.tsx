'use client'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { vehicle, fleetFacets } from '@/lib/fleet/contracts'
import { useRead, Loading } from '@/components/platform/data'
import { Button } from '@/components/ui/button'
import { useListFocus, useListNavigation } from '@/components/ui/list-navigation'
import { fleetRoot } from './routes'

const rows = vehicle.array()
const filters = [
  'plate',
  'unit_id',
  'municipality',
  'project_id',
  'client_id',
  'is_internal',
] as const
export function projectLabel(p: { code: string; label: string; client_name: string | null }) {
  return [p.code, p.label, p.client_name ?? 'Interno'].join(' · ')
}

function Filter({
  label,
  name,
  initial,
  options,
}: {
  label: string
  name: string
  initial: string | null
  options: { id: string; name: string }[]
}) {
  return (
    <label className="auth-field">
      {label}
      <select name={name} defaultValue={initial ?? ''}>
        <option value="">Todos</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  )
}

export function FleetList({ context, write }: { context: string; write: boolean }) {
  const nav = useListNavigation(context, fleetRoot, [...filters, 'cursor'])
  const params = nav.params
  const [open, setOpen] = useState(filters.some((k) => params.has(k)))
  const facets = useRead(context, open ? 'vehicles/facets' : null, fleetFacets, true)
  const page = useRead(context, 'vehicles?' + params, rows, true)
  useListFocus(!!page.data, nav.position)
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = new URLSearchParams()
    const data = new FormData(event.currentTarget)
    for (const key of filters) {
      const value = String(data.get(key) ?? '').trim()
      if (value) next.set(key, value)
    }
    nav.update(next)
  }
  function move(cursor: string) {
    const next = new URLSearchParams(params)
    if (cursor) next.set('cursor', cursor)
    else next.delete('cursor')
    nav.update(next)
  }
  const active = filters.some((k) => params.has(k))
  return (
    <div className="platform-form fleet-stack">
      <section className="platform-card">
        <div className="fleet-section-head">
          <h2>Veículos</h2>
          <Button variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
            Filtros{active ? ' ativos' : ''}
          </Button>
        </div>
        {open &&
          (facets.data ? (
            <form className="fleet-filters" key={params.toString()} onSubmit={apply}>
              <label className="auth-field">
                Placa
                <input name="plate" type="search" defaultValue={params.get('plate') ?? ''} />
              </label>
              <Filter
                label="Unidade"
                name="unit_id"
                initial={params.get('unit_id')}
                options={facets.data.units}
              />
              <Filter
                label="Município"
                name="municipality"
                initial={params.get('municipality')}
                options={facets.data.municipalities.map((c) => ({
                  id: c.ibge_code,
                  name: c.name + ' / ' + c.uf,
                }))}
              />
              <Filter
                label="Projeto"
                name="project_id"
                initial={params.get('project_id')}
                options={facets.data.projects.map((p) => ({ id: p.id, name: projectLabel(p) }))}
              />
              <Filter
                label="Cliente"
                name="client_id"
                initial={params.get('client_id')}
                options={facets.data.clients}
              />
              <Filter
                label="Classificação do projeto"
                name="is_internal"
                initial={params.get('is_internal')}
                options={[
                  { id: 'true', name: 'Interno' },
                  { id: 'false', name: 'De cliente' },
                ]}
              />
              <div className="platform-actions">
                <Button type="submit">Aplicar filtros</Button>
                <Button variant="outline" onClick={() => nav.update(new URLSearchParams())}>
                  Limpar filtros
                </Button>
              </div>
            </form>
          ) : (
            <Loading error={facets.error} retry={facets.retry} />
          ))}
        {!page.data ? (
          <Loading error={page.error} retry={page.retry} />
        ) : (
          <>
            <p role="status">
              {page.total ?? page.data.length}{' '}
              {(page.total ?? page.data.length) === 1 ? 'veículo' : 'veículos'}
            </p>
            {page.data.length ? (
              <table className="platform-table" aria-label="Veículos ativos">
                <thead>
                  <tr>
                    {['Placa', 'Modelo', 'Unidade', 'Propriedade'].map((label) => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {page.data.map((v) => (
                    <tr key={v.id}>
                      <th scope="row">
                        <Link
                          id={'entry-' + v.id}
                          onClick={() => nav.remember(v.id)}
                          href={fleetRoot + '/' + v.id + nav.detailQuery}
                        >
                          {v.plate}
                        </Link>
                      </th>
                      <td>
                        <span>Modelo · </span>
                        {v.model}
                      </td>
                      <td>
                        <span>Unidade · </span>
                        {v.unit_name}
                      </td>
                      <td>
                        <span>Propriedade · </span>
                        {v.ownership_label}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p>
                {active
                  ? 'Nenhum veículo encontrado com estes filtros.'
                  : 'Nenhum veículo cadastrado.'}
              </p>
            )}
            <div className="directory-page-controls">
              {params.has('cursor') && (
                <Button variant="outline" onClick={() => move('')}>
                  Primeira página
                </Button>
              )}
              {page.next != null && (
                <Button variant="outline" onClick={() => move(page.next!)}>
                  Próxima página
                </Button>
              )}
              {active && !page.data.length && (
                <Button variant="soft" onClick={() => nav.update(new URLSearchParams())}>
                  Remover filtros
                </Button>
              )}
            </div>
          </>
        )}
      </section>
      {write && (
        <div className="platform-actions">
          <Button asChild>
            <Link href={fleetRoot + '/new' + nav.detailQuery}>Cadastrar veículo</Link>
          </Button>
        </div>
      )}
    </div>
  )
}
