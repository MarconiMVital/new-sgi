import type { NextRequest } from 'next/server'
import { platformRoute } from '@/lib/platform/http'
export const dynamic = 'force-dynamic'
function handle(req: NextRequest) {
  return platformRoute(req, [], true)
}
export {
  handle as DELETE,
  handle as GET,
  handle as HEAD,
  handle as OPTIONS,
  handle as PATCH,
  handle as POST,
  handle as PUT,
}
