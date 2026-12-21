import { mkdir } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { enterPreview, readPrivateApi } from './preview-access'

test('o titular confirma o código e mantém os campos durante a mudança de largura', async ({
  page,
}) => {
  test.skip(!!process.env.SGI_PREVIEW_URL, 'A resposta do Auth deste ensaio visual é sintética.')
  const context = 'C'.repeat(43)
  let submitted: unknown
  await page.route('**/api/v1/auth/change-login/verify', (r) => {
    submitted = r.request().postDataJSON()
    return r.fulfill({ json: { kind: 'password' } })
  })
  await page.route('**/api/v1/auth/change-login/password', (r) =>
    r.fulfill({ json: { kind: 'done' } }),
  )
  await page.goto('/confirm-login-email#' + context)
  await page.getByRole('button', { name: 'Confirmar endereço' }).click()
  const field = page.getByLabel('Código de 6 dígitos')
  await expect(field).toBeFocused()
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate(() => navigator.clipboard.writeText('012 345'))
  await field.press('ControlOrMeta+v')
  await expect(field).toHaveValue('012345')
  await field.press('Home')
  await field.press('ArrowRight')
  await field.press('Shift+ArrowRight')
  await page.keyboard.type('8')
  await expect(field).toHaveValue('082345')
  await field.press('Tab')
  const formatted = page.locator('.account-code-field > span')
  await expect(formatted).toBeVisible()
  await expect(formatted).toHaveText('082 345')
  await mkdir('artifacts/accounts', { recursive: true })
  for (const width of [1360, 767, 768, 1024, 1199, 1200, 390]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 })
    await expect(field).toHaveValue('082345')
    await expect(formatted).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    if (width === 1360 || width === 390) {
      await expect(page.getByRole('button', { name: 'Confirmar endereço' })).toHaveCSS(
        'cursor',
        'pointer',
      )
      expect((await new AxeBuilder({ page }).analyze()).violations.map((i) => i.id)).toEqual([])
      await page.screenshot({
        path: 'artifacts/accounts/confirmar-endereco-' + width + '.png',
      })
    }
  }
  await field.press('Enter')
  await page.getByLabel('Nova senha', { exact: true }).fill('teste1234')
  expect(submitted).toEqual({ code: '082345' })
  await page.getByLabel('Confirme a senha').fill('teste1234')
  await page.getByRole('button', { name: 'Salvar senha' }).click()
  await expect(page.getByRole('heading', { name: 'E-mail verificado' })).toBeVisible()
  for (const width of [390, 1360]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.screenshot({ path: 'artifacts/accounts/email-verificado-' + width + '.png' })
  }
})
test('rotas de contas exigem uma sessão interna', async ({ page, baseURL }) => {
  await enterPreview(page, baseURL)
  await page.goto('/workspace/accounts')
  await expect(page).toHaveURL(new URL('/login', baseURL).href)
  const response = await readPrivateApi(page, '/api/v1/accounts')
  expect(response.status()).toBe(401)
  expect(response.headers()['cache-control']).toBe('private, no-store')
})
