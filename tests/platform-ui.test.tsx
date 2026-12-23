// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { CompaniesScreen, type CompanyView } from '@/components/platform/shell'
import { SetupStatus, UsageSummary, adminState } from '@/components/platform/tasks'
import type { Company } from '@/lib/platform/contracts'
import { CityField } from '@/components/platform/city'
import { PlatformWorkspace } from '@/components/platform/workspace'
import { openCompanies } from '@/components/platform/page'
import Page from '@/app/platform/companies/[...path]/page'
import { pageSession } from '@/lib/auth/page'
import { access } from 'node:fs/promises'

vi.mock('@/lib/auth/page', () => ({ pageSession: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw Error(path)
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
const fixture: Company = {
  id: 'e99aeb25-a455-4ddc-8452-d143af89409f',
  name: 'Horizonte Operações',
  company_code: 'HOR',
  cnpj: '11222333000181',
  status: 'active',
  revision: 1,
  provisioning_state: 'new',
  delivery_state: 'none',
  activated: false,
}
const city = { name: 'Santos', uf: 'SP', code: '3548500' }
const context = '0127cef9-f267-41d0-bc76-71bcabae5eab'
const scope = {
  context,
  role: 'platform' as const,
  org_id: null,
  company_name: null,
  employee_name: null,
  unit_id: null,
}
const reply = (data: unknown, next: string | null = null) =>
  Response.json({ data, meta: { next_cursor: next }, error: null })
const fail = (code: string) => Response.json({ error: { code } }, { status: 409 })
function api() {
  const f = vi.fn()
  vi.stubGlobal('fetch', f)
  return f
}
function show(view: CompanyView) {
  return render(
    <CompaniesScreen
      view={view}
      id={['list', 'new'].includes(view) ? undefined : fixture.id}
      context={context}
      logout={vi.fn()}
      logoutFailed={false}
    />,
  )
}
function change(name: string, value: string) {
  fireEvent.change(screen.getByLabelText(name, { exact: true }), { target: { value } })
}
function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/platform/companies')
})
test('rotas da plataforma conferem escopo e segmentos', async () => {
  vi.mocked(pageSession).mockResolvedValue(scope)
  for (const [path, view] of [
    [['new'], 'new'],
    [[fixture.id], 'detail'],
    [[fixture.id, 'suspend'], 'suspend'],
    [[fixture.id, 'modules'], 'modules'],
  ] as const) {
    expect((await Page({ params: Promise.resolve({ path: [...path] }) })).props.view).toBe(view)
  }
  for (const path of [['wrong'], [fixture.id, 'wrong'], [fixture.id, 'a', 'b']])
    await expect(openCompanies(path)).rejects.toThrow('404')
  vi.mocked(pageSession).mockResolvedValue(null)
  await expect(openCompanies([])).rejects.toThrow('/platform/login')
  vi.mocked(pageSession).mockResolvedValue('unavailable')
  expect((await openCompanies([])).type.name).toBe('AccessUnavailable')
  const wrapped = PlatformWorkspace({ initial: scope, view: 'list' })
  expect(wrapped.props.renderContent(vi.fn(), true).props.logoutFailed).toBe(true)
})
test('lista, paginação, filtro vazio e recuperação de erro', async () => {
  const f = api()
  f.mockResolvedValueOnce(reply([fixture], 'pag2'))
  show('list')
  await screen.findByRole('link', { name: fixture.name })
  expect(screen.getByText('11.222.333/0001-81')).toBeInTheDocument()
  f.mockResolvedValueOnce(reply([]))
  click('Próxima página')
  await screen.findByText('Nenhuma empresa encontrada.')
  f.mockResolvedValueOnce(reply([]))
  click('Primeira página')
  await screen.findByText('Nenhuma empresa cadastrada.')
  f.mockResolvedValueOnce(fail('ACTION_FORBIDDEN'))
  change('Situação', 'suspended')
  await screen.findByText('Você não tem acesso a esta ação.')
  f.mockResolvedValueOnce(reply([]))
  click('Tentar novamente')
  await screen.findByText('Nenhuma empresa encontrada.')
  f.mockResolvedValueOnce(reply([]))
  click('Limpar filtro')
  await screen.findByText('Nenhuma empresa cadastrada.')
})
test('criação mostra campos inválidos, conflito e repete a mesma chave', async () => {
  const f = api()
  show('new')
  click('Salvar cadastro')
  expect(screen.getByLabelText('Nome')).toHaveFocus()
  change('Nome', 'Nova empresa')
  change('CNPJ', '11.222.333/0001-81')
  change('Código de acesso', 'NEW')
  f.mockResolvedValueOnce(fail('COMPANY_CODE_TAKEN'))
  click('Salvar cadastro')
  await screen.findByRole('alert')
  const first = f.mock.calls[0]![1].headers.get('Idempotency-Key')
  f.mockResolvedValueOnce(reply(fixture))
  click('Salvar cadastro')
  await screen.findByRole('heading', { name: 'Empresa salva' })
  expect(f.mock.calls[1]![1].headers.get('Idempotency-Key')).toBe(first)
})
test('detalhe edita cadastro permitido, recupera revisão e conserva código', async () => {
  const f = api()
  f.mockResolvedValueOnce(reply(fixture))
  show('detail')
  await screen.findByRole('link', { name: 'Configurar primeiro acesso' })
  expect(screen.getByRole('link', { name: 'Módulos contratados' })).toHaveAttribute(
    'href',
    '/platform/companies/' + fixture.id + '/modules',
  )
  expect(screen.getByLabelText('Código de acesso')).toHaveAttribute('readonly')
  click('Salvar cadastro')
  await screen.findByText('Altere o nome ou o CNPJ antes de salvar.')
  change('Nome', 'Novo')
  f.mockResolvedValueOnce(fail('STALE_REVISION'))
  click('Salvar cadastro')
  await screen.findByRole('button', { name: 'Atualizar empresa' })
  expect(JSON.parse(f.mock.calls[1]![1].body)).toEqual({
    name: 'Novo',
    revision: 1,
  })
  f.mockResolvedValueOnce(reply({ ...fixture, name: 'Edição concorrente', revision: 2 }))
  click('Atualizar empresa')
  await screen.findByText('Edição concorrente')
  expect(screen.getByLabelText('Nome')).toHaveValue('Novo')
  click('Confirmar revisão')
  expect(f.mock.calls).toHaveLength(3)
  f.mockResolvedValueOnce(reply({ ...fixture, name: 'Novo', revision: 3 }))
  click('Salvar cadastro')
  await screen.findByRole('heading', { name: 'Empresa salva' })
  expect(JSON.parse(f.mock.calls[3]![1].body)).toEqual({ name: 'Novo', revision: 2 })
})
const deliveryStatus = {
  provision_job_state: 'done',
  delivery_reason: null,
  acceptance_confirmed: true,
  retry_allowed: false,
} as const

test('configuração inicial aceita seleção do IBGE e atualiza estado do envio', async () => {
  const f = api()
  f.mockResolvedValueOnce(reply({ ...fixture, ...deliveryStatus, provision_job_state: null }))
  show('initial-administrator')
  await screen.findByText('Matriz e administrador')
  click('Criar e enviar ativação')
  expect(screen.getByLabelText('Nome da matriz')).toHaveFocus()
  change('Nome da matriz', 'Matriz')
  change('Primeiro colaborador', 'Carolina Alves')
  change('E-mail de acesso', 'pessoa@sgi.example')
  f.mockResolvedValueOnce(reply([city]))
  change('Município / UF · IBGE', 'santos')
  await screen.findByRole('option', { name: /Santos/ })
  const combo = screen.getByRole('combobox')
  fireEvent.keyDown(combo, { key: 'ArrowDown' })
  fireEvent.keyDown(combo, { key: 'Enter' })
  const done = { ...fixture, provisioning_state: 'complete', delivery_state: 'accepted' }
  f.mockResolvedValueOnce(reply(done)).mockResolvedValueOnce(reply({ ...done, ...deliveryStatus }))
  click('Criar e enviar ativação')
  await screen.findByText('Convite aceito pelo provedor')
  expect(JSON.parse(f.mock.calls[2]![1].body)).toEqual({
    headquarters: { name: 'Matriz', city: city.code },
    employee: { full_name: 'Carolina Alves', email: 'pessoa@sgi.example' },
    revision: 1,
  })
})
test('setas mantêm o município ativo na área de rolagem e o foco no campo', async () => {
  const choose = vi.fn()
  api().mockResolvedValue(reply([city, { ...city, name: 'Santos Dumont', code: '3160700' }]))
  render(<CityField context={context} onSelect={choose} />)
  const combo = screen.getByRole('combobox')
  combo.focus()
  fireEvent.change(combo, { target: { value: 'Santos' } })
  const [first, second] = await screen.findAllByRole('option')
  const box = screen.getByRole('listbox')
  Object.defineProperty(box, 'clientHeight', { value: 44 })
  const bounds = (top: number) => new DOMRect(0, top, 200, 44)
  vi.spyOn(box, 'getBoundingClientRect').mockImplementation(() => bounds(0))
  vi.spyOn(first!, 'getBoundingClientRect').mockImplementation(() => bounds(-box.scrollTop))
  vi.spyOn(second!, 'getBoundingClientRect').mockImplementation(() => bounds(44 - box.scrollTop))
  fireEvent.keyDown(combo, { key: 'ArrowDown' })
  fireEvent.keyDown(combo, { key: 'ArrowDown' })
  expect(box.scrollTop).toBe(44)
  expect(combo).toHaveAttribute('aria-activedescendant', second!.id)
  fireEvent.keyDown(combo, { key: 'ArrowUp' })
  expect(box.scrollTop).toBe(0)
  expect(combo).toHaveFocus()
  fireEvent.keyDown(combo, { key: 'Enter' })
  expect(choose).toHaveBeenLastCalledWith(city)
})

test('seletor vazio e busca sem resultados preservam a entrada', async () => {
  const f = api()
  render(<CityField context={context} onSelect={vi.fn()} />)
  f.mockResolvedValueOnce(reply([]))
  const combo = screen.getByRole('combobox')
  fireEvent.change(combo, { target: { value: 'desconhecido' } })
  await screen.findByText('Nenhum município encontrado.')
  fireEvent.keyDown(combo, { key: 'Escape' })
  expect(combo).toHaveAttribute('aria-expanded', 'false')
  fireEvent.keyDown(combo, { key: 'ArrowUp' })
  fireEvent.change(combo, { target: { value: '' } })
  await screen.findByText('Digite o nome do município.')
  fireEvent.blur(combo)
  expect(combo).toHaveAttribute('aria-expanded', 'false')
})
test('retomada envia revisão da mesma empresa e não reabre os campos', async () => {
  const f = api(),
    failed = { ...fixture, provisioning_state: 'complete', delivery_state: 'failed' }
  f.mockResolvedValueOnce(
    reply({ ...failed, ...deliveryStatus, delivery_reason: 'ip_denied', retry_allowed: true }),
  )
  show('initial-administrator')
  await screen.findByText('Falha no envio')
  expect(screen.getByText(/origem de rede/)).toBeVisible()
  const done = { ...failed, delivery_state: 'accepted', activated: true }
  f.mockResolvedValueOnce(reply(done)).mockResolvedValueOnce(reply({ ...done, ...deliveryStatus }))
  click('Retomar configuração')
  await screen.findByText('Acesso ativado')
  expect(f.mock.calls[1]![0]).toMatch(/initial-administrator\/resume$/)
})
test.each([
  ['suspend', 'Confirmar suspensão', 'Empresa suspensa'],
  ['reactivate', 'Confirmar reativação', 'Empresa reativada'],
] as const)('confirma %s pela rota protegida', async (view, cta, title) => {
  const f = api(),
    item = { ...fixture, status: view === 'suspend' ? 'active' : 'suspended' }
  f.mockResolvedValueOnce(reply(item))
  show(view)
  await screen.findByRole('button', { name: cta })
  await waitFor(() => expect(screen.getByRole('link', { name: 'Cancelar' })).toHaveFocus())
  f.mockResolvedValueOnce(reply(fixture))
  click(cta)
  await screen.findByRole('heading', { name: title })
})
test('estado de envio e ativação permanecem independentes', () => {
  expect(adminState(fixture)).toBe('Aguardando primeiro Admin')
  expect(adminState({ ...fixture, status: 'suspended' })).toBe('Acesso suspenso')
  expect(adminState({ ...fixture, provisioning_state: 'reserved' })).toBe('Configuração pendente')
  expect(adminState({ ...fixture, provisioning_state: 'reconciliation' })).toBe(
    'Conciliação pendente',
  )
  expect(
    adminState({ ...fixture, provisioning_state: 'complete', delivery_state: 'uncertain' }),
  ).toMatch(/Conciliação/)
})
test.each([true, false])('suspensão prevalece na tela com ativação %s', (activated) => {
  render(
    <SetupStatus
      context={context}
      item={{
        ...fixture,
        ...deliveryStatus,
        status: 'suspended',
        provisioning_state: 'complete',
        delivery_state: 'accepted',
        activated,
      }}
      refresh={vi.fn()}
      onUpdate={vi.fn()}
    />,
  )
  expect(screen.getByText('Acesso suspenso')).toHaveClass('error')
  expect(screen.getByText('Acesso interno bloqueado')).toBeVisible()
  expect(screen.queryByText('O primeiro Admin deve verificar o e-mail')).not.toBeInTheDocument()
  expect(screen.queryByText('Acesso ativado')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Retomar configuração' })).not.toBeInTheDocument()
})
test('reserva pendente limita consultas automáticas e mantém consulta e retomada manuais', () => {
  vi.useFakeTimers()
  try {
    const refresh = vi.fn()
    render(
      <SetupStatus
        context={context}
        item={{
          ...fixture,
          ...deliveryStatus,
          retry_allowed: true,
          provision_job_state: 'pending',
          provisioning_state: 'reserved',
        }}
        refresh={refresh}
        onUpdate={vi.fn()}
      />,
    )
    expect(screen.getByText('Configuração pendente')).toBeVisible()
    expect(screen.getByText(/Reserva recuperável/)).toBeVisible()
    vi.advanceTimersByTime(90000)
    expect(refresh).toHaveBeenCalledTimes(24)
    vi.advanceTimersByTime(90000)
    expect(refresh).toHaveBeenCalledTimes(24)
    click('Consultar situação')
    expect(refresh).toHaveBeenCalledTimes(25)
    expect(screen.getByRole('button', { name: 'Retomar configuração' })).toBeEnabled()
  } finally {
    vi.useRealTimers()
  }
})
test('consumo exibe zero medido, inteiros exatos, faixa compartilhada e medição ausente', async () => {
  const value = {
    measured_at: '2026-12-20T10:00:00Z',
    categories: [{ category: 'reports' as const, file_count: '0', total_bytes: '0' }],
    total_bytes: '0',
    file_count: '0',
    resource_scope: 'shared' as const,
    resource_used_bytes: '950',
    capacity_bytes: '1000',
    percent: 95,
    level: 'critical' as const,
  }
  const f = api()
  f.mockResolvedValueOnce(reply(fixture)).mockResolvedValueOnce(reply(value))
  show('storage-usage')
  await screen.findByText('Relatórios')
  expect(screen.getAllByText('0 arquivos · 0 bytes')).toHaveLength(2)
  expect(screen.getByText(/Crítico/)).toBeVisible()
  expect(screen.getByText(/Crítico/).closest('[aria-live]')).toHaveAttribute('aria-live', 'polite')
  cleanup()
  render(
    <UsageSummary
      item={fixture}
      value={{
        ...value,
        level: 'unavailable',
        measured_at: null,
        capacity_bytes: null,
        percent: null,
        resource_scope: null,
      }}
    />,
  )
  expect(screen.getByText('Nenhuma medição disponível.')).toBeInTheDocument()
  await access('public/platform/menu.svg')
  await access('public/platform/log-out.svg')
})

test('menu mobile abre, retorna o foco ao botão de origem e oferece sair', async () => {
  const f = api()
  f.mockResolvedValueOnce(reply([]))
  const close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  })
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.setAttribute('open', '')
      },
    },
    close: { configurable: true, value: close },
  })
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  const logout = vi.fn()
  render(<CompaniesScreen context={context} view="list" logout={logout} logoutFailed />)
  await screen.findByText('Nenhuma empresa cadastrada.')
  expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível sair')
  click('Abrir menu')
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(dialog.querySelector('button.platform-logout')!)
  expect(logout).toHaveBeenCalledOnce()
  click('Fechar menu')
  expect(close).toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Abrir menu' })).toHaveFocus()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

test('ativação posterior conserva a falha de entrega e um aceite incerto exige conciliação', () => {
  const item = {
    ...fixture,
    ...deliveryStatus,
    activated: true,
    provisioning_state: 'complete',
    delivery_state: 'failed',
    delivery_reason: 'ip_denied',
  } as const
  const view = render(
    <SetupStatus context={context} item={item} onUpdate={vi.fn()} refresh={vi.fn()} />,
  )
  expect(screen.getByText('Acesso ativado')).toBeVisible()
  expect(screen.getByText(/origem de rede/)).toBeVisible()
  view.rerender(
    <SetupStatus
      context={context}
      item={{
        ...item,
        activated: false,
        delivery_state: 'uncertain',
        delivery_reason: 'unknown_acceptance',
      }}
      onUpdate={vi.fn()}
      refresh={vi.fn()}
    />,
  )
  expect(screen.getByText(/registre a conciliação/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Retomar configuração' })).toBeNull()
})

test('o destino atual fecha o menu e o foco acompanha a faixa de navegação', async () => {
  let desktop = false
  const media = new EventTarget()
  vi.stubGlobal('matchMedia', () => Object.assign(media, { matches: desktop }))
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
        this.dispatchEvent(new Event('close'))
      },
    },
  })
  const { Frame } = await import('@/components/platform/frame')
  render(
    <Frame
      title="Cadastros"
      logout={vi.fn()}
      logoutFailed={false}
      tenant={{
        company: 'Empresa de ensaio',
        role: 'Colaborador',
        person: '',
        section: 'Cadastros',
        navigation: (
          <a aria-current="page" href="#atual">
            Atual
          </a>
        ),
      }}
    >
      Cadastros da empresa
    </Frame>,
  )
  expect(screen.getByRole('img', { name: 'Avatar da conta' })).toBeInTheDocument()
  const trigger = screen.getByRole('button', { name: 'Abrir menu' })
  fireEvent.click(trigger)
  const drawer = await screen.findByRole('dialog')
  fireEvent.click(drawer.querySelector('a')!)
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  expect(trigger).toHaveFocus()
  fireEvent.click(trigger)
  screen.getByRole('dialog').querySelector('a')?.focus()
  desktop = true
  Object.assign(media, { matches: true })
  act(() => media.dispatchEvent(new Event('change')))
  const active = screen.getByRole('link', { name: 'Atual' })
  expect(active).toHaveFocus()
  desktop = false
  Object.assign(media, { matches: false })
  act(() => media.dispatchEvent(new Event('change')))
  expect(trigger).toHaveFocus()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})
