import '@/app/platform.css'
import './workspace.css'
import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { canOpenWorkspace, workspaceAccess } from './navigation'
import { workspaceSession } from '@/lib/auth/page'
import { AccessUnavailable } from '@/components/auth/workspace'
import { SettlementWorkspace } from '@/components/settlements/workspace'
import { settlementPage } from '@/components/settlements/routes'
import { AllowanceWorkspace } from '@/components/allowances/workspace'
import { allowancePage } from '@/components/allowances/routes'
import { AccountsWorkspace, type AccountsPage } from '@/components/accounts/workspace'
import { PermissionsWorkspace, type PermissionsPage } from '@/components/permissions/workspace'
import { RequestWorkspace } from '@/components/requests/workspace'
import { requestPage } from '@/components/requests/routes'
import { FleetWorkspace } from '@/components/fleet/workspace'
import { fleetPage } from '@/components/fleet/routes'
import { CatalogWorkspace } from '@/components/catalogs/workspace'
import { catalogPage } from '@/components/catalogs/routes'
import { DirectoryWorkspace } from './workspace'

export interface DirectoryPage {
  area: 'home' | 'units' | 'employees' | 'departments'
  mode: 'list' | 'new' | 'detail' | 'edit'
  id?: string
}

export async function openDirectory(path: string[]) {
  const session = await workspaceSession()
  if (session === 'unavailable') return <AccessUnavailable />
  if (!session) redirect('/login')
  if (!canOpenWorkspace(path, workspaceAccess(session.permissions))) notFound()
  const initial = session.view
  const [area, target, action] = path
  if (area === 'settlements') {
    const page = settlementPage(path)
    if (!page) notFound()
    return <SettlementWorkspace key={path.join('/')} initial={initial} page={page} />
  }
  if (area === 'finance' || area === 'allowances') {
    const page = allowancePage(path)
    if (!page) notFound()
    return <AllowanceWorkspace key={path.join('/')} initial={initial} page={page} />
  }
  if (area === 'requests') {
    const page = requestPage(path)
    if (!page) notFound()
    return <RequestWorkspace key={path.join('/')} initial={initial} page={page} />
  }
  if (area === 'vehicles' || area === 'notifications') {
    const page = fleetPage(path)
    if (!page) notFound()
    return <FleetWorkspace key={path.join('/')} initial={initial} page={page} />
  }
  if (area === 'catalogs') {
    const page = catalogPage(path.slice(1))
    if (!page) notFound()
    return <CatalogWorkspace key={path.join('/')} initial={initial} page={page} />
  }
  if (area === 'groups' || area === 'administration') {
    let view: PermissionsPage
    if (area === 'administration') {
      if (path.length === 1) view = { mode: 'administration' }
      else if (
        path.length === 2 &&
        (target === 'administrators' || target === 'lead' || target === 'financial-permissions')
      )
        view = { mode: target }
      else notFound()
    } else if (path.length === 1) view = { mode: 'groups' }
    else if (target === 'new' && path.length === 2) view = { mode: 'new' }
    else if (
      z.uuid().safeParse(target).success &&
      (path.length === 2 || (path.length === 3 && action === 'members'))
    )
      view = { mode: action ? 'members' : 'edit', id: target }
    else notFound()
    return <PermissionsWorkspace key={path.join('/')} initial={initial} page={view} />
  }
  if (area === 'accounts') {
    let view: AccountsPage
    if (path.length === 1) view = { mode: 'list' }
    else if (
      target === 'new' &&
      path.length <= 3 &&
      (!action || z.uuid().safeParse(action).success)
    )
      view = { mode: 'new', employeeId: action }
    else if (target && z.uuid().safeParse(target).success && path.length === 2)
      view = { mode: 'detail', id: target }
    else if (
      target &&
      z.uuid().safeParse(target).success &&
      path.length === 3 &&
      action === 'change-email'
    )
      view = { mode: 'change', id: target }
    else notFound()
    return <AccountsWorkspace key={path.join('/')} initial={initial} page={view} />
  }
  let page: DirectoryPage = { area: 'home', mode: 'list' }
  if (area) {
    if (area !== 'units' && area !== 'employees' && area !== 'departments') notFound()
    if (path.length > 3 || (action && (action !== 'edit' || area === 'departments'))) notFound()
    if (
      target &&
      target !== 'new' &&
      (!z.uuid().safeParse(target).success || area === 'departments')
    )
      notFound()
    if (action && target === 'new') notFound()
    page = {
      area,
      mode: action ? 'edit' : target === 'new' ? 'new' : target ? 'detail' : 'list',
      id: target && target !== 'new' ? target : undefined,
    }
  }
  return <DirectoryWorkspace key={path.join('/')} initial={initial} page={page} />
}
