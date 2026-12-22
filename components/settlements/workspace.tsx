'use client'
import { useRef, useState } from 'react'
import Link from 'next/link'
import { flushSync } from 'react-dom'
import { Workspace } from '@/components/auth/workspace'
import { Frame } from '@/components/platform/frame'
import { Loading, useRead } from '@/components/platform/data'
import { workspaceAccess, directoryLinks } from '@/components/directory/navigation'
import { NavigationLinks } from '@/components/directory/navigation-links'
import { Button } from '@/components/ui/button'
import { listReturnHref } from '@/components/ui/list-navigation'
import { reference } from '@/components/requests/model'
import { formatBusinessDate } from '@/lib/format'
import { settlementDetail, settlementOption } from '@/lib/settlements/contracts'
import type { Scope } from '@/lib/auth/contracts'
import type { SessionPermissions } from '@/lib/permissions/contracts'
import { SettlementQueue, SettlementSelector } from './list'
import { SettlementHistory } from './summary'
import { SettlementEditor } from './editor'
import { settlementsRoot, type SettlementPage } from './routes'
import '@/components/allowances/screens.css'
import './screens.css'

interface Props {
  initial: Scope
  page: SettlementPage
}
const options = settlementOption.array()
export function SettlementWorkspace({ initial, page }: Props) {
  return (
    <Workspace
      initial={initial}
      renderContent={(logout, logoutFailed, permissions, live) => (
        <SettlementScreen
          key={live.context}
          initial={live}
          {...{ page, logout, logoutFailed, permissions }}
        />
      )}
    />
  )
}

export function SettlementScreen({
  initial,
  page,
  logout,
  logoutFailed,
  permissions,
}: Props & { logout: () => void; logoutFailed: boolean; permissions?: SessionPermissions }) {
  const access = workspaceAccess(permissions ?? { admin: false, lead: false, actions: [] })
  const [selected, setSelected] = useState<string>()
  const [caption, setCaption] = useState('')
  const [lost, setLost] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const writing = page.mode === 'select' || page.mode === 'edit'
  const allowed = !lost && (writing ? access.settlement_write : access.settlement_read)
  const editId = page.mode === 'edit' ? page.id : selected
  const option = useRead(
    initial.context,
    allowed && writing && editId ? 'selectors/allowances?purpose=settlement&id=' + editId : null,
    options,
    true,
  )
  const current = option.data?.find((v) => v.id === editId)
  const readId = page.mode === 'detail' ? page.id : editId
  const detail = useRead(
    initial.context,
    allowed && access.settlement_read && readId ? 'allowances/' + readId + '/settlements' : null,
    settlementDetail,
    true,
  )
  const exit = access.settlement_read
    ? listReturnHref(settlementsRoot, editId ?? (page.mode === 'detail' ? page.id : undefined))
    : '/workspace/finance'
  const editHref =
    page.mode === 'detail'
      ? listReturnHref(settlementsRoot + '/new/' + page.id)
      : settlementsRoot + '/new'
  const title = !allowed
    ? 'Acesso indisponível'
    : writing
      ? caption ||
        (!editId
          ? 'Selecionar verba'
          : current?.used_cents != null
            ? 'Conferência da prestação'
            : 'Prestação de contas')
      : page.mode === 'list'
        ? 'Prestações de contas'
        : 'Histórico da prestação'
  return (
    <Frame
      {...{ title, logout, logoutFailed }}
      headingRef={heading}
      task={allowed && writing}
      back={exit}
      description={
        !allowed
          ? undefined
          : writing
            ? current &&
              [
                current.employee_name,
                detail.data
                  ? reference(detail.data.request_id)
                  : 'Verba ' + current.id.slice(0, 8).toUpperCase(),
                detail.data && 'Saída em ' + formatBusinessDate(detail.data.departure_date),
              ]
                .filter(Boolean)
                .join(' · ')
            : detail.data &&
              [
                detail.data.employee_name,
                reference(detail.data.request_id),
                'Saída em ' + formatBusinessDate(detail.data.departure_date),
              ].join(' · ')
      }
      headingAction={
        allowed &&
        access.settlement_write &&
        (page.mode === 'list' || page.mode === 'detail') && (
          <Button asChild>
            <Link href={editHref}>
              {page.mode === 'detail' && detail.data?.used_cents != null
                ? 'Atualizar prestação'
                : 'Registrar prestação'}
            </Link>
          </Button>
        )
      }
      tenant={{
        company: initial.company_name ?? 'Empresa',
        person: initial.employee_name ?? '',
        role: 'Financeiro',
        section: 'Financeiro',
        breadcrumb: [initial.company_name, initial.unit_name].filter(Boolean).join(' / '),
        navigation: (
          <NavigationLinks
            active="settlements"
            links={directoryLinks(access, access.clients || access.projects)}
          />
        ),
      }}
    >
      {!allowed ? (
        <p role="alert">Você não tem acesso a esta prestação.</p>
      ) : page.mode === 'list' ? (
        <SettlementQueue context={initial.context} />
      ) : page.mode === 'detail' ? (
        detail.data ? (
          <SettlementHistory record={detail.data} />
        ) : (
          <Loading error={detail.error} retry={detail.retry} />
        )
      ) : !editId ? (
        <SettlementSelector
          context={initial.context}
          choose={(id) => {
            setCaption('')
            setSelected(id)
            heading.current?.focus()
          }}
        />
      ) : current ? (
        <SettlementEditor
          key={current.id}
          initial={current}
          context={initial.context}
          actor={initial.employee_name ?? 'Financeiro'}
          canDecide={access.allowance_decide}
          finalCents={detail.data?.final_cents}
          title={(s) => {
            flushSync(() => setCaption(s))
            heading.current?.focus()
          }}
          close={() => {
            window.location.assign(exit)
          }}
          lost={() => setLost(true)}
        />
      ) : option.data ? (
        <p role="alert">Verba indisponível para prestação.</p>
      ) : (
        <Loading error={option.error} retry={option.retry} />
      )}
    </Frame>
  )
}
