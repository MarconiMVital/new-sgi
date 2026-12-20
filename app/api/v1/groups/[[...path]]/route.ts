import type { NextRequest } from 'next/server'
import { permissionRoute } from '@/lib/permissions/http'

export const dynamic = 'force-dynamic'
async function handle(req: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  return permissionRoute(req, 'groups', (await context.params).path ?? [])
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
