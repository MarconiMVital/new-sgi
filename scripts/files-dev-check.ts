// Ensaio de Dev com contas comuns de duas empresas sintéticas controladas.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { request, type APIRequestContext } from '@playwright/test'
import { z } from 'zod'
import { pinAccountPreview, accountPreviewHeaders } from './account-preview.ts'
import { catalogSmokeOrigin } from './catalogs-dev-check.ts'
import { samplePng } from './files-sample.ts'

const mode = process.argv[2] ?? ''
const preview = mode === '--preview'
const origin = catalogSmokeOrigin(mode, process.env)
const backend = 'https://voiwimgnyneiakdcksot.supabase.co'
const pin = preview ? await pinAccountPreview(process.env) : undefined
const actor = z.strictObject({
  company_code: z.string().min(3).max(12),
  email: z.email(),
  password: z.string().min(8),
})
const clients: APIRequestContext[] = []
const authenticated = new Map<APIRequestContext, string>()
const api = async (
  client: APIRequestContext,
  path: string,
  status: number | readonly number[],
  context?: string,
  body?: object,
  key?: string,
) => {
  const target = new URL('/api/v1/' + path, origin)
  assert.equal(target.origin, origin)
  const res = await client.fetch(target.href, {
    method: body ? 'POST' : 'GET',
    data: body,
    maxRedirects: 0,
    headers: {
      Origin: origin,
      ...(preview ? accountPreviewHeaders(target, process.env) : {}),
      ...(context ? { 'x-sgi-context': context } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
  })
  try {
    const expected = typeof status === 'number' ? [status] : status
    if (!expected.includes(res.status()))
      throw new Error('HTTP ' + res.status() + ' (esperado ' + expected.join('/') + ')')
    return (await res.json()) as unknown
  } finally {
    await res.dispose()
  }
}
const newClient = async () => {
  const client = await request.newContext()
  clients.push(client)
  return client
}
let stage = 'preflight'
try {
  const first = await newClient()
  await api(first, 'files/' + randomUUID() + '/content', 401)
  await api(first, 'files', 401, undefined, {})
  if (!process.argv.includes('--preflight')) {
    stage = 'fixtures controladas'
    const path = '.env.sgi-dev.files-fixtures.json'
    const file = statSync(path)
    if (!file.isFile() || (file.mode & 0o077) !== 0) throw new Error('Fixture 0600 necessária')
    const accounts = z
      .strictObject({ writer: actor, other: actor })
      .parse(JSON.parse(readFileSync(path, 'utf8')))
    assert.notEqual(accounts.writer.company_code, accounts.other.company_code)
    const second = await newClient()
    async function login(client: APIRequestContext, identity: z.infer<typeof actor>) {
      await pin?.verify()
      await api(client, 'auth/login', 200, undefined, identity)
      const session = z
        .object({ context: z.uuid(), org_id: z.uuid(), role: z.literal('member') })
        .parse(await api(client, 'me', 200))
      authenticated.set(client, session.context)
      return session
    }
    stage = 'sessões A e B'
    const a = await login(first, accounts.writer),
      b = await login(second, accounts.other)
    assert.notEqual(a.org_id, b.org_id)
    const bytes = samplePng(10_000_000)
    const input = {
      purpose: 'vehicle_document',
      name: 'documento-sintetico.png',
      media_type: 'image/png',
      size_bytes: bytes.length,
    }
    stage = 'reserva e isolamento'
    await api(
      first,
      'files',
      413,
      a.context,
      { ...input, size_bytes: bytes.length + 1 },
      randomUUID(),
    )
    const key = randomUUID()
    const reserved = z.object({
      data: z.object({ id: z.uuid(), ticket: z.string(), upload_url: z.url() }),
    })
    const { data } = reserved.parse(await api(first, 'files', 201, a.context, input, key))
    try {
      assert.equal(
        reserved.parse(await api(first, 'files', 201, a.context, input, key)).data.id,
        data.id,
      )
      await api(second, 'files/' + data.id + '/completion', 404, b.context, {}, randomUUID())
      await api(second, 'files/' + data.id + '/content', 404, b.context)
      if (preview) {
        stage = 'transporte hospedado e validação pelo SGI'
        const target = new URL(data.upload_url)
        assert.equal(target.href, backend + '/functions/v1/file-transfer/' + data.id)
        async function tus(
          method: string,
          status: number,
          headers: Record<string, string>,
          body?: Buffer<ArrayBuffer>,
        ) {
          const response = await fetch(target, {
            method,
            redirect: 'error',
            headers: {
              Origin: origin,
              'Tus-Resumable': '1.0.0',
              Authorization: 'Bearer ' + data.ticket,
              ...headers,
            },
            body,
          })
          assert.equal(response.status, status)
          await response.body?.cancel()
          return response.headers
        }
        assert.equal(
          (await tus('POST', 201, { 'Upload-Length': String(bytes.length) })).get('location'),
          target.pathname,
        )
        const chunk = 6 * 1024 * 1024
        for (const [start, end] of [
          [0, chunk],
          [chunk, bytes.length],
        ]) {
          assert.equal((await tus('HEAD', 200, {})).get('upload-offset'), String(start))
          await tus(
            'PATCH',
            204,
            { 'Upload-Offset': String(start), 'Content-Type': 'application/offset+octet-stream' },
            bytes.subarray(start, end),
          )
        }
        const completePath = 'files/' + data.id + '/completion'
        const completeKey = randomUUID()
        const state = z.object({
          data: z.object({ id: z.literal(data.id), state: z.enum(['pending', 'approved']) }),
        })
        const deadline = Date.now() + 240_000
        while (true) {
          const checked = state.parse(
            await api(first, completePath, [200, 202], a.context, {}, completeKey),
          )
          if (checked.data.state === 'approved') break
          if (Date.now() > deadline) throw new Error('Validação pendente em Dev.')
          await wait(5_000)
        }
        await api(first, 'files/' + data.id + '/content', 404, a.context)
        await api(first, 'files/' + data.id + '/content?variant=preview', 404, a.context)
      }
    } finally {
      await pin?.verify()
      await api(first, 'files/' + data.id + '/cancellation', 200, a.context, {}, randomUUID())
    }
  }
  await pin?.verify()
  console.log(
    process.argv.includes('--preflight')
      ? 'Preflight da SPEC 09 passou. Rotas privadas recusaram acesso sem sessão.'
      : preview
        ? 'Preview autenticada A/B verificada com TUS de 10 MB, aprovação pelo SGI, original privado sem vínculo e cancelamento.'
        : 'Build local com Auth e banco do Dev verificado para A/B, reserva, replay e cancelamento.',
  )
} catch (error) {
  const safe =
    error instanceof Error && /^HTTP [0-9]+ \(esperado [0-9/]+\)$/.test(error.message)
      ? ' · ' + error.message
      : ''
  console.error('SPEC 09 · ensaio interrompido em ' + stage + safe)
  process.exitCode = 1
} finally {
  const ended = await Promise.allSettled(
    Array.from(authenticated, async ([client, context]) => {
      await pin?.verify()
      await api(client, 'auth/logout', 200, context, {})
    }),
  )
  if (ended.some((result) => result.status === 'rejected')) {
    console.error('Não foi possível confirmar o encerramento de todas as sessões do ensaio.')
    process.exitCode = 1
  }
  await Promise.all(clients.map((c) => c.dispose()))
}
