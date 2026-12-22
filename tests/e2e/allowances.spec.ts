import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { build } from 'vite'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'
import { detail, counts, item } from '../allowances-browser/fixture'

const origin = 'http://127.0.0.1:3198'
const second = 'e7858bfe-ddec-46a0-9b03-53adeb09c9b8'
let output: string
test.use({ hasTouch: true })
test.skip(
  !!process.env.SGI_PREVIEW_URL,
  'Comparação visual com dados controlados no Chromium local.',
)

test.beforeAll(async () => {
  output = await mkdtemp(join(tmpdir(), 'sgi-allowances-ui-'))
  await build({
    root: resolve('tests/allowances-browser'),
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
  const people = [detail(), { ...detail(), id: second, employee_name: 'Sofia Alves' }]
  await page.route(origin + '/**', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname
    if (path === '/api/v1/allowances') {
      const pending = people.filter((p) => p.finance_state === 'awaiting_finance')
      return route.fulfill({
        json: {
          data:
            url.searchParams.get('category') === 'awaiting_finance'
              ? pending.map((p) => ({ ...item, id: p.id, employee_name: p.employee_name }))
              : [],
          meta: {
            total: pending.length,
            counts: { ...counts, awaiting_finance: pending.length },
            pending_cents: String(pending.length * 10000),
            next_cursor: null,
          },
        },
      })
    }
    if (path.startsWith('/api/v1/allowances/')) {
      const p = people.find((p) => p.id === path.split('/')[4])!
      if (req.method() === 'POST') {
        const body = req.postDataJSON()
        p.revision++
        if (path.endsWith('/supplements')) {
          p.supplements.push({
            amount_cents: body.amount_cents,
            author_name: 'Bruno Santos',
            authorized_at: '2026-12-15T12:00:00Z',
          })
          p.total_cents = String(BigInt(p.total_cents!) + BigInt(body.amount_cents))
        } else {
          p.finance_state =
            body.decision === 'reject'
              ? 'rejected'
              : body.decision === 'approve'
                ? 'approved'
                : 'adjusted'
          p.settlement_state = body.decision === 'reject' ? 'not_required' : 'pending'
          p.reason = body.reason ?? null
          p.final_cents = body.decision === 'reject' ? null : (body.final_cents ?? p.reviewed_cents)
          p.total_cents = p.final_cents
          p.decided_at = '2026-12-14T12:00:00Z'
          p.decided_by_name = 'Bruno Santos'
        }
      }
      return route.fulfill({ json: { data: p } })
    }
    if (path.startsWith('/assets/')) return route.fulfill({ path: join(output, path.slice(1)) })
    if (/^\/(directory|platform|auth)\/[\w-]+\.svg$/.test(path))
      return route.fulfill({ path: resolve('public', path.slice(1)) })
    if (path.startsWith('/workspace/')) return route.fulfill({ path: join(output, 'index.html') })
    return route.abort()
  })
}
for (const width of [1360, 390]) {
  test('confere a decisão financeira por pessoa em ' + width, async ({ page }, info) => {
    test.setTimeout(60000)
    await mount(page)
    const height = width === 390 ? 844 : 900
    await page.setViewportSize({ width, height })
    const capture = async (name: string) => {
      await page.evaluate(() => document.fonts.ready.then(() => true))
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      const scan = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
      expect(scan.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: info.outputPath(name + '-' + width + '.png') })
    }
    await page.goto(origin + '/workspace/finance')
    await expect(page.getByText('R$ 200,00')).toBeVisible()
    await expect(page.getByText('Competência atual')).toBeVisible()
    await capture('dashboard')
    await page.getByRole('link', { name: 'Revisar verbas' }).click()
    await expect(page.getByRole('link', { name: 'Sofia Alves' })).toBeVisible()
    const ana = page
      .getByRole('row')
      .filter({ has: page.getByRole('link', { name: 'Ana Ribeiro' }) })
    const approvalLabel =
      width === 390
        ? ana.getByText('Logística aprovada ·', { exact: true })
        : page.getByRole('columnheader', { name: 'Logística aprovada' })
    await expect(approvalLabel).toBeVisible()
    await expect(ana.getByText('31/12/2025', { exact: true })).toHaveAttribute(
      'datetime',
      item.logistics_approved_at!,
    )
    await expect(ana.getByText('30/01/2026', { exact: true })).toHaveAttribute(
      'datetime',
      item.departure_date,
    )
    await capture('queue')
    await page.getByRole('link', { name: 'Ana Ribeiro' }).click()
    await expect(page.getByRole('heading', { name: 'Avaliar verba' })).toBeVisible()
    await capture('ana')
    const adjust = page.getByRole('button', { name: 'Ajustar valor' })
    if (width === 1360) {
      await adjust.hover()
      await expect(adjust).toHaveCSS('cursor', 'pointer')
    }
    await adjust.click()
    const authorized = page.getByLabel('Valor autorizado (R$)')
    const reason = page.getByLabel('Justificativa')
    await authorized.fill('0')
    await page.getByRole('button', { name: 'Confirmar ajuste' }).click()
    await expect(authorized).toBeFocused()
    await authorized.fill('-1')
    await authorized.press('Tab')
    await expect(authorized).toHaveAttribute('aria-invalid', 'true')
    await authorized.fill('85,00')
    await expect(authorized).toHaveAttribute('aria-invalid', 'false')
    await expect(reason).toHaveAttribute('aria-invalid', 'true')
    await reason.fill('Adequação ao período da viagem.')
    await reason.focus()
    if (width === 1360)
      for (const w of [1199, 1200, 1024, 768, 767, 390, 1360]) {
        await page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 })
        await expect(reason).toBeFocused()
        await expect(reason).toHaveValue('Adequação ao período da viagem.')
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(w)
      }
    await capture('adjust')
    await page.keyboard.press('Escape')
    await expect(adjust).toBeFocused()
    await page.getByRole('button', { name: 'Reprovar', exact: true }).click()
    await page.getByRole('button', { name: 'Confirmar reprovação' }).click()
    const rejectReason = page.getByRole('textbox', { name: /Motivo obrigatório/ })
    await expect(rejectReason).toBeFocused()
    await rejectReason.fill('Despesa já coberta pela empresa.')
    await capture('reject')
    await page.getByRole('button', { name: 'Confirmar reprovação' }).click()
    await expect(page.getByText('Sem autorização')).toBeVisible()
    await page.getByRole('link', { name: 'Voltar às verbas' }).click()
    await expect(page.getByRole('heading', { name: 'Aguardando avaliação' })).toBeFocused()
    await expect(page.getByRole('link', { name: 'Ana Ribeiro' })).toHaveCount(0)
    await page.getByRole('link', { name: 'Sofia Alves' }).click()
    await page.getByRole('button', { name: 'Aprovar', exact: true }).click()
    await expect(page.getByText('Autorização inicial')).toBeVisible()
    await capture('sofia')
    await page.getByRole('button', { name: 'Autorizar complemento' }).click()
    const extra = page.getByLabel('Acréscimo (R$)')
    await extra.fill('0')
    await page.getByRole('button', { name: 'Autorizar complemento' }).click()
    for (const value of ['-10', 'um', '92233720368547758,07']) {
      await extra.fill(value)
      await extra.press('Tab')
      await expect(extra).toHaveAttribute('aria-invalid', 'true')
    }
    await expect(extra).toHaveAccessibleDescription('O total ultrapassa o limite de representação.')
    await extra.fill('10,00')
    await expect(extra).toHaveAttribute('aria-invalid', 'false')
    await capture('supplement')
    const authorize = page.getByRole('button', { name: 'Autorizar R$ 10,00' })
    if (width === 390) await authorize.tap()
    else await authorize.click()
    await expect(page.getByText('Complemento de R$ 10,00')).toBeVisible()
    await expect(page.getByText('R$ 110,00', { exact: true })).toBeVisible()
  })
  test(
    'distingue competências, virada da aprovação e legado em ' + width,
    async ({ page }, info) => {
      await mount(page)
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      const midnight = '2026-01-01T03:00:00Z'
      const rows = [
        { ...item, logistics_approved_at: midnight },
        {
          ...item,
          id: second,
          request_id: second,
          employee_name: 'Sofia Alves',
          logistics_approved_at: null,
          departure_date: '2025-12-30',
        },
        ...Array.from({ length: 4 }, (_, index) => ({
          ...item,
          id: '68e9e6ff-79b6-4298-b2db-df23086f106' + index,
          employee_name: 'Participante ' + (index + 3),
        })),
      ]
      await page.route('**/api/v1/allowances?**', (route) =>
        route.fulfill({
          json: {
            data: new URL(route.request().url()).searchParams.has('limit')
              ? rows.slice(0, 3)
              : rows,
            meta: {
              total: rows.length,
              counts: { ...counts, awaiting_finance: rows.length },
              pending_cents: '0',
              next_cursor: null,
            },
          },
        }),
      )
      await page.goto(origin + '/workspace/finance')
      await expect(
        page.getByRole('definition').filter({ hasText: 'Todas as competências' }),
      ).toHaveText('6Todas as competências')
      await expect(page.getByText('R$ 0,00')).toBeVisible()
      await expect(page.getByText('Competência atual')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await page.screenshot({ path: info.outputPath('painel-competencias-' + width + '.png') })
      await page.getByRole('link', { name: 'Revisar verbas' }).click()
      await expect(page.getByText('01/01/2026')).toHaveAttribute('datetime', midnight)
      await expect(page.getByText('Não identificada')).toBeVisible()
      await expect(page.getByText('30/12/2025')).toHaveAttribute('datetime', '2025-12-30')
    },
  )
}
