import { expect, test, type Route } from '@playwright/test'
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

async function serveAsset(route: Route) {
  const path = new URL(route.request().url()).pathname
  if (path !== '/' && !/^\/assets\/[a-zA-Z0-9_.-]+$/.test(path)) return route.abort()
  await route.fulfill({ path: join(dir, path === '/' ? 'index.html' : path.slice(1)) })
}

test('os formatadores renderizam centavos, zero, ausência e a virada do dia em São Paulo', async ({
  page,
}) => {
  await page.route(origin + '/**', serveAsset)
  await page.goto(origin + '/?formatos')
  for (const width of [1360, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const value of [
      'R$ 1.234,56',
      '0 km',
      'Não informado',
      '20/12/2026, 23:59',
      '21/12/2026, 00:00',
    ])
      await expect(page.getByText(value, { exact: true })).toBeVisible()
  }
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
    await serveAsset(route)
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

for (const [width, native] of [
  [1360, true],
  [390, true],
  [390, false],
] as const) {
  test.describe(
    'seletor no diálogo a ' + width + ' px' + (native ? '' : ' sem popover nativo'),
    () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 900 }, hasTouch: width === 390 })
      test('a opção recebe o clique sobre o modal e Escape fecha uma camada por vez', async ({
        page,
      }) => {
        const units = [
          { id: '6fb16886-b4da-45b5-b6b9-0511f7508626', name: 'Unidade central' },
          { id: '78868b15-a27b-4379-b5ca-772b23b33171', name: 'Unidade de apoio' },
        ] as const
        await page.route(origin + '/**', serveAsset)
        await page.route(origin + '/api/v1/selectors/units?**', (route) =>
          route.fulfill({ json: { data: units } }),
        )
        if (!native)
          await page.addInitScript(() =>
            Object.defineProperty(HTMLElement.prototype, 'showPopover', { value: undefined }),
          )
        await page.goto(origin + '/?controle')
        const open = page.getByRole('button', { name: 'Abrir confirmação' })
        const background = page.locator('#background')
        await open.focus()
        await open.press('Enter')
        const dialog = page.getByRole('dialog', { name: 'Confirmar unidade' })
        await expect(dialog).toBeVisible()
        expect(await dialog.evaluate((el) => el.matches(':modal'))).toBe(true)
        await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
        const trigger = dialog.getByRole('button', { name: 'Buscar unidade' })
        await trigger.click()
        const input = dialog.getByRole('combobox', { name: 'Buscar unidade por nome' })
        await expect(input).toBeFocused()
        const option = dialog.getByRole('option', { name: 'Unidade central' })
        await expect(option).toBeInViewport()
        if (native) await expect(dialog.locator('[role=listbox]:popover-open')).toBeVisible()
        else await expect(dialog.getByRole('listbox')).not.toHaveAttribute('popover')
        await background.focus()
        await expect(input).toBeFocused()
        const hit = await option.evaluate((el) => {
          const bounds = el.getBoundingClientRect()
          const button = el.closest('dialog')!.querySelector('.platform-actions button')!
          const control = button.getBoundingClientRect()
          const x =
            (Math.max(bounds.left, control.left) + Math.min(bounds.right, control.right)) / 2
          const y =
            (Math.max(bounds.top, control.top) + Math.min(bounds.bottom, control.bottom)) / 2
          return {
            x,
            y,
            overlap:
              x >= control.left && x <= control.right && y >= control.top && y <= control.bottom,
            onOption: el.contains(document.elementFromPoint(x, y)),
          }
        })
        expect(hit.overlap).toBe(true)
        expect(hit.onOption).toBe(true)
        if (width === 390) {
          await page.touchscreen.tap(hit.x, hit.y)
        } else {
          await page.mouse.move(hit.x, hit.y)
          expect(await option.evaluate((el) => el.matches(':hover'))).toBe(true)
          await expect(option).toHaveCSS('cursor', 'pointer')
          await page.mouse.click(hit.x, hit.y)
        }
        await expect(dialog.getByLabel('Unidade', { exact: true })).toHaveValue(units[0].id)
        await expect(trigger).toBeFocused()
        const point = await background.boundingBox()
        expect(point).toBeTruthy()
        await page.mouse.click(point!.x + point!.width / 2, point!.y + point!.height / 2)
        await expect(background).toHaveText('Ações de fundo · 0')
        await expect(dialog).toBeVisible()
        await trigger.click()
        await input.press('Escape')
        await expect(dialog.getByRole('listbox')).toHaveCount(0)
        await expect(trigger).toBeFocused()
        await trigger.press('Escape')
        await expect(dialog).toHaveCount(0)
        await expect(open).toBeFocused()
      })
    },
  )
}
