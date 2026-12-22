import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { pageSession } from '@/lib/auth/page'
import { AccessUnavailable } from '@/components/auth/workspace'
import { PlatformWorkspace } from './workspace'
import type { CompanyView } from './shell'

export async function openCompanies(path: string[]) {
  const session = await pageSession(true)
  if (session === 'unavailable') return <AccessUnavailable />
  if (!session) redirect('/platform/login')
  let view: CompanyView = 'list'
  let id: string | undefined
  if (path.length === 1 && path[0] === 'new') view = 'new'
  else if (path.length) {
    const companyId = z.uuid().safeParse(path[0])
    if (!companyId.success || path.length > 2) notFound()
    id = companyId.data
    const task = z
      .enum(['initial-administrator', 'suspend', 'reactivate', 'storage-usage', 'modules'])
      .safeParse(path[1])
    if (path.length === 1) view = 'detail'
    else if (task.success) view = task.data
    else notFound()
  }
  return <PlatformWorkspace key={path.join('/')} initial={session} id={id} view={view} />
}
