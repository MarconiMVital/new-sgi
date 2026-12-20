import 'server-only'
import { createServerClient } from '@supabase/ssr'
import { getSupabaseConfig } from '@/lib/environment'

// O adaptador pertence a uma única sessão no cofre privado do servidor.
export interface PrivateSessionStore {
  read: () => Promise<{ name: string; value: string }[]>
  write: (changes: { name: string; value: string; remove: boolean }[]) => Promise<void>
}

export function createSessionClient(store: PrivateSessionStore) {
  const { url, key } = getSupabaseConfig()
  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.read(),
      setAll: (changes) =>
        store.write(
          changes.map(({ name, value, options }) => ({
            name,
            value,
            remove: options.maxAge === 0,
          })),
        ),
    },
  })
}
