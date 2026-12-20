import { redirect } from 'next/navigation'
import { pageSession } from '@/lib/auth/page'
import { AccessUnavailable, Workspace } from '@/components/auth/workspace'
export default async function Page() {
  const session = await pageSession(true)
  if (session === 'unavailable') return <AccessUnavailable />
  if (!session) redirect('/platform/login')
  return <Workspace initial={session} />
}
