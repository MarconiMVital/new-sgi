// Ensaio A34 em Dev. Todas as mutações de negócio usam verbas criadas na própria execução.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, type BrowserContext, type Page } from '@playwright/test'
import { z } from 'zod'
import { workspaceNotification } from '../lib/fleet/notifications.ts'
import type { verifyAllowances } from './allowances-dev-check.ts'

interface Journey extends Omit<Parameters<typeof verifyAllowances>[0], 'screen'> {
  reader: BrowserContext
  writer: BrowserContext
  concurrentWriter: BrowserContext
  passengerId: string
  visit: (
    ctx: BrowserContext,
    route: string,
    work: (page: Page, capture: (label: string) => Promise<void>) => Promise<void>,
  ) => Promise<void>
}
const uuid = z.uuid()
const cents = z.string().regex(/^(0|[1-9]\d*)$/)
const item = z.object({
  id: uuid,
  revision: z.int().positive(),
  authorized_cents: cents,
  used_cents: cents.nullable(),
  returned_cents: cents.nullable(),
})
const correlation = z.object({
  data: z.object({
    id: uuid,
    state: z.string(),
    revision: z.int(),
    finance_state: z.string(),
    allowances: z.array(
      z.object({ id: uuid, employee_id: uuid, finance_state: z.string().nullable() }),
    ),
    assignments: z.array(z.object({ vehicle_id: uuid, transport: z.string() })),
  }),
})
const allowance = z.object({
  data: z.object({
    revision: z.int(),
    finance_state: z.string(),
    settlement_state: z.string(),
    total_cents: cents.nullable(),
  }),
})
const errorCode = (code: string) => z.object({ error: z.object({ code: z.literal(code) }) })

export async function verifySettlements(input: Journey) {
  const {
    send,
    requester,
    lead,
    evaluator,
    writer,
    concurrentWriter,
    reader,
    other,
    passengerId,
    secondEmployee,
    visit,
  } = input
  const selector = 'selectors/allowances?purpose=settlement'
  await send(reader, 'settlements', 200)
  await send(writer, selector, 200)
  await send(reader, selector, 403)
  for (const actor of [writer, evaluator, requester, lead, other])
    await send(actor, 'settlements', 403)
  const submit = async (
    ctx: BrowserContext,
    path: string,
    data: object,
    key: string = randomUUID(),
  ) => send(ctx, path, 200, 'POST', data, key)
  const create = await send(
    requester,
    'requests',
    201,
    'POST',
    {
      ...input.form,
      departure_date: '2026-01-30',
      employee_ids: [passengerId, secondEmployee],
      allowances: [passengerId, secondEmployee].map((employee_id) => ({
        employee_id,
        requested_cents: '12000',
      })),
    },
    randomUUID(),
  )
  const { id: requestId, revision } = z
    .object({ data: z.object({ id: uuid, revision: z.int() }) })
    .parse(create).data
  const requestPath = 'requests/' + requestId
  const current = async () => correlation.parse(await send(lead, requestPath, 200)).data
  const initial = await current()
  const first = initial.allowances.find((a) => a.employee_id === passengerId)
  const second = initial.allowances.find((a) => a.employee_id === secondEmployee)
  assert.ok(first && second && first.id !== second.id)
  await submit(lead, requestPath + '/decisions', {
    revision,
    decision: 'approve',
    assignments: input.selections,
    reviewed_allowances: initial.allowances.map((a) => ({
      allowance_id: a.id,
      reviewed_cents: '10000',
    })),
  })
  const approved = await current()
  assert.equal(approved.state, 'approved')
  assert.equal(approved.finance_state, 'awaiting_finance')
  assert.deepEqual(
    approved.assignments,
    z
      .array(z.object({ vehicle_id: uuid, transport: z.literal('company_vehicle') }))
      .parse(input.selections),
  )
  const options = async (id: string) =>
    z.object({ data: z.array(item) }).parse(await send(writer, selector + '&id=' + id, 200)).data
  assert.equal((await options(first.id)).length, 0)
  const decide = async (id: string) => {
    const path = 'allowances/' + id
    const pending = allowance.parse(await send(evaluator, path, 200)).data
    assert.equal(pending.finance_state, 'awaiting_finance')
    const result = allowance.parse(
      await submit(evaluator, path + '/decisions', {
        revision: pending.revision,
        decision: 'approve',
      }),
    ).data
    assert.deepEqual([result.total_cents, result.settlement_state], ['10000', 'pending'])
  }
  await decide(first.id)
  const primary = 'allowances/' + first.id + '/settlements'
  await send(writer, primary, 403)
  for (const ctx of [reader, evaluator, requester, lead, other]) {
    await send(ctx, primary, 403, 'POST', { revision: 1, used_cents: '8500' }, randomUUID())
  }
  const before = (await options(first.id))[0]
  assert.equal(before?.used_cents, null)
  const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })
  await visit(writer, '/workspace/settlements/new/' + first.id, async (page, capture) => {
    const field = page.getByLabel('Uso efetivo (R$)', { exact: true })
    await expect(field).toHaveValue('', { timeout: 45000 })
    await field.fill('85,00')
    await page.getByRole('button', { name: 'Registrar uso', exact: true }).click()
    await page.getByRole('button', { name: 'Confirmar uso', exact: true }).click()
    await expect(heading(page, 'Uso registrado')).toBeVisible({ timeout: 45000 })
    await expect(page.getByText(/R\$\s*15,00/).first()).toBeVisible()
    await capture('uso-85-saldo-15')
  })
  const history = async (id: string) =>
    z
      .object({
        data: item.extend({
          departure_date: z.iso.date(),
          history: z.array(
            z.object({
              id: uuid,
              sequence: z.int(),
              used_cents: cents,
              returned_cents: cents.nullable(),
              author_name: z.string().min(1),
            }),
          ),
        }),
      })
      .parse(await send(reader, 'allowances/' + id + '/settlements', 200)).data
  const recorded = await history(first.id)
  assert.deepEqual(
    [
      recorded.authorized_cents,
      recorded.used_cents,
      recorded.returned_cents,
      recorded.history.length,
      recorded.departure_date,
    ],
    ['10000', '8500', null, 1, '2026-01-30'],
  )
  const tripRevision = (await current()).revision
  await send(
    lead,
    requestPath + '/final-date',
    200,
    'PUT',
    { revision: tripRevision, final_date: '2026-02-02' },
    randomUUID(),
  )
  const transport = z
    .object({ data: z.object({ status: z.literal('ended'), final_date: z.literal('2026-02-02') }) })
    .parse(await send(lead, requestPath + '/transport', 200)).data
  assert.equal((await history(first.id)).used_cents, '8500')
  await decide(second.id)
  const base = 'allowances/' + second.id,
    target = base + '/settlements'
  const opt = async () => {
    const result = (await options(second.id))[0]
    assert.ok(result)
    return result
  }
  const record = async (used_cents: string, returned_cents?: string) => {
    const body = {
      revision: (await opt()).revision,
      used_cents,
      ...(returned_cents === undefined ? {} : { returned_cents }),
    }
    const key = randomUUID()
    const once = await submit(writer, target, body, key)
    const again = await submit(writer, target, body, key)
    assert.deepEqual(
      z.object({ data: item }).parse(once).data,
      z.object({ data: item }).parse(again).data,
    )
  }
  await record('0')
  const unused = await history(second.id)
  assert.deepEqual(
    [unused.authorized_cents, unused.used_cents, unused.returned_cents],
    ['10000', '0', null],
  )
  const excess = await send(
    writer,
    target,
    409,
    'POST',
    { revision: (await opt()).revision, used_cents: '11000' },
    randomUUID(),
  )
  z.object({
    error: z.object({ code: z.literal('SUPPLEMENT_REQUIRED'), missing_cents: z.literal('1000') }),
  }).parse(excess)
  const supplement = async (amount_cents: string) => {
    const body = { revision: (await opt()).revision, amount_cents }
    const key = randomUUID()
    for (let i = 0; i < 2; i++) await submit(evaluator, base + '/supplements', body, key)
  }
  await supplement('1000')
  await record('11000')
  await supplement('4000')
  await record('12000', '1000')
  const partialReturn = await history(second.id)
  assert.equal(partialReturn.returned_cents, '1000')
  await record('12000')
  assert.deepEqual(await history(second.id), partialReturn)
  await visit(writer, '/workspace/settlements/new/' + second.id, async (page, capture) => {
    await page
      .getByRole('button', { name: 'Registrar devolução', exact: true })
      .click({ timeout: 45000 })
    const field = page.getByLabel('Valor devolvido (R$)', { exact: true })
    const note = page.getByLabel('Observação (opcional)')
    const confirm = page.getByRole('button', { name: 'Confirmar registro', exact: true })
    await field.fill('20,00')
    await note.fill('Conferência sintética A')
    await submit(concurrentWriter, target, {
      revision: partialReturn.revision,
      used_cents: '12000',
      returned_cents: '3000',
    })
    const refusal = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/v1/' + target,
    )
    await confirm.click()
    const response = await refusal
    assert.equal(response.status(), 409)
    errorCode('STALE_REVISION').parse(await response.json())
    await expect(confirm).toBeDisabled()
    await page.getByRole('button', { name: 'Atualizar valores' }).click()
    await expect(field).toHaveValue('30,00')
    await expect(field).toBeFocused()
    await expect(note).toHaveValue('')
    await expect(page.getByText(/rascunho de devolução foi descartado/i)).toBeVisible()
    await capture('devolucao-reconciliada')
    await confirm.click()
    await expect(heading(page, 'Total devolvido já registrado')).toBeVisible({ timeout: 45000 })
    await capture('devolucao-acumulada')
  })
  const prior = await history(second.id)
  assert.equal(prior.history.length, 4)
  errorCode('VALIDATION_FAILED').parse(
    await send(
      writer,
      target,
      422,
      'POST',
      { revision: prior.revision, used_cents: '13000' },
      randomUUID(),
    ),
  )
  assert.deepEqual(await history(second.id), prior)
  assert.deepEqual(
    [prior.authorized_cents, prior.used_cents, prior.returned_cents],
    ['15000', '12000', '3000'],
  )
  const decisions = async () => {
    const feed = z
      .object({ data: z.array(workspaceNotification) })
      .parse(await send(requester, 'notifications?view=workspace-v2&limit=100', 200))
    return feed.data.filter(
      (notice) => notice.source === 'allowance' && notice.request_id === requestId,
    )
  }
  await expect
    .poll(async () => (await decisions()).length, { timeout: 180000, intervals: [3000] })
    .toBe(2)
  const notices = await decisions()
  assert.equal(notices.length, 2)
  assert.ok(notices.every((n) => n.source === 'allowance' && n.decision === 'approve'))
  const selectedNotice = notices[0]!
  assert.equal(selectedNotice.read_at, null)
  const noticeId = selectedNotice.id
  await send(
    requester,
    'notifications/' + noticeId + '/read?view=workspace-v2',
    200,
    'PUT',
    {},
    randomUUID(),
  )
  assert.ok((await decisions()).find((n) => n.id === noticeId)?.read_at)
  return {
    request_id: requestId,
    allowance_ids: [first.id, second.id],
    prestacao_vigente: recorded.history[0]!.id,
    autorizado_centavos: '10000',
    uso_centavos: '8500',
    saldo_centavos: '1500',
    termino: transport.final_date,
    estado_transporte: transport.status,
    revisoes_segunda_verba: prior.history.length,
    conflito_devolucao: 'rascunho descartado; acumulado de R$ 30 preservado',
    avisos_internos_de_decisao: notices.length,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { runRequestSmoke } = await import('./requests-dev-check.ts')
  await runRequestSmoke(
    process.argv[2] ?? '',
    process.argv.includes('--preflight'),
    false,
    false,
    undefined,
    verifySettlements,
  )
}
