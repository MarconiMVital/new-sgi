'use client'
import { Workspace } from '@/components/auth/workspace'
import type { Scope } from '@/lib/auth/contracts'
import { CompaniesScreen, type CompanyView } from './shell'

export function PlatformWorkspace({
  initial,
  id,
  view,
}: {
  initial: Scope
  id?: string
  view: CompanyView
}) {
  return (
    <Workspace
      initial={initial}
      renderContent={(logout, failed) => (
        <CompaniesScreen
          context={initial.context}
          id={id}
          view={view}
          logout={logout}
          logoutFailed={failed}
        />
      )}
    />
  )
}
