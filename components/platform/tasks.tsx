'use client'
import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { usage, type Company, type Usage } from '@/lib/platform/contracts'
import { CommandError, Loading, useCompanyCommand, useRead } from './data'
import { companiesPath } from './request'

export function ChangeStatus({
  context,
  item,
  suspend,
  onSaved,
}: {
  context: string
  item: Company
  suspend: boolean
  onSaved: (c: Company) => void
}) {
  const command = useCompanyCommand(context)
  const cancel = useRef<HTMLAnchorElement>(null)
  useEffect(() => cancel.current?.focus(), [])
  const matched = suspend === (item.status === 'active')
  async function confirm() {
    const c = await command.send(
      'companies/' + item.id + '/' + (suspend ? 'suspensions' : 'reactivations'),
      { revision: item.revision },
    )
    if (c) onSaved(c)
  }
  return (
    <section className="platform-form">
      {suspend && (
        <div className="platform-notice warning">
          <strong>Impacto na operação</strong>
          <p>Registros e arquivos serão preservados. As demais empresas continuam operando.</p>
        </div>
      )}
      {!matched && <p role="alert">A situação da empresa mudou.</p>}
      <CommandError issue={command.issue} />
      <div className="platform-actions">
        <Button
          className={suspend ? 'platform-danger' : ''}
          onClick={() => void confirm()}
          disabled={command.busy || !matched}
        >
          {suspend ? 'Confirmar suspensão' : 'Confirmar reativação'}
        </Button>
        <Button asChild variant="outline">
          <Link ref={cancel} href={companiesPath + '/' + item.id}>
            Cancelar
          </Link>
        </Button>
      </div>
    </section>
  )
}

export function adminState(item: Company) {
  if (item.status === 'suspended') return 'Acesso suspenso'
  if (item.activated) return 'Acesso ativado'
  if (item.provisioning_state === 'reconciliation') return 'Conciliação pendente'
  if (item.provisioning_state === 'new') return 'Aguardando primeiro Admin'
  if (item.provisioning_state === 'reserved') return 'Configuração pendente'
  return {
    failed: 'Falha no envio',
    cancelled: 'Envio interrompido',
    uncertain: 'Conciliação do envio pendente',
    none: 'Aguardando envio',
    pending: 'Aguardando envio',
    sending: 'Envio em andamento',
    accepted: 'Aguardando ativação',
  }[item.delivery_state]
}
export function SetupStatus({
  context,
  item,
  onUpdate,
  refresh,
}: {
  context: string
  item: Company
  onUpdate: (c: Company) => void
  refresh: () => void
}) {
  const command = useCompanyCommand(context)
  const suspended = item.status === 'suspended'
  const available = !suspended && !item.activated
  const reserved = item.provisioning_state === 'reserved'
  const retry =
    available &&
    (reserved ||
      (item.provisioning_state === 'complete' &&
        ['failed', 'cancelled'].includes(item.delivery_state)))
  const waiting = available && (reserved || ['pending', 'sending'].includes(item.delivery_state))
  useEffect(() => {
    if (!waiting) return
    let remaining = 24
    const timer = window.setInterval(() => {
      refresh()
      if (--remaining === 0) window.clearInterval(timer)
    }, 3500)
    return () => window.clearInterval(timer)
  }, [waiting, refresh])
  async function resume() {
    const c = await command.send('companies/' + item.id + '/initial-administrator/resume', {
      revision: item.revision,
    })
    if (c) onUpdate(c)
  }
  return (
    <div className="platform-grid">
      <section className="platform-card">
        <h2>Primeiro acesso</h2>
        <p>
          <span
            className={
              'platform-badge ' + (suspended ? 'error' : item.activated ? 'ok' : 'warning')
            }
          >
            {adminState(item)}
          </span>
        </p>
        {suspended && (
          <div className="platform-notice error">
            <strong>Acesso interno bloqueado</strong>
            <p>As contas só poderão iniciar uma sessão após a reativação da empresa.</p>
          </div>
        )}
        {available && reserved && (
          <p>Os dados desta configuração estão reservados e serão reutilizados na retomada.</p>
        )}
        {available && item.delivery_state === 'accepted' && (
          <div className="platform-notice ok">
            <strong>Instruções enviadas</strong>
            <p>
              O primeiro Admin deve verificar o e-mail para ativar a conta e assumir a gestão da
              empresa.
            </p>
          </div>
        )}
        <CommandError issue={command.issue} />
        <div className="platform-actions">
          {retry && (
            <Button disabled={command.busy} onClick={() => void resume()}>
              Retomar configuração
            </Button>
          )}
          {waiting && (
            <Button variant="outline" onClick={refresh}>
              Consultar situação
            </Button>
          )}
          <Button asChild variant={retry ? 'outline' : 'default'}>
            <Link href={companiesPath}>Voltar às empresas</Link>
          </Button>
        </div>
      </section>
      <aside className="platform-card">
        <h2>Proteção da empresa</h2>
        <p>
          {item.provisioning_state === 'complete' && 'O cadastro inicial foi concluído. '}A
          administração interna será feita pela própria empresa.
        </p>
      </aside>
    </div>
  )
}

const categories = {
  vehicle_documents: 'Documentos de veículos',
  maintenance_evidence: 'Comprovantes e notas',
  materials_protocols: 'Protocolos e materiais',
  reports: 'Relatórios',
  fuel_imports: 'Importações de combustível',
  migration_evidence: 'Evidências de migração',
}
const levels = {
  unavailable: 'Percentual indisponível',
  normal: 'Sem alertas',
  info: 'Informação',
  warning: 'Atenção',
  critical: 'Crítico',
}
const counts = new Intl.NumberFormat('pt-BR')
function totals(files: string, bytes: string) {
  return (
    counts.format(BigInt(files)) +
    ' ' +
    (files === '1' ? 'arquivo' : 'arquivos') +
    ' · ' +
    counts.format(BigInt(bytes)) +
    ' bytes'
  )
}
export function UsagePanel({ context, item }: { context: string; item: Company }) {
  const read = useRead(context, 'companies/' + item.id + '/storage-usage', usage)
  if (!read.data) return <Loading error={read.error} retry={read.retry} />
  return <UsageSummary value={read.data} item={item} />
}
export function UsageSummary({ value, item }: { value: Usage; item: Company }) {
  return (
    <div className="platform-grid">
      <section className="platform-card">
        <h2>Armazenamento por categoria</h2>
        {value.measured_at ? (
          <>
            <p>
              Medição de{' '}
              {new Intl.DateTimeFormat('pt-BR', {
                dateStyle: 'short',
                timeStyle: 'short',
                timeZone: 'America/Sao_Paulo',
              }).format(new Date(value.measured_at))}{' '}
              (São Paulo).
            </p>
            <dl className="platform-fields">
              {value.categories.map((row) => (
                <div key={row.category}>
                  <dt>{categories[row.category]}</dt>
                  <dd>{totals(row.file_count, row.total_bytes)}</dd>
                </div>
              ))}
            </dl>
            {value.total_bytes !== null && value.file_count !== null && (
              <div className="platform-notice">
                <strong>{totals(value.file_count, value.total_bytes)}</strong>
                <p>Medição agregada. Não há cota comercial por empresa.</p>
              </div>
            )}
          </>
        ) : (
          <p>Nenhuma medição disponível.</p>
        )}
        <div className="platform-actions">
          <Button asChild>
            <Link href={companiesPath + '/' + item.id}>Voltar à empresa</Link>
          </Button>
        </div>
      </section>
      <aside className="platform-card">
        <h2>Monitoramento</h2>
        <p>
          <span
            className={
              'platform-badge ' +
              { critical: 'error', warning: 'warning', normal: 'ok', unavailable: '', info: '' }[
                value.level
              ]
            }
          >
            {value.level === 'critical'
              ? '⚠ '
              : value.level === 'warning'
                ? '△ '
                : value.level === 'info'
                  ? 'ⓘ '
                  : ''}
            {levels[value.level]}
          </span>
        </p>
        {value.resource_scope === 'shared' && (
          <p>
            Recurso compartilhado
            {value.percent !== null ? ' · ' + counts.format(value.percent) + '%' : ''}
            {value.capacity_bytes !== null
              ? ' de ' + counts.format(BigInt(value.capacity_bytes)) + ' bytes'
              : ''}
            .
          </p>
        )}
        <p>Somente totais e alertas por categoria. Os arquivos ficam com a empresa.</p>
      </aside>
    </div>
  )
}
