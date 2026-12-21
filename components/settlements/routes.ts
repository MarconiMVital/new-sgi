import { z } from 'zod'

export const settlementsRoot = '/workspace/settlements'
export type SettlementPage = { mode: 'list' | 'select' } | { mode: 'detail' | 'edit'; id: string }

export function settlementPage(path: string[]): SettlementPage | null {
  if (path[0] !== 'settlements') return null
  if (path.length === 1) return { mode: 'list' }
  if (path[1] === 'new' && path.length === 2) return { mode: 'select' }
  if (path.length === 3 && path[1] === 'new' && z.uuid().safeParse(path[2]).success)
    return { mode: 'edit', id: path[2]! }
  if (path.length === 2 && z.uuid().safeParse(path[1]).success)
    return { mode: 'detail', id: path[1]! }
  return null
}
