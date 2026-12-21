// Ensaio autenticado da SPEC 05, exclusivo do emulador new-sgi e do Mailpit local.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import { chromium, expect, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { checkCatalogScreens } from './catalogs-visual.ts'
import { localStack } from './auth-local.ts'
import { checkPermissionScreens } from './permissions-visual.ts'
import { checkInterfaceScreens } from './interface-visual.ts'
import { checkAccountScreens } from './accounts-visual.ts'
import { checkPlatformVisual } from './platform-visual.ts'

const origin = z
  .url({ protocol: /^http$/, hostname: /^127\.0\.0\.1$/ })
  .refine((url) => new URL(url).origin === url)
  .parse(process.env.SGI_APP_ORIGIN ?? 'http://127.0.0.1:3185')
const stack = localStack()
const sql = stack.sql
const idp = createClient(stack.api, stack.admin, {
  auth: { persistSession: false, autoRefreshToken: false },
}).auth.admin
const org = randomUUID(),
  otherOrg = randomUUID(),
  hq = randomUUID(),
  code = 'D' + org.replaceAll('-', '').slice(0, 10).toUpperCase()
const output = process.argv.includes('--evidence')
  ? 'docs/evidencias/colaboradores'
  : 'artifacts/directory'
let phase = 'preparação'
function password() {
  return randomBytes(20).toString('hex') + 'A1'
}
async function createActor(email: string, admin: boolean, previousSubject?: string) {
  const pass = password()
  let subject = previousSubject
  if (!subject) {
    const { data, error } = await idp.createUser({ email, password: pass, email_confirm: true })
    if (error || !data.user)
      throw new Error('Não foi possível criar o usuário sintético no emulador.')
    subject = data.user.id
  }
  const identity = subject,
    employee = randomUUID(),
    account = randomUUID()
  await sql.begin(async (tx) => {
    await tx`insert into sgi.identities(subject) values(${identity}) on conflict (subject) do nothing`
    await tx`insert into sgi.employees(id,org_id,unit_id,department_id,name)
      select ${employee},${org},${hq},id,${admin ? 'Administrador de teste' : 'Gestora de RH de teste'}
      from sgi.departments where org_id=${org} and code='administration'`
    await tx`insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at)
      values(${account},${org},${employee},${identity},'active',now())`
    if (admin)
      await tx`insert into sgi.authority_assignments(org_id,account_id,kind) values(${org},${account},'company_admin')`
    else {
      const group = randomUUID()
      await tx`insert into sgi.groups(id,org_id,name) values(${group},${org},'Equipe de RH sintética')`
      await tx`insert into sgi.memberships(org_id,group_id,account_id) values(${org},${group},${account})`
      await tx`insert into sgi.grants(org_id,group_id,permission_code,scope)
        values(${org},${group},'employee.read','org'),(${org},${group},'employee.write','org')`
    }
  })
  return { email, pass, employee, account, subject: identity }
}
function visualMailboxes() {
  const env = parseEnv(readFileSync('.env.auth-edge.local', 'utf8'))
  const prefix = process.env.SGI_VISUAL_RECIPIENT_PREFIX ?? ''
  return z
    .array(z.email().endsWith('@sgi.example'))
    .min(1)
    .parse(env.SGI_ALLOWED_RECIPIENTS?.split(','))
    .filter((address) => address.startsWith(prefix) && !address.startsWith('account-'))
}
async function fixtureMailbox(admin: boolean) {
  const addresses = visualMailboxes()
  const name = admin ? 'Administrador de teste' : 'Gestora de RH de teste'
  // Reutilizar unicamente a identidade do próprio ensaio, com todos os tenants anteriores suspensos.
  const owned =
    await sql`select u.id, u.email from auth.users u join sgi.accounts a on a.subject=u.id
    join sgi.companies c on c.id=a.org_id join sgi.employees e on (e.org_id,e.id)=(a.org_id,a.employee_id)
    where lower(u.email)=any(${sql.array(addresses, 25)}::text[]) group by u.id,u.email
    having bool_and(c.status='suspended' and c.name='Empresa de validação' and
      c.company_code='D'||upper(left(replace(c.id::text,'-',''),10)) and e.name=${name})
    order by min(c.created_at) limit 1`
  if (owned[0]) return z.object({ id: z.uuid(), email: z.email() }).parse(owned[0])
  const free = await sql`select address from unnest(${sql.array(addresses, 25)}::text[]) as address
    where not exists(select from auth.users u where lower(u.email)=address) limit 1`
  if (typeof free[0]?.address !== 'string')
    throw new Error(
      'O ensaio requer uma caixa sintética dedicada no allowlist da função local auth-code.',
    )
  return { id: undefined, email: free[0].address }
}
async function mailbox(email: string) {
  const list = await fetch(
    'http://127.0.0.1:55424/api/v1/search?query=' + encodeURIComponent('to:' + email),
  )
  return z.object({ messages: z.array(z.object({ ID: z.string() })) }).parse(await list.json())
    .messages
}
async function otp(email: string, seen: Set<string>) {
  for (let n = 0; n < 80; n++) {
    const latest = (await mailbox(email)).find((m) => !seen.has(m.ID))
    if (latest) {
      const response = await fetch('http://127.0.0.1:55424/api/v1/message/' + latest.ID)
      const body = z.object({ Text: z.string(), HTML: z.string() }).parse(await response.json())
      const code = /\b\d{6}\b/.exec(body.Text + ' ' + body.HTML)?.[0]
      assert.ok(code, 'O e-mail recebido precisa conter o código do teste.')
      return code
    }
    await delay(500)
  }
  throw new Error('OTP do ensaio não recebido pelo Mailpit. Confira a função auth-code local.')
}
async function waitForResend(subject: string) {
  const [row] = await sql`select greatest(0,ceil(extract(epoch from
    max(sent_at) + interval '61 seconds' - clock_timestamp())))::int as remaining
    from sgi.auth_challenges where subject=${subject}`
  const remaining = z.number().int().min(0).max(61).parse(row?.remaining)
  if (remaining) await delay(remaining * 1000)
}
async function recoverFixture(page: Page, actor: Awaited<ReturnType<typeof createActor>>) {
  await waitForResend(actor.subject)
  const seen = new Set((await mailbox(actor.email)).map((m) => m.ID))
  await page.goto(origin + '/recover')
  await page.getByLabel('Código da empresa').fill(code)
  await page.getByLabel('E-mail', { exact: true }).fill(actor.email)
  const [response] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/auth/challenges'),
    page.getByRole('button', { name: 'Enviar código' }).click(),
  ])
  assert.equal(response.status(), 202)
  const { challenge_id } = z
    .object({ challenge_id: z.string().length(43) })
    .parse(await response.json())
  const digits = await otp(actor.email, seen)
  await expect
    .poll(
      async () =>
        (
          await sql`select state from sgi.auth_challenges
    where handle_digest=encode(sha256(convert_to(${challenge_id},'UTF8')),'hex')`
        )[0]?.state,
    )
    .toBe('ready')
  await page.getByLabel('Código de 6 dígitos').fill(digits)
  await page.getByRole('button', { name: 'Confirmar código' }).click()
  await page.getByLabel('Nova senha').fill(actor.pass)
  await page.getByLabel('Confirme a senha').fill(actor.pass)
  const [saved] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/auth/password'),
    page.getByRole('button', { name: 'Salvar senha' }).click(),
  ])
  assert.equal(saved.status(), 200, 'Recuperação da credencial sintética do próprio ensaio')
  // O próximo código da mesma identidade respeita a janela do provedor.
  await waitForResend(actor.subject)
}
async function login(
  page: Page,
  actor: Awaited<ReturnType<typeof createActor>>,
  admin: boolean,
  company = { code, org },
) {
  const seen = new Set(admin ? (await mailbox(actor.email)).map((m) => m.ID) : [])
  const response = await page.request.post(origin + '/api/v1/auth/login', {
    headers: { Origin: origin },
    data: { company_code: company.code, email: actor.email, password: actor.pass },
  })
  assert.equal(response.status(), admin ? 202 : 200, 'Autenticação real no provedor local')
  if (admin) {
    const { challenge_id } = z
      .object({ challenge_id: z.string().length(43) })
      .parse(await response.json())
    assert.equal((await page.request.get(origin + '/api/v1/groups')).status(), 401)
    const digits = await otp(actor.email, seen)
    await expect
      .poll(
        async () =>
          (
            await sql`select state from sgi.auth_challenges
      where handle_digest=encode(sha256(convert_to(${challenge_id},'UTF8')),'hex')`
          )[0]?.state,
      )
      .toBe('ready')
    const verify = await page.request.post(
      origin + '/api/v1/auth/challenges/' + challenge_id + '/verify',
      { headers: { Origin: origin }, data: { code: digits } },
    )
    assert.equal(verify.status(), 200, 'OTP administrativo confirmado')
  }
  const session = await page.request.get(origin + '/api/v1/me')
  assert.equal(session.status(), 200)
  const { context, org_id } = z
    .object({ context: z.uuid(), org_id: z.uuid() })
    .parse(await session.json())
  assert.equal(org_id, company.org)
  return context
}
async function visual(page: Page, state: string) {
  if (process.argv.includes('--historical') && !state.startsWith('setor-historico')) return
  phase = 'interface ' + state
  await checkPlatformVisual(page, state, output)
}
async function home(page: Page, area: string) {
  await page.goto(origin + '/workspace/' + area, { waitUntil: 'domcontentloaded' })
}
async function save(page: Page, url: string, button: string, method = 'POST') {
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/v1/' + url && r.request().method() === method,
    ),
    page.getByRole('button', { name: button, exact: true }).click(),
  ])
  const body = await response.json()
  assert.equal(
    response.status(),
    method === 'POST' ? 201 : 200,
    'Gravação da tela ' + url.split('/')[0] + ' ' + (body.error?.code ?? ''),
  )
  return z.object({ data: z.object({ id: z.uuid(), revision: z.number().int() }) }).parse(body).data
}
async function exerciseUnit(page: Page) {
  await home(page, 'units')
  await page.getByRole('link', { name: 'Matriz', exact: true }).waitFor()
  await visual(page, 'unidades')
  await page.getByRole('link', { name: 'Adicionar filial', exact: true }).click()
  await page.getByLabel('Nome', { exact: true }).fill('Filial Campinas')
  const city = page.getByRole('combobox', { name: 'Catálogo de municípios' })
  await city.fill('Campinas')
  const option = page.getByRole('option', { name: /Campinas \/ SP/ })
  await option.click()
  await visual(page, 'adicionar-filial')
  const saved = await save(page, 'units', 'Salvar unidade')
  await expect(page.getByRole('heading', { name: 'Unidade salva' })).toBeVisible()
  await home(page, 'units/' + saved.id)
  await page.getByRole('link', { name: 'Editar filial' }).click()
  await page.getByLabel('Nome', { exact: true }).fill('Filial Campinas Sul')
  await save(page, 'units/' + saved.id, 'Salvar unidade', 'PATCH')
  return saved.id
}
async function exerciseDepartments(page: Page, unitId: string) {
  await home(page, 'departments')
  const protectedRow = page
    .getByRole('row')
    .filter({ has: page.getByText('Financeiro', { exact: true }) })
  const protectedButton = protectedRow.getByRole('button', { name: 'Desativar', exact: true })
  await expect(protectedButton).toBeDisabled()
  await expect(protectedButton).toHaveAccessibleDescription(/Financeiro.+protegido/)
  await visual(page, 'setores')
  await page.getByRole('link', { name: 'Novo setor' }).click()
  await page.getByLabel('Nome', { exact: true }).fill('Qualidade')
  await visual(page, 'novo-setor')
  const result = await save(page, 'departments', 'Salvar setor')
  await expect(page.getByRole('heading', { name: 'Setor cadastrado' })).toBeVisible()
  await page.getByRole('link', { name: 'Ver setores' }).click()
  await home(page, 'employees/new')
  await page.getByLabel('Nome completo').fill('Pessoa de vínculo histórico')
  await page.getByLabel('Unidade', { exact: true }).selectOption(unitId)
  await page.getByLabel('Setor', { exact: true }).selectOption(result.id)
  const historical = await save(page, 'employees', 'Salvar colaborador')
  await home(page, 'departments')
  const row = page.getByRole('row').filter({ has: page.getByText('Qualidade', { exact: true }) })
  const open = row.getByRole('button', { name: 'Desativar', exact: true })
  await open.click()
  const dialog = page.getByRole('dialog', { name: 'Desativar setor?' })
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await dialog.press('Escape')
  await expect(open).toBeFocused()
  await open.click()
  phase = 'interface desativar-setor'
  if (!process.argv.includes('--historical'))
    await checkPlatformVisual(page, 'desativar-setor', output, dialog)
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/api/v1/departments/' + result.id + '/deactivations' &&
        r.request().method() === 'POST',
    ),
    dialog.getByRole('button', { name: 'Desativar setor', exact: true }).click(),
  ])
  assert.equal(response.status(), 200)
  await expect(row).toContainText('Inativo')
  await home(page, 'employees/' + historical.id)
  await expect(page.getByLabel('Setor', { exact: true })).toHaveValue('Qualidade')
  await expect(page.getByLabel('Setor', { exact: true })).toHaveAccessibleDescription(
    'Inativo · vínculo histórico',
  )
  await visual(page, 'setor-historico-ficha')
  await page.getByRole('link', { name: 'Editar colaborador' }).click()
  await expect(page.getByRole('heading', { name: 'Editar colaborador', exact: true })).toBeVisible()
  await expect(
    page.getByRole('combobox', { name: 'Setor', exact: true }),
  ).toHaveAccessibleDescription('Inativo · vínculo histórico')
  await visual(page, 'setor-historico-edicao')
  await page.getByLabel('Nome completo').fill('Cadastro histórico atualizado')
  await save(page, 'employees/' + historical.id, 'Salvar colaborador', 'PATCH')
  await home(page, 'employees/new')
  await expect(page.getByRole('option', { name: 'Financeiro', exact: true })).toBeAttached()
  await expect(page.getByRole('option', { name: /Qualidade/ })).toHaveCount(0)
  return result.id
}

async function exerciseEmployee(page: Page, admin: boolean, unitId: string) {
  await home(page, 'employees')
  await page
    .getByRole('link', { name: admin ? 'Novo colaborador' : 'Cadastrar colaborador', exact: true })
    .waitFor()
  if (!admin) {
    await page.getByRole('link', { name: 'Gestora de RH de teste', exact: true }).waitFor()
    await visual(page, 'lista-colaboradores-rh')
    await page.getByLabel('Buscar por nome').fill('Referência ausente na empresa')
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await expect(page.getByText('Nenhum resultado para esta busca.')).toBeVisible()
    await page.getByRole('button', { name: 'Limpar filtro' }).click()
    await page.getByRole('link', { name: 'Gestora de RH de teste', exact: true }).waitFor()
  }
  await page
    .getByRole('link', { name: admin ? 'Novo colaborador' : 'Cadastrar colaborador', exact: true })
    .click()
  const field = page.getByLabel('Nome completo', { exact: true })
  await field.fill(admin ? 'Pessoa do Financeiro' : 'Pessoa passageira')
  await page.getByLabel('Unidade', { exact: true }).selectOption(unitId)
  const sector = page.getByLabel('Setor', { exact: true })
  await sector.selectOption({ label: admin ? 'Financeiro' : 'Operações' })
  const address = page.getByLabel('E-mail corporativo', { exact: true })
  const submit = admin ? 'Salvar colaborador' : 'Salvar cadastro'
  if (admin) await address.fill('financeiro@sgi.example')
  await visual(page, admin ? 'novo-colaborador-admin' : 'cadastrar-colaborador-rh')
  await expect(field).toHaveValue(admin ? 'Pessoa do Financeiro' : 'Pessoa passageira')
  if (admin) await address.fill('')
  else await sector.selectOption({ label: 'Financeiro' })
  await page.getByRole('button', { name: submit, exact: true }).click()
  await expect(address).toBeFocused()
  await expect(address).toHaveAttribute('aria-invalid', 'true')
  if (admin) {
    await address.fill('financeiro@sgi.example')
    await address.blur()
  } else await sector.selectOption({ label: 'Operações' })
  await expect(address).toHaveAttribute('aria-invalid', 'false')
  const saved = await save(page, 'employees', submit)
  await expect(page.getByRole('heading', { name: 'Colaborador cadastrado' })).toBeVisible()
  await visual(page, admin ? 'colaborador-cadastrado-admin' : 'colaborador-cadastrado-rh')
  await home(page, 'employees/' + saved.id)
  await expect(page.getByLabel('Acesso ao SGI', { exact: true })).toHaveValue('Sem conta')
  if (!admin) await visual(page, 'detalhe-colaborador-rh')
  await page.getByRole('link', { name: 'Editar colaborador' }).click()
  await field.fill(admin ? 'Pessoa do Financeiro atualizada' : 'Pessoa passageira atualizada')
  await save(page, 'employees/' + saved.id, submit, 'PATCH')
  return saved.id
}
const browser = await chromium.launch({
  args: process.platform === 'darwin' ? ['--in-process-gpu'] : [],
})
try {
  await sql.begin(async (tx) => {
    await tx`insert into sgi.companies(id,company_code,name) values(${org},${code},'Empresa de validação')`
    await tx`select sgi.seed_company_catalogs(${org})`
    await tx`insert into sgi.units(id,org_id,name,kind,city) values(${hq},${org},'Matriz','headquarters','3550308')`
  })
  const checkingCatalogs = process.argv.includes('--catalogs')
  const checkingPermissions = process.argv.includes('--permissions')
  const box = await fixtureMailbox(true)
  const admin = await createActor(box.email, true, box.id)
  const memberBox = checkingPermissions ? await fixtureMailbox(false) : undefined
  const rh = await createActor(
    memberBox?.email ?? 'rh-' + randomUUID() + '@sgi.example',
    false,
    memberBox?.id,
  )
  const adminContext = await browser.newContext({ locale: 'pt-BR', reducedMotion: 'reduce' })
  const rhContext = await browser.newContext({
    locale: 'pt-BR',
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  const adminPage = await adminContext.newPage(),
    rhPage = await rhContext.newPage()
  phase = 'recuperação das identidades locais do próprio ensaio'
  await Promise.all([
    box.id && recoverFixture(adminPage, admin),
    memberBox?.id && recoverFixture(rhPage, rh),
  ])
  phase = 'login administrativo'
  const adminSession = await login(adminPage, admin, true)
  if (checkingCatalogs) {
    phase = 'cadastros autenticados em duas empresas sintéticas'
    const otherCode = 'D' + otherOrg.replaceAll('-', '').slice(0, 10).toUpperCase()
    const otherAccount = randomUUID(),
      otherUnit = randomUUID(),
      otherEmployee = randomUUID(),
      otherGroup = randomUUID()
    await sql.begin(async (tx) => {
      await tx`insert into sgi.companies(id,company_code,name) values(${otherOrg},${otherCode},'Empresa de validação')`
      await tx`select sgi.seed_company_catalogs(${otherOrg})`
      await tx`insert into sgi.units(id,org_id,name,kind,city) values(${otherUnit},${otherOrg},'Matriz','headquarters','3550308')`
      await tx`insert into sgi.employees(id,org_id,unit_id,name) values(${otherEmployee},${otherOrg},${otherUnit},'Gestora de RH de teste')`
      await tx`insert into sgi.accounts(id,org_id,employee_id,subject,state,verified_at)
        values(${otherAccount},${otherOrg},${otherEmployee},${rh.subject},'active',now())`
      await tx`insert into sgi.groups(id,org_id,name) values(${otherGroup},${otherOrg},'Cadastro de clientes')`
      await tx`insert into sgi.memberships(org_id,group_id,account_id) values(${otherOrg},${otherGroup},${otherAccount})`
      await tx`insert into sgi.grants(org_id,group_id,permission_code,scope)
        values(${otherOrg},${otherGroup},'client.manage','org')`
      await tx`insert into sgi.grants(org_id,group_id,permission_code,scope)
        select org_id,group_id,'project.manage','org' from sgi.memberships where org_id=${org} and account_id=${rh.account} and revoked_at is null`
    })
    const secondPage = await browser.newPage({ locale: 'pt-BR' })
    const projectContext = await login(rhPage, rh, false)
    const clientContext = await login(secondPage, rh, false, { code: otherCode, org: otherOrg })
    await checkCatalogScreens(
      adminPage,
      rhPage,
      secondPage,
      origin,
      { admin: adminSession, projects: projectContext, clients: clientContext },
      (stage) => {
        phase = 'cadastros · ' + stage
      },
    )
    console.log(
      'SPEC 08 conferida em duas empresas no emulador, com três sessões e evidência em docs/evidencias/cadastros.',
    )
  } else if (process.argv.includes('--interface')) {
    await sql`insert into sgi.grants(org_id,group_id,permission_code,scope)
      select org_id,group_id,'project.manage','org' from sgi.memberships where org_id=${org} and account_id=${rh.account} and revoked_at is null`
    await login(rhPage, rh, false)
    await checkInterfaceScreens(adminPage, rhPage, origin, adminSession, (stage) => {
      phase = 'interface · ' + stage
    })
    console.log('SPEC 10: shell, lista, formulário e retorno verificados no emulador.')
  } else if (checkingPermissions) {
    phase = 'permissões internas e designações da SPEC 07'
    await sql`insert into sgi.activations(org_id,capability_id,enabled)
      select ${org},id,true from sgi.capabilities`
    await sql`insert into sgi.units(org_id,name,kind,city) values(${org},'Filial Campinas','branch','3509502')`
    await sql`update sgi.employees set department_id=(select id from sgi.departments where org_id=${org} and is_finance),
      corporate_email=${rh.email},corporate_email_verified_at=clock_timestamp()
      where org_id=${org} and id=${rh.employee}`
    await sql`select sgi.record_lead_obligation(${org},${randomUUID()},'fleet.change',${rh.account})`
    await login(rhPage, rh, false)
    await checkPermissionScreens(adminPage, rhPage, origin, rh.account, rh.employee)
    phase = 'verificação adicional do Admin recém-nomeado'
    await login(rhPage, rh, true)
    assert.equal((await rhPage.request.get(origin + '/api/v1/groups')).status(), 200)
    console.log('Grupos, painel, nomeação, vacância e revogação de acesso verificados no emulador.')
  } else if (process.argv.includes('--accounts')) {
    phase = 'telas administrativas da SPEC 06'
    const id = randomUUID()
    await sql`insert into sgi.employees(id,org_id,unit_id,department_id,name)
      select ${id},${org},${hq},id,'Pessoa de teste' from sgi.departments where org_id=${org} and code='administration'`
    const [newAddress, targetAddress] = visualMailboxes().filter(
      (address) => address !== admin.email,
    )
    if (!newAddress || !targetAddress)
      throw new Error('Reserve duas caixas sintéticas para as telas de contas.')
    await checkAccountScreens(adminPage, origin, id, newAddress, targetAddress)
    console.log(
      'SPEC 06: telas administrativas verificadas no emulador, capturas em artifacts/accounts.',
    )
  } else {
    phase = 'cadastros com RH desligado'
    const branch = await exerciseUnit(adminPage)
    const sector = await exerciseDepartments(adminPage, branch)
    await exerciseEmployee(adminPage, true, branch)
    phase = 'cadastro permitido via grupos'
    await sql`insert into sgi.activations(org_id,capability_id,enabled)
    select ${org},id,true from sgi.capabilities where code in ('hr','employee_directory')`
    const rhSession = await login(rhPage, rh, false)
    const employeeId = await exerciseEmployee(rhPage, false, branch)
    phase = 'recusa da gestão de setores pelo RH'
    const rhHeaders = {
      Origin: origin,
      'x-sgi-context': rhSession,
      'Idempotency-Key': randomUUID(),
    }
    assert.equal(
      (
        await rhPage.request.post(origin + '/api/v1/departments', {
          headers: rhHeaders,
          data: { name: 'Proposta' },
        })
      ).status(),
      403,
    )
    assert.equal(
      (
        await rhPage.request.post(origin + '/api/v1/departments/' + sector + '/deactivations', {
          headers: { ...rhHeaders, 'Idempotency-Key': randomUUID() },
          data: { revision: 1 },
        })
      ).status(),
      403,
    )
    phase = 'recusa da criação de conta por RH'
    const denied = await rhPage.request.post(origin + '/api/v1/accounts', {
      headers: { Origin: origin, 'x-sgi-context': rhSession },
      data: { employee_id: employeeId, email: 'pessoa@sgi.example' },
    })
    assert.equal(denied.status(), 403)
    assert.equal(
      (await sql`select id from sgi.accounts where org_id=${org} and employee_id=${employeeId}`)
        .length,
      0,
    )
    await sql`update sgi.activations set enabled=false where org_id=${org}`
    assert.equal((await rhPage.request.get(origin + '/api/v1/employees')).status(), 403)
    assert.equal((await adminPage.request.get(origin + '/api/v1/employees')).status(), 200)
    console.log(
      'SPEC 05: cadastros, revisões, negativa de conta pelo RH e revogação conferidos no emulador com dois logins. Capturas em ' +
        output +
        '.',
    )
  }
} catch (error) {
  console.error('Falha no ensaio local durante ' + phase + '.')
  // Erros do Playwright podem incluir valores de inputs, links e HTML do titular.
  if (error instanceof Error) {
    const source = error.stack?.match(/interface-visual\.ts:\d+:\d+/)
    if (source) console.error(source[0])
    const safe = error.message.match(
      /^(Alvo de toque pequeno|A página ultrapassou a largura|Acessibilidade) em [a-z0-9-]+ a [0-9]+ px\.|^Gravação da tela [a-z]+ [A-Z_]*|^OTP do ensaio não recebido pelo Mailpit\.|^O ensaio requer uma caixa sintética dedicada/,
    )
    if (safe) console.error(safe[0])
  }
  process.exitCode = 1
} finally {
  await browser.close()
  // A caixa dedicada e seu histórico permanecem no emulador para o próximo ensaio.
  await sql`update sgi.companies set status='suspended',generation=generation+1 where id in (${org},${otherOrg})`
  await sql.end()
}
