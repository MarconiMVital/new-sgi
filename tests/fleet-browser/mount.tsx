// Montagem isolada do componente real para comparação de layout.
import { createRoot } from 'react-dom/client'
import { FleetScreen } from '@/components/fleet/workspace'
import { fleetPage } from '@/components/fleet/routes'
import type { SessionPermissions } from '@/lib/permissions/contracts'
import '@fontsource-variable/dm-sans/index.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '@/app/globals.css'
import '@/app/tokens.css'
import '@/app/auth.css'
import '@/app/platform.css'
import '@/components/directory/workspace.css'
import '@/components/permissions/screens.css'

const id = '2ad2bc57-1449-4005-9dfe-92e23e1035b3'
const lead = !new URLSearchParams(location.search).has('filial')
const actions = (lead ? ['fleet.read', 'fleet.write'] : ['fleet.read']).map((permission) => ({
  permission,
  scope: 'org' as const,
  unit_id: null,
  unit_name: null,
  group_id: id,
  group_name: 'Frota',
}))
const permissions: SessionPermissions = { admin: false, lead, actions }
const page = fleetPage(location.pathname.split('/').filter(Boolean).slice(1))
if (page)
  createRoot(document.getElementById('root')!).render(
    <FleetScreen
      permissions={permissions}
      initial={{
        org_id: id,
        unit_id: id,
        context: id,
        company_name: 'Empresa de ensaio',
        employee_name: lead ? 'Rafael Lima' : 'Gerente local',
        role: 'member',
      }}
      page={page}
      logout={() => {}}
      logoutFailed={false}
    />,
  )
