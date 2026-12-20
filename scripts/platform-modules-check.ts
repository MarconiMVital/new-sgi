import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { expect, type Page } from '@playwright/test'
import { z } from 'zod'
import { checkPlatformVisual } from './platform-visual.ts'

const snapshot = z.object({
  data: z.object({
    id: z.uuid(),
    revision: z.int().positive(),
    capability_codes: z.array(z.string()),
  }),
})
const logistics = [
  'employee_directory',
  'finance',
  'hr',
  'logistics',
  'logistics_expenses',
  'vehicle_registry',
]

// Percurso do Superadmin autenticado pelo ensaio local, com empresas exclusivas desta rodada.
export async function checkPlatformModules(page: Page, origin: string, context: string) {
  assert.equal(new URL(origin).hostname, '127.0.0.1')
  const api = origin + '/api/v1/platform/companies'
  const headers = { Origin: origin, 'x-sgi-context': context }
  const writeHeaders = () => ({ ...headers, 'Idempotency-Key': randomUUID() })
  async function create(name: string) {
    const code = 'M04' + randomBytes(4).toString('hex').toUpperCase()
    const response = await page.request.post(api, {
      headers: writeHeaders(),
      data: { name, company_code: code, cnpj: '04252011000110' },
    })
    assert.equal(response.status(), 201)
    return z.object({ data: z.object({ id: z.uuid() }) }).parse(await response.json()).data.id
  }
  async function read(id: string) {
    const response = await page.request.get(api + '/' + id + '/modules', { headers })
    assert.equal(response.status(), 200)
    assert.match(response.headers()['cache-control'] ?? '', /private, no-store/)
    return snapshot.parse(await response.json()).data
  }
  async function put(id: string, revision: number, codes: string[]) {
    return page.request.put(api + '/' + id + '/modules', {
      headers: writeHeaders(),
      data: { revision, capability_codes: codes },
    })
  }
  async function configure(id: string, codes: string[]) {
    const before = await read(id)
    const response = await put(id, before.revision, codes)
    assert.equal(response.status(), 200)
    assert.deepEqual((await read(id)).capability_codes, [...codes].sort())
  }
  async function open(id: string) {
    await page.goto(origin + '/platform/companies/' + id)
    await page.getByRole('link', { name: 'Módulos contratados', exact: true }).click()
    await expect(page.getByRole('checkbox', { name: 'Rateio', exact: true })).toBeVisible()
  }
  const check = (name: string) => page.getByRole('checkbox', { name, exact: true })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  async function capture(state: string) {
    await checkPlatformVisual(page, 'modulos-' + state)
  }

  const a = await create('Registro de ensaio')
  const b = await create('RH de ensaio')
  const c = await create('Financeiro de ensaio')
  await configure(a, ['vehicle_registry'])
  await configure(b, ['hr', 'employee_directory'])
  await configure(c, ['finance'])
  const independent = await Promise.all([a, b, c].map(read))

  const target = await create('Litoral Serviços')
  await open(target)
  await expect(button('Confirmar módulos')).toBeDisabled()
  await capture('contratados')
  const viewport = page.viewportSize()
  await page.setViewportSize({ width: 390, height: 844 })
  const expand = button('Outros módulos e seções')
  await expand.tap()
  await expect(expand).toHaveAttribute('aria-expanded', 'true')
  const hr = check('RH')
  await hr.tap()
  await expect(hr).toBeChecked()
  await button('Cancelar').focus()
  await page.keyboard.press('Enter')
  await expect(hr).toBeFocused()
  await expect(hr).not.toBeChecked()
  await expand.tap()
  await expect(expand).toHaveAttribute('aria-expanded', 'false')
  if (viewport) await page.setViewportSize(viewport)
  await check('Rateio').check()
  await capture('rateio')
  await check('Gestão de Solicitações de Logística').check()
  await expect(page.getByRole('heading', { name: 'Incluir Logística' })).toBeVisible()
  await capture('incluir-logistica')
  await page.getByRole('button', { name: /^Ativar sem Rateio/ }).click()
  await expect(check('Rateio')).not.toBeChecked()
  await capture('ativar-logistica')
  await button('Confirmar módulos').click()
  await expect(page.getByRole('heading', { name: 'Módulos atualizados' })).toBeVisible()
  await capture('sucesso')
  await page.reload()
  await expect(check('Gestão de Solicitações de Logística')).toBeChecked()
  const applied = await read(target)
  assert.deepEqual(applied.capability_codes, logistics)
  for (const code of logistics.filter((item) => item !== 'logistics')) {
    const rejected = await put(
      target,
      applied.revision,
      logistics.filter((item) => item !== code),
    )
    assert.equal(rejected.status(), 409)
    assert.equal((await rejected.json()).error.code, 'DEPENDENCY_REQUIRED')
  }
  const unavailable = await put(
    target,
    applied.revision,
    logistics.filter((item) => item !== 'logistics'),
  )
  assert.equal(unavailable.status(), 503)
  const denied = (await unavailable.json()).error
  assert.equal(denied.code, 'DEPENDENCY_UNAVAILABLE')
  assert.equal(denied.reason, 'obligations_unavailable')
  assert.deepEqual(await read(target), applied)
  assert.deepEqual(await Promise.all([a, b, c].map(read)), independent)

  const blocked = await create('Horizonte Operações')
  await configure(blocked, [...logistics, 'allocation'])
  await open(blocked)
  await button('Outros módulos e seções').click()
  await check('Financeiro').click()
  await expect(page.getByRole('heading', { name: 'Financeiro em uso' })).toBeVisible()
  await capture('financeiro-em-uso')
  await button('Manter configuração').click()

  const empty = await create('Manutenção de ensaio')
  await open(empty)
  await button('Outros módulos e seções').click()
  await check('Manutenção Veicular').check()
  await expect(check('Registro Veicular')).toBeChecked()
  await button('Confirmar módulos').click()
  await expect(page.getByRole('heading', { name: 'Módulos atualizados' })).toBeVisible()
  assert.deepEqual((await read(empty)).capability_codes, ['maintenance', 'vehicle_registry'])

  // Um segundo editor contrata RH depois da leitura da página. A reconfirmação deve preservá-lo.
  const allocation = await create('Rateio de ensaio')
  await open(allocation)
  await check('Rateio').check()
  await configure(allocation, ['hr'])
  await button('Confirmar módulos').click()
  await expect(button('Recarregar configuração')).toBeVisible()
  await capture('conflito')
  await button('Recarregar configuração').click()
  await expect(page.getByText(/Habilitados desde a sua leitura/)).toBeVisible()
  await button('Confirmar módulos').click()
  await expect(page.getByRole('heading', { name: 'Módulos atualizados' })).toBeVisible()
  assert.deepEqual((await read(allocation)).capability_codes, [
    'allocation',
    'finance',
    'hr',
    'vehicle_registry',
  ])
  // Remover somente RH conserva o trio mínimo de Rateio.
  await configure(allocation, ['allocation', 'finance', 'vehicle_registry'])
  await open(allocation)
  const current = await read(allocation)
  await check('Rateio').uncheck()
  await button('Confirmar módulos').click()
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Nada foi salvo')
  await expect(button('Recarregar configuração')).toBeFocused()
  assert.deepEqual(await read(allocation), current)
  await capture('retirada-indisponivel')
  await button('Cancelar').click()
  await expect(check('Rateio')).toBeChecked()
  console.log(
    'SPEC 04: sete empresas locais, configuração atômica, isolamento, conflito e comparação responsiva.',
  )
}
