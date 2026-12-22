import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { build } from 'vite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { option, allowanceId } from '../settlements-browser/fixture'

const origin = 'http://127.0.0.1:3198'
let dist: string
test.skip(!!process.env.SGI_PREVIEW_URL, 'Ensaio visual com verbas sintéticas no Chromium local.')
test.use({ hasTouch: true })
test.beforeAll(async () => {
  dist = await mkdtemp(join(tmpdir(), 'sgi-settlements-'))
  await build({
    root: resolve('tests/settlements-browser'),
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
    build: { outDir: dist, emptyOutDir: false },
  })
})
test.afterAll(async () => {
  if (dist) await rm(dist, { force: true, recursive: true })
})
for (const width of [1360, 390]) {
  test('presta contas e registra devolução externa em ' + width, async ({ page }, info) => {
    test.setTimeout(85000)
    const row = option()
    const bodies: object[] = []
    await page.route(origin + '/**', async (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname
      if (path === '/api/v1/selectors/allowances') return route.fulfill({ json: { data: [row] } })
      if (
        path === '/api/v1/allowances/' + allowanceId + '/settlements' &&
        req.method() === 'POST'
      ) {
        const body = req.postDataJSON()
        bodies.push(body)
        if (body.revision !== row.revision)
          return route.fulfill({ status: 409, json: { error: { code: 'STALE_REVISION' } } })
        row.used_cents = body.used_cents
        row.returned_cents = body.returned_cents ?? row.returned_cents
        row.revision++
        return route.fulfill({ json: { data: row } })
      }
      if (path === '/api/v1/allowances/' + allowanceId + '/settlements')
        return route.fulfill({
          json: {
            data: {
              ...row,
              departure_date: '2026-01-30',
              request_id: allowanceId,
              final_cents: '10000',
              supplements: [],
              history: [],
            },
          },
        })
      if (path.startsWith('/assets/')) return route.fulfill({ path: join(dist, path.slice(1)) })
      if (/^\/(directory|auth|platform)\/[\w-]+\.svg$/.test(path))
        return route.fulfill({ path: resolve('public', path.slice(1)) })
      if (path.startsWith('/workspace/')) return route.fulfill({ path: join(dist, 'index.html') })
      return route.abort()
    })
    const height = width === 390 ? 844 : 900
    await page.setViewportSize({ width, height })
    await page.goto(
      origin +
        '/workspace/settlements/new/' +
        allowanceId +
        '?grants=settlement.read,settlement.write',
    )
    const check = async (name: string) => {
      await page.evaluate(() => document.fonts.ready.then(() => true))
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      const scan = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
      expect(scan.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: info.outputPath(name + '-' + width + '.png') })
    }
    const input = page.getByLabel('Uso efetivo (R$)')
    await page.getByRole('button', { name: 'Registrar uso', exact: true }).click()
    await expect(input).toBeFocused()
    await input.fill('110,00')
    await page.getByRole('button', { name: 'Conferir diferença' }).click()
    await expect(page.getByText(/Faltam R\$ 10,00/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Revisar complemento' })).toHaveCount(0)
    await check('excedente')
    await page.getByRole('button', { name: 'Corrigir uso' }).click()
    await input.fill('0')
    await page.getByRole('button', { name: 'Registrar uso', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Confirmar uso zero?' })).toBeVisible()
    await check('zero')
    await page.getByRole('button', { name: 'Cancelar' }).click()
    await input.fill('100')
    await page.getByRole('button', { name: 'Registrar uso', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Registrar uso integral' })).toBeVisible()
    await check('integral')
    await page.getByRole('button', { name: 'Cancelar' }).click()
    await input.fill('85,00')
    await input.focus()
    if (width === 1360)
      for (const w of [1199, 1200, 1024, 768, 767, 390, 1360]) {
        await page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 })
        await expect(input).toBeFocused()
        await expect(input).toHaveValue('85,00')
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(w)
      }
    await check('uso')
    await page.getByRole('button', { name: 'Registrar uso', exact: true }).click()
    await page.getByRole('button', { name: 'Confirmar uso', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Uso registrado' })).toBeFocused()
    await expect(page.getByText('R$ 15,00', { exact: true })).toBeVisible()
    await check('saldo')
    const ret = page.getByRole('button', { name: 'Registrar devolução' })
    if (width === 390) await ret.tap()
    else await ret.click()
    await page.getByLabel('Valor devolvido (R$)').fill('15,00')
    await check('devolucao')
    await page.getByRole('button', { name: 'Confirmar registro' }).click()
    await expect(page.getByRole('heading', { name: 'Devolução registrada' })).toBeVisible()
    await expect(page.getByText('R$ 0,00', { exact: true })).toBeVisible()
    await check('devolvida')
    expect(bodies).toEqual([
      { revision: 2, used_cents: '8500' },
      { revision: 3, used_cents: '8500', returned_cents: '1500' },
    ])

    Object.assign(row, { authorized_cents: '15000', used_cents: '12000', returned_cents: '1000' })
    await page.reload()
    await ret.click()
    const returned = page.getByLabel('Valor devolvido (R$)')
    const observation = page.getByLabel('Observação (opcional)')
    await returned.fill('20')
    await observation.fill('Conferência sintética A')
    row.returned_cents = '3000'
    row.revision++
    const confirm = page.getByRole('button', { name: 'Confirmar registro' })
    await confirm.click()
    await expect(confirm).toBeDisabled()
    const refresh = page.getByRole('button', { name: 'Atualizar valores' })
    if (width === 1360) {
      await refresh.hover()
      await expect(refresh).toHaveCSS('cursor', 'pointer')
    }
    await refresh.focus()
    await page.keyboard.press('Enter')
    await expect(returned).toBeFocused()
    await expect(returned).toHaveValue('30,00')
    await expect(observation).toHaveValue('')
    expect(bodies).toHaveLength(3)
    if (width === 1360)
      for (const w of [1199, 1200, 768, 767, 1360]) {
        await page.setViewportSize({ width: w, height })
        await expect(returned).toBeFocused()
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(w)
      }
    await check('devolucao-reconciliada')
    await returned.fill('20')
    if (width === 390) await confirm.tap()
    else await confirm.click()
    await expect(page.getByText('R$ 10,00', { exact: true })).toBeVisible()
    expect(bodies.at(-1)).toEqual({ revision: 5, used_cents: '12000', returned_cents: '2000' })
  })
}
