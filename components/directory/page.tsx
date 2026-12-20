import '@/app/platform.css'
import './workspace.css'
import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { pageSession } from '@/lib/auth/page'
import { AccessUnavailable } from '@/components/auth/workspace'
import { DirectoryWorkspace } from './workspace'

export interface DirectoryPage {
  area: 'home' | 'units' | 'employees' | 'departments'
  mode: 'list' | 'new' | 'detail' | 'edit'
  id?: string
}

export async function openDirectory(path: string[]) {
  const initial = await pageSession(false)
  if (initial === 'unavailable') return <AccessUnavailable />
  if (!initial) redirect('/login')
  const [area, target, action] = path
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
