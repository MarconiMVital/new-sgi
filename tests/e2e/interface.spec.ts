import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { enterPreview } from './preview-access'

function contrast(first: string, second: string) {
  const luminance = (rgb: string) => {
    const channels = rgb
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map((channel) => {
        const srgb = Number(channel) / 255
        return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
      })
    return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722
  }
  const a = luminance(first),
    b = luminance(second)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

for (const width of [1360, 390]) {
  test(
    'tema local, contraste e movimento da interface a ' + width + ' px',
    async ({ page, baseURL }) => {
      await enterPreview(page, baseURL)
      const origin = new URL(baseURL!).origin
      const externalFonts: string[] = []
      await page.route('**/*', (route) => {
        const request = route.request()
        if (request.resourceType() === 'font' && new URL(request.url()).origin !== origin) {
          externalFonts.push(new URL(request.url()).hostname)
          return route.abort()
        }
        return route.fallback()
      })
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await page.goto('/session-ended')
      const action = page.getByRole('link', { name: 'Voltar ao login' }).last()
      await expect(action).toBeVisible()
      const fonts = await page.evaluate(async () => {
        await document.fonts.ready
        const styles = [
          '400 15px "DM Sans Variable"',
          '500 12px "DM Sans Variable"',
          '600 14px "DM Sans Variable"',
          '700 30px "DM Sans Variable"',
          '500 14px "IBM Plex Mono"',
        ]
        const loaded = await Promise.all(
          styles.map((style) => document.fonts.load(style, 'Ação 012')),
        )
        return loaded.map((faces) =>
          faces.some((f) => f.status === 'loaded' && f.display === 'swap'),
        )
      })
      expect(fonts).toEqual([true, true, true, true, true])
      expect(externalFonts).toEqual([])
      await expect(action).toHaveCSS('cursor', 'pointer')
      await expect(action).toHaveCSS('transition-duration', '0.12s')
      const colorsOfAction = () =>
        action.evaluate((el) => {
          const style = getComputedStyle(el)
          return [style.color, style.backgroundColor] as const
        })
      const enabled = await colorsOfAction()
      expect(contrast(...enabled)).toBeGreaterThanOrEqual(4.5)
      await action.hover()
      const hovered = await colorsOfAction()
      expect(hovered[1]).not.toBe(enabled[1])
      expect(contrast(...hovered)).toBeGreaterThanOrEqual(4.5)
      await page.mouse.down()
      const pressed = await colorsOfAction()
      expect(pressed[1]).not.toBe(hovered[1])
      expect(contrast(...pressed)).toBeGreaterThanOrEqual(4.5)
      await page.mouse.move(0, 0)
      await page.mouse.up()
      await page.keyboard.press('Tab')
      await action.focus()
      await expect(action).toHaveCSS('outline-width', '2px')
      await expect(action).toHaveCSS('outline-offset', '2px')
      expect(contrast(...(await colorsOfAction()))).toBeGreaterThanOrEqual(4.5)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await expect(action).toHaveCSS('transition-duration', '0s')
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.flatMap((item) =>
          item.nodes.map((node) => ({
            rule: item.id,
            target: node.target,
            summary: node.failureSummary,
          })),
        ),
      ).toEqual([])

      let blockedFonts = 0
      await page.route(/\.woff2?(\?|$)/, (route) => {
        blockedFonts++
        return route.abort()
      })
      await page.reload()
      await page.evaluate(() => document.fonts.ready)
      expect(blockedFonts).toBeGreaterThan(0)
      expect(
        await page.evaluate(() =>
          Array.from(document.fonts).some((face) => face.status === 'loaded'),
        ),
      ).toBe(false)
      await expect(action).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await action.press('Enter')
      await expect(page).toHaveURL(/\/login$/)
      const field = page.getByLabel('E-mail')
      await expect(field).toBeVisible()
      const border = await field.evaluate((el) => {
        const style = getComputedStyle(el)
        return [style.borderTopColor, style.backgroundColor] as const
      })
      expect(contrast(...border)).toBeGreaterThanOrEqual(3)
      const brand = page.locator('.auth-brand > span').first()
      const colors = await brand.evaluate((el) => {
        const style = getComputedStyle(el)
        return [style.color, style.backgroundColor] as const
      })
      expect(contrast(...colors)).toBeGreaterThanOrEqual(4.5)
      const submit = page.getByRole('button', { name: 'Entrar', exact: true })
      await submit.scrollIntoViewIfNeeded()
      await expect(submit).toBeInViewport()
      expect(await submit.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    },
  )
}

test('o login acompanha ampliação visual e refluxo sem perder o campo ativo', async ({
  page,
  baseURL,
}) => {
  await enterPreview(page, baseURL)
  await page.setViewportSize({ width: 1360, height: 900 })
  await page.goto('/login')
  const field = page.getByLabel('Código da empresa')
  await field.fill('SGI')
  // Área de layout equivalente a um monitor de 1360 px com zoom de página de 200%.
  await page.setViewportSize({ width: 680, height: 450 })
  await expect(field).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(680)
  await page.setViewportSize({ width: 390, height: 844 })
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 })
    await expect.poll(() => page.evaluate(() => window.visualViewport?.scale)).toBe(2)
    await expect(field).toHaveValue('SGI')
    await expect(field).toBeFocused()
  } finally {
    await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 })
    await session.detach()
  }
  const submit = page.getByRole('button', { name: 'Entrar', exact: true })
  await submit.scrollIntoViewIfNeeded()
  await expect(submit).toBeInViewport()
})
