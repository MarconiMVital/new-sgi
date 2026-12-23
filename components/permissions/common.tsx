'use client'
import Link from 'next/link'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { OptionSearch } from '@/components/ui/option-search'
import { Button } from '@/components/ui/button'
import { keepDialogFocus } from '@/components/ui/dialog-focus'
import { Loading, useRead } from '@/components/platform/data'
import { member, type Member, type Grant } from '@/lib/permissions/contracts'

export const groupsPath = '/workspace/groups'
export const adminPath = '/workspace/administration'
export const memberRows = member.array()
export const actionLabels: Record<string, string> = {
  'request.create': 'Criar e reenviar solicitação',
  'request.read': 'Consultar solicitação',
  'request.review': 'Decidir logística',
  'trip.usage': 'Registrar uso por projeto',
  'protocol.read': 'Consultar protocolo',
  'protocol.receive': 'Confirmar recebimento',
  'fleet.read': 'Consultar frota',
  'fleet.write': 'Gerenciar veículos',
  'fleet.delete': 'Excluir veículo',
  'service.read': 'Consultar histórico de manutenção',
  'service.write': 'Atualizar manutenção',
  'service.delete': 'Excluir manutenção',
  'plan.write': 'Configurar intervalos preventivos',
  'meter.write': 'Registrar leitura do hodômetro',
  'preventive.settings': 'Configurar alertas preventivos',
  'preventive.alert': 'Consultar alertas preventivos',
  'allowance.decide': 'Avaliar verba individual',
  'settlement.read': 'Consultar prestação',
  'settlement.write': 'Registrar prestação',
  'report.read': 'Consultar relatório',
  'allocation.manage': 'Gerenciar rateio',
  'employee.read': 'Consultar colaboradores',
  'employee.write': 'Manter colaboradores',
  'project.manage': 'Gerenciar projetos',
  'client.manage': 'Gerenciar clientes',
  'audit.read': 'Consultar auditoria',
}
export const scopeLabels: Record<string, string> = {
  own_direct: 'Criação direta pelo titular',
  org: 'Empresa',
  unit: 'Unidade',
  self: 'Próprios registros',
  lead: 'Gestor Geral da matriz',
  party: 'Remetente ou destinatário',
  to: 'Destinatário',
}
export function scopeSummary(grants: Grant[]) {
  return (
    [...new Set(grants.map((g) => scopeLabels[g.scope] ?? g.scope))].join(' · ') || 'Sem concessões'
  )
}
export function ActionLink({
  href,
  children,
  secondary = false,
}: {
  href: string
  children: ReactNode
  secondary?: boolean
}) {
  return (
    <Button variant={secondary ? 'outline' : 'default'} asChild>
      <Link href={href}>{children}</Link>
    </Button>
  )
}
export function Notice({
  title,
  children,
  tone = '',
}: {
  title: string
  children: ReactNode
  tone?: 'warning' | 'ok' | ''
}) {
  return (
    <div className={'platform-notice ' + tone}>
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  )
}
export function ReadFailure({
  error,
  errorCode,
  retry,
}: {
  error?: string
  errorCode?: string
  retry: () => void
}) {
  if (errorCode === 'ACTION_FORBIDDEN' || errorCode === 'NOT_FOUND')
    return (
      <p className="platform-notice error" role="alert">
        {error}
      </p>
    )
  return <Loading error={error} retry={retry} />
}
export function MemberPicker({
  context,
  path,
  label,
  selected,
  onSelect,
}: {
  context: string
  path: string
  label: string
  selected: Member | null
  onSelect: (m: Member | null) => void
}) {
  const [cursor, setCursor] = useState('')
  const [filter, setFilter] = useState('')
  const [searching, setSearching] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const [query, setQuery] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setQuery(filter.trim()), 180)
    return () => clearTimeout(timer)
  }, [filter])
  function closeSearch(restoreFocus = true) {
    setSearching(false)
    setCursor('')
    setFilter('')
    setQuery('')
    if (restoreFocus) trigger.current?.focus()
  }
  const params = new URLSearchParams()
  if (query) params.set('q', query)
  if (cursor) params.set('cursor', cursor)
  const rows = useRead(
    context,
    path + (params.size ? (path.includes('?') ? '&' : '?') + params : ''),
    memberRows,
    true,
  )
  return (
    <div
      className="auth-field permission-picker"
      onBlur={(e) => {
        if (searching && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
          closeSearch(false)
      }}
    >
      <label>
        {label}
        <select
          value={selected?.id ?? ''}
          onChange={(e) => onSelect(rows.data?.find((m) => m.id === e.target.value) ?? null)}
        >
          <option value="">Selecione</option>
          {selected && (searching || !rows.data?.some((m) => m.id === selected.id)) && (
            <option value={selected.id}>
              {selected.full_name} · {selected.unit_name}
            </option>
          )}
          {!searching &&
            rows.data?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.full_name} · {m.unit_name}
              </option>
            ))}
        </select>
      </label>
      {(rows.next || cursor || searching || (rows.data?.length ?? 0) > 12) && (
        <Button
          ref={trigger}
          variant="ghost"
          aria-expanded={searching}
          onClick={() => (searching ? closeSearch() : setSearching(true))}
        >
          Buscar por nome
        </Button>
      )}
      {searching && (
        <OptionSearch
          id={id}
          label="Nome da pessoa"
          text={filter}
          options={filter.trim() === query ? (rows.data ?? []) : []}
          optionName={(m) => m.full_name + ' · ' + m.unit_name}
          onText={(value) => {
            setFilter(value)
            setCursor('')
          }}
          onChoose={(m) => {
            onSelect(m)
            closeSearch()
          }}
          onCancel={closeSearch}
        />
      )}
      {!rows.data && <ReadFailure {...rows} />}
      {rows.data?.length === 0 && (
        <small role="status">
          {query ? 'Nenhum resultado para esta busca.' : 'Nenhuma conta disponível.'}
        </small>
      )}
      <Pagination cursor={cursor} next={rows.next} setCursor={setCursor} />
    </div>
  )
}
export function Pagination({
  cursor,
  next,
  setCursor,
}: {
  cursor: string
  next?: string | null
  setCursor: (v: string) => void
}) {
  if (!cursor && !next) return null
  return (
    <div className="platform-actions">
      {cursor && (
        <Button variant="outline" onClick={() => setCursor('')}>
          Primeira página
        </Button>
      )}
      {next && (
        <Button variant="outline" onClick={() => setCursor(next)}>
          Próxima página
        </Button>
      )}
    </div>
  )
}
export function ConfirmDialog({
  title,
  children,
  busy,
  onCancel,
  onConfirm,
  label,
  issue,
  returnFocus,
  blocked = false,
}: {
  title: string
  children: ReactNode
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
  label: string
  returnFocus?: HTMLElement
  blocked?: boolean
  issue?: ReactNode
}) {
  const titleId = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el = ref.current
    const previous = returnFocus ?? document.activeElement
    el?.showModal()
    cancel.current?.focus()
    return () => {
      el?.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [returnFocus])
  return (
    <dialog
      className="directory-dialog"
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={titleId + '-effect'}
      aria-busy={busy}
      onKeyDown={keepDialogFocus}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onCancel()
      }}
    >
      <h2 id={titleId}>{title}</h2>
      <p id={titleId + '-effect'}>{children}</p>
      {issue}
      <div className="platform-actions">
        <Button ref={cancel} variant="outline" disabled={busy} onClick={onCancel}>
          Cancelar
        </Button>
        <Button variant="destructive" disabled={busy || blocked} onClick={onConfirm}>
          {label}
        </Button>
      </div>
    </dialog>
  )
}
