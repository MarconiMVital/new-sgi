import { afterEach, expect, test, vi } from 'vitest'
import { getSupabaseConfig, showReportSample } from '@/lib/environment'
import { createSessionClient } from '@/lib/supabase/server'

const local = {
  SGI_ENV: 'local',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:55421',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic',
}
const dev = {
  ...local,
  SGI_ENV: 'development',
  NEXT_PUBLIC_SUPABASE_URL: 'https://dev.example.invalid',
}
const token = (role: string) =>
  'header.' + Buffer.from(JSON.stringify({ role })).toString('base64url') + '.signature'
afterEach(() => {
  vi.unstubAllEnvs()
})

test('evita amostras em produção ou ambientes desconhecidos', () => {
  expect(showReportSample({})).toBe(true)
  expect(showReportSample({ NODE_ENV: 'production' })).toBe(false)
  expect(showReportSample(dev)).toBe(true)
  expect(showReportSample({ SGI_ENV: 'unknown' })).toBe(false)
  expect(showReportSample({ ...local, VERCEL_ENV: 'production' })).toBe(false)
  expect(showReportSample({ ...local, VERCEL: '1' })).toBe(false)
  expect(showReportSample({ ...dev, VERCEL_ENV: 'preview' })).toBe(true)
  expect(showReportSample({ ...local, VERCEL_ENV: 'preview' })).toBe(false)
  expect(showReportSample({ ...dev, SGI_ENV: 'production' })).toBe(false)
})

test('preserva o limite entre loopback, preview e produção', () => {
  expect(getSupabaseConfig(local).url).toBe('http://127.0.0.1:55421')
  expect(getSupabaseConfig({ ...dev, VERCEL_ENV: 'preview' }).environment).toBe('development')
  expect(
    getSupabaseConfig({ ...dev, VERCEL_ENV: 'production', SGI_ENV: 'production' }).environment,
  ).toBe('production')
  const legacy = {
    ...dev,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: token('anon'),
  }
  expect(getSupabaseConfig(legacy).key).toBe(token('anon'))
  for (const input of [
    {},
    { ...dev, SGI_ENV: 'local' },
    { ...local, SGI_ENV: 'production' },
    { ...dev, VERCEL_ENV: 'production' },
    { ...local, VERCEL_ENV: 'preview' },
    { ...dev, NEXT_PUBLIC_SUPABASE_URL: 'http://dev.example.invalid' },
    { ...dev, NEXT_PUBLIC_SUPABASE_URL: 'https://user:pass@dev.example.invalid' },
    { ...dev, NEXT_PUBLIC_SUPABASE_URL: 'https://dev.example.invalid/private' },
    { ...dev, NEXT_PUBLIC_SUPABASE_URL: 'no-url' },
    { ...dev, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_fictitious' },
    { ...legacy, NEXT_PUBLIC_SUPABASE_ANON_KEY: token('service_role') },
    { ...legacy, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'aaa.bbb.ccc' },
  ]) {
    expect(() => getSupabaseConfig(input)).toThrow(
      'Confira o ambiente, a URL e a chave pública do Supabase.',
    )
  }
})

test('clientes distintos leem e atualizam exclusivamente seu repositório privado', async () => {
  for (const [key, value] of Object.entries(local)) vi.stubEnv(key, value)
  const client = vi.fn()
  vi.doMock('@supabase/ssr', () => ({ createServerClient: client }))
  vi.resetModules()
  try {
    const { createSessionClient: withStore } = await import('@/lib/supabase/server')
    const first = { read: vi.fn(async () => [{ name: 'a', value: 'fake' }]), write: vi.fn() }
    const second = { read: vi.fn(async () => []), write: vi.fn() }
    withStore(first)
    withStore(second)
    expect(client).toHaveBeenCalledTimes(2)
    const { cookies } = client.mock.calls[0]![2]
    expect(await cookies.getAll()).toEqual([{ name: 'a', value: 'fake' }])
    await cookies.setAll([
      { name: 'a', value: '', options: { maxAge: 0 } },
      { name: 'b', value: 'fake', options: {} },
    ])
    expect(first.write).toHaveBeenCalledWith([
      { name: 'a', value: '', remove: true },
      { name: 'b', value: 'fake', remove: false },
    ])
    expect(second.read).not.toHaveBeenCalled()
    expect(second.write).not.toHaveBeenCalled()
  } finally {
    vi.doUnmock('@supabase/ssr')
    vi.resetModules()
  }
})

test('o SDK real inicializa sem credencial administrativa nem requisição externa', () => {
  for (const [key, value] of Object.entries(local)) vi.stubEnv(key, value)
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', undefined)
  const http = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Rede bloqueada'))
  const client = createSessionClient({ read: async () => [], write: vi.fn() })
  expect(client.auth).toBeDefined()
  expect(http).not.toHaveBeenCalled()
})
