import { randomUUID } from 'node:crypto'
import { afterEach, expect, test, vi } from 'vitest'
import Home from '@/app/page'
import Tenant from '@/app/workspace/page'
import Platform from '@/app/platform/companies/page'
import { pageSession } from '@/lib/auth/page'
import { AccessError } from '@/lib/auth/contracts'
import { AccessUnavailable } from '@/components/auth/workspace'
const { testCookies, read, rights } = vi.hoisted(() => ({
  testCookies: vi.fn(),
  read: vi.fn(),
  rights: vi.fn(),
}))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: testCookies }) }))
vi.mock('@/lib/auth/http', () => ({ sessions: { read, rights } }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('404')
  },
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
  rights.mockResolvedValue({
    ...view,
    permissions: { admin: false, actions: [], lead: false },
    permissions_revision: '1',
  })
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

test('links internos aplicam a concessão vigente, sua operação e o escopo autorizado', async () => {
  testCookies.mockReturnValue({ value: 'a'.repeat(43) })
  const view = { context: randomUUID(), role: 'member' }
  read.mockResolvedValue({ view, sid: randomUUID(), subject: randomUUID() })
  function allow(permission: string, scope: string) {
    rights.mockResolvedValue({
      ...view,
      permissions: { admin: false, lead: false, actions: [{ permission, scope }] },
      permissions_revision: 'atual',
    })
  }
  const { openDirectory } = await import('@/components/directory/page')
  allow('employee.write', 'org')
  expect((await openDirectory(['employees', 'new'])).props.page.mode).toBe('new')
  await expect(openDirectory(['employees'])).rejects.toThrow('404')
  await expect(openDirectory(['groups'])).rejects.toThrow('404')
  allow('employee.read', 'org')
  expect((await openDirectory(['employees'])).props.page.mode).toBe('list')
  await expect(openDirectory(['employees', 'new'])).rejects.toThrow('404')
  allow('client.manage', 'org')
  expect((await openDirectory(['catalogs'])).props.page.area).toBe('home')
  expect((await openDirectory(['catalogs', 'clients'])).props.page.area).toBe('clients')
  await expect(openDirectory(['catalogs', 'projects'])).rejects.toThrow('404')
  await expect(openDirectory(['catalogs', 'municipalities'])).rejects.toThrow('404')
  allow('project.manage', 'unit')
  await expect(openDirectory(['catalogs'])).rejects.toThrow('404')
  allow('project.manage', 'org')
  expect((await openDirectory(['catalogs', 'projects'])).props.page.area).toBe('projects')
  rights.mockResolvedValue({ ...view, context: randomUUID(), permissions_revision: 'nova' })
  await expect(openDirectory([])).rejects.toThrow('/login')
  rights.mockRejectedValue(new AccessError('AUTH_REQUIRED'))
  await expect(openDirectory([])).rejects.toThrow('/login')
  rights.mockRejectedValue(new Error('indisponível'))
  expect((await openDirectory([])).type).toBe(AccessUnavailable)
})
