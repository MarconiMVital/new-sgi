import type { NextRequest } from 'next/server'
import { settlementRoute } from '@/lib/settlements/http'
import { catalogRoute } from '@/lib/catalogs/http'
import { directoryRoute } from '@/lib/directory/http'
import { fleetRoute } from '@/lib/fleet/http'

import { permissionRoute } from '@/lib/permissions/http'

export const dynamic = 'force-dynamic'
async function handle(req: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  const path = (await context.params).path ?? []
  if (path.length === 1 && path[0] === 'allowances') return settlementRoute(req, 'options')
  if (
    path.length === 1 &&
    (path[0] === 'vehicles' ||
      (['units', 'projects'].includes(path[0] ?? '') &&
        req.nextUrl.searchParams.get('purpose') === 'fleet'))
  )
    return fleetRoute(req, 'selectors', path)
  if (path.length === 1 && path[0] === 'accounts' && req.nextUrl.searchParams.has('purpose'))
    return permissionRoute(req, 'selectors', path)
  if (
    path.length === 1 &&
    (['clients', 'projects', 'vehicle-catalogs'].includes(path[0] ?? '') ||
      (path[0] === 'municipalities' && req.nextUrl.searchParams.has('purpose')))
  )
    return catalogRoute(req, 'selectors', path)
  return directoryRoute(req, 'selectors', path)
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
