// Ensaio integrado RN10 em um tenant efêmero do emulador new-sgi e Mailpit.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import { chromium, expect, type BrowserContext } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { localStack } from './auth-local.ts'

const webOrigin = 'http://127.0.0.1:3185',
  workerUrl = 'http://127.0.0.1:3186',
  mailpit = 'http://127.0.0.1:55424'
const stack = localStack(),
  sql = stack.sql
const webEnv = parseEnv(readFileSync('.env.local', 'utf8'))
assert.equal(webEnv.SGI_ENV, 'local')
assert.equal(webEnv.NEXT_PUBLIC_SUPABASE_URL, stack.api)
const dbUrl = new URL(webEnv.SGI_AUTH_DATABASE_URL ?? '')
assert.equal(dbUrl.hostname, '127.0.0.1')
assert.equal(dbUrl.port, '55422')
assert.equal(dbUrl.username, 'sgi_auth_login')
const org = randomUUID(),
  a = randomUUID(),
  b = randomUUID(),
  headquarters = randomUUID(),
  team = randomUUID()
const code = 'N' + org.replaceAll('-', '').slice(0, 10).toUpperCase()
const key = randomBytes(32).toString('hex')
const actors = ['writer', 'first', 'next'].map((label) => ({
  label,
  account: randomUUID(),
  employee: randomUUID(),
  email: label + '-' + org + '@sgi.example',
  password: 'S9' + randomBytes(24).toString('hex'),
}))
const [writer, first, next] = actors
if (!writer || !first || !next) throw new Error('Fixture inválida.')
const admin = createClient(stack.api, stack.admin, {
  auth: { persistSession: false, autoRefreshToken: false },
}).auth.admin
const browser = await chromium.launch({
  args: process.platform === 'darwin' ? ['--in-process-gpu'] : [],
})
const sessions = new Map<BrowserContext, string>()
const web = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3185'],
  {
    stdio: 'ignore',
    env: { ...process.env, ...webEnv, SGI_APP_ORIGIN: webOrigin },
  },
)
const deno = spawn(
  'deno',
  [
    'run',
    '--frozen',
    '--allow-net=127.0.0.1:3186,127.0.0.1:55421,127.0.0.1:55424',
    '--allow-env',
    'tests/fleet_local_server.ts',
  ],
  {
    cwd: 'supabase/functions',
    stdio: 'ignore',
    env: {
      NODE_ENV: 'test',
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      SGI_JOB_SECRET: key,
      SUPABASE_URL: stack.api,
      SUPABASE_SERVICE_ROLE_KEY: stack.admin,
      SGI_ENV: 'local',
      SGI_ALLOWED_RECIPIENTS: [first.email, next.email].join(','),
    },
  },
)
const json = z.object({ data: z.object({ id: z.uuid(), revision: z.int() }) })
async function api(
  ctx: BrowserContext,
  path: string,
  status: number,
  method = 'GET',
  body?: object,
  intent = randomUUID(),
) {
  const res = await ctx.request.fetch(webOrigin + '/api/v1/' + path, {
    method,
    data: body,
    maxRedirects: 0,
    headers: {
      Origin: webOrigin,
      'x-sgi-context': sessions.get(ctx) ?? '',
      'Idempotency-Key': intent,
    },
  })
  try {
    assert.equal(res.status(), status)
    return (await res.json()) as unknown
  } finally {
    await res.dispose()
  }
}
async function login(actor: (typeof actors)[number]) {
  const ctx = await browser.newContext()
  const res = await ctx.request.post(webOrigin + '/api/v1/auth/login', {
    headers: { Origin: webOrigin },
    data: { company_code: code, email: actor.email, password: actor.password },
  })
  assert.equal(res.status(), 200)
  const me = await ctx.request.get(webOrigin + '/api/v1/me')
  const info = z.object({ context: z.uuid(), org_id: z.literal(org) }).parse(await me.json())
  sessions.set(ctx, info.context)
  return ctx
}
async function inbox(address: string) {
  const reply = await fetch(
    mailpit + '/api/v1/search?query=' + encodeURIComponent('to:' + address),
    { redirect: 'error' },
  )
  assert.equal(reply.status, 200)
  return z.object({ messages: z.array(z.object({ ID: z.string() })) }).parse(await reply.json())
    .messages
}
async function pulse() {
  // O ensaio só consome quando todos os itens elegíveis são de sua própria fixture.
  const [guard] =
    await sql`select not exists(select from pgmq.q_sgi_fleet_notices q left join sgi.deliveries d
    on d.id=(q.message->>'job')::uuid where d.org_id is distinct from ${org}::uuid) as isolated`
  assert.equal(guard?.isolated, true)
  const res = await fetch(workerUrl, {
    method: 'POST',
    redirect: 'error',
    headers: { 'x-sgi-job-secret': key },
  })
  assert.equal(res.status, 204)
}
let stage = 'preflight'
try {
  for (let i = 0; i < 120; i++) {
    if (web.exitCode !== null || deno.exitCode !== null)
      throw new Error('Processo local indisponível.')
    const started = await fetch(webOrigin + '/api/v1/me')
      .then((r) => r.status === 401)
      .catch(() => false)
    if (
      started &&
      (await fetch(workerUrl, { method: 'POST' })
        .then((r) => r.status === 403)
        .catch(() => false))
    )
      break
    await wait(150)
  }
  assert.equal(web.exitCode, null)
  assert.equal(deno.exitCode, null)
  assert.equal((await fetch(webOrigin + '/api/v1/vehicles')).status, 401)
  assert.equal((await fetch(workerUrl, { method: 'POST' })).status, 403)
  const [guard] =
    await sql`select not exists(select from vault.secrets where name='sgi_fleet_worker_url')
    and not exists(select from pgmq.q_sgi_fleet_notices) as isolated`
  assert.equal(guard?.isolated, true)
  stage = 'contas sintéticas'
  await sql.begin(async (tx) => {
    await tx`insert into sgi.companies(id,company_code,name) values(${org},${code},'Avisos locais RN10')`
    await tx`select sgi.seed_company_catalogs(${org})`
    await tx`insert into sgi.activations(org_id,capability_id,enabled) select ${org},id,true from sgi.capabilities where code='vehicle_registry'`
    await tx`insert into sgi.units(id,org_id,name,kind,city) values(${headquarters},${org},'Matriz','headquarters','3550308'),
      (${a},${org},'Filial A','branch','3550308'),(${b},${org},'Filial B','branch','3548500')`
    await tx`insert into sgi.groups(id,org_id,name) values(${team},${org},'Escritor local')`
    await tx`insert into sgi.grants(org_id,group_id,permission_code,scope) values(${org},${team},'fleet.write','org')`
  })
  for (const actor of actors) {
    const { data, error } = await admin.createUser({
      email: actor.email,
      password: actor.password,
      email_confirm: true,
    })
    assert.ok(!error && data.user)
    const subject = data.user.id
    await sql.begin(async (tx) => {
      await tx`insert into sgi.identities(subject) values(${subject})`
      await tx`insert into sgi.employees(id,org_id,unit_id,name) values(${actor.employee},${org},${actor === writer ? b : headquarters},'Pessoa sintética')`
      await tx`insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at) values(${actor.account},${org},${actor.employee},${subject},'active',now())`
      if (actor === writer)
        await tx`insert into sgi.memberships(org_id,group_id,account_id) values(${org},${team},${writer.account})`
    })
  }
  stage = 'gravação local durante vacância'
  const author = await login(writer),
    previous = await login(first),
    successor = await login(next)
  const plate = 'ZZZ-' + org.slice(0, 6),
    params = {
      plate,
      make: 'Fabricante sintético',
      model: 'Modelo sintético',
      ownership: 'owned',
      unit_id: b,
    }
  const intent = randomUUID()
  const initial = json.parse(await api(author, 'vehicles', 201, 'POST', params, intent)).data
  assert.deepEqual(
    json.parse(await api(author, 'vehicles', 201, 'POST', params, intent)).data,
    initial,
  )
  const vehiclePath = 'vehicles/' + initial.id
  await api(author, vehiclePath, 200, 'PATCH', { revision: initial.revision, unit_id: a })
  await api(author, vehiclePath, 409, 'PATCH', { revision: initial.revision, model: 'Antiga' })
  await api(author, 'notifications', 403)
  const [vacant] =
    await sql`select count(*)::int as count,bool_and(o.state='waiting_for_lead' and d.attempts=0) as waiting from sgi.lead_outbox o join sgi.deliveries d on d.id=o.id where o.org_id=${org}`
  assert.deepEqual({ ...vacant }, { count: 4, waiting: true })
  await pulse()
  assert.equal((await inbox(first.email)).length, 0)
  stage = 'designação e troca antes da entrega'
  await sql`insert into sgi.memberships(org_id,group_id,account_id,exclusive_lead) select ${org},id,${first.account},true from sgi.groups where org_id=${org} and exclusive_lead`
  await sql.begin(async (tx) => {
    await tx`update sgi.memberships set revoked_at=clock_timestamp() where org_id=${org} and account_id=${first.account} and exclusive_lead`
    await tx`insert into sgi.memberships(org_id,group_id,account_id,exclusive_lead) select ${org},id,${next.account},true from sgi.groups where org_id=${org} and exclusive_lead`
  })
  await api(previous, 'notifications', 403)
  stage = 'execução do worker e mensagens no Mailpit'
  for (let i = 0; i < 16; i++) {
    await pulse()
    const [outstanding] =
      await sql`select count(*)::int as count from sgi.lead_outbox where org_id=${org} and kind='fleet.change' and state<>'completed'`
    if (outstanding?.count === 0) break
  }
  // Uma troca de titular deixa sinais redundantes da primeira nomeação na fila.
  // O consumidor os reconhece como concluídos sem submeter outro e-mail.
  for (let i = 0; i < 16; i++) {
    const [left] =
      await sql`select count(*)::int as count from pgmq.q_sgi_fleet_notices q join sgi.deliveries d
      on d.id=(q.message->>'job')::uuid where d.org_id=${org}`
    if (left?.count === 0) break
    await pulse()
  }
  const delivered = await inbox(next.email)
  assert.equal(delivered.length, 2)
  assert.equal((await inbox(first.email)).length, 0)
  for (const m of delivered) {
    const res = await fetch(mailpit + '/api/v1/message/' + encodeURIComponent(m.ID))
    const letter = z
      .object({
        Subject: z.string(),
        Text: z.string(),
        HTML: z.string(),
        To: z.array(z.object({ Address: z.string() })),
      })
      .parse(await res.json())
    assert.equal(letter.Subject, 'Alteração na filial')
    assert.equal(
      letter.Text.trim(),
      'Uma filial atualizou o registro veicular. Consulte o aviso ao entrar no SGI.',
    )
    assert.ok(!letter.HTML.includes(plate))
    assert.deepEqual(
      letter.To.map((it) => it.Address),
      [next.email],
    )
  }
  stage = 'consulta e leitura no workspace'
  const page = await successor.newPage()
  await page.goto(webOrigin + '/workspace/notifications')
  await expect(page.getByRole('heading', { name: 'Alteração na filial' })).toHaveCount(2)
  await expect(page.getByRole('link', { name: 'Ver veículo' })).toHaveCount(2)
  const mark = page.getByRole('button', { name: 'Marcar como lida' })
  await mark.first().click()
  await expect(mark).toHaveCount(1)
  const feed = z.object({
    data: z.array(
      z.object({
        vehicle_id: z.literal(initial.id),
        read_at: z.string().nullable(),
        email_state: z.literal('accepted'),
      }),
    ),
  })
  const received = feed.parse(await api(successor, 'notifications', 200)).data
  assert.equal(received.length, 2)
  assert.equal(received.filter((n) => n.read_at !== null).length, 1)
  await page.getByRole('link', { name: 'Ver veículo' }).first().click()
  await expect(page).toHaveURL(webOrigin + '/workspace/' + vehiclePath)
  const [refs] =
    await sql`select count(distinct provider_ref)::int as accepted from sgi.fleet_delivery_attempts where org_id=${org} and result='accepted' and recipient_id=${next.account}`
  assert.equal(refs?.accepted, 2)
  console.log(
    'RN10 local passou: criação com replay e transferência B→A, quatro obrigações sem tentativas durante a vacância, troca antes do envio, duas referências do Mailpit, duas mensagens ao titular atual, zero ao anterior e marcação individual no workspace.',
  )
} catch (error) {
  const code =
    error instanceof assert.AssertionError &&
    typeof error.actual === 'number' &&
    typeof error.expected === 'number'
      ? ' (esperado ' + error.expected + ', recebido ' + error.actual + ')'
      : ''
  console.error('Ensaio local RN10 interrompido em ' + stage + code)
  process.exitCode = 1
} finally {
  for (const ctx of sessions.keys()) {
    try {
      await api(ctx, 'auth/logout', 200, 'POST', {})
    } catch {
      process.exitCode = 1
    }
  }
  await browser.close()
  web.kill()
  deno.kill()
  await sql`update sgi.companies set status='suspended',generation=generation+1 where id=${org} and status='active'`
  await sql.end()
}
