import type { NextRequest } from 'next/server'
import { authRoute } from '@/lib/auth/http'

export const dynamic = 'force-dynamic'
export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return authRoute(request, (await context.params).path)
}
export const POST = GET
