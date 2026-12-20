import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import sample from '../../lib/fixtures/report.json' with { type: 'json' }

test.beforeEach(async ({ page, baseURL }) => {
  const preview = process.env.SGI_PREVIEW_URL
  if (preview && baseURL) {
    const token = process.env.VERCEL_AUTOMATION_BYPASS_SECRET
    const context = page.context()
    const origin = new URL(baseURL)
    if (token) {
      const exchange = await context.request.get(origin.origin, {
        headers: { 'x-vercel-protection-bypass': token, 'x-vercel-set-bypass-cookie': 'true' },
        maxRedirects: 0,
      })
      const target = exchange.headers().location
      if (target && new URL(target, origin.origin).origin !== origin.origin)
        throw new Error('Destino de autenticação inválido')
      const valid = (await context.cookies(origin.origin)).some(
        (cookie) =>
          cookie.name === '_vercel_jwt' &&
          cookie.secure &&
          cookie.domain.replace(/^\./, '') === origin.hostname,
      )
      if (exchange.status() >= 400 || !valid) throw new Error('Falha na proteção da Preview.')
    }
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort(),
    )
  }
  const response = await page.goto('/demo/reports')
  expect(response?.status()).toBe(200)
  expect(response?.headers()['x-content-type-options']).toBe('nosniff')
  if (preview) {
    await expect(page.getByRole('main')).toHaveAttribute(
      'data-revision',
      process.env.SGI_PREVIEW_SHA!,
    )
    await expect(page.getByRole('main')).toHaveAttribute(
      'data-project-host',
      process.env.SGI_DEV_PROJECT_REF + '.supabase.co',
    )
  }
  await expect(page.getByRole('heading', { name: 'Rateio por projeto' })).toBeVisible()
})

for (const width of [390, 767, 768, 1199, 1200, 1360]) {
  test(`layout e acesso com ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 })
    await page.evaluate(async () => {
      await document.fonts.ready
    })
    await expect(page.getByRole(width < 768 ? 'list' : 'table')).toBeVisible()
    await expect(page.getByRole(width < 768 ? 'table' : 'list')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('pt-BR')
    expect(
      await page.evaluate(() =>
        Array.from(document.fonts)
          .filter((font) => font.status === 'loaded')
          .map((font) => font.family),
      ),
    ).toEqual(expect.arrayContaining(['DM Sans Variable', 'IBM Plex Mono']))
    for (const el of await page.locator('a,button,select').all()) {
      const size = await el.boundingBox()
      expect(size?.width).toBeGreaterThanOrEqual(44)
      expect(size?.height).toBeGreaterThanOrEqual(44)
    }

    if (width === 390 || width === 1360) {
      if (!process.env.SGI_PREVIEW_URL)
        await page.screenshot({ path: testInfo.outputPath(`sgi-${width}.png`), fullPage: true })
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()
      expect(results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
    }
    await page.keyboard.press('Tab')
    const first = page.getByRole('link', { name: 'Baixar PDF' })
    await expect(first).toBeFocused()
    await expect(first).toHaveCSS('outline-width', '2px')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await expect(page.getByRole('combobox')).toBeFocused()
    await page.getByRole('button', { name: 'Próxima página' }).click()
    await expect(page.getByRole('status')).toContainText('9–16 de 100')
    await page.getByRole('combobox').selectOption('PRJ-101')
    await expect(page.getByRole('status')).toContainText('1–8 de 9')
    await expect(page.getByRole('button', { name: 'Página anterior' })).toBeDisabled()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  })
}

test('downloads preservam exatamente os arquivos gerados no Deno', async ({ page }) => {
  for (const format of ['pdf', 'xlsx'] as const) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: `Baixar ${format.toUpperCase()}` }).click(),
    ])
    expect(download.suggestedFilename()).toBe(`sgi-100.${format}`)
    const file = await readFile(await download.path())
    expect(file.equals(Buffer.from(sample.downloads[format].split(',')[1]!, 'base64'))).toBe(true)
  }
})
