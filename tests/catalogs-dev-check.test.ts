import { expect, test } from 'vitest'
import { catalogSmokeOrigin } from '../scripts/catalogs-dev-check'

const ref = 'voiwimgnyneiakdcksot'
const environment = {
  SGI_ENV: 'development',
  SGI_APP_ORIGIN: 'http://127.0.0.1:3196',
  SGI_DEV_PROJECT_REF: ref,
  NEXT_PUBLIC_SUPABASE_URL: 'https://' + ref + '.supabase.co',
  SGI_AUTH_DATABASE_URL:
    'postgres://sgi_auth_login.' + ref + '@aws-0-us-west-2.pooler.supabase.com:5432/postgres',
}
test('limita o ensaio ao servidor do sgi-dev e ao alias da develop', () => {
  expect(catalogSmokeOrigin('--dev', environment)).toBe(environment.SGI_APP_ORIGIN)
  expect(catalogSmokeOrigin('--preview', {})).toBe(
    'https://new-sgi-git-develop-osiris-7bfb.vercel.app',
  )
  for (const override of [
    { SGI_ENV: 'production' },
    { SGI_APP_ORIGIN: 'https://example.test' },
    { SGI_DEV_PROJECT_REF: 'outro' },
    { NEXT_PUBLIC_SUPABASE_URL: 'https://outro.supabase.co' },
    { SGI_AUTH_DATABASE_URL: 'postgres://postgres@db.' + ref + '.supabase.co/postgres' },
  ])
    expect(() => catalogSmokeOrigin('--dev', { ...environment, ...override })).toThrow()
})
