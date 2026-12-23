// Ensaio HTTP real da SPEC 11. Evidências externas contêm apenas contagens,
// estágios, destino do build e resultados, nunca conteúdo ou credenciais.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium, expect, type BrowserContext } from '@playwright/test'
import { z } from 'zod'
import { accountPreviewHeaders, pinAccountPreview } from './account-preview.ts'
import { catalogSmokeOrigin } from './catalogs-dev-check.ts'
import { samplePng } from './files-sample.ts'
import { authorizePreviewPage } from '../tests/e2e/preview-access.ts'

const mode = process.argv[2] ?? ''
const origin = catalogSmokeOrigin(mode, process.env)
const preview = mode === '--preview'
const pin = preview ? await pinAccountPreview(process.env) : null
const preflight = process.argv.includes('--preflight')
const documents = process.argv.includes('--documents')
if (documents && !preview)
  throw new Error('O transporte de Dev exige a origem de Preview autorizada.')
const personalRef = 'voiwimgnyneiakdcksot'
const credential = z.strictObject({
  company_code: z.string().min(3),
  email: z.email(),
  password: z.string().min(8),
})
const account = z.object({
  context: z.uuid(),
  org_id: z.uuid(),
  unit_id: z.uuid(),
  role: z.literal('member'),
})
const mutation = z.object({ data: z.object({ id: z.uuid(), revision: z.int().positive() }) })
const version = z.object({
  document_id: z.uuid(),
  file_id: z.uuid(),
  kind: z.string(),
  name: z.string(),
  actor_name: z.string().min(1),
  version: z.int(),
  reference_year: z.int().nullable(),
})
const detail = z.object({
  data: z.object({
    id: z.uuid(),
    unit_id: z.uuid(),
    revision: z.int(),
    municipality: z.string().nullable(),
    documents: z.array(version),
  }),
})
const notice = z.object({
  id: z.uuid(),
  vehicle_id: z.uuid(),
  read_at: z.string().nullable(),
  email_state: z.string(),
})

function readFixture(path: string): unknown {
  const stat = statSync(path)
  if (!stat.isFile() || (stat.mode & 0o077) !== 0)
    throw new Error('Fixture privada 0600 necessária.')
  return JSON.parse(readFileSync(path, 'utf8'))
}
const stageResults: string[] = []
const blocked: string[] = []
const browser = await chromium.launch({
  args: process.platform === 'darwin' ? ['--in-process-gpu'] : [],
})
const scopes = new Map<BrowserContext, z.infer<typeof account>>()
async function api(
  ctx: BrowserContext,
  path: string,
  status: number | number[],
  method = 'GET',
  body?: object,
  key?: string,
  binary = false,
) {
  const url = new URL('/api/v1/' + path, origin)
  assert.equal(url.origin, origin)
  const session = scopes.get(ctx)
  const res = await ctx.request.fetch(url.href, {
    method,
    data: body,
    maxRedirects: 0,
    timeout: 30000,
    headers: {
      Origin: origin,
      ...(preview ? accountPreviewHeaders(url, process.env) : {}),
      ...(session ? { 'x-sgi-context': session.context } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
  })
  try {
    const expected = Array.isArray(status) ? status : [status]
    if (!expected.includes(res.status()))
      throw new Error('HTTP ' + res.status() + ' (esperado ' + expected.join('/') + ')')
    return { status: res.status(), data: (binary ? await res.body() : await res.json()) as unknown }
  } finally {
    await res.dispose()
  }
}
async function login(auth: z.infer<typeof credential>) {
  await pin?.verify()
  const ctx = await browser.newContext()
  await api(ctx, 'auth/login', 200, 'POST', auth)
  const session = account.parse((await api(ctx, 'me', 200)).data)
  scopes.set(ctx, session)
  return { ctx, session }
}
async function grantDocument(
  ctx: BrowserContext,
  id: string,
  revision: number,
  number: 1 | 2,
  series?: string,
) {
  const original = samplePng(400 + number)
  const reserved = z
    .object({
      data: z.object({
        id: z.uuid(),
        ticket: z.string(),
        draft_handle: z.string(),
        upload_url: z.url(),
      }),
    })
    .parse(
      (
        await api(
          ctx,
          'files',
          201,
          'POST',
          {
            name: 'sintetico-' + number + '.png',
            media_type: 'image/png',
            size_bytes: original.length,
            purpose: 'vehicle_document',
            parent_ref: id,
          },
          randomUUID(),
        )
      ).data,
    ).data
  let committed = false
  try {
    const url = new URL(reserved.upload_url)
    assert.equal(
      url.href,
      'https://' + personalRef + '.supabase.co/functions/v1/file-transfer/' + reserved.id,
    )
    const tus = async (
      method: string,
      status: number,
      headers: Record<string, string>,
      bytes?: Buffer<ArrayBuffer>,
    ) => {
      const res = await fetch(url, {
        method,
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
        headers: {
          Origin: origin,
          Authorization: 'Bearer ' + reserved.ticket,
          'Tus-Resumable': '1.0.0',
          ...headers,
        },
        body: bytes,
      })
      await res.body?.cancel()
      assert.equal(res.status, status)
      return res.headers
    }
    assert.equal(
      (await tus('POST', 201, { 'Upload-Length': String(original.length) })).get('location'),
      url.pathname,
    )
    await tus(
      'PATCH',
      204,
      { 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': '0' },
      original,
    )
    const key = randomUUID(),
      end = Date.now() + 240_000
    while (true) {
      const poll = await api(
        ctx,
        'files/' + reserved.id + '/completion',
        [200, 202],
        'POST',
        {},
        key,
      )
      if (poll.status === 200) break
      if (Date.now() > end) throw new Error('Inspeção em espera no Dev.')
      await wait(8_000)
    }
    await pin?.verify()
    const result = mutation.parse(
      (
        await api(
          ctx,
          'vehicles/' + id + '/documents',
          201,
          'POST',
          {
            revision,
            name: 'Certificado sintético',
            file_id: reserved.id,
            draft_handle: reserved.draft_handle,
            kind: 'crlv',
            reference_year: 2024 + number,
            ...(series ? { document_id: series } : {}),
          },
          randomUUID(),
        )
      ).data,
    ).data
    committed = true
    return { revision: result.revision, file_id: reserved.id, bytes: original }
  } finally {
    if (!committed) {
      await pin?.verify()
      await api(ctx, 'files/' + reserved.id + '/cancellation', 200, 'POST', {}, randomUUID())
    }
  }
}
let stage = 'origem e preflight'
let failed = false
try {
  const guest = await browser.newContext()
  if (pin) {
    const page = await guest.newPage()
    await authorizePreviewPage(page, new URL(origin))
    await page.goto(origin + '/demo/reports')
    await expect(page.getByRole('main')).toHaveAttribute(
      'data-project-host',
      personalRef + '.supabase.co',
    )
    await expect(page.getByRole('main')).toHaveAttribute('data-revision', pin.receipt.sha)
  }
  await api(guest, 'vehicles', 401)
  await api(guest, 'notifications', 401)
  stageResults.push(
    pin
      ? 'Deployment, host do projeto e negativas sem sessão conferidos.'
      : 'Ambiente do loopback, referência Dev e negativas sem sessão conferidos.',
  )
  if (!preflight) {
    stage = 'fixtures controladas'
    const base = z
      .strictObject({ writer: credential, other: credential })
      .parse(readFixture('.env.sgi-dev.files-fixtures.json'))
    assert.notEqual(base.writer.company_code, base.other.company_code)
    const path = '.env.sgi-dev.fleet-fixtures.json'
    const extra = existsSync(path)
      ? z
          .strictObject({
            branch_writer: credential,
            manager_a: credential,
            manager_b: credential,
            lead: credential,
          })
          .parse(readFixture(path))
      : null
    if (extra)
      for (const value of Object.values(extra))
        assert.equal(value.company_code, base.writer.company_code)
    stage = 'login de duas empresas'
    const primary = await login(base.writer),
      other = await login(base.other)
    assert.notEqual(primary.session.org_id, other.session.org_id)
    const writer = extra ? await login(extra.branch_writer) : primary
    const managers = extra ? [await login(extra.manager_a), await login(extra.manager_b)] : []
    const lead = extra ? await login(extra.lead) : null
    for (const user of [writer, ...managers, ...(lead ? [lead] : [])])
      assert.equal(user.session.org_id, primary.session.org_id)
    if (lead) {
      assert.notEqual(managers[0]!.session.unit_id, managers[1]!.session.unit_id)
      assert.equal(writer.session.unit_id, managers[1]!.session.unit_id)
      assert.notEqual(lead.session.unit_id, writer.session.unit_id)
    }
    stage = 'cadastro, consulta e replay'
    const plate = 'SGI-' + randomUUID().slice(0, 8)
    const initial = writer.session.unit_id
    const units = z
      .object({ data: z.array(z.object({ id: z.uuid() })) })
      .parse((await api(writer.ctx, 'selectors/units?purpose=fleet&limit=100', 200)).data).data
    assert.ok(units.some((u) => u.id === initial))
    const params = {
      plate,
      unit_id: initial,
      make: 'SGI',
      model: 'Ensaio controlado',
      ownership: 'owned',
      municipality: '3550308',
    }
    const createKey = randomUUID()
    await pin?.verify()
    const record = mutation.parse(
      (await api(writer.ctx, 'vehicles', 201, 'POST', params, createKey)).data,
    ).data
    const replay = mutation.parse(
      (await api(writer.ctx, 'vehicles', 201, 'POST', params, createKey)).data,
    ).data
    assert.deepEqual(record, replay)
    const vehiclePath = 'vehicles/' + record.id
    const cross = await api(other.ctx, vehiclePath, [403, 404])
    stageResults.push(
      'Cadastro sintético, replay com o mesmo UUID e recusa entre empresas (HTTP ' +
        cross.status +
        ').',
    )
    await api(
      writer.ctx,
      'vehicles',
      409,
      'POST',
      { ...params, plate: plate.toLowerCase() },
      randomUUID(),
    )
    const reader = managers[0]?.ctx ?? writer.ctx
    const read = await api(reader, vehiclePath, [200, 403])
    const canRead = read.status === 200
    if (canRead) {
      assert.equal(detail.parse(read.data).data.municipality, '3550308')
      const rows = z
        .object({ data: z.array(z.object({ id: z.uuid() })), meta: z.object({ total: z.int() }) })
        .parse((await api(reader, 'vehicles?plate=' + plate, 200)).data)
      assert.equal(rows.meta.total, 1)
      assert.deepEqual(rows.data, [{ id: record.id }])
    } else
      blocked.push('Consulta ordinária com fleet.read exige fixture controlada com esse grant.')
    const readers = managers.length ? managers.map((m) => m.ctx) : [reader]
    let verifyVersions: ((ctx: BrowserContext) => Promise<void>) | undefined
    let revision = record.revision
    stage = 'documentos'
    if (documents && canRead) {
      const first = await grantDocument(writer.ctx, record.id, record.revision, 1)
      // O operador de escrita descobre a série pela própria ficha, sem consultar o leitor.
      const series = z.strictObject({
        document_id: z.uuid(),
        kind: z.literal('crlv'),
        name: z.string(),
        reference_year: z.int(),
        version: z.int(),
      })
      const editing = z
        .object({
          data: z.object({ documents: z.array(z.unknown()), document_series: z.array(series) }),
        })
        .parse((await api(writer.ctx, vehiclePath + '?view=edit-v2', 200)).data).data
      assert.deepEqual(editing.documents, [])
      assert.equal(editing.document_series.length, 1)
      const earlier = editing.document_series[0]!
      assert.equal(earlier.version, 1)
      await api(writer.ctx, 'files/' + first.file_id + '/content', [403, 404])
      const second = await grantDocument(
        writer.ctx,
        record.id,
        first.revision,
        2,
        earlier.document_id,
      )
      const checkVersions = async (ctx: BrowserContext) => {
        const both = detail.parse((await api(ctx, vehiclePath, 200)).data).data.documents
        assert.deepEqual(
          both.map((v) => [v.version, v.reference_year]),
          [
            [2, 2026],
            [1, 2025],
          ],
        )
        assert.equal(both[0]?.document_id, both[1]?.document_id)
        assert.ok(both.every((v) => v.name === 'Certificado sintético' && v.kind === 'crlv'))
        for (const f of [first, second]) {
          const result = await api(
            ctx,
            'files/' + f.file_id + '/content',
            200,
            'GET',
            undefined,
            undefined,
            true,
          )
          assert.deepEqual(result.data, f.bytes)
        }
      }
      for (const ctx of readers) await checkVersions(ctx)
      if (process.argv.includes('--preview-proof')) {
        const access = scopes.get(reader)
        assert.ok(access && pin)
        const folder = 'artifacts/preview/spec11-' + pin.receipt.sha.slice(0, 12)
        mkdirSync(folder, { recursive: true })
        writeFileSync(
          folder + '/derivacao.json',
          JSON.stringify({ context: access.context, file: first.file_id, vehicle: record.id }),
          { mode: 0o600 },
        )
        console.log(
          'Aguardando a derivação privada solicitada pelo operador para a fixture deste ensaio.',
        )
        const end = Date.now() + 240_000
        while (true) {
          const previewFile = await api(
            reader,
            'files/' + first.file_id + '/content?variant=preview',
            [200, 404],
            'GET',
            undefined,
            undefined,
            true,
          )
          if (previewFile.status === 200) {
            const bytes = z.instanceof(Buffer).parse(previewFile.data)
            assert.ok(bytes.subarray(0, 8).equals(first.bytes.subarray(0, 8)))
            assert.ok(!bytes.equals(first.bytes))
            break
          }
          if (Date.now() > end)
            throw new Error('A derivação controlada não ficou disponível a tempo.')
          await wait(5000)
        }
        await checkVersions(reader)
        stageResults.push(
          'Prévia PNG lida após derivação, conteúdo diferente e original integral conferido novamente.',
        )
      }
      verifyVersions = checkVersions
      revision = second.revision
      stageResults.push(
        'Validação pelo SGI, versões 1 e 2 do CRLV, autores no registro e bytes anteriores preservados.',
      )
    } else
      blocked.push(
        'Versões com bytes reais exigem o ensaio de documentos na Preview e leitura autorizada.',
      )
    stage = 'transferência'
    const destination = managers[0]?.session.unit_id ?? units.find((u) => u.id !== initial)?.id
    const change = {
      revision,
      model: 'Ensaio revisado',
      ...(destination ? { unit_id: destination } : {}),
    }
    mutation.parse((await api(writer.ctx, vehiclePath, 200, 'PATCH', change, randomUUID())).data)
    await api(writer.ctx, vehiclePath, 409, 'PATCH', change, randomUUID())
    stageResults.push('Duplicata normalizada e edição antiga rejeitadas, revisão atualizada.')
    const editable = detail.parse(
      (await api(writer.ctx, vehiclePath + '?view=edit', 200)).data,
    ).data
    assert.equal(editable.unit_id, destination ?? initial)
    assert.equal(editable.municipality, '3550308')
    if (destination)
      stageResults.push('A ficha de edição confirmou a nova unidade e o município preservado.')
    if (destination && canRead) {
      for (const ctx of readers) {
        if (verifyVersions) await verifyVersions(ctx)
        const current = detail.parse((await api(ctx, vehiclePath, 200)).data).data
        assert.equal(current.municipality, '3550308')
        assert.equal(current.unit_id, destination)
        const history = z
          .object({
            data: z.array(
              z.object({
                unit_id: z.uuid(),
                effective_at: z.string(),
                valid_until: z.string().nullable(),
              }),
            ),
          })
          .parse((await api(ctx, vehiclePath + '/history', 200)).data).data
        assert.equal(history.length, 2)
        assert.equal(history[0]?.unit_id, destination)
        assert.equal(history[1]?.unit_id, initial)
        assert.equal(history[1]?.valid_until, history[0]?.effective_at)
      }
      stageResults.push('Transferência preservou município e as vigências adjacentes.')
    } else blocked.push('A consulta ao histórico das duas unidades exige uma conta com fleet.read.')
    if (!extra)
      blocked.push(
        'Leitura como dois gerentes de filial e avisos ao titular dependem da fixture complementar.',
      )
    if (lead) {
      stage = 'edição de outra unidade pela filial'
      assert.ok(destination && destination !== writer.session.unit_id)
      const model = 'Revisado pela filial de origem'
      const amended = mutation.parse(
        (
          await api(
            writer.ctx,
            vehiclePath,
            200,
            'PATCH',
            { revision: editable.revision, model },
            randomUUID(),
          )
        ).data,
      ).data
      const saved = z
        .object({ data: z.object({ model: z.string(), unit_id: z.uuid(), revision: z.int() }) })
        .parse((await api(reader, vehiclePath, 200)).data).data
      assert.equal(saved.unit_id, destination)
      assert.equal(saved.model, model)
      assert.equal(saved.revision, amended.revision)
      stageResults.push('A conta de B editou o veículo após sua transferência para A.')
      stage = 'avisos para o titular'
      const expected = documents && canRead ? 5 : 3
      const deadline = Date.now() + 240_000
      let matched: z.infer<typeof notice>[] = []
      while (true) {
        matched = z
          .object({ data: z.array(notice) })
          .parse((await api(lead.ctx, 'notifications?limit=100', 200)).data)
          .data.filter((n) => n.vehicle_id === record.id)
        if (
          matched.length >= expected &&
          matched.every((n) =>
            ['accepted', 'failed', 'uncertain', 'ineligible'].includes(n.email_state),
          )
        )
          break
        if (Date.now() >= deadline) break
        await wait(8000)
      }
      assert.ok(matched.length <= expected)
      if (matched.length === expected) {
        const first = matched[0]!
        const marked = z
          .object({ data: notice })
          .parse(
            (
              await api(
                lead.ctx,
                'notifications/' + first.id + '/read',
                200,
                'PUT',
                {},
                randomUUID(),
              )
            ).data,
          ).data
        assert.ok(marked.read_at)
        stageResults.push('Um aviso interno por alteração local e marcação de leitura confirmada.')
      } else blocked.push('Entrega dos avisos no aplicativo ainda incompleta.')
      if (matched.length === expected && matched.every((n) => n.email_state === 'accepted'))
        stageResults.push('Aceite individual dos e-mails pela Brevo registrado no aplicativo.')
      else blocked.push('Aceite do provedor ainda não confirmado para todos os eventos.')
      blocked.push('Chegada à caixa controlada requer evidência independente do aceite Brevo.')
    }
  }
  await pin?.verify()
} catch (error) {
  failed = true
  const safe =
    error instanceof Error && /^HTTP \d+ \(esperado [\d/]+\)$/.test(error.message)
      ? error.message
      : ''
  console.error('SPEC 11 · interrupção em ' + stage + ' ' + safe)
  process.exitCode = 1
} finally {
  for (const ctx of scopes.keys()) {
    try {
      await pin?.verify()
      await api(ctx, 'auth/logout', 200, 'POST', {})
      scopes.delete(ctx)
    } catch {
      failed = true
      process.exitCode = 1
    }
  }
  await browser.close()
  const result = {
    ambiente: preview ? 'preview' : 'loopback-dev',
    ...pin?.receipt,
    preflight,
    resultado: failed ? 'falhou' : blocked.length ? 'parcial' : 'passou',
    verificado: stageResults,
    bloqueado: blocked,
    falha: failed ? stage : null,
  }
  const folder = 'artifacts/preview/spec11-' + (pin?.receipt.sha.slice(0, 12) ?? 'pre-merge')
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    folder + '/' + (preflight ? 'preflight' : 'smoke') + '.json',
    JSON.stringify(result, null, 2) + '\n',
  )
  console.log(JSON.stringify(result))
}
