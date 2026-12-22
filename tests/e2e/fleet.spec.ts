import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { build } from 'vite'
import { resolve, join } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'

const origin = 'http://127.0.0.1:3194'
const id = '2ad2bc57-1449-4005-9dfe-92e23e1035b3'
const other = '77065346-2e4d-45c1-a0d8-31070b0b263a'
const row = {
  id,
  revision: 1,
  plate: 'GHT–4A21',
  make: 'Fiat',
  model: 'Strada',
  unit_id: id,
  unit_name: 'Campinas',
  municipality: '3509502',
  municipality_name: 'Campinas / SP',
  vehicle_type: 'utility',
  vehicle_type_label: 'Utilitário',
  ownership: 'own',
  ownership_label: 'Próprio',
}
const city = { code: '3509502', name: 'Campinas', uf: 'SP' }
const project = {
  id: other,
  code: 'P-104',
  label: 'Expansão Sul',
  client_id: id,
  client_name: 'Cliente de ensaio',
  is_internal: false,
}
const doc = {
  id,
  document_id: id,
  file_id: other,
  kind: 'crlv',
  name: 'CRLV digital',
  reference_year: 2026,
  version: 1,
  actor_name: 'Rafael Lima',
  created_at: '2026-12-21T10:00:00Z',
}
const detail = {
  ...row,
  documents: [doc],
  projects: [{ ...project, project_id: other, valid_from: '2026-12-01', valid_to: null }],
}
test.skip(!!process.env.SGI_PREVIEW_URL, 'Comparação de componentes no Chromium local.')
let output: string
test.beforeAll(async () => {
  output = await mkdtemp(join(tmpdir(), 'sgi-fleet-ui-'))
  await build({
    root: resolve('tests/fleet-browser'),
    envDir: false,
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    define: {
      'process.env.NODE_ENV': '"production"',
      'process.env.__NEXT_IMAGE_OPTS': 'undefined',
      'process.env.__NEXT_CLIENT_LOGGING_ENABLED': 'false',
    },
    resolve: {
      alias: { '@': resolve('.'), 'next/image': resolve('node_modules/next/dist/api/image.js') },
    },
    build: { outDir: output, emptyOutDir: false },
  })
})
test.afterAll(async () => {
  if (output) await rm(output, { recursive: true, force: true })
})
async function mount(page: Page) {
  await page.route(origin + '/**', async (route) => {
    const { pathname: p, searchParams: q } = new URL(route.request().url())
    if (p.startsWith('/api/v1/')) {
      let data: unknown = detail
      if (p.endsWith('/vehicles'))
        data = [row, { ...row, id: other, plate: 'KLM–8B34', model: 'Master', unit_name: 'Santos' }]
      else if (p.endsWith('/notifications'))
        data = [
          {
            id,
            vehicle_id: id,
            read_at: null,
            occurred_at: '2026-12-21T13:00:00Z',
            email_state: 'accepted',
          },
        ]
      else if (p.endsWith('/history'))
        data = [
          {
            id,
            unit_id: id,
            unit_name: row.unit_name,
            plate: row.plate,
            municipality: row.municipality,
            municipality_name: row.municipality_name,
            ownership: row.ownership,
            ownership_label: row.ownership_label,
            effective_at: '2026-12-21T13:00:00Z',
            valid_until: null,
          },
        ]
      else if (p.endsWith('/facets'))
        data = {
          units: [{ id, name: 'Campinas' }],
          municipalities: [{ ibge_code: city.code, name: city.name, uf: 'SP' }],
          clients: [{ id, name: 'Cliente de ensaio' }],
          projects: [project],
        }
      else if (p.endsWith('/units')) data = [{ id, name: 'Campinas', city }]
      else if (p.endsWith('/municipalities')) data = [city]
      else if (p.endsWith('/projects')) data = [{ ...project, revision: 1 }]
      else if (p.endsWith('/vehicle-catalogs')) {
        const own = q.get('kind') === 'ownership'
        data = [
          {
            id,
            kind: q.get('kind'),
            code: own ? 'own' : 'utility',
            label: own ? 'Próprio' : 'Utilitário',
          },
        ]
      }
      return route.fulfill({ json: { data, meta: { total: 2, next_cursor: null } } })
    }
    if (p.startsWith('/assets/')) return route.fulfill({ path: join(output, p.slice(1)) })
    if (/^\/(platform|auth|directory)\/[\w-]+\.svg$/.test(p))
      return route.fulfill({ path: resolve('public', p.slice(1)) })
    if (p.startsWith('/workspace/')) return route.fulfill({ path: join(output, 'index.html') })
    return route.abort()
  })
}
test('a frota preserva consulta e foco nas sete larguras e exibe cartões rotulados', async ({
  page,
}, info) => {
  await mount(page)
  await page.goto(origin + '/workspace/vehicles')
  const plate = page.getByRole('link', { name: row.plate })
  await expect(plate).toBeVisible()
  await expect(page.locator('.platform')).toHaveCSS('background-color', 'rgb(243, 246, 245)')
  await expect(page.getByRole('link', { name: 'Cadastrar veículo' })).toHaveCSS(
    'background-color',
    'rgb(16, 77, 82)',
  )
  await plate.focus()
  for (const width of [1360, 1199, 1200, 1024, 768, 767, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await expect(plate).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    if (width === 1360 || width === 390) {
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: info.outputPath('frota-' + width + '.png') })
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map(
          (v) => v.id + ': ' + v.nodes.map((n) => n.target),
        ),
      ).toEqual([])
    }
  }
  await page.getByRole('button', { name: 'Filtros', exact: true }).click()
  await page.getByLabel('Placa', { exact: true }).fill('GHT')
  await page.getByRole('button', { name: 'Aplicar filtros' }).click()
  await expect(page.getByLabel('Placa', { exact: true })).toHaveValue('GHT')
  expect(new URL(page.url()).searchParams.get('plate')).toBeNull()
})
test('cadastro, ficha e edição apresentam campos e ação final por teclado e toque', async ({
  page,
}, info) => {
  await mount(page)
  for (const width of [1360, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const [screen, path] of [
      ['cadastro', 'new'],
      ['ficha', id],
      ['edicao', id + '/edit'],
    ] as const) {
      await page.goto(origin + '/workspace/vehicles/' + path)
      if (screen === 'ficha')
        await expect(page.getByRole('heading', { name: row.plate })).toBeVisible()
      else await expect(page.getByRole('option', { name: 'Próprio' })).toBeAttached()
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: info.outputPath(screen + '-' + width + '.png') })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map(
          (v) => v.id + ': ' + v.nodes.map((n) => n.target),
        ),
      ).toEqual([])
      if (screen === 'cadastro') {
        const submit = page.getByRole('button', { name: 'Salvar cadastro' })
        await submit.scrollIntoViewIfNeeded()
        await expect(submit).toBeInViewport()
        await submit.click()
        await expect(page.getByLabel('Placa', { exact: true })).toBeFocused()
      }
    }
  }
})

test('gerente local consulta ficha e histórico, e o titular abre o aviso da alteração', async ({
  page,
}, info) => {
  await mount(page)
  for (const width of [1360, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const [screen, path, label] of [
      ['filial', 'vehicles/' + id + '?filial', row.plate],
      ['historico', 'vehicles/' + id + '/history?filial', 'Histórico de vínculos'],
      ['aviso', 'notifications', 'Alteração na filial'],
    ] as const) {
      await page.goto(origin + '/workspace/' + path)
      await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible()
      if (screen === 'filial')
        await expect(page.getByRole('link', { name: 'Editar veículo' })).toHaveCount(0)
      if (screen === 'historico')
        await expect(page.getByText('Campinas · ' + row.plate)).toBeVisible()
      if (screen === 'aviso') await expect(page.getByText('Aceito pela Brevo')).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: info.outputPath(screen + '-' + width + '.png') })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map(
          (v) => v.id + ': ' + v.nodes.map((n) => n.target),
        ),
      ).toEqual([])
    }
  }
})

for (const width of [1360, 390]) {
  test('erros de cadastro da frota por campo em ' + width, async ({ page }, info) => {
    await mount(page)
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.goto(origin + '/workspace/vehicles/new')
    await page.getByRole('button', { name: 'Salvar cadastro' }).click()
    const plate = page.getByLabel('Placa', { exact: true })
    await expect(plate).toBeFocused()
    await plate.fill('---')
    await expect(plate).toHaveAttribute('aria-invalid', 'true')
    await plate.fill('QA-1234')
    await plate.press('Tab')
    await expect(plate).toHaveAttribute('aria-invalid', 'false')
    const make = page.getByLabel('Marca', { exact: true })
    await expect(make).toBeFocused()
    await expect(make).toHaveAttribute('aria-invalid', 'true')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.screenshot({ path: info.outputPath('frota-validacao-por-campo.png') })
    await make.fill('Marca de ensaio')
    await expect(make).toHaveAttribute('aria-invalid', 'false')
    const model = page.getByLabel('Modelo', { exact: true })
    await model.fill('Utilitário')
    await expect(model).toHaveAttribute('aria-invalid', 'false')
    const unit = page.getByLabel('Unidade vinculada', { exact: true })
    await unit.selectOption(id)
    await expect(unit).toHaveAttribute('aria-invalid', 'false')
    const ownership = page.getByLabel('Propriedade', { exact: true })
    await expect(ownership).toHaveAttribute('aria-invalid', 'true')
    await ownership.selectOption('own')
    await expect(ownership).toHaveAttribute('aria-invalid', 'false')
  })
}
