import { expect, test } from '@playwright/test'
import { enterPreview, readPrivateApi } from './preview-access'

test('os cadastros e os seletores exigem sessão interna', async ({ page, baseURL }) => {
  await enterPreview(page, baseURL)
  for (const path of [
    'catalogs',
    'catalogs/projects/new',
    'catalogs/vehicle-catalogs',
    'catalogs/municipalities',
  ]) {
    await page.goto('/workspace/' + path)
    await expect(page).toHaveURL(new URL('/login', baseURL).href)
  }
  for (const path of [
    'clients',
    'projects',
    'vehicle-catalogs/ownership',
    'selectors/clients',
    'selectors/projects',
  ]) {
    const result = await readPrivateApi(page, '/api/v1/' + path)
    expect(result.status()).toBe(401)
    expect(result.headers()['cache-control']).toContain('no-store')
  }
})
