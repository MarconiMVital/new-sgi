import { test, expect } from '@playwright/test'
test.skip(!!process.env.SGI_PREVIEW_URL, 'Verificação das rotas do checkout local.')
test('a navegação direta das tarefas F06 exige sessão de plataforma', async ({ page }) => {
  const company = '12f6a06b-fde5-4416-89b4-df0997517d07'
  for (const path of [
    'new',
    company,
    company + '/initial-administrator',
    company + '/suspend',
    company + '/reactivate',
    company + '/storage-usage',
    company + '/modules',
  ]) {
    await page.goto('/platform/companies/' + path)
    await expect(page).toHaveURL(/\/platform\/login$/)
    await expect(page.getByLabel('E-mail de acesso')).toBeVisible()
  }
})
