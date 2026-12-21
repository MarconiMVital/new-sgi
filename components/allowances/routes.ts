import { z } from 'zod'

export const allowancesRoot = '/workspace/allowances'
export type AllowancePage = { mode: 'dashboard' | 'queue' } | { mode: 'detail'; id: string }

export function allowancePage(path: string[]): AllowancePage | null {
  if (path.length === 1 && path[0] === 'finance') return { mode: 'dashboard' }
  if (path[0] !== 'allowances') return null
  if (path.length === 1) return { mode: 'queue' }
  if (path.length === 2 && path[1] && z.uuid().safeParse(path[1]).success)
    return { mode: 'detail', id: path[1] }
  return null
}
