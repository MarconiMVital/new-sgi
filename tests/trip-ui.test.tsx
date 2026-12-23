// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { beforeEach, afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  workspaceAccess,
  directoryLinks,
  canOpenWorkspace,
} from '@/components/directory/navigation'
import { DirectoryScreen } from '@/components/directory/workspace'
import { RequestScreen } from '@/components/requests/workspace'
import { TripOverview, TripReceipt } from '@/components/requests/trip-overview'
import { type TripMode, requestPage } from '@/components/requests/routes'
import { assignmentBody } from '@/components/requests/model'
import { saoPauloTime, tripInstant, vehiclesOnDay } from '@/components/requests/trip-time'
import { id, initial, rights, second, trip } from './requests-browser/fixture'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-21T12:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.unstubAllGlobals()
})
function configure(mode: TripMode, data = trip(), conflict = false, holdWrite?: Promise<void>) {
  const writes: { method: string | undefined; path: string; body: Record<string, unknown> }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (raw: string, req: RequestInit) => {
      const path = new URL(raw, 'http://localhost').pathname
      if (req.method === 'POST' || req.method === 'PUT') {
        writes.push({ method: req.method, path, body: JSON.parse(String(req.body)) })
        await holdWrite
        data.revision++
        if (conflict && writes.length === 1)
          return Response.json({ error: { code: 'STALE_REVISION' } }, { status: 409 })
        return Response.json({ data: { id, revision: data.revision, state: 'approved' } })
      }
      if (path.endsWith('/vehicles'))
        return Response.json({
          data: [{ id: second, plate: 'DEF-4321', make: 'Fiat', model: 'Ducato' }],
        })
      return Response.json({ data: structuredClone(data) })
    }),
  )
  render(
    <RequestScreen
      page={{ mode, id }}
      initial={initial}
      permissions={rights(true)}
      logout={() => {}}
      logoutFailed={false}
    />,
  )
  return writes
}
function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } })
}
test('resolve horário de São Paulo inclusive nas transições históricas do fuso', () => {
  expect(tripInstant('2026-12-10T11:00')).toBe('2026-12-10T14:00:00.000Z')
  expect(tripInstant('2018-11-04T00:30')).toBeNull()
  expect(tripInstant('2018-12-01T12:00')).toBe('2018-12-01T14:00:00.000Z')
  expect(tripInstant('')).toBeNull()
  expect(saoPauloTime(new Date('2026-12-10T02:59:00Z'))).toBe('2026-12-09T23:59')
})
test('usa a interseção do dia local com o período, ignora atribuição sem trecho e consolida etapas', () => {
  const d = trip(),
    a = d.assignments[0]!
  d.effective_end = '2026-12-11'
  d.assignments = [
    { ...a, valid_until: '2026-12-11T03:00:00Z' },
    { ...a, vehicle_id: second, plate: 'DEF-4321', valid_from: '2026-12-11T03:00:00Z' },
    { ...a, valid_until: a.valid_from },
    { ...a, vehicle_id: null, plate: null },
  ]
  expect(vehiclesOnDay(d, '2026-12-11')).toEqual({ [second]: 'DEF-4321' })
  expect(vehiclesOnDay(d, '2026-12-10')).toEqual({ [id]: 'ABC-1234' })
  expect(vehiclesOnDay(d, '2026-12-09')).toEqual({})
  expect(vehiclesOnDay(d, '2026-12-12')).toEqual({})
})
test('mostra o estado da viagem e os vínculos com escopo de leitura', () => {
  const d = trip()
  d.can_use = false
  d.can_review = false
  d.status = 'ended'
  d.assignments[0]!.valid_until = d.assignments[0]!.valid_from
  d.events.push({
    revision: 3,
    operation: 'trips.finish',
    actor_name: 'Rafael',
    at: '2026-12-11T12:00:00Z',
    changes: {},
  })
  render(<TripOverview data={d} />)
  expect(screen.getByText('Encerrada')).toBeVisible()
  expect(screen.queryByRole('link')).toBeNull()
  fireEvent.click(screen.getByText('Deslocamento e execução · ABC-1234'))
  expect(screen.getByText('Substituído antes da partida')).toBeVisible()
  expect(screen.queryByText('Veículo reservado')).toBeNull()
})
test('substitui o veículo da etapa com motivo e início efetivo', async () => {
  const writes = configure('transport')
  const button = await screen.findByRole('button', { name: 'Confirmar troca' })
  fireEvent.click(button)
  expect(screen.getByLabelText('Novo veículo', { exact: true })).toHaveFocus()
  await screen.findByRole('option', { name: /DEF-4321/ })
  change('Novo veículo', second)
  change('Data e hora da troca (São Paulo)', '2026-12-10T11:00')
  change('Motivo obrigatório', 'Reparo necessário')
  fireEvent.click(button)
  await screen.findByRole('heading', { name: 'Veículo substituído' })
  expect(writes).toEqual([
    {
      method: 'POST',
      path: '/api/v1/requests/' + id + '/transport-replacements',
      body: {
        revision: 2,
        assignment_id: id,
        vehicle_id: second,
        effective_at: '2026-12-10T14:00:00.000Z',
        reason: 'Reparo necessário',
      },
    },
  ])
})
test('corrige o conjunto do veículo e preserva zero explícito e dia', async () => {
  const d = trip(),
    a = d.assignments[0]!
  a.valid_until = '2026-12-10T14:00:00Z'
  d.assignments.push({
    ...a,
    id: second,
    vehicle_id: second,
    plate: 'DEF-4321',
    valid_from: a.valid_until,
    valid_until: null,
  })
  d.usage = [
    { vehicle_id: id, project_id: id, day: d.departure_date, km: '30.000' },
    { vehicle_id: second, project_id: id, day: d.departure_date, km: '80.000' },
  ]
  const writes = configure('usage', d)
  await screen.findByLabelText('Dia de uso')
  change('Dia de uso', '2026-12-09')
  expect(screen.getByText('Nenhum veículo atribuído neste dia.')).toBeVisible()
  change('Dia de uso', d.departure_date)
  change('Veículo atribuído', second)
  const label = 'P-104 · Expansão Sul · Vale (km)'
  expect(screen.getByLabelText(label)).toHaveValue('80,000')
  change('Veículo atribuído', id)
  expect(screen.getByLabelText(label)).toHaveValue('30,000')
  change(label, '-1')
  const button = screen.getByRole('button', { name: 'Salvar quilômetros' })
  fireEvent.click(button)
  expect(screen.getByLabelText(label)).toHaveFocus()
  change(label, '35,125')
  change('P-208 · Operação Litoral · Interno (km)', '0')
  fireEvent.click(button)
  await screen.findByRole('heading', { name: 'Quilômetros registrados' })
  expect(writes[0]).toMatchObject({
    method: 'PUT',
    path: '/api/v1/requests/' + id + '/usage/2026-12-10/' + id,
    body: {
      revision: 2,
      entries: [
        { project_id: id, km: '35.125' },
        { project_id: second, km: '0' },
      ],
    },
  })
})
test('mantém a chave de uso durante a gravação e só grava uma intenção', async () => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const writes = configure('usage', trip(), false, gate)
  const day = await screen.findByLabelText('Dia de uso')
  const km = screen.getByLabelText(/P-104.*km/)
  fireEvent.change(km, { target: { value: '1,001' } })
  fireEvent.click(screen.getByRole('button', { name: 'Salvar quilômetros' }))
  try {
    expect(day).toBeDisabled()
    expect(screen.getByLabelText('Veículo atribuído')).toBeDisabled()
    expect(km).toBeDisabled()
    expect(writes).toHaveLength(1)
  } finally {
    release()
  }
  await screen.findByRole('heading', { name: 'Quilômetros registrados' })
})
test('uma revisão que retira o veículo não associa o rascunho a outro veículo', async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  const d = trip()
  const writes = configure('usage', d, true)
  const vehicle = await screen.findByLabelText('Veículo atribuído')
  change('P-104 · Expansão Sul · Vale (km)', '35,125')
  fireEvent.click(screen.getByRole('button', { name: 'Salvar quilômetros' }))
  const review = await screen.findByRole('button', { name: 'Conferir revisão atual' })
  d.assignments = [{ ...d.assignments[0]!, id: second, vehicle_id: second, plate: 'DEF-4321' }]
  fireEvent.click(review)
  const acknowledge = await screen.findByRole('button', { name: 'Rever meu preenchimento' })
  await waitFor(() => expect(acknowledge).toBeEnabled())
  fireEvent.click(acknowledge)
  expect(vehicle).toHaveValue('')
  expect(screen.getByRole('button', { name: 'Salvar quilômetros' })).toBeDisabled()
  change('Veículo atribuído', second)
  fireEvent.click(screen.getByRole('button', { name: 'Descartar alterações' }))
  expect(screen.getByLabelText(/P-104.*km/)).toHaveValue('')
  expect(writes).toHaveLength(1)
})
test('solicita confirmação antes de abandonar quilômetros digitados', async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  const writes = configure('usage')
  const day = await screen.findByLabelText('Dia de uso')
  change('P-104 · Expansão Sul · Vale (km)', '1,250')
  day.focus()
  change('Dia de uso', '2026-12-10')
  expect(screen.getByRole('dialog')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus()
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(day).toHaveFocus()
  expect(writes).toHaveLength(0)
})
test('confirma descarte ao trocar dia ou veículo e preserva os erros de cada projeto', async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  const d = trip()
  const original = d.assignments[0]!
  const at = '2026-12-10T14:00:00Z'
  original.valid_until = at
  d.assignments.push({
    ...original,
    id: second,
    vehicle_id: second,
    plate: 'DEF-4321',
    valid_from: at,
    valid_until: null,
  })
  const writes = configure('usage', d)
  await screen.findByLabelText('Dia de uso')
  change('Dia de uso', d.departure_date)
  change('Veículo atribuído', id)
  const fields = screen.getAllByLabelText(/\(km\)$/)
  for (const field of fields) fireEvent.change(field, { target: { value: '-1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Salvar quilômetros' }))
  fireEvent.change(fields[0]!, { target: { value: '35,125' } })
  expect(fields[0]).toHaveAttribute('aria-invalid', 'false')
  expect(fields[1]).toHaveAttribute('aria-invalid', 'true')
  change('Dia de uso', '2026-12-11')
  expect(screen.getByRole('dialog')).toBeVisible()
  fireEvent.click(screen.getByRole('dialog').querySelector('button')!)
  expect(fields[0]).toHaveValue('35,125')
  expect(screen.getByLabelText('Dia de uso')).toHaveValue(d.departure_date)
  change('Veículo atribuído', second)
  fireEvent.click(screen.getByRole('button', { name: 'Descartar alterações' }))
  expect(fields[0]).toHaveValue('')
  change('Veículo atribuído', id)
  expect(fields[0]).toHaveValue('')
  expect(writes).toHaveLength(0)
})

test.each([
  ['2026-12-13', '2026-12-14', 'prorrogação', 'extension'],
  ['2026-12-13', '2026-12-12', 'antecipação', 'final-date'],
])('revisa novo prazo %s → %s', async (original, day, action, endpoint) => {
  const d = trip()
  d.return_date = d.effective_end = original
  const writes = configure('return-date', d)
  await screen.findByLabelText('Data final')
  change('Data final', day)
  fireEvent.click(screen.getByRole('button', { name: 'Revisar alteração' }))
  expect(screen.getByText('Novo fim')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(screen.getByLabelText('Data final')).toHaveValue(day)
  fireEvent.click(screen.getByRole('button', { name: 'Revisar alteração' }))
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar ' + action }))
  await waitFor(() => expect(writes).toHaveLength(1))
  expect(writes[0]?.path).toBe('/api/v1/requests/' + id + '/' + endpoint)
})
test('informa término sem previsão e revisa conflito antes de tentar outra vez', async () => {
  const writes = configure('return-date', trip(), true)
  const button = await screen.findByRole('button', { name: 'Confirmar data' })
  change('Data final', '2025-01-01')
  fireEvent.click(button)
  expect(screen.getByLabelText('Data final')).toHaveFocus()
  change('Data final', '2026-12-13')
  fireEvent.click(button)
  fireEvent.click(await screen.findByRole('button', { name: 'Conferir revisão atual' }))
  const confirm = await screen.findByRole('button', { name: 'Rever meu preenchimento' })
  await waitFor(() => expect(confirm).toBeEnabled())
  fireEvent.click(confirm)
  expect(screen.getByLabelText('Data final')).toHaveValue('2026-12-13')
  fireEvent.click(button)
  await screen.findByRole('heading', { name: 'Data final registrada' })
  expect(writes.map((w) => w.body.revision)).toEqual([2, 3])
})
test('acesso de edição pode ser revogado entre navegação e carregamento', async () => {
  const d = trip()
  d.can_use = false
  configure('usage', d)
  expect(await screen.findByRole('alert')).toHaveTextContent('Esta operação não está disponível')
  for (const mode of ['transport', 'usage', 'return-date']) {
    expect(requestPage(['requests', id, mode])).toEqual({ id, mode })
  }
})
test('contrato de atribuição inicial mantém separadas as opções sem frota', () => {
  const options = ['rental', 'bus', 'requester_vehicle'] as const
  for (const kind of options)
    expect(assignmentBody(['common'], { common: { transport: kind, vehicle: null } })).toEqual([
      { stage: 'common', transport: kind },
    ])
})

test.each(['trip.usage', 'request.review'])(
  'o menu dá entrada ao titular com somente %s',
  async (permission) => {
    const grants = rights(true)
    grants.actions = grants.actions.filter((g) => g.permission === permission)
    const access = workspaceAccess(grants)
    const link = directoryLinks(access).find((item) => item.label === 'Transporte e uso')
    expect(link?.path).toBe('/workspace/requests/transport')
    expect(canOpenWorkspace(['requests', id], access)).toBe(false)
    expect(canOpenWorkspace(['requests', 'transport'], access)).toBe(true)
    const routes: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/directory/access'))
          return Response.json({
            data: { admin: false, employee_read: false, employee_write: false },
          })
        routes.push(url)
        return Response.json({
          data: [
            {
              id,
              departure_date: '2026-12-10',
              origin_label: 'Campinas / SP',
              destination_label: 'Santos / SP',
              can_use: permission === 'trip.usage',
              can_review: permission === 'request.review',
            },
          ],
          meta: { next_cursor: null, total: 1 },
        })
      }),
    )
    const home = render(
      <DirectoryScreen
        initial={initial}
        permissions={grants}
        page={{ area: 'home', mode: 'list' }}
        logout={() => {}}
        logoutFailed={false}
      />,
    )
    const [entry] = await screen.findAllByRole('link', { name: 'Transporte e uso' })
    const page = requestPage(
      new URL(entry!.getAttribute('href')!, 'http://localhost').pathname.split('/').slice(2),
    )!
    home.unmount()
    render(
      <RequestScreen
        page={page}
        initial={initial}
        permissions={grants}
        logout={() => {}}
        logoutFailed={false}
      />,
    )
    const expected = permission === 'trip.usage' ? 'Uso por projeto' : 'Revisar retorno'
    expect(await screen.findByRole('link', { name: expected })).toHaveAttribute(
      'href',
      expect.stringContaining('/' + id + '/'),
    )
    expect(
      screen.queryByRole('link', {
        name: permission === 'trip.usage' ? 'Revisar retorno' : 'Uso por projeto',
      }),
    ).toBeNull()
    expect(routes.every((path) => path.startsWith('/api/v1/requests/transport-options?'))).toBe(
      true,
    )
  },
)

test('o comprovante de uma revisão antiga mantém os quilômetros e o término daquela revisão', () => {
  const d = trip()
  d.usage = [{ project_id: id, vehicle_id: id, day: '2026-12-10', km: '99' }]
  d.effective_end = '2027-01-01'
  d.events = [
    {
      revision: 3,
      operation: 'trips.usage',
      actor_name: 'Gestor',
      at: '2026-12-10T17:00:00Z',
      changes: { vehicle_id: id, day: '2026-12-10', after: [{ project_id: id, km: '8.125' }] },
    },
    {
      revision: 4,
      operation: 'trips.finish',
      actor_name: 'Gestor',
      at: '2026-12-12T12:00:00Z',
      changes: { return_date: null, effective_end: '2026-12-11' },
    },
  ]
  const receipt = render(<TripReceipt data={d} revision={3} mode="usage" back="/workspace" />)
  expect(screen.getByText('8,125 km distribuídos · 1 projeto')).toBeVisible()
  receipt.rerender(<TripReceipt data={d} revision={4} mode="return-date" back="/workspace" />)
  expect(screen.getByText('11/12/2026')).toBeVisible()
  expect(screen.getByText('Encerrada')).toBeVisible()
  expect(screen.queryByText('01/01/2027')).toBeNull()
  receipt.rerender(<TripReceipt data={d} revision={1} mode="usage" back="/workspace" />)
  expect(screen.getByText('Quilometragem indisponível nesta revisão.')).toBeVisible()
})
