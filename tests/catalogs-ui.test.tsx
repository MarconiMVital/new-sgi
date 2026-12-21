// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { CatalogScreen } from '@/components/catalogs/workspace'
import { catalogPage, type CatalogPage } from '@/components/catalogs/routes'
import { openDirectory } from '@/components/directory/page'
import { directoryLinks } from '@/components/directory/navigation'
import { pageSession } from '@/lib/auth/page'
import type { Project, VehicleKind } from '@/lib/catalogs/contracts'
import type { SessionPermissions } from '@/lib/permissions/contracts'

vi.mock('@/lib/auth/page', () => ({ pageSession: vi.fn() }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw Error('404')
  },
  redirect: (s: string) => {
    throw Error(s)
  },
}))
const first = '2ad2bc57-1449-4005-9dfe-92e23e1035b3',
  second = '77065346-2e4d-45c1-a0d8-31070b0b263a',
  third = 'e1b3db4e-343c-48e4-86ae-3ab9dc6d91ee'
const initial = {
  context: first,
  role: 'admin' as const,
  org_id: first,
  unit_id: first,
  employee_name: 'Pessoa de teste',
  company_name: 'Empresa de teste',
}
const customer = { id: second, name: 'Cliente Alfa', revision: 2 },
  project: Project = {
    id: first,
    code: 'P-104',
    label: 'Obra',
    client_id: second,
    client_name: 'Cliente Alfa',
    is_internal: false,
    first_used_at: null,
    revision: 3,
  }
const entry = (kind: VehicleKind) => ({
  id: kind === 'vehicle_type' ? first : second,
  kind,
  code: 'codigo',
  label: kind === 'vehicle_type' ? 'Automóvel' : 'Próprio',
  is_active: true,
  revision: 2,
})
const ok = (data: unknown, next_cursor: string | null = null) =>
  Response.json({ data, meta: { next_cursor } })
const failure = (code: string, fields?: object[]) =>
  Response.json({ error: { code, fields } }, { status: 409 })
function api(override?: (path: string, req: RequestInit) => Response | undefined) {
  const f = vi.fn(async (url: string, req: RequestInit) => {
    const p = url.replace('/api/v1/', '')
    const custom = override?.(p, req)
    if (custom) return custom
    if (req.method) return ok({ id: first, revision: 3 })
    if (p.startsWith('selectors/clients?')) return ok([{ id: second, name: customer.name }])
    if (p.startsWith('selectors/municipalities?'))
      return ok([
        { code: '2201903', name: 'Bom Jesus', uf: 'PI' },
        { code: '4302303', name: 'Bom Jesus', uf: 'RS' },
      ])
    if (p.startsWith('clients/')) return ok(customer)
    if (p.startsWith('clients')) return ok([customer])
    if (p.startsWith('projects/')) return ok(project)
    if (p.startsWith('projects')) return ok([project])
    return ok([entry(p.includes('ownership') ? 'ownership' : 'vehicle_type')])
  })
  vi.stubGlobal('fetch', f)
  return f
}
function show(page: CatalogPage, permissions?: SessionPermissions) {
  return render(
    <CatalogScreen
      initial={initial}
      page={page}
      logout={() => {}}
      logoutFailed={false}
      permissions={permissions}
    />,
  )
}
function button(name: string) {
  return screen.getByRole('button', { name })
}
function click(name: string) {
  fireEvent.click(button(name))
}
function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } })
}
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
  window.history.replaceState(null, '', '/')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('workspace reconhece somente rotas de cadastro válidas e conserva a sessão verificada', async () => {
  vi.mocked(pageSession).mockResolvedValue(initial)
  for (const route of [
    [],
    ['clients'],
    ['projects'],
    ['projects', 'new'],
    ['clients', second],
    ['vehicle-catalogs'],
    ['municipalities'],
  ]) {
    expect((await openDirectory(['catalogs', ...route])).props.page).toEqual(catalogPage(route))
  }
  for (const route of [
    ['absent'],
    ['clients', 'malformado'],
    ['projects', 'new', 'extra'],
    ['municipalities', 'new'],
  ]) {
    expect(catalogPage(route)).toBe(null)
    await expect(openDirectory(['catalogs', ...route])).rejects.toThrow('404')
  }
  expect(
    directoryLinks({ admin: false, employee_read: false, employee_write: false }, true).some(
      (link) => link.path === '/workspace/catalogs',
    ),
  ).toBe(true)
})
test('hub mostra apenas ações concedidas e impede a abertura direta sem o grant correto', () => {
  const rights: SessionPermissions = {
    admin: false,
    lead: false,
    actions: [
      {
        permission: 'client.manage',
        scope: 'org',
        unit_id: null,
        unit_name: null,
        group_name: 'Clientes',
        group_id: third,
      },
    ],
  }
  show({ area: 'home' }, rights)
  expect(screen.getByRole('link', { name: /Novo cliente/ })).toBeInTheDocument()
  expect(screen.queryByText('Novo projeto')).toBeNull()
  expect(screen.queryByText('Catálogos veiculares')).toBeNull()
  cleanup()
  show({ area: 'projects', mode: 'new' }, rights)
  expect(screen.getByRole('alert')).toHaveTextContent('Você não tem acesso')
  cleanup()
  show({ area: 'home' })
  expect(screen.getByText('Frota e endereço')).toBeInTheDocument()
})
test('cria cliente, rejeita nome em branco e edita mantendo a revisão', async () => {
  const f = api()
  show({ area: 'clients', mode: 'new' })
  click('Salvar cliente')
  expect(screen.getByLabelText('Nome do cliente')).toHaveFocus()
  type('Nome do cliente', ' Beta ')
  click('Salvar cliente')
  await screen.findByText('Cliente cadastrado')
  expect(f.mock.calls.find(([, r]) => r.method === 'POST')?.[1].body).toBe('{"name":"Beta"}')
  cleanup()
  show({ area: 'clients', mode: 'edit', id: second })
  await screen.findByDisplayValue('Cliente Alfa')
  type('Nome do cliente', 'Alfa alterado')
  click('Salvar cliente')
  await screen.findByText('Cliente atualizado')
  expect(f.mock.calls.find(([, r]) => r.method === 'PATCH')?.[1].body).toContain('"revision":2')
})
test('listar clientes e projetos retorna à edição pelos IDs dos cadastros', async () => {
  api()
  show({ area: 'clients', mode: 'list' })
  expect(await screen.findByRole('link', { name: 'Cliente Alfa' })).toHaveAttribute(
    'href',
    '/workspace/catalogs/clients/' + second,
  )
  cleanup()
  show({ area: 'projects', mode: 'list' })
  await screen.findByRole('link', { name: 'P-104' })
  type('Buscar por código, nome ou cliente', 'Obra')
  click('Buscar')
  expect(await screen.findByRole('link', { name: 'P-104' })).toHaveAttribute(
    'href',
    '/workspace/catalogs/projects/' + first + '?q=Obra',
  )
  expect(screen.getByText('Cliente Alfa')).toBeInTheDocument()
})
test('projeto externo verifica duplicidade e troca para interno sem herdar o cliente', async () => {
  const f = api()
  show({ area: 'projects', mode: 'new' })
  click('Salvar projeto')
  expect(screen.getByLabelText('Código')).toHaveFocus()
  type('Código', ' P-104 ')
  type('Nome', 'Teste')
  await screen.findByRole('option', { name: 'Cliente Alfa' })
  type('Cliente obrigatório', second)
  click('Verificar código Consultar projeto em uso')
  expect(await screen.findByText('Código já utilizado')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Consultar cadastro' })).toHaveAttribute(
    'href',
    '/workspace/catalogs/projects/' + first,
  )
  click('Voltar à edição')
  expect(screen.getByLabelText('Código')).toHaveFocus()
  fireEvent.click(screen.getByLabelText('Projeto interno'))
  expect(screen.getByLabelText('Cliente')).toBeDisabled()
  fireEvent.click(screen.getByLabelText('Projeto interno'))
  click('Salvar projeto')
  expect(await screen.findByText('Selecione um cliente cadastrado.')).toBeInTheDocument()
  fireEvent.click(screen.getByLabelText('Projeto interno'))
  click('Salvar projeto')
  await screen.findByText('Projeto cadastrado')
  const write = f.mock.calls.find(([, r]) => r.method === 'POST')
  expect(JSON.parse(String(write?.[1].body))).toEqual({
    code: 'P-104',
    label: 'Teste',
    is_internal: true,
    client_id: null,
  })
})
test('conflito durante o salvamento remete ao registro real e uma primeira utilização bloqueia só cliente e classificação', async () => {
  const f = api((p, r) =>
    r.method === 'POST'
      ? failure('PROJECT_CODE_TAKEN')
      : !r.method && p === 'projects/' + first
        ? ok({ ...project, first_used_at: '2026-12-21T09:00:00.000Z' })
        : undefined,
  )
  show({ area: 'projects', mode: 'new' })
  type('Código', 'P-104')
  type('Nome', 'Teste')
  await screen.findByRole('option', { name: 'Cliente Alfa' })
  type('Cliente obrigatório', second)
  click('Salvar projeto')
  await screen.findByText('Código já utilizado')
  expect(screen.getByRole('alert')).toHaveTextContent('já possui o projeto P-104')
  cleanup()
  show({ area: 'projects', mode: 'edit', id: first })
  await screen.findByText('Primeiro vínculo')
  expect(screen.getByLabelText('Projeto interno')).toBeDisabled()
  expect(screen.getByLabelText('Cliente')).toBeDisabled()
  type('Nome', 'Novo nome')
  click('Salvar projeto')
  await screen.findByText('Projeto atualizado')
  expect(
    JSON.parse(String(f.mock.calls.find(([, r]) => r.method === 'PATCH')?.[1].body)),
  ).toMatchObject({ revision: 3, label: 'Novo nome', client_id: second })
})
test('um tipo persistido é preservado quando uma modalidade falha e a repetição usa a mesma chave', async () => {
  let attempts = 0
  const f = api((p, r) =>
    r.method === 'POST' && p.endsWith('/ownership') && attempts++ === 0
      ? failure('DEPENDENCY_UNAVAILABLE')
      : undefined,
  )
  show({ area: 'vehicle-catalogs' })
  click('Salvar opções')
  expect(screen.getByLabelText('Tipo de veículo')).toHaveFocus()
  type('Tipo de veículo', 'Furgão')
  type('Modalidade de propriedade', 'Consórcio')
  click('Salvar opções')
  await screen.findByText('Opções salvas')
  expect(screen.getByLabelText('Tipo de veículo')).toHaveValue('')
  expect(screen.getByLabelText('Modalidade de propriedade')).toHaveValue('Consórcio')
  click('Salvar opções')
  await screen.findByRole('heading', { name: 'Opções cadastradas' })
  const mutations = f.mock.calls.filter(([, r]) => r.method === 'POST')
  expect(mutations.map(([p]) => p.split('/').at(-1))).toEqual([
    'vehicle_type',
    'ownership',
    'ownership',
  ])
  expect(new Headers(mutations[1]?.[1].headers).get('idempotency-key')).toEqual(
    new Headers(mutations[2]?.[1].headers).get('idempotency-key'),
  )
})
test('edição de opção confirma desativação e conserva o rótulo no catálogo', async () => {
  let active = true,
    label = 'Automóvel'
  api((p, r) => {
    if (!p.includes('/vehicle_type')) return
    if (r.method === 'PATCH') {
      const body = JSON.parse(String(r.body))
      label = body.label ?? label
      active = body.is_active ?? active
      return ok({ id: first, revision: 3 })
    }
    return ok([{ ...entry('vehicle_type'), label, is_active: active }])
  })
  show({ area: 'vehicle-catalogs' })
  await screen.findByText('Gerenciar tipos')
  fireEvent.click(screen.getByText('Gerenciar tipos'))
  click('Editar Automóvel')
  type('Nome da opção · Automóvel', '')
  click('Salvar nome')
  expect(screen.getByLabelText('Nome da opção · Automóvel')).toHaveFocus()
  type('Nome da opção · Automóvel', 'Sedã')
  click('Salvar nome')
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Sedã' }))
  click('Desativar opção')
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' })).toHaveFocus()
  click('Cancelar')
  click('Desativar opção')
  click('Confirmar desativação')
  await screen.findByText('Inativa')
})
test('município é escolhido da busca por nome e UF e conserva o código do homônimo', async () => {
  const f = api()
  show({ area: 'municipalities' })
  fireEvent.click(screen.getByText('Filtrar por UF'))
  type('UF', 'RS')
  type('Município', 'Bom Jesus')
  await screen.findByRole('option', { name: /Bom Jesus \/ RS/ })
  expect(f.mock.calls.some(([p]) => p.includes('purpose=unit&uf=RS'))).toBe(true)
  const combo = screen.getByRole('combobox', { name: 'Município' })
  fireEvent.keyDown(combo, { key: 'ArrowDown' })
  fireEvent.keyDown(combo, { key: 'ArrowDown' })
  fireEvent.keyDown(combo, { key: 'Enter' })
  await screen.findByText('Código IBGE · 4302303')
  expect(screen.getByRole('link', { name: 'Concluir' })).toHaveAttribute(
    'href',
    '/workspace/catalogs',
  )
  click('Alterar município')
  expect(screen.getByLabelText('Município')).toHaveValue('Bom Jesus / RS')
})
test('detalhe indisponível oferece resultado seguro e retry de consulta recuperável', async () => {
  let n = 0
  api((p) =>
    p === 'clients/' + first && n++ === 0 ? failure('DEPENDENCY_UNAVAILABLE') : undefined,
  )
  show({ area: 'clients', mode: 'edit', id: first })
  fireEvent.click(await screen.findByRole('button', { name: 'Tentar novamente' }))
  await screen.findByDisplayValue('Cliente Alfa')
})

test('catálogo aceita só uma categoria e preserva a navegação entre páginas das opções', async () => {
  const f = api((p, r) => {
    if (r.method || !p.includes('vehicle_type')) return
    return p.includes('cursor=seguinte')
      ? ok([{ ...entry('vehicle_type'), label: 'Histórica', is_active: false }])
      : ok([entry('vehicle_type')], 'seguinte')
  })
  show({ area: 'vehicle-catalogs' })
  type('Tipo de veículo', 'Furgão')
  click('Salvar opções')
  await screen.findByRole('heading', { name: 'Opções cadastradas' })
  expect(f.mock.calls.filter(([, r]) => r.method === 'POST')).toHaveLength(1)
  click('Gerenciar opções')
  fireEvent.click(await screen.findByText('Gerenciar tipos'))
  click('Próxima página')
  await screen.findByText('Histórica')
  click('Primeira página')
  await screen.findByRole('button', { name: 'Editar Automóvel' })
  click('Editar Automóvel')
  click('Cancelar edição')
  expect(screen.queryByLabelText('Nome da opção · Automóvel')).toBeNull()
})

test('a busca somente por UF comunica a espera, permite repetir a falha e exibe os resultados', async () => {
  let attempts = 0
  const f = api((p) =>
    p.includes('purpose=unit&uf=RS') && attempts++ === 0
      ? failure('DEPENDENCY_UNAVAILABLE')
      : undefined,
  )
  show({ area: 'municipalities' })
  fireEvent.click(screen.getByText('Filtrar por UF'))
  type('UF', 'RS')
  expect(screen.getByRole('status')).toHaveTextContent('Carregando')
  fireEvent.click(await screen.findByRole('button', { name: 'Tentar novamente' }))
  await screen.findByRole('option', { name: /Bom Jesus \/ RS/ })
  expect(f.mock.calls.map(([path]) => path)).toEqual(
    Array(2).fill('/api/v1/selectors/municipalities?q=&purpose=unit&uf=RS'),
  )
})

test('cada editor veicular simultâneo associa rótulo e erro ao campo da sua categoria', async () => {
  api()
  show({ area: 'vehicle-catalogs' })
  fireEvent.click(await screen.findByText('Gerenciar tipos'))
  fireEvent.click(await screen.findByText('Gerenciar modalidades'))
  click('Editar Automóvel')
  click('Editar Próprio')
  const typeInput = screen.getByLabelText('Nome da opção · Automóvel')
  const ownershipInput = screen.getByLabelText('Nome da opção · Próprio')
  expect(typeInput.id).not.toBe(ownershipInput.id)
  for (const input of [typeInput, ownershipInput]) {
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.submit(input.closest('form')!)
    expect(input).toHaveAccessibleDescription('Informe o nome da opção.')
    expect(input).toHaveFocus()
  }
  expect(typeInput.getAttribute('aria-describedby')).not.toBe(
    ownershipInput.getAttribute('aria-describedby'),
  )
})
