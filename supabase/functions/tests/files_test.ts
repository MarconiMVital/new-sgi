import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { crc32, deflateSync } from 'node:zlib'
import { PDFDocument } from 'pdf-lib'
import jpeg from 'jpeg-js'
import { PNG } from 'pngjs'
import { fileTransfer } from '../file-transfer/handler.ts'
import { fileWorker } from '../file-worker/handler.ts'
import { sha256, verifyContent } from '../file-worker/content.ts'
import { maxBytes } from '../_shared/files.ts'

const org = 'http://127.0.0.1:3107'
const id = '69dbdcf6-0d70-4b18-9052-46d28a162311'
const lease = '1a18c5d8-c255-4fe6-b8ca-d30742bf27de'
const ticket = 'd'.repeat(64)
const access = org + '/api/v1/files/transfer-access'
const ingresso = 'http://localhost:55421/functions/v1/file-transfer/' + id
const env = (extra: Record<string, string> = {}) => {
  const values: Record<string, string> = {
    SGI_ENV: 'local',
    SUPABASE_URL: 'http://kong:8000',
    SUPABASE_ANON_KEY: 'public-key',
    SGI_JOB_SECRET: 's'.repeat(32),
    SUPABASE_SERVICE_ROLE_KEY: 'somente-worker',
    SGI_FILE_TRANSFER_SECRET: 't'.repeat(32),
    SGI_APP_ORIGIN: org,
    ...extra,
  }
  return { get: (k: string) => values[k] }
}

function pngFile(size?: number) {
  const png = new PNG({ width: 1, height: 1 })
  png.data.fill(255)
  const data: Buffer = PNG.sync.write(png)
  if (!size) return data
  const chunk = Buffer.alloc(size - data.length)
  chunk.writeUInt32BE(chunk.length - 12)
  chunk.write('paDd', 4)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4)
  return Buffer.concat([data.subarray(0, 33), chunk, data.subarray(33)])
}
async function pdfFile(size?: number) {
  const pdf = await PDFDocument.create()
  pdf.addPage()
  const bytes = Buffer.from(await pdf.save())
  if (!size) return bytes
  const end = bytes.lastIndexOf('%%EOF')
  return Buffer.concat([
    bytes.subarray(0, end),
    Buffer.alloc(size - bytes.length, 32),
    bytes.subarray(end),
  ])
}
function jpegFile(size: number) {
  const data = jpeg.encode({ width: 1, height: 1, data: Buffer.from([255, 255, 255, 255]) }).data
  const padding = Buffer.alloc(size - data.length)
  let pos = 0
  while (pos < padding.length) {
    const run = Math.min(65535, padding.length - pos)
    padding.writeUInt16BE(0xffe3, pos)
    padding.writeUInt16BE(run - 2, pos + 2)
    pos += run
  }
  return Buffer.concat([data.subarray(0, 2), padding, data.subarray(2)])
}
Deno.test('conteúdo real dos quatro formatos aceita a fronteira decimal e recusa um byte excedente', async () => {
  for (
    const [name, mime, bytes] of [
      ['doc.pdf', 'application/pdf', await pdfFile(maxBytes)],
      ['foto.png', 'image/png', pngFile(maxBytes)],
      ['foto.JPG', 'image/jpeg', jpegFile(maxBytes)],
      ['foto.jpeg', 'image/jpeg', jpegFile(maxBytes)],
    ] as const
  ) {
    assert.equal(bytes.length, maxBytes)
    await verifyContent(bytes, name, mime, maxBytes)
    await assert.rejects(
      verifyContent(Buffer.concat([bytes, Buffer.from([0])]), name, mime, maxBytes + 1),
      /FILE_TOO_LARGE/,
    )
  }
})
Deno.test('arquivo renomeado, assinatura isolada e estrutura divergente permanecem recusados', async () => {
  const png = pngFile()
  await assert.rejects(
    verifyContent(png, 'f.pdf', 'application/pdf', png.length),
    /FILE_TYPE_REJECTED/,
  )
  await assert.rejects(
    verifyContent(png.subarray(0, 32), 'f.png', 'image/png', 32),
    /FILE_TYPE_REJECTED/,
  )
  await assert.rejects(verifyContent(png, 'f.jpg', 'image/png', png.length), /FILE_TYPE_REJECTED/)
  await assert.rejects(
    verifyContent(png, 'f.png', 'image/png', png.length + 1),
    /FILE_TYPE_REJECTED/,
  )
})

interface JobTest {
  digest?: string
  corruptCopy?: boolean
  operation?: 'inspect' | 'purge' | 'purge_staging' | 'preview'
  interrupted?: boolean
  name?: string
  finish?: boolean
  revoked?: boolean
  png?: Uint8Array
}
async function work(opts: JobTest) {
  const bytes = new Uint8Array(opts.png ?? await pdfFile())
  const hash = sha256(bytes)
  const conf = env()
  let outcome: Record<string, unknown> | undefined
  const calls: string[] = []
  const send: typeof fetch = async (input, init) => {
    const req = new Request(input, init), path = new URL(req.url).pathname
    assert.equal(new URL(req.url).origin, 'http://kong:8000')
    calls.push(req.method + ' ' + path)
    if (path.endsWith('sgi_claim_file_job')) {
      return Response.json({
        id,
        lease,
        operation: opts.operation ?? 'inspect',
        object_key: 'upload/123',
        approved_key: 'file/456',
        preview_key: opts.operation === 'preview' ? 'derived' : undefined,
        name: opts.name ?? (opts.png ? 'foto.png' : 'doc.pdf'),
        media_type: opts.png ? 'image/png' : 'application/pdf',
        size_bytes: bytes.length,
        digest: opts.digest,
      })
    }
    if (path.endsWith('sgi_file_job_authorized')) return Response.json(!opts.revoked)
    if (path.endsWith('sgi_finish_file_job')) {
      outcome = await req.json()
      return Response.json(opts.finish ?? true)
    }
    if (req.method === 'POST') {
      assert.equal(req.headers.get('x-upsert'), 'false')
      assert.equal(sha256(new Uint8Array(await req.arrayBuffer())), hash)
      return new Response(null, { status: opts.interrupted ? 409 : 201 })
    }
    if (req.method === 'DELETE') {
      const { prefixes } = await req.json()
      assert.equal(prefixes.length, 1)
      assert(['upload/123', 'file/456'].includes(prefixes[0]))
      return Response.json([])
    }
    return new Response(
      opts.corruptCopy && path.includes('sgi-documents') ? new Uint8Array([0]) : bytes,
    )
  }
  const endpoint = fileWorker(conf, send),
    req = () =>
      new Request('https://sgi.invalid', {
        method: 'POST',
        headers: { 'x-sgi-job-secret': 's'.repeat(32) },
      })
  assert.equal((await endpoint(new Request(req().url, { method: 'POST' }))).status, 403)
  const res = await endpoint(req())
  return { outcome: outcome!, calls, status: res.status, hash }
}
Deno.test('worker valida e promove no Storage do projeto; conteúdo e revisão divergentes são recusados', async () => {
  const result = await work({})
  assert.equal(result.status, 204)
  assert.equal(result.outcome.outcome, 'validated')
  assert.equal(result.outcome.measured_digest, result.hash)
  for (const invalid of [{ digest: 'f'.repeat(64) }, { name: 'f.jpg' }]) {
    const result = await work(invalid)
    assert.equal(result.outcome.outcome, 'invalid')
    assert.equal(result.outcome.error_code, 'FILE_TYPE_REJECTED')
    assert(!result.calls.some((c) => c.includes('sgi-documents')))
  }
})
Deno.test('promoção confere cópia imutável e lease, descarte remove apenas os destinos persistidos', async () => {
  const revoked = await work({ revoked: true })
  assert.equal(revoked.outcome.outcome, 'retry')
  assert(!revoked.calls.some((c) => c.includes('sgi-documents')))
  const r = await work({ interrupted: true })
  assert.equal(r.outcome.outcome, 'validated')
  assert.equal(r.outcome.measured_digest, r.hash)
  assert.equal((await work({ corruptCopy: true })).outcome.outcome, 'retry')
  assert.equal((await work({ finish: false })).status, 202)
  const purge = await work({ operation: 'purge' })
  assert.equal(purge.outcome.outcome, 'purged')
  assert.equal(purge.calls.filter((c) => c.startsWith('DELETE')).length, 2)
  const copy = await work({ operation: 'purge_staging' })
  assert.equal(copy.outcome.outcome, 'staging_purged')
  assert.deepEqual(copy.calls.filter((c) => c.startsWith('DELETE')), [
    'DELETE /storage/v1/object/sgi-staging',
  ])
})
Deno.test('TUS mantém path interno e JWT no servidor e reautoriza POST, HEAD e PATCH', async () => {
  const n = maxBytes,
    chunk = 6 * 1024 * 1024,
    internal = '/storage/v1/upload/resumable/private-base64'
  let remembered: string | null = null, offset = 0, posts = 0, reads = 0, blocked = false
  const send: typeof fetch = async (input, init) => {
    const req = new Request(input, init)
    if (req.url === access) {
      assert.equal(req.headers.get('x-sgi-transfer-secret'), 't'.repeat(32))
      const body = await req.json()
      assert.equal(body.ticket, ticket)
      reads++
      if (blocked) return new Response(null, { status: 403 })
      if (body.operation === 'remember') {
        assert.equal(body.location, internal)
        remembered = body.location
      }
      return Response.json({
        access_token: 'jwt-do-autor',
        size_bytes: n,
        media_type: 'image/png',
        object_key: 'key-private',
        location: remembered,
      })
    }
    assert.equal(req.headers.get('authorization'), 'Bearer jwt-do-autor')
    if (req.method === 'POST') {
      posts++
      assert(req.headers.get('upload-metadata')?.includes(btoa('key-private')))
      return new Response(null, {
        status: 201,
        headers: { location: 'http://kong:8000' + internal },
      })
    }
    assert.equal(new URL(req.url).pathname, internal)
    if (req.method === 'PATCH') {
      assert.equal(req.headers.get('upload-offset'), String(offset))
      offset += (await req.arrayBuffer()).byteLength
    }
    return new Response(null, {
      status: req.method === 'HEAD' ? 200 : 204,
      headers: { 'upload-offset': String(offset) },
    })
  }
  const handler = fileTransfer(env(), send)
  const request = (
    method: string,
    h: Record<string, string> = {},
    body?: Uint8Array<ArrayBuffer>,
  ) =>
    handler(
      new Request(ingresso, {
        method,
        body,
        headers: { origin: org, authorization: 'Bearer ' + ticket, 'tus-resumable': '1.0.0', ...h },
      }),
    )
  assert.equal((await request('OPTIONS')).status, 204)
  assert.equal((await request('HEAD')).status, 404)
  const created = await request('POST', { 'upload-length': String(n) })
  assert.equal(created.status, 201)
  assert.equal(created.headers.get('location'), '/functions/v1/file-transfer/' + id)
  assert.equal((await request('POST', { 'upload-length': String(n) })).status, 201)
  assert.equal(posts, 1)
  const patch = (at: number, bytes: number) =>
    request('PATCH', {
      'content-type': 'application/offset+octet-stream',
      'upload-offset': String(at),
    }, new Uint8Array(bytes))
  assert.equal((await patch(0, chunk)).status, 204)
  assert.equal((await request('HEAD')).headers.get('upload-offset'), String(chunk))
  assert.equal((await patch(chunk, n - chunk + 1)).status, 413)
  assert.equal((await patch(chunk, n - chunk)).headers.get('upload-offset'), String(n))
  assert.equal((await request('HEAD')).headers.get('access-control-allow-origin'), org)
  assert.equal((await request('POST', { 'upload-metadata': 'fora' })).status, 400)
  blocked = true
  assert.equal((await request('HEAD')).status, 403)
  assert(reads >= 9)
})

Deno.test('ingresso Dev usa o alias da develop e entrega a credencial apenas à porta exata do BFF', async () => {
  const alias = 'https://new-sgi-git-develop-osiris-7bfb.vercel.app'
  const global = 'https://outro-servico.sgi.example'
  const ref = 'voiwimgnyneiakdcksot', project = 'https://' + ref + '.supabase.co'
  const bff = alias + '/api/v1/files/transfer-access'
  const location = '/storage/v1/upload/resumable/abc'
  const settings = {
    SGI_ENV: 'development',
    SGI_APP_ORIGIN: global,
    SGI_DEV_PROJECT_REF: ref,
    SUPABASE_URL: project,
    SGI_FILE_VERCEL_PROTECTION_BYPASS: 'protecao-sintetica',
  }
  const seen: Request[] = []
  const send: typeof fetch = (input, init) => {
    const req = new Request(input, init)
    seen.push(req)
    if (req.url === bff) {
      return Promise.resolve(Response.json({
        object_key: 'abc',
        media_type: 'image/png',
        size_bytes: 71,
        location,
        access_token: 'jwt-sintetico',
      }))
    }
    return Promise.resolve(new Response(null, { headers: { 'upload-offset': '0' } }))
  }
  const head = (origin: string, extra: Record<string, string> = {}) =>
    fileTransfer(env({ ...settings, ...extra }), send)(
      new Request(project + '/functions/v1/file-transfer/' + id, {
        method: 'HEAD',
        headers: { origin, authorization: 'Bearer ' + ticket, 'tus-resumable': '1.0.0' },
      }),
    )
  for (const origin of [global, org, alias + '.outro.example']) {
    const denied = await head(origin)
    assert.equal(denied.status, 403)
    assert.equal(denied.headers.get('access-control-allow-origin'), null)
  }
  for (
    const dest of [global + '/api/v1/files/transfer-access', alias + '/outra-rota', bff + '?x']
  ) {
    assert.equal((await head(alias, { SGI_FILE_ACCESS_URL: dest })).status, 503)
  }
  assert.equal(seen.length, 0)
  const ok = await head(alias)
  assert.equal(ok.status, 200)
  assert.equal(ok.headers.get('access-control-allow-origin'), alias)
  assert.deepEqual(seen.map((req) => [req.method, req.url, req.redirect]), [
    ['POST', bff, 'error'],
    ['HEAD', project + location, 'error'],
  ])
  const [broker, storage] = seen
  assert(broker && storage)
  assert.equal(broker.headers.get('x-sgi-transfer-secret'), 't'.repeat(32))
  assert.equal(broker.headers.get('x-vercel-protection-bypass'), 'protecao-sintetica')
  assert.deepEqual(await broker.json(), { id, ticket, operation: 'get' })
  assert.equal(storage.headers.get('authorization'), 'Bearer jwt-sintetico')
  assert.equal(storage.headers.get('x-sgi-transfer-secret'), null)
  assert.equal(storage.headers.get('x-vercel-protection-bypass'), null)
})

Deno.test('prévia opcional de imagem reduz dimensões, preserva o original e reautoriza a publicação', async () => {
  const pic = new PNG({ width: 640, height: 480 })
  pic.data.fill(170)
  const original = new Uint8Array(PNG.sync.write(pic)),
    hash = sha256(original),
    endpoint = 'https://sgi.invalid'
  let data: Uint8Array<ArrayBuffer> | undefined,
    secondCheck = true,
    reads = 0,
    outcome: Record<string, unknown> = {}
  const send: typeof fetch = async (input, init) => {
    const req = new Request(input, init), path = new URL(req.url).pathname
    if (path.endsWith('sgi_claim_file_job')) {
      return Response.json({
        id,
        lease,
        operation: 'preview',
        object_key: 'staging',
        approved_key: 'approved',
        preview_key: 'derived',
        media_type: 'image/png',
        size_bytes: original.length,
        name: 'a.png',
        digest: hash,
      })
    }
    if (path.endsWith('sgi_file_job_authorized')) {
      reads++
      return Response.json(reads % 2 === 1 || secondCheck)
    }
    if (path.endsWith('sgi_finish_file_job')) {
      outcome = await req.json()
      return Response.json(true)
    }
    if (path.endsWith('/approved')) {
      assert.equal(req.method, 'GET')
      return new Response(original)
    }
    assert(path.endsWith('/derived'))
    if (req.method === 'POST') {
      data = new Uint8Array(await req.arrayBuffer())
      return new Response(null, { status: 201 })
    }
    return new Response(data)
  }
  const tick = () =>
    fileWorker(env(), send)(
      new Request(endpoint, { method: 'POST', headers: { 'x-sgi-job-secret': 's'.repeat(32) } }),
    )
  assert.equal((await tick()).status, 204)
  assert.equal(outcome.outcome, 'preview_ready')
  assert.equal(outcome.measured_digest, hash)
  assert(data)
  assert.equal(outcome.measured_size, data.length)
  const resized = PNG.sync.read(Buffer.from(data))
  assert.equal(resized.width, 320)
  assert.equal(resized.height, 240)
  assert.equal(sha256(original), hash)
  assert.notEqual(sha256(data), hash)
  secondCheck = false
  data = undefined
  assert.equal((await tick()).status, 202)
  assert.equal(outcome.outcome, 'retry')
  assert.equal(data, undefined)
})

function largePng(width = 4000, height = 3000, filter = 0, missing = 0, interlaced = false) {
  const chunk = (tag: string, data: Buffer) => {
    const block = Buffer.alloc(12 + data.length)
    block.writeUInt32BE(data.length)
    block.write(tag, 4)
    data.copy(block, 8)
    block.writeUInt32BE(crc32(block.subarray(4, -4)), block.length - 4)
    return block
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 1
  ihdr[12] = interlaced ? 1 : 0
  // Com pixels constantes e filtro zero, basta dimensionar as sete passagens Adam7.
  const planes = interlaced
    ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [
      0,
      1,
      1,
      2,
    ]] as const
    : [[0, 0, 1, 1]] as const
  const length = planes.reduce((sum, [x, y, dx, dy]) => {
    const columns = Math.max(0, Math.ceil((width - x) / dx)),
      rows = Math.max(0, Math.ceil((height - y) / dy))
    return sum + (columns ? (Math.ceil(columns / 8) + 1) * rows : 0)
  }, 0)
  const raster = Buffer.alloc(length - missing)
  raster[0] = filter
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raster)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

Deno.test('PNG de 12 MP é validado em blocos sem rasterizar. CRC, linhas e filtro inválidos são recusados', async () => {
  const png = largePng()
  assert.equal((await work({ png })).outcome.outcome, 'validated')
  assert.equal((await work({ png: largePng(4001, 3001, 0, 0, true) })).outcome.outcome, 'validated')
  const extreme = Buffer.from(png)
  extreme.writeUInt32BE(0x7fffffff, 20)
  extreme.writeUInt32BE(crc32(extreme.subarray(12, 29)), 29)
  const corrupt = Buffer.from(png)
  corrupt[29] = corrupt[29]! ^ 1
  for (
    const bytes of [
      corrupt,
      extreme,
      png.subarray(0, -1),
      largePng(4000, 3000, 5),
      largePng(4000, 3000, 0, 1),
    ]
  ) {
    assert.equal((await work({ png: bytes })).outcome.error_code, 'FILE_TYPE_REJECTED')
  }
})

Deno.test('JPEG de 12 MP preserva o original e recusa varredura incompleta ou tabela divergente', async () => {
  const width = 4000, height = 3000
  const segment = (marker: number, body: Buffer) => {
    const header = Buffer.from([255, marker, 0, 0])
    header.writeUInt16BE(body.length + 2, 2)
    return Buffer.concat([header, body])
  }
  const frame = Buffer.from([8, 0, 0, 0, 0, 1, 1, 0x11, 0])
  frame.writeUInt16BE(height, 1)
  frame.writeUInt16BE(width, 3)
  const table = (kind: number) => Buffer.from([kind, 1, ...Array<number>(15).fill(0), 0])
  const header = Buffer.concat([
    Buffer.from([255, 216]),
    segment(0xdb, Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 1)])),
    segment(0xc0, frame),
    segment(0xc4, Buffer.concat([table(0), table(0x10)])),
  ])
  const scan = segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0]))
  // Cada bloco constante codifica DC zero e fim de AC em dois bits zero.
  const entropy = Buffer.alloc(width / 8 * (height / 8) * 2 / 8)
  const end = Buffer.from([255, 217])
  const source = Buffer.concat([header, scan, entropy, end])
  await verifyContent(source, 'a.jpg', 'image/jpeg', source.length)
  // A mesma matriz constante, com DC e AC em varreduras progressivas separadas.
  const progressiveHeader = Buffer.from(header)
  const sof = progressiveHeader.indexOf(Buffer.from([255, 192]))
  progressiveHeader[sof + 1] = 194
  const plane = Buffer.alloc(Math.ceil((width / 8) * (height / 8) / 8))
  plane[plane.length - 1] = 15
  const progressive = Buffer.concat([
    progressiveHeader,
    segment(0xda, Buffer.from([1, 1, 0, 0, 0, 0])),
    plane,
    segment(0xda, Buffer.from([1, 1, 0, 1, 63, 0])),
    plane,
    end,
  ])
  await verifyContent(progressive, 'a.jpeg', 'image/jpeg', progressive.length)
  const absentTable = Buffer.from(scan)
  absentTable[6] = 0x22
  for (
    const bad of [
      source.subarray(0, -1),
      Buffer.concat([header, scan, entropy.subarray(1), end]),
      Buffer.concat([header, absentTable, entropy, end]),
    ]
  ) {
    await assert.rejects(
      verifyContent(bad, 'a.jpg', 'image/jpeg', bad.length),
      /FILE_TYPE_REJECTED/,
    )
  }
})

Deno.test('prévia excedente termina sem escrita e falha ao ler o original permite nova tentativa', async () => {
  const png = largePng(), digest = sha256(png)
  const done = await work({ png, operation: 'preview', digest })
  assert.equal(done.status, 204)
  assert.equal(done.outcome.outcome, 'preview_unavailable')
  assert.equal(done.outcome.measured_digest, digest)
  assert.equal(done.outcome.measured_size, null)
  assert.deepEqual(done.calls.filter((c) => c.includes('/storage/')), [
    'GET /storage/v1/object/sgi-documents/file/456',
  ])
  const transient = await work({ png, operation: 'preview', digest, corruptCopy: true })
  assert.equal(transient.status, 202)
  assert.equal(transient.outcome.outcome, 'retry')
})
