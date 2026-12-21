import type { NextRequest } from 'next/server'
import { allowanceRoute } from '@/lib/allowances/http'

export const dynamic = 'force-dynamic'
async function handle(req: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  return allowanceRoute(req, (await context.params).path ?? [])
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
