// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { RequestsList } from '@/components/requests/list'
import { RequestDetails } from '@/components/requests/detail'
import { RequestScreen } from '@/components/requests/workspace'
import { requestPage, type RequestPage } from '@/components/requests/routes'
import { canOpenWorkspace, workspaceAccess } from '@/components/directory/navigation'
import {
  dateLabel,
  draftBody,
  draftErrors,
  draftFrom,
  money,
  signedCents,
} from '@/components/requests/model'
import {
  detail,
  fixtureData,
  id,
  initial,
  rights,
  second,
  summary,
} from './requests-browser/fixture'

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function () {
      this.open = true
    },
  })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: function () {
      this.open = false
    },
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
function setup(
  page: RequestPage,
  lead = false,
  override?: (url: URL, req: RequestInit) => Response | undefined,
) {
  const writes: { path: string; body: Record<string, unknown> }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, req: RequestInit) => {
      const resolved = new URL(url, 'http://localhost')
      const custom = override?.(resolved, req)
      if (custom) return custom
      const path = resolved.pathname
      if (req.method === 'POST') {
        const body = JSON.parse(String(req.body))
        writes.push({ path, body })
        const state =
          body.decision === 'return'
            ? 'returned'
            : body.decision === 'reject'
              ? 'rejected'
              : lead
                ? 'approved'
                : 'pending'
        return Response.json({ data: { id, revision: 2, state } })
      }
      return Response.json({
        data: fixtureData(path, page.mode === 'correct'),
        meta: { total: 1, next_cursor: null },
      })
    }),
  )
  render(
    <RequestScreen
      {...{ page, initial }}
      permissions={rights(lead)}
      logout={() => {}}
      logoutFailed={false}
    />,
  )
  return writes
}
function next() {
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
}
async function choose(name: string, value: string) {
  const field = screen.getByLabelText(name, { exact: true })
  await waitFor(() => expect(field.querySelector('option[value="' + value + '"]')).toBeTruthy())
  fireEvent.change(field, { target: { value } })
}
test('reconhece caminhos e separa criação, consulta e revisão', () => {
  expect(requestPage(['requests'])).toEqual({ mode: 'list' })
  expect(requestPage(['requests', id, 'correct'])).toEqual({ mode: 'correct', id })
  expect(requestPage(['requests', 'bad'])).toBeNull()
  expect(requestPage(['requests', id, 'bad'])).toBeNull()
  expect(requestPage(['other', 'new'])).toBeNull()
  const access = workspaceAccess(rights(false, true))
  expect(canOpenWorkspace(['requests', id], access)).toBe(true)
  expect(canOpenWorkspace(['requests', 'queue'], access)).toBe(false)
  expect(canOpenWorkspace(['requests', 'queue'], workspaceAccess(rights(true)))).toBe(true)
})
test('calcula centavos exatos e valida os conjuntos condicionais', () => {
  expect(signedCents('92233720368547758,07')).toBe('9223372036854775807')
  for (const v of ['0', '1.555', '-1', '92233720368547758,08']) expect(signedCents(v)).toBeNull()
  expect(money('123456')).toBe('R$ 1.234,56')
  expect(dateLabel(null)).toBe('A definir')
  const d = draftFrom(detail())
  d.return_date = '2026-01-01'
  expect(draftErrors(d, 0)).toHaveProperty('return_date')
  d.same_vehicle = false
  expect(draftErrors(d, 1)).toHaveProperty('execution_type')
  expect(draftBody(d)).toHaveProperty('common_type', null)
  d.needs_lodging = true
  d.lodging_type = ''
  d.amounts = {}
  expect(draftErrors(d, 2)).toMatchObject({
    lodging_type: expect.any(String),
    beneficiaries: expect.any(String),
  })
  d.amounts = { [id]: '-1' }
  expect(draftErrors(d, 2)).toHaveProperty('amount-' + id)
  d.needs_allowance = false
  expect(draftBody(d)).toHaveProperty('allowances', [])
})
test.each([false, true])(
  'envia pedido comum com equipe e verba; reclassificação de projeto = %s',
  async (reclassify) => {
    const writes = setup({ mode: 'new' }, false, reclassify ? reclassifiedProject() : undefined)
    next()
    expect(screen.getByLabelText('Município de origem / UF')).toHaveFocus()
    await itinerary()
    next()
    await choose('Selecionar colaborador', second)
    await choose('O mesmo veículo será usado no translado e na execução?', 'yes')
    await choose('Tipo de veículo · Translado e execução', 'car')
    await choose('O veículo de execução precisa estar mobilizado?', 'no')
    next()
    await choose('A equipe precisa de hospedagem?', 'no')
    await choose('Solicitar verba?', 'yes')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sofia Alves' }))
    fireEvent.change(screen.getByLabelText('Verba de Sofia Alves (R$)'), {
      target: { value: '120,03' },
    })
    next()
    expect(screen.getByText('R$ 120,03')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Enviar para revisão' }))
    if (reclassify) {
      await waitFor(() => expect(screen.getByLabelText('Selecionar projeto')).toHaveFocus())
      expect(screen.getByLabelText('Data da ida')).toHaveValue('2026-12-20')
      await choose('Selecionar projeto', id)
      next()
      next()
      next()
      expect(screen.getByText('R$ 120,03')).toBeVisible()
      fireEvent.click(screen.getByRole('button', { name: 'Enviar para revisão' }))
    }
    await screen.findByRole('heading', { name: 'Solicitação enviada' })
    expect(writes).toHaveLength(1)
    expect(writes[0]?.body).toMatchObject({
      project_ids: [id],
      project_revisions: { [id]: reclassify ? 2 : 1 },
      departure_date: '2026-12-20',
      employee_ids: [second],
      allowances: [{ employee_id: second, requested_cents: '12003' }],
    })
  },
)
test('corrige só a data e permanece na etapa com o horário inválido', async () => {
  const writes = setup({ mode: 'new' })
  await screen.findByLabelText('Data da ida')
  next()
  const date = screen.getByLabelText('Data da ida')
  fireEvent.change(date, { target: { value: '2026-12-20' } })
  fireEvent.blur(date)
  expect(date).toHaveAttribute('aria-invalid', 'false')
  expect(screen.getByLabelText('Horário de saída')).toHaveAccessibleDescription(
    'Informe o horário de saída.',
  )
  expect(screen.getByLabelText('Município de origem / UF')).toHaveAttribute('aria-invalid', 'true')
  expect(writes).toHaveLength(0)
})
test('recupera pedido legado e reenvia o mesmo id', async () => {
  const writes = setup({ mode: 'correct', id })
  await screen.findByText('Registro migrado sem projeto')
  next()
  expect(screen.getByLabelText('Selecionar projeto')).toHaveFocus()
  await choose('Selecionar projeto', id)
  next()
  fireEvent.click(screen.getByRole('button', { name: 'Reenviar à matriz' }))
  await screen.findByRole('heading', { name: 'Pedido reenviado' })
  expect(screen.getByText('LG–2AD2BC57 retornou à fila da matriz.')).toBeVisible()
  expect(writes[0]?.path).toBe('/api/v1/requests/' + id + '/resubmissions')
  expect(writes[0]?.body.revision).toBe(1)
})
test.each([
  ['Devolver', 'Confirmar devolução', 'returned'],
  ['Reprovar', 'Confirmar reprovação', 'rejected'],
])('exige motivo para %s e preserva a revisão', async (action, confirm, state) => {
  const writes = setup({ mode: 'detail', id }, true)
  const trigger = await screen.findByRole('button', { name: action })
  fireEvent.click(trigger)
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus()
  fireEvent.click(within(dialog).getByRole('button', { name: confirm }))
  expect(screen.getByLabelText('Motivo')).toHaveFocus()
  expect(writes).toHaveLength(0)
  fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'Corrigir o município.' } })
  fireEvent.click(screen.getByRole('button', { name: confirm }))
  await screen.findByRole('heading', {
    name: state === 'returned' ? 'Solicitação devolvida' : 'Solicitação reprovada',
  })
  expect(writes[0]?.body).toMatchObject({ revision: 1, reason: 'Corrigir o município.' })
})
test('aprova por etapa e revisa positivamente a verba', async () => {
  const writes = setup({ mode: 'detail', id }, true)
  await screen.findByRole('button', { name: 'Aprovar logística' })
  fireEvent.click(screen.getByRole('button', { name: 'Aprovar logística' }))
  expect(screen.getByLabelText('Veículo da frota · Translado e execução')).toHaveFocus()
  await choose('Veículo da frota · Translado e execução', id)
  fireEvent.change(screen.getByLabelText('Valor revisado de Sofia Alves (R$)'), {
    target: { value: '100,00' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Aprovar logística' }))
  await screen.findByRole('heading', { name: 'Logística aprovada' })
  expect(writes[0]?.body).toMatchObject({
    decision: 'approve',
    assignments: [{ stage: 'common', transport: 'company_vehicle', vehicle_id: id }],
    reviewed_allowances: [{ allowance_id: id, reviewed_cents: '10000' }],
  })
})

async function itinerary() {
  await choose('Município de origem / UF', '3509502')
  await choose('Município de destino / UF', '3548500')
  fireEvent.change(screen.getByLabelText('Data da ida'), { target: { value: '2026-12-20' } })
  fireEvent.change(screen.getByLabelText('Horário de saída'), { target: { value: '07:30' } })
  await choose('Selecionar projeto', id)
}

test('cria diretamente com atribuição em duas etapas e sem verba', async () => {
  const writes = setup({ mode: 'new' }, true)
  await itinerary()
  fireEvent.change(screen.getByLabelText('Previsão de retorno · opcional'), {
    target: { value: '2026-12-24' },
  })
  await choose('Selecionar projeto', id)
  fireEvent.click(screen.getByRole('button', { name: /Remover P-104/ }))
  await choose('Selecionar projeto', id)
  next()
  await choose('Selecionar colaborador', second)
  await choose('O mesmo veículo será usado no translado e na execução?', 'no')
  await choose('Tipo de veículo · Translado', 'car')
  await choose('Tipo de veículo · Execução', 'car')
  await choose('O veículo de execução precisa estar mobilizado?', 'yes')
  fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
  expect(screen.getByLabelText('Data da ida')).toHaveValue('2026-12-20')
  next()
  next()
  await choose('A equipe precisa de hospedagem?', 'yes')
  await choose('Tipo de hospedagem', 'other')
  await choose('Solicitar verba?', 'no')
  next()
  fireEvent.click(screen.getByRole('button', { name: 'Criar logística aprovada' }))
  expect(screen.getByLabelText('Veículo da frota · Translado')).toHaveFocus()
  await choose('Veículo da frota · Translado', id)
  await choose('Veículo da frota · Execução', id)
  fireEvent.change(screen.getByLabelText('Observações · opcional'), {
    target: { value: 'Execução em Santos' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Criar logística aprovada' }))
  await screen.findByRole('heading', { name: 'Logística aprovada' })
  expect(screen.getByText('Criado pelo Gestor Geral · Ana Ribeiro')).toBeVisible()
  expect(writes[0]?.body).toMatchObject({
    kind: 'people',
    common_type: null,
    transfer_type: 'car',
    execution_type: 'car',
    lodging_type: 'other',
    needs_allowance: false,
    allowances: [],
    reviewed_allowances: [],
    assignments: [
      { stage: 'transfer', vehicle_id: id },
      { stage: 'execution', vehicle_id: id },
    ],
    notes: 'Execução em Santos',
  })
})
test('aplica período, escopo e situação, limpa o filtro e avança por cursor', async () => {
  window.history.replaceState({}, '', '/workspace/requests')
  const requests: URLSearchParams[] = []
  setup({ mode: 'list' }, true, (url) => {
    if (!url.pathname.endsWith('/requests')) return
    requests.push(url.searchParams)
    const filtered = url.searchParams.has('from'),
      next = url.searchParams.has('cursor')
    return Response.json({
      data: filtered ? [] : [summary],
      meta: { total: filtered ? 0 : 2, next_cursor: filtered || next ? null : 'following' },
    })
  })
  await screen.findByRole('link', { name: /LG–/ })
  expect(requests.at(-1)?.get('scope')).toBe('org')
  fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
  await screen.findByRole('button', { name: 'Primeira página' })
  fireEvent.click(screen.getByRole('button', { name: 'Primeira página' }))
  await screen.findByRole('button', { name: 'Próxima página' })
  fireEvent.click(screen.getByRole('button', { name: 'Filtros' }))
  fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'self' } })
  fireEvent.change(screen.getByLabelText('Ida a partir de'), { target: { value: '2026-12-01' } })
  fireEvent.change(screen.getByLabelText('Ida até'), { target: { value: '2026-12-31' } })
  fireEvent.change(screen.getByLabelText('Status da logística'), { target: { value: 'returned' } })
  fireEvent.change(screen.getByLabelText('Status da verba'), { target: { value: 'none' } })
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar filtros' }))
  await screen.findByText('Nenhum pedido para estes filtros.')
  expect(Object.fromEntries(requests.at(-1)!)).toMatchObject({
    scope: 'self',
    from: '2026-12-01',
    to: '2026-12-31',
    state: 'returned',
    finance_state: 'none',
  })
  fireEvent.click(screen.getByRole('button', { name: 'Filtros' }))
  fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }))
  await screen.findByRole('link', { name: /LG–/ })
  expect(screen.getByRole('link', { name: 'Nova solicitação' })).toHaveAttribute(
    'href',
    '/workspace/requests/new',
  )
})
test('exibe vazio ou falha recuperável e restringe o acesso à fila', async () => {
  let fail = true
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      fail
        ? Response.json({ error: { code: 'DEPENDENCY_UNAVAILABLE' } }, { status: 503 })
        : Response.json({ data: [], meta: { total: 0 } }),
    ),
  )
  const list = render(
    <RequestsList context={id} queue={true} org={true} self={false} create={false} />,
  )
  await screen.findByRole('button', { name: 'Tentar novamente' })
  fail = false
  fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))
  await screen.findByText('Nenhum pedido aguardando revisão.')
  expect(screen.queryByRole('link', { name: 'Nova solicitação' })).toBeNull()
  list.unmount()
  setup({ mode: 'queue' }, false)
  expect(screen.getByRole('alert')).toHaveTextContent('Você não tem acesso')
})
test('expõe atribuição e revisão financeira e omite decisão posterior', () => {
  const d = detail('approved')
  d.assignments = [
    {
      stage: 'common',
      transport: 'company_vehicle',
      vehicle_id: id,
      plate: 'ABC-1234',
      make: null,
      model: null,
    },
  ]
  d.creation_mode = 'direct'
  d.finance_state = 'awaiting_finance'
  d.allowances[0]!.reviewed_cents = '10000'
  render(<RequestDetails d={d} context={id} review={false} onSaved={() => {}} />)
  expect(screen.getByText('Criado pelo Gestor Geral')).toBeVisible()
  expect(screen.getByText(/Revisado R\$ 100,00/)).toBeVisible()
  expect(screen.getByText(/Veículo da empresa · ABC-1234/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Aprovar logística' })).toBeNull()
})
test('perda de autoria impede correção mesmo com endereço direto', async () => {
  const d = detail('returned')
  d.can_correct = false
  setup({ mode: 'correct', id }, false, (url) =>
    url.pathname.endsWith('/' + id) ? Response.json({ data: d }) : undefined,
  )
  await screen.findByRole('heading', { name: 'Correção indisponível' })
  expect(screen.queryByRole('button', { name: 'Continuar' })).toBeNull()
})

function reclassifiedProject() {
  let changed = true
  return (url: URL, req: RequestInit) => {
    if (req.method === 'POST' && changed) {
      changed = false
      return Response.json(
        {
          error: {
            code: 'PROJECT_CHANGED',
            fields: [{ path: 'project_ids', code: 'stale_revision' }],
          },
        },
        { status: 409 },
      )
    }
    if (url.pathname.endsWith('/projects') && !changed)
      return Response.json({
        data: [{ ...detail().projects[0], revision: 2, label: 'Projeto revisado' }],
      })
  }
}
test('projeto reclassificado permite nova seleção e conserva revisão do pedido', async () => {
  const saved = setup({ mode: 'correct', id }, false, reclassifiedProject())
  await screen.findByText('Registro migrado sem projeto')
  await choose('Selecionar projeto', id)
  next()
  fireEvent.click(screen.getByRole('button', { name: 'Reenviar à matriz' }))
  await screen.findByRole('heading', { name: /Corrigir LG/ })
  await waitFor(() => expect(screen.getByLabelText('Selecionar projeto')).toHaveFocus())
  expect(screen.getByText('P-104 · Expansão Sul · Vale')).toBeVisible()
  await choose('Selecionar projeto', id)
  next()
  fireEvent.click(screen.getByRole('button', { name: 'Reenviar à matriz' }))
  await screen.findByRole('heading', { name: 'Pedido reenviado' })
  expect(saved[0]?.path).toBe('/api/v1/requests/' + id + '/resubmissions')
  expect(saved[0]?.body).toMatchObject({
    revision: 1,
    project_ids: [id],
    project_revisions: { [id]: 2 },
    departure_date: '2026-12-10',
    employee_ids: [second],
    allowances: [{ employee_id: second, requested_cents: '12000' }],
    notes: 'Visita ao projeto.',
  })
})

test.each(['materials', 'mixed'] as const)(
  'envia a modalidade %s com a sequência aplicável e os itens revisados',
  async (kind) => {
    const writes = setup({ mode: 'new' })
    await choose('Modalidade da solicitação', kind)
    await itinerary()
    next()
    if (kind === 'mixed') {
      next()
      expect(screen.getByLabelText('Selecionar colaborador')).toHaveFocus()
      await choose('Selecionar colaborador', second)
      await choose('O mesmo veículo será usado no translado e na execução?', 'yes')
      await choose('Tipo de veículo · Translado e execução', 'car')
      await choose('O veículo de execução precisa estar mobilizado?', 'no')
      next()
      await choose('A equipe precisa de hospedagem?', 'no')
      await choose('Solicitar verba?', 'no')
      next()
    }
    next()
    expect(screen.getByLabelText('Necessidade de transporte')).toHaveFocus()
    fireEvent.change(screen.getByLabelText('Necessidade de transporte'), {
      target: { value: 'Carga frágil' },
    })
    await choose('Destinatário', second)
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Medidor' } })
    fireEvent.change(screen.getByLabelText('Quantidade'), { target: { value: '0' } })
    next()
    expect(screen.getByLabelText('Quantidade')).toHaveFocus()
    fireEvent.change(screen.getByLabelText('Quantidade'), { target: { value: '2' } })
    next()
    expect(screen.getByText('Medidor')).toBeVisible()
    expect(screen.getByText('Rafael Nunes')).toBeVisible()
    if (kind === 'materials') expect(screen.queryByText('Hospedagem')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Enviar para revisão' }))
    await screen.findByRole('heading', { name: 'Solicitação enviada' })
    expect(writes).toHaveLength(1)
    expect(writes[0]?.body).toMatchObject({
      kind,
      shipment: { recipient_account_id: second, items: [{ description: 'Medidor', quantity: 2 }] },
    })
    if (kind === 'materials') expect(writes[0]?.body).not.toHaveProperty('employee_ids')
    else expect(writes[0]?.body).toHaveProperty('employee_ids', [second])
  },
)

test('descarta dados das etapas abandonadas durante a troca de modalidade', async () => {
  const { changeKind } = await import('@/components/requests/model')
  const d = draftFrom(detail())
  const mixed = changeKind(d, 'mixed')
  mixed.shipment.transport_need = 'Refrigeração'
  const materials = changeKind(mixed, 'materials')
  expect(materials.team).toEqual([])
  expect(materials.amounts).toEqual({})
  expect(draftBody(materials)).not.toHaveProperty('allowances')
  expect(changeKind(materials, 'mixed').needs_lodging).toBeNull()
  const people = changeKind(materials, 'people')
  expect(people.shipment.transport_need).toBe('')
  expect(draftBody(people)).not.toHaveProperty('shipment')
})
