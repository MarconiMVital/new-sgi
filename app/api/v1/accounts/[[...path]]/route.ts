import type { NextRequest } from 'next/server'
import { accountsRoute } from '@/lib/accounts/http'

export const dynamic = 'force-dynamic'
async function handle(req: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  return accountsRoute(req, (await context.params).path ?? [])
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
