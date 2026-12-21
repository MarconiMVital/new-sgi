// Ensaio exclusivo do emulador pessoal. Cria somente uma empresa e identidade sintéticas por execução.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import { samplePng } from './files-sample.ts'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { localStack } from './auth-local.ts'
import { captureLocalFleet } from './fleet-visual-local.ts'

const app = 'http://127.0.0.1:3197',
  edge = 'http://127.0.0.1:3198'
const stack = localStack(),
  sql = stack.sql
const org = randomUUID(),
  unit = randomUUID(),
  employee = randomUUID(),
  account = randomUUID(),
  group = randomUUID()
const email = 'files-' + org + '@sgi.example',
  code = 'F' + org.replaceAll('-', '').slice(0, 10).toUpperCase()
const password = 'F9' + randomBytes(24).toString('hex')
const localEnv = parseEnv(readFileSync('.env.local', 'utf8'))
assert.equal(localEnv.SGI_ENV, 'local')
assert.equal(localEnv.NEXT_PUBLIC_SUPABASE_URL, stack.api)
const projectEnv = {
  SGI_FILE_TRANSFER_SECRET: randomBytes(32).toString('hex'),
  SGI_APP_ORIGIN: app,
  SGI_ENV: 'local',
}
const jobSecret = randomBytes(32).toString('hex')
const exerciseRead = process.argv.includes('--content')
const size = 10_000_000,
  chunk = 6 * 1024 * 1024
const bytes = samplePng(size)
const hash = createHash('sha256').update(bytes).digest('hex')
const revised = samplePng(2048),
  refusedFixture = samplePng(1024)
const fileHash = (content: Uint8Array) => createHash('sha256').update(content).digest('hex')
const web = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3197'],
  {
    env: { ...process.env, ...localEnv, ...projectEnv },
    stdio: 'ignore',
  },
)
const runtime = spawn(
  'deno',
  [
    'run',
    '--frozen',
    '--allow-net=127.0.0.1:3197,127.0.0.1:3198,127.0.0.1:55421',
    '--allow-env',
    'tests/files_local_server.ts',
  ],
  {
    cwd: 'supabase/functions',
    env: {
      NODE_ENV: 'test',
      SGI_FILE_LOCAL_FIXTURE_DIGEST: [hash, fileHash(revised)].join(','),
      SGI_FILE_LOCAL_REFUSAL_DIGEST: fileHash(refusedFixture),
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      ...projectEnv,
      SGI_JOB_SECRET: jobSecret,
      SUPABASE_URL: stack.api,
      SUPABASE_ANON_KEY: stack.key,
      SUPABASE_SERVICE_ROLE_KEY: stack.admin,
    },
    stdio: 'ignore',
  },
)

const reservation = z.object({
  data: z.object({
    id: z.uuid(),
    ticket: z.string(),
    draft_handle: z.string(),
    upload_url: z.url(),
  }),
})
let step = 'inicialização',
  cookie = '',
  context = '',
  object: string | undefined
function api(path: string, body?: object, key = randomUUID(), method = body ? 'POST' : 'GET') {
  return fetch(app + '/api/v1/' + path, {
    method,
    headers: {
      Origin: app,
      Cookie: cookie,
      ...(context ? { 'x-sgi-context': context } : {}),
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
  })
}

type Scan = 'digested' | 'purged' | 'approved' | 'rejected' | 'previewed'
async function checkContent(
  id: string,
  draftHandle: string,
  runUntil: (predicate: Scan, file?: string) => Promise<void>,
) {
  const branch = randomUUID()
  await sql`insert into sgi.units(id,org_id,name,kind,city) values(${branch},${org},'Filial de destino','branch','3548500')`
  const created = await api('vehicles', {
    plate: 'SGI-1201',
    make: 'SGI',
    model: 'Veículo de ensaio',
    ownership: 'owned',
    unit_id: unit,
    municipality: '3509502',
    document: {
      name: 'Certificado inicial',
      reference_year: 2025,
      kind: 'crlv',
      file_id: id,
      draft_handle: draftHandle,
    },
  })
  assert.equal(created.status, 201)
  const { data: vehicle } = z
    .object({ data: z.object({ id: z.uuid(), revision: z.int() }) })
    .parse(await created.json())
  const path = 'vehicles/' + vehicle.id
  const detail = async () =>
    z
      .object({
        data: z.object({
          revision: z.int(),
          municipality: z.string(),
          unit_id: z.uuid(),
          documents: z.array(
            z.object({
              document_id: z.uuid(),
              file_id: z.uuid(),
              version: z.int(),
              reference_year: z.int(),
              actor_name: z.string(),
            }),
          ),
        }),
      })
      .parse(await (await api(path)).json()).data
  const current = await detail()
  const initial = current.documents[0]
  assert.equal(initial?.file_id, id)
  assert.equal(
    (await api(path, { revision: vehicle.revision, unit_id: branch }, randomUUID(), 'PATCH'))
      .status,
    200,
  )
  const transferred = await detail()
  assert.equal(transferred.unit_id, branch)
  assert.equal(transferred.municipality, '3509502')
  for (const [content, state] of [
    [refusedFixture, 'rejected'],
    [revised, 'approved'],
  ] as const) {
    const reserved = await api('files', {
      purpose: 'vehicle_document',
      name: 'certificado.png',
      media_type: 'image/png',
      size_bytes: content.length,
      parent_ref: vehicle.id,
    })
    assert.equal(reserved.status, 201)
    const file = reservation.parse(await reserved.json()).data
    const transfer = edge + new URL(file.upload_url).pathname
    const headers = {
      Origin: app,
      'Tus-Resumable': '1.0.0',
      Authorization: 'Bearer ' + file.ticket,
    }
    assert.equal(
      (
        await fetch(transfer, {
          method: 'POST',
          headers: { ...headers, 'Upload-Length': String(content.length) },
          redirect: 'error',
        })
      ).status,
      201,
    )
    assert.equal(
      (
        await fetch(transfer, {
          method: 'PATCH',
          headers: {
            ...headers,
            'Upload-Offset': '0',
            'Content-Type': 'application/offset+octet-stream',
          },
          body: content,
          redirect: 'error',
        })
      ).status,
      204,
    )
    assert.equal((await api('files/' + file.id + '/completion', {})).status, 202)
    assert.equal((await api('files/' + file.id + '/content')).status, 404)
    const replace: Record<string, string | number> = {
      revision: transferred.revision,
      document_id: initial.document_id,
      kind: 'crlv',
      name: 'Certificado atualizado',
      reference_year: 2026,
      file_id: file.id,
      draft_handle: file.draft_handle,
    }
    assert.equal((await api(path + '/documents', replace)).status, 409)
    await runUntil(state, file.id)
    if (state === 'rejected') {
      assert.equal((await api(path + '/documents', replace)).status, 409)
      assert.deepEqual((await detail()).documents, transferred.documents)
    } else {
      assert.equal((await api(path + '/documents', replace)).status, 201)
      const versions = (await detail()).documents
      assert.deepEqual(
        versions.map((v) => [v.version, v.reference_year, v.document_id]),
        [
          [2, 2026, initial.document_id],
          [1, 2025, initial.document_id],
        ],
      )
      const download = await api('files/' + file.id + '/content')
      assert.equal(download.status, 200)
      assert.equal(fileHash(new Uint8Array(await download.arrayBuffer())), fileHash(revised))
    }
  }
  const read = (method: string, range?: string, preview = false) =>
    fetch(app + '/api/v1/files/' + id + '/content' + (preview ? '?variant=preview' : ''), {
      method,
      headers: { Cookie: cookie, 'x-sgi-context': context, ...(range ? { Range: range } : {}) },
      cache: 'no-store',
      redirect: 'error',
    })
  step = 'HEAD autenticado do documento vinculado'
  const head = await read('HEAD')
  assert.equal(head.status, 200)
  step = 'tamanho informado por HEAD'
  assert.equal(head.headers.get('x-sgi-file-size'), String(size))
  assert.equal(head.headers.get('content-type'), 'image/png')
  step = 'cache privado em HEAD'
  assert.match(head.headers.get('cache-control') ?? '', /\bno-store\b/)
  assert.match(head.headers.get('cache-control') ?? '', /\bprivate\b/)
  step = 'HEAD sem corpo'
  assert.equal((await head.arrayBuffer()).byteLength, 0)
  step = 'GET da primeira faixa pelo BFF e Storage'
  const length = 2 * 1024 * 1024
  const part = await read('GET', 'bytes=0-' + (length - 1))
  assert.equal(part.status, 206)
  assert.equal(part.headers.get('content-range'), 'bytes 0-' + (length - 1) + '/' + size)
  assert.match(part.headers.get('cache-control') ?? '', /\bno-store\b/)
  assert.match(part.headers.get('cache-control') ?? '', /\bprivate\b/)
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(0, length))
  step = 'gerar, abrir e conferir a prévia protegida'
  const [requested] =
    await sql`select sgi.request_file_preview(provider_session_id,subject,${id}) state from sgi.sessions where id=${context}`
  assert.equal(requested?.state, 'pending')
  await runUntil('previewed')
  const previewHead = await read('HEAD', undefined, true)
  assert.equal(previewHead.status, 200)
  const previewLength = Number(previewHead.headers.get('x-sgi-file-size'))
  assert(previewLength > 0 && previewLength < size)
  const preview = await read('GET', undefined, true)
  assert.equal(preview.status, 200)
  const png = Buffer.from(await preview.arrayBuffer())
  assert.equal(png.length, previewLength)
  assert.deepEqual(png.subarray(0, 8), bytes.subarray(0, 8))
  const [original] =
    await sql`select digest,size_bytes from sgi.files where id=${id} and org_id=${org}`
  assert.equal(original?.digest, hash)
  assert.equal(Number(original?.size_bytes), size)
  const originalBytes = createHash('sha256')
  originalBytes.update(bytes.subarray(0, length))
  for (let offset = length; offset < size; offset += length) {
    const remaining = await read(
      'GET',
      'bytes=' + offset + '-' + (Math.min(size, offset + length) - 1),
    )
    assert.equal(remaining.status, 206)
    originalBytes.update(new Uint8Array(await remaining.arrayBuffer()))
  }
  assert.equal(originalBytes.digest('hex'), hash)
  if (process.argv.includes('--evidence')) {
    step = 'verificações de acessibilidade e imagens da frota autenticada'
    await captureLocalFleet(cookie, vehicle.id)
  }
  step = 'revogação entre duas faixas'
  const revoked =
    await sql`update sgi.grants set revoked_at=clock_timestamp() where org_id=${org} and group_id=${group}
      and permission_code='fleet.read' and revoked_at is null returning permission_code`
  assert.equal(revoked.length, 1)
  const refused = await read('GET', 'bytes=' + length + '-' + (length * 2 - 1))
  assert.equal(refused.status, 404)
  assert.equal((await refused.json()).error.code, 'NOT_FOUND')
  assert.equal((await read('HEAD')).status, 404)
  assert.equal((await read('GET', undefined, true)).status, 404)
  step = 'encerrar a sessão entre duas faixas'
  await sql`insert into sgi.grants(org_id,group_id,permission_code,scope) values(${org},${group},'fleet.read','org')`
  const prior = await read('GET', 'bytes=0-0')
  assert.equal(prior.status, 206)
  assert.equal(new Uint8Array(await prior.arrayBuffer())[0], bytes[0])
  assert.equal((await api('auth/logout', {})).status, 200)
  assert.equal((await read('GET', 'bytes=1-1')).status, 401)
  assert.equal((await read('HEAD', undefined, true)).status, 401)
}

try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (web.exitCode !== null || runtime.exitCode !== null)
      throw new Error('Processo local indisponível. Confira o build e as portas 3197/3198.')
    if (
      (await fetch(app + '/api/v1/me')
        .then((r) => r.status === 401)
        .catch(() => false)) &&
      (await fetch(edge + '/health')
        .then((r) => r.status === 204)
        .catch(() => false))
    ) {
      ready = true
      break
    }
    await wait(100)
  }
  assert(ready)
  step = 'fixture de frota'
  const provider = createClient(stack.api, stack.admin, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await provider.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  assert(!error && data.user)
  const subject = data.user.id
  await sql.begin(async (tx) => {
    await tx`insert into sgi.companies(id,company_code,name) values(${org},${code},'Ensaio local de anexos')`
    await tx`select sgi.seed_company_catalogs(${org})`
    await tx`insert into sgi.activations(org_id,capability_id,enabled) select ${org},id,true from sgi.capabilities where code='vehicle_registry' on conflict (org_id,capability_id) do update set enabled=true`
    await tx`insert into sgi.units(id,org_id,name,kind,city) values(${unit},${org},'Matriz','headquarters','3550308')`
    await tx`insert into sgi.identities(subject) values(${subject})`
    await tx`insert into sgi.employees(id,org_id,unit_id,name) values(${employee},${org},${unit},'Pessoa sintética')`
    await tx`insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at) values(${account},${org},${employee},${subject},'active',now())`
    await tx`insert into sgi.groups(id,org_id,name) values(${group},${org},'Frota do ensaio')`
    await tx`insert into sgi.memberships(org_id,group_id,account_id) values(${org},${group},${account})`
    await tx`insert into sgi.grants(org_id,group_id,permission_code,scope) values(${org},${group},'fleet.write','org'),(${org},${group},'fleet.read','org')`
  })
  step = 'login e reserva'
  const login = await api('auth/login', { company_code: code, email, password })
  assert.equal(login.status, 200)
  cookie = z.string().min(1).parse(login.headers.getSetCookie()[0]?.split(';')[0])
  context = z.object({ context: z.uuid() }).parse(await (await api('me')).json()).context
  const input = {
    purpose: 'vehicle_document',
    name: 'imagem.png',
    media_type: 'image/png',
    size_bytes: size,
  }
  assert.equal((await api('files', { ...input, size_bytes: size + 1 })).status, 413)
  const key = randomUUID(),
    r = await api('files', input, key)
  assert.equal(r.status, 201)
  const first = reservation.parse(await r.json()).data
  assert.equal(reservation.parse(await (await api('files', input, key)).json()).data.id, first.id)
  assert.equal(new URL(first.upload_url).origin, stack.api)
  const transfer = edge + new URL(first.upload_url).pathname
  async function tus(method: string, h: Record<string, string> = {}, body?: Buffer<ArrayBuffer>) {
    return await fetch(transfer, {
      method,
      body,
      headers: {
        Origin: app,
        'Tus-Resumable': '1.0.0',
        Authorization: 'Bearer ' + first.ticket,
        ...h,
      },
      redirect: 'error',
    })
  }
  step = 'iniciar TUS no Storage'
  const init = await tus('POST', { 'Upload-Length': String(size) })
  assert.equal(init.status, 201)
  assert.equal(init.headers.get('location'), new URL(first.upload_url).pathname)
  const send = (start: number, end: number) =>
    tus(
      'PATCH',
      { 'Upload-Offset': String(start), 'Content-Type': 'application/offset+octet-stream' },
      bytes.subarray(start, end),
    )
  step = 'enviar e retomar 10.000.000 bytes'
  assert.equal((await send(0, chunk)).status, 204)
  assert.equal((await tus('HEAD')).headers.get('Upload-Offset'), String(chunk))
  assert.equal((await send(chunk, size)).status, 204)
  const [file] = await sql`select object_key from sgi.files where org_id=${org} and id=${first.id}`
  object = z.string().parse(file?.object_key)
  const raw = await provider.storage.from('sgi-staging').download(object)
  assert(!raw.error && raw.data)
  assert.equal(raw.data.size, size)
  assert.equal(
    createHash('sha256')
      .update(new Uint8Array(await raw.data.arrayBuffer()))
      .digest('hex'),
    hash,
  )
  step = 'quarentena e inspeção pendente'
  assert.equal((await api('files/' + first.id + '/completion', {})).status, 202)
  assert.equal((await api('files/' + first.id + '/content')).status, 404)
  assert.equal((await api('files/' + first.id + '/content?variant=preview')).status, 404)
  // Preservar todos os trabalhos externos à família de empresas sintéticas deste ensaio.
  const runUntil = async (predicate: Scan, fileId = first.id) => {
    for (let i = 0; i < 20; i++) {
      const [others] =
        await sql`select count(*)::int n from sgi.file_jobs j join sgi.files f on f.id=j.file_id
        join sgi.companies c on c.id=f.org_id where j.available_at<=now()
        and not(c.name='Ensaio local de anexos' and c.company_code='F'||upper(left(replace(c.id::text,'-',''),10)))`
      assert.equal(others?.n, 0, 'Há outro ensaio em andamento. Preserve a fila local.')
      const localWorker =
        predicate === 'approved' || predicate === 'rejected'
          ? '/test/scan-fixture'
          : '/functions/v1/file-worker'
      const r = await fetch(edge + localWorker, {
        method: 'POST',
        headers: { 'x-sgi-job-secret': jobSecret },
      })
      assert([202, 204].includes(r.status), 'Worker indisponível')
      const [done] =
        await sql`select digest is not null as digested, purged_at is not null as purged, state='approved' as approved,state='rejected' as rejected,preview_key is not null as previewed from sgi.files where id=${fileId}`
      if (done?.[predicate]) return
      const [due] = await sql`select count(*)::int n from sgi.file_jobs where available_at<=now()`
      if (!due?.n) break
    }
    throw new Error('A fila local não concluiu a transição esperada.')
  }
  await runUntil('digested')
  const [inspection] = await sql`select state,digest from sgi.files where id=${first.id}`
  assert.equal(inspection?.state, 'pending')
  assert.equal(inspection?.digest, hash)
  step = 'veredito limpo simulado para a fixture local'
  await sql`update sgi.file_jobs set available_at=now() where file_id=${first.id} and operation='inspect' and lease is null`
  await runUntil('approved')
  assert.equal((await api('files/' + first.id + '/completion', {})).status, 200)
  assert.equal((await api('files/' + first.id + '/content')).status, 404)
  const [promoted] =
    await sql`select approved_key,digest from sgi.files where org_id=${org} and id=${first.id}`
  const final = z.string().parse(promoted?.approved_key)
  assert.equal(promoted?.digest, hash)
  const copy = await provider.storage.from('sgi-documents').download(final)
  assert(!copy.error && copy.data)
  assert.equal(
    createHash('sha256')
      .update(new Uint8Array(await copy.data.arrayBuffer()))
      .digest('hex'),
    hash,
  )
  if (exerciseRead) {
    step = 'vincular ao cadastro real, transferir, recusar e substituir o certificado'
    await checkContent(first.id, first.draft_handle, runUntil)
    console.log(
      'SPECs 09/11 locais: cadastro real com documento, transferência, versão recusada e duas versões aceitas com veredito simulado e bytes preservados, HEAD 200 com tamanho declarado, GET 206 de 2 MiB pelo BFF, prévia PNG autorizada e acesso negado após remoção do grant e logout entre faixas.',
    )
  } else {
    step = 'cancelar e descartar'
    assert.equal((await api('files/' + first.id + '/cancellation', {})).status, 200)
    await sql`select sgi.collect_file_expirations()`
    await runUntil('purged')
    assert((await tus('HEAD')).status >= 400)
    assert.equal((await api('files/' + first.id + '/completion', {})).status, 409)
    const [ended] = await sql`select state,parent_id,purged_at from sgi.files where id=${first.id}`
    assert.equal(ended?.state, 'cancelled')
    assert.equal(ended?.parent_id, null)
    assert(ended?.purged_at)
    assert((await provider.storage.from('sgi-staging').download(object)).error)
    assert((await provider.storage.from('sgi-documents').download(final)).error)
    console.log(
      'SPEC 09 local: Auth, reserva/replay, teto+1, TUS 10.000.000 bytes com retomada, digest, inspeção 202, veredito simulado e promoção por digest, negativas de original/prévia, cancelamento e descarte confirmados.',
    )
  }
} catch (error) {
  const detail = error instanceof Error ? error.name : 'Falha'
  console.error('Falha no ensaio local da SPEC 09 durante ' + step + ' (' + detail + ').')
  if (
    error instanceof assert.AssertionError &&
    typeof error.actual === 'number' &&
    typeof error.expected === 'number'
  )
    console.error('Esperado', error.expected, 'recebido', error.actual)
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^[A-Z0-9_]{1,25}$/.test(error.code)
  )
    console.error('Código', error.code)
  process.exitCode = 1
} finally {
  web.kill()
  runtime.kill()
  await sql`update sgi.companies set status='suspended',generation=generation+1 where id=${org} and status='active'`
  await sql.end()
}
