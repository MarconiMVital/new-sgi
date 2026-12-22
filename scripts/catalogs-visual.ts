// Evidências do emulador com empresas, contas e dados sintéticos separados.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect, type Page } from '@playwright/test'
import { z } from 'zod'
import { checkPlatformVisual } from './platform-visual.ts'

const output = process.argv.includes('--regression')
  ? 'artifacts/regressao-08-16/cadastros-local'
  : 'docs/evidencias/cadastros'
const created = z.object({ data: z.object({ id: z.uuid(), revision: z.int() }) })

export async function checkCatalogScreens(
  admin: Page,
  projectManager: Page,
  clientManager: Page,
  origin: string,
  contexts: { admin: string; projects: string; clients: string },
  stage: (step: string) => void,
) {
  assert.equal(new URL(origin).hostname, '127.0.0.1')
  const base = origin + '/workspace/catalogs'
  const api = origin + '/api/v1/'
  const shot = async (screen: string, page = admin) => {
    stage('visual ' + screen)
    await checkPlatformVisual(page, screen, output)
  }
  const headers = (context: string, key = randomUUID()) => ({
    Origin: origin,
    'X-SGI-Context': context,
    'Idempotency-Key': key,
  })
  const insert = async (page: Page, context: string, path: string, data: object) => {
    const result = await page.request.post(api + path, { headers: headers(context), data })
    assert.equal(result.status(), 201, 'Criação autenticada de ' + path)
    return created.parse(await result.json()).data.id
  }
  stage('hub')
  await admin.goto(base)
  await expect(admin.getByRole('link', { name: /^Novo cliente/ })).toBeVisible()
  await shot('cadastros')
  await admin.getByRole('link', { name: /^Novo cliente/ }).click()
  await admin.getByLabel('Nome do cliente').fill('Vale')
  const [clientReply] = await Promise.all([
    admin.waitForResponse(
      (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/clients',
    ),
    admin.getByRole('button', { name: 'Salvar cliente' }).click(),
  ])
  assert.equal(clientReply.status(), 201)
  const vale = created.parse(await clientReply.json()).data.id
  const renova = await insert(admin, contexts.admin, 'clients', { name: 'Renova' })
  stage('isolamento dos gestores')
  const other = await insert(clientManager, contexts.clients, 'clients', {
    name: 'Cliente da outra empresa',
  })
  assert.equal((await admin.request.get(api + 'clients/' + other)).status(), 404)
  assert.equal((await clientManager.request.get(api + 'clients/' + vale)).status(), 404)
  assert.equal((await projectManager.request.get(api + 'clients')).status(), 403)
  assert.equal((await clientManager.request.get(api + 'projects')).status(), 403)
  assert.equal(
    (await projectManager.request.get(api + 'vehicle-catalogs/vehicle_type')).status(),
    403,
  )
  assert.equal(
    (await clientManager.request.get(api + 'selectors/municipalities?purpose=unit')).status(),
    403,
  )
  const fields = { code: 'P-104', label: 'Obra', is_internal: false }
  assert.equal(
    (
      await projectManager.request.post(api + 'projects', {
        headers: headers(contexts.projects),
        data: { ...fields, client_id: other },
      })
    ).status(),
    422,
  )
  await projectManager.goto(base)
  await expect(projectManager.getByRole('link', { name: /^Novo projeto/ })).toBeVisible()
  await expect(projectManager.getByRole('link', { name: /^Novo cliente/ })).toHaveCount(0)
  stage('projeto externo e interno')
  await projectManager.getByRole('link', { name: /^Novo projeto/ }).click()
  await projectManager.getByLabel('Código', { exact: true }).fill(fields.code)
  await projectManager.getByLabel('Nome', { exact: true }).fill(fields.label)
  const customer = projectManager.getByRole('combobox', { name: 'Cliente obrigatório' })
  await customer.selectOption(vale)
  await shot('novo-projeto', projectManager)
  const checkbox = projectManager.getByRole('checkbox', { name: 'Projeto interno' })
  await checkbox.check()
  await expect(
    projectManager.locator('[name=client_id],input[value="Interno"]').first(),
  ).toBeDisabled()
  await checkbox.uncheck()
  await projectManager.getByRole('button', { name: 'Salvar projeto' }).click()
  await expect(customer).toBeFocused()
  await expect(customer).toHaveValue('')
  await customer.selectOption(vale)
  const [projectReply] = await Promise.all([
    projectManager.waitForResponse(
      (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/projects',
    ),
    projectManager.getByRole('button', { name: 'Salvar projeto' }).click(),
  ])
  assert.equal(projectReply.status(), 201)
  const first = created.parse(await projectReply.json()).data.id
  const second = await insert(projectManager, contexts.projects, 'projects', {
    ...fields,
    client_id: renova,
  })
  const third = await insert(projectManager, contexts.projects, 'projects', {
    ...fields,
    is_internal: true,
  })
  assert.equal(new Set([first, second, third]).size, 3)
  assert.equal(
    (
      await projectManager.request.post(api + 'projects', {
        headers: headers(contexts.projects),
        data: { ...fields, code: ' p-104 ', client_id: vale },
      })
    ).status(),
    409,
  )
  await projectManager.goto(base + '/projects/new')
  await projectManager.getByLabel('Código', { exact: true }).fill('p-104')
  await customer.selectOption(vale)
  await projectManager.getByRole('button', { name: 'Verificar código' }).click()
  await expect(projectManager.getByText('Código já utilizado')).toBeVisible()
  await shot('codigo-duplicado', projectManager)
  stage('opções veiculares')
  await admin.goto(base + '/vehicle-catalogs')
  await expect(admin.getByText(/Caminhonete/).first()).toBeVisible()
  await admin.getByLabel('Tipo de veículo', { exact: true }).fill('Furgão')
  await admin.getByLabel('Modalidade de propriedade', { exact: true }).fill('Consórcio')
  await shot('tipos-e-propriedade')
  await admin.getByRole('button', { name: 'Salvar opções' }).click()
  await expect(
    admin.getByRole('heading', { name: 'Opções cadastradas', exact: true }),
  ).toBeVisible()
  await admin.getByRole('button', { name: 'Gerenciar opções' }).click()
  await admin.getByText('Gerenciar tipos', { exact: true }).click()
  await admin.getByRole('button', { name: 'Editar Furgão' }).click()
  await admin.getByRole('button', { name: 'Desativar opção' }).click()
  await admin.getByRole('button', { name: 'Confirmar desativação' }).click()
  await expect(admin.getByText('Inativa', { exact: true })).toBeVisible()
  stage('municípios homônimos')
  await admin.goto(base + '/municipalities')
  const input = admin.getByRole('combobox', { name: 'Município', exact: true })
  const national = admin.getByRole('listbox', { name: 'Municípios' }).getByRole('option')
  const [search] = await Promise.all([
    admin.waitForResponse((response) => {
      const url = new URL(response.url())
      return (
        url.pathname === '/api/v1/selectors/municipalities' &&
        url.searchParams.get('q') === 'Bom Jesus'
      )
    }),
    input.fill('Bom Jesus'),
  ])
  stage('consulta nacional HTTP ' + search.status())
  assert.equal(search.status(), 200)
  await expect(national.first()).toContainText('Bom Jesus / PI')
  for (const width of [1360, 1199, 1200, 1024, 767, 768, 390]) {
    await admin.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const [index, uf] of ['PI', 'RN', 'PB', 'SC', 'RS'].entries()) {
      stage('ordem nacional ' + uf + ' a ' + width + ' px')
      await expect(national.nth(index)).toContainText('Bom Jesus / ' + uf)
    }
    await expect(national.nth(5)).not.toContainText(/^Bom Jesus \/ /)
  }
  await shot('municipio-por-nome')
  for (const [uf, code] of [
    ['PI', '2201903'],
    ['RS', '4302303'],
  ] as const) {
    await admin.getByText('Filtrar por UF', { exact: true }).click()
    await admin.getByLabel('UF', { exact: true }).selectOption(uf)
    await input.fill('Bom Jesus')
    await expect(
      admin.getByRole('option', { name: new RegExp('^Bom Jesus / ' + uf + ' ' + code) }),
    ).toBeVisible()
    await input.press('ArrowDown')
    await input.press('Enter')
    await expect(admin.getByText('Código IBGE · ' + code)).toBeVisible()
    if (uf === 'PI') await admin.getByRole('button', { name: 'Alterar município' }).click()
  }
  await admin.getByRole('link', { name: 'Concluir' }).click()
  await expect(admin.getByRole('heading', { name: 'Cadastros da empresa' })).toBeVisible()

  stage('persistência dos códigos IBGE')
  await admin.setViewportSize({ width: 390, height: 844 })
  for (const [uf, code] of [
    ['PI', '2201903'],
    ['RS', '4302303'],
  ] as const) {
    await admin.goto(origin + '/workspace/units/new')
    await admin.getByLabel('Nome', { exact: true }).fill('Filial de teste ' + uf)
    await admin.getByRole('combobox', { name: 'Catálogo de municípios' }).fill('Bom Jesus')
    await admin.getByRole('option', { name: new RegExp('^Bom Jesus / ' + uf + ' ' + code) }).click()
    const [reply] = await Promise.all([
      admin.waitForResponse(
        (r) => new URL(r.url()).pathname === '/api/v1/units' && r.request().method() === 'POST',
      ),
      admin.getByRole('button', { name: 'Salvar unidade' }).click(),
    ])
    assert.equal(reply.status(), 201)
    const saved = created.parse(await reply.json()).data.id
    const read = await admin.request.get(api + 'units/' + saved, {
      headers: { 'X-SGI-Context': contexts.admin },
    })
    assert.equal(read.status(), 200)
    const current = z
      .object({ data: z.object({ city: z.object({ code: z.string(), uf: z.string() }) }) })
      .parse(await read.json())
    assert.deepEqual(current.data.city, { code, uf })
  }
}
