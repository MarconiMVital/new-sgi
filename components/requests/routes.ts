import { z } from 'zod'

export const requestsRoot = '/workspace/requests'
export type RequestPage =
  { mode: 'list' | 'queue' | 'new' } | { mode: 'detail' | 'correct'; id: string }

export function requestPage(path: string[]): RequestPage | null {
  const [area, target, action] = path
  if (area !== 'requests') return null
  if (path.length === 1) return { mode: 'list' }
  if (path.length === 2 && (target === 'new' || target === 'queue')) return { mode: target }
  if (!target || !z.uuid().safeParse(target).success) return null
  if (path.length === 2) return { mode: 'detail', id: target }
  if (path.length === 3 && action === 'correct') return { mode: 'correct', id: target }
  return null
}
