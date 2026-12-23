import { afterEach, expect, test, vi } from 'vitest'
import { onRequestError } from '@/instrumentation'
const { rows } = vi.hoisted(() => ({ rows: vi.fn() }))
vi.mock('@/lib/auth/database', () => ({ db: { rows } }))
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  rows.mockReset()
})
test('registra somente uma categoria fixa e conserva a falha original se perder o banco', async () => {
  const report = onRequestError as () => Promise<void>
  vi.stubEnv('NEXT_RUNTIME', 'edge')
  await report()
  expect(rows).not.toHaveBeenCalled()
  vi.stubEnv('NEXT_RUNTIME', 'nodejs')
  await report()
  expect(rows).toHaveBeenCalledWith('select sgi.record_web_failure()')
  const warn = vi.spyOn(console, 'error').mockImplementation(() => {})
  rows.mockRejectedValueOnce(new Error('falha interna'))
  await expect(report()).resolves.toBeUndefined()
  expect(warn).toHaveBeenCalledWith('SGI_TECHNICAL_LOG_UNAVAILABLE')
})
