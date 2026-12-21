import type { NextRequest } from 'next/server'
import { settlementRoute } from '@/lib/settlements/http'
import { allowanceRoute } from '@/lib/allowances/http'

export const dynamic = 'force-dynamic'
async function handle(req: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  const path = (await context.params).path ?? []
  if (path.length === 2 && path[1] === 'settlements')
    return settlementRoute(req, 'allowance', path[0])
  return allowanceRoute(req, path)
}
export {
  handle as GET,
  handle as HEAD,
  handle as POST,
  handle as PUT,
  handle as PATCH,
  handle as DELETE,
  handle as OPTIONS,
}
