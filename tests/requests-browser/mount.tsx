import { createRoot } from 'react-dom/client'
import { RequestScreen } from '@/components/requests/workspace'
import { requestPage } from '@/components/requests/routes'
import { initial, rights } from './fixture'
import '@fontsource-variable/dm-sans/index.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '@/app/globals.css'
import '@/app/tokens.css'
import '@/app/auth.css'
import '@/app/platform.css'
import '@/components/directory/workspace.css'
const page = requestPage(location.pathname.split('/').filter(Boolean).slice(1))
const lead = new URLSearchParams(location.search).has('lead')
if (page)
  createRoot(document.getElementById('root')!).render(
    <RequestScreen
      initial={{ ...initial, employee_name: lead ? 'Rafael Lima' : initial.employee_name }}
      permissions={rights(lead)}
      page={page}
      logout={() => {}}
      logoutFailed={false}
    />,
  )
