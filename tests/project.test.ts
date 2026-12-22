import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parse as toml } from 'smol-toml'
import { parse as yaml } from 'yaml'
import { z } from 'zod'
import { expect, test } from 'vitest'

const read = (file: string) => readFileSync(file, 'utf8')
const manifest = (file: string) => {
  const front = read(file).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/)
  if (!front?.[1]) throw new Error(`Cabeçalho ausente em ${file}`)
  return z
    .object({
      name: z.string().optional(),
      description: z.string().min(10),
      alwaysApply: z.boolean().optional(),
    })
    .parse(yaml(front[1]))
}
function digest(folder: string) {
  const hash = createHash('sha256')
  for (const path of readdirSync(folder, { recursive: true, encoding: 'utf8' }).sort()) {
    const item = join(folder, path)
    if (statSync(item).isFile()) hash.update(path).update(readFileSync(item))
  }
  return hash.digest('hex')
}

test('preserva o roteiro de inicialização e suas entradas explícitas', () => {
  const root = read('AGENTS.md')
  for (const entry of [
    '$init-project',
    '/init-project',
    'Run init-project.mdc in Codex.',
    'Do not start the wizard merely',
  ])
    expect(root).toContain(entry)
  const skill = '.agents/skills/init-project/SKILL.md'
  expect(manifest(skill).name).toBe('init-project')
  expect(read(skill)).toContain('init-project.mdc')
  expect(read('.cursor/commands/init-project.md')).toContain('init-project.mdc')
  expect(read('.cursor/rules/init-project.mdc')).toEqual(read('init-project.mdc'))
})

test('mantém as ferramentas selecionadas sincronizadas e permite extensões', () => {
  const pinned = z
    .object({
      skills: z.record(z.string(), z.object({ commit: z.string().regex(/^[\da-f]{40}$/) })),
    })
    .parse(JSON.parse(read('skills-lock.json')))
  const names = [
    ...Object.keys(pinned.skills),
    'sdd-design-system',
    'sdd-design-system-reasoning',
    'sdd-prd-reasoning',
    'sdd-spec-writer',
    'sdd-trd-creation',
    'sdd-trd-reasoning',
  ]
  for (const name of names) {
    for (const root of ['.agents', '.cursor']) {
      expect(manifest(`${root}/skills/${name}/SKILL.md`).name).toBe(name)
    }
    expect(digest(`.agents/skills/${name}`)).toBe(digest(`.cursor/skills/${name}`))
  }
  for (const role of ['architect', 'security', 'code-reviewer']) {
    const config = toml(read(`.codex/agents/${role}.toml`))
    const rule = `.cursor/rules/agent-${role}.mdc`
    expect(config.name).toBe(role)
    expect(config.sandbox_mode).toBe('read-only')
    expect(config.description).toBe(manifest(rule).description)
    expect(manifest(rule).alwaysApply).toBe(false)
    expect(read(rule)).toContain(z.string().min(50).parse(config.developer_instructions).trim())
  }
  for (const name of [
    'project-context',
    'cursor-skill-install-location',
    'quality-gate',
    'security-first',
    'atomic-commits',
    'plan-execute-verify',
    'transparency-report',
  ]) {
    expect(manifest(`.cursor/rules/${name}.mdc`).alwaysApply).toBe(true)
  }
  expect(read('.cursor/rules/nextjs-proxy.mdc')).toContain('proxy.ts')
})

test('tema web corresponde literalmente aos 67 tokens do TRD', () => {
  const actual = read('app/tokens.css')
  expect(actual.match(/^ {2}--sgi-[^:]+:/gm)).toHaveLength(67)
  expect(read('docs/TRD.md').split('### 18.10 —')[1]).toContain(actual)
  expect(read('app/globals.css').match(/@utility type-/g)).toHaveLength(8)
})

test('preserva isolamento local e autenticação das Edge Functions', () => {
  const config = toml(read('supabase/config.toml'))
  expect(config).toMatchObject({
    project_id: 'new-sgi',
    api: { schemas: ['public'], port: 55421 },
    db: { major_version: 17, port: 55422 },
    storage: { enabled: true, file_size_limit: '25MiB' },
    auth: {
      enable_signup: false,
      enable_anonymous_sign_ins: false,
      enable_refresh_token_rotation: true,
      jwt_expiry: 600,
      minimum_password_length: 8,
      password_requirements: 'letters_digits',
      email: {
        enable_signup: true,
        enable_confirmations: true,
        double_confirm_changes: true,
        secure_password_change: true,
        max_frequency: '60s',
        otp_length: 6,
        otp_expiry: 600,
      },
      sms: { enable_signup: false },
    },
    functions: { 'report-pdf': { verify_jwt: true }, 'report-xlsx': { verify_jwt: true } },
  })
  expect(read('supabase/functions/deno.lock')).toContain('pdf-lib')
  expect(read('supabase/functions/deno.lock')).toContain('fflate')
})

test('mantém quatro buckets privados e aplica o limite decimal por anexo', () => {
  const attachment = {
    public: false,
    file_size_limit: '10000000B',
    allowed_mime_types: ['application/pdf', 'image/jpeg', 'image/png'],
  }
  const storage = z
    .object({ buckets: z.record(z.string(), z.unknown()) })
    .parse(toml(read('supabase/config.toml')).storage)
  expect(storage.buckets).toEqual({
    'sgi-staging': attachment,
    'sgi-documents': attachment,
    'sgi-reports': {
      public: false,
      allowed_mime_types: [
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ],
    },
    'sgi-import-evidence': {
      public: false,
      file_size_limit: '25MiB',
      allowed_mime_types: ['text/csv'],
    },
  })
})

test('o fluxo automático usa somente Preview da develop e exige gates de qualidade', () => {
  const config = yaml(read('.github/workflows/ci.yml'))
  expect(config.on).toEqual({
    pull_request: { branches: ['develop', 'main'] },
    push: { branches: ['develop', 'main'] },
  })
  expect(config.permissions).toEqual({ contents: 'read' })
  expect(config.jobs.preview).toMatchObject({
    name: 'Preview SGI',
    needs: 'quality',
    environment: 'sgi-dev',
    if: "github.event_name == 'push' && github.ref == 'refs/heads/develop'",
  })
  const checks = JSON.stringify(config.jobs.quality)
  for (const command of [
    'npm ci',
    'npm run lint',
    'npx tsc --noEmit',
    'npm run test',
    'npm run test:edge',
    'npm run build',
    'npm run test:e2e',
    'node scripts/ci.ts promotion',
  ])
    expect(checks).toContain(command)
  expect(checks).not.toContain('secrets.')
  expect(checks).toContain(read('.deno-version').trim())
  const actions = read('.github/workflows/ci.yml').match(/uses: .+/g)
  for (const action of actions ?? []) expect(action).toMatch(/@[a-f0-9]{40}\b/)
  expect(JSON.parse(read('vercel.json'))).toMatchObject({
    regions: ['gru1'],
    git: { deploymentEnabled: { '**': false, develop: true, main: false } },
  })
})
