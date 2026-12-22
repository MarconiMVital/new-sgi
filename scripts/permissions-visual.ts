// Percurso da SPEC 07 executado exclusivamente com os dois logins de ensaio do emulador.
import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { checkPlatformVisual } from './platform-visual.ts'

export async function checkPermissionScreens(
  page: Page,
  memberPage: Page,
  origin: string,
  memberId: string,
  employeeId: string,
) {
  const groups = origin + '/workspace/groups'
  const admin = origin + '/workspace/administration'
  const screenshot = (state: string) => checkPlatformVisual(page, state, 'artifacts/permissions')
  const heading = (name: string) =>
    expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  const candidate = async (label: string) => {
    const control = page.getByRole('combobox', { name: label, exact: true })
    await control.selectOption(memberId)
  }
  await page.goto(admin)
  await heading('Administração protegida')
  await expect(page.getByRole('link', { name: /Gestor Geral/ })).toBeVisible()
  await screenshot('administracao')
  await page.goto(admin + '/financial-permissions')
  await heading('Permissões financeiras')
  await expect(page.getByText('Leitura sem exportação')).toBeVisible()
  await screenshot('permissoes-financeiras')

  await page.goto(groups)
  await expect(page.getByRole('link', { name: 'Solicitante', exact: true })).toBeVisible()
  await screenshot('grupos')
  for (const [name, state] of [
    ['Gerente local de Frotas e Logística', 'gerente-local'],
    ['Avaliador do Financeiro', 'avaliador-financeiro'],
  ] as const) {
    await page.getByRole('link', { name, exact: true }).click()
    await heading(name)
    await screenshot(state)
    await page.goto(groups)
  }
  await page.getByRole('link', { name: 'Criar grupo' }).click()
  await page.getByLabel('Nome', { exact: true }).fill('Coordenação de operações')
  await page.getByRole('checkbox', { name: /Avaliar verba individual/ }).check()
  await screenshot('criar-grupo')
  await page.getByRole('button', { name: 'Salvar grupo' }).click()
  await heading('Grupo salvo')
  await screenshot('grupo-salvo')
  await page.getByRole('link', { name: 'Gerir membros' }).click()
  await heading('Membros do grupo')
  const membershipURL = page.url()
  await candidate('Colaborador')
  await expect(page.getByRole('button', { name: 'Adicionar ao grupo' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Remover do grupo' })).toBeDisabled()
  await screenshot('membros')
  const before = await memberPage.request.get(origin + '/api/v1/groups')
  assert.equal(before.status(), 403)
  await page.getByRole('button', { name: 'Adicionar ao grupo' }).click()
  await heading('Membro adicionado')
  await screenshot('membro-adicionado')
  const me = async () =>
    (await (await memberPage.request.get(origin + '/api/v1/me')).json()).permissions.actions as {
      permission: string
    }[]
  assert.ok((await me()).some((s) => s.permission === 'allowance.decide'))
  await memberPage.goto(origin + '/workspace')
  await expect(memberPage.getByText('Avaliar verba individual', { exact: true })).toBeVisible()
  await page.goto(membershipURL)
  await candidate('Colaborador')
  await expect(page.getByRole('button', { name: 'Adicionar ao grupo' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Remover do grupo' })).toBeEnabled()
  await page.getByRole('button', { name: 'Remover do grupo' }).click()
  await heading('Membro removido')
  await screenshot('membro-removido')
  assert.ok(!(await me()).some((s) => s.permission === 'allowance.decide'))
  await expect(memberPage.getByText('Avaliar verba individual', { exact: true })).toHaveCount(0)
  await page.goto(groups)
  await page.getByRole('link', { name: 'Coordenação de operações' }).click()
  await heading('Coordenação de operações')
  await screenshot('editar-grupo')
  await page.getByRole('button', { name: 'Desativar grupo' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Desativar grupo' })).toBeFocused()
  await page.getByRole('button', { name: 'Desativar grupo' }).click()
  await dialog.getByRole('button', { name: 'Desativar', exact: true }).click()
  await heading('Grupo desativado')

  await page.goto(admin + '/lead')
  await heading('Função sem titular')
  await candidate('Conta ativa da matriz')
  await screenshot('vaga')
  await page.getByRole('button', { name: 'Confirmar designação' }).click()
  await heading('Gestor Geral designado')
  await screenshot('titular-designado')
  await page.goto(admin + '/lead')
  await heading('Gestor Geral da matriz')
  await expect(page.getByRole('button', { name: 'Confirmar vacância' })).toBeVisible()
  await screenshot('titular')
  const edit = origin + '/workspace/employees/' + employeeId + '/edit'
  await page.goto(edit)
  const unit = page.getByLabel('Unidade', { exact: true })
  await unit.selectOption({ label: 'Filial Campinas' })
  await expect(page.getByText(/encerrará a designação/)).toBeVisible()
  await screenshot('transferencia-do-gestor')
  await page.getByRole('link', { name: 'Cancelar' }).click()
  await page.goto(admin + '/lead')
  await heading('Gestor Geral da matriz')
  await page.goto(edit)
  await unit.selectOption({ label: 'Filial Campinas' })
  await page.getByRole('button', { name: 'Confirmar transferência' }).click()
  await expect(page.getByText('A função de Gestor Geral ficou sem titular.')).toBeVisible()
  await page.goto(admin + '/lead')
  await heading('Função sem titular')
  await page.goto(edit)
  await unit.selectOption({ label: 'Matriz' })
  await expect(page.getByText(/encerrará a designação/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Salvar colaborador' }).click()
  await heading('Cadastro atualizado')
  await page.goto(admin + '/lead')
  await candidate('Conta ativa da matriz')
  await page.getByRole('button', { name: 'Confirmar designação' }).click()
  await heading('Gestor Geral designado')
  await page.goto(admin + '/lead')
  await page.getByRole('button', { name: 'Confirmar vacância' }).click()
  await heading('Função sem titular')
  assert.ok(!(await me()).some((s) => s.permission === 'request.review'))

  await page.goto(admin + '/administrators')
  await heading('Administradores')
  await expect(page.getByText('Remoção indisponível', { exact: true })).toBeVisible()
  await candidate('Conta ativa selecionada')
  await screenshot('administradores')
  await page.getByRole('button', { name: 'Revisar nomeação' }).click()
  await expect(page.getByRole('heading', { name: /Nomear .*\?/ })).toBeVisible()
  await screenshot('confirmar-nomeacao')
  await page.getByRole('button', { name: 'Confirmar nomeação' }).click()
  await heading('Administradores ativos')
  await screenshot('administradores-ativos')
  assert.equal((await memberPage.request.get(origin + '/api/v1/groups')).status(), 401)
}
