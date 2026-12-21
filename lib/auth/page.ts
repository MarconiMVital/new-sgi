import 'server-only'
import { cookies } from 'next/headers'
import { AccessError, cookieName, handle } from './contracts'
import { sessions } from './http'
async function readPageSession(platform: boolean) {
  const token = handle.safeParse((await cookies()).get(cookieName(platform))?.value)
  if (!token.success) return null
  try {
    return await sessions.read(token.data, platform)
  } catch (error) {
    return error instanceof AccessError && error.code === 'AUTH_REQUIRED' ? null : 'unavailable'
  }
}

export async function pageSession(platform: boolean) {
  const session = await readPageSession(platform)
  return session && session !== 'unavailable' ? session.view : session
}

export async function workspaceSession() {
  const session = await readPageSession(false)
  if (!session || session === 'unavailable') return session
  try {
    const { permissions, permissions_revision, ...view } = await sessions.rights(
      session.sid,
      session.subject,
    )
    if (view.context !== session.view.context || !permissions_revision) return null
    return { view, permissions }
  } catch (error) {
    return error instanceof AccessError && error.code === 'AUTH_REQUIRED' ? null : 'unavailable'
  }
}
