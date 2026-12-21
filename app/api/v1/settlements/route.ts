import type { NextRequest } from 'next/server'
import { settlementRoute } from '@/lib/settlements/http'

export const dynamic = 'force-dynamic'
function handle(req: NextRequest) {
  return settlementRoute(req, 'list')
}
export {
  handle as GET,
  handle as HEAD,
  handle as OPTIONS,
  handle as PATCH,
  handle as POST,
  handle as PUT,
  handle as DELETE,
}
