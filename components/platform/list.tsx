'use client'
import { useListFocus, useListNavigation } from '@/components/ui/list-navigation'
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
  const {
    params,
    update: filter,
    remember,
    detailQuery,
    position,
  } = useListNavigation(context, companiesPath, ['status', 'cursor'])
  const rows = useRead(context, 'companies' + (params.size ? '?' + params : ''), list)
  useListFocus(!!rows.data, position)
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
                <th scope="col">Nome</th>
                <th scope="col">CNPJ</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {rows.data.map((c) => (
                <tr key={c.id}>
                  <th scope="row">
                    <Link
                      id={'entry-' + c.id}
                      href={companiesPath + '/' + c.id + detailQuery}
                      onNavigate={() => remember(c.id)}
                    >
                      {c.name}
                    </Link>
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
