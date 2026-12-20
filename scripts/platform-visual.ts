import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { expect, type Locator, type Page } from '@playwright/test'

// Chamado somente pelo percurso local com os registros e destinatários sintéticos.
export async function checkPlatformVisual(
  page: Page,
  screen: string,
  output = 'artifacts/platform',
  dialog?: Locator,
) {
  assert.match(screen, /^[a-z0-9-]+$/)
  assert.equal(new URL(page.url()).hostname, '127.0.0.1')
  const viewport = page.viewportSize()
  const content = dialog ?? page.getByRole('main')
  const heading = dialog ? dialog.getByRole('heading').first() : content.locator('h1')
  await expect(heading).toBeVisible()
  const expectedHeading = await heading.innerText()
  await page.evaluate(() => document.fonts.ready)
  await mkdir(output, { recursive: true })
  for (const width of [1360, 1199, 1200, 1024, 767, 768, 390]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 })
    await expect(heading).toHaveText(expectedHeading)
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
      'A página ultrapassou a largura em ' + screen + ' a ' + width + ' px.',
    )
    const actions = content.locator('[data-slot="button"]:visible')
    for (const action of await actions.all()) {
      await action.scrollIntoViewIfNeeded()
      const target = await action.evaluate((el) => {
        const r = el.getBoundingClientRect()
        if (r.width < 44) return false
        if (r.height >= 44) return true
        if (el.matches(':disabled')) {
          const bounds = getComputedStyle(el, '::after')
          return r.height - parseFloat(bounds.top) - parseFloat(bounds.bottom) >= 44
        }
        const x = r.left + r.width / 2
        const extra = (44 - r.height) / 2
        return [r.top - extra + 0.5, r.bottom + extra - 0.5].every(
          (y) => document.elementFromPoint(x, y)?.closest('[data-slot="button"]') === el,
        )
      })
      assert.ok(target, 'Alvo de toque pequeno em ' + screen + ' a ' + width + ' px.')
      if (width === 1360 && (await action.isEnabled())) {
        await action.hover()
        await expect(action).toHaveCSS('cursor', 'pointer')
      }
    }
    if (width === 390 || width === 1360) {
      await page.mouse.move(0, 0)
      await page.evaluate(() => window.scrollTo(0, 0))
      await expect(heading).toHaveText(expectedHeading)
      let audit = await new AxeBuilder({ page }).analyze()
      if (
        audit.violations.some((v) => v.id === 'page-has-heading-one') &&
        !(await heading.isVisible())
      ) {
        // O broker oculta a área privada enquanto relê a sessão. Auditar a tela do fluxo.
        await expect(heading).toHaveText(expectedHeading)
        audit = await new AxeBuilder({ page }).analyze()
      }
      for (const violation of audit.violations) {
        const controls = violation.nodes.map((node) => {
          const selector = node.target.join(' ')
          return /^[a-z#.> :()_0-9-]{1,120}$/i.test(selector) ? selector : 'elemento'
        })
        console.error('axe', violation.id, controls.join(', '))
      }
      assert.deepEqual(
        audit.violations.map((item) => item.id),
        [],
        'Acessibilidade em ' + screen + ' a ' + width + ' px.',
      )
      await expect(heading).toHaveText(expectedHeading)
      await expect(heading).toBeVisible()
      await page.screenshot({
        path: output + '/' + screen + '-' + width + '.png',
        mask: [
          page.locator(
            'input[type="email"], input[value*="@"], input[type="password"], input[autocomplete="one-time-code"]',
          ),
          page.getByText(/[^\s@]+@[^\s@]+\.[^\s@]+/),
        ],
      })
    }
  }
  if (viewport) await page.setViewportSize(viewport)
}
