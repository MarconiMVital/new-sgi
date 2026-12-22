import { mkdir } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

test.skip(!!process.env.SGI_PREVIEW_URL, 'Os percursos interativos usam somente o checkout local.')
const token = 'A'.repeat(43)
async function fit(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
}
test('login responsivo, foco e guardas privadas', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/login$/)
  await mkdir('artifacts/auth', { recursive: true })
  for (const width of [1360, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: 'artifacts/auth/login-' + width + '.png' })
  }
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(page.getByLabel('Código da empresa')).toBeFocused()
  await page.getByLabel('Código da empresa').fill('EMP')
  await page.getByLabel('E-mail').fill('pessoa@sgi.example')
  await page.getByLabel('Senha', { exact: true }).fill('Exemplo123')
  await page.route('**/api/v1/auth/login', (r) =>
    r.fulfill({ status: 401, json: { code: 'INVALID_CREDENTIALS' } }),
  )
  await page.getByLabel('Senha', { exact: true }).press('Enter')
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(
    'Não foi possível entrar. Tente novamente.',
  )
  await mkdir('artifacts/auth', { recursive: true })
  for (const width of [1360, 1199, 1200, 1024, 768, 767, 390, 320]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 })
    await fit(page, width)
    await expect(page.getByLabel('E-mail')).toHaveValue('pessoa@sgi.example')
    await expect(page.locator('.auth-editorial')).toBeVisible({ visible: width >= 1200 })
    if (width === 1360) {
      for (const item of await page.locator('.auth-actions [data-slot="button"]').all()) {
        await page.mouse.move(0, 0)
        const normal = await item.evaluate((el) => getComputedStyle(el).backgroundColor)
        await item.hover()
        await expect(item).toHaveCSS('cursor', 'pointer')
        expect(await item.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(normal)
        expect(
          await item.evaluate((el) => {
            const r = el.getBoundingClientRect(),
              c = r.left + r.width / 2
            return (
              r.width >= 44 &&
              [r.top - 1, r.bottom + 1].every(
                (y) => document.elementFromPoint(c, y)?.closest('[data-slot="button"]') === el,
              )
            )
          }),
        ).toBe(true)
      }
      await page.mouse.move(0, 0)
    }
    if ([390, 1360].includes(width)) {
      const rules = await new AxeBuilder({ page }).analyze()
      expect(rules.violations.map((v) => v.id)).toEqual([])
      await page.screenshot({ path: 'artifacts/auth/login-error-' + width + '.png' })
    }
  }
  for (const [path, login] of [
    ['/workspace', '/login'],
    ['/platform/companies', '/platform/login'],
  ] as const) {
    await page.goto(path)
    await expect(page).toHaveURL(new RegExp(login + '$'))
  }
  await page.goto('/session-ended?scope=platform')
  await expect(page.getByRole('heading', { name: 'Sua sessão terminou' })).toBeVisible()
})
for (const width of [390, 1360]) {
  test('primeiro acesso e recuperação até o login a ' + width + ' px', async ({ page }) => {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 })
    await page.clock.install()
    await page.route('**/api/v1/auth/**', (r) => {
      const path = new URL(r.request().url()).pathname
      return r.fulfill({
        json: path.endsWith('/challenges')
          ? { kind: 'challenge', challenge_id: token, resend_after: 60 }
          : path.endsWith('/verify')
            ? { kind: 'password' }
            : { kind: 'done' },
      })
    })
    for (const [path, email, success] of [
      ['/activate', 'E-mail cadastrado', 'Seu acesso está pronto'],
      ['/recover', 'E-mail', 'Senha atualizada'],
    ]) {
      await page.goto(path!)
      await page.evaluate(() => document.fonts.ready)
      await page.getByLabel('Código da empresa').fill('EMP')
      await page.getByLabel(email!, { exact: true }).fill('pessoa@sgi.example')
      await page.getByRole('button', { name: 'Enviar código' }).click()
      const otp = page.getByLabel('Código de 6 dígitos')
      await expect(otp).toBeVisible()
      await expect(page.getByRole('button', { name: /Reenviar em/ })).toBeDisabled()
      await otp.fill('482106')
      await page.clock.fastForward(61000)
      await expect(page.getByRole('button', { name: 'Reenviar código' })).toBeEnabled()
      await otp.blur()
      expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([])
      await fit(page, width)
      await mkdir('artifacts/auth', { recursive: true })
      await page.screenshot({
        path: 'artifacts/auth/' + path!.slice(1) + '-otp-' + width + '.png',
        mask: [otp],
      })
      await page.getByRole('button', { name: 'Confirmar código' }).click()
      await page.getByLabel('Nova senha').fill('a1234567')
      await page.getByLabel('Confirme a senha').fill('diferente')
      if (width === 390) await page.setViewportSize({ width, height: 430 })
      await page.getByRole('button', { name: 'Salvar senha' }).click()
      await expect(page.getByLabel('Confirme a senha')).toBeFocused()
      await fit(page, width)
      await page.getByLabel('Confirme a senha').fill('a1234567')
      await page.getByRole('button', { name: 'Salvar senha' }).click()
      await expect(page.getByRole('heading', { name: success })).toBeVisible()
      await page.getByRole('link', { name: 'Voltar ao login' }).click()
      await expect(page).toHaveURL(/\/login$/)
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 })
    }
  })
}

for (const width of [1360, 390]) {
  test('validação por campo do login em ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.goto('/login')
    await page.getByRole('button', { name: 'Entrar', exact: true }).click()
    const company = page.getByLabel('Código da empresa')
    await expect(company).toBeFocused()
    await company.fill('QA10')
    await company.press('Tab')
    await expect(company).toHaveAttribute('aria-invalid', 'false')
    await expect(page.getByLabel('E-mail', { exact: true })).toBeFocused()
    await expect(page.getByLabel('E-mail', { exact: true })).toHaveAccessibleDescription(
      'Informe um e-mail válido.',
    )
    await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute('aria-invalid', 'true')
    await fit(page, width)
    await page.screenshot({ path: info.outputPath('login-validacao-por-campo.png') })
  })
}
