import { z } from 'zod'

export const requestsRoot = '/workspace/requests'
export type TripMode = 'transport' | 'usage' | 'return-date'
export type RequestPage =
  | { mode: 'list' | 'queue' | 'new' | 'trips' }
  | { mode: 'detail' | 'correct' | TripMode; id: string }

export function requestPage(path: string[]): RequestPage | null {
  const [area, target, action] = path
  if (area !== 'requests') return null
  if (path.length === 1) return { mode: 'list' }
  if (path.length === 2 && target === 'transport') return { mode: 'trips' }
  if (path.length === 2 && (target === 'new' || target === 'queue')) return { mode: target }
  if (!target || !z.uuid().safeParse(target).success) return null
  if (path.length === 2) return { mode: 'detail', id: target }
  if (
    path.length === 3 &&
    (action === 'correct' ||
      action === 'transport' ||
      action === 'usage' ||
      action === 'return-date')
  )
    return { mode: action, id: target }
  return null
}
