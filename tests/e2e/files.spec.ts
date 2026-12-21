import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { build } from 'vite'
import { join, resolve } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'

const origin = 'http://127.0.0.1:3198'
test.skip(!!process.env.SGI_PREVIEW_URL, 'Montagem isolada de interface do emulador.')
let dir: string

test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sgi-attachment-ui-'))
  await build({
    root: resolve('tests/files-browser'),
    envDir: false,
    publicDir: false,
    configFile: false,
    logLevel: 'error',
    resolve: { alias: { '@': resolve('.') } },
    build: { outDir: dir, emptyOutDir: false },
  })
})
test.afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
})

test('o diálogo preserva seleção, foco, progresso e inspeção nas larguras do SGI', async ({
  page,
}, info) => {
  let checked = false,
    approved = false,
    offset = 0
  const id = 'a3951a45-f74b-4671-b4dd-112441721231'
  const url = 'http://127.0.0.1:55421/functions/v1/file-transfer/' + id
  await page.route(origin + '/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.startsWith('/api/')) {
      const data =
        path === '/api/v1/files'
          ? {
              id,
              upload_url: url,
              expires_at: '2030-01-01T00:00:00Z',
              ticket: 'test-only',
              draft_handle: 'draft',
              state: 'reserved',
            }
          : { id, state: approved ? 'approved' : 'pending' }
      if (path.endsWith('/completion')) checked = true
      await route.fulfill({ status: approved ? 200 : 202, json: { data, meta: {} } })
      return
    }
    if (path !== '/' && !/^\/assets\/[a-zA-Z0-9_.-]+$/.test(path)) return route.abort()
    await route.fulfill({ path: join(dir, path === '/' ? 'index.html' : path.slice(1)) })
  })
  const cors = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, HEAD, PATCH, OPTIONS',
    'Access-Control-Allow-Headers':
      'Authorization, Tus-Resumable, Upload-Length, Upload-Offset, Content-Type',
    'Access-Control-Expose-Headers': 'Upload-Offset, Location',
  }
  let finishPatch: (() => void) | undefined
  await page.route(url, async (route) => {
    const method = route.request().method()
    if (method === 'PATCH') {
      await new Promise<void>((finish) => {
        finishPatch = finish
      })
      offset += route.request().postDataBuffer()?.length ?? 0
    }
    await route.fulfill({
      status: method === 'POST' ? 201 : 204,
      headers: { ...cors, Location: url, 'Upload-Offset': String(offset) },
    })
  })
  await page.setViewportSize({ width: 1360, height: 900 })
  await page.goto(origin)
  const open = page.getByRole('button', { name: 'Adicionar documento' })
  await open.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  const file = page.getByLabel('Arquivo', { exact: true })
  await expect(dialog).toBeVisible()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(dialog).toHaveCSS('animation-duration', '0.18s')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(dialog).toHaveCSS('animation-duration', '0s')
  await expect(page.getByText(/PDF, JPG, JPEG ou PNG/)).toBeVisible()
  await page.getByRole('button', { name: 'Salvar documento' }).click()
  const name = page.getByLabel('Nome do documento')
  await expect(name).toBeFocused()
  const choosing = page.waitForEvent('filechooser')
  await name.fill('Certificado de registro')
  await file.focus()
  await expect(file).toBeFocused()
  await page.keyboard.press('Enter')
  const chooser = await choosing
  await chooser.setFiles({
    name: 'certificado-de-registro-do-veiculo-de-demonstracao.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7 synthetic'),
  })
  for (const width of [1360, 1199, 1200, 1024, 768, 767, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await expect(name).toHaveValue('Certificado de registro')
    await expect(file).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
    const cancel = page.getByRole('button', { name: 'Cancelar' })
    await expect(cancel).toBeInViewport()
    expect((await cancel.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    if (width === 390 || width === 1360) {
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
      await dialog.screenshot({ path: info.outputPath('dialog-' + width + '.png') })
      await info.attach('diálogo ' + width, {
        path: info.outputPath('dialog-' + width + '.png'),
        contentType: 'image/png',
      })
    }
  }
  await page.getByRole('button', { name: 'Salvar documento' }).click()
  await expect(page.getByRole('progressbar')).toBeVisible()
  await expect.poll(() => !!finishPatch).toBe(true)
  finishPatch?.()
  await expect(page.getByRole('status')).toContainText('Inspeção pendente')
  expect(checked).toBe(true)
  approved = true
  await page.getByRole('button', { name: 'Verificar inspeção' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(open).toBeFocused()
  await expect(page.getByRole('status')).toHaveText('Certificado de registro')
  await open.click()
  await page.keyboard.press('Escape')
  await expect(open).toBeFocused()
})
