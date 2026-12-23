'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavigationLinks } from '@/components/directory/navigation-links'
import { Workspace } from '@/components/auth/workspace'
import { Frame } from '@/components/platform/frame'
import { useRead } from '@/components/platform/data'
import { directoryLinks, workspaceAccess } from '@/components/directory/navigation'
import { group, type SessionPermissions } from '@/lib/permissions/contracts'
import { unit } from '@/lib/directory/contracts'
import type { Scope } from '@/lib/auth/contracts'
import { ActionLink, ReadFailure, actionLabels, adminPath, scopeLabels } from './common'
import { GroupEditor, GroupList, GroupMembers, type Completed } from './groups'
import { AdminHub, Administrators, FinancialPermissions, Lead } from './authorities'
import './screens.css'

type Mode =
  | 'groups'
  | 'new'
  | 'edit'
  | 'members'
  | 'administration'
  | 'administrators'
  | 'lead'
  | 'financial-permissions'
export interface PermissionsPage {
  mode: Mode
  id?: string
}
const titles: Record<Mode, string> = {
  groups: 'Grupos e permissões',
  new: 'Criar grupo',
  edit: 'Editar grupo',
  members: 'Membros do grupo',
  administration: 'Administração protegida',
  administrators: 'Administradores',
  lead: 'Gestor Geral da matriz',
  'financial-permissions': 'Permissões financeiras',
}
export function PermissionsWorkspace({ initial, page }: { initial: Scope; page: PermissionsPage }) {
  return (
    <Workspace
      initial={initial}
      renderContent={(logout, logoutFailed, permissions, live = initial) => (
        <PermissionsScreen
          initial={live}
          permissions={permissions}
          page={page}
          admin={permissions?.admin ?? false}
          logout={logout}
          logoutFailed={logoutFailed}
        />
      )}
    />
  )
}
export function PermissionsScreen({
  initial,
  page,
  admin,
  logout,
  logoutFailed,
  permissions,
}: {
  initial: Scope
  page: PermissionsPage
  admin: boolean
  permissions?: SessionPermissions
  logout: () => void
  logoutFailed: boolean
}) {
  const { mode, id } = page
  const access = workspaceAccess(permissions ?? { admin, lead: false, actions: [] })
  const context = initial.context
  const [heading, setHeading] = useState('')
  const [success, setSuccess] = useState<{
    title: string
    detail: string
    path: string
    action: string
    panel?: ReactNode
  }>()
  const done: Completed = (title, detail, path, action, panel) =>
    setSuccess({ title, detail, path, action, panel })
  const item = useRead(context, admin && id ? 'groups/' + id : null, group, true)
  const lead = useRead(context, admin && mode === 'lead' ? 'groups/lead' : null, group, true)
  const isGroup = ['groups', 'new', 'edit', 'members'].includes(mode)
  const company = initial.company_name ?? 'Empresa'
  const location = useRead(
    context,
    admin && isGroup && initial.unit_id ? 'units/' + initial.unit_id : null,
    unit,
    true,
  )
  const breadcrumb = location.data
    ? [company, '/', location.data.name, location.data.city ? '· ' + location.data.city.name : '']
        .filter(Boolean)
        .join(' ')
    : company
  const title = !admin
    ? 'Acesso indisponível'
    : success?.title ||
      heading ||
      (mode === 'edit' && item.data
        ? item.data.name
        : mode === 'lead' && lead.data && !lead.data.lead_account_id
          ? 'Função sem titular'
          : titles[mode])
  const headingRef = useRef<HTMLHeadingElement>(null)
  const previousTitle = useRef(title)
  useEffect(() => {
    // O nome vindo da leitura pode chegar depois que a pessoa já começou a interagir.
    if (
      previousTitle.current !== title &&
      (success || heading || document.activeElement === document.body)
    )
      headingRef.current?.focus()
    previousTitle.current = title
  }, [title, heading, success])
  const descriptions: Record<Mode, string> = {
    groups: 'As permissões vêm dos grupos e conservam seu escopo.',
    new: 'Selecione as permissões do grupo no catálogo da empresa.',
    edit: 'Selecione as permissões do grupo no catálogo da empresa.',
    members: 'Apenas o administrador da empresa gere a participação.',
    administration: company + ' · Gerencie a empresa e as designações reservadas.',
    administrators: heading.startsWith('Nomear ')
      ? 'A ação será registrada em auditoria.'
      : 'Uma empresa ativa precisa manter pelo menos um Admin.',
    lead:
      company +
      ' · ' +
      (title === 'Função sem titular' ? 'Grupo reservado da matriz.' : 'Apenas um titular ativo.'),
    'financial-permissions': 'Grupo interno · Ações independentes dentro da empresa.',
  }
  let content: ReactNode
  if (!admin) content = <p role="alert">Você não tem acesso a esta ação.</p>
  else if (success?.panel) content = success.panel
  else if (success)
    content = (
      <section className="permission-success">
        <span role="status">{success.detail}</span>
        <div className="platform-actions">
          <ActionLink href={success.path}>{success.action}</ActionLink>
        </div>
      </section>
    )
  else if (id && !item.data) content = <ReadFailure {...item} />
  else
    switch (mode) {
      case 'groups':
        content = <GroupList context={context} />
        break
      case 'new':
      case 'edit':
        content = <GroupEditor context={context} item={item.data} reload={item.retry} done={done} />
        break
      case 'members':
        content = item.data && (
          <GroupMembers context={context} item={item.data} reload={item.retry} done={done} />
        )
        break
      case 'administration':
        content = <AdminHub context={context} />
        break
      case 'administrators':
        content = (
          <Administrators
            context={context}
            actor={initial.employee_name ?? 'Administrador'}
            done={done}
            setHeading={setHeading}
          />
        )
        break
      case 'lead':
        content = <Lead context={context} done={done} lead={lead} />
        break
      case 'financial-permissions':
        content = <FinancialPermissions context={context} />
        break
    }
  return (
    <div className="permission-workspace" data-page={mode}>
      <Frame
        title={title}
        notificationsUnavailable={isGroup}
        headingRef={headingRef}
        description={
          admin
            ? success?.panel
              ? success.detail
              : success
                ? undefined
                : descriptions[mode]
            : undefined
        }
        task={!isGroup}
        back={mode === 'administration' ? '/workspace' : adminPath}
        logout={logout}
        logoutFailed={logoutFailed}
        tenant={{
          notifications: access.notifications,
          company,
          breadcrumb,
          person: initial.employee_name ?? '',
          role: admin ? 'Administrador' : 'Colaborador',
          section: isGroup ? 'Administração' : 'Administração da empresa',
          navigation: (
            <NavigationLinks
              links={directoryLinks(access, access.clients || access.projects)}
              active={isGroup ? 'groups' : 'administration'}
            />
          ),
        }}
      >
        {content}
      </Frame>
    </div>
  )
}
export function EffectivePermissions({ permissions }: { permissions: SessionPermissions }) {
  if (!permissions.actions.length && !permissions.lead) return null
  const sources = new Map<string, SessionPermissions['actions']>()
  for (const grant of permissions.actions) {
    const group = sources.get(grant.permission)
    if (group) group.push(grant)
    else sources.set(grant.permission, [grant])
  }
  return (
    <section className="platform-card">
      <h2>Minhas permissões</h2>
      {permissions.lead && (
        <p>
          <span className="platform-badge">Gestor Geral da matriz</span>
        </p>
      )}
      <ul className="permission-rights">
        {Array.from(sources, ([permission, grants]) => (
          <li key={permission}>
            <strong>{actionLabels[permission] ?? permission}</strong>
            {grants.map((a) => (
              <span key={[a.group_id, a.scope, a.unit_id].join('/')}>
                {a.group_name} · {scopeLabels[a.scope] ?? a.scope}
                {a.scope === 'unit' && a.unit_name ? ' · ' + a.unit_name : ''}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </section>
  )
}
