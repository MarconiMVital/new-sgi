// Ensaio A29 nas contas sintéticas que já exercitam o isolamento de arquivos.
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { chromium, expect, type Page } from '@playwright/test'
import { z } from 'zod'
import { authorizePreviewPage } from '../tests/e2e/preview-access.ts'
import { accountPreviewHeaders, pinAccountPreview } from './account-preview.ts'
import { catalogSmokeOrigin } from './catalogs-dev-check.ts'
import { checkWorkspaceLogout } from './workspace-history.ts'

const member = z.strictObject({
  company_code: z.string().min(3),
  email: z.email(),
  password: z.string().min(8),
})
const mode = process.argv[2] ?? ''
const origin = catalogSmokeOrigin(mode, process.env)
const preview = mode === '--preview'
const pin = preview ? await pinAccountPreview(process.env) : undefined
const browser = await chromium.launch({
  args: process.platform === 'darwin' ? ['--in-process-gpu'] : [],
})
const sessions = new Map<Page, string>()
let stage = 'origem e deployment'
async function prepare(tab: Page) {
  if (preview) await authorizePreviewPage(tab, new URL(origin))
}
async function api(page: Page, path: 'me' | 'groups' | 'auth/logout', context?: string) {
  const url = new URL('/api/v1/' + path, origin)
  return page.request.fetch(url.href, {
    maxRedirects: 0,
    method: path === 'auth/logout' ? 'POST' : 'GET',
    ...(path === 'auth/logout' ? { data: {} } : {}),
    headers: {
      Origin: origin,
      ...(context ? { 'x-sgi-context': context } : {}),
      ...(preview ? accountPreviewHeaders(url, process.env) : {}),
    },
  })
}
try {
  const firstContext = await browser.newContext({
    locale: 'pt-BR',
    viewport: { width: 1360, height: 900 },
  })
  const first = await firstContext.newPage()
  first.setDefaultTimeout(45000)
  await prepare(first)
  if (pin) {
    await first.goto(origin + '/demo/reports')
    await expect(first.locator('main')).toHaveAttribute(
      'data-project-host',
      'voiwimgnyneiakdcksot.supabase.co',
    )
    await expect(first.locator('main')).toHaveAttribute('data-revision', pin.receipt.sha)
  }
  assert.equal((await api(first, 'me')).status(), 401)
  if (!process.argv.includes('--preflight')) {
    stage = 'fixtures controladas'
    const path = '.env.sgi-dev.files-fixtures.json'
    const file = statSync(path)
    assert.ok(file.isFile() && (file.mode & 0o077) === 0)
    const fixtures = z
      .strictObject({ writer: member, other: member })
      .parse(JSON.parse(readFileSync(path, 'utf8')))
    assert.notEqual(fixtures.writer.company_code, fixtures.other.company_code)
    const second = await browser.newPage({ locale: 'pt-BR', viewport: { width: 390, height: 844 } })
    second.setDefaultTimeout(45000)
    await prepare(second)
    async function enter(page: Page, actor: z.infer<typeof member>) {
      await pin?.verify()
      await page.goto(origin + '/login')
      await page.getByLabel('Código da empresa').fill(actor.company_code)
      await page.getByLabel('E-mail', { exact: true }).fill(actor.email)
      await page.getByLabel('Senha', { exact: true }).fill(actor.password)
      await page.getByRole('button', { name: 'Entrar', exact: true }).click()
      await page.waitForURL('**/workspace')
      const response = await api(page, 'me')
      assert.equal(response.status(), 200)
      const scope = z
        .object({
          context: z.uuid(),
          org_id: z.uuid(),
          company_name: z.string().min(1),
          role: z.literal('member'),
          permissions: z.object({
            admin: z.literal(false),
            actions: z.array(z.object({ permission: z.string(), scope: z.string() })),
          }),
        })
        .parse(await response.json())
      sessions.set(page, scope.context)
      await page
        .getByText(scope.company_name, { exact: true })
        .filter({ visible: true })
        .first()
        .waitFor()
      return scope
    }
    stage = 'acesso autenticado nos dois contextos'
    const a = await enter(first, fixtures.writer)
    const b = await enter(second, fixtures.other)
    assert.notEqual(a.org_id, b.org_id)
    stage = 'concessões efetivas, menu e acesso direto do membro'
    assert.ok(a.permissions.actions.some((grant) => grant.permission === 'fleet.write'))
    for (const [page, view] of [
      [first, a],
      [second, b],
    ] as const) {
      assert.equal(await page.locator('a[href="/workspace/groups"]').count(), 0)
      assert.equal((await api(page, 'groups', view.context)).status(), 403)
      const direct = await page.goto(origin + '/workspace/groups', {
        waitUntil: 'domcontentloaded',
      })
      assert.equal(direct?.status(), 404)
      assert.equal(await page.getByText(view.company_name, { exact: true }).count(), 0)
      await page.goto(origin + '/workspace', { waitUntil: 'domcontentloaded' })
      await page
        .getByText(view.company_name, { exact: true })
        .filter({ visible: true })
        .first()
        .waitFor()
    }
    stage = 'logout de A, aba irmã e histórico'
    await checkWorkspaceLogout(first, origin, a.company_name, prepare, (step) => {
      stage = step
    })
    assert.equal((await api(first, 'me')).status(), 401)
    sessions.delete(first)
    stage = 'sessão independente de B'
    const response = await api(second, 'me', b.context)
    assert.equal(response.status(), 200)
    assert.equal(z.object({ org_id: z.uuid() }).parse(await response.json()).org_id, b.org_id)
    await second.reload({ waitUntil: 'domcontentloaded' })
    await second
      .getByText(b.company_name, { exact: true })
      .filter({ visible: true })
      .first()
      .waitFor()
  }
  await pin?.verify()
  console.log(
    process.argv.includes('--preflight')
      ? 'Preflight A29 concluído.'
      : 'A29 passou com sessões reais A/B, logout, aba irmã, histórico e URL direta.',
  )
} catch (error) {
  process.exitCode = 1
  const source =
    error instanceof Error
      ? error.stack?.match(/(?:workspace-history|interface-session-check)\.ts:\d+:\d+/)?.[0]
      : undefined
  console.error('Ensaio A29 interrompido na etapa de ' + stage + '.', source ?? '')
} finally {
  try {
    await pin?.verify()
    for (const [page, context] of sessions) {
      const response = await api(page, 'auth/logout', context)
      assert.ok(response.ok() || response.status() === 401)
    }
  } catch {
    process.exitCode = 1
    console.error('Não foi possível confirmar o encerramento das sessões de ensaio.')
  } finally {
    await browser.close()
  }
}
