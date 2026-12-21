import { z } from 'zod'

export const catalogRoot = '/workspace/catalogs'
export type CatalogPage =
  | { area: 'home' | 'municipalities' | 'vehicle-catalogs' }
  | { area: 'clients' | 'projects'; mode: 'list' | 'new' | 'edit'; id?: string }

export function catalogPage(path: string[]): CatalogPage | null {
  if (!path.length) return { area: 'home' }
  const [area, target] = path
  if (area === 'municipalities' || area === 'vehicle-catalogs')
    return path.length === 1 ? { area } : null
  if (area !== 'clients' && area !== 'projects') return null
  if (path.length === 1) return { area, mode: 'list' }
  if (path.length !== 2) return null
  if (target === 'new') return { area, mode: 'new' }
  return z.uuid().safeParse(target).success ? { area, mode: 'edit', id: target } : null
}
