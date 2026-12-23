import { execFileSync } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import {
  backup,
  backupStatus,
  restore,
  type Inventory,
  type StorageEntry,
} from '../scripts/storage-recovery'

let root: string
let cert: string
let key: string
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'sgi-recovery-test-'))
  cert = join(root, 'recipient.pem')
  key = join(root, 'key.pem')
  execFileSync(
    process.env.SGI_RECOVERY_OPENSSL || 'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=Ensaio SGI',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'ignore' },
  )
})
afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true })
})
const bytes = Buffer.from('%PDF-1.7\nProtocolo de ensaio\n%%EOF\n')
const row = (variant: StorageEntry['variant'] = 'original'): StorageEntry => {
  const id = randomUUID()
  return {
    bucket: 'sgi-documents',
    key: variant === 'protocol' ? 'protocols/' + id + '.pdf' : id,
    entity_id: id,
    org_id: randomUUID(),
    revision: '2',
    variant,
    object_id: randomUUID(),
    object_version: randomUUID(),
    size: String(bytes.length),
    hash: createHash('sha256').update(bytes).digest('hex'),
    state: 'linked',
  }
}
const sample = (rows: StorageEntry[]): Inventory => ({
  environment: 'local-synthetic',
  captured: new Date().toISOString(),
  rows,
})
test('copia e confere bytes, nomes opacos, expiração e exclusões posteriores em pasta isolada', async () => {
  const repo = await mkdtemp(join(root, 'repo-'))
  const [protocol, deleted, revoked, orphan, wrong, corrupted] = Array.from({ length: 6 }, (_, i) =>
    row(i === 0 ? 'protocol' : 'original'),
  ) as [StorageEntry, StorageEntry, StorageEntry, StorageEntry, StorageEntry, StorageEntry]
  const before = sample([protocol, deleted, revoked, orphan, wrong, corrupted])
  await mkdir(join(repo, 'copy-' + (Date.now() - 31 * 86400000) + '-' + randomUUID()), {
    mode: 0o700,
  })
  const run = await backup(
    repo,
    cert,
    before,
    async () => bytes,
    async () => before,
  )
  expect((await backupStatus(repo)).healthy).toBe(true)
  expect((await backupStatus(repo, Date.now() + 86400001)).healthy).toBe(false)
  expect(await readdir(repo)).toEqual([run.name])
  const copy = join(repo, run.name)
  const sealed = await readFile(join(copy, 'manifest.cms'))
  expect(sealed.includes(Buffer.from(protocol.key))).toBe(false)
  const clear = JSON.parse(
    execFileSync(
      process.env.SGI_RECOVERY_OPENSSL || 'openssl',
      ['cms', '-binary', '-decrypt', '-inform', 'DER', '-inkey', key],
      { input: sealed },
    ).toString(),
  ) as { rows: (StorageEntry & { payload: string })[] }
  const index = clear.rows.find((r) => r.key === corrupted.key)!
  const cipher = await readFile(join(copy, index.payload + '.cms'))
  cipher[cipher.length - 1] = cipher[cipher.length - 1]! ^ 1
  await writeFile(join(copy, index.payload + '.cms'), cipher)
  expect((await backupStatus(repo)).healthy).toBe(false)
  const missing = row()
  const after = sample([
    protocol,
    { ...deleted, state: 'deleted' },
    { ...revoked, state: 'revoked' },
    missing,
    { ...wrong, hash: '0'.repeat(64) },
    corrupted,
  ])
  const dst = join(root, 'restore')
  const report = await restore(repo, run.name, key, after, dst)
  expect(report).toMatchObject({ verified: 1, excluded: 2, orphan: 1, withinObjectives: true })
  expect(report.isolated).toEqual([{ bucket: orphan.bucket, key: orphan.key }])
  expect(report.issues.map((i) => i.reason)).toEqual([
    'ausente',
    'divergente',
    'conteúdo indisponível ou divergente',
  ])
  const restored = JSON.parse(await readFile(join(dst, 'verified', 'manifest.json'), 'utf8')) as {
    payload: string
    entity_id: string
    revision: string
  }[]
  expect(restored).toHaveLength(1)
  expect(restored[0]).toMatchObject({ entity_id: protocol.entity_id, revision: '2' })
  expect(await readFile(join(dst, 'verified', restored[0]!.payload))).toEqual(bytes)
  await expect(restore(repo, run.name, key, after, dst)).rejects.toThrow()
  await expect(
    restore(repo, run.name, key, { ...after, environment: 'outro' }, join(root, 'proibido')),
  ).rejects.toThrow()
})
test('falhas ou mudança concorrente impedem publicação de um ponto de restauração', async () => {
  const repo = await mkdtemp(join(root, 'repo-')),
    input = sample([row()])
  await expect(backup(repo, cert, input, async () => Buffer.from('incompleto'))).rejects.toThrow()
  await expect(
    backup(
      repo,
      cert,
      input,
      async () => bytes,
      async () => sample([row()]),
    ),
  ).rejects.toThrow()
  await expect(
    backup(repo, cert, sample([{ ...row(), object_id: null }]), async () => bytes),
  ).rejects.toThrow()
  expect(await readdir(repo)).toEqual([])
  expect(await backupStatus(repo)).toEqual({ healthy: false, ageHours: null })
})
