// Percurso exclusivo do Supabase local com a sessão de Admin do ensaio de cadastros.
import { mkdir } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { checkPlatformVisual } from './platform-visual.ts'

export async function checkAccountScreens(
  page: Page,
  origin: string,
  employeeId: string,
  newAddress: string,
  targetAddress: string,
) {
  const output = 'artifacts/accounts'
  await mkdir(output, { recursive: true })
  const view = (name: string) => checkPlatformVisual(page, name, output)
  await page.goto(origin + '/workspace/accounts')
  const row = page.getByRole('link', { name: 'Administrador de teste', exact: true })
  await expect(row).toBeVisible()
  await view('usuarios')
  await row.click()
  await expect(page.getByLabel('Colaborador', { exact: true })).toHaveValue(
    'Administrador de teste',
  )
  await view('detalhe-da-conta')
  await page.goto(origin + '/workspace/accounts/new')
  await expect(page.getByRole('heading', { name: 'Vincular conta', exact: true })).toBeVisible()
  const selector = page.getByLabel('Colaborador', { exact: true })
  await selector.selectOption(employeeId)
  await expect(page.getByLabel('Unidade', { exact: true })).toHaveValue('Matriz')
  await view('vincular-conta')
  await page.goto(origin + '/workspace/accounts/new/' + employeeId)
  await expect(page.getByLabel('Colaborador', { exact: true })).toHaveValue(/Pessoa de teste/)
  await page.getByLabel('E-mail de acesso').fill(newAddress)
  await view('criar-conta')
  await page.getByRole('button', { name: 'Confirmar vínculo' }).click()
  await expect(page.getByRole('heading', { name: 'Conta vinculada', exact: true })).toBeVisible({
    timeout: 80000,
  })
  await view('conta-vinculada')
  await page.getByRole('link', { name: 'Ver usuários' }).click()
  const person = page.getByRole('link', { name: 'Gestora de RH de teste', exact: true })
  await expect(person).toBeVisible()
  await person.click()
  await page.getByRole('link', { name: 'Alterar e-mail de acesso' }).click()
  await page.getByLabel('Novo e-mail de acesso').fill(targetAddress)
  await view('alterar-email')
  await page.getByRole('button', { name: 'Enviar verificação' }).click()
  await expect(
    page.getByRole('heading', { name: 'Verificação solicitada', exact: true }),
  ).toBeVisible()
  await view('verificacao-solicitada')
  await expect(page.getByLabel('Código de 6 dígitos')).toHaveCount(0)
}
