// Ensaio autenticado da SPEC 12 em empresas controladas do Dev pessoal.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { chromium, expect, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { z } from 'zod'
import type { verifyAllowances } from './allowances-dev-check.ts'
import type { verifySettlements } from './settlements-dev-check.ts'
import { accountPreviewHeaders, pinAccountPreview } from './account-preview.ts'
import { samplePng, uploadDevFixture } from './files-sample.ts'
import { catalogSmokeOrigin } from './catalogs-dev-check.ts'
import { authorizePreviewPage } from '../tests/e2e/preview-access.ts'

const projectRef = 'voiwimgnyneiakdcksot'
const uid = z.uuid()
const credential = z.strictObject({
  company_code: z.string().min(3),
  email: z.email(),
  password: z.string().min(8),
})
const member = z.object({
  org_id: uid,
  unit_id: uid,
  context: uid,
  role: z.literal('member'),
  employee_name: z.string().min(1),
})
const credentials = z.object({
  branch_writer: credential,
  lead: credential,
  manager_a: credential,
  manager_b: credential,
})
const travel = z.object({
  id: uid,
  revision: z.int(),
  return_date: z.iso.date().nullable(),
  final_date: z.iso.date().nullable(),
  status: z.enum(['scheduled', 'in_progress', 'ended']),
  assignments: z.array(z.object({ id: uid })),
  usage: z.array(z.object({ vehicle_id: uid, project_id: uid, day: z.iso.date(), km: z.string() })),
})
const receipt = z.object({
  id: uid,
  revision: z.int().positive(),
  state: z.enum(['pending', 'returned', 'approved', 'rejected']),
})
const project = z.object({ id: uid, revision: z.int().positive() })
const participant = z.object({ employee_id: uid, label: z.string() })
const notice = z.discriminatedUnion('source', [
  z.object({ source: z.literal('fleet') }),
  z.object({
    source: z.literal('request'),
    id: uid,
    request_id: uid,
    can_correct: z.boolean(),
    read_at: z.string().nullable(),
    email_state: z.string(),
  }),
])
const record = z.object({
  id: uid,
  revision: z.int(),
  state: z.string(),
  creation_mode: z.string(),
  created_by: uid,
  created_by_name: z.string(),
  can_correct: z.boolean(),
  can_review: z.boolean(),
  projects: z.array(project),
  participants: z.array(participant),
  finance_state: z.string(),
  assignments: z.array(z.object({ vehicle_id: uid, transport: z.string(), stage: z.string() })),
  allowances: z.array(
    z.object({
      id: uid,
      employee_id: uid,
      requested_cents: z.string(),
      reviewed_cents: z.string().nullable(),
      finance_state: z.string().nullable(),
    }),
  ),
  events: z.array(
    z.object({
      event: z.string(),
      revision: z.int(),
      actor_id: uid,
      reason: z.string().nullable(),
    }),
  ),
})
type Member = z.infer<typeof member>
type Receipt = z.infer<typeof receipt>
type Item = z.infer<typeof record>
interface Actor {
  ctx: BrowserContext
  session: Member
}
export function compareRequestTenants(
  requester: Member,
  lead: Member,
  manager: Member,
  other: Member,
) {
  assert.equal(lead.org_id, requester.org_id)
  assert.equal(manager.org_id, requester.org_id)
  assert.notEqual(other.org_id, requester.org_id)
  assert.notEqual(lead.unit_id, requester.unit_id)
  assert.notEqual(manager.unit_id, requester.unit_id)
  assert.equal(new Set([lead.context, manager.context, other.context, requester.context]).size, 4)
}
export function verifyOperationalApproval(
  item: Item,
  passenger: string,
  vehicle: string,
  direct: boolean,
) {
  assert.equal(item.state, 'approved')
  assert.equal(item.finance_state, 'awaiting_finance')
  assert.equal(item.creation_mode, direct ? 'direct' : 'submitted')
  assert.deepEqual(item.assignments, [
    { vehicle_id: vehicle, transport: 'company_vehicle', stage: 'common' },
  ])
  assert.equal(item.allowances.length, 1)
  const line = item.allowances[0]!
  assert.deepEqual(
    [line.employee_id, line.requested_cents, line.reviewed_cents, line.finance_state],
    [passenger, '12000', '10000', 'awaiting_finance'],
  )
  assert.equal(item.events.filter((e) => e.event === 'approved').length, direct ? 0 : 1)
  if (direct) {
    assert.deepEqual(
      item.events.map((e) => e.event),
      ['direct_created'],
    )
    assert.equal(item.created_by, item.events[0]!.actor_id)
    assert.ok(item.created_by_name.trim())
  }
}
function privateFixture(path: string) {
  const info = lstatSync(path)
  if (!info.isFile() || (info.mode & 0o777) !== 0o600)
    throw new Error('A fixture precisa ser um arquivo regular com modo 0600.')
  return JSON.parse(readFileSync(path, 'utf8')) as unknown
}
const envelope = <T>(value: unknown, schema: z.ZodType<T>) =>
  z.object({ data: schema }).parse(value).data as T

export async function runRequestSmoke(
  mode: string,
  preflight: boolean,
  managerHasReadGrant: boolean,
  transportOnly: boolean,
  financeJourney?: typeof verifyAllowances,
  settlementJourney?: typeof verifySettlements,
  materialsOnly = false,
) {
  const origin = catalogSmokeOrigin(mode, process.env)
  const preview = mode === '--preview'
  const pin = preview ? await pinAccountPreview(process.env) : null
  const spec = settlementJourney
    ? '16'
    : financeJourney
      ? '15'
      : transportOnly
        ? '13'
        : materialsOnly
          ? '12-materials'
          : '12'
  const folder = 'artifacts/preview/spec' + spec + '-' + (pin?.receipt.sha ?? 'pre-merge')
  mkdirSync(folder, { recursive: true })
  const run = 'SPEC' + spec + '-' + randomUUID()
  const stages: string[] = []
  let financeEvidence:
    Awaited<ReturnType<typeof verifyAllowances | typeof verifySettlements>> | undefined
  const captures: string[] = []
  const sessions = new Map<BrowserContext, Member>()
  const browser = await chromium.launch({
    args: process.platform === 'darwin' ? ['--in-process-gpu'] : [],
  })
  const protectedApi = async (
    ctx: BrowserContext,
    path: string,
    expected: number | number[],
    method = 'GET',
    data?: object,
    key?: string,
  ) => {
    const url = new URL('/api/v1/' + path, origin)
    assert.equal(url.origin, origin)
    const current = sessions.get(ctx)
    if (method !== 'GET') await pin?.verify()
    const res = await ctx.request.fetch(url.href, {
      method,
      data,
      maxRedirects: 0,
      timeout: 45000,
      headers: {
        Origin: origin,
        ...((materialsOnly || method === 'GET') && /^requests(?:[/?]|$)/.test(path)
          ? { 'X-SGI-Request-View': materialsOnly ? '5' : settlementJourney ? '4' : '3' }
          : {}),
        ...(settlementJourney && path.startsWith('allowances')
          ? { 'X-SGI-Allowance-View': '2' }
          : {}),
        ...(preview ? accountPreviewHeaders(url, process.env) : {}),
        ...(current ? { 'X-SGI-Context': current.context } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
    })
    try {
      const codes = Array.isArray(expected) ? expected : [expected]
      if (!codes.includes(res.status()))
        throw new Error('HTTP ' + res.status() + ' (esperado ' + codes.join('/') + ')')
      return (await res.json()) as unknown
    } finally {
      await res.dispose()
    }
  }
  const login = async (c: z.infer<typeof credential>) => {
    const ctx = await browser.newContext({
      locale: 'pt-BR',
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    })
    await protectedApi(ctx, 'auth/login', 200, 'POST', c)
    const session = member.parse(await protectedApi(ctx, 'me', 200))
    sessions.set(ctx, session)
    return { ctx, session }
  }
  const read = async (a: Actor, id: string) =>
    envelope(await protectedApi(a.ctx, 'requests/' + id, 200), record)
  const command = async (a: Actor, path: string, data: object, key: string = randomUUID()) =>
    envelope(
      await protectedApi(a.ctx, path, path === 'requests' ? 201 : 200, 'POST', data, key),
      receipt,
    )
  const decision = (
    a: Actor,
    r: Receipt,
    value: 'return' | 'reject',
    reason: string,
    key?: string,
  ) =>
    command(
      a,
      'requests/' + r.id + '/decisions',
      { revision: r.revision, decision: value, reason },
      key,
    )
  const screen = async (a: Actor, route: string, label: string, ready: (p: Page) => Locator) => {
    await pin?.verify()
    const page = await a.ctx.newPage()
    try {
      if (preview) await authorizePreviewPage(page, new URL(origin))
      await page.goto(origin + route, { waitUntil: 'domcontentloaded' })
      for (const [width, height] of [
        [1360, 900],
        [390, 844],
      ] as const) {
        await page.setViewportSize({ width, height })
        await expect(ready(page)).toBeVisible({ timeout: 45000 })
        await page.evaluate(() => document.fonts.ready)
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        )
        const filename = label + '-' + width + '.png'
        await page.screenshot({
          path: resolve(folder, filename),
          animations: 'disabled',
          mask: [page.locator('.directory-person')],
        })
        captures.push(filename)
      }
    } finally {
      await page.close()
    }
  }
  const ownNotices = async (a: Actor, id: string) => {
    const list = envelope(
      await protectedApi(a.ctx, 'notifications?view=workspace&limit=100', 200),
      z.array(notice),
    )
    return list.filter((n) => n.source === 'request').filter((n) => n.request_id === id)
  }
  let unbound: { ctx: BrowserContext; id: string } | undefined
  let stage = 'origem e preflight'
  let failed = false
  try {
    const guest = await browser.newContext({ serviceWorkers: 'block' })
    if (pin) {
      const page = await guest.newPage()
      await authorizePreviewPage(page, new URL(origin))
      await page.goto(origin + '/demo/reports', { waitUntil: 'domcontentloaded' })
      await expect(page.locator('main')).toHaveAttribute(
        'data-project-host',
        projectRef + '.supabase.co',
      )
      await expect(page.locator('main')).toHaveAttribute('data-revision', pin.receipt.sha)
    }
    if (settlementJourney) await protectedApi(guest, 'settlements', 401)
    await protectedApi(guest, 'requests', 401)
    await protectedApi(guest, 'notifications?view=workspace', 401)
    await guest.close()
    stages.push('Rotas privadas, projeto e origem conferidos.')
    if (preflight) return
    stage = 'identidade e empresas'
    const fleet = credentials.parse(privateFixture('.env.sgi-dev.fleet-fixtures.json'))
    const files = z
      .object({ writer: credential, other: credential })
      .parse(privateFixture('.env.sgi-dev.files-fixtures.json'))
    for (const actor of Object.values(fleet))
      assert.equal(actor.company_code, files.writer.company_code)
    assert.notEqual(files.writer.company_code, files.other.company_code)
    const requester = await login(fleet.branch_writer),
      lead = await login(fleet.lead),
      manager = await login(fleet.manager_a),
      other = await login(files.other)
    compareRequestTenants(requester.session, lead.session, manager.session, other.session)
    stage = 'referências e seletores autorizados'
    const office = envelope(
      await protectedApi(
        requester.ctx,
        'selectors/projects?purpose=request&with_revision=true&limit=1',
        200,
      ),
      z.array(project).min(1),
    )[0]!
    const car = envelope(
      await protectedApi(lead.ctx, 'selectors/vehicles?purpose=transport&limit=1', 200),
      z.array(z.object({ id: uid })).min(1),
    )[0]!
    const types = envelope(
      await protectedApi(
        requester.ctx,
        'selectors/vehicle-catalogs?purpose=request&kind=vehicle_type&limit=1',
        200,
      ),
      z.array(z.object({ code: z.string() })).min(1),
    )
    const colleagueQuery = 'selectors/employees?limit=100'
    const team = z.array(participant)
    const authorName = requester.session.employee_name
    const authorRows = envelope(
      await protectedApi(
        requester.ctx,
        colleagueQuery + '&q=' + encodeURIComponent(authorName),
        200,
      ),
      team,
    )
    const matches = authorRows.filter((p) => p.label === authorName)
    assert.equal(matches.length, 1)
    const authorEmployee = matches[0]!.employee_id
    const passengerId =
      transportOnly || materialsOnly ? authorEmployee : uid.parse(process.env.SGI_TEST_PASSENGER_ID)
    if (!transportOnly && !materialsOnly) assert.notEqual(authorEmployee, passengerId)
    let cursor: string | null = null
    let found = false
    do {
      const page = z
        .object({ data: team, meta: z.object({ next_cursor: z.string().nullable() }) })
        .parse(
          await protectedApi(
            requester.ctx,
            colleagueQuery + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
            200,
          ),
        )
      found = page.data.some((p) => p.employee_id === passengerId)
      cursor = page.meta.next_cursor
    } while (!found && cursor)
    assert.ok(found)
    const municipalities = ['3550308', '3509502']
    for (const code of municipalities) {
      const cities = envelope(
        await protectedApi(
          requester.ctx,
          'selectors/municipalities?purpose=request&q=' + code + '&limit=1',
          200,
        ),
        z.array(z.object({ code: z.string() })),
      )
      assert.equal(cities[0]?.code, code)
    }
    const form = {
      kind: 'people',
      origin: municipalities[0],
      destination: municipalities[1],
      departure_date: '2026-01-10',
      departure_time: '08:30',
      project_ids: [office.id],
      project_revisions: { [office.id]: office.revision },
      employee_ids: [passengerId],
      same_vehicle: true,
      mobilized: false,
      common_type: types[0]!.code,
      needs_lodging: false,
      needs_allowance: true,
      allowances: [{ employee_id: passengerId, requested_cents: '12000' }],
      notes: run,
    }
    const selections = [{ stage: 'common', transport: 'company_vehicle', vehicle_id: car.id }]
    if (materialsOnly) {
      stage = 'partes elegíveis da empresa de ensaio'
      const findAccount = async (actor: Actor) => {
        const name = actor.session.employee_name
        const matches = envelope(
          await protectedApi(
            requester.ctx,
            'requests/shipment-parties?q=' + encodeURIComponent(name) + '&limit=100',
            200,
          ),
          z.array(z.object({ id: uid, name: z.string() })),
        ).filter((p) => p.name === name)
        assert.equal(matches.length, 1)
        return matches[0]!.id
      }
      const recipient = await findAccount(manager),
        sender = await findAccount(requester)
      const attachments: { file_id: string; draft_handle?: string }[] = []
      if (preview) {
        stage = 'anexo privado do rascunho de materiais'
        const bytes = samplePng(803)
        const reserved = envelope(
          await protectedApi(
            requester.ctx,
            'files',
            201,
            'POST',
            {
              name: 'material-sintetico.png',
              media_type: 'image/png',
              size_bytes: bytes.length,
              purpose: 'material_attachment',
            },
            randomUUID(),
          ),
          z.object({ id: uid, ticket: z.string(), draft_handle: z.string(), upload_url: z.url() }),
        )
        unbound = { ctx: requester.ctx, id: reserved.id }
        await uploadDevFixture(reserved, origin, bytes)
        const sameKey = randomUUID(),
          end = Date.now() + 240_000
        while (true) {
          const inspected = envelope(
            await protectedApi(
              requester.ctx,
              'files/' + reserved.id + '/completion',
              [200, 202],
              'POST',
              {},
              sameKey,
            ),
            z.object({ state: z.enum(['pending', 'approved']) }),
          )
          if (inspected.state === 'approved') break
          if (Date.now() > end) throw Error('Inspeção de anexo em espera.')
          await wait(5000)
        }
        attachments.push({ file_id: reserved.id, draft_handle: reserved.draft_handle })
      }
      const shipment = {
        transport_need: 'Transporte em caixa',
        items: [{ description: 'Material de ensaio', quantity: 2 }],
        recipient_account_id: recipient,
        shipment_notes: run,
        attachments,
      }
      const materialForm = {
        kind: 'materials',
        origin: form.origin,
        destination: form.destination,
        departure_date: form.departure_date,
        departure_time: form.departure_time,
        project_ids: form.project_ids,
        project_revisions: form.project_revisions,
        shipment,
        notes: run,
      }
      const materialState = z.object({
        kind: z.enum(['people', 'materials', 'mixed']),
        state: z.string(),
        created_by: uid,
        creation_mode: z.string(),
        projects: z.array(project),
        participants: z.array(participant),
        finance_state: z.string(),
        shipment: z.object({
          protocol_id: uid.nullable(),
          attachments: z.array(z.object({ id: uid })),
          sender: z.object({ id: uid }),
          recipient: z.object({ id: uid }),
          items: z.array(z.object({ quantity: z.int() })),
        }),
        events: z.array(
          z.object({
            snapshot: z.object({
              shipment: z.object({ items: z.array(z.object({ quantity: z.int() })) }),
            }),
          }),
        ),
      })
      const materialDetail = async (a: Actor, id: string) =>
        envelope(await protectedApi(a.ctx, 'requests/' + id, 200), materialState)
      stage = 'envio, devolução e correção dos materiais'
      const created = await command(requester, 'requests', materialForm)
      unbound = undefined
      const path = 'requests/' + created.id
      let data = await materialDetail(requester, created.id)
      assert.deepEqual(
        [
          data.kind,
          data.state,
          data.shipment.protocol_id,
          data.shipment.sender.id,
          data.participants.length,
        ],
        ['materials', 'pending', null, sender, 0],
      )
      materialForm.project_revisions[office.id] = data.projects[0]!.revision
      await protectedApi(other.ctx, path, [403, 404])
      const returned = await decision(lead, created, 'return', 'Conferir quantidade')
      const corrected = await command(requester, path + '/resubmissions', {
        ...materialForm,
        revision: returned.revision,
        shipment: {
          ...shipment,
          attachments: attachments.map((a) => ({ file_id: a.file_id })),
          items: [{ description: 'Material de ensaio', quantity: 3 }],
        },
      })
      data = await materialDetail(requester, created.id)
      assert.deepEqual(
        data.events.map((e) => e.snapshot.shipment.items[0]?.quantity),
        [2, 2, 3],
      )
      const approve = {
        decision: 'approve',
        revision: corrected.revision,
        assignments: [{ stage: 'common', transport: 'rental' }],
        reviewed_allowances: [],
      }
      const key = randomUUID()
      const approved = await command(lead, path + '/decisions', approve, key)
      assert.deepEqual(await command(lead, path + '/decisions', approve, key), approved)
      data = await materialDetail(requester, created.id)
      assert.ok(data.shipment.protocol_id)
      assert.equal(data.shipment.items[0]?.quantity, 3)
      assert.deepEqual(
        data.shipment.attachments.map((a) => a.id),
        attachments.map((a) => a.file_id),
      )
      await screen(requester, '/workspace/' + path, 'materials-approved', (p) =>
        p.getByText(data.shipment.protocol_id!, { exact: true }).first(),
      )
      stage = 'criação direta mista com remetente distinto e verba em avaliação'
      const directKey = randomUUID()
      const mixed = {
        ...form,
        kind: 'mixed',
        shipment: { ...shipment, attachments: [], sender_account_id: sender },
        assignments: [{ stage: 'common', transport: 'rental' }],
        reviewed_allowances: [{ employee_id: passengerId, reviewed_cents: '10000' }],
      }
      const direct = await command(lead, 'requests', mixed, directKey)
      assert.deepEqual(await command(lead, 'requests', mixed, directKey), direct)
      data = await materialDetail(lead, direct.id)
      assert.deepEqual(
        [
          data.kind,
          data.creation_mode,
          data.state,
          data.finance_state,
          data.shipment.sender.id,
          data.shipment.recipient.id,
        ],
        ['mixed', 'direct', 'approved', 'awaiting_finance', sender, recipient],
      )
      assert.notEqual(data.created_by, sender)
      assert.ok(data.shipment.protocol_id)
      stages.push(
        'Materiais enviados, devolvidos, corrigidos com histórico, aprovados com um protocolo e consultados em desktop e celular.',
        'Mista direta aprovada com autor distinto do remetente, protocolo e verba em avaliação. Replays preservaram os resultados.',
      )
      return
    }
    if (settlementJourney) {
      stage = 'A34 com responsáveis distintos por decisão, registro e consulta'
      const actors = [...Object.values(fleet), files.writer, files.other]
      assert.equal(new Set(actors.map((actor) => actor.email.toLowerCase())).size, 6)
      const reader = await login(fleet.manager_b)
      const writer = await login(files.writer)
      assert.ok([reader, writer].every((a) => a.session.org_id === requester.session.org_id))
      const concurrentWriter = await login(files.writer)
      assert.equal(concurrentWriter.session.org_id, writer.session.org_id)
      assert.notEqual(concurrentWriter.session.context, writer.session.context)
      assert.equal(sessions.size, 7)
      financeEvidence = await settlementJourney({
        send: protectedApi,
        requester: requester.ctx,
        lead: lead.ctx,
        evaluator: manager.ctx,
        writer: writer.ctx,
        concurrentWriter: concurrentWriter.ctx,
        reader: reader.ctx,
        other: other.ctx,
        form,
        selections,
        passengerId,
        secondEmployee: authorEmployee,
        run,
        visit: async (ctx, route, work) => {
          await pin?.verify()
          const page = await ctx.newPage()
          try {
            if (preview) await authorizePreviewPage(page, new URL(origin))
            await page.setViewportSize({ width: 1360, height: 900 })
            await page.goto(origin + route, { waitUntil: 'domcontentloaded' })
            await work(page, async (label) => {
              for (const [width, height] of [
                [1360, 900],
                [390, 844],
              ] as const) {
                await page.setViewportSize({ width, height })
                await page.evaluate(() => document.fonts.ready)
                assert.ok(
                  await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
                )
                const file = label + '-' + width + '.png'
                await page.screenshot({
                  path: resolve(folder, file),
                  animations: 'disabled',
                  mask: [page.locator('.directory-person, main .access-heading > p:last-of-type')],
                })
                captures.push(file)
              }
            })
          } finally {
            await page.close()
          }
        },
      })
      stages.push(
        'Viagem aprovada com veículo da empresa e beneficiário selecionado; R$ 100 autorizados, R$ 85 usados, R$ 15 a devolver, término na Logística; complemento, devolução acumulada, histórico e negativas em sessões independentes. Confirmar ausência de conta e de Rateio no recibo SQL desta execução.',
      )
      return
    }
    if (financeJourney) {
      stage = 'decisões, complemento e aviso financeiro'
      financeEvidence = await financeJourney({
        send: protectedApi,
        requester: requester.ctx,
        lead: lead.ctx,
        evaluator: manager.ctx,
        other: other.ctx,
        form,
        selections,
        secondEmployee: authorEmployee,
        run,
        screen: async (ctx, route, label, heading) => {
          const session = sessions.get(ctx)
          assert.ok(session)
          await screen({ ctx, session }, route, label, (p) =>
            p.getByRole('heading', { name: heading, exact: true }),
          )
        },
      })
      stages.push(
        'Viagem comum e direta, decisão interfilial, aprovação, ajuste, reprovação com motivo na inbox, complemento repetido e negativas de acesso.',
      )
      return
    }
    stage = 'envio, replay e isolamento'
    const key = randomUUID()
    const trip = await command(requester, 'requests', form, key)
    assert.equal(trip.state, 'pending')
    assert.deepEqual(await command(requester, 'requests', form, key), trip)
    const path = 'requests/' + trip.id
    await protectedApi(other.ctx, path, [403, 404])
    if (managerHasReadGrant) {
      const local = await read(manager, trip.id)
      assert.equal(local.can_review, false)
    } else {
      await protectedApi(manager.ctx, path, 403)
    }
    const fresh = await read(lead, trip.id)
    assert.ok(fresh.can_review)
    // O primeiro vínculo do projeto pode avançar a revisão cadastral.
    const bound = fresh.projects.find((p) => p.id === office.id)
    assert.ok(bound)
    form.project_revisions[office.id] = bound.revision
    assert.ok(fresh.participants.some((p) => p.employee_id === passengerId))
    await protectedApi(
      manager.ctx,
      path + '/decisions',
      403,
      'POST',
      { revision: trip.revision, decision: 'reject', reason: 'Negativa de permissão' },
      randomUUID(),
    )
    stages.push(
      'Envio com beneficiário elegível, replay, decisão local recusada e isolamento entre empresas.',
      managerHasReadGrant
        ? 'Gerente com leitura empresarial consultou pedido de outra filial.'
        : 'Gerente sem concessão de leitura de pedidos recebeu 403.',
    )
    if (transportOnly) {
      stage = 'atribuição, uso diário, revisão e término'
      const reviewed = {
        decision: 'approve',
        revision: trip.revision,
        assignments: selections,
        reviewed_allowances: [{ allowance_id: fresh.allowances[0]!.id, reviewed_cents: '10000' }],
      }
      const approved = await command(lead, path + '/decisions', reviewed)
      verifyOperationalApproval(await read(requester, trip.id), passengerId, car.id, false)
      const transport = () =>
        protectedApi(lead.ctx, path + '/transport', 200).then((v) => envelope(v, travel))
      const initial = await transport()
      assert.equal(initial.id, trip.id)
      assert.equal(initial.revision, approved.revision)
      assert.equal(initial.assignments.length, 1)
      const vehicles = envelope(
        await protectedApi(lead.ctx, 'selectors/vehicles?purpose=transport&limit=2', 200),
        z.array(z.object({ id: uid })),
      )
      const replacement = vehicles.find((v) => v.id !== car.id)
      assert.ok(replacement, 'São necessários dois veículos ativos da empresa de ensaio.')
      await protectedApi(other.ctx, path + '/transport', [403, 404])
      await protectedApi(
        requester.ctx,
        path + '/extension',
        403,
        'PUT',
        { revision: initial.revision, extended_until: '2026-01-15' },
        randomUUID(),
      )
      const body = {
        revision: initial.revision,
        assignment_id: initial.assignments[0]!.id,
        vehicle_id: replacement.id,
        effective_at: '2026-01-10T12:30:00-03:00',
        reason: 'Substituição de veículo no ensaio da SPEC 13',
      }
      const intent = randomUUID()
      const replaced = await command(lead, path + '/transport-replacements', body, intent)
      assert.deepEqual(
        await command(lead, path + '/transport-replacements', body, intent),
        replaced,
      )
      let revision = replaced.revision
      for (const [vehicle, km] of [
        [car.id, '30'],
        [replacement.id, '80'],
        [car.id, '35'],
      ] as const) {
        const update = envelope(
          await protectedApi(
            lead.ctx,
            path + '/usage/2026-01-10/' + vehicle,
            200,
            'PUT',
            { revision, entries: [{ project_id: office.id, km }] },
            randomUUID(),
          ),
          receipt,
        )
        revision = update.revision
      }
      const usage = await transport()
      assert.equal(usage.usage.length, 2)
      for (const [vehicle, km] of [
        [car.id, 35],
        [replacement.id, 80],
      ] as const)
        assert.equal(
          Number(
            usage.usage.find(
              (u) =>
                u.vehicle_id === vehicle &&
                u.project_id === office.id &&
                u.day === form.departure_date,
            )?.km,
          ),
          km,
        )
      await screen(lead, '/workspace/requests/' + trip.id + '/usage', 'uso', (p) =>
        p.getByRole('button', { name: 'Salvar quilômetros' }),
      )
      const done = envelope(
        await protectedApi(
          lead.ctx,
          path + '/final-date',
          200,
          'PUT',
          { revision, final_date: '2026-01-11' },
          randomUUID(),
        ),
        receipt,
      )
      await protectedApi(
        lead.ctx,
        path + '/final-date',
        409,
        'PUT',
        { revision, final_date: '2026-01-12' },
        randomUUID(),
      )
      const end = await transport()
      assert.equal(end.revision, done.revision)
      assert.equal(end.status, 'ended')
      assert.equal(end.final_date, '2026-01-11')
      assert.equal(end.return_date, null)
      const last = await read(requester, trip.id)
      assert.deepEqual(
        last.allowances,
        fresh.allowances.map((v) => ({
          ...v,
          reviewed_cents: '10000',
          finance_state: 'awaiting_finance',
        })),
      )
      assert.equal(last.events.filter((e) => e.event === 'approved').length, 1)
      await screen(lead, '/workspace/requests/' + trip.id, 'encerrada', (p) =>
        p.getByText('Encerrada', { exact: true }).first(),
      )
      stages.push(
        'Viagem de Pessoas com verba individual. Uma aprovação, substituição idempotente, 30 km em A e 80 em B, correção de A para 35, término e revisão antiga recusada. Verba em avaliação preservada.',
      )
      return
    }
    stage = 'fila e detalhe em desktop e celular'
    // O período específico também torna a amostra navegável quando a empresa acumula muitos pedidos.
    await screen(lead, '/workspace/requests/queue?from=2026-01-10&to=2026-01-10', 'fila', (p) =>
      p.getByRole('link', { name: 'LG–' + trip.id.slice(0, 8).toUpperCase(), exact: true }),
    )
    await screen(lead, '/workspace/requests/' + trip.id, 'decisao', (p) =>
      p.getByRole('heading', { name: 'Dados da viagem', exact: true }),
    )
    stage = 'duas devoluções, aviso e reenvios'
    let current = trip
    for (let cycle = 1; cycle <= 2; cycle++) {
      const intent = randomUUID()
      const reason = 'Conferir a equipe · ciclo ' + cycle
      const returned = await decision(lead, current, 'return', reason, intent)
      assert.equal(returned.state, 'returned')
      assert.deepEqual(await decision(lead, current, 'return', reason, intent), returned)
      const stale = z.object({ error: z.object({ code: z.literal('STALE_REVISION') }) })
      stale.parse(
        await protectedApi(
          lead.ctx,
          path + '/decisions',
          409,
          'POST',
          { revision: current.revision, decision: 'reject', reason: 'Teste de revisão expirada' },
          randomUUID(),
        ),
      )
      const end = Date.now() + 300_000
      let notices = await ownNotices(requester, trip.id)
      while (!notices.some((n) => n.can_correct) && Date.now() < end) {
        await wait(5000)
        notices = await ownNotices(requester, trip.id)
      }
      assert.equal(notices.length, cycle)
      const active = notices.find((n) => n.can_correct)
      assert.ok(active)
      if (cycle === 1) {
        assert.equal(active.read_at, null)
        await protectedApi(
          requester.ctx,
          'notifications/' + active.id + '/read?view=workspace',
          200,
          'PUT',
          {},
          randomUUID(),
        )
        assert.ok((await ownNotices(requester, trip.id)).find((n) => n.id === active.id)?.read_at)
        await screen(requester, '/workspace/requests/' + trip.id + '/correct', 'correcao', (p) =>
          p.getByText(reason, { exact: true }),
        )
      }
      const updated = await command(requester, path + '/resubmissions', {
        ...form,
        revision: returned.revision,
      })
      assert.equal(updated.id, trip.id)
      assert.equal(updated.state, 'pending')
      assert.ok(!(await ownNotices(requester, trip.id)).some((n) => n.can_correct))
      current = updated
    }
    stages.push(
      'Duas devoluções com e-mail devido e aviso interno próprio, uma leitura, link vigente, duas correções e duas negativas de revisão obsoleta.',
    )
    stage = 'aprovação e avaliação individual'
    const pending = await read(requester, trip.id)
    assert.deepEqual(
      pending.events.map((e) => e.event),
      ['submitted', 'returned', 'resubmitted', 'returned', 'resubmitted'],
    )
    const line = pending.allowances[0]!
    assert.equal(line.employee_id, passengerId)
    const reviewed = {
      decision: 'approve',
      revision: current.revision,
      assignments: selections,
      reviewed_allowances: [{ allowance_id: line.id, reviewed_cents: '10000' }],
    }
    const approveKey = randomUUID()
    const approved = await command(lead, path + '/decisions', reviewed, approveKey)
    assert.deepEqual(await command(lead, path + '/decisions', reviewed, approveKey), approved)
    verifyOperationalApproval(await read(requester, trip.id), passengerId, car.id, false)
    stage = 'reprovação terminal sem avaliação'
    const another = await command(requester, 'requests', form)
    await decision(lead, another, 'reject', 'Roteiro encerrado no ensaio')
    const rejected = await read(requester, another.id)
    assert.equal(rejected.state, 'rejected')
    assert.equal(rejected.can_correct, false)
    assert.ok(
      rejected.allowances.every((v) => v.finance_state === null && v.reviewed_cents === null),
    )
    assert.equal(rejected.assignments.length, 0)
    stage = 'criação direta e leitura própria'
    const direct = await command(lead, 'requests', {
      ...form,
      employee_ids: [passengerId, authorEmployee],
      assignments: selections,
      reviewed_allowances: [{ employee_id: passengerId, reviewed_cents: '10000' }],
    })
    verifyOperationalApproval(await read(lead, direct.id), passengerId, car.id, true)
    await protectedApi(requester.ctx, 'requests/' + direct.id, [403, 404])
    const list = z.object({
      data: z.array(z.object({ id: uid })),
      meta: z.object({ next_cursor: z.string().nullable() }),
    })
    const ids = new Set<string>()
    cursor = null
    do {
      const page = list.parse(
        await protectedApi(
          requester.ctx,
          'requests?limit=100&from=2026-01-10&to=2026-01-10&state=approved&finance_state=awaiting_finance' +
            (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
          200,
        ),
      )
      page.data.forEach((r) => ids.add(r.id))
      cursor = page.meta.next_cursor
    } while (cursor)
    assert.ok(ids.has(trip.id))
    assert.ok(!ids.has(direct.id))
    stages.push(
      'Aprovação e criação direta retroativa com atribuição de frota, R$ 120 solicitados e R$ 100 revisados. Reprovação terminal, filtros e ausência de acesso herdado pelo passageiro.',
    )
  } catch (error) {
    failed = true
    process.exitCode = 1
    const safe =
      error instanceof Error && /^HTTP \d{3} \(esperado [0-9/]+\)$/.test(error.message)
        ? ' ' + error.message
        : ''
    const source =
      error instanceof Error
        ? /((?:requests|settlements)-dev-check)\.ts:(\d+):\d+/.exec(error.stack ?? '')
        : null
    console.error(
      'SPEC ' +
        spec +
        ' · Interrompido em ' +
        stage +
        safe +
        (source ? ' · ' + source[1] + ' linha ' + source[2] : ''),
    )
  } finally {
    try {
      await pin?.verify()
    } catch {
      failed = true
      process.exitCode = 1
      stage = 'conferência final do deployment'
    }
    if (unbound)
      await protectedApi(
        unbound.ctx,
        'files/' + unbound.id + '/cancellation',
        [200, 409],
        'POST',
        {},
        randomUUID(),
      ).catch(() => {
        failed = true
        process.exitCode = 1
      })
    for (const ctx of sessions.keys()) {
      try {
        await protectedApi(ctx, 'auth/logout', 200, 'POST', {})
      } catch {
        failed = true
        process.exitCode = 1
      }
    }
    await browser.close()
    const result = {
      ambiente: preview ? 'Preview / sgi-dev' : 'loopback / sgi-dev',
      ref: projectRef,
      ...pin?.receipt,
      ensaio: run,
      preflight,
      resultado: failed ? 'falhou' : 'passou',
      etapas: stages,
      capturas: captures,
      ...(financeEvidence ? { financas: financeEvidence } : {}),
      falha: failed ? stage : null,
    }
    writeFileSync(
      resolve(folder, (preflight ? 'preflight' : 'smoke') + '.json'),
      JSON.stringify(result, null, 2) + '\n',
    )
    console.log(JSON.stringify(result))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await runRequestSmoke(
    process.argv[2] ?? '',
    process.argv.includes('--preflight'),
    !process.argv.includes('--manager-without-request-grant'),
    process.argv.includes('--transport'),
    undefined,
    undefined,
    process.argv.includes('--materials'),
  )
}
