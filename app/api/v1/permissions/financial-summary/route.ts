import type { NextRequest } from 'next/server'
import { permissionRoute } from '@/lib/permissions/http'

export const dynamic = 'force-dynamic'
async function handle(req: NextRequest) {
  return permissionRoute(req, 'permissions', ['financial-summary'])
}
export {
  handle as GET,
  handle as POST,
  handle as PUT,
  handle as PATCH,
  handle as DELETE,
  handle as OPTIONS,
  handle as HEAD,
}
