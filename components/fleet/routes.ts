import { z } from 'zod'

export const fleetRoot = '/workspace/vehicles'
export type FleetPage =
  { mode: 'list' | 'new' | 'notifications' } | { mode: 'detail' | 'edit' | 'history'; id: string }

export function fleetPage(path: string[]): FleetPage | null {
  const [area, target, action] = path
  if (area === 'notifications' && path.length === 1) return { mode: 'notifications' }
  if (area !== 'vehicles') return null
  if (path.length === 1) return { mode: 'list' }
  if (path.length === 2 && target === 'new') return { mode: 'new' }
  if (!target || !z.uuid().safeParse(target).success) return null
  if (path.length === 2) return { mode: 'detail', id: target }
  if (path.length === 3 && (action === 'edit' || action === 'history'))
    return { mode: action, id: target }
  return null
}
