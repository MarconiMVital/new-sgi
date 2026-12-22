import { randomBytes, randomUUID } from 'node:crypto'
import { beforeEach, afterEach, expect, test, vi } from 'vitest'
import { openStore, digest, matches, newHandle, verifier } from '@/lib/auth/vault'
import { provider } from '@/lib/auth/provider'
import { newPassword, savePassword } from '@/lib/auth/contracts'
const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  getUser: vi.fn(),
  verifyOtp: vi.fn(),
  signInWithPassword: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
}))
vi.mock('@/lib/supabase/server', () => ({ createSessionClient: () => ({ auth }) }))
const subject = randomUUID(),
  sid = randomUUID(),
  payload = (sub: string) =>
    'header.' +
    Buffer.from(JSON.stringify({ sub, session_id: sid })).toString('base64url') +
    '.assinatura'
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('SGI_SESSION_ENCRYPTION_KEY', randomBytes(32).toString('hex'))
  vi.stubEnv('SGI_OTP_PEPPER', randomBytes(32).toString('hex'))
  auth.getSession.mockResolvedValue({ data: { session: { access_token: payload(subject) } } })
  auth.getUser.mockResolvedValue({ data: { user: { id: subject } } })
})
afterEach(() => vi.unstubAllEnvs())
test('o cofre separa sessões, preserva os chunks privados e rejeita conteúdo inválido', async () => {
  const store = openStore()
  expect(await store.read()).toEqual([])
  await store.write([
    { name: 'a', value: 'um', remove: false },
    { name: 'b', value: 'dois', remove: false },
  ])
  await store.write([{ name: 'a', value: '', remove: true }])
  const sealed = store.seal()
  expect(sealed).not.toContain('dois')
  expect(store.seal()).not.toBe(sealed)
  expect(await openStore(sealed).read()).toEqual([{ name: 'b', value: 'dois' }])
  expect(() => openStore('x')).toThrow()
  expect(matches(verifier('a', '000001'), verifier('a', '000001'))).toBe(true)
  expect(matches(verifier('b', '000001'), verifier('a', '000001'))).toBe(false)
  expect(matches('a', 'bb')).toBe(false)
  expect(digest(newHandle())).toHaveLength(64)
  vi.stubEnv('SGI_OTP_PEPPER', 'incompleta')
  expect(() => verifier('a', 'b')).toThrow()
})
test('o adaptador confirma subject e sessão no Auth e encerra somente a sessão atual', async () => {
  const p = provider()
  auth.signInWithPassword.mockResolvedValue({})
  auth.verifyOtp.mockResolvedValue({})
  auth.updateUser.mockResolvedValue({})
  expect(await p.signIn('a@sgi.example', 'Senha123')).toEqual({ subject, sid })
  expect(await p.verify('magiclink', 'a@sgi.example', '012345')).toEqual({ subject, sid })
  expect(auth.verifyOtp).toHaveBeenCalledWith({
    email: 'a@sgi.example',
    token: '012345',
    type: 'magiclink',
  })
  const verified = vi.fn()
  await p.identity(verified)
  expect(verified).toHaveBeenCalledWith(payload(subject))
  await p.password('a1234567')
  expect(auth.updateUser).toHaveBeenCalledWith({ password: 'a1234567' })
  await p.logout()
  expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  expect(p.seal()).toBeTruthy()
  auth.getUser.mockResolvedValueOnce({ error: {}, data: {} })
  await expect(p.identity()).rejects.toMatchObject({ code: 'AUTH_REQUIRED' })
  auth.getSession.mockResolvedValueOnce({ data: { session: null } })
  await expect(p.identity()).rejects.toMatchObject({ code: 'AUTH_REQUIRED' })
  auth.getSession.mockResolvedValueOnce({
    data: { session: { access_token: payload(randomUUID()) } },
  })
  await expect(p.identity()).rejects.toThrow()
})
test('erro do provedor chega ao usuário com o código seguro', async () => {
  const p = provider()
  for (const status of [400, 503]) {
    const err = { error: { status } }
    auth.signInWithPassword.mockResolvedValueOnce(err)
    await expect(p.signIn('a@sgi.example', 's')).rejects.toMatchObject({
      code: status === 400 ? 'INVALID_CREDENTIALS' : 'UNAVAILABLE',
    })
    auth.verifyOtp.mockResolvedValueOnce(err)
    await expect(p.verify('recovery', 'a@sgi.example', '012345')).rejects.toMatchObject({
      code: status === 400 ? 'CHALLENGE_INVALID' : 'UNAVAILABLE',
    })
    auth.updateUser.mockResolvedValueOnce(err)
    await expect(p.password('a1234567')).rejects.toMatchObject({
      code: status === 400 ? 'INVALID_INPUT' : 'UNAVAILABLE',
    })
  }
  for (const p of ['12345678', 'aaaaaaaa', 'a123456'])
    expect(newPassword.safeParse(p).success).toBe(false)
  for (const p of ['a1234567', 'símbolo1!'])
    expect(savePassword.safeParse({ password: p, confirmation: p }).success).toBe(true)
  expect(savePassword.safeParse({ password: 'a1234567', confirmation: 'a1234568' }).success).toBe(
    false,
  )
})
