import { checkWorkspaceLogout } from './workspace-history.ts'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { chromium, type Page } from '@playwright/test'
import { localStack } from './auth-local.ts'
import { checkPlatformVisual } from './platform-visual.ts'
import { checkPlatformModules } from './platform-modules-check.ts'

const origin = z
  .url({ protocol: /^http$/, hostname: /^127\.0\.0\.1$/ })
  .refine((url) => new URL(url).origin === url)
  .parse(process.env.SGI_APP_ORIGIN ?? 'http://127.0.0.1:3107')
const edge = parseEnv(readFileSync('.env.auth-edge.local', 'utf8'))
const recipients = z
  .array(z.email().endsWith('@sgi.example'))
  .min(4)
  .parse(edge.SGI_ALLOWED_RECIPIENTS?.split(','))
const [member, admin, platform, missing] = z
  .tuple([z.email(), z.email(), z.email(), z.email()])
  .parse(recipients.slice(0, 4))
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
  async function call(
    path: string,
    data?: object,
    headers: Record<string, string> = {},
    method = data ? 'POST' : 'GET',
  ) {
    const r = await fetch(origin + '/api/v1/' + (platformScope ? 'platform/' : '') + path, {
      method,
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
async function until<T>(read: () => Promise<T | undefined>, label: string, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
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
  visual = false,
) {
  await page.goto(origin + '/' + flow)
  await page.getByLabel('Código da empresa').fill(company)
  await page
    .getByLabel(flow === 'activate' ? 'E-mail cadastrado' : 'E-mail', { exact: true })
    .fill(address)
  if (visual) await visualCheck(page, 'ativar-acesso')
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
  if (visual) {
    await page.getByLabel('Código de 6 dígitos').waitFor()
    await visualCheck(page, 'ativacao-codigo')
  }
  await page.getByLabel('Código de 6 dígitos').fill(digits)
  await page.getByRole('button', { name: 'Confirmar código' }).click()
  await page.getByLabel('Nova senha').waitFor()
  if (visual) await visualCheck(page, 'ativacao-senha')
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
  if (visual) await visualCheck(page, 'acesso-ativado')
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
  phase = 'formulário de login da empresa'
  await page.goto(origin + '/login')
  await page.getByLabel('Código da empresa').fill(company.code)
  await page.getByLabel('E-mail', { exact: true }).fill(address)
  await page.getByLabel('Senha', { exact: true }).fill(password)
  const me = () => page.waitForResponse((r) => r.url() === origin + '/api/v1/me')
  async function workspace(response: Awaited<ReturnType<typeof me>>) {
    assert.equal(response.status(), 200, 'Primeira validação protegida')
    phase = 'conteúdo autenticado do membro'
    await page.getByRole('heading', { name: 'Minha área' }).waitFor()
    // A resposta observada na troca de documento pode ser abandonada pelo Chromium.
    // Confirmar o conteúdo servido ao navegador e a sessão usando o mesmo cookie HttpOnly.
    const live = await page.request.get(origin + '/api/v1/me', { timeout: 10000 })
    assert.equal(live.status(), 200)
    const view = z
      .object({ org_id: z.uuid(), company_name: z.string(), context: z.uuid() })
      .parse(await live.json())
    assert.equal(view.org_id, company.id)
    assert.equal(view.company_name, company.name)
    await page.locator('header').getByText(company.name, { exact: true }).waitFor()
    await page.getByRole('heading', { name: 'Sessão ativa' }).waitFor()
    assert.equal(new URL(page.url()).pathname, '/workspace')
    return view.context
  }
  phase = 'primeira validação de sessão após o login'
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
  phase = 'reload e leitura simultânea da sessão'
  const [afterReload, concurrent] = await Promise.all([
    me(),
    page.request.get(origin + '/api/v1/me', { headers: { 'x-sgi-context': context } }),
    page.reload({ waitUntil: 'domcontentloaded' }),
  ])
  assert.equal(concurrent.status(), 200, 'Leitura concorrente durante o reload')
  assert.equal(z.object({ context: z.uuid() }).parse(await concurrent.json()).context, context)
  assert.equal(await workspace(afterReload), context, 'Mesmo contexto após recarregar')
  phase = 'sessão nas larguras intermediárias'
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
  phase = 'logout, aba irmã e histórico'
  await checkWorkspaceLogout(page, origin, company.name, undefined, (step) => {
    phase = step
  })
  await assertGuest(page)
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
  const status = async (action: string) => {
    const path = 'companies/' + a.id
    const detail = await global.call(path, undefined, { 'x-sgi-context': globalScope })
    const { revision } = z.object({ revision: z.number() }).parse(detail.data.data)
    return global.call(
      path + '/' + action,
      { revision },
      { 'x-sgi-context': globalScope, 'Idempotency-Key': randomUUID() },
    )
  }
  const started = Date.now()
  assert.equal((await status('suspensions')).status, 200)
  await page.waitForURL('**/session-ended?reason=suspended', { timeout: 5000 })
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
async function runRevocations(firstTab: Page) {
  const [globalBox, adminBox] = z.tuple([z.email(), z.email()]).parse(recipients.slice(4, 6))
  const global = client(true)
  const internal = client()
  const a = await tenant()
  const b = await tenant()
  const scope = z.object({ context: z.uuid(), org_id: z.uuid() })
  const groupPath = '/workspace/catalogs/projects'
  const sample = { code: 'A29', label: 'Projeto interno A29', is_internal: true }
  const authHeaders = (context: string) => ({
    Origin: origin,
    'x-sgi-context': context,
    'Idempotency-Key': randomUUID(),
  })
  async function actor(company: typeof a, administrative = false) {
    const email = administrative ? adminBox : 'a29-' + randomUUID() + '@sgi.example'
    const pass = password()
    const subject = await user(email, pass)
    const account = randomUUID()
    const group = randomUUID()
    const employee = await company.employee()
    await sql.begin(async (tx) => {
      await tx`insert into sgi.accounts (id,org_id,employee_id,subject,state,verified_at)
        values(${account},${company.id},${employee},${subject},'active',now())`
      if (administrative) {
        await tx`insert into sgi.authority_assignments values (${company.id},${account},'company_admin')`
      } else {
        await tx`insert into sgi.groups(id,org_id,name) values (${group},${company.id},'Equipe A29')`
        await tx`insert into sgi.grants(org_id,group_id,permission_code,scope)
          values (${company.id},${group},'project.manage','org')`
        await tx`insert into sgi.memberships(org_id,group_id,account_id)
          values (${company.id},${group},${account})`
      }
    })
    return { email, pass, account, group, company }
  }
  async function enter(page: Page, who: Awaited<ReturnType<typeof actor>>) {
    const signed = await page.request.post(origin + '/api/v1/auth/login', {
      headers: { Origin: origin },
      data: { company_code: who.company.code, email: who.email, password: who.pass },
    })
    assert.equal(signed.status(), 200)
    const me = await page.request.get(origin + '/api/v1/me')
    const view = scope.parse(await me.json())
    assert.equal(view.org_id, who.company.id)
    await page.goto(origin + groupPath, { waitUntil: 'domcontentloaded' })
    await page.getByRole('heading', { name: 'Projetos da empresa' }).waitFor()
    return view.context
  }
  phase = 'plataforma e Admin do ensaio A29 com OTP no Mailpit'
  const globalPass = password()
  const platformId = await user(globalBox, globalPass)
  await sql`insert into sgi.platform_principals(subject) values(${platformId})`
  const second = await browser.newPage()
  const other = await browser.newPage()
  try {
    const adminA = await actor(a, true)
    const memberA = await actor(a)
    const memberB = await actor(b)
    for (const [caller, address, credentials] of [
      [global, globalBox, { email: globalBox, password: globalPass }],
      [
        internal,
        adminA.email,
        { email: adminA.email, password: adminA.pass, company_code: a.code },
      ],
    ] as const) {
      const opened = await caller.call('auth/login', credentials)
      assert.equal(opened.status, 202)
      assert.equal((await verified(caller, opened.data.challenge_id, address)).kind, 'session')
    }
    const platformContext = z.uuid().parse((await global.call('me')).data.context)
    const adminContext = scope.parse((await internal.call('me')).data).context
    phase = 'três sessões operacionais com direitos conferidos'
    const a1 = await enter(firstTab, memberA)
    const a2 = await enter(second, memberA)
    const b1 = await enter(other, memberB)
    assert.notEqual(a1, a2)
    phase = 'remoção da última fonte de acesso sem logout'
    const group = 'groups/' + memberA.group
    const detail = await internal.call(group, undefined, authHeaders(adminContext))
    const revision = z.object({ revision: z.number() }).parse(detail.data.data).revision
    const removed = await internal.call(
      group + '/members/' + memberA.account,
      { revision },
      authHeaders(adminContext),
      'DELETE',
    )
    assert.equal(removed.status, 200)
    const removedAt = performance.now()
    const lost = await Promise.all(
      [firstTab, second].map(async (page) => {
        await page.getByRole('heading', { name: 'Acesso indisponível' }).waitFor({ timeout: 10000 })
        assert.equal(await page.getByRole('heading', { name: 'Projetos da empresa' }).count(), 0)
        return Math.round(performance.now() - removedAt)
      }),
    )
    for (const [page, context] of [
      [firstTab, a1],
      [second, a2],
    ] as const) {
      const me = await page.request.get(origin + '/api/v1/me')
      const live = scope
        .extend({ permissions: z.object({ actions: z.array(z.unknown()).length(0) }) })
        .parse(await me.json())
      assert.equal(live.context, context)
      assert.equal(
        (
          await page.request.get(origin + '/api/v1/projects', { headers: authHeaders(context) })
        ).status(),
        403,
      )
    }
    assert.equal(
      (await firstTab.goto(origin + groupPath, { waitUntil: 'domcontentloaded' }))?.status(),
      404,
    )
    await firstTab.goto(origin + '/workspace', { waitUntil: 'domcontentloaded' })
    await firstTab.getByRole('heading', { name: 'Sessão ativa' }).waitFor()
    console.log(
      'Última concessão retirada, mesma sessão e negações conferidas. Latência desde a resposta: ' +
        lost.join(' / ') +
        ' ms.',
    )
    phase = 'suspensão de A com duas sessões e B gravando'
    const company = 'companies/' + a.id
    const before = await global.call(company, undefined, authHeaders(platformContext))
    const companyRevision = z.object({ revision: z.number() }).parse(before.data.data).revision
    const suspended = await global.call(
      company + '/suspensions',
      { revision: companyRevision },
      authHeaders(platformContext),
    )
    assert.equal(suspended.status, 200)
    const suspendedAt = performance.now()
    const ended = await Promise.all(
      [firstTab, second].map(async (page) => {
        await page.waitForURL('**/session-ended?reason=suspended', {
          timeout: 10000,
          waitUntil: 'commit',
        })
        return Math.round(performance.now() - suspendedAt)
      }),
    )
    for (const [page, context] of [
      [firstTab, a1],
      [second, a2],
    ] as const) {
      assert.equal(await page.getByText(a.name, { exact: true }).count(), 0)
      const headers = authHeaders(context)
      assert.ok(
        [401, 403].includes(
          (await page.request.get(origin + '/api/v1/projects', { headers })).status(),
        ),
      )
      assert.ok(
        [401, 403].includes(
          (
            await page.request.post(origin + '/api/v1/projects', { headers, data: sample })
          ).status(),
        ),
      )
    }
    const refused = await client().call('auth/login', {
      company_code: a.code,
      email: memberA.email,
      password: memberA.pass,
    })
    assert.equal(refused.data.code, 'COMPANY_SUSPENDED')
    const written = await other.request.post(origin + '/api/v1/projects', {
      headers: authHeaders(b1),
      data: sample,
    })
    assert.equal(written.status(), 201)
    const { id } = z.object({ data: z.object({ id: z.uuid() }) }).parse(await written.json()).data
    assert.equal(
      (
        await other.request.get(origin + '/api/v1/projects/' + id, { headers: authHeaders(b1) })
      ).status(),
      200,
    )
    assert.equal(
      (
        await other.request.post(origin + '/api/v1/auth/logout', {
          headers: authHeaders(b1),
          data: {},
        })
      ).status(),
      200,
    )
    console.log(
      'A29 passou em A1/A2 com leitura, escrita e novo login negados e B gravando e lendo o projeto. Latência desde a resposta: ' +
        ended.join(' / ') +
        ' ms.',
    )
  } finally {
    await second.close()
    await other.close()
    await sql`update sgi.platform_principals set enabled=false where subject=${platformId}`
  }
}

async function runPlatform(globalPage: Page) {
  const [globalAddress, addressA, addressB] = z
    .tuple([z.email(), z.email(), z.email()])
    .parse(recipients.slice(4, 7))
  const globalPass = password()
  const globalId = await user(globalAddress, globalPass)
  await sql`insert into sgi.platform_principals(subject) values(${globalId})`
  async function enter(page: Page, address: string, pass: string, code?: string) {
    const prefix = code ? '' : 'platform/'
    await page.goto(origin + '/' + prefix + 'login')
    // Confirmar a hidratação do formulário antes de preencher as credenciais do ensaio.
    await page.getByRole('button', { name: code ? 'Entrar' : 'Continuar', exact: true }).click()
    await page.locator('input[aria-invalid="true"]').first().waitFor()
    if (code) await page.getByLabel('Código da empresa').fill(code)
    await page.getByLabel(code ? 'E-mail' : 'E-mail de acesso', { exact: true }).fill(address)
    await page.getByLabel('Senha', { exact: true }).fill(pass)
    // Um login da mesma caixa pode ter deixado um OTP anterior no Mailpit.
    const priorMail = await fetch(
      'http://127.0.0.1:55424/api/v1/search?query=' + encodeURIComponent('to:' + address),
    )
    const inbox = z
      .object({ messages: z.array(z.object({ ID: z.string() })) })
      .parse(await priorMail.json())
    for (const letter of inbox.messages) seen.add(letter.ID)
    const [opened] = await Promise.all([
      page.waitForResponse((r) => r.url() === origin + '/api/v1/' + prefix + 'auth/login'),
      page.getByRole('button', { name: code ? 'Entrar' : 'Continuar', exact: true }).click(),
    ])
    assert.equal(opened.status(), 202)
    const id = z
      .object({ challenge_id: z.string().length(43) })
      .parse(await opened.json()).challenge_id
    const otp = await mail(address, seen)
    await until(async () => {
      const [r] =
        await sql`select state from sgi.auth_challenges where handle_digest=encode(sha256(convert_to(${id},'UTF8')),'hex')`
      return r?.state === 'ready' ? true : undefined
    }, 'Código administrativo ainda pendente')
    await page.getByLabel('Código de 6 dígitos').fill(otp)
    await page.getByRole('button', { name: 'Confirmar e entrar' }).click()
    await page.waitForURL(code ? '**/workspace' : '**/platform/companies')
    const me = await page.request.get(origin + '/api/v1/' + prefix + 'me')
    assert.equal(me.status(), 200)
    const scope = z
      .object({
        role: z.string(),
        org_id: z.uuid().nullable(),
        unit_id: z.uuid().nullable(),
        context: z.uuid(),
      })
      .parse(await me.json())
    assert.equal(scope.role, code ? 'admin' : 'platform')
    return scope
  }
  async function readInstructions(address: string, code: string) {
    return until(async () => {
      const r = await fetch(
        'http://127.0.0.1:55424/api/v1/search?query=' + encodeURIComponent('to:' + address),
      )
      const list = z
        .object({ messages: z.array(z.object({ ID: z.string(), Subject: z.string() })) })
        .parse(await r.json())
      const instruction = list.messages.find(
        (m) => m.Subject === 'SGI · Instruções de primeiro acesso',
      )
      if (!instruction) return
      const data = z
        .object({ Text: z.string() })
        .parse(
          await (await fetch('http://127.0.0.1:55424/api/v1/message/' + instruction.ID)).json(),
        )
      assert.ok(data.Text.includes(code) && data.Text.includes(origin + '/activate'))
      seen.add(instruction.ID)
      return true
    }, 'Instrução de F06 não chegou ao Mailpit')
  }
  async function configureCompany(address: string, visual: boolean) {
    const code = 'F06' + randomBytes(4).toString('hex').toUpperCase()
    let name = 'Empresa de ensaio ' + code
    await globalPage.goto(origin + '/platform/companies')
    const link = globalPage.getByRole('link', { name: 'Cadastrar empresa', exact: true })
    await link.waitFor()
    if (visual) await visualCheck(globalPage, 'empresas')
    await link.click()
    await globalPage.getByLabel('Nome', { exact: true }).fill(name)
    await globalPage.getByLabel('CNPJ', { exact: true }).fill('04.252.011/0001-10')
    await globalPage.getByLabel('Código de acesso', { exact: true }).fill(code)
    if (visual) await visualCheck(globalPage, 'nova-empresa')
    await globalPage.getByRole('button', { name: 'Salvar cadastro' }).click()
    await globalPage.getByRole('heading', { name: 'Empresa salva' }).waitFor()
    if (visual) await visualCheck(globalPage, 'empresa-salva')
    await globalPage.getByRole('link', { name: 'Voltar à empresa', exact: true }).click()
    if (visual) {
      const field = globalPage.getByLabel('Nome', { exact: true })
      await field.waitFor()
      await visualCheck(globalPage, 'detalhe-empresa')
      name += ' Ltda.'
      await field.fill(name)
      await visualCheck(globalPage, 'editar-empresa')
      await globalPage.getByRole('button', { name: 'Salvar cadastro' }).click()
      await globalPage.getByRole('heading', { name: 'Empresa salva' }).waitFor()
      await globalPage.getByRole('link', { name: 'Voltar à empresa', exact: true }).click()
      await globalPage.getByRole('heading', { name, exact: true }).waitFor()
    }
    await globalPage.getByRole('link', { name: 'Configurar primeiro acesso' }).click()
    await globalPage.getByLabel('Nome da matriz').fill('Matriz de ensaio')
    await globalPage.getByRole('combobox').fill('Santos')
    await globalPage.getByRole('option', { name: /^Santos \/ SP/ }).click()
    await globalPage.getByLabel('Primeiro colaborador').fill('Pessoa de ensaio')
    await globalPage.getByLabel('E-mail de acesso').fill(address)
    if (visual) await visualCheck(globalPage, 'configurar-primeiro-acesso')
    await globalPage.getByRole('button', { name: 'Criar e enviar ativação' }).click()
    await globalPage
      .getByText('Convite aceito pelo provedor', { exact: true })
      .waitFor({ timeout: 75000 })
    if (visual) await visualCheck(globalPage, 'configuracao-concluida')
    await readInstructions(address, code)
    const id = z.uuid().parse(new URL(globalPage.url()).pathname.split('/')[3])
    const records =
      await sql`select p.headquarters_id,p.account_id,count(*) over() as total from sgi.provisioning p
        join sgi.authority_assignments aa on aa.org_id=p.org_id and aa.account_id=p.account_id
        where p.org_id=${id} and p.state='complete'`
    assert.equal(Number(records[0]?.total), 1)
    return { code, id, name, unit: z.uuid().parse(records[0]?.headquarters_id), pass: password() }
  }
  phase = 'login global por senha e OTP'
  const platformScope = await enter(globalPage, globalAddress, globalPass)
  phase = 'contratação de módulos e impedimentos da SPEC 04'
  await checkPlatformModules(globalPage, origin, platformScope.context)
  if (process.argv.includes('--modules')) return
  phase = 'cadastro global e configuração inicial de A e B'
  const a = await configureCompany(addressA, true),
    b = await configureCompany(addressB, false)
  const firstContext = await browser.newContext()
  const one = await firstContext.newPage(),
    two = await browser.newPage(),
    other = await browser.newPage()
  phase = 'ativação dos dois primeiros Admins pelo titular'
  await Promise.all([
    passwordInBrowser(one, 'activate', a.code, addressA, a.pass, true),
    passwordInBrowser(other, 'activate', b.code, addressB, b.pass),
  ])
  await delay(61000)
  phase = 'login de Admin no workspace de A e B'
  const [scopeA, scopeB] = await Promise.all([
    enter(one, addressA, a.pass, a.code),
    enter(other, addressB, b.pass, b.code),
  ])
  assert.deepEqual(
    [scopeA.org_id, scopeA.unit_id, scopeB.org_id, scopeB.unit_id],
    [a.id, a.unit, b.id, b.unit],
  )
  // Exercita as duas entregas do recurso compartilhado, inclusive o caminho até a caixa de entrada.
  phase = 'medição controlada, painel e alertas'
  const measurement = await sql`select clock_timestamp() as measured_at`
  for (const [i, n] of [699, 700, 850, 950].entries()) {
    const data = [
      { org_id: a.id, category: 'vehicle_documents', total_bytes: n - 460, file_count: 18 },
      { org_id: a.id, category: 'maintenance_evidence', total_bytes: 116, file_count: 42 },
      { org_id: a.id, category: 'materials_protocols', total_bytes: 28, file_count: 14 },
      { org_id: a.id, category: 'reports', total_bytes: 16, file_count: 16 },
      { org_id: b.id, category: 'reports', total_bytes: 300, file_count: 1 },
    ]
    await sql`select sgi.record_storage_usage(${new Date(new Date(measurement[0]!.measured_at).getTime() + i)}::timestamptz,${n},1000,${sql.json(data)}::jsonb)`
    const response = await globalPage.request.get(
      origin + '/api/v1/platform/companies/' + a.id + '/storage-usage',
      { headers: { 'x-sgi-context': platformScope.context } },
    )
    assert.equal(response.status(), 200)
    const usage = z
      .object({ data: z.object({ total_bytes: z.string(), level: z.string() }) })
      .parse(await response.json()).data
    assert.deepEqual(
      [usage.total_bytes, usage.level],
      [String(n - 300), ['normal', 'info', 'warning', 'critical'][i]],
    )
    if (n === 699 || n === 950) {
      await globalPage.goto(origin + '/platform/companies/' + a.id + '/storage-usage')
      await globalPage.getByText(n === 699 ? 'Sem alertas' : /Crítico/, { exact: true }).waitFor()
      await visualCheck(globalPage, n === 699 ? 'consumo' : 'consumo-critico')
    }
  }
  await until(
    async () => {
      const r = await fetch(
        'http://127.0.0.1:55424/api/v1/search?query=' + encodeURIComponent('to:' + globalAddress),
      )
      const list = z
        .object({ messages: z.array(z.object({ Subject: z.string() })) })
        .parse(await r.json())
      return ['Atenção', 'Crítico'].every((level) =>
        list.messages.some(
          (m) => m.Subject === 'SGI · ' + level + ' no armazenamento compartilhado',
        ),
      )
        ? true
        : undefined
    },
    'Alertas não chegaram ao Mailpit',
    180000,
  )
  await delay(61000)
  phase = 'duas sessões de A e uma de B durante suspensão'
  assert.equal((await enter(two, addressA, a.pass, a.code)).org_id, a.id)
  async function change(suspend: boolean) {
    await globalPage.goto(origin + '/platform/companies/' + a.id)
    await globalPage
      .getByRole('link', { name: suspend ? 'Suspender empresa' : 'Reativar empresa' })
      .click()
    const confirm = globalPage.getByRole('button', {
      name: suspend ? 'Confirmar suspensão' : 'Confirmar reativação',
    })
    await confirm.waitFor()
    await visualCheck(globalPage, suspend ? 'suspender-empresa' : 'reativar-empresa')
    await confirm.click()
    await globalPage
      .getByRole('heading', { name: suspend ? 'Empresa suspensa' : 'Empresa reativada' })
      .waitFor()
    await visualCheck(globalPage, suspend ? 'empresa-suspensa' : 'empresa-reativada')
  }
  await change(true)
  await Promise.all([one, two].map((p) => p.waitForURL('**/session-ended?reason=suspended')))
  assert.equal((await other.request.get(origin + '/api/v1/me')).status(), 200)
  assert.equal(
    (
      await other.request.post(origin + '/api/v1/me/activity', {
        data: {},
        headers: { Origin: origin, 'x-sgi-context': scopeB.context },
      })
    ).status(),
    200,
  )
  const bHeaders = { Origin: origin, 'x-sgi-context': scopeB.context }
  const departments = await other.request.get(
    origin + '/api/v1/selectors/departments?q=Administrativo',
    { headers: bHeaders },
  )
  assert.equal(departments.status(), 200)
  const sector = z
    .object({ data: z.array(z.object({ id: z.uuid(), name: z.string() })) })
    .parse(await departments.json())
    .data.find((d) => d.name === 'Administrativo')
  assert.ok(sector, 'Setor inicial da empresa B')
  const auxiliary = await other.request.post(origin + '/api/v1/employees', {
    headers: { ...bHeaders, 'Idempotency-Key': randomUUID() },
    data: { full_name: 'Auxiliar de ensaio A29', unit_id: b.unit, department_id: sector.id },
  })
  assert.equal(auxiliary.status(), 201)
  const extraEmployee = z.object({ data: z.object({ id: z.uuid() }) }).parse(await auxiliary.json())
    .data.id
  const writeB = await other.request.post(origin + '/api/v1/accounts', {
    headers: { ...bHeaders, 'Idempotency-Key': randomUUID() },
    data: { employee_id: extraEmployee, email: addressA },
  })
  assert.equal(writeB.status(), 202)
  await until(async () => {
    const [row] =
      await sql`select id from sgi.accounts where org_id=${b.id} and employee_id=${extraEmployee} and state='pending'`
    return row ? true : undefined
  }, 'O Admin de B não concluiu a gravação durante a suspensão de A')
  const denied = await client().call('auth/login', {
    company_code: a.code,
    email: addressA,
    password: a.pass,
  })
  assert.equal(denied.data.code, 'COMPANY_SUSPENDED')
  await change(false)
  for (const p of [one, two])
    assert.equal((await p.request.get(origin + '/api/v1/me')).status(), 401)
  await delay(61000)
  assert.equal((await enter(one, addressA, a.pass, a.code)).unit_id, a.unit)
  assert.equal((await other.request.get(origin + '/api/v1/me')).status(), 200)
  console.log(
    'F06 aprovado no emulador: empresas A e B, configuração, instruções no Mailpit, ativação, OTP, workspace, capacidade, suspensão e reativação.',
  )
}

async function visualCheck(page: Page, screen: string) {
  try {
    await checkPlatformVisual(page, screen)
  } catch (error) {
    if (error instanceof Error) {
      console.error(
        'Verificação visual de ' +
          screen +
          ': ' +
          error.message.split('Call log:')[0]?.slice(0, 450),
      )
    }
    throw error
  }
}
const browser = await chromium.launch({
  args: process.platform === 'darwin' ? ['--in-process-gpu'] : [],
})
const browserContext = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: process.argv.includes('--platform') || process.argv.includes('--modules'),
  reducedMotion: 'reduce',
})
const page = await browserContext.newPage()
page.setDefaultTimeout(15000)
const checks: string[] = []
const progress = process.env.SGI_TRACE_STAGES
  ? setInterval(() => console.log('Etapa do ensaio: ' + phase), 5000)
  : undefined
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
  if (process.argv.includes('--platform') || process.argv.includes('--modules'))
    await runPlatform(page)
  else if (process.argv.includes('--a29')) await runRevocations(page)
  else if (process.argv.includes('--prepared')) await runPrepared(page)
  else if (process.argv.includes('--workspace')) await runWorkspace(page)
  else await run(page)
} catch (e) {
  const source =
    e instanceof Error
      ? e.stack?.match(
          /(?:platform-modules-check|platform-visual|workspace-history|check-auth-local)\.ts:\d+:\d+/,
        )?.[0]
      : undefined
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
  clearInterval(progress)
  await browser.close()
  await sql.end()
}
