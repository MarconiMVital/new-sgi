import 'server-only'
import { z } from 'zod'
import { createSessionClient } from '@/lib/supabase/server'
import { openStore } from './vault'
import { AccessError, type NativeKind } from './contracts'

export function provider(sealed?: string | null) {
  const store = openStore(sealed)
  const auth = createSessionClient(store).auth
  async function identity(onVerifiedToken?: (token: string) => void) {
    // getSession só lê o cofre local. getUser valida o token no Auth antes de usar os claims.
    const local = await auth.getSession()
    const token = local.data.session?.access_token
    if (!token) throw new AccessError('AUTH_REQUIRED')
    const { data, error } = await auth.getUser(token)
    if (error || !data.user)
      throw new AccessError(error?.status && error.status >= 500 ? 'UNAVAILABLE' : 'AUTH_REQUIRED')
    try {
      const claims = z
        .object({ session_id: z.uuid(), sub: z.literal(data.user.id) })
        .parse(JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')))
      onVerifiedToken?.(token)
      return { subject: claims.sub, sid: claims.session_id }
    } catch {
      throw new AccessError('AUTH_REQUIRED')
    }
  }
  return {
    identity,
    seal: store.seal,
    signIn: async (email: string, password: string) => {
      const { error } = await auth.signInWithPassword({ email, password })
      if (error)
        throw new AccessError(
          error.status && error.status >= 500 ? 'UNAVAILABLE' : 'INVALID_CREDENTIALS',
        )
      return identity()
    },
    verify: async (type: NativeKind, email: string, token: string) => {
      const { error } = await auth.verifyOtp({ email, token, type })
      if (error)
        throw new AccessError(
          error.status && error.status >= 500 ? 'UNAVAILABLE' : 'CHALLENGE_INVALID',
        )
      return identity()
    },
    password: async (password: string) => {
      const { error } = await auth.updateUser({ password })
      if (error)
        throw new AccessError(error.status && error.status >= 500 ? 'UNAVAILABLE' : 'INVALID_INPUT')
    },
    logout: async () => {
      await auth.signOut({ scope: 'local' })
    },
  }
}
