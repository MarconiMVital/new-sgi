'use client'
import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import Link from 'next/link'
import { Workspace } from '@/components/auth/workspace'
import { Frame } from '@/components/platform/frame'
import { listReturnHref } from '@/components/ui/list-navigation'
import { Button } from '@/components/ui/button'
import { Loading, useRead } from '@/components/platform/data'
import { directoryLinks, workspaceAccess } from '@/components/directory/navigation'
import { NavigationLinks } from '@/components/directory/navigation-links'
import { reference } from '@/components/requests/model'
import { formatBusinessDate } from '@/lib/format'
import { type Scope } from '@/lib/auth/contracts'
import type { SessionPermissions } from '@/lib/permissions/contracts'
import { allowanceDetail, type AllowanceDetail } from '@/lib/allowances/contracts'
import { AllowanceDecision, stateTitle, modeTitle, type DecisionMode } from './detail'
import { AllowanceQueue } from './queue'
import { allowancesRoot, type AllowancePage } from './routes'
import './screens.css'

interface Props {
  initial: Scope
  page: AllowancePage
}
export function AllowanceWorkspace({ initial, page }: Props) {
  return (
    <Workspace
      initial={initial}
      renderContent={(logout, logoutFailed, permissions, live) => (
        <AllowanceScreen initial={live} {...{ page, logout, logoutFailed, permissions }} />
      )}
    />
  )
}

export function AllowanceScreen({
  initial,
  page,
  logout,
  logoutFailed,
  permissions,
}: Props & {
  logout: () => void
  logoutFailed: boolean
  permissions?: SessionPermissions
}) {
  const access = workspaceAccess(permissions ?? { admin: false, lead: false, actions: [] })
  const dashboard = page.mode === 'dashboard'
  const allowed =
    access.allowance_decide || (dashboard && (access.settlement_read || access.settlement_write))
  const heading = useRef<HTMLHeadingElement>(null)
  const [mode, setMode] = useState<DecisionMode>('view')
  const [written, setWritten] = useState<AllowanceDetail>()
  const [attempt, setAttempt] = useState(0)
  const detail = useRead(
    initial.context,
    allowed && page.mode === 'detail' ? 'allowances/' + page.id : null,
    allowanceDetail,
    true,
    attempt,
  )
  const data = written ?? detail.data
  function change(next: DecisionMode) {
    flushSync(() => setMode(next))
    heading.current?.focus()
  }
  const title = !allowed
    ? 'Acesso indisponível'
    : dashboard
      ? 'Painel financeiro'
      : page.mode === 'queue'
        ? 'Verbas individuais'
        : mode !== 'view'
          ? modeTitle[mode]
          : data
            ? stateTitle[data.finance_state]
            : 'Verba individual'
  return (
    <Frame
      title={title}
      headingRef={heading}
      logout={logout}
      logoutFailed={logoutFailed}
      description={
        !allowed
          ? undefined
          : dashboard
            ? access.allowance_decide
              ? 'Revise as verbas individuais da empresa.'
              : 'Consulte suas ações financeiras.'
            : page.mode === 'queue'
              ? 'A decisão financeira é registrada por colaborador.'
              : data &&
                [
                  data.employee_name,
                  reference(data.request_id),
                  data.unit_name,
                  formatBusinessDate(data.departure_date),
                ].join(' · ')
      }
      headingAction={
        dashboard &&
        access.allowance_decide && (
          <Button variant="outline" asChild>
            <Link href={allowancesRoot}>Revisar verbas</Link>
          </Button>
        )
      }
      task={allowed && (mode === 'reject' || mode === 'supplement')}
      back={
        page.mode === 'detail' && mode !== 'view'
          ? listReturnHref(allowancesRoot, page.id)
          : allowancesRoot
      }
      tenant={{
        company: initial.company_name ?? 'Empresa',
        person: initial.employee_name ?? '',
        role: access.allowance_decide ? 'Avaliador de verbas' : 'Financeiro',
        breadcrumb: [initial.company_name, initial.unit_name].filter(Boolean).join(' / '),
        section: 'Financeiro',
        notifications: access.notifications,
        navigation: (
          <NavigationLinks
            active={dashboard ? 'finance' : 'allowances'}
            links={directoryLinks(access, access.clients || access.projects)}
          />
        ),
      }}
    >
      {dashboard && (access.settlement_read || access.settlement_write) && (
        <section className="platform-card">
          <h2>Prestações de contas</h2>
          <div className="platform-actions">
            {access.settlement_read && (
              <Button variant="outline" asChild>
                <Link href="/workspace/settlements">Consultar prestações</Link>
              </Button>
            )}
            {access.settlement_write && (
              <Button asChild>
                <Link href="/workspace/settlements/new">Registrar prestação</Link>
              </Button>
            )}
          </div>
        </section>
      )}
      {!allowed ? (
        <p role="alert">Você não tem acesso às verbas individuais.</p>
      ) : !access.allowance_decide ? null : page.mode !== 'detail' ? (
        <AllowanceQueue context={initial.context} dashboard={dashboard} />
      ) : data ? (
        <AllowanceDecision
          record={data}
          context={initial.context}
          mode={mode}
          change={change}
          saved={(updated) => {
            setWritten(updated)
            change('view')
          }}
          reload={() => {
            setWritten(undefined)
            setAttempt(attempt + 1)
            change('view')
          }}
        />
      ) : (
        <Loading error={detail.error} retry={detail.retry} />
      )}
    </Frame>
  )
}
