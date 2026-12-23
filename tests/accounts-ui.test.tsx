// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Page from '@/app/confirm-login-email/page'
import { AccountsScreen, type AccountsPage } from '@/components/accounts/workspace'
import { openDirectory } from '@/components/directory/page'
import { workspaceSession } from '@/lib/auth/page'
import type { ManagedAccount } from '@/lib/accounts/contracts'
vi.mock('@/lib/auth/page', () => ({ workspaceSession: vi.fn() }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw Error('404')
  },
  redirect: (href: string) => {
    throw Error(href)
  },
}))
vi.mock('next/link', () => ({
  default: ({ children, href, ...rest }: React.ComponentProps<'a'>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))
HTMLDialogElement.prototype.showModal = function () {
  this.open = true
}
HTMLDialogElement.prototype.close = function () {
  this.open = false
}
const aid = '661933ff-eb3b-48c3-8f57-6731063fa139',
  eid = '79ac1691-2169-448c-b574-95b73109df2a',
  uid = '623e6711-eec3-475b-9e84-3293b63f4237'
const account: ManagedAccount = {
  id: aid,
  employee_id: eid,
  full_name: 'Nome de teste',
  unit_id: uid,
  unit_name: 'Matriz',
  email: 'conta@sgi.example',
  state: 'active',
  login_enabled: true,
  is_verified: true,
  lead_impact: false,
  revision: 7,
  groups: [{ id: uid, name: 'Consulta' }],
  missing_report_read: true,
  identity_change: null,
}
const person = {
  id: eid,
  full_name: account.full_name,
  unit_id: uid,
  unit_name: 'Matriz',
  department_name: 'Financeiro',
  department_is_finance: true,
  department_id: uid,
  revision: 1,
  corporate_email: 'financeiro@sgi.example',
  account_state: 'none',
}
const scope = {
  context: uid,
  employee_name: 'Admin',
  org_id: uid,
  company_name: 'Empresa',
  role: 'admin' as const,
  unit_id: uid,
}
const listAccount = Object.fromEntries(
  Object.entries(account).filter(([key]) => key !== 'is_verified' && key !== 'lead_impact'),
)
const ok = (data: unknown, next_cursor: string | null = null) =>
  Response.json({ data, meta: { next_cursor } })
const fail = (code: string) => Response.json({ error: { code } }, { status: 409 })
function fixture(fn?: (path: string, options: RequestInit) => Response | undefined) {
  const fetcher = vi.fn(async (url: string, opts: RequestInit) => {
    const path = url.replace('/api/v1/', '')
    const custom = fn?.(path, opts)
    if (custom) return custom
    if (path.startsWith('accounts/provision-status')) return ok({ state: 'none', account_id: null })
    if (path === 'accounts/options')
      return ok({ units: [{ id: uid, name: 'Matriz' }], groups: account.groups })
    if (path.startsWith('employees/')) return ok(person)
    if (path.startsWith('employees?')) return ok([person])
    if (path === 'accounts/' + aid + '?view=management') return ok(account)
    return ok([listAccount])
  })
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
const show = (page: AccountsPage, admin = true) =>
  render(
    <AccountsScreen
      initial={{ ...scope, role: admin ? 'admin' : 'member' }}
      page={page}
      logout={vi.fn()}
      logoutFailed={false}
    />,
  )
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const set = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name, { exact: true }), { target: { value } })
const title = (name: string) => screen.findByRole('heading', { name })
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

test('workspace reconhece lista, detalhe, troca e criação, inclusive a partir do colaborador', async () => {
  vi.mocked(workspaceSession).mockResolvedValue({
    view: { ...scope, role: 'admin' },
    permissions: { admin: true, lead: false, actions: [] },
  })
  for (const [path, mode] of [
    [['accounts'], 'list'],
    [['accounts', 'new'], 'new'],
    [['accounts', 'new', eid], 'new'],
    [['accounts', aid], 'detail'],
    [['accounts', aid, 'change-email'], 'change'],
  ] as const)
    expect((await openDirectory([...path])).props.page.mode).toBe(mode)
  for (const path of [
    ['accounts', 'bad'],
    ['accounts', aid, 'edit'],
    ['accounts', 'new', 'not-id'],
  ])
    await expect(openDirectory(path)).rejects.toThrow('404')
  fixture()
  show({ mode: 'list' }, false)
  expect(screen.getByRole('alert')).toHaveTextContent('Você não tem acesso')
})
test('lista filtra, pagina, limpa filtros e apresenta aviso e vínculos', async () => {
  const f = fixture((path) =>
    path === 'accounts'
      ? ok([listAccount], 'cursor')
      : path.startsWith('accounts?')
        ? ok([])
        : undefined,
  )
  show({ mode: 'list' })
  await screen.findByRole('link', { name: 'Nome de teste' })
  expect(screen.getByText('Financeiro sem consulta a relatórios')).toBeVisible()
  click('Próxima página')
  await screen.findByText('Nenhuma conta vinculada.')
  click('Primeira página')
  set('Nome', 'Outro')
  set('Unidade', uid)
  set('Grupo', uid)
  click('Buscar')
  await screen.findByText('Nenhum resultado para esta busca.')
  expect(
    f.mock.calls.some(
      ([p]) =>
        p.includes('q=Outro') && p.includes('unit_id=' + uid) && p.includes('group_id=' + uid),
    ),
  ).toBe(true)
  click('Limpar filtros')
  await screen.findByRole('link', { name: 'Nome de teste' })
})
test('detalhe protege o último Admin e apresenta confirmação da desativação e reativação', async () => {
  let active = true,
    deny = true
  const f = fixture((path, req) => {
    if (!path.startsWith('accounts/' + aid)) return
    if (req.method === 'PATCH') {
      if (deny) return fail('LAST_ADMIN')
      active = !active
      return ok({
        id: aid,
        revision: 8,
        state: active ? 'active' : 'inactive',
        login_enabled: active,
      })
    }
    return ok({ ...account, state: active ? 'active' : 'inactive', login_enabled: active })
  })
  show({ mode: 'detail', id: aid })
  await title(account.full_name)
  click('Desativar acesso')
  click('Cancelar')
  click('Desativar acesso')
  click('Confirmar desativação')
  expect(await screen.findByRole('alert')).toHaveTextContent('administrador ativo')
  deny = false
  click('Confirmar desativação')
  await screen.findByRole('button', { name: 'Reativar acesso' })
  click('Reativar acesso')
  click('Confirmar reativação')
  await screen.findByRole('button', { name: 'Desativar acesso' })
  expect(
    f.mock.calls.some(([, r]) => r.method === 'PATCH' && JSON.parse(String(r.body)).revision === 7),
  ).toBe(true)
})
test('Admin valida o novo e-mail e acompanha a situação sem acesso ao desafio', async () => {
  let submitted = false
  const f = fixture((path) => {
    const change = { state: 'pending_verification', target_masked: 'n•••@sgi.example' }
    if (path.endsWith('/identity-changes')) {
      submitted = true
      return ok({ ...change, revision: 7 })
    }
    if (submitted && path.endsWith('?view=management'))
      return ok({ ...account, identity_change: { ...change, delivery: 'pending' } })
  })
  show({ mode: 'change', id: aid })
  await screen.findByLabelText('Novo e-mail de acesso')
  click('Enviar verificação')
  expect(screen.getByLabelText('Novo e-mail de acesso')).toHaveFocus()
  set('Novo e-mail de acesso', 'novo@sgi.example')
  click('Enviar verificação')
  await title('Verificação solicitada')
  expect(screen.getByText('n•••@sgi.example')).toBeVisible()
  expect(screen.queryByLabelText('Código de 6 dígitos')).toBeNull()
  expect(
    JSON.parse(String(f.mock.calls.find(([path]) => path.endsWith('identity-changes'))?.[1].body)),
  ).toEqual({ email: 'novo@sgi.example', revision: 7 })
})
test.each([
  ['confirmed', 'E-mail verificado'],
  ['expired', 'Verificação expirada'],
  ['failed', 'Falha no envio'],
])('um recibo pendente é conciliado com o estado vigente %s', async (state, label) => {
  let accepted = false
  const f = fixture((path, req) => {
    const summary = { target_masked: 'n•••@sgi.example', state: 'pending_verification' }
    if (path.endsWith('identity-changes') && req.method === 'POST') {
      accepted = true
      return ok({ ...summary, revision: 7 })
    }
    if (path.endsWith('?view=management') && accepted)
      return ok({ ...account, identity_change: { ...summary, state, delivery: 'accepted' } })
  })
  show({ mode: 'change', id: aid })
  await screen.findByLabelText('Novo e-mail de acesso')
  set('Novo e-mail de acesso', 'novo@sgi.example')
  click('Enviar verificação')
  expect(await screen.findByText(label)).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Verificação solicitada' })).toBeNull()
  expect(f.mock.calls.filter(([, req]) => req.method === 'POST')).toHaveLength(1)
})
test('vincula por ID e grupo inicial, aguarda o worker antes de exibir sucesso', async () => {
  let done = false
  const f = fixture((path, req) => {
    if (path.startsWith('accounts/provision-status'))
      return ok({ state: done ? 'done' : 'none', account_id: done ? aid : null })
    if (path === 'accounts' && req.method === 'POST') {
      done = true
      return Response.json({ kind: 'pending' }, { status: 202 })
    }
  })
  show({ mode: 'new' })
  await screen.findByRole('option', { name: person.full_name })
  click('Confirmar vínculo')
  expect(screen.getByLabelText('Colaborador')).toHaveFocus()
  expect(screen.getByLabelText('E-mail de acesso')).toHaveAttribute('aria-invalid', 'true')
  set('Colaborador', eid)
  expect(screen.getByLabelText('Colaborador')).toHaveAttribute('aria-invalid', 'false')
  expect(screen.getByLabelText('E-mail de acesso')).toHaveAccessibleDescription(
    'Informe um e-mail de acesso válido.',
  )
  click('Confirmar vínculo')
  await waitFor(() => expect(screen.getByLabelText('Unidade')).toHaveValue('Matriz'))
  set('E-mail de acesso', 'novo@sgi.example')
  expect(screen.getByLabelText('E-mail de acesso')).toHaveAttribute('aria-invalid', 'false')
  expect(f.mock.calls.filter(([, req]) => req.method === 'POST')).toHaveLength(0)
  set('Grupo inicial', uid)
  click('Confirmar vínculo')
  await title('Conta vinculada')
  const req = f.mock.calls.find(
    ([path, r]) => path === '/api/v1/accounts' && r.method === 'POST',
  )?.[1]
  expect(JSON.parse(String(req?.body))).toMatchObject({ employee_id: eid, group_ids: [uid] })
  expect(new Headers(req?.headers).has('Idempotency-Key')).toBe(true)
})
test('criação com colaborador predefinido conserva sua identificação', async () => {
  fixture()
  show({ mode: 'new', employeeId: eid })
  await waitFor(() =>
    expect(screen.getByLabelText('Colaborador')).toHaveValue(person.full_name + ' · Matriz'),
  )
  expect(screen.getByLabelText('Colaborador')).toHaveAttribute('readonly')
  expect(screen.getByText('Acesso após verificação')).toBeVisible()
})
const token = 'a'.repeat(43)
function holder() {
  window.history.replaceState(null, '', '/confirm-login-email#' + token)
  return render(<Page />)
}
test('abrir link exige código e apenas o OTP autoriza a primeira senha', async () => {
  const f = fixture((path, req) => {
    expect(new Headers(req.headers).get('x-sgi-attempt')).toBe(token)
    if (path === 'auth/change-login/verify') {
      expect(JSON.parse(String(req.body))).toEqual({ code: '001248' })
      return Response.json({ kind: 'password' })
    }
    if (path === 'auth/change-login/password') return Response.json({ kind: 'done' })
  })
  holder()
  await title('Confirmar novo e-mail')
  expect(screen.getByLabelText('Código de 6 dígitos').closest('form')).toHaveAttribute(
    'method',
    'post',
  )
  expect(f).not.toHaveBeenCalled()
  click('Confirmar endereço')
  expect(screen.getByLabelText('Código de 6 dígitos')).toHaveFocus()
  set('Código de 6 dígitos', '001 248')
  click('Confirmar endereço')
  await title('Defina sua senha')
  set('Nova senha', 'a1234567')
  set('Confirme a senha', 'x')
  click('Salvar senha')
  expect(screen.getByLabelText('Confirme a senha')).toHaveFocus()
  set('Confirme a senha', 'a1234567')
  click('Salvar senha')
  await title('E-mail verificado')
  expect(window.location.hash).toBe('')
  expect(screen.getByRole('link', { name: 'Ir ao login' })).toHaveAttribute('href', '/login')
})
test('destino com senha concluído sem alteração de senha e negativas de código recuperáveis', async () => {
  let valid = false
  fixture(() =>
    valid
      ? Response.json({ kind: 'linked' })
      : Response.json({ code: 'CHALLENGE_INVALID' }, { status: 422 }),
  )
  holder()
  set('Código de 6 dígitos', '012345')
  click('Confirmar endereço')
  expect(await screen.findByRole('alert')).toHaveTextContent('expirado')
  valid = true
  click('Confirmar endereço')
  await title('E-mail verificado')
  expect(screen.queryByLabelText('Nova senha')).toBeNull()
})
test('contexto ausente e reenvio mostram o próximo passo sem criar sessão', async () => {
  render(<Page />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Abra o link')
  cleanup()
  fixture((path, req) => {
    expect(path).toBe('auth/change-login/resend')
    expect(new Headers(req.headers).get('x-sgi-attempt')).toBe(token)
    return Response.json({ kind: 'challenge', resend_after: 60, challenge_id: token })
  })
  holder()
  click('Reenviar código')
  await title('Nova verificação solicitada')
  expect(window.location.hash).toBe('')
})

test('reenvio respeita Retry-After e falha de rede permite nova tentativa', async () => {
  let unavailable = true
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (unavailable) {
        unavailable = false
        return Response.json(
          { code: 'RATE_LIMITED' },
          { status: 429, headers: { 'Retry-After': '1' } },
        )
      }
      throw Error('Falha de rede')
    }),
  )
  holder()
  click('Reenviar código')
  expect(await screen.findByRole('button', { name: 'Reenviar em 1 s' })).toBeDisabled()
  const resend = await screen.findByRole('button', { name: 'Reenviar código' }, { timeout: 2500 })
  fireEvent.click(resend)
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível concluir')
})
test('situação pendente é retomada pelo ID da conta e preserva o endereço atual', async () => {
  fixture((path) =>
    path === 'accounts/' + aid + '?view=management'
      ? ok({
          ...account,
          groups: [],
          missing_report_read: false,
          identity_change: {
            delivery: 'accepted',
            state: 'pending_password',
            target_masked: 'd•••@sgi.example',
          },
        })
      : undefined,
  )
  show({ mode: 'detail', id: aid })
  await title(account.full_name)
  expect(screen.getByText('Aguardando definição de senha')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Alterar e-mail de acesso' })).toBeNull()
  cleanup()
  show({ mode: 'change', id: aid })
  await title('Verificação solicitada')
  expect(screen.getByText('d•••@sgi.example')).toBeVisible()
})
test('percorre busca e paginação de colaborador e apresenta falha de provisionamento', async () => {
  let status = 'pending'
  fixture((path) => {
    if (path.startsWith('accounts/provision-status')) return ok({ state: status, account_id: null })
    if (path.startsWith('employees?'))
      return path.includes('cursor=') ? ok([]) : ok([person], 'cursor')
  })
  show({ mode: 'new' })
  await screen.findByRole('option', { name: person.full_name })
  set('Buscar colaborador', 'Nome')
  await screen.findByRole('button', { name: 'Mais colaboradores' })
  click('Mais colaboradores')
  expect(await screen.findByText('Nenhum colaborador sem conta nesta página.')).toBeVisible()
  click('Primeira página')
  await screen.findByRole('option', { name: person.full_name })
  set('Colaborador', eid)
  await title('Vínculo em processamento')
  cleanup()
  status = 'failed'
  show({ mode: 'new', employeeId: eid })
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível concluir o vínculo')
})

test('a tela acompanha até a falha do worker e conserva o endereço informado', async () => {
  let reads = 0
  let submitted = false
  fixture((path) => {
    const change = { target_masked: 'n•••@sgi.example', state: 'pending_verification' }
    if (path.endsWith('/identity-changes')) {
      submitted = true
      return ok({ ...change, revision: 7 })
    }
    if (submitted && path.endsWith('?view=management')) {
      reads++
      return ok({
        ...account,
        identity_change:
          reads === 1
            ? { ...change, delivery: 'pending' }
            : { ...change, delivery: 'failed', state: 'failed' },
      })
    }
  })
  show({ mode: 'change', id: aid })
  await screen.findByLabelText('Novo e-mail de acesso')
  set('Novo e-mail de acesso', 'novo@sgi.example')
  click('Enviar verificação')
  expect(await screen.findByText('Envio em fila')).toBeVisible()
  expect(await screen.findByText('Falha no envio', {}, { timeout: 5000 })).toBeVisible()
  expect(screen.getByLabelText('Novo e-mail de acesso')).toHaveValue('novo@sgi.example')
})
test('desativação exibe o impacto e confirma a vacância que o servidor registrou', async () => {
  fixture((path, req) => {
    if (path.endsWith('?view=management')) return ok({ ...account, lead_impact: true })
    if (req.method === 'PATCH') {
      expect(JSON.parse(String(req.body)).expected_lead).toBe(true)
      return ok({
        id: aid,
        revision: 8,
        state: 'inactive',
        login_enabled: false,
        lead_vacated: true,
      })
    }
  })
  show({ mode: 'detail', id: aid })
  await title(account.full_name)
  click('Desativar acesso')
  expect(screen.getByText(/ficará sem titular/)).toBeVisible()
  click('Confirmar desativação')
  expect(await screen.findByText(/ficou sem titular/)).toBeVisible()
})
