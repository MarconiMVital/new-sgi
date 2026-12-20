import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { chromium, type Page } from '@playwright/test'
import { localStack } from './auth-local.ts'

const origin = z
  .url({ protocol: /^http$/, hostname: /^127\.0\.0\.1$/ })
  .refine((url) => new URL(url).origin === url)
  .parse(process.env.SGI_APP_ORIGIN ?? 'http://127.0.0.1:3107')
const edge = parseEnv(readFileSync('.env.auth-edge.local', 'utf8'))
const recipients = z
  .array(z.email().endsWith('@sgi.example'))
  .length(4)
  .parse(edge.SGI_ALLOWED_RECIPIENTS?.split(','))
const [member, admin, platform, missing] = recipients as [string, string, string, string]
const stack = localStack(),
  sql = stack.sql
const idp = createClient(stack.api, stack.admin, {
  auth: { persistSession: false, autoRefreshToken: false },
}).auth.admin
const password = () => randomBytes(18).toString('hex') + 'a1'
let phase = 'preparação'

function client(platformScope = false) {
  const jar = new Map<string, string>()
  async function call(path: string, data?: object, headers: Record<string, string> = {}) {
    const r = await fetch(origin + '/api/v1/' + (platformScope ? 'platform/' : '') + path, {
      method: data ? 'POST' : 'GET',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        Origin: origin,
        Cookie: Array.from(jar, ([k, v]) => k + '=' + v).join('; '),
        ...headers,
      },
      body: data ? JSON.stringify(data) : undefined,
    })
    assert.match(r.headers.get('cache-control') ?? '', /no-store/, 'Cache do contrato')
    for (const line of r.headers.getSetCookie()) {
      const token = line.split(';')[0]!,
        split = token.indexOf('=')
      assert.match(line, /httponly/i)
      assert.match(line, /secure/i)
      jar.set(token.slice(0, split), token.slice(split + 1))
    }
    return { status: r.status, data: z.record(z.string(), z.unknown()).parse(await r.json()) }
  }
  return { call }
}
async function until<T>(read: () => Promise<T | undefined>, label: string) {
  for (let i = 0; i < 60; i++) {
    const value = await read()
    if (value !== undefined) return value
    await delay(500)
  }
  throw new Error(label)
}
async function mail(address: string, excluded: Set<string>) {
  return until(async () => {
    const r = await fetch(
      'http://127.0.0.1:55424/api/v1/search?query=' + encodeURIComponent('to:' + address),
    )
    const list = z.object({ messages: z.array(z.object({ ID: z.string() })) }).parse(await r.json())
    const latest = list.messages.find((m) => !excluded.has(m.ID))
    if (!latest) return
    const detail = await (await fetch('http://127.0.0.1:55424/api/v1/message/' + latest.ID)).json()
    const m = z.object({ Text: z.string(), HTML: z.string() }).parse(detail)
    const digits = /\b\d{6}\b/.exec(m.Text + ' ' + m.HTML)?.[0]
    assert.ok(digits, 'Formato de seis dígitos')
    excluded.add(latest.ID)
    return digits
  }, 'A mensagem local não chegou')
}
async function user(address: string, pass: string) {
  const { data, error } = await idp.createUser({
    email: address,
    password: pass,
    email_confirm: true,
  })
  if (error || !data.user) throw new Error('Use novas caixas sintéticas com npm run auth:local.')
  await sql`insert into sgi.identities(subject) values(${data.user.id})`
  return data.user.id
}
async function tenant() {
  const code = 'SGI' + randomBytes(3).toString('hex').toUpperCase()
  const [c] =
    await sql`insert into sgi.companies(company_code,name) values(${code},'Empresa sintética') returning id`
  const [u] = await sql`insert into sgi.units(org_id,name) values(${c!.id},'Matriz') returning id`
  async function employee() {
    const [e] =
      await sql`insert into sgi.employees(org_id,unit_id,name) values(${c!.id},${u!.id},'Pessoa sintética') returning id`
    return z.uuid().parse(e!.id)
  }
  return { code, id: z.uuid().parse(c!.id), employee }
}
type Browser = ReturnType<typeof client>
const seen = new Set<string>()
async function verified(browser: Browser, handle: unknown, address: string) {
  const id = z.string().length(43).parse(handle),
    otp = await mail(address, seen)
  await until(async () => {
    const [r] =
      await sql`select state from sgi.auth_challenges where handle_digest=encode(sha256(convert_to(${id},'UTF8')),'hex')`
    return r?.state === 'ready' ? true : undefined
  }, 'Worker não confirmou o envio')
  const response = await browser.call('auth/challenges/' + id + '/verify', { code: otp })
  assert.equal(response.status, 200, 'Verificação do código')
  return response.data
}
async function passwordInBrowser(
  page: Page,
  flow: 'activate' | 'recover',
  company: string,
  address: string,
  pass: string,
) {
  const start = page.waitForResponse((r) => r.url() === origin + '/api/v1/auth/challenges')
  await page.goto(origin + '/' + flow)
  await page.getByLabel('Código da empresa').fill(company)
  await page
    .getByLabel(flow === 'activate' ? 'E-mail cadastrado' : 'E-mail', { exact: true })
    .fill(address)
  await page.getByRole('button', { name: 'Enviar código' }).click()
  const result = await start
  assert.equal(result.status(), 202)
  const { challenge_id: id } = z
    .object({ challenge_id: z.string().length(43) })
    .parse(await result.json())
  const digits = await mail(address, seen)
  await until(async () => {
    const [r] =
      await sql`select state from sgi.auth_challenges where handle_digest=encode(sha256(convert_to(${id},'UTF8')),'hex')`
    return r?.state === 'ready' ? true : undefined
  }, 'Envio não confirmado')
  await page.getByLabel('Código de 6 dígitos').fill(digits)
  await page.getByRole('button', { name: 'Confirmar código' }).click()
  await page.getByLabel('Nova senha').waitFor()
  const other = await page.request.post(origin + '/api/v1/auth/password', {
    headers: { Origin: origin, 'x-sgi-attempt': randomBytes(32).toString('base64url') },
    data: { password: pass, confirmation: pass },
  })
  assert.equal(other.status(), 422)
  await page.getByLabel('Nova senha').fill(pass)
  await page.getByLabel('Confirme a senha').fill(pass)
  await page.getByRole('button', { name: 'Salvar senha' }).click()
  await page
    .getByRole('heading', {
      name: flow === 'activate' ? 'Seu acesso está pronto' : 'Senha atualizada',
    })
    .waitFor()
  const replay = await page.request.post(origin + '/api/v1/auth/password', {
    headers: { Origin: origin, 'x-sgi-attempt': id },
    data: { password: pass, confirmation: pass },
  })
  assert.equal(replay.status(), 422)
  return Object.keys(await result.json())
}
async function loginInBrowser(page: Page, company: string, address: string, password: string) {
  await page.goto(origin + '/login')
  await page.getByLabel('Código da empresa').fill(company)
  await page.getByLabel('E-mail', { exact: true }).fill(address)
  await page.getByLabel('Senha', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await page.waitForURL('**/workspace')
  await page.getByRole('heading', { name: 'Minha área' }).waitFor()
  const operational = (await page.context().cookies(origin)).filter((c) => c.name === 'sgi_session')
  assert.ok(operational.length === 1 && operational[0]?.httpOnly && operational[0].secure)
}
async function run(page: Page) {
  const a = await tenant(),
    b = await tenant(),
    adminPass = password(),
    platformPass = password(),
    first = password(),
    second = password()
  const adminID = await user(admin, adminPass),
    globalID = await user(platform, platformPass)
  await sql`insert into sgi.platform_principals(subject) values(${globalID})`
  const adminEmployee = await a.employee()
  const [ac] =
    await sql`insert into sgi.accounts(org_id,employee_id,subject,state,verified_at) values(${a.id},${adminEmployee},${adminID},'active',now()) returning id`
  await sql`insert into sgi.authority_assignments values(${a.id},${ac!.id},'company_admin')`
  const internal = client(),
    global = client(true),
    one = client(),
    two = client(),
    setup = client()
  const login = (c: Browser, company: string, email: string, password: string) =>
    c.call('auth/login', { company_code: company, email, password })
  phase = 'senha e OTP da administração'
  const pending = await login(internal, a.code, admin, adminPass)
  assert.equal(pending.status, 202)
  assert.equal((await internal.call('me')).status, 401)
  assert.equal((await verified(internal, pending.data.challenge_id, admin)).kind, 'session')
  const adminScope = z.uuid().parse((await internal.call('me')).data.context)
  phase = 'provisionamento de conta sem senha'
  const employee = await a.employee()
  assert.equal(
    (
      await internal.call(
        'accounts',
        { employee_id: employee, email: member },
        { 'x-sgi-context': adminScope },
      )
    ).status,
    202,
  )
  const subject = await until(async () => {
    const [r] =
      await sql`select subject from sgi.accounts where employee_id=${employee} and state='pending'`
    return r ? z.uuid().parse(r.subject) : undefined
  }, 'Provisionamento não concluiu')
  phase = 'ativação de identidade nova'
  const start = (company: string, email: string, purpose: string) =>
    setup.call('auth/challenges', { company_code: company, email, purpose })
  const unknown = await start(a.code, missing, 'activate')
  assert.equal(unknown.status, 202)
  // A caixa antes desconhecida passa a ter um vínculo pendente para o ensaio manual.
  const manualEmployee = await a.employee()
  assert.equal(
    (
      await internal.call(
        'accounts',
        { employee_id: manualEmployee, email: missing },
        { 'x-sgi-context': adminScope },
      )
    ).status,
    202,
  )
  await until(async () => {
    const [row] = await sql`select state from sgi.accounts where employee_id=${manualEmployee}`
    return row?.state === 'pending' ? true : undefined
  }, 'Conta manual pendente')
  const publicKeys = await passwordInBrowser(page, 'activate', a.code, member, first)
  assert.deepEqual(Object.keys(unknown.data).sort(), publicKeys.sort())
  await loginInBrowser(page, a.code, member, first)
  assert.equal((await login(one, a.code, member, first)).status, 200)
  const aScope = z.uuid().parse((await one.call('me')).data.context)
  phase = 'segundo vínculo da mesma identidade'
  const otherEmployee = await b.employee()
  await sql`insert into sgi.accounts(org_id,employee_id,subject) values(${b.id},${otherEmployee},${subject})`
  // Exercitar também o intervalo real do GoTrue para o mesmo endereço.
  await delay(61000)
  const link = await start(b.code, member, 'activate')
  if (link.status !== 202) throw new Error('Não foi possível pedir confirmação do vínculo')
  assert.equal((await verified(setup, link.data.challenge_id, member)).kind, 'linked')
  assert.equal((await login(two, b.code, member, first)).status, 200)
  phase = 'suspensão e reativação de A, com B em uso'
  const p = await global.call('auth/login', { email: platform, password: platformPass })
  assert.equal(p.status, 202)
  assert.equal((await global.call('me')).status, 401)
  assert.equal((await verified(global, p.data.challenge_id, platform)).kind, 'session')
  const globalScope = z.uuid().parse((await global.call('me')).data.context)
  const status = (s: string) =>
    global.call('companies/' + a.id + '/' + s, {}, { 'x-sgi-context': globalScope })
  const started = Date.now()
  assert.equal((await status('suspensions')).status, 200)
  await page.waitForURL('**/session-ended', { timeout: 2000 })
  console.log('A tela privada foi encerrada após a suspensão em ' + (Date.now() - started) + ' ms.')
  assert.equal((await one.call('auth/refresh', {}, { 'x-sgi-context': aScope })).status, 401)
  assert.equal((await two.call('me')).data.org_id, b.id)
  assert.equal((await status('reactivations')).status, 200)
  assert.equal((await one.call('me')).status, 401)
  assert.equal((await login(one, a.code, member, first)).status, 200)
  phase = 'logout isolado e recuperação global'
  const renewed = z.uuid().parse((await one.call('me')).data.context)
  assert.equal((await one.call('auth/logout', {}, { 'x-sgi-context': renewed })).status, 200)
  assert.equal((await two.call('me')).status, 200)
  assert.equal((await login(one, a.code, member, first)).status, 200)
  await delay(61000)
  await passwordInBrowser(page, 'recover', a.code, member, second)
  assert.equal((await one.call('me')).status, 401)
  assert.equal((await two.call('me')).status, 401)
  assert.equal((await login(two, b.code, member, second)).status, 200)
  const denied = await two.call('auth/login', {
    company_code: b.code,
    email: member,
    password: second,
    redirect_to: 'https://example.invalid',
  })
  assert.equal(denied.status, 400)
  assert.equal((await two.call('me/activity', {}, { 'x-sgi-context': randomUUID() })).status, 401)
  mkdirSync('artifacts/auth', { recursive: true })
  writeFileSync(
    'artifacts/auth/contas-locais.md',
    [
      '# Contas do emulador SGI',
      '',
      `Abra [Primeiro acesso](${origin}/activate), informe o código **` +
        a.code +
        '** e o e-mail **' +
        missing +
        '**. O vínculo está pendente. Escolha a senha após conferir o código no [Mailpit](http://127.0.0.1:55424).',
      '',
      `Para testar a senha compartilhada, abra [Recuperação de senha](${origin}/recover) com o código **` +
        b.code +
        '** e o e-mail **' +
        member +
        '**. Depois da recuperação, a nova senha permite entrar também em **' +
        a.code +
        '**.',
      '',
      'Estes endereços são sintéticos e pertencem apenas a esta rodada local.',
      '',
    ].join('\n'),
    { mode: 0o600 },
  )
  console.log(
    'Auth local aprovado com GoTrue, PostgreSQL, Cron, Edge e Mailpit. Ativação, segundo vínculo, OTPs administrativos, isolamento, suspensão, logout e recuperação global conferidos.',
  )
}
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await run(page)
} catch (e) {
  console.error(
    'Falha no ensaio local em ' + phase + '.',
    e instanceof assert.AssertionError && typeof e.actual === 'number'
      ? 'Resposta ' + e.actual + '; esperada ' + e.expected
      : e instanceof Error
        ? e.name
        : 'Verificação recusada',
  )
  process.exitCode = 1
} finally {
  await browser.close()
  await sql.end()
}
