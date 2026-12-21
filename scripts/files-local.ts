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
      SGI_FILE_LOCAL_FIXTURE_DIGEST: hash,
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
function api(path: string, body?: object, key = randomUUID()) {
  return fetch(app + '/api/v1/' + path, {
    method: body ? 'POST' : 'GET',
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

// Montagem temporária do produtor 11 somente no emulador. Exige o resolvedor vazio da 09,
// serializa ensaios, limita a autorização a um único pai sintético e restaura a definição.
async function withLocalVehicleParent(run: (parent: string) => Promise<void>) {
  const signature = 'sgi.file_parent_scope(uuid,text,uuid)'
  const parent = randomUUID()
  const expected = 'select null::uuid,null::uuid,null::uuid,null::uuid,false where false'
  await sql`select pg_advisory_lock(346979001)`
  try {
    const [original] =
      await sql`select prosrc,pg_get_functiondef(oid) ddl from pg_proc where oid=${signature}::regprocedure`
    assert.equal(
      original?.prosrc.trim(),
      expected,
      'O resolvedor do produtor mudou. Preserve a instalação.',
    )
    const ddl = z.string().parse(original.ddl)
    const fixture = `select u.id,null::uuid,null::uuid,null::uuid,true
      from sgi.units u where u.id='${unit}'::uuid and u.org_id=$1 and $1='${org}'::uuid
        and $2='vehicle_document' and $3='${parent}'::uuid`
    assert(ddl.includes(original.prosrc))
    await sql.unsafe(ddl.replace(original.prosrc, '\n' + fixture + '\n'))
    try {
      await run(parent)
    } finally {
      const [active] = await sql`select prosrc from pg_proc where oid=${signature}::regprocedure`
      assert.equal(
        active?.prosrc.trim(),
        fixture,
        'Preserve a alteração concorrente do resolvedor local.',
      )
      await sql.unsafe(ddl)
    }
  } finally {
    await sql`select pg_advisory_unlock(346979001)`
  }
}

async function checkContent(id: string, draftHandle: string, generatePreview: () => Promise<void>) {
  await withLocalVehicleParent(async (parent) => {
    const [bound] =
      await sql`select sgi.bind_reserved_file(provider_session_id,subject,${id},'vehicle_document',${parent},
      ${createHash('sha256').update(draftHandle).digest('hex')},${randomUUID()}) bound from sgi.sessions join sgi.files f on f.provider_session=provider_session_id
      where sgi.sessions.id=${context} and f.id=${id} and f.org_id=${org}`
    assert.equal(bound?.bound, id)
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
    await generatePreview()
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
  })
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
  const runUntil = async (predicate: 'digested' | 'purged' | 'approved' | 'previewed') => {
    for (let i = 0; i < 20; i++) {
      const [others] =
        await sql`select count(*)::int n from sgi.file_jobs j join sgi.files f on f.id=j.file_id
        join sgi.companies c on c.id=f.org_id where j.available_at<=now()
        and not(c.name='Ensaio local de anexos' and c.company_code='F'||upper(left(replace(c.id::text,'-',''),10)))`
      assert.equal(others?.n, 0, 'Há outro ensaio em andamento. Preserve a fila local.')
      const localWorker =
        predicate === 'approved' ? '/test/scan-fixture' : '/functions/v1/file-worker'
      const r = await fetch(edge + localWorker, {
        method: 'POST',
        headers: { 'x-sgi-job-secret': jobSecret },
      })
      assert([202, 204].includes(r.status), 'Worker indisponível')
      const [done] =
        await sql`select digest is not null as digested, purged_at is not null as purged, state='approved' as approved,preview_key is not null as previewed from sgi.files where id=${first.id}`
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
    step = 'vincular ao pai sintético da prova de conteúdo'
    await checkContent(first.id, first.draft_handle, () => runUntil('previewed'))
    console.log(
      'SPEC 09 local: inspeção pendente e veredito simulado, vínculo ao pai sintético, HEAD 200 com tamanho declarado, GET 206 de 2 MiB pelo BFF, prévia PNG autorizada e acesso negado após remoção do grant e logout entre faixas.',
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
