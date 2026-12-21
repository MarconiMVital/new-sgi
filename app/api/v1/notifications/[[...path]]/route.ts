import type { NextRequest } from 'next/server'
import { fleetRoute } from '@/lib/fleet/http'

export const dynamic = 'force-dynamic'
async function handle(req: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  return fleetRoute(req, 'notifications', (await context.params).path ?? [])
}
export {
  handle as GET,
  handle as POST,
  handle as PATCH,
  handle as PUT,
  handle as HEAD,
  handle as OPTIONS,
  handle as DELETE,
}
