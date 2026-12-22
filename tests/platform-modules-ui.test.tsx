// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { CompaniesScreen } from '@/components/platform/shell'
import type { CapabilityCode, ModulesSnapshot } from '@/lib/platform/contracts'

const company = {
  id: 'e99aeb25-a455-4ddc-8452-d143af89409f',
  name: 'Litoral Serviços',
  company_code: 'LITORAL',
  cnpj: null,
  status: 'active',
  revision: 1,
  provisioning_state: 'new',
  delivery_state: 'none',
  activated: false,
}
const capabilities: ModulesSnapshot['capabilities'] = [
  {
    code: 'vehicle_registry',
    label: 'Registro Veicular',
    level: 1,
    parent_code: null,
    requires: [],
  },
  { code: 'hr', label: 'RH', level: 1, parent_code: null, requires: [] },
  {
    code: 'employee_directory',
    label: 'Cadastro de Colaboradores',
    level: null,
    parent_code: 'hr',
    requires: [],
  },
  { code: 'finance', label: 'Financeiro', level: 1, parent_code: null, requires: [] },
  {
    code: 'logistics_expenses',
    label: 'Controle de Gastos de Logística',
    level: null,
    parent_code: 'finance',
    requires: [],
  },
  {
    code: 'maintenance',
    label: 'Manutenção Veicular',
    level: 2,
    parent_code: null,
    requires: ['vehicle_registry'],
  },
  {
    code: 'logistics',
    label: 'Gestão de Solicitações de Logística',
    level: 2,
    parent_code: null,
    requires: ['vehicle_registry', 'employee_directory', 'logistics_expenses'],
  },
  {
    code: 'allocation',
    label: 'Rateio',
    level: 2,
    parent_code: null,
    requires: ['vehicle_registry', 'finance'],
  },
]
const snapshot = (codes: CapabilityCode[], revision = 1) => ({
  id: company.id,
  revision,
  capability_codes: codes,
  capabilities,
})
const reply = (data: unknown) => Response.json({ data, error: null })
const failure = (code: string, fields?: unknown[]) =>
  Response.json({ error: { code, fields } }, { status: 409 })
function show(codes: CapabilityCode[] = [], response = reply(snapshot(codes))) {
  const api = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(reply(company))
    .mockResolvedValueOnce(response)
  vi.stubGlobal('fetch', api)
  render(
    <CompaniesScreen
      view="modules"
      id={company.id}
      context="global"
      logout={vi.fn()}
      logoutFailed={false}
    />,
  )
  return api
}
function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }))
}
function toggle(name: string) {
  fireEvent.click(screen.getByRole('checkbox', { name }))
}
const ready = () => screen.findByRole('checkbox', { name: 'Rateio' })
const confirm = () => screen.getByRole('button', { name: 'Confirmar módulos' })
const more = () => click('Outros módulos e seções')
const logistics = 'Gestão de Solicitações de Logística'
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('confirma a seleção logística com as dependências e preserva a chave no retry', async () => {
  const api = show()
  await ready()
  expect(confirm()).toBeDisabled()
  toggle('Rateio')
  expect(screen.getByRole('heading', { name: company.name })).toBeVisible()
  expect(screen.getByText('Aguardando primeiro Admin')).toBeVisible()
  toggle(logistics)
  expect(screen.getByRole('heading', { name: 'Incluir Logística' })).toBeVisible()
  click(/Ativar sem Rateio/)
  expect(screen.getByRole('heading', { name: 'Ativar Logística' })).toBeVisible()
  more()
  expect(screen.getByRole('checkbox', { name: 'Manutenção Veicular' })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Cadastro de Colaboradores' })).toBeChecked()
  toggle('Controle de Gastos de Logística')
  expect(confirm()).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent('exige Controle de Gastos de Logística')
  toggle('Controle de Gastos de Logística')
  api.mockRejectedValueOnce(new Error('falha transitória'))
  fireEvent.click(confirm())
  await screen.findByRole('alert')
  const codes: CapabilityCode[] = [
    'employee_directory',
    'finance',
    'hr',
    'logistics',
    'logistics_expenses',
    'vehicle_registry',
  ]
  api.mockResolvedValueOnce(reply({ id: company.id, revision: 2, capability_codes: codes }))
  fireEvent.click(confirm())
  await screen.findByRole('heading', { name: 'Módulos atualizados' })
  const calls = api.mock.calls.filter(([, init]) => init?.method === 'PUT')
  expect(calls).toHaveLength(2)
  const first = calls[0]![1]!,
    second = calls[1]![1]!
  expect(new Headers(first.headers).get('Idempotency-Key')).toBe(
    new Headers(second.headers).get('Idempotency-Key'),
  )
  expect(JSON.parse(String(first.body))).toEqual({ revision: 1, capability_codes: codes })
  expect(screen.getByRole('status')).toHaveTextContent('Registro Veicular')
})

test('módulos contratados conservam dependências e exigem retirada explícita do Rateio', async () => {
  const api = show(['allocation', 'finance', 'vehicle_registry'])
  await ready()
  toggle(logistics)
  expect(screen.queryByRole('button', { name: /Ativar sem Rateio/ })).toBeNull()
  click('Cancelar')
  more()
  toggle('Financeiro')
  expect(screen.getByRole('heading', { name: 'Financeiro em uso' })).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent('Rateio exige Financeiro.')
  expect(screen.queryByText(/conclu.*pendências operacionais/i)).toBeNull()
  expect(screen.getByRole('button', { name: 'Manter configuração' })).toHaveFocus()
  click('Manter configuração')
  expect(await ready()).toBeChecked()
  expect(confirm()).toBeDisabled()
  toggle('Rateio')
  expect(screen.getByRole('checkbox', { name: 'Registro Veicular' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Financeiro' })).toBeChecked()
  expect(api).toHaveBeenCalledTimes(2)
})

test('abre e fecha outros módulos, inclui pai e confirma somente as seções solicitadas', async () => {
  const api = show()
  await ready()
  more()
  toggle('Cadastro de Colaboradores')
  expect(screen.getByRole('checkbox', { name: 'RH' })).toBeChecked()
  more()
  expect(screen.queryByRole('checkbox', { name: 'RH' })).toBeNull()
  expect(screen.getByText('Incluir').parentElement).toHaveTextContent('RH')
  api.mockResolvedValueOnce(
    reply({ id: company.id, revision: 2, capability_codes: ['hr', 'employee_directory'] }),
  )
  fireEvent.click(confirm())
  await screen.findByRole('heading', { name: 'Módulos atualizados' })
  expect(JSON.parse(String(api.mock.calls[2]![1]?.body)).capability_codes).toEqual([
    'employee_directory',
    'hr',
  ])
})

test('recarrega após conflito, explica diferenças e reaplica a intenção mediante confirmação', async () => {
  const api = show(['finance'])
  await ready()
  more()
  toggle('Manutenção Veicular')
  api.mockResolvedValueOnce(failure('STALE_REVISION'))
  fireEvent.click(confirm())
  await screen.findByRole('button', { name: 'Recarregar configuração' })
  expect(confirm()).toBeDisabled()
  api.mockRejectedValueOnce(new Error('rede'))
  click('Recarregar configuração')
  await screen.findByText('Não foi possível concluir agora. Tente novamente.')
  api
    .mockResolvedValueOnce(reply(snapshot(['hr'], 3)))
    .mockResolvedValueOnce(
      reply({ ...company, name: 'Litoral Atualizada', revision: 3, activated: true }),
    )
  click('Recarregar configuração')
  await screen.findByText(/Habilitados desde a sua leitura: RH/)
  expect(screen.getByText('Litoral Atualizada · LITORAL')).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('Retirados desde a sua leitura: Financeiro')
  expect(screen.getByRole('checkbox', { name: 'RH' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Financeiro' })).not.toBeChecked()
  api.mockResolvedValueOnce(
    reply({
      id: company.id,
      revision: 4,
      capability_codes: ['hr', 'maintenance', 'vehicle_registry'],
    }),
  )
  fireEvent.click(confirm())
  await screen.findByRole('heading', { name: 'Módulos atualizados' })
  expect(JSON.parse(String(api.mock.calls.at(-1)![1]?.body))).toEqual({
    revision: 3,
    capability_codes: ['hr', 'maintenance', 'vehicle_registry'],
  })
})

test.each([
  ['WORK_PENDING', [{ path: 'allocation', code: 'revision' }], 'Revisão obrigatória em aberto'],
  ['DEPENDENCY_REQUIRED', [{ path: 'allocation', code: 'finance' }], 'Rateio exige Financeiro.'],
  ['WORK_PENDING', [], 'A empresa tem operações em aberto'],
])('apresenta o motivo agregado de %s e mantém configuração', async (code, fields, message) => {
  const api = show(['allocation', 'finance', 'vehicle_registry'])
  await ready()
  toggle('Rateio')
  api.mockResolvedValueOnce(failure(code as string, fields as object[]))
  fireEvent.click(confirm())
  const blocked = await screen.findByRole('heading', { name: 'Desativação bloqueada' })
  expect(within(blocked.parentElement!).getByRole('alert')).toHaveTextContent(String(message))
  click('Manter configuração')
  expect(await ready()).toBeChecked()
})
test('falha na leitura permite nova tentativa e retirada de módulo com sua seção', async () => {
  const api = show([], failure('DEPENDENCY_UNAVAILABLE'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível verificar')
  expect(screen.queryByRole('checkbox')).toBeNull()
  api.mockResolvedValueOnce(reply(snapshot(['hr', 'employee_directory'])))
  click('Tentar novamente')
  await ready()
  more()
  toggle('RH')
  expect(screen.getByText('Retirar').parentElement).toHaveTextContent('Cadastro de Colaboradores')
  api.mockResolvedValueOnce(reply({ id: company.id, revision: 2, capability_codes: [] }))
  fireEvent.click(confirm())
  await screen.findByText('Nenhum módulo contratado.')
})

test.each(['Cancelar', 'Recarregar configuração'])(
  'uma fonte indisponível conserva a configuração e permite %s após o PUT',
  async (action) => {
    const codes: CapabilityCode[] = ['allocation', 'finance', 'vehicle_registry']
    const api = show(codes)
    await ready()
    toggle('Rateio')
    api.mockResolvedValueOnce(
      Response.json(
        {
          error: { code: 'DEPENDENCY_UNAVAILABLE', reason: 'obligations_unavailable' },
        },
        { status: 503 },
      ),
    )
    fireEvent.click(confirm())
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Nada foi salvo. Sua seleção continua em rascunho.')
    expect(alert).toHaveTextContent('Configuração vigente · Rateio, Financeiro, Registro Veicular')
    expect(screen.getByRole('button', { name: 'Recarregar configuração' })).toHaveFocus()
    expect(confirm()).toBeDisabled()
    if (action === 'Recarregar configuração') {
      api.mockResolvedValueOnce(reply(snapshot(codes))).mockResolvedValueOnce(reply(company))
      click(action)
      await screen.findByText(/configuração vigente foi recarregada/i)
      expect(await ready()).not.toBeChecked()
      expect(confirm()).toBeEnabled()
    }
    click('Cancelar')
    expect(await ready()).toBeChecked()
    expect(confirm()).toBeDisabled()
    expect(api.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1)
  },
)

test('remarcar o módulo restaura a seleção anterior das seções e respeita a recusa explícita', async () => {
  const api = show(['hr', 'employee_directory'])
  await ready()
  more()
  toggle('RH')
  expect(screen.getByRole('checkbox', { name: 'Cadastro de Colaboradores' })).not.toBeChecked()
  expect(confirm()).toBeEnabled()
  toggle('RH')
  expect(screen.getByRole('checkbox', { name: 'Cadastro de Colaboradores' })).toBeChecked()
  expect(confirm()).toBeDisabled()
  toggle('Cadastro de Colaboradores')
  toggle('RH')
  toggle('RH')
  expect(screen.getByRole('checkbox', { name: 'Cadastro de Colaboradores' })).not.toBeChecked()
  expect(confirm()).toBeEnabled()
  expect(api).toHaveBeenCalledTimes(2)
})
test('cancelar o rascunho devolve o foco ao último controle editado', async () => {
  show()
  await ready()
  more()
  toggle('Manutenção Veicular')
  const cancel = screen.getByRole('button', { name: 'Cancelar' })
  cancel.focus()
  fireEvent.click(cancel)
  const source = screen.getByRole('checkbox', { name: 'Manutenção Veicular' })
  expect(source).toHaveFocus()
  expect(source).not.toBeChecked()
  expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull()
})

test.each(['AUTH_REQUIRED', 'ACTION_FORBIDDEN'])(
  'oculta a seleção imediatamente se o PUT retorna %s',
  async (code) => {
    const api = show()
    await ready()
    toggle('Rateio')
    api.mockResolvedValueOnce(failure(code))
    fireEvent.click(confirm())
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByText('Aguardando primeiro Admin')).toBeNull()
    expect(
      screen.getByRole('link', {
        name: code === 'AUTH_REQUIRED' ? 'Entrar novamente' : 'Voltar às empresas',
      }),
    ).toHaveAttribute('href', code === 'AUTH_REQUIRED' ? '/platform/login' : '/platform/companies')
  },
)
test('nega leitura da configuração sem mostrar nome e código da empresa', async () => {
  show([], failure('ACTION_FORBIDDEN'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Você não tem acesso')
  expect(screen.queryByText(company.name)).toBeNull()
  expect(screen.queryByRole('checkbox')).toBeNull()
})
