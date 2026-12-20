import type { NextRequest } from 'next/server'
import { accountsRoute } from '@/lib/accounts/http'

import { permissionRoute } from '@/lib/permissions/http'

export const dynamic = 'force-dynamic'
async function handle(req: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  const path = (await context.params).path ?? []
  if (
    (path.length === 1 && path[0] === 'administrators') ||
    (path.length === 2 && path[1] === 'administrator')
  )
    return permissionRoute(req, 'accounts', path)
  return accountsRoute(req, path)
}
export {
  handle as GET,
  handle as POST,
  handle as PATCH,
  handle as OPTIONS,
  handle as HEAD,
  handle as DELETE,
  handle as PUT,
}
