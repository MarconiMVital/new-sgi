import type { NextRequest } from 'next/server'
import { fileRoute } from '@/lib/files/http'

export const dynamic = 'force-dynamic'
async function handle(req: NextRequest, ctx: { params: Promise<{ path?: string[] }> }) {
  return fileRoute(req, (await ctx.params).path ?? [])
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
