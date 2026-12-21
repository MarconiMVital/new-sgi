// Ensaio autenticado. Cada POST usa exclusivamente verbas criadas pela própria execução.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import type { BrowserContext } from '@playwright/test'
import { z } from 'zod'

type Send = (
  ctx: BrowserContext,
  path: string,
  expected: number | number[],
  method?: string,
  data?: object,
  key?: string,
) => Promise<unknown>
const receipt = z.object({ data: z.object({ id: z.uuid(), revision: z.int(), state: z.string() }) })
const detail = z.object({
  data: z.object({
    id: z.uuid(),
    revision: z.int(),
    finance_state: z.string(),
    settlement_state: z.string(),
    requested_cents: z.string(),
    reviewed_cents: z.string(),
    final_cents: z.string().nullable(),
    total_cents: z.string().nullable(),
    supplements: z.array(z.object({ amount_cents: z.string() })),
  }),
})
const logistical = z.object({
  data: z.object({
    revision: z.int(),
    state: z.string(),
    allowances: z.array(
      z.object({ id: z.uuid(), employee_id: z.uuid(), finance_state: z.string().nullable() }),
    ),
    projects: z.array(z.object({ id: z.uuid(), revision: z.int() })),
  }),
})
const inbox = z.object({
  data: z.array(
    z.object({
      id: z.uuid(),
      source: z.string(),
      request_id: z.uuid().optional(),
      decision: z.string().optional(),
      reason: z.string().nullable().optional(),
      read_at: z.string().nullable(),
    }),
  ),
})
export async function verifyAllowances(input: {
  send: Send
  requester: BrowserContext
  lead: BrowserContext
  evaluator: BrowserContext
  other: BrowserContext
  form: {
    employee_ids: string[]
    allowances: { employee_id: string; requested_cents: string }[]
    project_revisions: Record<string, number>
  }
  selections: object[]
  secondEmployee: string
  run: string
  screen: (ctx: BrowserContext, route: string, label: string, heading: string) => Promise<void>
}) {
  const { send, requester, lead, evaluator, other, form, selections, run, screen } = input
  const people = [...form.employee_ids, input.secondEmployee]
  assert.equal(new Set(people).size, 2)
  await send(evaluator, 'allowances', 200)
  for (const ctx of [requester, lead, other]) await send(ctx, 'allowances', 403)
  const command = async (
    ctx: BrowserContext,
    path: string,
    data: object,
    key: string = randomUUID(),
  ) => send(ctx, path, 200, 'POST', data, key)
  const trip = receipt.parse(
    await send(
      requester,
      'requests',
      201,
      'POST',
      {
        ...form,
        employee_ids: people,
        allowances: people.map((employee_id) => ({ employee_id, requested_cents: '12000' })),
      },
      randomUUID(),
    ),
  ).data
  const path = 'requests/' + trip.id
  const pending = logistical.parse(await send(lead, path, 200)).data
  assert.equal(pending.allowances.length, 2)
  const [first, second] = pending.allowances
  assert.ok(first && second)
  const allowancePath = 'allowances/' + first.id
  await send(evaluator, allowancePath, [403, 404])
  await command(lead, path + '/decisions', {
    revision: trip.revision,
    decision: 'approve',
    assignments: selections,
    reviewed_allowances: pending.allowances.map((a) => ({
      allowance_id: a.id,
      reviewed_cents: '10000',
    })),
  })
  const before = detail.parse(await send(evaluator, allowancePath, 200)).data
  assert.deepEqual(
    [before.finance_state, before.requested_cents, before.reviewed_cents],
    ['awaiting_finance', '12000', '10000'],
  )
  await screen(evaluator, '/workspace/allowances/' + first.id, 'avaliacao', 'Avaliar verba')
  const approve = { revision: before.revision, decision: 'approve' }
  await send(other, allowancePath, [403, 404])
  await send(requester, allowancePath + '/decisions', 403, 'POST', approve, randomUUID())
  const approved = detail.parse(
    await command(evaluator, allowancePath + '/decisions', approve),
  ).data
  assert.deepEqual(
    [approved.finance_state, approved.settlement_state, approved.final_cents],
    ['approved', 'pending', '10000'],
  )
  const supplement = { revision: approved.revision, amount_cents: '1000' },
    key = randomUUID()
  for (let i = 0; i < 2; i++) {
    const value = detail.parse(
      await command(evaluator, allowancePath + '/supplements', supplement, key),
    ).data
    assert.deepEqual(
      [value.final_cents, value.total_cents, value.supplements.length],
      ['10000', '11000', 1],
    )
  }
  const secondPath = 'allowances/' + second.id
  const sibling = detail.parse(await send(evaluator, secondPath, 200)).data
  assert.equal(sibling.finance_state, 'awaiting_finance')
  const reason = run + ' · Despesa já coberta pela empresa.'
  const rejected = detail.parse(
    await command(evaluator, secondPath + '/decisions', {
      revision: sibling.revision,
      decision: 'reject',
      reason,
    }),
  ).data
  assert.deepEqual(
    [rejected.finance_state, rejected.settlement_state, rejected.total_cents],
    ['rejected', 'not_required', null],
  )
  const fresh = logistical.parse(await send(requester, path, 200)).data
  assert.equal(fresh.state, 'approved')
  assert.deepEqual(
    new Set(fresh.allowances.map((a) => a.finance_state)),
    new Set(['approved', 'rejected']),
  )
  const direct = receipt.parse(
    await send(
      lead,
      'requests',
      201,
      'POST',
      {
        ...form,
        project_revisions: Object.fromEntries(fresh.projects.map((p) => [p.id, p.revision])),
        assignments: selections,
        reviewed_allowances: form.employee_ids.map((employee_id) => ({
          employee_id,
          reviewed_cents: '10000',
        })),
      },
      randomUUID(),
    ),
  ).data
  assert.equal(direct.state, 'approved')
  const directTrip = logistical.parse(await send(lead, 'requests/' + direct.id, 200)).data
  const directPath = 'allowances/' + directTrip.allowances[0]!.id
  const directAllowance = detail.parse(await send(evaluator, directPath, 200)).data
  const adjusted = detail.parse(
    await command(evaluator, directPath + '/decisions', {
      revision: directAllowance.revision,
      decision: 'adjust',
      final_cents: '8500',
      reason: 'Período revisto no ensaio.',
    }),
  ).data
  assert.equal(adjusted.total_cents, '8500')
  const feed = 'notifications?view=workspace-v2&limit=100'
  const deadline = Date.now() + 180000
  let notices
  do {
    notices = inbox
      .parse(await send(requester, feed, 200))
      .data.filter((n) => n.source === 'allowance' && n.request_id === trip.id)
    if (notices.length >= 2) break
    await wait(3000)
  } while (Date.now() < deadline)
  assert.equal(notices.length, 2)
  const rejection = notices.find((n) => n.decision === 'reject')
  assert.equal(rejection?.reason, reason)
  assert.ok(rejection)
  await send(
    requester,
    'notifications/' + rejection.id + '/read?view=workspace-v2',
    200,
    'PUT',
    {},
    randomUUID(),
  )
  return {
    request_id: trip.id,
    direct_request_id: direct.id,
    allowance_ids: [first.id, second.id, directAllowance.id],
    notice_ids: notices.map((n) => n.id),
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { runRequestSmoke } = await import('./requests-dev-check.ts')
  await runRequestSmoke(
    process.argv[2] ?? '',
    process.argv.includes('--preflight'),
    false,
    false,
    verifyAllowances,
  )
}
