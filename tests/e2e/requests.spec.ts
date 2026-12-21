import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { build } from 'vite'
import { resolve, join } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { fixtureData, id } from '../requests-browser/fixture'
const origin = 'http://127.0.0.1:3198'
const root = origin + '/workspace/requests'
let output: string
test.use({ hasTouch: true })
test.skip(!!process.env.SGI_PREVIEW_URL, 'Comparação visual de componentes no Chromium local.')
test.beforeAll(async () => {
  output = await mkdtemp(join(tmpdir(), 'sgi-requests-ui-'))
  await build({
    root: resolve('tests/requests-browser'),
    envDir: false,
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    define: {
      'process.env.NODE_ENV': '"production"',
      'process.env.__NEXT_IMAGE_OPTS': 'undefined',
      'process.env.__NEXT_CLIENT_LOGGING_ENABLED': 'false',
    },
    resolve: {
      alias: { '@': resolve('.'), 'next/image': resolve('node_modules/next/dist/api/image.js') },
    },
    build: { outDir: output, emptyOutDir: false },
  })
})
test.afterAll(async () => {
  if (output) await rm(output, { recursive: true, force: true })
})
async function mount(page: Page) {
  await page.route(origin + '/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (route.request().method() === 'POST' && path.endsWith('/resubmissions'))
      return route.fulfill({ json: { data: { id, revision: 3, state: 'pending' } } })
    if (path.startsWith('/api/v1/'))
      return route.fulfill({
        json: {
          data: fixtureData(path, new URL(page.url()).pathname.endsWith('/correct')),
          meta: { total: 1, next_cursor: null },
        },
      })
    if (path.startsWith('/assets/')) return route.fulfill({ path: join(output, path.slice(1)) })
    if (/^\/(platform|auth|directory)\/[\w-]+\.svg$/.test(path))
      return route.fulfill({ path: resolve('public', path.slice(1)) })
    if (path.startsWith('/workspace/')) return route.fulfill({ path: join(output, 'index.html') })
    return route.abort()
  })
}
test('filtra pedidos e preserva foco e largura nas mudanças de faixa', async ({ page }) => {
  await mount(page)
  await page.goto(root)
  await expect(page.getByRole('link', { name: /LG–/ })).toBeVisible()
  await page.getByRole('button', { name: 'Filtros' }).click()
  const input = page.getByLabel('Ida a partir de')
  await input.fill('2026-12-01')
  await input.focus()
  for (const w of [1360, 1199, 1200, 1024, 768, 767, 390]) {
    await page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 })
    await expect(input).toHaveValue('2026-12-01')
    await expect(input).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(w)
  }
  await page.getByRole('button', { name: 'Aplicar filtros' }).click()
  await expect(page.getByLabel('Ida a partir de')).toHaveValue('2026-12-01')
  expect(new URL(page.url()).searchParams.get('from')).toBeNull()
})
for (const width of [1360, 390])
  test('compara telas de Pessoas em ' + width, async ({ page }, info) => {
    await mount(page)
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    const capture = async (name: string) => {
      await page.evaluate(() => document.fonts.ready.then(() => true))
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      expect(
        (
          await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
        ).violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target)),
      ).toEqual([])
      await page.screenshot({ path: info.outputPath(name + '-' + width + '.png') })
    }
    for (const [name, path, heading] of [
      ['painel', '', 'Minhas solicitações'],
      ['nova', '/new', 'Viagem e projetos'],
      ['correcao', '/' + id + '/correct', 'Corrigir LG–2AD2BC57'],
      ['fila', '/queue?lead', 'Revisão logística'],
      ['revisao', '/' + id + '?lead', 'LG–2AD2BC57'],
    ]) {
      await page.goto(root + path)
      await expect(
        page.getByRole('heading', { name: heading!, exact: true, level: 1 }),
      ).toBeVisible()
      if (name === 'nova' || name === 'correcao')
        await expect(page.getByLabel('Selecionar projeto', { exact: true })).toBeVisible()
      if (name === 'fila' || name === 'painel')
        await expect(page.getByRole('link', { name: /LG–/ })).toBeVisible()
      if (name === 'revisao')
        await expect(page.getByRole('button', { name: 'Aprovar logística' })).toBeAttached()
      await capture(name!)
    }
    for (const action of ['Devolver', 'Reprovar']) {
      const button = page.getByRole('button', { name: action, exact: true })
      await button.click()
      const dialog = page.getByRole('dialog', {
        name: action === 'Devolver' ? 'Devolver para correção' : 'Reprovar solicitação',
      })
      await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
      await capture(action.toLowerCase())
      await page.keyboard.press('Escape')
      await expect(button).toBeFocused()
    }
    await page.goto(root + '/' + id + '/correct')
    await page.getByLabel('Selecionar projeto', { exact: true }).selectOption(id)
    await page.getByRole('button', { name: 'Editar outros dados da viagem' }).click()
    for (const [name, title] of [
      ['equipe', 'Equipe e veículo'],
      ['hospedagem', 'Hospedagem e verba'],
      ['conferencia', 'Corrigir LG–2AD2BC57'],
    ] as const) {
      const next = page.getByRole('button', { name: 'Continuar', exact: true })
      if (width === 390) await next.tap()
      else await next.click()
      await expect(page.getByRole('heading', { name: title, level: 1 })).toBeFocused()
      await capture(name)
    }
    const submit = page.getByRole('button', { name: 'Reenviar à matriz' })
    if (width === 390) await submit.tap()
    else await submit.click()
    await expect(page.getByRole('heading', { name: 'Pedido reenviado' })).toBeVisible()
    await capture('reenviado')
  })
