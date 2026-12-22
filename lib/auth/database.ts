import 'server-only'
import postgres from 'postgres'
import { z } from 'zod'
import { getSupabaseConfig } from '@/lib/environment'
import { AccessError } from './contracts'

export type Parameter = string | number | boolean | null
export interface Query {
  rows<T extends object>(text: string, args?: Parameter[]): Promise<T[]>
}
export interface Database extends Query {
  transaction<T>(work: (q: Query) => Promise<T>): Promise<T>
}
let connection: ReturnType<typeof postgres> | undefined
function client() {
  if (connection) return connection
  const { environment, url } = getSupabaseConfig()
  const target = URL.parse(process.env.SGI_AUTH_DATABASE_URL ?? '')
  if (!target) throw new AccessError('UNAVAILABLE')
  const local = environment === 'local'
  const api = new URL(url)
  const project = 'voiwimgnyneiakdcksot'
  if (local && (api.port !== '55421' || api.protocol !== 'http:'))
    throw new AccessError('UNAVAILABLE')
  const user = decodeURIComponent(target.username)
  const hostOk = local
    ? ['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) && target.port === '55422'
    : (target.hostname === 'db.' + project + '.supabase.co' && user === 'sgi_auth_login') ||
      (target.hostname.endsWith('.pooler.supabase.com') && user === 'sgi_auth_login.' + project)
  if (
    environment === 'production' ||
    (!local &&
      (api.origin !== 'https://' + project + '.supabase.co' ||
        process.env.SGI_DEV_PROJECT_REF !== project))
  )
    throw new AccessError('UNAVAILABLE')
  if (
    !hostOk ||
    !/^postgres(ql)?:$/.test(target.protocol) ||
    user.split('.')[0] !== 'sgi_auth_login' ||
    target.pathname !== '/postgres' ||
    target.search ||
    target.hash
  )
    throw new AccessError('UNAVAILABLE')
  const certificate = z
    .string()
    .trim()
    .startsWith('-----BEGIN CERTIFICATE-----')
    .endsWith('-----END CERTIFICATE-----')
    .optional()
    .safeParse(process.env.SGI_AUTH_DATABASE_CA)
  if (!certificate.success) throw new AccessError('UNAVAILABLE')
  const tls = certificate.data ? { ca: certificate.data, rejectUnauthorized: true } : 'verify-full'
  connection = postgres(target.toString(), {
    ssl: local ? false : tls,
    max: 6,
    prepare: false,
    connect_timeout: 5,
    idle_timeout: 20,
    onnotice: () => {},
    connection: { application_name: 'sgi-auth' },
  })
  return connection
}
function executor(conn: Pick<ReturnType<typeof postgres>, 'unsafe'>): Query {
  return {
    rows: async <T extends object>(text: string, args: Parameter[] = []) =>
      Array.from(await conn.unsafe<T[]>(text, args)),
  }
}
export const db: Database = {
  rows: <T extends object>(text: string, args?: Parameter[]) =>
    executor(client()).rows<T>(text, args),
  transaction: async <T>(work: (q: Query) => Promise<T>) =>
    (await client().begin((tx) => work(executor(tx)))) as T,
}
