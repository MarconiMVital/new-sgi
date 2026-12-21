// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { DirectoryScreen, DirectoryWorkspace } from '@/components/directory/workspace'
import { openDirectory, type DirectoryPage } from '@/components/directory/page'
import Page from '@/app/workspace/[...path]/page'
import { workspaceSession } from '@/lib/auth/page'
import type { DirectoryAccess } from '@/lib/directory/contracts'
import { UnitForm, EmployeeForm } from '@/components/directory/forms'
import { CommandFeedback } from '@/components/directory/fields'
import { upgradeListLocation } from '@/components/ui/list-navigation'

vi.mock('@/lib/auth/page', () => ({ workspaceSession: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw Error(url)
  },
  notFound: () => {
    throw Error('404')
  },
}))
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: React.ComponentProps<'a'>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}))
const uid = '661933ff-eb3b-48c3-8f57-6731063fa139',
  did = '623e6711-eec3-475b-9e84-3293b63f4237',
  eid = '79ac1691-2169-448c-b574-95b73109df2a'
const scope = {
  context: '01a3d636-49cf-4dc1-8cc5-c08766cb7599',
  company_name: 'Matriz de teste',
  employee_name: 'Maria Silva',
  unit_id: uid,
  org_id: uid,
  role: 'member' as const,
}
const admin = { admin: true, employee_read: true, employee_write: true },
  rh = { ...admin, admin: false },
  member = { admin: false, employee_read: false, employee_write: false }
const city = { code: '3550308', name: 'São Paulo', uf: 'SP' }
const unit = { id: uid, revision: 3, name: 'Unidade Sul', kind: 'branch' as const, city }
const finance = { id: did, name: 'Financeiro', is_finance: true }
const person = {
  id: eid,
  full_name: 'Maria Silva',
  revision: 2,
  unit_id: uid,
  unit_name: unit.name,
  department_id: did,
  department_name: finance.name,
  department_is_finance: true,
  corporate_email: 'maria@sgi.example',
  account_state: 'none' as const,
}
const ok = (data: unknown, next_cursor: string | null = null) =>
  Response.json({ data, error: null, meta: { next_cursor } })
const fail = (code: string) => Response.json({ error: { code } }, { status: 409 })
function api(
  access: DirectoryAccess = admin,
  respond?: (path: string, req: RequestInit) => Response | undefined,
) {
  const mock = vi.fn((url: string, req: RequestInit) => {
    const path = url.replace('/api/v1/', '')
    const custom = respond?.(path, req)
    if (custom) return Promise.resolve(custom)
    if (req.method) return Promise.resolve(ok({ id: uid, revision: 2 }))
    if (path === 'directory/access') return Promise.resolve(ok(access))
    if (path.startsWith('selectors/departments')) return Promise.resolve(ok([finance]))
    if (path.startsWith('selectors/units'))
      return Promise.resolve(ok([{ id: uid, name: unit.name }]))
    if (path.startsWith('selectors/municipalities')) return Promise.resolve(ok([city]))
    if (path.startsWith('units/')) return Promise.resolve(ok(unit))
    if (path.startsWith('employees/'))
      return Promise.resolve(ok({ ...person, department_active: true, lead_impact: false }))
    return Promise.resolve(
      ok(path.startsWith('units') ? [unit] : path.startsWith('employees') ? [person] : []),
    )
  })
  vi.stubGlobal('fetch', mock)
  return mock
}
function show(area: DirectoryPage['area'], mode: DirectoryPage['mode'] = 'list', id?: string) {
  const logout = vi.fn()
  render(
    <DirectoryScreen
      initial={scope}
      page={{ area, mode, id }}
      logout={logout}
      logoutFailed={false}
    />,
  )
  return logout
}
const button = (n: string) => screen.getByRole('button', { name: n })
const click = (n: string) => fireEvent.click(button(n))
const input = (n: string, v: string) =>
  fireEvent.change(screen.getByLabelText(n, { exact: true }), { target: { value: v } })
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  window.history.replaceState(null, '', '/workspace')
})

test('URLs internas exigem sessão e reconhecem somente os destinos do cadastro', async () => {
  vi.mocked(workspaceSession).mockResolvedValue({
    view: { ...scope, role: 'admin' },
    permissions: { admin: true, lead: false, actions: [] },
  })
  for (const [path, mode] of [
    [[], 'list'],
    [['units', 'new'], 'new'],
    [['employees', eid], 'detail'],
    [['units', uid, 'edit'], 'edit'],
  ] as const)
    expect((await Page({ params: Promise.resolve({ path: [...path] }) })).props.page.mode).toBe(
      mode,
    )
  for (const path of [
    ['other'],
    ['units', 'x'],
    ['units', 'new', 'edit'],
    ['departments', did],
    ['units', uid, 'bad'],
    ['units', uid, 'edit', 'more'],
  ])
    await expect(openDirectory(path)).rejects.toThrow('404')
  vi.mocked(workspaceSession).mockResolvedValue(null)
  await expect(openDirectory([])).rejects.toThrow('/login')
  vi.mocked(workspaceSession).mockResolvedValue('unavailable')
  expect((await openDirectory([])).type.name).toBe('AccessUnavailable')
  expect(
    DirectoryWorkspace({
      initial: scope,
      page: { area: 'home', mode: 'list' },
    }).props.renderContent(vi.fn(), true).props.logoutFailed,
  ).toBe(true)
})

test('workspace preserva o membro sem concessões e restringe a navegação de RH', async () => {
  api(member)
  const logout = show('home')
  await screen.findByRole('heading', { name: 'Minha área' })
  click('Sair')
  expect(logout).toHaveBeenCalled()
  cleanup()
  api({ ...member, employee_write: true })
  show('home')
  await screen.findByRole('heading', { name: 'Painel de RH' })
  expect(screen.getAllByRole('link', { name: 'Cadastrar colaborador' })[0]).toHaveAttribute(
    'href',
    '/workspace/employees/new',
  )
  expect(screen.queryByRole('link', { name: 'Unidades' })).toBeNull()
  cleanup()
  api(rh)
  show('units', 'new')
  expect(await screen.findByRole('alert')).toHaveTextContent('Você não tem acesso')
  cleanup()
  api({ ...rh, employee_write: false })
  show('employees', 'new')
  await screen.findByRole('alert')
  cleanup()
  api(admin)
  show('home')
  await screen.findByRole('heading', { name: 'Administração da empresa' })
  expect(screen.getAllByText('Setores').length).toBeGreaterThan(0)
})

test('lista vinculada ao filtro e cursor contempla vazio, falha e retorno ao início', async () => {
  let failing = true
  api(admin, (path) => {
    if (path === 'units') return ok([unit], '2')
    if (path === 'units?cursor=2') return ok([])
    if (path === 'units?q=nome') {
      if (failing) {
        failing = false
        return fail('FEATURE_DISABLED')
      }
      return ok([])
    }
  })
  show('units')
  expect(await screen.findByRole('link', { name: unit.name })).toHaveAttribute(
    'href',
    expect.stringMatching(new RegExp('^/workspace/units/' + uid + '\\?view=')),
  )
  click('Próxima página')
  await screen.findByText('Nenhum registro disponível.')
  click('Primeira página')
  await screen.findByRole('link', { name: unit.name })
  input('Buscar por nome', 'nome')
  click('Buscar')
  await screen.findByRole('alert')
  click('Tentar novamente')
  await screen.findByText('Nenhum resultado para esta busca.')
  click('Limpar filtro')
  await screen.findByRole('link', { name: unit.name })
})
test('filial só grava com município escolhido e revisão vigente; criação retorna sucesso', async () => {
  const f = api()
  show('units', 'new')
  await screen.findByLabelText('Nome')
  click('Salvar unidade')
  expect(screen.getByLabelText('Nome')).toHaveFocus()
  input('Nome', 'Sede Sul')
  click('Salvar unidade')
  expect(screen.getByLabelText('Catálogo de municípios')).toHaveFocus()
  input('Catálogo de municípios', 'São')
  await screen.findByRole('option')
  fireEvent.keyDown(screen.getByLabelText('Catálogo de municípios'), { key: 'ArrowDown' })
  fireEvent.keyDown(screen.getByLabelText('Catálogo de municípios'), { key: 'Enter' })
  click('Salvar unidade')
  await screen.findByRole('heading', { name: 'Unidade salva' })
  const write = f.mock.calls.find((c) => c[1].method === 'POST')
  expect(JSON.parse(String(write?.[1].body))).toEqual({
    name: 'Sede Sul',
    city: city.code,
    kind: 'branch',
  })
  expect(screen.getByRole('link', { name: 'Ver unidades' })).toHaveAttribute(
    'href',
    '/workspace/units',
  )
})
test('edição de filial relê o município após conflito e preserva o rascunho', async () => {
  let conflict = true
  const f = api(admin, (path, req) => {
    if (req.method === 'PATCH' && conflict) {
      conflict = false
      return fail('STALE_REVISION')
    }
    if (!req.method && !conflict && path === 'units/' + uid)
      return ok({
        ...unit,
        city: { code: '3304557', name: 'Rio de Janeiro', uf: 'RJ' },
        revision: 4,
      })
  })
  show('units', 'edit', uid)
  await screen.findByDisplayValue('São Paulo / SP')
  click('Salvar unidade')
  await screen.findByText('Altere um campo antes de salvar.')
  input('Nome', 'Nome corrigido')
  click('Salvar unidade')
  fireEvent.click(await screen.findByRole('button', { name: 'Reabrir cadastro' }))
  await screen.findByText('Revisão atual 4')
  expect(button('Salvar unidade')).toBeDisabled()
  click('Confirmar revisão')
  expect(screen.getByLabelText('Nome')).toHaveValue('Nome corrigido')
  expect(screen.getByLabelText('Catálogo de municípios')).toHaveValue('Rio de Janeiro / RJ')
  expect(f.mock.calls.filter((c) => c[1].method === 'PATCH')).toHaveLength(1)
  click('Salvar unidade')
  await screen.findByRole('heading', { name: 'Unidade salva' })
  const edits = f.mock.calls.filter((c) => c[1].method === 'PATCH')
  expect(JSON.parse(String(edits[0]?.[1].body))).toEqual({ revision: 3, name: 'Nome corrigido' })
  expect(JSON.parse(String(edits[1]?.[1].body))).toEqual({ revision: 4, name: 'Nome corrigido' })
})

test.each([true, false])(
  'mesmas validações cadastrais e recebimento de sucesso (Admin=%s)',
  async (isAdmin) => {
    const f = api(isAdmin ? admin : rh)
    show('employees', 'new')
    await screen.findByRole('option', { name: finance.name })
    const save = isAdmin ? 'Salvar colaborador' : 'Salvar cadastro'
    click(save)
    expect(screen.getByLabelText('Nome completo')).toHaveFocus()
    input('Nome completo', 'Maria Silva')
    input('Unidade', uid)
    input('Setor', did)
    click(save)
    expect(screen.getByLabelText('E-mail corporativo')).toHaveFocus()
    input('E-mail corporativo', 'errado')
    click(save)
    expect(screen.getByLabelText('E-mail corporativo')).toHaveAccessibleDescription(
      'Informe um e-mail corporativo válido.',
    )
    input('E-mail corporativo', 'maria@sgi.example')
    fireEvent.blur(screen.getByLabelText('E-mail corporativo'))
    expect(screen.getByLabelText('E-mail corporativo')).toHaveAttribute('aria-invalid', 'false')
    click(save)
    await screen.findByRole('heading', { name: 'Colaborador cadastrado' })
    expect(
      screen.getByRole('link', { name: isAdmin ? 'Concluir sem conta' : 'Ver colaboradores' }),
    ).toHaveAttribute('href', '/workspace/employees')
    expect(f.mock.calls.filter((c) => c[1].method === 'POST').map((c) => c[0])).toEqual([
      '/api/v1/employees',
    ])
  },
)
test('consulta e edição preservam o setor anterior e não alteram o login', async () => {
  const historical = { ...person, department_active: false, lead_impact: false }
  const f = api(rh, (path) => {
    if (path.startsWith('selectors/departments')) return ok([])
    if (path === 'employees/' + eid + '?view=employment') return ok(historical)
  })
  show('employees', 'edit', eid)
  await screen.findByDisplayValue(person.full_name)
  await screen.findByRole('option', { name: finance.name })
  expect(screen.getByLabelText('Setor')).toHaveAccessibleDescription('Inativo · vínculo histórico')
  click('Salvar cadastro')
  await screen.findByText('Altere um campo antes de salvar.')
  input('Nome completo', 'Maria Lima')
  click('Salvar cadastro')
  await screen.findByRole('heading', { name: 'Cadastro atualizado' })
  expect(JSON.parse(String(f.mock.calls.find((c) => c[1].method === 'PATCH')?.[1].body))).toEqual({
    revision: 2,
    full_name: 'Maria Lima',
  })
  cleanup()
  api({ ...rh, employee_write: false }, (path) =>
    path.includes('?view=employment') ? ok({ ...historical, lead_impact: null }) : undefined,
  )
  show('employees', 'detail', eid)
  await screen.findByRole('heading', { name: person.full_name })
  expect(screen.getByLabelText('Setor')).toHaveValue(finance.name)
  expect(screen.getByLabelText('Setor')).toHaveAccessibleDescription('Inativo · vínculo histórico')
  expect(screen.queryByRole('link', { name: 'Editar colaborador' })).toBeNull()
  cleanup()
  api(rh)
  show('employees')
  await screen.findByRole('link', { name: person.full_name })
  expect(screen.getByRole('link', { name: 'Cadastrar colaborador' })).toBeInTheDocument()
})

test.each([
  ['units', uid, 'Editar filial', 'Nome', 'Salvar unidade', 'Ver unidades'],
  [
    'employees',
    eid,
    'Editar colaborador',
    'Nome completo',
    'Salvar colaborador',
    'Ver colaboradores',
  ],
] as const)(
  'edição de %s mantém a referência de retorno da lista',
  async (area, id, editName, label, saveName, backName) => {
    api()
    const query = '?view=' + crypto.randomUUID()
    const root = '/workspace/' + area
    const detail = root + '/' + id
    const back = root + query + '#entry-' + id
    window.history.replaceState(null, '', detail + query)
    show(area, 'detail', id)
    const edit = await screen.findByRole('link', { name: editName })
    expect(edit).toHaveAttribute('href', detail + '/edit' + query)
    cleanup()
    window.history.replaceState(null, '', edit.getAttribute('href')!)
    show(area, 'edit', id)
    const name = await screen.findByLabelText(label)
    if (area === 'employees')
      expect(screen.getByRole('link', { name: 'Cancelar' })).toHaveAttribute('href', back)
    fireEvent.change(name, { target: { value: 'Nome de teste' } })
    click(saveName)
    expect(await screen.findByRole('link', { name: backName })).toHaveAttribute('href', back)
  },
)

test('só filial apresenta edição; dados legados não inventam município', async () => {
  api()
  show('units', 'detail', uid)
  await screen.findByRole('link', { name: 'Editar filial' })
  cleanup()
  api(admin, (path) =>
    path === 'units/' + uid ? ok({ ...unit, kind: 'headquarters', city: null }) : undefined,
  )
  show('units', 'detail', uid)
  await screen.findByDisplayValue('Não informado')
  expect(screen.queryByRole('link', { name: 'Editar filial' })).toBeNull()
  cleanup()
  show('units', 'edit', uid)
  await screen.findByText('Apenas filiais podem ser editadas nesta tela.')
})
test('seletores paginam e erro do servidor conserva formulário recuperável', async () => {
  let down = true
  api(admin, (p) => {
    if (p.startsWith('selectors/units') && !p.includes('cursor'))
      return ok([{ id: uid, name: unit.name }], 'mais')
    if (p.startsWith('selectors/units') && down) {
      down = false
      return fail('ACTION_FORBIDDEN')
    }
    if (p.startsWith('selectors/units')) return ok([])
  })
  render(<EmployeeForm context={scope.context} admin={false} onSaved={vi.fn()} />)
  await screen.findByRole('option', { name: unit.name })
  input('Unidade', uid)
  click('Mais opções de unidade')
  await screen.findByRole('alert')
  click('Tentar novamente')
  await screen.findByRole('button', { name: 'Primeiras opções de unidade' })
  expect(screen.getByLabelText('Unidade')).toHaveValue(uid)
  click('Primeiras opções de unidade')
  await screen.findByRole('button', { name: 'Mais opções de unidade' })
  cleanup()
  const done = vi.fn()
  render(<UnitForm context={scope.context} company="Empresa" item={unit} onSaved={done} />)
  input('Nome', 'Nova filial')
  click('Salvar unidade')
  await waitFor(() => expect(done).toHaveBeenCalled())
  cleanup()
  render(<CommandFeedback issue={{ message: 'Não permitido' }} />)
  expect(screen.getByRole('alert')).toHaveTextContent('Não permitido')
})

test('RH apenas com escrita corrige os dados que acabou de salvar usando a revisão do recibo', async () => {
  const f = api({ ...member, employee_write: true })
  show('employees', 'new')
  await screen.findByRole('option', { name: finance.name })
  input('Nome completo', 'Ana Lima')
  input('Unidade', uid)
  input('Setor', did)
  input('E-mail corporativo', 'ana@sgi.example')
  click('Salvar cadastro')
  await screen.findByRole('button', { name: 'Corrigir cadastro' })
  click('Corrigir cadastro')
  expect(await screen.findByDisplayValue('Ana Lima')).toBeInTheDocument()
  input('Nome completo', 'Ana Silva')
  click('Salvar cadastro')
  await screen.findByRole('heading', { name: 'Cadastro atualizado' })
  expect(JSON.parse(String(f.mock.calls.find((c) => c[1].method === 'PATCH')?.[1].body))).toEqual({
    revision: 2,
    full_name: 'Ana Silva',
  })
  cleanup()
  show('employees', 'edit', uid)
  await screen.findByText(/A edição exige a revisão/)
  expect(
    f.mock.calls.filter(
      ([path, options]) => path.startsWith('/api/v1/employees') && !options.method,
    ),
  ).toHaveLength(0)
})

test('o retorno do detalhe conserva busca, página e posição no resultado', async () => {
  api()
  window.history.replaceState(null, '', '/workspace/units/' + uid + '?q=Unidade&cursor=segunda')
  upgradeListLocation(scope.context)
  show('units', 'detail', uid)
  const back = await screen.findByRole('link', { name: 'Ver unidades' })
  expect(location.search).toMatch(/^\?view=[a-f0-9-]+$/)
  const path = '/workspace/units' + location.search + '#entry-' + uid
  expect(back).toHaveAttribute('href', path)
  cleanup()
  window.history.replaceState(null, '', path)
  show('units')
  const row = await screen.findByRole('link', { name: unit.name })
  expect(row).toHaveFocus()
  expect(row).toHaveAttribute(
    'href',
    expect.stringMatching(new RegExp('^/workspace/units/' + uid + '\\?view=')),
  )
  expect(row.getAttribute('href')).not.toContain('Unidade')
})

test('uma referência de setor inválida com 422 foca o seletor e conserva o nome', async () => {
  api(rh, (_path, req) =>
    req.method === 'PATCH'
      ? Response.json(
          {
            error: {
              code: 'VALIDATION_FAILED',
              fields: [{ path: 'department_id', code: 'invalid_value' }],
            },
          },
          { status: 422 },
        )
      : undefined,
  )
  show('employees', 'edit', eid)
  await screen.findByDisplayValue(person.full_name)
  input('Nome completo', 'Nome preservado')
  click('Salvar cadastro')
  await screen.findByText('Selecione um setor ativo da empresa.')
  expect(screen.getByLabelText('Setor')).toHaveFocus()
  expect(screen.getByDisplayValue('Nome preservado')).toBeInTheDocument()
})

test('unidade indisponível com 422 relê as opções e aceita a substituição no rascunho', async () => {
  let rejected = false
  const mock = api(admin, (path, req) => {
    if (path.startsWith('selectors/units') && rejected)
      return ok([{ id: eid, name: 'Filial vigente' }])
    if (req.method === 'POST' && !rejected) {
      rejected = true
      return Response.json(
        {
          error: {
            code: 'VALIDATION_FAILED',
            fields: [{ path: 'unit_id', code: 'invalid_value' }],
          },
        },
        { status: 422 },
      )
    }
  })
  show('employees', 'new')
  await screen.findByRole('option', { name: finance.name })
  input('Nome completo', 'Pessoa de teste')
  input('Unidade', uid)
  input('Setor', did)
  input('E-mail corporativo', 'unidade@sgi.example')
  click('Salvar colaborador')
  await screen.findByRole('option', { name: 'Filial vigente' })
  expect(screen.getByLabelText('Unidade')).toHaveFocus()
  expect(screen.getByLabelText('Setor')).toHaveValue(did)
  expect(button('Salvar colaborador')).toBeDisabled()
  input('Unidade', eid)
  click('Salvar colaborador')
  await screen.findByRole('heading', { name: 'Colaborador cadastrado' })
  expect(JSON.parse(String(mock.mock.calls.at(-1)?.[1].body))).toMatchObject({
    unit_id: eid,
    department_id: did,
    full_name: 'Pessoa de teste',
  })
})

test.each(['new', 'edit'] as const)(
  'setor desativado durante %s permite corrigir apenas o seletor e salvar após 409',
  async (mode) => {
    const obsolete = { id: eid, name: 'Setor anterior', is_finance: false }
    const replacement = { id: uid, name: 'Setor vigente', is_finance: false }
    let rejected = false
    const mock = api(rh, (path, req) => {
      if (path.startsWith('selectors/departments'))
        return ok([finance, rejected ? replacement : obsolete])
      if (req.method && !rejected) {
        rejected = true
        return Response.json(
          {
            error: {
              code: 'STATE_CONFLICT',
              fields: [{ path: 'department_id', code: 'invalid_value' }],
            },
          },
          { status: 409 },
        )
      }
    })
    show('employees', mode, mode === 'edit' ? eid : undefined)
    await screen.findByRole('option', { name: obsolete.name })
    input('Nome completo', 'Nome preservado')
    input('Unidade', uid)
    input('Setor', obsolete.id)
    click('Salvar cadastro')
    const sector = await screen.findByRole('combobox', {
      name: 'Setor',
      description: 'Selecione um setor ativo da empresa.',
    })
    expect(sector).toHaveFocus()
    expect(sector).toHaveValue('')
    expect(screen.getByLabelText('Nome completo')).toHaveValue('Nome preservado')
    expect(screen.getByLabelText('Unidade')).toHaveValue(uid)
    expect(screen.queryByRole('button', { name: 'Reabrir cadastro' })).toBeNull()
    expect(screen.queryByText(/solicite a revisão a alguém/)).toBeNull()
    expect(button('Salvar cadastro')).toBeDisabled()
    fireEvent.submit(sector.closest('form')!)
    await screen.findByRole('option', { name: replacement.name })
    expect(screen.queryByRole('option', { name: obsolete.name })).toBeNull()
    input('Setor', replacement.id)
    expect(sector).toHaveAttribute('aria-invalid', 'false')
    expect(mock.mock.calls.filter(([, req]) => req.method)).toHaveLength(1)
    click('Salvar cadastro')
    await screen.findByRole('heading', {
      name: mode === 'edit' ? 'Cadastro atualizado' : 'Colaborador cadastrado',
    })
    const commands = mock.mock.calls.filter(([, req]) => req.method).map(([, req]) => req)
    expect(commands).toHaveLength(2)
    expect(commands[1]?.method).toBe(mode === 'edit' ? 'PATCH' : 'POST')
    expect(JSON.parse(String(commands[1]?.body))).toMatchObject({
      full_name: 'Nome preservado',
      department_id: replacement.id,
      ...(mode === 'edit' ? { revision: person.revision } : { unit_id: uid }),
    })
    expect(new Headers(commands[0]?.headers).get('Idempotency-Key')).not.toBe(
      new Headers(commands[1]?.headers).get('Idempotency-Key'),
    )
    const detailReads = mock.mock.calls.filter(
      ([url, req]) => !req.method && url.includes('/employees/'),
    )
    expect(detailReads).toHaveLength(mode === 'edit' ? 1 : 0)
  },
)

test('setor protegido mantém ação desabilitada com o motivo e somente Admin pode desativar um setor comum', async () => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true
      },
    },
    close: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false
      },
    },
  })
  let active = true,
    conflict = true
  const mock = api(admin, (path, req) => {
    if (path.startsWith('departments?') || path === 'departments')
      return ok([
        { ...finance, is_active: true, revision: 1 },
        { id: uid, name: 'Projetos', is_finance: false, is_active: active, revision: 2 },
        { id: eid, name: 'Legado', is_finance: false, is_active: false, revision: 2 },
      ])
    if (path.includes('/deactivations') && req.method === 'POST') {
      if (conflict) {
        conflict = false
        return fail('STALE_REVISION')
      }
      active = false
      return ok({ id: uid, revision: 3 })
    }
  })
  window.history.replaceState(null, '', '/workspace/departments?q=Setor&cursor=segunda')
  upgradeListLocation(scope.context)
  show('departments')
  const protectedRow = await screen.findByRole('row', { name: /Financeiro/ })
  const protectedAction = within(protectedRow).getByRole('button', { name: 'Desativar' })
  expect(protectedAction).toBeDisabled()
  expect(protectedAction).toHaveAccessibleDescription(
    'O Financeiro é um setor protegido da empresa.',
  )
  const trigger = within(screen.getByRole('row', { name: /Projetos/ })).getByRole('button', {
    name: 'Desativar',
  })
  fireEvent.click(trigger)
  const dialog = await screen.findByRole('dialog', { name: 'Desativar setor?' })
  expect(button('Cancelar')).toHaveFocus()
  fireEvent(dialog, new Event('cancel', { cancelable: true }))
  expect(trigger).toHaveFocus()
  fireEvent.click(trigger)
  click('Cancelar')
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(trigger)
  click('Desativar setor')
  await screen.findByRole('button', { name: 'Reabrir cadastro' })
  expect(button('Desativar setor')).toBeDisabled()
  click('Reabrir cadastro')
  const refreshed = await screen.findByRole('row', { name: /Projetos/ })
  fireEvent.click(within(refreshed).getByRole('button', { name: 'Desativar' }))
  click('Desativar setor')
  expect(await screen.findByText('Setor desativado.')).not.toHaveFocus()
  expect(screen.getByLabelText('Buscar por nome')).toHaveValue('Setor')
  expect(window.location.search).toMatch(/^\?view=[a-f0-9-]+$/)
  const row = await screen.findByRole('row', { name: /Projetos/ })
  expect(row).toHaveTextContent('Inativo')
  const writes = mock.mock.calls.filter(([, request]) => request.method === 'POST')
  expect(JSON.parse(String(writes[0]?.[1].body))).toEqual({ revision: 2 })
  cleanup()
  api(rh)
  show('departments')
  await screen.findByText('Você não tem acesso a esta ação.')
})
test('criação de setor só envia o nome e permite retomar após erro de validação', async () => {
  let accepted = false
  const mock = api(admin, (_path, req) => {
    if (req.method === 'POST' && !accepted) {
      accepted = true
      return Response.json(
        { error: { code: 'VALIDATION_FAILED', fields: [{ path: 'name', code: 'invalid_value' }] } },
        { status: 422 },
      )
    }
  })
  show('departments', 'new')
  await screen.findByRole('heading', { name: 'Novo setor' })
  click('Salvar setor')
  expect(screen.getByLabelText('Nome')).toHaveFocus()
  input('Nome', 'Projetos')
  click('Salvar setor')
  expect(await screen.findByText('Confira o nome informado.')).toBeInTheDocument()
  click('Salvar setor')
  await screen.findByRole('heading', { name: 'Setor cadastrado' })
  expect(screen.getByRole('link', { name: 'Ver setores' })).toHaveAttribute(
    'href',
    '/workspace/departments',
  )
  const sent = mock.mock.calls.find(([, request]) => request.method === 'POST')
  expect(JSON.parse(String(sent?.[1].body))).toEqual({ name: 'Projetos' })
})

test('busca global de referências conserva seleção e percorre resultados com teclado', async () => {
  const other = { id: eid, name: 'Unidade Norte' }
  const f = api(rh, (p) =>
    p.startsWith('selectors/units') && p.includes('q=Nor') ? ok([other]) : undefined,
  )
  render(<EmployeeForm context={scope.context} admin={false} onSaved={vi.fn()} />)
  await screen.findByRole('option', { name: unit.name })
  input('Unidade', uid)
  click('Buscar unidade')
  const search = screen.getByLabelText('Buscar unidade por nome')
  expect(search).toHaveFocus()
  fireEvent.change(search, { target: { value: 'Nor' } })
  await screen.findByRole('option', { name: other.name })
  expect(screen.getByLabelText('Unidade')).toHaveValue(uid)
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  expect(search).toHaveFocus()
  expect(screen.getByRole('option', { name: other.name })).toHaveAttribute('aria-selected', 'true')
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(screen.getByLabelText('Unidade')).toHaveValue(other.id)
  click('Buscar unidade')
  fireEvent.keyDown(screen.getByLabelText('Buscar unidade por nome'), { key: 'Escape' })
  expect(button('Buscar unidade')).toHaveFocus()
  expect(screen.getByLabelText('Unidade')).toHaveValue(other.id)
  expect(f.mock.calls.some(([path]) => path.includes('q=Nor'))).toBe(true)
})

test.each([true, false])('transferência explicita o efeito da titularidade (%s)', async (lead) => {
  const other = { id: did, name: 'Filial de ensaio' }
  const mock = api(admin, (path, req) => {
    if (path.includes('?view=employment'))
      return ok({ ...person, department_active: true, lead_impact: lead })
    if (path.startsWith('selectors/units')) return ok([{ id: uid, name: unit.name }, other])
    if (req.method === 'PATCH') return ok({ id: eid, revision: 3, lead_vacated: lead })
  })
  show('employees', 'edit', eid)
  await screen.findByRole('option', { name: other.name })
  input('Unidade', did)
  if (lead) {
    expect(screen.getByText(/encerrará a designação/)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Cancelar' })).toHaveAttribute(
      'href',
      '/workspace/employees#entry-' + eid,
    )
    input('Unidade', uid)
    expect(screen.queryByText(/encerrará a designação/)).toBeNull()
    input('Unidade', did)
  } else expect(screen.queryByText(/encerrará a designação/)).toBeNull()
  click(lead ? 'Confirmar transferência' : 'Salvar colaborador')
  await screen.findByRole('heading', { name: 'Cadastro atualizado' })
  expect(
    JSON.parse(String(mock.mock.calls.find((c) => c[1].method === 'PATCH')?.[1].body)),
  ).toEqual({
    revision: 2,
    unit_id: did,
    expected_lead: lead,
  })
  expect(!!screen.queryByText('A função de Gestor Geral ficou sem titular.')).toBe(lead)
})
test('trocar de setor revalida e-mail sem apagar os erros de outros campos', async () => {
  api(admin, (path) =>
    path.startsWith('selectors/departments')
      ? ok([finance, { id: eid, name: 'Operações', is_finance: false }])
      : undefined,
  )
  show('employees', 'new')
  await screen.findByRole('option', { name: finance.name })
  click('Salvar colaborador')
  input('Setor', did)
  expect(screen.getByLabelText('E-mail corporativo')).toHaveAccessibleDescription(
    'O Financeiro exige um e-mail corporativo válido.',
  )
  input('Setor', eid)
  expect(screen.getByLabelText('E-mail corporativo')).toHaveAttribute('aria-invalid', 'false')
  expect(screen.getByLabelText('Nome completo')).toHaveAttribute('aria-invalid', 'true')
})

test('requer nova leitura quando a designação muda durante a transferência', async () => {
  const location = { id: did, name: 'Outra unidade' }
  let writes = 0
  const apiMock = api(admin, (path, req) => {
    if (path.startsWith('selectors/units')) return ok([{ id: uid, name: unit.name }, location])
    if (req.method === 'PATCH')
      return ++writes === 1
        ? fail('LEAD_CONFLICT')
        : ok({ id: eid, revision: 4, lead_vacated: true })
    if (writes && path === 'employees/' + eid + '?view=employment')
      return ok({
        ...person,
        revision: 3,
        department_active: true,
        lead_impact: true,
        corporate_email: 'atual@sgi.example',
      })
  })
  show('employees', 'edit', eid)
  await screen.findByRole('option', { name: location.name })
  input('Nome completo', 'Nome editado')
  input('Unidade', did)
  click('Salvar colaborador')
  expect(await screen.findByRole('button', { name: 'Reabrir cadastro' })).toBeVisible()
  expect(button('Salvar colaborador')).toBeDisabled()
  expect(screen.queryByText('A função de Gestor Geral ficou sem titular.')).toBeNull()
  expect(apiMock.mock.calls.filter(([, req]) => req.method === 'PATCH')).toHaveLength(1)
  click('Reabrir cadastro')
  expect(await screen.findByText('Titular')).toBeVisible()
  click('Confirmar revisão')
  expect(writes).toBe(1)
  expect(screen.getByLabelText('Nome completo')).toHaveValue('Nome editado')
  expect(screen.getByLabelText('E-mail corporativo')).toHaveValue('atual@sgi.example')
  click('Confirmar transferência')
  await screen.findByRole('heading', { name: 'Cadastro atualizado' })
  const edits = apiMock.mock.calls.filter(([, req]) => req.method === 'PATCH')
  expect(JSON.parse(String(edits[1]?.[1].body))).toEqual({
    revision: 3,
    full_name: 'Nome editado',
    expected_lead: true,
    unit_id: did,
  })
})

test('escrita sem leitura conserva correção de colaborador e bloqueia revisão fora do escopo', async () => {
  const f = api({ ...member, employee_write: true }, (_, req) =>
    req.method === 'PATCH' ? fail('STALE_REVISION') : undefined,
  )
  show('employees', 'new')
  await screen.findByRole('option', { name: finance.name })
  input('Nome completo', 'Ana Lima')
  input('Unidade', uid)
  input('Setor', did)
  input('E-mail corporativo', 'ana@sgi.example')
  click('Salvar cadastro')
  fireEvent.click(await screen.findByRole('button', { name: 'Corrigir cadastro' }))
  input('Nome completo', 'Ana Silva')
  click('Salvar cadastro')
  expect(await screen.findByText(/solicite a revisão a alguém/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Reabrir cadastro' })).toBeNull()
  expect(button('Salvar cadastro')).toBeDisabled()
  expect(screen.getByLabelText('Nome completo')).toHaveValue('Ana Silva')
  fireEvent.submit(screen.getByLabelText('Nome completo').closest('form')!)
  expect(f.mock.calls.filter(([, req]) => req.method === 'PATCH')).toHaveLength(1)
  expect(f.mock.calls.some(([url, req]) => !req.method && url.includes('/employees/'))).toBe(false)
})
