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
const companyFixture = z.object({ id: z.uuid(), code: z.string(), name: z.string() })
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
  const name = 'Empresa ' + code
  const [c] =
    await sql`insert into sgi.companies(company_code,name) values(${code},${name}) returning id`
  const [u] = await sql`insert into sgi.units(org_id,name) values(${c!.id},'Matriz') returning id`
  async function employee() {
    const [e] =
      await sql`insert into sgi.employees(org_id,unit_id,name) values(${c!.id},${u!.id},'Pessoa sintética') returning id`
    return z.uuid().parse(e!.id)
  }
  return { code, name, id: z.uuid().parse(c!.id), employee }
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
  await page.goto(origin + '/' + flow)
  await page.getByLabel('Código da empresa').fill(company)
  await page
    .getByLabel(flow === 'activate' ? 'E-mail cadastrado' : 'E-mail', { exact: true })
    .fill(address)
  const [result] = await Promise.all([
    page.waitForResponse((r) => r.url() === origin + '/api/v1/auth/challenges'),
    page.getByRole('button', { name: 'Enviar código' }).click(),
  ])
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
  const invalidField =
    flow === 'activate' ? page.getByLabel('Nova senha') : page.getByLabel('Confirme a senha')
  await page.getByLabel('Nova senha').fill(flow === 'activate' ? pass.slice(0, 6) : pass)
  await page.getByLabel('Confirme a senha').fill(pass.slice(0, 6))
  await page.getByRole('button', { name: 'Salvar senha' }).click()
  assert.equal(await invalidField.getAttribute('aria-invalid'), 'true')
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
async function loginInBrowser(
  page: Page,
  company: z.infer<typeof companyFixture>,
  address: string,
  password: string,
) {
  await page.goto(origin + '/login')
  await page.getByLabel('Código da empresa').fill(company.code)
  await page.getByLabel('E-mail', { exact: true }).fill(address)
  await page.getByLabel('Senha', { exact: true }).fill(password)
  const me = () => page.waitForResponse((r) => r.url() === origin + '/api/v1/me')
  async function workspace(response: Awaited<ReturnType<typeof me>>) {
    assert.equal(response.status(), 200, 'Primeira validação protegida')
    const view = z
      .object({ org_id: z.uuid(), company_name: z.string(), context: z.uuid() })
      .parse(await response.json())
    assert.equal(view.org_id, company.id)
    assert.equal(view.company_name, company.name)
    assert.ok(
      (await response.request().headerValue('cookie'))
        ?.split('; ')
        .some((v) => v.startsWith('sgi_session=')),
      'Cookie interno na requisição protegida',
    )
    await page.getByRole('heading', { name: 'Minha área' }).waitFor()
    await page.locator('header').getByText(company.name, { exact: true }).waitFor()
    await page.getByRole('heading', { name: 'Sessão ativa' }).waitFor()
    assert.equal(new URL(page.url()).pathname, '/workspace')
    return view.context
  }
  const [login, first] = await Promise.all([
    page.waitForResponse((r) => r.url() === origin + '/api/v1/auth/login'),
    me(),
    page.getByRole('button', { name: 'Entrar', exact: true }).click(),
  ])
  assert.equal(login.status(), 200)
  const context = await workspace(first)
  const operational = (await page.context().cookies(origin)).filter((c) => c.name === 'sgi_session')
  const [cookie] = operational
  assert.ok(operational.length === 1 && cookie?.httpOnly && cookie.secure)
  assert.equal(cookie.path, '/')
  assert.equal(cookie.sameSite, 'Lax')
  const [afterReload, concurrent] = await Promise.all([
    me(),
    page.request.get(origin + '/api/v1/me', { headers: { 'x-sgi-context': context } }),
    page.reload({ waitUntil: 'domcontentloaded' }),
  ])
  assert.equal(concurrent.status(), 200, 'Leitura concorrente durante o reload')
  assert.equal(z.object({ context: z.uuid() }).parse(await concurrent.json()).context, context)
  assert.equal(await workspace(afterReload), context, 'Mesmo contexto após recarregar')
  for (const width of [390, 767, 768, 1024, 1199, 1200, 1360]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 })
    await page.getByRole('heading', { name: 'Sessão ativa' }).waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  }
}
async function assertGuest(page: Page) {
  assert.equal((await page.request.get(origin + '/api/v1/me')).status(), 401)
  await page.goto(origin + '/workspace')
  await page.waitForURL('**/login')
  assert.equal(await page.getByRole('heading', { name: 'Minha área' }).count(), 0)
}
async function logoutInBrowser(page: Page) {
  await page.getByRole('button', { name: 'Sair' }).click()
  await page.waitForURL('**/login')
  await assertGuest(page)
}
async function recoveredLogin(
  page: Page,
  company: z.infer<typeof companyFixture>,
  email: string,
  first: string,
  second: string,
) {
  const previous = await client().call('auth/login', {
    company_code: company.code,
    email,
    password: first,
  })
  assert.equal(previous.status, 401)
  assert.equal(previous.data.code, 'INVALID_CREDENTIALS')
  await loginInBrowser(page, company, email, second)
  await logoutInBrowser(page)
}
async function runPrepared(page: Page) {
  // A quarta caixa do emulador é provisionada para um primeiro acesso futuro por run().
  const rows = await sql`select c.id,c.company_code as code,c.name from sgi.accounts a
    join auth.users u on u.id=a.subject join sgi.companies c on c.id=a.org_id
    join sgi.identities i on i.subject=a.subject
    where u.email=${missing} and a.state='pending' and not i.password_established`
  const [company] = z.tuple([companyFixture]).parse(rows)
  const first = password(),
    second = password()
  await assertGuest(page)
  phase = 'ativação local com Mailpit'
  await passwordInBrowser(page, 'activate', company.code, missing, first)
  phase = 'workspace da empresa após ativação e reload'
  await loginInBrowser(page, company, missing, first)
  phase = 'indisponibilidade transitória e nova validação'
  const meUrl = origin + '/api/v1/me'
  await page.route(meUrl, (route) => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } }))
  await page.reload({ waitUntil: 'domcontentloaded' })
  const retry = page.getByRole('button', { name: 'Tentar novamente' })
  await retry.waitFor()
  assert.equal(await page.getByRole('heading', { name: 'Sessão ativa' }).count(), 0)
  await page.unroute(meUrl)
  await retry.click()
  await page.getByRole('heading', { name: 'Sessão ativa' }).waitFor()
  phase = 'recuperação local com Mailpit'
  // Respeitar o intervalo de envio do GoTrue na mesma caixa.
  await delay(61000)
  await passwordInBrowser(page, 'recover', company.code, missing, second)
  assert.equal((await page.request.get(meUrl)).status(), 401)
  phase = 'senha anterior recusada, novo workspace e logout'
  await recoveredLogin(page, company, missing, first, second)
  console.log(
    'Fixture pendente do Mailpit ativado. Workspace, reload, leituras concorrentes, falha transitória, recuperação e logout conferidos.',
  )
}
async function runWorkspace(page: Page) {
  phase = 'preparação de vínculo ativo no emulador'
  const email = 'workspace-' + randomUUID() + '@sgi.example',
    pass = password()
  const company = await tenant(),
    subject = await user(email, pass),
    employee = await company.employee()
  await sql`insert into sgi.accounts(org_id,employee_id,subject,state,verified_at)
    values(${company.id},${employee},${subject},'active',now())`
  phase = 'workspace do fixture ativo e logout'
  await assertGuest(page)
  await loginInBrowser(page, company, email, pass)
  await logoutInBrowser(page)
  phase = 'sessão do fixture expirada por inatividade'
  await loginInBrowser(page, company, email, pass)
  const response = await page.request.get(origin + '/api/v1/me')
  assert.equal(response.status(), 200)
  const { context } = z.object({ context: z.uuid() }).parse(await response.json())
  await sql`update sgi.sessions set activity_at=now()-interval '30 minutes' where id=${context} and org_id=${company.id}`
  await page.waitForURL('**/session-ended')
  await assertGuest(page)
  console.log(
    'Workspace do fixture descartável aprovado com concorrência, reload, logout e expiração.',
  )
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
  phase = 'workspace da empresa após ativação e reload'
  await loginInBrowser(page, a, member, first)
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
  phase = 'troca de senha e workspace após recuperação'
  await recoveredLogin(page, b, member, first, second)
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
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
page.setDefaultTimeout(15000)
const checks: string[] = []
page.on('response', (response) => {
  const path = new URL(response.url()).pathname
  if (
    ![
      '/api/v1/auth/login',
      '/workspace',
      '/api/v1/me',
      '/api/v1/auth/logout',
      '/session-ended',
      '/login',
    ].includes(path)
  )
    return
  checks.push(path + ' ' + response.status())
  if (checks.length > 10) checks.shift()
})
try {
  if (process.argv.includes('--prepared')) await runPrepared(page)
  else if (process.argv.includes('--workspace')) await runWorkspace(page)
  else await run(page)
} catch (e) {
  const source =
    e instanceof Error ? e.stack?.match(/check-auth-local\.ts:\d+:\d+/)?.[0] : undefined
  console.error(
    'Falha no ensaio local em ' + phase + '.',
    e instanceof assert.AssertionError && typeof e.actual === 'number'
      ? 'Resposta ' + e.actual + '; esperada ' + e.expected
      : e instanceof Error
        ? e.name
        : 'Verificação recusada',
    source ?? '',
    ['/login', '/workspace', '/session-ended'].find((p) => new URL(page.url()).pathname === p) ??
      '',
    checks.join(' → '),
  )
  process.exitCode = 1
} finally {
  await browser.close()
  await sql.end()
}
