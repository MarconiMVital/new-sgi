'use client'
import { useEffect, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { Workspace } from '@/components/auth/workspace'
import { Frame } from '@/components/platform/frame'
import { Loading, useRead } from '@/components/platform/data'
import { directoryLinks } from '@/components/directory/navigation'
import { accountDetail, openChange } from '@/lib/accounts/contracts'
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
      renderContent={(logout, logoutFailed) => (
        <AccountsScreen initial={initial} page={page} logout={logout} logoutFailed={logoutFailed} />
      )}
    />
  )
}
export function AccountsScreen({
  initial,
  page,
  logout,
  logoutFailed,
}: {
  initial: Scope
  page: AccountsPage
  logout: () => void
  logoutFailed: boolean
}) {
  const admin = initial.role === 'admin'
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
        company,
        person: initial.employee_name ?? '',
        role: admin ? 'Administrador' : 'Colaborador',
        section: task
          ? page.mode === 'change'
            ? 'Usuários e acessos'
            : 'Administração da empresa'
          : 'Administração',
        navigation: directoryLinks({ admin, employee_read: false, employee_write: false }).map(
          (link) => (
            <Link
              className="directory-nav platform-current"
              href={link.path}
              aria-current={link.path === accountsPath ? 'page' : undefined}
              key={link.path}
            >
              <Image alt="" src={link.icon} width={22} height={22} />
              {link.label}
            </Link>
          ),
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
