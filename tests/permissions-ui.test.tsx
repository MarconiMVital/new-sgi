// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  EffectivePermissions,
  PermissionsScreen,
  type PermissionsPage,
} from '@/components/permissions/workspace'
import { openDirectory } from '@/components/directory/page'
import { workspaceSession } from '@/lib/auth/page'
import type { Group, Member } from '@/lib/permissions/contracts'

vi.mock('@/lib/auth/page', () => ({ workspaceSession: vi.fn() }))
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
  unit_id: third,
  employee_name: 'Diego Ramos',
  company_name: 'Horizonte Operações',
}
const person: Member = {
  id: second,
  full_name: 'Paulo Reis',
  unit_id: third,
  unit_name: 'Campinas',
  revision: 5,
  state: 'active',
  login_enabled: true,
}
const holder: Member = { ...person, id: first, full_name: 'Rafael Lima', unit_name: 'Matriz' }
const team: Group = {
  id: third,
  name: 'Avaliação financeira',
  revision: 1,
  protected: false,
  exclusive_lead: false,
  template_code: null,
  deactivated: false,
  member_count: 1,
  lead_account_id: null,
  waiting_count: null,
  grants: [{ permission: 'allowance.decide', scope: 'org', unit_id: null }],
}
const lead: Group = {
  ...team,
  protected: true,
  exclusive_lead: true,
  lead_account_id: first,
  waiting_count: 2,
}
const cat = [
  { code: 'service.write', scopes: ['unit', 'org'] },
  { code: 'allowance.decide', scopes: ['org'] },
]
const ok = (data: unknown, next_cursor: string | null = null) =>
  Response.json({ data, meta: { next_cursor } })
const failure = (code: string) => Response.json({ error: { code } }, { status: 409 })
function api(custom?: (p: string, req: RequestInit) => Response | undefined) {
  const fetcher = vi.fn(async (url: string, req: RequestInit) => {
    const path = url.replace('/api/v1/', '')
    const res = custom?.(path, req)
    if (res) return res
    const payload = { id: third, revision: 2 }
    if (req.method) {
      if (path.endsWith('/administrator'))
        return ok({ ...payload, id: second, administrator: req.method === 'PUT' })
      if (path.endsWith('/lead'))
        return ok({
          ...payload,
          lead_account_id: JSON.parse(String(req.body)).next_member_id,
          waiting_count: 2,
        })
      if (path.includes('/members/'))
        return ok({ ...payload, account_id: second, group_id: third, active: req.method === 'PUT' })
      return ok(payload)
    }
    if (path === 'permissions') return ok(cat)
    if (path === 'permissions/financial-summary') return ok({ missing_report_read: 1 })
    if (path.startsWith('accounts/administrators'))
      return ok([{ ...holder, can_remove: false, removal_block: 'last_admin' }])
    if (path.startsWith('selectors/accounts')) return ok([person])
    if (path.startsWith('units?'))
      return ok([
        { id: third, name: 'Campinas', kind: 'branch', revision: 1, city: null },
        { id: first, name: 'Central', kind: 'headquarters', revision: 1, city: null },
      ])
    if (path.startsWith('units/'))
      return ok({ id: third, name: 'Campinas', kind: 'branch', revision: 1, city: null })
    if (path === 'groups/lead') return ok(lead)
    if (path.includes('/members')) return ok([holder])
    if (path === 'groups/' + third) return ok(team)
    return ok([team])
  })
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
function show(mode: PermissionsPage['mode'], id?: string, admin = true) {
  return render(
    <PermissionsScreen
      initial={initial}
      page={{ mode, id }}
      admin={admin}
      logout={vi.fn()}
      logoutFailed={false}
    />,
  )
}
const button = (name: string) => screen.getByRole('button', { name })
const click = (n: string) => fireEvent.click(button(n))
function select(label: string, id = second) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value: id } })
}
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})
test('as rotas de permissões exigem contexto e aceitam só ações conhecidas', async () => {
  vi.mocked(workspaceSession).mockResolvedValue({
    view: { ...initial, role: 'admin' },
    permissions: { admin: true, lead: false, actions: [] },
  })
  for (const [path, mode] of [
    [['groups'], 'groups'],
    [['groups', 'new'], 'new'],
    [['groups', third], 'edit'],
    [['groups', third, 'members'], 'members'],
    [['administration'], 'administration'],
    [['administration', 'lead'], 'lead'],
    [['administration', 'administrators'], 'administrators'],
    [['administration', 'financial-permissions'], 'financial-permissions'],
  ] as const)
    expect((await openDirectory([...path])).props.page.mode).toBe(mode)
  for (const path of [
    ['groups', 'external'],
    ['groups', third, 'unknown'],
    ['administration', 'new'],
  ])
    await expect(openDirectory(path)).rejects.toThrow('404')
  api()
  show('groups', undefined, false)
  expect(screen.getByRole('alert')).toHaveTextContent('Você não tem acesso')
})
test('lista pagina grupos e direciona o bloco reservado pela designação', async () => {
  api((p) =>
    p === 'groups'
      ? ok([team], 'next')
      : p === 'groups?cursor=next'
        ? ok([{ ...lead, name: 'Gestor Geral' }])
        : undefined,
  )
  show('groups')
  expect(await screen.findByRole('link', { name: team.name })).toHaveAttribute(
    'href',
    expect.stringMatching(new RegExp('^/workspace/groups/' + third + '\\?view=')),
  )
  click('Próxima página')
  expect(await screen.findByRole('link', { name: 'Gestor Geral' })).toHaveAttribute(
    'href',
    '/workspace/administration/lead' + window.location.search,
  )
  click('Primeira página')
  await screen.findByRole('link', { name: team.name })
})
test('cria grupo com ação da unidade e da empresa, rejeita filial ausente ou duplicada', async () => {
  const fetcher = api()
  show('new')
  await screen.findByRole('checkbox', { name: /Atualizar manutenção/ })
  click('Salvar grupo')
  expect(screen.getByLabelText('Nome', { exact: true })).toHaveFocus()
  fireEvent.change(screen.getByLabelText('Nome', { exact: true }), {
    target: { value: 'Coordenação' },
  })
  fireEvent.click(screen.getByRole('checkbox', { name: /Atualizar manutenção/ }))
  click('Salvar grupo')
  expect(screen.getByRole('alert')).toHaveTextContent('Selecione uma filial')
  await screen.findByRole('option', { name: 'Campinas' })
  expect(screen.queryByRole('option', { name: 'Central' })).toBeNull()
  select('Filial de Atualizar manutenção', third)
  click('Adicionar outra filial')
  await waitFor(() => expect(screen.getAllByRole('option', { name: 'Campinas' })).toHaveLength(2))
  fireEvent.change(screen.getAllByLabelText('Filial de Atualizar manutenção')[1]!, {
    target: { value: third },
  })
  click('Salvar grupo')
  expect(screen.getByRole('alert')).toHaveTextContent('Cada ação')
  fireEvent.click(screen.getAllByRole('button', { name: 'Remover escopo' })[1]!)
  fireEvent.click(screen.getByRole('checkbox', { name: /Avaliar verba individual/ }))
  click('Salvar grupo')
  await screen.findByRole('heading', { name: 'Grupo salvo' })
  const write = fetcher.mock.calls.find(([, r]) => r.method === 'POST')!
  expect(JSON.parse(String(write[1].body))).toEqual({
    name: 'Coordenação',
    grants: [
      { permission: 'service.write', scope: 'unit', unit_id: third },
      { permission: 'allowance.decide', scope: 'org', unit_id: null },
    ],
  })
})
test('edita concessões e preserva a digitação na revisão obsoleta antes de reconfirmar', async () => {
  let revision = 1
  const fetcher = api((p, r) =>
    p === 'groups/' + third && r.method === 'PATCH' && revision === 1
      ? (revision++, failure('STALE_REVISION'))
      : p === 'groups/' + third && !r.method
        ? ok({ ...team, revision })
        : undefined,
  )
  show('edit', third)
  await screen.findByDisplayValue(team.name)
  fireEvent.change(screen.getByLabelText('Nome', { exact: true }), {
    target: { value: 'Renomeado' },
  })
  fireEvent.click(await screen.findByRole('checkbox', { name: /Avaliar verba individual/ }))
  click('Salvar grupo')
  await screen.findByRole('alert')
  click('Reabrir cadastro')
  await screen.findByText(/Revisão 2/)
  expect(screen.getByDisplayValue('Renomeado')).toBeVisible()
  click('Salvar grupo')
  await screen.findByRole('heading', { name: 'Grupo salvo' })
  expect(
    fetcher.mock.calls
      .filter(([, r]) => r.method === 'PATCH')
      .map(([, r]) => JSON.parse(String(r.body)).revision),
  ).toEqual([1, 2])
})
test('desativa somente grupo personalizado após confirmação; cancelar devolve o foco', async () => {
  api()
  const query = '?view=' + crypto.randomUUID()
  const expected = '/workspace/groups' + query + '#entry-' + third
  window.history.replaceState(null, '', '/workspace/groups/' + third + query)
  show('edit', third)
  const trigger = await screen.findByRole('button', { name: 'Desativar grupo' })
  expect(screen.getByRole('link', { name: 'Gerir membros' })).toHaveAttribute(
    'href',
    '/workspace/groups/' + third + '/members' + query,
  )
  expect(screen.getByRole('link', { name: 'Cancelar' })).toHaveAttribute('href', expected)
  trigger.focus()
  fireEvent.click(trigger)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
  expect(trigger).toHaveFocus()
  click('Desativar grupo')
  click('Desativar')
  await screen.findByRole('heading', { name: 'Grupo desativado' })
  expect(screen.getByRole('link', { name: 'Ver grupos' })).toHaveAttribute('href', expected)
  cleanup()
  api((p) => (p === 'groups/' + third ? ok({ ...team, deactivated: true }) : undefined))
  show('edit', third)
  expect(await screen.findByRole('link', { name: 'Ver grupos' })).toHaveAttribute('href', expected)
})
test.each([
  ['Adicionar ao grupo', 'PUT', 'Membro adicionado'],
  ['Remover do grupo', 'DELETE', 'Membro removido'],
])('a associação %s usa apenas a conta selecionada', async (label, method, title) => {
  const fetcher = api((p, r) =>
    p === 'groups/' + third + '/members' && !r.method
      ? ok(method === 'PUT' ? [] : [person])
      : undefined,
  )
  show('members', third)
  await screen.findByRole('option', { name: 'Paulo Reis · Campinas' })
  expect(button(label!)).toBeDisabled()
  select('Colaborador')
  expect(button(method === 'PUT' ? 'Remover do grupo' : 'Adicionar ao grupo')).toBeDisabled()
  expect(button(label!)).toBeEnabled()
  click(label!)
  await screen.findByRole('heading', { name: title })
  expect(fetcher.mock.calls.find(([, r]) => r.method === method)?.[0]).toBe(
    '/api/v1/groups/' + third + '/members/' + second,
  )
})
test('nomeação de Admin abre revisão, permite voltar e não remove o último titular', async () => {
  const fetcher = api()
  show('administrators')
  await screen.findByText('Remoção indisponível')
  expect(screen.queryByRole('button', { name: /Remover Rafael/ })).toBeNull()
  await screen.findByRole('option', { name: 'Paulo Reis · Campinas' })
  select('Conta ativa selecionada')
  click('Revisar nomeação')
  await screen.findByRole('heading', { name: 'Nomear Paulo Reis?' })
  click('Cancelar')
  await screen.findByRole('option', { name: 'Paulo Reis · Campinas' })
  click('Revisar nomeação')
  click('Confirmar nomeação')
  await screen.findByRole('heading', { name: 'Administradores ativos' })
  expect(
    fetcher.mock.calls.some(
      ([url, r]) => url.endsWith(second + '/administrator') && r.method === 'PUT',
    ),
  ).toBe(true)
})
test('remoção habilitada usa o contrato próprio da atribuição', async () => {
  api((p) =>
    p === 'accounts/administrators'
      ? ok([
          { ...person, can_remove: true, removal_block: null },
          { ...holder, can_remove: false, removal_block: 'self' },
        ])
      : undefined,
  )
  show('administrators')
  fireEvent.click(await screen.findByRole('button', { name: 'Remover Paulo Reis' }))
  click('Confirmar remoção')
  await screen.findByRole('heading', { name: 'Designação removida' })
})
test('troca de titular dispensa vacância intermediária e conserva o titular esperado', async () => {
  const fetcher = api()
  show('lead')
  await screen.findByText('Rafael Lima')
  click('Substituir titular')
  await screen.findByRole('option', { name: 'Paulo Reis · Campinas' })
  select('Conta ativa da matriz')
  click('Confirmar designação')
  await screen.findByRole('heading', { name: 'Gestor Geral designado' })
  const req = fetcher.mock.calls.find(([, r]) => r.method === 'PUT')![1]
  expect(JSON.parse(String(req.body))).toEqual({
    revision: 1,
    expected_member_id: first,
    next_member_id: second,
  })
})
test('vacância conserva alertas e exige nova designação antes de reabilitar o cargo', async () => {
  let empty = false
  api((p, r) =>
    p === 'groups/lead'
      ? ok({ ...lead, lead_account_id: empty ? null : first })
      : r.method === 'PUT'
        ? ((empty = true), ok({ id: third, revision: 2, lead_account_id: null, waiting_count: 2 }))
        : undefined,
  )
  show('lead')
  await screen.findByText('Rafael Lima')
  click('Confirmar vacância')
  await screen.findByRole('heading', { name: 'Função sem titular' })
  expect(screen.getByText('Avisos pendentes · 2')).toBeVisible()
  expect(button('Confirmar designação')).toBeDisabled()
})
test('painel protegido liga as designações e permissões financeiras aos cadastros', async () => {
  api()
  const view = show('administration')
  await screen.findByRole('link', { name: /Gestor Geral.*Rafael Lima/ })
  expect(screen.getByRole('link', { name: /Grupos personalizados/ })).toHaveAttribute(
    'href',
    '/workspace/groups',
  )
  view.unmount()
  show('financial-permissions')
  await screen.findByText('Uma conta sem consulta')
  expect(screen.getByRole('link', { name: 'Ver contas' })).toHaveAttribute(
    'href',
    '/workspace/accounts',
  )
})
test('painel mostra ação, grupo e unidade de cada concessão', () => {
  render(
    <EffectivePermissions
      permissions={{
        admin: false,
        lead: true,
        actions: [
          {
            permission: 'service.write',
            scope: 'unit',
            unit_id: third,
            unit_name: 'Campinas',
            group_id: third,
            group_name: 'Frotas',
          },
          {
            permission: 'allowance.decide',
            scope: 'org',
            unit_name: null,
            unit_id: null,
            group_id: first,
            group_name: 'Avaliação',
          },
          {
            permission: 'allowance.decide',
            scope: 'org',
            unit_name: null,
            unit_id: null,
            group_id: second,
            group_name: 'Revisores',
          },
        ],
      }}
    />,
  )
  expect(screen.getByText('Frotas · Unidade · Campinas')).toBeVisible()
  expect(screen.getByText('Avaliação · Empresa')).toBeVisible()
  expect(screen.getByText('Revisores · Empresa')).toBeVisible()
  expect(screen.getAllByText('Avaliar verba individual')).toHaveLength(1)
})

test('protege a edição e os membros de grupos reservados e grupos desativados', async () => {
  for (const [mode, data, expected] of [
    ['edit', lead, 'Grupo reservado'],
    ['edit', { ...team, deactivated: true }, 'Grupo desativado'],
    ['members', lead, 'A edição comum de membros está indisponível para este grupo.'],
  ] as const) {
    const f = api((p) => (p === 'groups/' + third ? ok(data) : undefined))
    const view = show(mode, third)
    await screen.findByText(expected)
    expect(screen.queryByRole('button', { name: 'Salvar grupo' })).toBeNull()
    expect(f.mock.calls.every(([, r]) => !r.method)).toBe(true)
    view.unmount()
  }
})
test.each([
  [0, 'Nenhuma conta do Financeiro sem consulta.'],
  [2, '2 contas sem consulta'],
] as const)('o resumo financeiro exibe a contagem %s', async (count, label) => {
  api((p) =>
    p === 'permissions/financial-summary' ? ok({ missing_report_read: count }) : undefined,
  )
  show('financial-permissions')
  await screen.findByText(label)
  expect(screen.getByText(/inclusive com Rateio desligado/)).toHaveTextContent(
    /exige Rateio ativo e permissão de leitura/,
  )
  expect(screen.getByText(/inclusive com Rateio desligado/)).toHaveTextContent(
    /Em cada envio.+endereço corporativo verificado/,
  )
})
test('uma falha ao carregar o resumo não apresenta contagem zero', async () => {
  let allowed = false
  api((p) =>
    p === 'permissions/financial-summary'
      ? allowed
        ? ok({ missing_report_read: 0 })
        : failure('DEPENDENCY_UNAVAILABLE')
      : undefined,
  )
  show('financial-permissions')
  await screen.findByRole('alert')
  expect(screen.queryByText('Nenhuma conta do Financeiro sem consulta.')).toBeNull()
  allowed = true
  click('Tentar novamente')
  await screen.findByText('Nenhuma conta do Financeiro sem consulta.')
})
test('lista vazia e leitura negada apresentam os estados sem expor opções', async () => {
  api((p) => (p === 'groups' ? ok([]) : failure('NOT_FOUND')))
  let view = show('groups')
  await screen.findByText('Nenhum grupo disponível.')
  view.unmount()
  view = show('edit', third)
  await screen.findByRole('alert')
  expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull()
  view.unmount()
})
test('seletor conserva opção selecionada ao buscar outra página sem resultados', async () => {
  api((p) =>
    p.startsWith('selectors/accounts')
      ? p.includes('q=')
        ? ok([])
        : p.includes('cursor=')
          ? ok([holder])
          : ok([person], 'another')
      : undefined,
  )
  show('members', third)
  await screen.findByRole('option', { name: 'Paulo Reis · Campinas' })
  select('Colaborador')
  click('Próxima página')
  await screen.findByRole('option', { name: 'Rafael Lima · Matriz' })
  expect(screen.getByLabelText('Colaborador')).toHaveValue(second)
  fireEvent.click(screen.getByText('Buscar por nome'))
  fireEvent.change(screen.getByLabelText('Nome da pessoa'), { target: { value: 'Inexistente' } })
  await screen.findByText('Nenhum resultado para esta busca.')
  fireEvent.click(screen.getByText('Membros atuais (1)'))
  click('Rafael Lima · Matriz')
  expect(screen.getByLabelText('Colaborador')).toHaveValue(first)
})
test('reconfirma a designação com a sucessão concorrente atual antes de gravar', async () => {
  let current: string | null = null
  let conflicted = false
  const f = api((p, r) => {
    if (p === 'groups/lead')
      return ok({ ...lead, lead_account_id: current, revision: current ? 2 : 1 })
    if (p.endsWith('/lead') && r.method === 'PUT' && !conflicted) {
      current = first
      conflicted = true
      return failure('LEAD_CONFLICT')
    }
  })
  show('lead')
  await screen.findByRole('option', { name: 'Paulo Reis · Campinas' })
  select('Conta ativa da matriz')
  click('Confirmar designação')
  await screen.findByRole('alert')
  click('Reabrir cadastro')
  await screen.findByText('Rafael Lima')
  click('Substituir titular')
  expect(screen.getByLabelText('Conta ativa da matriz')).toHaveValue(second)
  click('Manter titular')
  click('Substituir titular')
  click('Confirmar designação')
  await screen.findByRole('heading', { name: 'Gestor Geral designado' })
  expect(
    f.mock.calls
      .filter(([, r]) => r.method === 'PUT')
      .map(([, r]) => JSON.parse(String(r.body)).expected_member_id),
  ).toEqual([null, first])
})
test('cancelar o diálogo com Esc deixa o grupo sem alteração', async () => {
  const f = api()
  show('edit', third)
  const trigger = await screen.findByRole('button', { name: 'Desativar grupo' })
  // A ativação por ponteiro ou tecnologia assistiva pode ocorrer com o foco ainda no título.
  screen.getByRole('heading', { level: 1 }).focus()
  fireEvent.click(trigger)
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(trigger).toHaveFocus()
  expect(f.mock.calls.every(([, r]) => !r.method)).toBe(true)
})

test('a edição compartilha páginas de filiais entre concessões e o PATCH de nome conserva grants concorrentes', async () => {
  const grants: Group['grants'] = [
    { permission: 'service.write', scope: 'unit', unit_id: third },
    { permission: 'plan.write', scope: 'unit', unit_id: first },
  ]
  let revision = 1
  const fetcher = api((p, r) => {
    if (p === 'permissions') return ok([...cat, { code: 'plan.write', scopes: ['unit'] }])
    if (p.startsWith('units?')) {
      const next = p.includes('cursor=')
      return ok(
        [
          {
            id: next ? first : third,
            name: next ? 'Moema' : 'Campinas',
            kind: 'branch',
            revision: 1,
            city: null,
          },
        ],
        next ? null : 'later',
      )
    }
    if (p === 'groups/' + third && !r.method)
      return ok({
        ...team,
        revision,
        grants:
          revision === 1
            ? grants
            : [...grants, { permission: 'allowance.decide', scope: 'org', unit_id: null }],
      })
    if (r.method === 'PATCH' && revision === 1) {
      revision = 2
      return failure('STALE_REVISION')
    }
  })
  show('edit', third)
  await waitFor(() => expect(screen.getAllByRole('option', { name: 'Moema' })).toHaveLength(2))
  expect(fetcher.mock.calls.filter(([p]) => p.includes('/units?'))).toHaveLength(2)
  fireEvent.change(screen.getByLabelText('Nome', { exact: true }), {
    target: { value: 'Frota por filial' },
  })
  click('Salvar grupo')
  await screen.findByRole('alert')
  click('Reabrir cadastro')
  await screen.findByText(/Revisão 2/)
  click('Salvar grupo')
  await screen.findByRole('heading', { name: 'Grupo salvo' })
  expect(
    fetcher.mock.calls
      .filter(([, r]) => r.method === 'PATCH')
      .map(([, r]) => JSON.parse(String(r.body))),
  ).toEqual([
    { name: 'Frota por filial', revision: 1 },
    { name: 'Frota por filial', revision: 2 },
  ])
})

test.each([true, false])(
  'página parcial consulta o vínculo da conta antes de habilitar a ação (vínculo %s)',
  async (belongs) => {
    const f = api((p) =>
      p === 'groups/' + third + '/members'
        ? ok([holder], 'mais')
        : p === 'accounts/' + second
          ? ok({ id: second, groups: belongs ? [{ id: third, name: team.name }] : [] })
          : undefined,
    )
    show('members', third)
    await screen.findByRole('option', { name: 'Paulo Reis · Campinas' })
    select('Colaborador')
    await waitFor(() =>
      expect(button(belongs ? 'Remover do grupo' : 'Adicionar ao grupo')).toBeEnabled(),
    )
    expect(button(belongs ? 'Adicionar ao grupo' : 'Remover do grupo')).toBeDisabled()
    expect(f.mock.calls.filter(([path]) => path.endsWith('accounts/' + second))).toHaveLength(1)
  },
)

test.each([false, true])(
  'concilia mudança de filial e ação simultânea; sobreposição=%s',
  async (overlap) => {
    const grant = (unit_id: string): Group['grants'][number] => ({
      permission: 'service.write',
      scope: 'unit',
      unit_id,
    })
    const financial: Group['grants'][number] = {
      permission: 'allowance.decide',
      scope: 'org',
      unit_id: null,
    }
    let revision = 1
    const fetcher = api((path, request) => {
      if (path.startsWith('units?'))
        return ok(
          [
            [first, 'Aurora'],
            [second, 'Bauru'],
            [third, 'Campinas'],
          ].map(([id, name]) => ({ id, name, kind: 'branch', revision: 1, city: null })),
        )
      if (path !== 'groups/' + third) return
      if (!request.method)
        return ok({
          ...team,
          revision,
          grants: revision === 1 ? [grant(first)] : [grant(overlap ? third : first), financial],
        })
      if (revision === 1) {
        revision++
        return failure('STALE_REVISION')
      }
    })
    show('edit', third)
    await screen.findByRole('option', { name: 'Bauru' })
    fireEvent.change(screen.getByLabelText(/^Filial de/), { target: { value: second } })
    click('Salvar grupo')
    await screen.findByRole('alert')
    expect(button('Salvar grupo')).toBeDisabled()
    expect(button('Reabrir cadastro')).toHaveFocus()
    click('Reabrir cadastro')
    await screen.findByText(/Revisão 2/)
    if (overlap) {
      expect(button('Salvar grupo')).toBeDisabled()
      expect(screen.getByText('Original · Aurora')).toBeVisible()
      expect(button('Usar versão consultada · Campinas')).toBeVisible()
      expect(button('Usar minha edição · Bauru')).toHaveFocus()
      click('Usar minha edição · Bauru')
    }
    expect(button('Salvar grupo')).toHaveFocus()
    const deactivate = button('Desativar grupo')
    fireEvent.click(deactivate)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
    expect(deactivate).toHaveFocus()
    expect(screen.getByRole('checkbox', { name: /Avaliar verba individual/ })).toBeChecked()
    click('Salvar grupo')
    await screen.findByRole('heading', { name: 'Grupo salvo' })
    const patches = fetcher.mock.calls.filter(([, req]) => req.method === 'PATCH')
    expect(patches).toHaveLength(2)
    const saved = JSON.parse(String(patches[1]![1].body))
    expect(saved).toEqual({
      revision: 2,
      grants: expect.arrayContaining([grant(second), financial]),
    })
    expect(saved.grants).toHaveLength(2)
  },
)
