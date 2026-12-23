// Rotina de operação offline. O processo de restauração nunca publica conteúdo no Storage.
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import postgres from 'postgres'
import { z } from 'zod'

const day = 86400000
const maxBytes = 64 * 1024 * 1024
const date = z.iso.datetime()
const entry = z.strictObject({
  bucket: z.enum([
    'sgi-documents',
    'sgi-legacy-originals',
    'sgi-staging',
    'sgi-reports',
    'sgi-import-evidence',
  ]),
  key: z.string().min(1).max(1024),
  org_id: z.uuid().nullable(),
  entity_id: z.uuid().nullable(),
  variant: z.enum(['original', 'preview', 'protocol', 'staging', 'unassigned']),
  revision: z.string().nullable(),
  object_id: z.uuid().nullable(),
  object_version: z.string().nullable(),
  size: z.string().regex(/^\d+$/).nullable(),
  hash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
  state: z.enum(['linked', 'private', 'orphan', 'revoked', 'deleted']),
})
const capture = z.strictObject({
  environment: z.string().min(1),
  captured: date,
  rows: z.array(entry),
})
const archived = entry.extend({
  payload: z.uuid(),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  size: z.string().regex(/^\d+$/),
})
const manifest = capture.extend({ format: z.literal(1), rows: z.array(archived) })
export type Inventory = z.infer<typeof capture>
export type StorageEntry = z.infer<typeof entry>
type Reader = (row: StorageEntry) => Promise<Buffer>

const snapshotName = /^copy-(\d{13})-[a-f0-9-]{36}$/
const fingerprint = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const address = (r: StorageEntry) => JSON.stringify([r.bucket, r.key])
const fileMode = { mode: 0o600, flag: 'wx' } as const

function cms(mode: 'encrypt' | 'decrypt', pem: string, bytes: Buffer) {
  const executable = process.env.SGI_RECOVERY_OPENSSL || 'openssl'
  const args =
    mode === 'encrypt'
      ? ['-encrypt', '-outform', 'DER', '-aes-256-gcm', pem]
      : ['-decrypt', '-inform', 'DER', '-inkey', pem]
  const child = spawnSync(executable, ['cms', '-binary', ...args], {
    input: bytes,
    maxBuffer: maxBytes + 65536,
  })
  if (child.status !== 0) throw Error('Falha na proteção ou autenticação do arquivo CMS.')
  return child.stdout
}
async function privateDirectory(path: string) {
  const stat = await lstat(path)
  if (!stat.isDirectory() || stat.mode & 0o077)
    throw Error('O diretório de operação deve ser privado (0700).')
}
async function copies(repo: string) {
  await privateDirectory(repo)
  return (await readdir(repo, { withFileTypes: true }))
    .filter((item) => item.isDirectory() && snapshotName.test(item.name))
    .map((i) => i.name)
    .sort()
}
export async function backupStatus(repo: string, now = Date.now()) {
  const last = (await copies(repo)).at(-1)
  if (!last) return { healthy: false, ageHours: null }
  const age = now - Number(snapshotName.exec(last)![1])
  let intact: boolean
  try {
    const path = join(repo, last)
    const expected = z
      .record(
        z.string().regex(/^(?:manifest|[a-f0-9-]{36})[.]cms$/),
        z.string().regex(/^[a-f0-9]{64}$/),
      )
      .parse(JSON.parse(await readFile(join(path, 'checksums.json'), 'utf8')))
    intact = typeof expected['manifest.cms'] === 'string'
    for (const [file, hash] of Object.entries(expected)) {
      if (fingerprint(await readFile(join(path, file))) !== hash) {
        intact = false
        break
      }
    }
  } catch {
    intact = false
  }
  return { healthy: intact && age >= 0 && age <= day, ageHours: age / 3600000 }
}
function inventory(input: Inventory) {
  const parsed = capture.parse(input)
  const keys = new Set(parsed.rows.map(address))
  if (keys.size !== parsed.rows.length) throw Error('Inventário ambíguo.')
  return parsed
}
export async function backup(
  repo: string,
  certificate: string,
  input: Inventory,
  read: Reader,
  verifySource?: () => Promise<Inventory>,
) {
  const source = inventory(input)
  await privateDirectory(repo)
  let staging: string | undefined
  try {
    staging = await mkdtemp(join(repo, '.staging-'))
    const checksums: Record<string, string> = {}
    const rows: z.infer<typeof archived>[] = []
    for (const r of source.rows) {
      if (r.state === 'deleted') continue
      if (!r.object_id || r.size === null || Number(r.size) > maxBytes)
        throw Error('Objeto faltante ou tamanho incompatível.')
      const bytes = await read(r)
      const hash = fingerprint(bytes)
      if (bytes.length !== Number(r.size) || (r.hash && hash !== r.hash))
        throw Error('Os bytes divergem do inventário.')
      const payload = randomUUID()
      const sealed = cms('encrypt', certificate, bytes)
      checksums[payload + '.cms'] = fingerprint(sealed)
      await writeFile(join(staging, payload + '.cms'), sealed, fileMode)
      rows.push({ ...r, size: String(bytes.length), hash, payload })
    }
    if (verifySource) {
      const current = inventory(await verifySource())
      if (
        current.environment !== source.environment ||
        JSON.stringify(current.rows) !== JSON.stringify(source.rows)
      )
        throw Error('O inventário mudou durante a cópia. Repita a captura.')
    }
    const at = Date.parse(source.captured)
    if (at > Date.now() || Date.now() - at > day)
      throw Error('O inventário excede a janela de 24 horas.')
    const data = Buffer.from(
      JSON.stringify({
        format: 1,
        environment: source.environment,
        captured: source.captured,
        rows,
      }),
    )
    if (data.length > maxBytes) throw Error('Manifesto excede a capacidade deste executor.')
    const envelope = cms('encrypt', certificate, data)
    checksums['manifest.cms'] = fingerprint(envelope)
    await writeFile(join(staging, 'manifest.cms'), envelope, fileMode)
    await writeFile(join(staging, 'checksums.json'), JSON.stringify(checksums), fileMode)
    const name = 'copy-' + at + '-' + randomUUID()
    await rename(staging, join(repo, name))
    staging = undefined
    for (const old of await copies(repo)) {
      if (Number(snapshotName.exec(old)![1]) < Date.now() - 30 * day)
        await rm(join(repo, old), { recursive: true, force: true })
    }
    return { name, objects: rows.length, bytes: rows.reduce((sum, r) => sum + Number(r.size), 0) }
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true })
  }
}
export async function restore(
  repo: string,
  name: string,
  privateKey: string,
  input: Inventory,
  destination: string,
) {
  const started = Date.now()
  await privateDirectory(repo)
  if (!snapshotName.test(name)) throw Error('Cópia inválida.')
  const current = inventory(input)
  if (Date.parse(current.captured) > started || started - Date.parse(current.captured) > day)
    throw Error('Conciliação corrente vencida.')
  const source = join(repo, name)
  await privateDirectory(source)
  const stored = manifest.parse(
    JSON.parse(cms('decrypt', privateKey, await readFile(join(source, 'manifest.cms'))).toString()),
  )
  if (
    current.environment !== stored.environment ||
    Date.parse(stored.captured) !== Number(snapshotName.exec(name)![1])
  )
    throw Error('O ponto de recuperação pertence a outro ambiente ou instante.')
  // Um destino novo, privado e sem serviço HTTP impede reabertura parcial.
  await mkdir(destination, { mode: 0o700 })
  const approved = join(destination, 'verified')
  const staging = await mkdtemp(join(destination, '.restoring-'))
  const issues: { bucket: string; key: string; reason: string }[] = []
  const isolated: { bucket: string; key: string }[] = []
  const verifiedRows: z.infer<typeof archived>[] = []
  let verified = 0,
    excluded = 0,
    orphan = 0
  const saved = new Map(stored.rows.map((r) => [address(r), r]))
  if (saved.size !== stored.rows.length) throw Error('Manifesto duplicado.')
  try {
    for (const r of current.rows) {
      const prior = saved.get(address(r))
      saved.delete(address(r))
      if (r.state === 'deleted' || r.state === 'revoked' || r.state === 'private') {
        excluded++
        continue
      }
      if (r.state === 'orphan') {
        orphan++
        isolated.push({ bucket: r.bucket, key: r.key })
        continue
      }
      if (!prior) {
        issues.push({ bucket: r.bucket, key: r.key, reason: 'ausente' })
        continue
      }
      if (
        prior.org_id !== r.org_id ||
        prior.entity_id !== r.entity_id ||
        prior.variant !== r.variant ||
        prior.revision !== r.revision ||
        (r.object_id && r.object_id !== prior.object_id) ||
        (r.object_version && r.object_version !== prior.object_version) ||
        (r.size !== null && r.size !== prior.size) ||
        (r.hash && r.hash !== prior.hash)
      ) {
        issues.push({ bucket: r.bucket, key: r.key, reason: 'divergente' })
        continue
      }
      let bytes: Buffer
      try {
        bytes = cms('decrypt', privateKey, await readFile(join(source, prior.payload + '.cms')))
        if (fingerprint(bytes) !== prior.hash || bytes.length !== Number(prior.size))
          throw Error('Digest divergente.')
      } catch {
        issues.push({ bucket: r.bucket, key: r.key, reason: 'conteúdo indisponível ou divergente' })
        continue
      }
      // Falha de disco aborta a publicação inteira. Um arquivo parcial jamais entra no mapa.
      await writeFile(join(staging, prior.payload), bytes, fileMode)
      verifiedRows.push(prior)
      verified++
    }
    orphan += saved.size
    for (const r of saved.values()) isolated.push({ bucket: r.bucket, key: r.key })
    const age = started - Date.parse(stored.captured)
    const elapsed = Date.now() - started
    const withinObjectives = age >= 0 && age <= day && elapsed <= 8 * 3600000
    const report = {
      verified,
      excluded,
      orphan,
      issues,
      isolated,
      withinObjectives,
      ageSeconds: Math.floor(age / 1000),
      elapsedMilliseconds: elapsed,
    }
    await writeFile(join(destination, 'reconciliation.json'), JSON.stringify(report), fileMode)
    // O mapa final é privado e aponta exclusivamente para bytes realmente conferidos.
    await writeFile(join(staging, 'manifest.json'), JSON.stringify(verifiedRows), fileMode)
    await rename(staging, approved)
    return report
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

function setting(name: string) {
  const value = process.env[name]
  if (!value) throw Error('Variável ausente: ' + name)
  return value
}
async function remoteInventory(): Promise<Inventory> {
  const sql = postgres(setting('SGI_RECOVERY_DATABASE_URL'), {
    max: 1,
    prepare: false,
    onnotice: () => {},
  })
  try {
    const query = await readFile(new URL('./recovery-inventory.sql', import.meta.url), 'utf8')
    const result = await sql.begin('isolation level repeatable read read only', async (tx) => {
      const [clock] = await tx`select transaction_timestamp() as captured`
      const rows = await tx.unsafe(query)
      return capture.parse({
        environment: setting('SGI_RECOVERY_ENVIRONMENT'),
        captured: new Date(clock!.captured).toISOString(),
        rows: [...rows],
      })
    })
    return result
  } finally {
    await sql.end()
  }
}
async function download(r: StorageEntry) {
  const origin = new URL(setting('SGI_RECOVERY_STORAGE_ORIGIN'))
  const allowed =
    setting('SGI_RECOVERY_ENVIRONMENT') === 'sgi-dev'
      ? 'https://voiwimgnyneiakdcksot.supabase.co'
      : 'http://127.0.0.1:55421'
  if (
    origin.origin !== allowed ||
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash ||
    origin.pathname !== '/'
  )
    throw Error('Origem do Storage incompatível com o ambiente.')
  const parts = r.key.split('/')
  if (parts.some((p) => !p || p === '.' || p === '..')) throw Error('Chave de objeto inválida.')
  origin.pathname =
    '/storage/v1/object/authenticated/' + r.bucket + '/' + parts.map(encodeURIComponent).join('/')
  const credential = setting('SGI_RECOVERY_STORAGE_KEY')
  const response = await fetch(origin, {
    redirect: 'error',
    headers: { apikey: credential, Authorization: 'Bearer ' + credential },
    signal: AbortSignal.timeout(120000),
  })
  if (!response.ok || !response.body) throw Error('Falha na leitura privada do Storage.')
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > Number(r.size) || size > maxBytes)
      throw Error('Tamanho recebido supera o inventário.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
async function main() {
  process.umask(0o077)
  const [mode, name, destination] = process.argv.slice(2)
  const repo = resolve(setting('SGI_RECOVERY_REPOSITORY'))
  if (mode === 'status') {
    const report = await backupStatus(repo)
    console.log(JSON.stringify(report))
    if (!report.healthy) process.exitCode = 2
  } else if (mode === 'backup') {
    const result = await backup(
      repo,
      setting('SGI_RECOVERY_CERTIFICATE'),
      await remoteInventory(),
      download,
      remoteInventory,
    )
    console.log(JSON.stringify(result))
  } else if (mode === 'restore' && name && destination) {
    const key = setting('SGI_RECOVERY_PRIVATE_KEY')
    const permissions = await lstat(key)
    if (!permissions.isFile() || permissions.mode & 0o077)
      throw Error('A chave de restauração deve ter acesso privado.')
    const r = await restore(repo, name, key, await remoteInventory(), resolve(destination))
    console.log(JSON.stringify({ ...r, issues: r.issues.length, isolated: r.isolated.length }))
    if (r.issues.length || !r.withinObjectives) process.exitCode = 2
  } else throw Error('Use backup, status ou restore <cópia> <diretório-novo>.')
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(() => {
    console.error(
      'Falha na recuperação. Confira o acesso privado, a integridade, o inventário e o estado da cópia.',
    )
    process.exitCode = 1
  })
}
