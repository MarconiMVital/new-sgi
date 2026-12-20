import { redirect } from 'next/navigation'
import { pageSession } from '@/lib/auth/page'
import { destination } from '@/lib/auth/contracts'
export default async function Home() {
  const session = (await pageSession(false)) ?? (await pageSession(true))
  redirect(session ? destination(session.role) : '/login')
}
