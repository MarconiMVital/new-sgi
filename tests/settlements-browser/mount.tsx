import { createRoot } from 'react-dom/client'
import { SettlementScreen } from '@/components/settlements/workspace'
import { settlementPage } from '@/components/settlements/routes'
import { initial, permissions } from './fixture'
import '@fontsource-variable/dm-sans/index.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '@/app/globals.css'
import '@/app/tokens.css'
import '@/app/auth.css'
import '@/app/platform.css'
import '@/components/directory/workspace.css'
const page = settlementPage(location.pathname.split('/').filter(Boolean).slice(1))
const grants = new URLSearchParams(location.search).get('grants')?.split(',') ?? [
  'settlement.write',
]
if (page)
  createRoot(document.getElementById('root')!).render(
    <SettlementScreen
      {...{ initial, page }}
      permissions={permissions(grants)}
      logout={() => {}}
      logoutFailed={false}
    />,
  )
