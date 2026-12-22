import { afterEach, beforeEach, expect, test, vi } from 'vitest'
const fake = vi.hoisted(() => ({ make: vi.fn(), unsafe: vi.fn(), begin: vi.fn() }))
vi.mock('postgres', () => ({ default: fake.make }))
beforeEach(() => {
  vi.resetModules()
  vi.resetAllMocks()
  vi.stubEnv('SGI_ENV', 'local')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:55421')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_teste')
  fake.make.mockReturnValue({ unsafe: fake.unsafe, begin: fake.begin })
  fake.unsafe.mockResolvedValue([{ count: 1 }])
  fake.begin.mockImplementation(async (work) => work({ unsafe: fake.unsafe }))
})
afterEach(() => vi.unstubAllEnvs())
test('abre somente o papel interativo do emulador e usa a mesma conexão para a transação', async () => {
  vi.stubEnv('SGI_AUTH_DATABASE_URL', 'postgres://sgi_auth_login@127.0.0.1:55422/postgres')
  const { db } = await import('@/lib/auth/database')
  expect(await db.rows('select 1')).toEqual([{ count: 1 }])
  expect(await db.transaction((q) => q.rows('select $1', [1]))).toEqual([{ count: 1 }])
  expect(fake.make).toHaveBeenCalledTimes(1)
  expect(fake.make.mock.calls[0]?.[1].ssl).toBe(false)
})
test('nega papéis elevados, DSN com parâmetros e projeto diferente', async () => {
  const { db } = await import('@/lib/auth/database')
  for (const url of [
    '',
    'https://sgi_auth_login@127.0.0.1:55422/postgres',
    'postgres://postgres@127.0.0.1:55422/postgres',
    'postgres://sgi_auth_login@127.0.0.1:5432/postgres',
    'postgres://sgi_auth_login@127.0.0.1:55422/postgres?sslmode=disable',
  ]) {
    vi.stubEnv('SGI_AUTH_DATABASE_URL', url)
    await expect(async () => db.rows('select 1')).rejects.toMatchObject({ code: 'UNAVAILABLE' })
  }
  vi.stubEnv('SGI_ENV', 'development')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://outro.supabase.co')
  await expect(async () => db.rows('select 1')).rejects.toMatchObject({ code: 'UNAVAILABLE' })
  expect(fake.make).not.toHaveBeenCalled()
})
test.each(['db.voiwimgnyneiakdcksot.supabase.co', 'aws-0-us-west-2.pooler.supabase.com'])(
  'exige TLS e referência do sgi-dev em %s',
  async (host) => {
    const ref = 'voiwimgnyneiakdcksot'
    vi.stubEnv('SGI_ENV', 'development')
    vi.stubEnv('SGI_DEV_PROJECT_REF', ref)
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://' + ref + '.supabase.co')
    const user = host.startsWith('db.') ? 'sgi_auth_login' : 'sgi_auth_login.' + ref
    vi.stubEnv('SGI_AUTH_DATABASE_URL', 'postgres://' + user + '@' + host + ':5432/postgres')
    const { db } = await import('@/lib/auth/database')
    await db.rows('select 1')
    expect(fake.make.mock.calls[0]?.[1].ssl).toBe('verify-full')
  },
)
test('a Preview usa a CA configurada e mantém a verificação TLS do servidor', async () => {
  const project = 'voiwimgnyneiakdcksot'
  vi.stubEnv('SGI_ENV', 'development')
  vi.stubEnv('SGI_DEV_PROJECT_REF', project)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://' + project + '.supabase.co')
  vi.stubEnv(
    'SGI_AUTH_DATABASE_URL',
    'postgres://sgi_auth_login@db.' + project + '.supabase.co/postgres',
  )
  const { db } = await import('@/lib/auth/database')
  vi.stubEnv('SGI_AUTH_DATABASE_CA', 'incompleta')
  await expect(async () => db.rows('select 1')).rejects.toMatchObject({ code: 'UNAVAILABLE' })
  const ca = '-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----'
  vi.stubEnv('SGI_AUTH_DATABASE_CA', ca)
  await db.rows('select 1')
  expect(fake.make.mock.calls[0]?.[1].ssl).toEqual({ ca, rejectUnauthorized: true })
})

test('valida a projeção e a revisão dos direitos antes de enviá-las à sessão', async () => {
  vi.stubEnv('SGI_AUTH_DATABASE_URL', 'postgres://sgi_auth_login@127.0.0.1:55422/postgres')
  const { db } = await import('@/lib/auth/database')
  const { makeSessions } = await import('@/lib/auth/sessions')
  const sessions = makeSessions(db)
  const subject = crypto.randomUUID(),
    sid = crypto.randomUUID()
  const permissions = { admin: false, lead: false, actions: [] }
  const view = {
    context: crypto.randomUUID(),
    org_id: crypto.randomUUID(),
    company_name: 'Empresa',
    employee_name: 'Pessoa',
    unit_name: 'Filial de ensaio',
    unit_id: crypto.randomUUID(),
    role: 'member',
  }
  fake.unsafe.mockResolvedValueOnce([{ view, permissions, revision: 'um' }])
  expect(await sessions.rights(sid, subject)).toEqual({
    ...view,
    permissions,
    permissions_revision: 'um',
  })
  fake.unsafe.mockResolvedValueOnce([])
  await expect(sessions.rights(sid, subject)).rejects.toMatchObject({ code: 'AUTH_REQUIRED' })
  fake.unsafe.mockResolvedValueOnce([{ revision: 'dois' }])
  expect(await sessions.rightsRevision(sid, subject)).toBe('dois')
  fake.unsafe.mockResolvedValueOnce([
    { view, permissions: { ...permissions, acesso: 'indevido' }, revision: 'um' },
  ])
  await expect(sessions.rights(sid, subject)).rejects.toMatchObject({ code: 'UNAVAILABLE' })
  fake.unsafe.mockRejectedValueOnce(new Error('ACTION_FORBIDDEN'))
  expect(await sessions.rightsRevision(sid, subject)).toBeNull()
  fake.unsafe.mockResolvedValueOnce([])
  await expect(sessions.rightsRevision(sid, subject)).rejects.toThrow()
})
