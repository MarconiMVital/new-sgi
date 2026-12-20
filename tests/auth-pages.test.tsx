import { randomUUID } from 'node:crypto'
import { afterEach, expect, test, vi } from 'vitest'
import Home from '@/app/page'
import Tenant from '@/app/workspace/page'
import Platform from '@/app/platform/companies/page'
import { pageSession } from '@/lib/auth/page'
import { AccessError } from '@/lib/auth/contracts'
import { AccessUnavailable } from '@/components/auth/workspace'
const { testCookies, read } = vi.hoisted(() => ({ testCookies: vi.fn(), read: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: testCookies }) }))
vi.mock('@/lib/auth/http', () => ({ sessions: { read } }))
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error('destino ' + path)
  },
}))
afterEach(() => {
  vi.resetAllMocks()
})
test('páginas privadas e raiz exigem uma sessão do escopo correto', async () => {
  await expect(Home()).rejects.toThrow('destino /login')
  await expect(Tenant()).rejects.toThrow('destino /login')
  await expect(Platform()).rejects.toThrow('destino /platform/login')
  testCookies.mockReturnValue({ value: 'a'.repeat(43) })
  read.mockRejectedValueOnce(new AccessError('AUTH_REQUIRED'))
  expect(await pageSession(false)).toBeNull()
  const view = { context: randomUUID(), role: 'member' }
  read.mockResolvedValue({ view })
  await expect(Home()).rejects.toThrow('destino /workspace')
  expect((await Tenant()).props.initial).toEqual(view)
  testCookies.mockImplementation((k: string) =>
    k === 'sgi_platform' ? { value: 'a'.repeat(43) } : undefined,
  )
  view.role = 'platform'
  await expect(Home()).rejects.toThrow('destino /platform/companies')
  expect((await Platform()).props.initial).toEqual(view)
})

test('indisponibilidade do guard mantém as páginas fechadas e permite tentar novamente', async () => {
  testCookies.mockReturnValue({ value: 'a'.repeat(43) })
  read.mockRejectedValue(new AccessError('UNAVAILABLE'))
  for (const page of [Home, Tenant, Platform]) {
    expect((await page()).type).toBe(AccessUnavailable)
  }
})
