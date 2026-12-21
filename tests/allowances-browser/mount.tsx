import { createRoot } from 'react-dom/client'
import { AllowanceScreen } from '@/components/allowances/workspace'
import { allowancePage } from '@/components/allowances/routes'
import { initial, permissions } from './fixture'
import '@fontsource-variable/dm-sans/index.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '@/app/globals.css'
import '@/app/tokens.css'
import '@/app/auth.css'
import '@/app/platform.css'
import '@/components/directory/workspace.css'

const page = allowancePage(location.pathname.split('/').filter(Boolean).slice(1))
if (page)
  createRoot(document.getElementById('root')!).render(
    <AllowanceScreen {...{ initial, page, permissions }} logout={() => {}} logoutFailed={false} />,
  )
