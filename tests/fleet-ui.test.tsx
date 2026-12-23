// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, vi, test, expect } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FleetScreen } from '@/components/fleet/workspace'
import { fleetPage, type FleetPage } from '@/components/fleet/routes'
import { workspaceAccess, canOpenWorkspace } from '@/components/directory/navigation'
import type { SessionPermissions } from '@/lib/permissions/contracts'
import { vehicle as vehicleSchema, type VehicleDetail } from '@/lib/fleet/contracts'
import * as files from '@/components/files/upload'
import * as content from '@/components/files/content'

const id = '2ad2bc57-1449-4005-9dfe-92e23e1035b3',
  second = '77065346-2e4d-45c1-a0d8-31070b0b263a'
const initial = {
  context: id,
  role: 'member' as const,
  org_id: id,
  unit_id: second,
  company_name: 'Empresa de ensaio',
  employee_name: 'Ana',
}
const vehicle: VehicleDetail = {
  id,
  plate: 'ABC-0007',
  make: 'Fiat',
  model: 'Strada',
  unit_id: id,
  unit_name: 'Filial A',
  revision: 1,
  municipality: '3509502',
  municipality_name: 'Campinas',
  vehicle_type: null,
  vehicle_type_label: null,
  ownership: 'own',
  ownership_label: 'Próprio',
  projects: [],
  documents: [],
}
const companyCity = { code: '3509502', name: 'Campinas', uf: 'SP' }
const rights = (codes: string[], lead = false): SessionPermissions => ({
  admin: false,
  lead,
  actions: codes.map((permission) => ({
    permission,
    scope: 'org',
    unit_id: null,
    unit_name: null,
    group_id: id,
    group_name: 'Frota',
  })),
})
const ok = (data: unknown, meta = {}) => Response.json({ data, meta })
type Override = (path: string, req: RequestInit) => Response | undefined
function api(override?: Override) {
  const f = vi.fn(async (u: string, req: RequestInit) => {
    const path = u.replace('/api/v1/', '')
    const custom = override?.(path, req)
    if (custom) return custom
    if (req.method) return ok({ id, revision: 2 })
    if (path.startsWith('selectors/units'))
      return ok([
        { id, name: 'Filial A', city: companyCity },
        { id: second, name: 'Filial B', city: null },
      ])
    if (path.startsWith('selectors/municipalities')) return ok([companyCity])
    if (path.startsWith('selectors/vehicle-catalogs')) {
      const own = path.includes('kind=ownership')
      return ok([
        {
          id,
          kind: own ? 'ownership' : 'vehicle_type',
          code: own ? 'own' : 'bus',
          label: own ? 'Próprio' : 'Ônibus',
        },
      ])
    }
    if (path.startsWith('selectors/projects'))
      return ok([
        {
          id: second,
          revision: 1,
          code: 'P-104',
          label: 'Expansão',
          client_name: null,
          client_id: null,
          is_internal: true,
        },
      ])
    if (path === 'vehicles/facets')
      return ok({
        units: [{ id, name: 'Filial A' }],
        municipalities: [],
        projects: [],
        clients: [],
      })
    if (path.startsWith('vehicles?')) {
      const row = vehicleSchema.strip().parse(vehicle)
      return ok([row], { total: 7, next_cursor: null })
    }
    if (path.endsWith('/history'))
      return ok([
        {
          id,
          effective_at: '2026-12-21T12:00:00Z',
          valid_until: null,
          unit_id: id,
          unit_name: 'Filial A',
          plate: vehicle.plate,
          municipality: '3509502',
          municipality_name: 'Campinas',
          ownership: 'own',
          ownership_label: 'Próprio',
        },
      ])
    return ok(vehicle)
  })
  vi.stubGlobal('fetch', f)
  return f
}
function show(page: FleetPage, permissions: SessionPermissions) {
  return render(
    <FleetScreen
      initial={initial}
      permissions={permissions}
      page={page}
      logout={() => {}}
      logoutFailed={false}
    />,
  )
}
function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } })
}
function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
}
beforeEach(() => {
  window.history.replaceState(null, '', '/workspace/vehicles')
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
})
test('rotas válidas e autorização da frota independem do bloco Admin', () => {
  const admin = workspaceAccess({ lead: false, admin: true, actions: [] })
  expect(canOpenWorkspace(['vehicles'], admin)).toBe(false)
  expect(canOpenWorkspace(['vehicles', 'new'], admin)).toBe(false)
  expect(canOpenWorkspace(['notifications'], workspaceAccess(rights([], true)))).toBe(false)
  expect(fleetPage(['vehicles', id, 'edit'])).toEqual({ mode: 'edit', id })
  expect(fleetPage(['vehicles', id, 'history'])).toEqual({ mode: 'history', id })
  for (const path of [
    ['vehicles', 'invalid'],
    ['vehicles', id, 'remove'],
    ['notifications', id],
    ['vehicles', 'new', 'bad'],
  ])
    expect(fleetPage(path)).toBeNull()
  api()
  show({ mode: 'detail', id }, rights(['fleet.write']))
  expect(screen.getByRole('alert')).toHaveTextContent('não tem acesso')
})
test('filtros, contagem e ausência de ação de escrita para leitor', async () => {
  const f = api()
  show({ mode: 'list' }, rights(['fleet.read']))
  await screen.findByText('7 veículos')
  expect(screen.queryByRole('link', { name: 'Cadastrar veículo' })).toBeNull()
  click('Filtros')
  await screen.findByText('Todos', { selector: 'select[name=unit_id] option' })
  change('Unidade', id)
  change('Placa', 'abc')
  click('Aplicar filtros')
  await waitFor(() =>
    expect(f.mock.calls.some(([u]) => u.includes('plate=abc') && u.includes('unit_id=' + id))).toBe(
      true,
    ),
  )
  expect(window.location.search).not.toContain(id)
  click('Limpar filtros')
  await screen.findByRole('link', { name: 'ABC-0007' })
})
test('revalida a identificação por campo e conserva a recusa de placa do servidor', async () => {
  api((_path, req) =>
    req.method === 'POST'
      ? Response.json(
          { error: { code: 'PLATE_TAKEN', fields: [{ path: 'plate', code: 'duplicate' }] } },
          { status: 409 },
        )
      : undefined,
  )
  show({ mode: 'new' }, rights(['fleet.write']))
  await screen.findByRole('option', { name: 'Filial A' })
  click('Salvar cadastro')
  const labels = ['Marca', 'Modelo', 'Unidade vinculada', 'Propriedade', 'Placa']
  const values = ['Fiat', 'Strada', id, 'own', 'ABC-1234']
  for (const [index, label] of labels.entries()) {
    const field = screen.getByLabelText(label, { exact: true })
    expect(field).toHaveAttribute('aria-invalid', 'true')
    change(label, values[index]!)
    expect(field).toHaveAttribute('aria-invalid', 'false')
  }
  click('Salvar cadastro')
  const plate = screen.getByLabelText('Placa')
  await waitFor(() => expect(plate).toHaveAccessibleDescription('Confira a placa do veículo.'))
  change('Placa', 'ABC1234')
  expect(plate).toHaveAttribute('aria-invalid', 'true')
  expect(plate).toHaveAccessibleDescription('Confira a placa do veículo.')
})
test('escritor sem leitura cadastra, sugere município e vincula o projeto pelo ID', async () => {
  const f = api()
  show({ mode: 'new' }, rights(['fleet.write']))
  click('Salvar cadastro')
  expect(screen.getByLabelText('Placa')).toHaveFocus()
  for (const [label, value] of [
    ['Placa', 'ABC-1234'],
    ['Marca', 'Fiat'],
    ['Modelo', 'Toro'],
  ])
    change(label!, value!)
  await screen.findByRole('option', { name: 'Filial A' })
  change('Unidade vinculada', id)
  expect(screen.getByLabelText('Município / UF · IBGE', { exact: true })).toHaveValue('3509502')
  change('Município / UF · IBGE', '')
  change('Unidade vinculada', second)
  change('Propriedade', 'own')
  change('Tipo do veículo', 'bus')
  expect(screen.getByLabelText('Propriedade', { exact: true })).toHaveValue('own')
  click('Vincular projeto')
  await screen.findByRole('option', { name: 'P-104 · Expansão · Interno' })
  change('Projeto', second)
  change('Primeiro dia', '2026-12-20')
  click('Salvar cadastro')
  await screen.findByRole('heading', { name: 'Veículo cadastrado' })
  const post = f.mock.calls.find(([u, req]) => u.endsWith('vehicles') && req.method === 'POST')!
  expect(JSON.parse(String(post[1].body))).toMatchObject({
    unit_id: second,
    municipality: null,
    ownership: 'own',
    vehicle_type: 'bus',
    projects: [{ project_id: second, expected_revision: 1, valid_from: '2026-12-20' }],
  })
})
test.each([true, false])(
  'conflito de projeto identificado (%s) preserva a outra escolha e as datas',
  async (identified) => {
    let changed = false
    const stable = {
      id,
      code: 'P-300',
      label: 'Fixo',
      revision: 8,
      is_internal: true,
      client_id: null,
      client_name: null,
    }
    const f = api((p, req) => {
      if (p.startsWith('selectors/projects'))
        return ok([
          stable,
          {
            id: second,
            code: 'P-104',
            label: 'Expansão',
            revision: changed ? 4 : 3,
            is_internal: !changed,
            client_id: changed ? id : null,
            client_name: changed ? 'Cliente A' : null,
          },
        ])
      if (req.method === 'PATCH' && !changed) {
        changed = true
        const fields = identified ? [{ path: 'projects.' + second, code: 'stale_revision' }] : []
        return Response.json({ error: { code: 'PROJECT_CHANGED', fields } }, { status: 409 })
      }
    })
    show({ mode: 'edit', id }, rights(['fleet.write']))
    await screen.findByRole('button', { name: 'Vincular projeto' })
    click('Vincular projeto')
    await screen.findByRole('option', { name: 'P-300 · Fixo · Interno' })
    change('Projeto', id)
    change('Primeiro dia', '2026-01-01')
    click('Vincular projeto')
    await waitFor(() =>
      expect(screen.getAllByRole('option', { name: 'P-104 · Expansão · Interno' })).toHaveLength(2),
    )
    const choices = screen.getAllByLabelText('Projeto', { exact: true })
    const dates = screen.getAllByLabelText('Primeiro dia')
    fireEvent.change(choices[1]!, { target: { value: second } })
    fireEvent.change(dates[1]!, { target: { value: '2026-10-01' } })
    click('Salvar alterações')
    await screen.findByRole('button', { name: 'Rever P-104 · Expansão · Interno' })
    const reviewStable = screen.queryByRole('button', { name: 'Rever P-300 · Fixo · Interno' })
    expect(!!reviewStable).toBe(!identified)
    expect(choices[0]).toHaveValue(id)
    expect(choices[1]).toHaveValue(second)
    expect(screen.getByRole('button', { name: 'Salvar alterações' })).toBeDisabled()
    click('Rever P-104 · Expansão · Interno')
    await screen.findByRole('option', { name: 'P-104 · Expansão · Cliente A' })
    expect(choices[1]).toHaveFocus()
    expect(choices[1]).toHaveValue('')
    expect(choices[0]).toHaveValue(id)
    expect(dates[0]).toHaveValue('2026-01-01')
    expect(dates[1]).toHaveValue('2026-10-01')
    fireEvent.change(choices[1]!, { target: { value: second } })
    click('Salvar alterações')
    await screen.findByRole('heading', { name: 'Cadastro atualizado' })
    const sent = f.mock.calls
      .filter(([, r]) => r.method === 'PATCH')
      .map(([, r]) => JSON.parse(String(r.body)).projects)
    expect(sent).toEqual(
      [3, 4].map((expected_revision) => [
        { project_id: id, expected_revision: 8, valid_from: '2026-01-01', valid_to: null },
        { project_id: second, expected_revision, valid_from: '2026-10-01', valid_to: null },
      ]),
    )
  },
)
test('rascunho já inspecionado e vencido no vínculo pode ser descartado e substituído na ficha', async () => {
  const keyboard = userEvent.setup()
  vi.spyOn(files, 'reserveFile')
    .mockResolvedValue({
      id,
      state: 'reserved',
      upload_url: 'https://upload.invalid',
      expires_at: '2030-01-01T00:00:00Z',
      ticket: 'ticket',
      draft_handle: 'draft',
    })
    .mockResolvedValueOnce({
      id: second,
      state: 'reserved',
      upload_url: 'https://upload.invalid',
      expires_at: '2030-01-01T00:00:00Z',
      ticket: 'ticket',
      draft_handle: 'old-draft',
    })
  vi.spyOn(files, 'transferFile').mockResolvedValue()
  vi.spyOn(files, 'finishFile').mockResolvedValue(true)
  vi.spyOn(files, 'cancelFile').mockResolvedValue()
  let binds = 0
  api((p, req) =>
    p.endsWith('/documents') && req.method === 'POST' && !binds++
      ? Response.json({ error: { code: 'STATE_CONFLICT' } }, { status: 409 })
      : undefined,
  )
  show({ mode: 'detail', id }, rights(['fleet.read', 'fleet.write']))
  await screen.findByRole('button', { name: 'Adicionar documento' })
  for (const filename of ['Primeiro', 'Substituto']) {
    const trigger = screen.getByRole('button', { name: 'Adicionar documento' })
    if (filename === 'Primeiro') trigger.focus()
    await keyboard.keyboard('{Enter}')
    change('Nome do documento', filename)
    fireEvent.change(screen.getByLabelText('Arquivo', { exact: true }), {
      target: { files: [new File(['pdf'], filename + '.pdf', { type: 'application/pdf' })] },
    })
    click('Salvar documento')
    if (filename === 'Primeiro') {
      await screen.findByRole('button', { name: 'Descartar rascunho' })
      screen.getByRole('button', { name: 'Descartar rascunho' }).focus()
      await keyboard.keyboard('{Enter}')
      expect(screen.getByRole('button', { name: 'Adicionar documento' })).toHaveFocus()
      expect(files.cancelFile).toHaveBeenCalledWith(id, second)
    }
  }
  await screen.findByText('Documento vinculado.')
  expect(binds).toBe(2)
})
test('transferência envia exclusivamente revisão e nova unidade, preservando município e rascunho ao conflito', async () => {
  let edits = 0,
    reads = 0
  const f = api((p, req) => {
    if (p.endsWith('?view=edit-v2'))
      return ok({ ...vehicle, document_series: [], revision: ++reads })
    if (req.method === 'PATCH' && !edits++)
      return Response.json({ error: { code: 'STALE_REVISION' } }, { status: 409 })
  })
  show({ mode: 'edit', id }, rights(['fleet.write']))
  await screen.findByRole('option', { name: 'Filial B' })
  change('Unidade', second)
  click('Salvar alterações')
  await screen.findByText('O cadastro mudou. Reabra os dados antes de confirmar.')
  click('Reabrir cadastro')
  await screen.findByRole('button', { name: 'Confirmar revisão' })
  click('Confirmar revisão')
  expect(screen.getByLabelText('Unidade', { exact: true })).toHaveValue(second)
  click('Salvar alterações')
  await screen.findByRole('heading', { name: 'Cadastro atualizado' })
  const patches = f.mock.calls.filter(([, r]) => r.method === 'PATCH')
  expect(patches.map(([, r]) => JSON.parse(String(r.body)))).toEqual([
    { unit_id: second, revision: 1 },
    { unit_id: second, revision: 2 },
  ])
})
test('histórico operacional e versões anteriores são consultáveis sem expor edição ao gerente', async () => {
  const doc = {
    id,
    document_id: second,
    file_id: id,
    name: 'Registro',
    reference_year: 2024,
    kind: 'crlv',
    version: 1,
    actor_name: 'Responsável A',
    created_at: '2024-12-21T10:00:00Z',
  }
  api((p) =>
    p === 'vehicles/' + id
      ? ok({
          ...vehicle,
          documents: [
            doc,
            { ...doc, id: second, version: 2, reference_year: 2025, actor_name: 'Responsável B' },
          ],
        })
      : undefined,
  )
  const view = show({ mode: 'detail', id }, rights(['fleet.read']))
  await screen.findByText('Versões anteriores (1)')
  expect(screen.getByText(/Responsável A/)).toBeInTheDocument()
  expect(screen.queryByText('Nova versão')).toBeNull()
  expect(screen.queryByText('Editar veículo')).toBeNull()
  let revoke: (() => void) | undefined
  const open = vi
    .spyOn(content, 'openPrivateFile')
    .mockImplementation(async (_context, _id, _variant, _signal, onInvalidate) => {
      revoke = onInvalidate
      return { url: 'blob:synthetic', release: () => {}, mediaType: 'application/pdf' }
    })
  fireEvent.click(screen.getByText('Versões anteriores (1)'))
  const previousVersion = screen.getByRole('button', { name: 'Abrir versão 1' })
  previousVersion.focus()
  fireEvent.click(previousVersion)
  const download = await screen.findByRole('link', { name: 'Baixar original' })
  expect(download).toHaveAttribute('download', 'Registro.pdf')
  expect(open).toHaveBeenCalledWith(
    id,
    doc.file_id,
    'original',
    expect.any(AbortSignal),
    expect.any(Function),
  )
  act(() => revoke?.())
  expect(screen.queryByRole('link', { name: 'Baixar original' })).toBeNull()
  expect(screen.getByText(/visualização foi encerrada/)).toBeInTheDocument()
  click('Fechar documento')
  expect(previousVersion).toHaveFocus()
  view.unmount()
  show({ mode: 'history', id }, rights(['fleet.read']))
  await screen.findByText('Filial A · ABC-0007')
})
test('aviso próprio abre o alvo e marca apenas o item selecionado', async () => {
  let read = false
  const notice = {
    id,
    vehicle_id: second,
    occurred_at: '2026-12-21T10:00:00Z',
    read_at: null,
    email_state: 'uncertain',
  }
  const f = api((p, req) => {
    if (req.method === 'PUT') {
      read = true
      return ok({ ...notice, read_at: notice.occurred_at })
    }
    if (p === 'notifications')
      return ok([{ ...notice, read_at: read ? notice.occurred_at : null }], {
        next_cursor: 'anteriores',
      })
    if (p === 'notifications?cursor=anteriores')
      return ok([{ ...notice, id: second, email_state: 'failed' }], { next_cursor: null })
  })
  show({ mode: 'notifications' }, rights(['fleet.read'], true))
  await screen.findByText('Em conciliação')
  expect(screen.getByRole('link', { name: 'Ver veículo' })).toHaveAttribute(
    'href',
    '/workspace/vehicles/' + second,
  )
  click('Marcar como lida')
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Marcar como lida' })).toBeNull())
  expect(
    f.mock.calls.some(
      ([u, r]) => u.endsWith('notifications/' + id + '/read') && r.method === 'PUT',
    ),
  ).toBe(true)
  click('Avisos anteriores')
  await screen.findByText('Falha no envio')
  click('Avisos mais recentes')
  await screen.findByText('Em conciliação')
})

test('o solicitante abre a própria correção e perde a ação após o reenvio', async () => {
  let correct = true
  api((p) => {
    if (p === 'notifications?view=workspace-v3')
      return ok([
        {
          id,
          request_id: second,
          source: 'request',
          occurred_at: '2026-12-21T10:00:00Z',
          read_at: null,
          email_state: 'accepted',
          can_correct: correct,
        },
      ])
  })
  show({ mode: 'notifications' }, rights(['request.read']))
  const link = await screen.findByRole('link', { name: 'Corrigir solicitação' })
  expect(link).toHaveAttribute('href', '/workspace/requests/' + second + '/correct')
  expect(screen.queryByRole('link', { name: 'Ver veículo' })).toBeNull()
  correct = false
  act(() => {
    window.dispatchEvent(new Event('focus'))
  })
  await waitFor(() =>
    expect(screen.queryByRole('link', { name: 'Corrigir solicitação' })).toBeNull(),
  )
  expect(screen.getByRole('heading', { name: 'Solicitação devolvida' })).toBeInTheDocument()
})

test('a decisão financeira informa o motivo como texto e abre a solicitação própria', async () => {
  api((path) => {
    if (path === 'notifications?view=workspace-v3')
      return ok([
        {
          source: 'allowance',
          id,
          request_id: second,
          decision: 'reject',
          beneficiary: 'Sofia',
          reason: 'Despesa <coberta> pela empresa.',
          email_state: 'pending',
          read_at: null,
          occurred_at: '2026-12-21T10:00:00Z',
        },
      ])
  })
  show({ mode: 'notifications' }, rights(['request.read']))
  await screen.findByRole('heading', { name: 'Verba reprovada' })
  expect(screen.getByText('Despesa <coberta> pela empresa.')).toBeInTheDocument()
  expect(screen.getByText('Sofia')).toBeInTheDocument()
  expect(screen.getByText('Aprovada')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Ver solicitação' })).toHaveAttribute(
    'href',
    '/workspace/requests/' + second,
  )
})

test('a inbox informa o protocolo e seu autor sem abrir o pedido completo', async () => {
  api((path) => {
    if (path === 'notifications?view=workspace-v3')
      return ok([
        {
          id,
          source: 'material',
          protocol_id: second,
          creator_name: 'Rafael Lima',
          occurred_at: '2026-12-21T10:00:00Z',
          read_at: null,
          email_state: 'pending',
        },
      ])
  })
  const party = rights(['protocol.read'])
  party.actions[0]!.scope = 'party'
  show({ mode: 'notifications' }, party)
  await screen.findByRole('heading', { name: 'Protocolo de materiais' })
  expect(screen.getByText(second)).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Ver solicitação' })).toBeNull()
})

test('o escritor escolhe a série CRLV e salva a segunda versão sem abrir conteúdo', async () => {
  vi.spyOn(files, 'reserveFile').mockResolvedValue({
    id: second,
    state: 'reserved',
    upload_url: 'https://upload.invalid',
    expires_at: '2030-01-01T00:00:00Z',
    ticket: 'ticket',
    draft_handle: 'draft',
  })
  vi.spyOn(files, 'transferFile').mockResolvedValue()
  vi.spyOn(files, 'finishFile').mockResolvedValue(true)
  const fetcher = api((path) =>
    path.endsWith('?view=edit-v2')
      ? ok({
          ...vehicle,
          document_series: [
            {
              document_id: id,
              kind: 'crlv',
              name: 'CRLV da frota',
              reference_year: 2025,
              version: 1,
            },
          ],
        })
      : undefined,
  )
  show({ mode: 'edit', id }, rights(['fleet.write']))
  await screen.findByRole('combobox', { name: 'Série documental' })
  change('Série documental', id)
  click('Nova versão')
  expect(screen.getByLabelText('Nome do documento')).toHaveValue('CRLV da frota')
  fireEvent.change(screen.getByLabelText('Arquivo', { exact: true }), {
    target: { files: [new File(['pdf'], 'crlv.pdf', { type: 'application/pdf' })] },
  })
  click('Salvar documento')
  await screen.findByRole('button', { name: 'Remover anexo do rascunho' })
  click('Salvar alterações')
  await waitFor(() =>
    expect(fetcher.mock.calls.filter(([, r]) => r.method === 'PATCH')).toHaveLength(1),
  )
  const payload = fetcher.mock.calls.find(([, r]) => r.method === 'PATCH')![1]
  expect(JSON.parse(String(payload.body)).document).toMatchObject({
    document_id: id,
    file_id: second,
    kind: 'crlv',
  })
  expect(fetcher.mock.calls.some(([path]) => path.includes('/content'))).toBe(false)
})
