import { expect, test } from '@playwright/test'
import { enterPreview, readPrivateApi } from './preview-access'

test('a navegação e as leituras administrativas exigem uma sessão interna', async ({
  page,
  baseURL,
}) => {
  await enterPreview(page, baseURL)
  for (const route of ['groups', 'administration/administrators', 'administration/lead']) {
    await page.goto('/workspace/' + route)
    await expect(page).toHaveURL(new URL('/login', baseURL).href)
  }
  for (const route of [
    'permissions',
    'groups',
    'groups/lead',
    'accounts/administrators',
    'permissions/financial-summary',
  ]) {
    const response = await readPrivateApi(page, '/api/v1/' + route)
    expect(response.status()).toBe(401)
    expect(response.headers()['cache-control']).toContain('no-store')
  }
})
