// Usa a sessão comum da fixture de arquivos e navega apenas no build local.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

export async function captureLocalFleet(cookie: string, vehicleId: string) {
  const origin = 'http://127.0.0.1:3197'
  const root = origin + '/workspace/vehicles'
  const output = 'artifacts/preview/spec11-local'
  mkdirSync(output, { recursive: true })
  const browser = await chromium.launch({
    args: process.platform === 'darwin' ? ['--in-process-gpu'] : [],
  })
  const context = await browser.newContext({
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    reducedMotion: 'reduce',
  })
  try {
    assert(cookie.startsWith('sgi_session='))
    await context.addCookies([
      {
        url: origin,
        name: 'sgi_session',
        value: cookie.slice('sgi_session='.length),
        httpOnly: true,
        sameSite: 'Strict',
      },
    ])
    const page = await context.newPage()
    const screens = [
      ['frota', root, 'link', 'SGI-1201'],
      ['cadastro', root + '/new', 'button', 'Salvar cadastro'],
      ['edicao', root + '/' + vehicleId + '/edit', 'button', 'Salvar alterações'],
      ['ficha', root + '/' + vehicleId, 'heading', 'Ficha do veículo'],
      ['historico', root + '/' + vehicleId + '/history', 'heading', 'Movimentações'],
    ] as const
    for (const width of [1360, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      for (const [file, url, role, label] of screens) {
        await page.goto(url)
        await expect(page.getByRole(role, { name: label, exact: true })).toBeVisible()
        if (file === 'historico')
          await expect(page.getByText('Filial de destino · SGI-1201')).toBeVisible()
        if (file === 'ficha')
          await expect(page.getByText('Certificado atualizado', { exact: true })).toBeVisible()
        await page.evaluate(() => document.fonts.ready.then(() => true))
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
        )
        const scan = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
        assert.deepEqual(
          scan.violations.map((v) => v.id),
          [],
          file + ' ' + width,
        )
        await page.screenshot({
          path: output + '/' + file + '-' + width + '.png',
          animations: 'disabled',
        })
      }
    }
    await page.goto(root)
    await page.getByRole('button', { name: 'Filtros', exact: true }).click()
    const plate = page.getByRole('searchbox', { name: 'Placa' })
    await plate.fill('SGI-1201')
    for (const width of [767, 768, 1024, 1199, 1200]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(plate).toHaveValue('SGI-1201')
      await expect(plate).toBeFocused()
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      )
    }
  } finally {
    await browser.close()
  }
}
