// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { SettlementScreen } from '@/components/settlements/workspace'
import {
  settlementPage,
  type SettlementPage,
  settlementsRoot,
} from '@/components/settlements/routes'
import {
  canOpenWorkspace,
  workspaceAccess,
  directoryLinks,
} from '@/components/directory/navigation'
import { box } from './settlement-ui-fixture'
import { permissions, allowanceId, initial } from './settlements-browser/fixture'
import { nonnegativeCentsInput, signedCents } from '@/components/requests/model'
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
function open(page: SettlementPage, codes: string[]) {
  return render(
    <SettlementScreen
      page={page}
      initial={initial}
      permissions={permissions(codes)}
      logout={() => {}}
      logoutFailed={false}
    />,
  )
}
test('resolve rotas, controles monetários e grants de forma independente', () => {
  expect(settlementPage(['settlements'])).toEqual({ mode: 'list' })
  expect(settlementPage(['settlements', 'new'])).toEqual({ mode: 'select' })
  expect(settlementPage(['settlements', 'new', allowanceId])).toEqual({
    mode: 'edit',
    id: allowanceId,
  })
  expect(settlementPage(['settlements', allowanceId])).toEqual({ mode: 'detail', id: allowanceId })
  for (const path of [
    ['other'],
    ['settlements', '../'],
    ['settlements', 'new', 'x'],
    ['settlements', allowanceId, 'bad'],
  ])
    expect(settlementPage(path)).toBeNull()
  for (const [grants, read, write] of [
    [['settlement.write'], false, true],
    [['settlement.read'], true, false],
    [['allowance.decide', 'report.read'], false, false],
  ] as const) {
    const rights = workspaceAccess(permissions([...grants]))
    expect(canOpenWorkspace(['settlements'], rights)).toBe(read)
    expect(canOpenWorkspace(['settlements', 'new'], rights)).toBe(write)
    const links = directoryLinks(rights).map((v) => v.path)
    expect(links.includes(settlementsRoot)).toBe(read)
    expect(links.includes(settlementsRoot + '/new')).toBe(write)
  }
  for (const x of ['', ' ', '-1', '0.001', '92233720368547758.08'])
    expect(nonnegativeCentsInput(x)).toBeNull()
  expect(nonnegativeCentsInput('0,00')).toBe('0')
  expect(nonnegativeCentsInput('92233720368547758,07')).toBe('9223372036854775807')
  expect(signedCents('0')).toBeNull()
})
test('busca pela referência com escrita isolada e preserva a entrada na revisão em conflito', async () => {
  const fixture = box()
  open({ mode: 'select' }, ['settlement.write'])
  await screen.findByRole('option', { name: /Ana Ribeiro/ })
  const combo = screen.getByRole('combobox')
  fireEvent.change(combo, { target: { value: 'Outra' } })
  await screen.findByText(/Nenhuma verba aprovada/)
  fireEvent.keyDown(combo, { key: 'Escape' })
  await screen.findByRole('option', { name: /Ana Ribeiro/ })
  fireEvent.keyDown(combo, { key: 'ArrowDown' })
  fireEvent.keyDown(combo, { key: 'Enter' })
  await screen.findByLabelText('Uso efetivo (R$)')
  fill('Uso efetivo (R$)', '-2')
  click('Registrar uso')
  expect(screen.getByRole('alert')).toHaveTextContent('não negativo')
  fill('Uso efetivo (R$)', '85,00')
  click('Registrar uso')
  fixture.nextError = 'STALE_REVISION'
  click('Confirmar uso')
  await screen.findByRole('button', { name: 'Atualizar valores' })
  fixture.row.revision = 4
  fixture.row.authorized_cents = '15000'
  click('Atualizar valores')
  await waitFor(() => expect(screen.getByLabelText('Uso efetivo (R$)')).toHaveValue('85,00'))
  expect(screen.getByText('R$ 150,00')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Confirmar uso' })).toBeNull()
  expect(fixture.writes).toHaveLength(1)
  click('Registrar uso')
  click('Confirmar uso')
  await screen.findByRole('heading', { name: 'Uso registrado' })
  expect(fixture.writes.at(-1)).toEqual({ revision: 4, used_cents: '8500' })
  expect(fixture.reads.every((p) => p.includes('selectors/allowances?purpose=settlement'))).toBe(
    true,
  )
})
test('grava uso zero, devolução parcial e corrige sem perder o registro anterior', async () => {
  const fixture = box()
  open({ mode: 'edit', id: allowanceId }, ['settlement.write'])
  await screen.findByLabelText('Uso efetivo (R$)')
  fill('Uso efetivo (R$)', '0')
  click('Registrar uso')
  click('Registrar uso zero')
  await screen.findByRole('heading', { name: 'Uso zero registrado' })
  click('Registrar devolução')
  fill('Valor devolvido (R$)', '101')
  click('Confirmar registro')
  expect(screen.getByRole('alert')).toHaveTextContent('total devolvido')
  fill('Valor devolvido (R$)', '20')
  fill('Observação (opcional)', 'Conferida')
  click('Confirmar registro')
  await screen.findByRole('heading', { name: 'Devolução registrada' })
  expect(screen.getByText('R$ 80,00')).toBeVisible()
  click('Corrigir uso')
  fill('Uso efetivo (R$)', '90')
  click('Registrar uso')
  expect(screen.getByRole('alert')).toHaveTextContent('total já devolvido')
  expect(fixture.writes).toHaveLength(2)
  fill('Uso efetivo (R$)', '75')
  click('Registrar uso')
  click('Confirmar uso')
  await screen.findByText('R$ 5,00')
  expect(fixture.row.returned_cents).toBe('2000')
})
test('só o avaliador pode complementar, e o uso exige confirmação independente', async () => {
  const fixture = box()
  open({ mode: 'edit', id: allowanceId }, ['settlement.write', 'allowance.decide'])
  await screen.findByLabelText('Uso efetivo (R$)')
  fill('Uso efetivo (R$)', '110')
  click('Conferir diferença')
  click('Revisar complemento')
  await screen.findByLabelText('Acréscimo (R$)')
  fill('Acréscimo (R$)', '10')
  click('Autorizar R$ 10,00')
  await waitFor(() => expect(screen.getByLabelText('Uso efetivo (R$)')).toHaveValue('110'))
  expect(fixture.row.used_cents).toBeNull()
  click('Registrar uso')
  click('Registrar uso integral')
  await screen.findByText('Regularizada')
  expect(fixture.writes.at(-1)).toEqual({ revision: 3, used_cents: '11000' })
})
test('revogação durante o POST remove o conteúdo financeiro', async () => {
  const fixture = box()
  open({ mode: 'edit', id: allowanceId }, ['settlement.write'])
  await screen.findByLabelText('Uso efetivo (R$)')
  fill('Uso efetivo (R$)', '100')
  click('Registrar uso')
  fixture.nextError = 'ACTION_FORBIDDEN'
  click('Registrar uso integral')
  await screen.findByText('Você não tem acesso a esta prestação.')
  expect(screen.queryByText('Ana Ribeiro', { exact: false })).not.toBeInTheDocument()
})
test('consulta fila, filtros, paginação e histórico por concessão de leitura', async () => {
  const fixture = box()
  const view = open({ mode: 'list' }, ['settlement.read'])
  const row = await screen.findByRole('link', { name: 'Ana Ribeiro' })
  expect(row).toHaveAttribute('href', expect.stringContaining(settlementsRoot + '/' + allowanceId))
  expect(screen.queryByRole('link', { name: 'Registrar prestação' })).toBeNull()
  click('Próxima página')
  await screen.findByRole('button', { name: 'Primeira página' })
  click('Primeira página')
  fill('Beneficiário ou código da verba', 'Outra')
  await screen.findByText('Nenhuma prestação corresponde aos filtros.')
  click('Limpar filtros')
  await screen.findByRole('link', { name: 'Ana Ribeiro' })
  view.unmount()
  fixture.row.used_cents = '8500'
  fixture.row.returned_cents = '500'
  open({ mode: 'detail', id: allowanceId }, ['settlement.read'])
  await screen.findByText('Revisão 1')
  expect(screen.getByText('Bruno Santos · 02/02/2026, 09:00')).toBeVisible()
  expect(screen.getByText('R$ 10,00')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Atualizar prestação' })).toBeNull()
})
test('retém o rascunho na falha incerta e repete com a mesma chave', async () => {
  const fixture = box()
  open({ mode: 'edit', id: allowanceId }, ['settlement.write'])
  await screen.findByLabelText('Uso efetivo (R$)')
  fill('Uso efetivo (R$)', '85')
  click('Registrar uso')
  fixture.nextError = 'DEPENDENCY_UNAVAILABLE'
  click('Confirmar uso')
  await screen.findByRole('alert')
  click('Confirmar uso')
  await screen.findByRole('heading', { name: 'Uso registrado' })
  expect(fixture.keys[0]).toBe(fixture.keys[1])
})

test('repetir o total sem alteração não anuncia uma nova devolução', async () => {
  const fixture = box()
  fixture.row.used_cents = '8500'
  open({ mode: 'edit', id: allowanceId }, ['settlement.write'])
  await screen.findByRole('button', { name: 'Registrar devolução' })
  click('Registrar devolução')
  expect(screen.getByLabelText('Valor devolvido (R$)')).toHaveValue('')
  fill('Valor devolvido (R$)', '0')
  click('Confirmar registro')
  await screen.findByRole('heading', { name: 'Sem devolução registrada' })
  expect(fixture.row.returned_cents).toBeNull()
  click('Registrar devolução')
  fill('Valor devolvido (R$)', '5')
  click('Confirmar registro')
  await screen.findByRole('heading', { name: 'Devolução registrada' })
  click('Registrar devolução')
  click('Confirmar registro')
  await screen.findByRole('heading', { name: 'Total devolvido já registrado' })
  expect(fixture.row.returned_cents).toBe('500')
})

test('descarta total e nota antigos após conflito, permitindo nova correção deliberada', async () => {
  const fixture = box()
  Object.assign(fixture.row, {
    authorized_cents: '15000',
    used_cents: '12000',
    returned_cents: '1000',
  })
  open({ mode: 'edit', id: allowanceId }, ['settlement.write'])
  await screen.findByRole('button', { name: 'Registrar devolução' })
  click('Registrar devolução')
  const input = screen.getByLabelText('Valor devolvido (R$)')
  const note = screen.getByLabelText('Observação (opcional)')
  fireEvent.change(input, { target: { value: '20' } })
  fireEvent.change(note, { target: { value: 'Primeiro rascunho' } })
  fixture.row.returned_cents = '3000'
  fixture.row.revision++
  fixture.nextError = 'STALE_REVISION'
  click('Confirmar registro')
  await screen.findByRole('button', { name: 'Atualizar valores' })
  expect(button('Confirmar registro')).toBeDisabled()
  click('Atualizar valores')
  await waitFor(() => expect(input).toHaveValue('30,00'))
  expect(input).toHaveFocus()
  expect(note).toHaveValue('')
  expect(screen.getByText(/rascunho de devolução foi descartado/i)).toBeVisible()
  expect(fixture.writes).toHaveLength(1)
  fireEvent.change(input, { target: { value: '20' } })
  click('Confirmar registro')
  await screen.findByRole('heading', { name: 'Devolução registrada' })
  expect(fixture.writes.at(-1)).toEqual({
    revision: 3,
    used_cents: '12000',
    returned_cents: '2000',
  })
})
test('uma correção concorrente do uso abre o valor vigente para nova conferência', async () => {
  const fixture = box()
  fixture.row.used_cents = '6000'
  open({ mode: 'edit', id: allowanceId }, ['settlement.write'])
  await screen.findByRole('button', { name: 'Corrigir uso' })
  click('Corrigir uso')
  fill('Uso efetivo (R$)', '80')
  click('Registrar uso')
  fixture.row.used_cents = '7000'
  fixture.row.revision++
  fixture.nextError = 'STALE_REVISION'
  click('Confirmar uso')
  await screen.findByRole('button', { name: 'Atualizar valores' })
  click('Atualizar valores')
  const input = await screen.findByLabelText('Uso efetivo (R$)')
  expect(input).toHaveValue('70,00')
  expect(input).toHaveFocus()
  expect(screen.getByText(/rascunho de uso foi descartado/i)).toBeVisible()
  expect(fixture.writes).toHaveLength(1)
})
