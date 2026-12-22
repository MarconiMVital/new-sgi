import { expect, test } from '@playwright/test'

test.skip(!!process.env.SGI_PREVIEW_URL, 'O front publicado pode estar em outro SHA.')
test('cadastros internos exigem sessão de empresa no primeiro acesso à página e à API', async ({
  page,
}) => {
  for (const path of ['units', 'departments', 'employees']) {
    await page.goto('/workspace/' + path + '/new')
    await expect(page).toHaveURL(/\/login$/)
    const response = await page.request.get('/api/v1/' + path)
    expect(response.status()).toBe(401)
    expect(response.headers()['cache-control']).toBe('private, no-store')
    expect((await response.json()).data).toBeNull()
  }
})
