import { redirect } from 'next/navigation'
import { pageSession } from '@/lib/auth/page'
import { destination } from '@/lib/auth/contracts'
import { AccessUnavailable } from '@/components/auth/workspace'
export default async function Home() {
  const session = (await pageSession(false)) ?? (await pageSession(true))
  if (session === 'unavailable') return <AccessUnavailable />
  redirect(session ? destination(session.role) : '/login')
}
