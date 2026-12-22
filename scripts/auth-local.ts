// Configuração exclusiva do emulador new-sgi. As credenciais administrativas vivem só neste processo.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import postgres from 'postgres'
import { z } from 'zod'

export function localStack() {
  const info = parseEnv(
    execFileSync('supabase', ['status', '-o', 'env'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  )
  const url = new URL(z.url().parse(info.DB_URL))
  if (
    info.API_URL !== 'http://127.0.0.1:55421' ||
    url.hostname !== '127.0.0.1' ||
    url.port !== '55422' ||
    url.pathname !== '/postgres'
  )
    throw new Error('Selecione o emulador local new-sgi.')
  return {
    api: info.API_URL,
    admin: z.string().min(1).parse(info.SERVICE_ROLE_KEY),
    key: z
      .string()
      .min(1)
      .parse(info.PUBLISHABLE_KEY ?? info.ANON_KEY),
    sql: postgres(url.toString(), { max: 1, onnotice: () => {} }),
  }
}
function read(name: string) {
  return existsSync(name) ? parseEnv(readFileSync(name, 'utf8')) : {}
}
function save(name: string, entries: Record<string, string>) {
  writeFileSync(
    name,
    Object.entries(entries)
      .map(([k, v]) => k + '=' + JSON.stringify(v))
      .join('\n') + '\n',
    { mode: 0o600 },
  )
}
async function configure() {
  const stack = localStack(),
    web = read('.env.local'),
    edge = read('.env.auth-edge.local')
  try {
    if (web.SGI_ENV && web.SGI_ENV !== 'local')
      throw new Error('O ambiente web existente aponta para outro destino.')
    if (web.NEXT_PUBLIC_SUPABASE_URL && web.NEXT_PUBLIC_SUPABASE_URL !== stack.api)
      throw new Error('O endereço web existente diverge do emulador.')
    const secret = () => randomBytes(32).toString('hex')
    if (
      web.SGI_AUTH_DATABASE_URL &&
      !/^postgres:\/\/sgi_auth_login:[a-f0-9]{64}@127\.0\.0\.1:55422\/postgres$/.test(
        web.SGI_AUTH_DATABASE_URL,
      )
    )
      throw new Error('Preserve a conexão local já configurada e ajuste o papel manualmente.')
    const password = web.SGI_AUTH_DATABASE_URL
      ? new URL(web.SGI_AUTH_DATABASE_URL).password
      : secret()
    const vaultKey = web.SGI_SESSION_ENCRYPTION_KEY || secret(),
      pepper = web.SGI_OTP_PEPPER || secret(),
      jobSecret = edge.SGI_JOB_SECRET || secret()
    const suffix = randomBytes(5).toString('hex')
    const addresses = [
      'member',
      'admin',
      'platform',
      'pending',
      'f06-global',
      'f06-first',
      'f06-second',
    ].map((role) => role + '-' + suffix + '@sgi.example')
    if (process.argv.includes('--accounts')) {
      const current = z
        .array(z.email().endsWith('@sgi.example'))
        .min(7)
        .parse(edge.SGI_ALLOWED_RECIPIENTS?.split(','))
      addresses.splice(0, 7, ...current.slice(0, 7))
      for (const role of ['account-admin', 'account-holder', 'account-existing', 'account-new'])
        addresses.push(role + '-' + suffix + '@sgi.example')
    } else if (process.argv.includes('--platform')) {
      const current = z
        .array(z.email().endsWith('@sgi.example'))
        .min(4)
        .parse(edge.SGI_ALLOWED_RECIPIENTS?.split(','))
      addresses.splice(0, 4, ...current.slice(0, 4))
    }
    // O único literal interpolado foi gerado localmente e validado como hexadecimal.
    await stack.sql.unsafe("alter role sgi_auth_login password '" + password + "'")
    await stack.sql.begin(async (tx) => {
      for (const [name, value] of [
        ['sgi_job_secret', jobSecret],
        ['sgi_auth_function_url', 'http://kong:8000/functions/v1/auth-code'],
        ['sgi_platform_function_url', 'http://kong:8000/functions/v1/platform-notifications'],
      ] as const) {
        const [found] = await tx`select id from vault.decrypted_secrets where name=${name}`
        if (found) await tx`select vault.update_secret(${found.id},${value})`
        else await tx`select vault.create_secret(${value},${name})`
      }
    })
    // Acrescentar somente chaves ausentes, preservando comentários e configuração local existente.
    const desired = {
      SGI_ENV: 'local',
      SGI_APP_ORIGIN: 'http://127.0.0.1:3107',
      NEXT_PUBLIC_SUPABASE_URL: stack.api,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack.key,
      SGI_SESSION_ENCRYPTION_KEY: vaultKey,
      SGI_OTP_PEPPER: pepper,
      SGI_AUTH_DATABASE_URL: 'postgres://sgi_auth_login:' + password + '@127.0.0.1:55422/postgres',
    }
    for (const [k, v] of Object.entries(desired))
      if (!web[k])
        writeFileSync('.env.local', '\n' + k + '=' + JSON.stringify(v) + '\n', {
          mode: 0o600,
          flag: 'a',
        })
    save('.env.auth-edge.local', {
      SGI_ENV: 'local',
      SGI_JOB_SECRET: jobSecret,
      SGI_APP_ORIGIN: z
        .url({ protocol: /^http$/, hostname: /^127\.0\.0\.1$/ })
        .parse(process.env.SGI_APP_ORIGIN ?? 'http://127.0.0.1:3107'),
      SGI_ALLOWED_RECIPIENTS: addresses.join(','),
    })
    console.log(
      'Emulador configurado. Os destinatários sintéticos estão no ambiente privado da função.',
    )
  } finally {
    await stack.sql.end()
  }
}
if (import.meta.main)
  await configure().catch(() => {
    console.error(
      'Falha ao preparar new-sgi. Confira o emulador local, as migrations e o arquivo .env.local.',
    )
    process.exitCode = 1
  })
