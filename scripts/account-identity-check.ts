// Percurso real da SPEC 06. A preparação administrativa é exclusiva do emulador.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { chromium, type Browser as Chromium } from '@playwright/test'
import { authorizePreviewPage } from '../tests/e2e/preview-access.ts'
import { localStack } from './auth-local.ts'
import { pinAccountPreview, accountPreviewHost, accountPreviewHeaders } from './account-preview.ts'

const preview = process.argv.includes('--preview')
const stableOrigin = 'https://' + accountPreviewHost
const origin = preview
  ? stableOrigin
  : z
      .url({ protocol: /^http$/, hostname: /^127\.0\.0\.1$/ })
      .refine((s) => new URL(s).origin === s)
      .parse(process.env.SGI_APP_ORIGIN ?? 'http://127.0.0.1:3107')
const stack = preview ? null : localStack()
const emailAccount = z.strictObject({ email: z.email(), password: z.string().min(8) })
const fixtureSchema = z.strictObject({
  synthetic: z.literal(true),
  companyA: z.string().min(3),
  companyB: z.string().min(3),
  admin: emailAccount,
  shared: emailAccount,
  existing: emailAccount,
  fresh: emailAccount,
  account: z.uuid(),
  bUnit: z.uuid(),
  bDepartment: z.uuid(),
})
type Fixture = z.infer<typeof fixtureSchema>
const meSchema = z.object({
  context: z.uuid(),
  org_id: z.uuid(),
  role: z.enum(['admin', 'member']),
})
const detailSchema = z.object({
  id: z.uuid(),
  employee_id: z.uuid(),
  groups: z.array(z.object({ id: z.uuid(), name: z.string() })),
  email: z.email(),
  revision: z.number().int(),
  login_enabled: z.boolean(),
  missing_report_read: z.boolean(),
  state: z.string(),
})
const holderProof = z.strictObject({
  url: z.url().optional(),
  code: z.string().regex(/^\d{6}$/),
})
function confirmationHandle(address: string) {
  const url = new URL(address)
  if (
    url.origin !== origin ||
    url.pathname !== '/confirm-login-email' ||
    url.search ||
    url.username ||
    url.password
  )
    throw new Error('O e-mail indica uma origem ou página incorreta.')
  return z
    .string()
    .regex(/^[\w-]{43}$/)
    .parse(url.hash.slice(1))
}
const newPassword = () => randomBytes(24).toString('hex') + 'a1'
const results: string[] = []
let phase = 'configuração'
let pin: Awaited<ReturnType<typeof pinAccountPreview>> | undefined
async function stage(label: string) {
  phase = label
  await pin?.verify()
  console.log(label)
}
function done(label: string) {
  results.push(label)
}
function privateJSON(path: string): unknown {
  if ((statSync(path).mode & 0o077) !== 0)
    throw new Error('O arquivo privado exige permissão 0600.')
  return JSON.parse(readFileSync(path, 'utf8')) as unknown
}

async function fixtures(): Promise<Fixture> {
  if (!stack) {
    const fixture = fixtureSchema.parse(privateJSON('.env.sgi-dev.accounts-fixture.json'))
    assert.ok(fixture.companyA !== fixture.companyB, 'Empresas de teste distintas')
    assert.equal(
      new Set([
        fixture.admin.email,
        fixture.shared.email,
        fixture.existing.email,
        fixture.fresh.email,
      ]).size,
      4,
    )
    return fixture
  }
  const { sql } = stack
  const edge = parseEnv(readFileSync('.env.auth-edge.local', 'utf8'))
  const addresses = z
    .array(z.email().endsWith('@sgi.example'))
    .parse(edge.SGI_ALLOWED_RECIPIENTS?.split(','))
  const signature = ['account-admin-', 'account-holder-', 'account-existing-', 'account-new-']
  const roles = signature.map((role) => ({
    email: z.email().parse(addresses.find((e) => e.startsWith(role))),
    password: newPassword(),
  }))
  const [admin, shared, existing, fresh] = z
    .tuple([emailAccount, emailAccount, emailAccount, emailAccount])
    .parse(roles)
  const localCred = '.env.local.accounts-fixture.json'
  if (existsSync(localCred)) {
    const old = fixtureSchema.parse(privateJSON(localCred))
    if (old.fresh.email === fresh.email) return old
  }
  const idp = createClient(stack.api, stack.admin, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth.admin
  async function identity(person: z.infer<typeof emailAccount>) {
    const { data, error } = await idp.createUser({ ...person, email_confirm: true })
    if (error || !data.user)
      throw new Error('Gere novas caixas locais com auth:local -- --accounts.')
    await sql`insert into sgi.identities(subject) values(${data.user.id})`
    return data.user.id
  }
  const [adminSubject, sharedSubject, existingSubject] = await Promise.all([
    identity(admin),
    identity(shared),
    identity(existing),
  ])
  async function company() {
    const code = 'CTA' + randomBytes(3).toString('hex').toUpperCase()
    const [row] =
      await sql`insert into sgi.companies(company_code,name) values(${code},'Empresa sintética de contas') returning id`
    const id = z.uuid().parse(row?.id)
    await sql`select sgi.seed_company_catalogs(${id})`
    const [u] =
      await sql`insert into sgi.units(org_id,name,kind,city) values(${id},'Matriz','headquarters','3550308') returning id`
    const [d] = await sql`select id from sgi.departments where org_id=${id} and code='finance'`
    return { id, code, unit: z.uuid().parse(u?.id), department: z.uuid().parse(d?.id) }
  }
  const a = await company(),
    b = await company()
  async function account(org: typeof a, subject: string, name: string) {
    const [employee] =
      await sql`insert into sgi.employees(org_id,unit_id,department_id,name,corporate_email)
      values(${org.id},${org.unit},${org.department},${name},'destino-sintetico@sgi.example') returning id`
    const [row] = await sql`insert into sgi.accounts(org_id,employee_id,subject,state,verified_at)
      values(${org.id},${z.uuid().parse(employee?.id)},${subject},'active',now()) returning id`
    return z.uuid().parse(row?.id)
  }
  const adminId = await account(a, adminSubject, 'Admin de ensaio')
  await sql`insert into sgi.authority_assignments values(${a.id},${adminId},'company_admin')`
  const memberA = await account(a, sharedSubject, 'Titular A'),
    memberB = await account(b, sharedSubject, 'Titular B')
  await account(b, existingSubject, 'Titular de destino existente')
  for (const [ctx, member] of [
    [a, memberA],
    [b, memberB],
  ] as const) {
    const [g] =
      await sql`insert into sgi.groups(org_id,name) values(${ctx.id},'Equipe do ensaio') returning id`
    const group = z.uuid().parse(g?.id)
    await sql`insert into sgi.memberships(org_id,group_id,account_id) values(${ctx.id},${group},${member})`
    await sql`insert into sgi.grants(org_id,group_id,permission_code,scope) values(${ctx.id},${group},'employee.write','org')`
  }
  await sql`insert into sgi.activations(org_id,capability_id,enabled) select ${b.id},id,true from sgi.capabilities`
  await sql`insert into sgi.audit_events(org_id,actor_id,action,target_id,revision,command_key,changes)
    values(${a.id},${memberA},'fixture.created',${memberA},1,${randomUUID()},'{}')`
  const fixture = {
    synthetic: true as const,
    companyA: a.code,
    companyB: b.code,
    admin,
    shared,
    existing,
    fresh,
    account: memberA,
    bUnit: b.unit,
    bDepartment: b.department,
  }
  writeFileSync(localCred, JSON.stringify(fixture), { mode: 0o600 })
  return fixture
}

let chromiumApp: Chromium | undefined
function browser() {
  if (!chromiumApp) throw new Error('O Chromium não foi iniciado.')
  const context = chromiumApp.newContext({ serviceWorkers: 'block' })
  async function call(
    path: string,
    status: number,
    data?: object,
    headers: Record<string, string> = {},
  ) {
    const url = new URL('/api/v1/' + path, origin)
    const accessHeaders = preview ? accountPreviewHeaders(url, process.env) : {}
    const api = (await context).request
    const response = await api
      .fetch(url.href, {
        method: data ? 'POST' : 'GET',
        headers: { Origin: origin, ...headers, ...accessHeaders },
        data,
        maxRedirects: 0,
        timeout: 20000,
      })
      .catch(() => {
        // O log detalhado do Playwright pode conter cabeçalhos e o corpo da requisição.
        throw new Error('Transporte da API do ensaio indisponível.')
      })
    try {
      assert.equal(
        response.status(),
        status,
        `HTTP ${response.status()}, esperado ${status} em ${phase}`,
      )
      assert.match(response.headers()['cache-control'] ?? '', /no-store/)
      return z.record(z.string(), z.unknown()).parse(await response.json())
    } finally {
      await response.dispose()
    }
  }
  async function pageFor(path: string) {
    const page = await (await context).newPage()
    if (preview) await authorizePreviewPage(page, new URL(origin))
    else
      await page.route('**/*', (route) =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
      )
    await page.goto(origin + path)
    return page
  }
  async function workspace(path: '/workspace' | '/login') {
    const page = await pageFor('/workspace')
    try {
      await page.waitForURL(origin + path)
    } finally {
      await page.close()
    }
  }
  async function inspectChange(account: string, waiting: boolean) {
    const page = await pageFor('/workspace/accounts/' + account + '/change-email')
    const stage = waiting ? 'solicitacao' : 'alteracao'
    const folder = 'artifacts/accounts/' + (preview ? 'preview' : 'local')
    mkdirSync(folder, { recursive: true })
    try {
      const action = waiting
        ? page.getByRole('link', { name: 'Voltar às contas' })
        : page.getByRole('button', { name: 'Enviar verificação' })
      await action.waitFor()
      for (const width of [1360, 1200, 1199, 1024, 768, 767, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
        await action.scrollIntoViewIfNeeded()
        const size = await action.boundingBox()
        assert.ok(size && size.width >= 44 && size.height >= 44, 'Alvo de ação insuficiente')
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          'Página excede a viewport',
        )
        if (width === 390 || width === 1360)
          await page.screenshot({
            path: folder + '/' + stage + '-' + width + '.png',
            mask: [page.locator('input')],
            fullPage: true,
          })
      }
    } finally {
      await page.close()
    }
  }
  return { call, workspace, inspectChange }
}
type Browser = ReturnType<typeof browser>
const startedAt = Date.now()
const consumed = new Set<string>()
async function proof(email: string, step: string, link = false) {
  const deadline = Date.now() + (preview ? 560000 : 90000)
  if (preview)
    console.log(
      'Aguardando comprovante da caixa controlada em .env.sgi-dev.accounts-' + step + '.json',
    )
  while (Date.now() < deadline) {
    if (preview) {
      const path = '.env.sgi-dev.accounts-' + step + '.json'
      if (existsSync(path) && statSync(path).mtimeMs >= startedAt) {
        const value = holderProof.parse(privateJSON(path))
        if (link && !value.url) throw new Error('O comprovante exige a URL recebida pelo titular.')
        await pin?.verify()
        return { code: value.code, handle: value.url ? confirmationHandle(value.url) : undefined }
      }
    } else {
      const query = new URLSearchParams({ query: 'to:' + email })
      const index = await fetch('http://127.0.0.1:55424/api/v1/search?' + query)
      const list = z
        .object({ messages: z.array(z.object({ ID: z.string() })) })
        .parse(await index.json())
      for (const { ID } of list.messages) {
        if (consumed.has(ID)) continue
        const detail = await fetch(
          'http://127.0.0.1:55424/api/v1/message/' + encodeURIComponent(ID),
        )
        const { Text, HTML } = z
          .object({ Text: z.string(), HTML: z.string() })
          .parse(await detail.json())
        const message = Text + ' ' + HTML
        const address = /https?:\/\/[^\s<>"']+\/confirm-login-email#[\w-]{43}(?![\w-])/.exec(
          message,
        )?.[0]
        const handle = address ? confirmationHandle(address) : undefined
        const code = /\b\d{6}\b/.exec(message)?.[0]
        if (code && (!link || handle)) {
          consumed.add(ID)
          return { code, handle }
        }
      }
    }
    await wait(500)
  }
  throw new Error('A mensagem não chegou no prazo.')
}
async function login(
  who: Browser,
  company: string,
  credential: z.infer<typeof emailAccount>,
  admin = false,
) {
  const answer = await who.call('auth/login', admin ? 202 : 200, {
    company_code: company,
    ...credential,
  })
  if (admin) {
    const handle = z.string().length(43).parse(answer.challenge_id)
    const code = (await proof(credential.email, 'admin')).code
    const headers = { 'x-sgi-attempt': handle }
    for (const [path, body] of [
      ['auth/change-login/verify', { code }],
      ['auth/change-login/resend', {}],
    ] as const) {
      const refused = await who.call(path, 422, body, headers)
      assert.equal(refused.code, 'CHALLENGE_INVALID')
    }
    await who.call('auth/challenges/' + handle + '/verify', 200, { code })
  }
  return meSchema.parse(await who.call('me', 200))
}
async function run() {
  if (preview) {
    phase = 'Identidade do deployment no alias da develop'
    pin = await pinAccountPreview(process.env)
  }
  const f = await fixtures()
  chromiumApp = await chromium.launch()
  const manager = browser(),
    a = browser(),
    secondA = browser(),
    b = browser(),
    existingB = browser(),
    holder = browser()
  await stage('Autenticação do Admin e abertura das sessões independentes')
  const m = await login(manager, f.companyA, f.admin, true)
  const adminHeaders = { 'x-sgi-context': m.context }
  await login(a, f.companyA, f.shared)
  await login(secondA, f.companyA, f.shared)
  const bScope = await login(b, f.companyB, f.shared)
  await login(existingB, f.companyB, f.existing)
  const detail = async () =>
    detailSchema.parse(
      (await manager.call('accounts/' + f.account, 200, undefined, adminHeaders)).data,
    )
  async function confirmProviderAcceptance() {
    const deadline = Date.now() + 15000
    while (Date.now() < deadline) {
      const response = await manager.call(
        'accounts/' + f.account + '?view=management',
        200,
        undefined,
        adminHeaders,
      )
      const { identity_change } = z
        .object({ identity_change: z.object({ delivery: z.string().nullable() }) })
        .parse(response.data)
      if (identity_change.delivery === 'accepted') return
      await wait(1000)
    }
    throw new Error('O aceite com referência não foi confirmado.')
  }
  const original = await detail()
  const employee = async () =>
    z
      .object({
        id: z.uuid(),
        corporate_email: z.email().nullable(),
        department_id: z.uuid().nullable(),
        revision: z.number(),
      })
      .parse(
        (await manager.call('employees/' + original.employee_id, 200, undefined, adminHeaders))
          .data,
      )
  const before = await employee()
  const snapshot = async () =>
    stack
      ? await stack.sql`select (select jsonb_agg(jsonb_build_array(id,actor_id) order by id)
    from sgi.audit_events where actor_id=a.id and action='fixture.created') as authors,
    (select jsonb_agg(jsonb_build_array(m.id,r.id,r.permission_code) order by m.id,r.id) from sgi.memberships m
     join sgi.grants r on (r.org_id,r.group_id)=(m.org_id,m.group_id) where m.org_id=a.org_id and m.account_id=a.id) as grants,
    e.corporate_email_revision,e.finance_eligibility_revision,e.corporate_email_verified_at
    from sgi.accounts a join sgi.employees e on (a.org_id,a.employee_id)=(e.org_id,e.id) where a.id=${f.account}`
      : undefined
  const history = JSON.stringify(await snapshot())
  async function start(email: string, revision: number, status = 202) {
    const issued = await manager.call(
      'accounts/' + f.account + '/identity-changes',
      status,
      { email, revision },
      { ...adminHeaders, 'idempotency-key': randomUUID() },
    )
    if (status === 202)
      assert.deepEqual(Object.keys(z.record(z.string(), z.unknown()).parse(issued.data)).sort(), [
        'revision',
        'state',
        'target_masked',
      ])
  }
  await stage('Tela de alteração em desktop e celular')
  await manager.inspectChange(f.account, false)
  await stage('Conflito de vínculo na própria empresa')
  await start(f.admin.email, original.revision, 409)
  done('Conflito na própria empresa preservou a conta.')
  await stage('Solicitação para endereço novo e confirmação pelo titular')
  await start(f.fresh.email, original.revision)
  await a.call('me', 200)
  await b.call('me', 200)
  assert.ok((await detail()).email === f.shared.email)
  await Promise.all([a.workspace('/workspace'), b.workspace('/workspace')])
  const first = await proof(f.fresh.email, 'new', true)
  await confirmProviderAcceptance()
  await manager.inspectChange(f.account, true)
  done(
    'Alteração e acompanhamento em sete larguras, com capturas sanitizadas em desktop e celular.',
  )
  const verifyPath = 'auth/change-login/verify'
  const firstHeaders = { 'x-sgi-attempt': first.handle! }
  await holder.call(
    verifyPath,
    422,
    { code: first.code === '000000' ? '000001' : '000000' },
    firstHeaders,
  )
  assert.equal(
    (await holder.call(verifyPath, 200, { code: first.code }, firstHeaders)).kind,
    'password',
  )
  await a.call('me', 200)
  await holder.call(
    'auth/change-login/password',
    200,
    { password: f.fresh.password, confirmation: f.fresh.password },
    firstHeaders,
  )
  await a.call('me', 401)
  await secondA.call('me', 401)
  await b.call('me', 200)
  await browser().call('auth/login', 401, { company_code: f.companyA, ...f.shared })
  const freshA = browser()
  await login(freshA, f.companyA, f.fresh)
  const changed = await detail()
  assert.ok(changed.email === f.fresh.email && changed.revision > original.revision)
  done(
    'Até a definição da primeira senha o login anterior continuou ativo. Confirmação revogou ambas as sessões de A e preservou B.',
  )
  await stage('Troca para identidade já vinculada à empresa B')
  await start(f.existing.email, changed.revision)
  const next = await proof(f.existing.email, 'existing', true)
  await confirmProviderAcceptance()
  const nextHeaders = { 'x-sgi-attempt': next.handle! }
  assert.equal(
    (await holder.call(verifyPath, 200, { code: next.code }, nextHeaders)).kind,
    'linked',
  )
  await holder.call(verifyPath, 422, { code: next.code }, nextHeaders)
  await freshA.call('me', 401)
  await b.call('me', 200)
  await existingB.call('me', 200)
  await login(browser(), f.companyA, f.existing)
  await login(browser(), f.companyB, f.existing)
  await Promise.all([a.workspace('/login'), b.workspace('/workspace')])
  const final = await detail()
  assert.ok(
    final.email === f.existing.email &&
      final.id === original.id &&
      final.employee_id === original.employee_id,
  )
  assert.deepEqual(final.groups, original.groups)
  assert.equal(final.missing_report_read, original.missing_report_read)
  assert.deepEqual(await employee(), before)
  if (stack) assert.equal(JSON.stringify(await snapshot()), history)
  done(
    'A identidade existente conservou a senha e a sessão em B. A conta, o colaborador, os grupos e o destino corporativo permaneceram estáveis.',
  )
  await stage('Gravação funcional com a sessão original de B')
  await b.call(
    'employees',
    201,
    {
      full_name: 'Colaborador sintético do ensaio de contas',
      unit_id: f.bUnit,
      department_id: f.bDepartment,
      corporate_email: 'somente-ensaio@sgi.example',
    },
    { 'x-sgi-context': bScope.context, 'idempotency-key': randomUUID() },
  )
  done('A sessão original de B concluiu um cadastro autorizado após as duas trocas em A.')
  await stage(
    preview
      ? 'Expiração natural antes da confirmação'
      : 'Expiração no emulador antes da confirmação',
  )
  await start(f.shared.email, final.revision)
  const expired = await proof(f.shared.email, 'expired', true)
  if (stack) {
    await stack.sql`update sgi.account_identity_changes set expires_at=now()-interval '1 second'
      where account_id=${f.account} and state='pending_verification'`
  } else {
    const deadline = Date.now() + 660000
    for (;;) {
      const result = await manager.call(
        'accounts/' + f.account + '?view=management',
        200,
        undefined,
        adminHeaders,
      )
      const { identity_change } = z
        .object({ identity_change: z.object({ state: z.string() }) })
        .parse(result.data)
      if (identity_change.state === 'expired') break
      assert.equal(identity_change.state, 'pending_verification')
      if (Date.now() >= deadline) throw new Error('Expiração não observada no prazo.')
      await wait(15000)
    }
  }
  await pin?.verify()
  await holder.call(verifyPath, 422, { code: expired.code }, { 'x-sgi-attempt': expired.handle! })
  assert.ok((await detail()).email === f.existing.email)
  done(
    preview
      ? 'Expiração natural preservou a conta anterior.'
      : 'Expiração simulada no emulador preservou o login confirmado anterior. Autorias e grants conferidos no banco local.',
  )
  done(
    preview
      ? 'Aceites com referência registrados e mensagens recebidas em caixas controladas do sgi-dev.'
      : 'Mensagens capturadas no Mailpit local.',
  )
  await pin?.verify()
  mkdirSync('artifacts/accounts', { recursive: true })
  writeFileSync(
    'artifacts/accounts/' + (preview ? 'preview' : 'local') + '-identity.json',
    JSON.stringify(
      {
        environment: preview ? 'Vercel Preview + sgi-dev' : 'Supabase local + Mailpit',
        completed_at: new Date().toISOString(),
        ...pin?.receipt,
        checks: results,
      },
      null,
      2,
    ) + '\n',
  )
  console.log('Verificação concluída. Relatório sanitizado em artifacts/accounts/.')
}
try {
  await run()
} catch (error) {
  const status =
    error instanceof assert.AssertionError && error.message.startsWith('HTTP ') ? error.message : ''
  console.error('Falha na etapa ' + phase + '. ' + status)
  process.exitCode = 1
} finally {
  await chromiumApp?.close()
  await stack?.sql.end()
}
