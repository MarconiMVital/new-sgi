'use client'
import { useEffect, useState } from 'react'
import { NavigationLinks } from '@/components/directory/navigation-links'
import { Workspace } from '@/components/auth/workspace'
import { Frame } from '@/components/platform/frame'
import { Loading, useRead } from '@/components/platform/data'
import { directoryLinks, workspaceAccess } from '@/components/directory/navigation'
import { accountDetail, openChange } from '@/lib/accounts/contracts'
import type { SessionPermissions } from '@/lib/permissions/contracts'
import type { Scope } from '@/lib/auth/contracts'
import { AccountList, AccountDetail } from './list'
import { LinkAccount, ChangeLogin } from './forms'
import './screens.css'

export type AccountsPage =
  | { mode: 'list' }
  | { mode: 'new'; employeeId?: string }
  | { mode: 'detail' | 'change'; id: string }
const accountsPath = '/workspace/accounts'
export function AccountsWorkspace({ initial, page }: { initial: Scope; page: AccountsPage }) {
  return (
    <Workspace
      initial={initial}
      renderContent={(logout, logoutFailed, permissions, live = initial) => (
        <AccountsScreen
          permissions={permissions}
          initial={live}
          page={page}
          logout={logout}
          logoutFailed={logoutFailed}
        />
      )}
    />
  )
}
export function AccountsScreen({
  initial,
  page,
  logout,
  logoutFailed,
  permissions,
}: {
  initial: Scope
  page: AccountsPage
  logout: () => void
  permissions?: SessionPermissions
  logoutFailed: boolean
}) {
  const admin = permissions?.admin ?? initial.role === 'admin'
  const access = workspaceAccess(permissions ?? { admin, lead: false, actions: [] })
  const context = initial.context
  const detail = useRead(
    context,
    admin && 'id' in page ? 'accounts/' + page.id + '?view=management' : null,
    accountDetail,
    true,
  )
  const reload = detail.retry
  const tracking = openChange(detail.data?.identity_change ?? null)
  useEffect(() => {
    if (!tracking) return
    const timer = setInterval(reload, 3000)
    return () => clearInterval(timer)
  }, [tracking, reload])
  const [result, setResult] = useState('')
  const labels = {
    list: 'Usuários da empresa',
    new: page.mode === 'new' && page.employeeId ? 'Criar conta de acesso' : 'Vincular conta',
    change: 'Alterar e-mail de acesso',
    detail: detail.data?.full_name ?? 'Conta',
  }
  const title = admin ? result || labels[page.mode] : 'Acesso indisponível'
  const company = initial.company_name ?? 'Empresa'
  const descriptions = {
    list: 'Cada conta interna está vinculada a um único colaborador.',
    new:
      page.mode === 'new' && page.employeeId
        ? company + ' · Uma conta para cada colaborador.'
        : 'Uso exclusivo do Admin. Selecione um colaborador desta empresa sem conta.',
    detail: company,
    change: detail.data ? detail.data.full_name + ' · ' + company : company,
  }
  const task = admin && (page.mode === 'change' || (page.mode === 'new' && !!page.employeeId))
  return (
    <Frame
      title={title}
      description={admin ? descriptions[page.mode] : undefined}
      task={task}
      back={accountsPath}
      logout={logout}
      logoutFailed={logoutFailed}
      tenant={{
        notifications: access.notifications,
        company,
        person: initial.employee_name ?? '',
        role: admin ? 'Administrador' : 'Colaborador',
        section: task
          ? page.mode === 'change'
            ? 'Usuários e acessos'
            : 'Administração da empresa'
          : 'Administração',
        navigation: (
          <NavigationLinks
            links={directoryLinks(access, access.clients || access.projects)}
            active={'accounts'}
          />
        ),
      }}
    >
      {!admin ? (
        <p role="alert">Você não tem acesso a esta ação.</p>
      ) : page.mode === 'list' ? (
        <AccountList context={context} />
      ) : page.mode === 'new' ? (
        <LinkAccount context={context} preset={page.employeeId} onTitle={setResult} />
      ) : !detail.data ? (
        <Loading error={detail.error} retry={detail.retry} />
      ) : page.mode === 'detail' ? (
        <AccountDetail
          item={detail.data}
          context={context}
          company={company}
          reload={detail.retry}
        />
      ) : (
        <ChangeLogin
          key={detail.data.id}
          reload={reload}
          context={context}
          item={detail.data}
          onTitle={setResult}
        />
      )}
    </Frame>
  )
}
