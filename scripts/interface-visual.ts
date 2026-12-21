import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect, type Page } from '@playwright/test'
import { z } from 'zod'
import { checkPlatformVisual } from './platform-visual.ts'

// O chamador fornece dois navegadores já autenticados no emulador e uma empresa exclusiva.
export async function checkInterfaceScreens(
  admin: Page,
  member: Page,
  origin: string,
  adminContext: string,
  setStage: (stage: string) => void,
) {
  const url = new URL(origin)
  assert.equal(url.hostname, '127.0.0.1')
  const proof = (page: Page, name: string) => checkPlatformVisual(page, name, 'artifacts/interface')
  setStage('shell')
  await member.goto(origin + '/workspace')
  await expect(member.getByRole('heading', { name: 'Minha área' })).toBeVisible()
  await proof(member, 'shell')
  await member.setViewportSize({ width: 390, height: 844 })
  const trigger = member.getByRole('button', { name: 'Abrir menu' })
  await trigger.tap()
  const drawer = member.getByRole('dialog')
  await expect(drawer.getByRole('link', { name: 'Visão geral' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await member.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await trigger.press('Enter')
  await drawer.getByRole('link', { name: 'Cadastros da empresa' }).press('Enter')
  await expect(member).toHaveURL(origin + '/workspace/catalogs')
  await expect(drawer).toHaveCount(0)

  setStage('lista vazia')
  const projects = origin + '/workspace/catalogs/projects'
  await member.goto(projects)
  await expect(member.getByText('Nenhum registro disponível.')).toBeVisible()
  await proof(member, 'lista-vazia')
  setStage('formulário e primeiro erro')
  await member.getByRole('link', { name: 'Novo projeto', exact: true }).click()
  const code = member.getByLabel('Código', { exact: true })
  const name = member.getByLabel('Nome', { exact: true })
  await name.fill('Percurso sintético da interface')
  const save = member.getByRole('button', { name: 'Salvar projeto' })
  await save.click()
  await expect(code).toBeFocused()
  await expect(code).toHaveAttribute('aria-invalid', 'true')
  await expect(name).toHaveValue('Percurso sintético da interface')
  const companyName = 'Cliente de validação'
  const response = await admin.request.post(origin + '/api/v1/clients', {
    data: { name: companyName },
    headers: { Origin: origin, 'x-sgi-context': adminContext, 'Idempotency-Key': randomUUID() },
  })
  assert.equal(response.status(), 201)
  await code.fill('P1')
  await member.getByRole('button', { name: 'Buscar cliente obrigatório' }).click()
  const search = member.getByRole('combobox', { name: 'Buscar cliente obrigatório por nome' })
  await search.fill(companyName)
  await expect(member.getByRole('option', { name: companyName })).toBeAttached()
  await search.press('ArrowDown')
  await search.press('Enter')
  await expect(code).not.toHaveAttribute('aria-invalid', 'true')
  await expect(member.getByText('Selecione um cliente cadastrado.', { exact: true })).toHaveCount(0)
  await proof(member, 'formulario')
  await expect(name).toHaveValue('Percurso sintético da interface')
  await expect(code).toHaveValue('P1')
  setStage('gravação e retorno')
  await save.click()
  await expect(member.getByText('Projeto cadastrado', { exact: true }).first()).toBeVisible()
  await member.goto(projects)
  const filter = member.getByRole('searchbox')
  await filter.fill('P1')
  await member.getByRole('button', { name: 'Buscar', exact: true }).click()
  const row = member.getByRole('link', { name: 'P1', exact: true })
  for (const width of [1360, 1199, 1200, 768, 767, 390]) {
    await member.setViewportSize({ width, height: width < 768 ? 844 : 900 })
    await expect(row).toBeVisible()
    const target = await row.boundingBox()
    assert.ok(target && target.width >= 44 && target.height >= 44)
  }
  await row.click()
  await expect(code).toHaveValue('P1')
  await member.getByRole('link', { name: 'Cancelar', exact: true }).click()
  await expect(filter).toHaveValue('P1')
  await expect(row).toBeFocused()
  setStage('sessão encerrada')
  await member.goto(origin + '/session-ended')
  await proof(member, 'sessao-encerrada')

  setStage('município ativo visível com o teclado')
  await admin.bringToFront()
  await admin.goto(origin + '/workspace/catalogs/municipalities')
  const municipality = admin.getByRole('combobox', { name: 'Município', exact: true })
  const listbox = admin.getByRole('listbox', { name: 'Municípios' })
  const cities = listbox.getByRole('option')
  for (const width of [1360, 1199, 1200, 768, 767, 390]) {
    await admin.setViewportSize({ width, height: width < 768 ? 844 : 900 })
    await municipality.fill('São')
    await expect(cities.nth(7)).toBeAttached()
    for (let i = 0; i < 8; i++) await municipality.press('ArrowDown')
    await expect(cities.nth(7)).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => listbox.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await expect(cities.nth(7)).toBeInViewport({ ratio: 0.99 })
    await expect(municipality).toBeFocused()
    for (let i = 0; i < 7; i++) await municipality.press('ArrowUp')
    await expect(cities.first()).toHaveAttribute('aria-selected', 'true')
    await expect(cities.first()).toBeInViewport({ ratio: 0.99 })
    await municipality.press('Escape')
  }

  setStage('setor desativado entre a seleção e o envio')
  const receipt = z.object({ data: z.object({ id: z.uuid(), revision: z.int() }) })
  const departmentUrl = origin + '/api/v1/departments'
  const employeeUrl = origin + '/api/v1/employees'
  const writeHeaders = () => ({
    Origin: origin,
    'x-sgi-context': adminContext,
    'Idempotency-Key': randomUUID(),
  })
  const created = await admin.request.post(departmentUrl, {
    headers: writeHeaders(),
    data: { name: 'Setor de concorrência da interface' },
  })
  assert.equal(created.status(), 201)
  const obsolete = receipt.parse(await created.json()).data
  await admin.goto(origin + '/workspace/employees/new')
  const employeeName = 'Pessoa sintética da validação de setor'
  const fullName = admin.getByLabel('Nome completo', { exact: true })
  const department = admin.getByRole('combobox', { name: 'Setor', exact: true })
  const unit = admin.getByRole('combobox', { name: 'Unidade', exact: true })
  const submit = admin.getByRole('button', { name: 'Salvar colaborador', exact: true })
  await fullName.fill(employeeName)
  await unit.selectOption({ label: 'Matriz' })
  await department.selectOption(obsolete.id)
  const deactivated = await admin.request.post(
    departmentUrl + '/' + obsolete.id + '/deactivations',
    {
      headers: writeHeaders(),
      data: { revision: obsolete.revision },
    },
  )
  assert.equal(deactivated.status(), 200)
  const submitEmployee = async () => {
    const [result] = await Promise.all([
      admin.waitForResponse((r) => r.url() === employeeUrl && r.request().method() === 'POST'),
      submit.click(),
    ])
    return result
  }
  const refused = await submitEmployee()
  assert.equal(refused.status(), 409)
  const refusal = z.object({
    error: z.object({
      code: z.literal('STATE_CONFLICT'),
      fields: z.tuple([
        z.object({ path: z.literal('department_id'), code: z.literal('invalid_value') }),
      ]),
    }),
  })
  refusal.parse(await refused.json())
  await expect(department).toBeFocused()
  await expect(department).toHaveAccessibleDescription('Selecione um setor ativo da empresa.')
  await expect(fullName).toHaveValue(employeeName)
  await expect(submit).toBeDisabled()
  await expect(department.locator('option[value="' + obsolete.id + '"]')).toHaveCount(0)
  await department.selectOption({ label: 'Administrativo' })
  const replacement = await department.inputValue()
  const saved = await submitEmployee()
  assert.equal(saved.status(), 201)
  await expect(admin.getByRole('heading', { name: 'Colaborador cadastrado' })).toBeVisible()
  const stored = receipt.parse(await saved.json()).data
  const detail = await admin.request.get(employeeUrl + '/' + stored.id + '?view=employment', {
    headers: { 'x-sgi-context': adminContext },
  })
  assert.equal(detail.status(), 200)
  z.object({
    data: z.object({
      full_name: z.literal(employeeName),
      department_id: z.literal(replacement),
      department_active: z.literal(true),
    }),
  }).parse(await detail.json())
}
