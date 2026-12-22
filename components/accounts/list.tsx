'use client'
import { useState } from 'react'
import Link from 'next/link'
import { listReturnHref, useListFocus, useListNavigation } from '@/components/ui/list-navigation'
import { SuccessNotice } from '@/components/ui/feedback'
import { ConfirmDialog } from '@/components/permissions/common'
import { Button } from '@/components/ui/button'
import { Loading, useRead, usePlatformCommand } from '@/components/platform/data'
import { TaskLink } from '@/components/platform/form'
import { TextField, CommandFeedback } from '@/components/directory/fields'
import {
  account,
  accountOptions,
  updateResult,
  openChange,
  changeStatus,
  type ManagedAccount,
} from '@/lib/accounts/contracts'
const rowsSchema = account.array()
const root = '/workspace/accounts'

export function AccountList({ context }: { context: string }) {
  const { params, update, detailQuery, remember, position } = useListNavigation(context, root, [
    'q',
    'unit_id',
    'group_id',
    'cursor',
  ])
  const cursor = params.get('cursor')
  const filters = params.has('q') || params.has('unit_id') || params.has('group_id')
  function setCursor(value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set('cursor', value)
    else next.delete('cursor')
    update(next)
  }
  const rows = useRead(context, 'accounts' + (params.size ? '?' + params : ''), rowsSchema, true)
  useListFocus(!!rows.data, position)
  const options = useRead(context, 'accounts/options', accountOptions, true)
  return (
    <>
      <section className="platform-card">
        <h2>Contas</h2>
        <details className="accounts-filters" open={filters || undefined}>
          <summary>Filtrar contas</summary>
          <form
            key={[params.get('q'), params.get('unit_id'), params.get('group_id')].join('/')}
            className="directory-filter"
            onSubmit={(e) => {
              e.preventDefault()
              const query = new URLSearchParams()
              for (const [key, v] of new FormData(e.currentTarget)) {
                if (typeof v === 'string' && v.trim()) query.set(key, v.trim())
              }
              update(query)
            }}
          >
            <TextField name="q" label="Nome" type="search" initial={params.get('q')} />
            <label className="auth-field">
              Unidade
              <select
                name="unit_id"
                key={String(!!options.data) + String(params.get('unit_id'))}
                defaultValue={params.get('unit_id') ?? ''}
              >
                <option value="">Todas</option>
                {options.data?.units.map((u) => (
                  <option value={u.id} key={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="auth-field">
              Grupo
              <select
                name="group_id"
                key={String(!!options.data) + String(params.get('group_id'))}
                defaultValue={params.get('group_id') ?? ''}
              >
                <option value="">Todos</option>
                {options.data?.groups.map((g) => (
                  <option value={g.id} key={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <Button variant="outline" type="submit">
              Buscar
            </Button>
            {filters && (
              <Button
                variant="ghost"
                type="reset"
                onClick={() => {
                  update(new URLSearchParams())
                }}
              >
                Limpar filtros
              </Button>
            )}
          </form>
          {options.error && <Loading error={options.error} retry={options.retry} />}
        </details>
        {!rows.data ? (
          <Loading error={rows.error} retry={rows.retry} />
        ) : rows.data.length === 0 ? (
          <p role="status">
            {filters ? 'Nenhum resultado para esta busca.' : 'Nenhuma conta vinculada.'}
          </p>
        ) : (
          <table className="platform-table account-table">
            <thead>
              <tr>
                <th scope="col">Nome</th>
                <th scope="col">Unidade</th>
                <th scope="col">Grupo</th>
              </tr>
            </thead>
            <tbody>
              {rows.data.map((item) => (
                <tr key={item.id}>
                  <th scope="row">
                    <Link
                      id={'entry-' + item.id}
                      href={root + '/' + item.id + detailQuery}
                      onNavigate={() => remember(item.id)}
                    >
                      {item.full_name}
                    </Link>
                    {item.missing_report_read && (
                      <div className="platform-badge warning">
                        Financeiro sem consulta a relatórios
                      </div>
                    )}
                  </th>
                  <td>
                    <span>Unidade · </span>
                    {item.unit_name}
                  </td>
                  <td>
                    <span>Grupo · </span>
                    {item.groups.map((g) => g.name).join(' + ') || 'Sem grupo'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {(cursor || rows.next) && (
          <div className="directory-page-controls">
            {cursor && (
              <Button onClick={() => setCursor('')} variant="outline">
                Primeira página
              </Button>
            )}
            {rows.next && (
              <Button onClick={() => setCursor(rows.next!)} variant="outline">
                Próxima página
              </Button>
            )}
          </div>
        )}
      </section>
      <div className="accounts-actions">
        <TaskLink href="/workspace/employees/new">
          Cadastrar colaborador
          <small>Mesmo sem o módulo de RH, você pode cadastrar a pessoa.</small>
        </TaskLink>
        {rows.data?.[0]?.state === 'active' && (
          <TaskLink href={root + '/' + rows.data[0].id + '/change-email'}>
            {rows.data[0].full_name} · Alterar acesso
            <small>Enviar uma verificação ao novo e-mail</small>
          </TaskLink>
        )}
        <div className="platform-actions">
          <Button asChild>
            <Link href={root + '/new'}>Vincular conta</Link>
          </Button>
        </div>
      </div>
    </>
  )
}
export function AccountDetail({
  item,
  company,
  context,
  reload,
}: {
  item: ManagedAccount
  company: string
  context: string
  reload: () => void
}) {
  const command = usePlatformCommand(context, updateResult, true)
  const [review, setReview] = useState<ManagedAccount | null>(null)
  const [saved, setSaved] = useState('')
  const active = item.login_enabled
  const change = item.identity_change
  const open = openChange(change)
  return (
    <section className="platform-card">
      <h2>Conta</h2>
      <div className="platform-fields">
        {[
          ['Colaborador', item.full_name],
          ['Empresa', company],
          ['Unidade', item.unit_name],
          ['Grupos', item.groups.map((g) => g.name).join(' + ') || 'Sem grupo'],
          ['E-mail de acesso', item.email],
          ['Verificação', item.is_verified ? 'Verificada' : 'Pendente de primeiro acesso'],
          ['Acesso à empresa', active ? 'Habilitado' : 'Desabilitado'],
        ].map(([name, value], index) => (
          <TextField
            key={name + '-' + String(value)}
            name={'account-field-' + index}
            label={name!}
            initial={value}
            readOnly
          />
        ))}
      </div>
      {item.missing_report_read && (
        <div className="platform-notice warning">
          <strong>Consulta a relatórios pendente</strong>
          <p>Esta conta do Financeiro está sem permissão de consulta a relatórios.</p>
        </div>
      )}
      {change && (
        <div className="platform-notice" role="status">
          <strong>{changeStatus(change)}</strong>
          <p>{change.target_masked}</p>
          {change.state !== 'confirmed' && (
            <p>
              O login anterior permanece válido.
              {!open && ' Confira o endereço antes de solicitar uma nova troca.'}
            </p>
          )}
        </div>
      )}
      {saved && <SuccessNotice key={saved}>{saved}</SuccessNotice>}
      {!review && <CommandFeedback issue={command.issue} />}
      {review && (
        <ConfirmDialog
          title={
            review.login_enabled
              ? 'Desativar o acesso desta conta?'
              : 'Reativar o acesso desta conta?'
          }
          label={'Confirmar ' + (review.login_enabled ? 'desativação' : 'reativação')}
          busy={command.busy}
          blocked={
            review.revision !== item.revision ||
            (!!command.issue?.code &&
              ['STALE_REVISION', 'LEAD_CONFLICT'].includes(command.issue.code))
          }
          onCancel={() => {
            command.reset()
            setReview(null)
          }}
          issue={
            <CommandFeedback
              issue={
                command.issue ??
                (review.revision !== item.revision
                  ? {
                      code: 'STALE_REVISION',
                      message: 'O cadastro mudou. Revise os dados antes de confirmar.',
                    }
                  : undefined)
              }
              onReopen={() => {
                setReview(null)
                command.reset()
                reload()
              }}
            />
          }
          onConfirm={async () => {
            const r = await command.send(
              'accounts/' + review.id,
              {
                revision: review.revision,
                login_enabled: !review.login_enabled,
                expected_lead: review.lead_impact,
              },
              'PATCH',
            )
            if (r) {
              setReview(null)
              setSaved(
                r.lead_vacated
                  ? 'Acesso desativado. A função de Gestor Geral ficou sem titular.'
                  : 'Situação da conta atualizada.',
              )
              reload()
            }
          }}
        >
          <strong>{review.full_name}</strong>.{' '}
          {review.login_enabled
            ? 'As sessões desta conta na empresa serão encerradas.'
            : 'Um novo login será necessário. Vínculos pendentes ainda exigem primeiro acesso.'}
          {review.login_enabled &&
            review.lead_impact &&
            ' A função de Gestor Geral ficará sem titular nesta empresa.'}
        </ConfirmDialog>
      )}
      <div className="platform-actions">
        {item.state === 'active' && !open && (
          <Button asChild>
            <Link href={root + '/' + item.id + '/change-email'}>Alterar e-mail de acesso</Link>
          </Button>
        )}
        <Button
          variant="outline"
          onClick={() => {
            setSaved('')
            command.reset()
            setReview(item)
          }}
        >
          {active ? 'Desativar acesso' : 'Reativar acesso'}
        </Button>
        <Button variant="outline" asChild>
          <Link href={listReturnHref(root, item.id)}>Ver usuários</Link>
        </Button>
      </div>
    </section>
  )
}
