import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { build } from 'vite'
import { resolve, join } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { fixtureData, id, second, trip, detail } from '../requests-browser/fixture'
const origin = 'http://127.0.0.1:3198'
const root = origin + '/workspace/requests'
let output: string
test.use({ hasTouch: true })
test.skip(!!process.env.SGI_PREVIEW_URL, 'Comparação visual de componentes no Chromium local.')
test.beforeAll(async () => {
  output = await mkdtemp(join(tmpdir(), 'sgi-requests-ui-'))
  await build({
    root: resolve('tests/requests-browser'),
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
async function mount(page: Page, approved?: ReturnType<typeof trip>) {
  await page.route(origin + '/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (approved && path.startsWith('/api/v1/')) {
      if (['PUT', 'POST'].includes(route.request().method())) {
        const body = route.request().postDataJSON()
        approved.revision++
        const at = '2026-12-10T14:00:00Z'
        if (path.endsWith('transport-replacements')) {
          const previous = approved.assignments[0]!
          previous.valid_until = at
          previous.reserved = false
          approved.assignments.push({
            ...previous,
            id: second,
            vehicle_id: second,
            plate: 'KLM-8834',
            valid_from: at,
            valid_until: null,
            effective_at: at,
            replaces_id: previous.id,
            reason: body.reason,
            reserved: true,
          })
          approved.events.push({
            revision: approved.revision,
            operation: 'trips.replace',
            actor_name: 'Rafael Lima',
            at,
            changes: { assignment_id: second },
          })
        } else if (path.includes('/usage/')) {
          const [, day, vehicle] = path.split('/usage/').join('/').split('/').slice(-3)
          approved.usage = body.entries.map((e: { km: string; project_id: string }) => ({
            ...e,
            day,
            vehicle_id: vehicle,
          }))
          approved.events.push({
            revision: approved.revision,
            operation: 'trips.usage',
            actor_name: 'Rafael Lima',
            at,
            changes: { day: day!, vehicle_id: vehicle!, after: body.entries },
          })
        } else {
          approved.final_date = approved.effective_end = body.final_date
          approved.status = 'ended'
          approved.events.push({
            revision: approved.revision,
            operation: 'trips.finish',
            actor_name: 'Rafael Lima',
            at,
            changes: { return_date: approved.return_date, effective_end: body.final_date },
          })
        }
        return route.fulfill({
          json: { data: { id, revision: approved.revision, state: 'approved' } },
        })
      }

      if (path.endsWith('/' + id)) return route.fulfill({ json: { data: detail('approved') } })
      if (path.endsWith('/transport')) return route.fulfill({ json: { data: approved } })
      if (path.endsWith('/vehicles'))
        return route.fulfill({
          json: { data: [{ id: second, plate: 'KLM-8834', make: 'Renault', model: 'Master' }] },
        })
    }
    if (route.request().method() === 'POST' && path.endsWith('/resubmissions'))
      return route.fulfill({ json: { data: { id, revision: 3, state: 'pending' } } })
    if (path.startsWith('/api/v1/'))
      return route.fulfill({
        json: {
          data: fixtureData(path, new URL(page.url()).pathname.endsWith('/correct')),
          meta: { total: 1, next_cursor: null },
        },
      })
    if (path.startsWith('/assets/')) return route.fulfill({ path: join(output, path.slice(1)) })
    if (/^\/(platform|auth|directory)\/[\w-]+\.svg$/.test(path))
      return route.fulfill({ path: resolve('public', path.slice(1)) })
    if (path.startsWith('/workspace/')) return route.fulfill({ path: join(output, 'index.html') })
    return route.abort()
  })
}
test('filtra pedidos e preserva foco e largura nas mudanças de faixa', async ({ page }) => {
  await mount(page)
  await page.goto(root)
  await expect(page.getByRole('link', { name: /LG–/ })).toBeVisible()
  await page.getByRole('button', { name: 'Filtros' }).click()
  const input = page.getByLabel('Ida a partir de')
  await input.fill('2026-12-01')
  await input.focus()
  for (const w of [1360, 1199, 1200, 1024, 768, 767, 390]) {
    await page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 })
    await expect(input).toHaveValue('2026-12-01')
    await expect(input).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(w)
  }
  await page.getByRole('button', { name: 'Aplicar filtros' }).click()
  await expect(page.getByLabel('Ida a partir de')).toHaveValue('2026-12-01')
  expect(new URL(page.url()).searchParams.get('from')).toBeNull()
})
for (const width of [1360, 390])
  test('compara telas de Pessoas em ' + width, async ({ page }, info) => {
    await mount(page)
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    const capture = async (name: string) => {
      await page.evaluate(() => document.fonts.ready.then(() => true))
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      expect(
        (
          await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
        ).violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target)),
      ).toEqual([])
      await page.screenshot({ path: info.outputPath(name + '-' + width + '.png') })
    }
    for (const [name, path, heading] of [
      ['painel', '', 'Minhas solicitações'],
      ['nova', '/new', 'Viagem e projetos'],
      ['correcao', '/' + id + '/correct', 'Corrigir LG–2AD2BC57'],
      ['fila', '/queue?lead', 'Revisão logística'],
      ['revisao', '/' + id + '?lead', 'LG–2AD2BC57'],
    ]) {
      await page.goto(root + path)
      await expect(
        page.getByRole('heading', { name: heading!, exact: true, level: 1 }),
      ).toBeVisible()
      if (name === 'nova' || name === 'correcao')
        await expect(page.getByLabel('Selecionar projeto', { exact: true })).toBeVisible()
      if (name === 'fila' || name === 'painel')
        await expect(page.getByRole('link', { name: /LG–/ })).toBeVisible()
      if (name === 'revisao')
        await expect(page.getByRole('button', { name: 'Aprovar logística' })).toBeAttached()
      await capture(name!)
    }
    for (const action of ['Devolver', 'Reprovar']) {
      const button = page.getByRole('button', { name: action, exact: true })
      await button.click()
      const dialog = page.getByRole('dialog', {
        name: action === 'Devolver' ? 'Devolver para correção' : 'Reprovar solicitação',
      })
      await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
      await capture(action.toLowerCase())
      await page.keyboard.press('Escape')
      await expect(button).toBeFocused()
    }
    await page.goto(root + '/' + id + '/correct')
    await page.getByLabel('Selecionar projeto', { exact: true }).selectOption(id)
    await page.getByRole('button', { name: 'Editar outros dados da viagem' }).click()
    for (const [name, title] of [
      ['equipe', 'Equipe e veículo'],
      ['hospedagem', 'Hospedagem e verba'],
      ['conferencia', 'Corrigir LG–2AD2BC57'],
    ] as const) {
      const next = page.getByRole('button', { name: 'Continuar', exact: true })
      if (width === 390) await next.tap()
      else await next.click()
      await expect(page.getByRole('heading', { name: title, level: 1 })).toBeFocused()
      await capture(name)
    }
    const submit = page.getByRole('button', { name: 'Reenviar à matriz' })
    if (width === 390) await submit.tap()
    else await submit.click()
    await expect(page.getByRole('heading', { name: 'Pedido reenviado' })).toBeVisible()
    await capture('reenviado')
  })

for (const width of [1360, 390])
  test('compara transporte, uso e retorno em ' + width, async ({ page }, info) => {
    const d = trip()
    await page.clock.setFixedTime(new Date('2026-12-21T12:00:00Z'))
    await mount(page, d)
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    const visit = async (path: string) => page.goto(root + '/' + id + path + '?lead')
    const capture = async (name: string) => {
      await page.evaluate(() => document.fonts.ready.then(() => true))
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      expect(
        (
          await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
        ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
      ).toEqual([])
      await page.screenshot({ path: info.outputPath(name + '-' + width + '.png') })
    }
    await visit('')
    await expect(page.getByRole('link', { name: 'Uso por projeto' })).toBeVisible()
    await capture('trip-detail')
    await visit('/transport')
    await page.getByLabel('Novo veículo', { exact: true }).selectOption(second)
    await page.getByLabel('Data e hora da troca (São Paulo)').fill('2026-12-10T11:00')
    const reason = page.getByLabel('Motivo obrigatório')
    await reason.fill('Pneu danificado durante o trajeto.')
    await capture('trip-change')
    if (width === 1360) {
      await reason.focus()
      for (const w of [1199, 1200, 1024, 768, 767, 390, 1360]) {
        await page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 })
        await expect(reason).toBeFocused()
        await expect(reason).toHaveValue('Pneu danificado durante o trajeto.')
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(w)
      }
    }
    await page.getByRole('button', { name: 'Confirmar troca' }).click()
    await expect(page.getByRole('heading', { name: 'Troca registrada' })).toBeVisible()
    await capture('trip-change-done')
    await visit('/usage')
    await page.getByLabel('Dia de uso').fill('2026-12-10')
    await page.getByLabel('Veículo atribuído').selectOption(id)
    await page.getByLabel('P-104 · Expansão Sul · Vale (km)').fill('80')
    await page.getByLabel('P-208 · Operação Litoral · Interno (km)').fill('20')
    await capture('trip-usage')
    await page.getByRole('button', { name: 'Salvar quilômetros' }).click()
    await expect(page.getByText('100 km distribuídos · 2 projetos')).toBeVisible()
    await capture('trip-usage-done')
    await visit('/return-date')
    await page.getByLabel('Data final').fill('2026-12-12')
    await capture('trip-return')
    await page.getByLabel('Data final').fill('2026-12-01')
    await page.getByRole('button', { name: 'Confirmar data' }).click()
    await expect(page.getByLabel('Data final')).toHaveAttribute('aria-invalid', 'true')
    await capture('trip-return-error')
    await page.getByLabel('Data final').fill('2026-12-12')
    await page.getByRole('button', { name: 'Confirmar data' }).click()
    await expect(page.getByRole('heading', { name: 'Término registrado' })).toBeVisible()
    await capture('trip-return-done')
    d.status = 'in_progress'
    d.final_date = null
    d.effective_end = d.return_date = '2026-12-13'
    for (const [day, title, name] of [
      ['2026-12-14', 'Prorrogar viagem?', 'extension'],
      ['2026-12-12', 'Antecipar retorno?', 'early'],
    ] as const) {
      await visit('/return-date')
      await page.getByLabel('Data final').fill(day)
      const review = page.getByRole('button', { name: 'Revisar alteração' })
      if (width === 390) await review.tap()
      else await review.click()
      await expect(page.getByRole('heading', { name: title })).toBeFocused()
      await capture('trip-' + name)
    }
  })

for (const width of [1360, 390]) {
  test('validação de data e descarte explícito dos km em ' + width, async ({ page }, info) => {
    const d = trip()
    const previous = d.assignments[0]!
    const at = '2026-12-10T14:00:00Z'
    previous.valid_until = at
    d.assignments.push({
      ...previous,
      id: second,
      vehicle_id: second,
      plate: 'KLM-8834',
      valid_from: at,
      valid_until: null,
    })
    d.usage = [
      { vehicle_id: id, project_id: id, day: d.departure_date, km: '30.000' },
      { vehicle_id: second, project_id: id, day: d.departure_date, km: '80.000' },
    ]
    await mount(page, d)
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.goto(root + '/new')
    await page.getByRole('button', { name: 'Continuar' }).click()
    const date = page.getByLabel('Data da ida')
    await date.fill(d.departure_date)
    await date.press('Tab')
    await expect(date).toHaveAttribute('aria-invalid', 'false')
    await expect(page.getByLabel('Horário de saída')).toHaveAccessibleDescription(
      'Informe o horário de saída.',
    )
    await page.screenshot({ path: info.outputPath('pedido-data-corrigida.png') })
    await page.goto(root + '/' + id + '/usage?lead')
    await page.getByLabel('Dia de uso').fill(d.departure_date)
    const vehicle = page.getByLabel('Veículo atribuído')
    await vehicle.selectOption(id)
    const km = page.getByLabel(/P-104.*km/)
    const other = page.getByLabel(/P-208.*km/)
    await km.fill('-1')
    await other.fill('100,0001')
    await page.getByRole('button', { name: 'Salvar quilômetros' }).click()
    await expect(km).toBeFocused()
    await km.fill('35,125')
    await expect(km).toHaveAttribute('aria-invalid', 'false')
    await expect(other).toHaveAttribute('aria-invalid', 'true')
    await vehicle.focus()
    await vehicle.selectOption(second)
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
    if (width === 1360) {
      for (const w of [1199, 1200, 1024, 768, 767, 1360]) {
        await page.setViewportSize({ width: w, height: 900 })
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(w)
        await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.screenshot({ path: info.outputPath('km-confirmar-descarte.png') })
    await page.keyboard.press('Escape')
    await expect(vehicle).toBeFocused()
    await expect(km).toHaveValue('35,125')
    await vehicle.selectOption(second)
    const discard = dialog.getByRole('button', { name: 'Descartar alterações' })
    if (width === 390) await discard.tap()
    else await discard.click()
    await expect(km).toHaveValue('80,000')
    await vehicle.selectOption(id)
    await expect(km).toHaveValue('30,000')
    expect(d.revision).toBe(2)
  })
}

test('envio de materiais conserva preenchimento e foco nas faixas de tela', async ({ page }) => {
  await mount(page)
  await page.goto(root + '/new')
  await page.getByLabel('Modalidade da solicitação').selectOption('materials')
  await page.getByLabel('Município de origem / UF', { exact: true }).selectOption('3509502')
  await page.getByLabel('Município de destino / UF', { exact: true }).selectOption('3548500')
  await page.getByLabel('Data da ida').fill('2026-12-23')
  await page.getByLabel('Horário de saída').fill('07:30')
  await page.getByLabel('Selecionar projeto', { exact: true }).selectOption(id)
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.getByLabel('Necessidade de transporte').fill('Carga frágil')
  await page.getByLabel('Destinatário', { exact: true }).selectOption(second)
  const item = page.getByLabel('Descrição', { exact: true })
  await item.fill('Peças de reposição')
  for (const width of [390, 767, 768, 1199, 1200, 1360]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await expect(item).toBeFocused()
    await expect(item).toHaveValue('Peças de reposição')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    if (width === 390 || width === 1360)
      expect(
        (
          await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
        ).violations.map((v) => v.id),
      ).toEqual([])
  }
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page.getByText('Peças de reposição', { exact: true })).toBeVisible()
  await expect(page.getByText('Hospedagem', { exact: true })).toHaveCount(0)
})
