import 'server-only'
import { cookies } from 'next/headers'
import { AccessError, cookieName, handle } from './contracts'
import { sessions } from './http'
export async function pageSession(platform: boolean) {
  const token = handle.safeParse((await cookies()).get(cookieName(platform))?.value)
  if (!token.success) return null
  try {
    return (await sessions.read(token.data, platform)).view
  } catch (error) {
    return error instanceof AccessError && error.code === 'AUTH_REQUIRED' ? null : 'unavailable'
  }
}
