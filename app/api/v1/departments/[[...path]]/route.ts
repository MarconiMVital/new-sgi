import type { NextRequest } from 'next/server'
import { directoryRoute } from '@/lib/directory/http'

export const dynamic = 'force-dynamic'
async function handle(req: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  return directoryRoute(req, 'departments', (await context.params).path ?? [])
}
export {
  handle as GET,
  handle as HEAD,
  handle as POST,
  handle as PATCH,
  handle as PUT,
  handle as DELETE,
  handle as OPTIONS,
}
