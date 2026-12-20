'use client'
import { useState } from 'react'
import Link from 'next/link'
import { company } from '@/lib/platform/contracts'
import { Button } from '@/components/ui/button'
import { Loading, useRead } from './data'
import { companiesPath } from './request'
const list = company.array()
export function formatCnpj(cnpj: string | null) {
  return cnpj?.replace(/^(..)(...)(...)(....)(..)$/, '$1.$2.$3/$4-$5') ?? 'Não informado'
}
export function Status({ status }: { status: 'active' | 'suspended' }) {
  return (
    <span className={'platform-badge ' + (status === 'active' ? 'ok' : 'error')}>
      {status === 'active' ? 'Ativa' : 'Suspensa'}
    </span>
  )
}

export function CompanyList({ context }: { context: string }) {
  const [params, setParams] = useState(() => new URLSearchParams(window.location.search))
  function filter(next: URLSearchParams) {
    window.history.replaceState(null, '', companiesPath + (next.size ? '?' + next : ''))
    setParams(next)
  }
  const rows = useRead(context, 'companies' + (params.size ? '?' + params : ''), list)
  return (
    <>
      <section className="platform-card">
        <div className="platform-list-heading">
          <h2>Empresas cadastradas</h2>
          <label className="platform-filter">
            Situação{' '}
            <select
              value={params.get('status') ?? ''}
              onChange={(e) =>
                filter(new URLSearchParams(e.target.value ? { status: e.target.value } : {}))
              }
            >
              <option value="">Todas</option>
              <option value="active">Ativas</option>
              <option value="suspended">Suspensas</option>
            </select>
          </label>
        </div>
        {!rows.data ? (
          <Loading error={rows.error} retry={rows.retry} />
        ) : rows.data.length === 0 ? (
          <div role="status">
            {params.size ? (
              <>
                <p>Nenhuma empresa encontrada.</p>
                <Button variant="ghost" onClick={() => filter(new URLSearchParams())}>
                  Limpar filtro
                </Button>
              </>
            ) : (
              <p>Nenhuma empresa cadastrada.</p>
            )}
          </div>
        ) : (
          <table className="platform-table">
            <thead>
              <tr>
                <th>Nome</th>
                <th>CNPJ</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {rows.data.map((c) => (
                <tr key={c.id}>
                  <th scope="row">
                    <Link href={companiesPath + '/' + c.id}>{c.name}</Link>
                  </th>
                  <td>
                    <span>CNPJ · </span>
                    {formatCnpj(c.cnpj)}
                  </td>
                  <td>
                    <span>Situação · </span>
                    <Status status={c.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {(rows.next || params.has('cursor')) && (
          <div className="platform-actions">
            {params.has('cursor') && (
              <Button
                variant="outline"
                onClick={() => {
                  const p = new URLSearchParams(params)
                  p.delete('cursor')
                  filter(p)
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
                  filter(p)
                }}
              >
                Próxima página
              </Button>
            )}
          </div>
        )}
      </section>
      <div className="platform-actions">
        <Button asChild>
          <Link href={companiesPath + '/new'}>Cadastrar empresa</Link>
        </Button>
      </div>
    </>
  )
}
