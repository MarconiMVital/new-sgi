// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AllowanceScreen } from '@/components/allowances/workspace'
import { allowancePage, type AllowancePage } from '@/components/allowances/routes'
import { workspaceAccess, canOpenWorkspace } from '@/components/directory/navigation'
import { initial, permissions, item, counts, detail, id } from './allowances-browser/fixture'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
  sessionStorage.clear()
})

function setup(page: AllowancePage, data = detail(), failure?: string) {
  const seen: RequestInit[] = []
  let failed = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, request: RequestInit) => {
      const url = new URL(path, 'https://example.org')
      if (request.method === 'POST') {
        seen.push(request)
        if (failure && !failed) {
          failed = true
          return Response.json({ error: { code: failure } }, { status: 409 })
        }
        const body = JSON.parse(String(request.body))
        data.revision++
        if (url.pathname.endsWith('supplements')) {
          data.supplements.push({
            amount_cents: body.amount_cents,
            author_name: 'Bruno',
            authorized_at: '2026-01-31T12:00:00Z',
          })
          data.total_cents = String(BigInt(data.total_cents!) + BigInt(body.amount_cents))
        } else {
          data.finance_state =
            body.decision === 'approve'
              ? 'approved'
              : body.decision === 'adjust'
                ? 'adjusted'
                : 'rejected'
          data.reason = body.reason ?? null
          data.final_cents =
            body.decision === 'reject' ? null : (body.final_cents ?? data.reviewed_cents)
          data.total_cents = data.final_cents
          data.settlement_state = body.decision === 'reject' ? 'not_required' : 'pending'
          data.decided_at = '2026-01-31T10:00:00Z'
          data.decided_by_name = 'Bruno'
        }
      }
      if (url.pathname.endsWith('allowances')) {
        const category = url.searchParams.get('category')
        const cursor = url.searchParams.get('cursor')
        return Response.json({
          data:
            category === 'none'
              ? [
                  {
                    ...item,
                    employee_name: null,
                    reviewed_cents: null,
                    logistics_approved_at: null,
                  },
                ]
              : category === 'awaiting_finance'
                ? [item]
                : [],
          meta: {
            counts: url.searchParams.has('limit') ? { ...counts, awaiting_finance: 6 } : counts,
            total: url.searchParams.has('limit') ? 6 : 1,
            pending_cents: url.searchParams.has('limit') ? '0' : '10000',
            next_cursor: cursor ? null : 'cursor',
          },
        })
      }
      return Response.json({ data })
    }),
  )
  render(
    <AllowanceScreen {...{ initial, page, permissions }} logout={() => {}} logoutFailed={false} />,
  )
  return seen
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
test('valida caminhos autorizados e nega perfil sem concessão', () => {
  expect(allowancePage(['finance'])).toEqual({ mode: 'dashboard' })
  expect(allowancePage(['allowances'])).toEqual({ mode: 'queue' })
  expect(allowancePage(['allowances', id])).toEqual({ mode: 'detail', id })
  for (const route of [
    ['finance', 'new'],
    ['allowances', 'x'],
    ['allowances', id, 'use'],
    ['requests'],
  ])
    expect(allowancePage(route)).toBeNull()
  for (const code of ['finance', 'allowances']) {
    expect(canOpenWorkspace([code], workspaceAccess(permissions))).toBe(true)
    expect(
      canOpenWorkspace([code], workspaceAccess({ admin: true, lead: true, actions: [] })),
    ).toBe(false)
  }
  render(
    <AllowanceScreen
      initial={initial}
      page={{ mode: 'queue' }}
      logout={() => {}}
      logoutFailed={false}
    />,
  )
  expect(screen.getByRole('alert')).toHaveTextContent('não tem acesso')
})
test('lista e pagina por categoria e distingue pedidos sem verba', async () => {
  setup({ mode: 'queue' })
  await screen.findByRole('link', { name: 'Ana Ribeiro' })
  expect(screen.getByRole('columnheader', { name: 'Logística aprovada' })).toBeVisible()
  expect(screen.getByText('31/12/2025')).toHaveAttribute('datetime', item.logistics_approved_at)
  expect(screen.getByText('30/01/2026')).toHaveAttribute('datetime', item.departure_date)
  click('Próxima página')
  await screen.findByRole('button', { name: 'Primeira página' })
  click('Primeira página')
  const filter = screen.getByLabelText('Situação')
  fireEvent.change(filter, { target: { value: 'rejected' } })
  await screen.findByText('Nenhum registro nesta situação.')
  fireEvent.change(filter, { target: { value: 'none' } })
  await screen.findByText('LG–2AD2BC57')
  expect(screen.getByText('Não identificada')).toBeVisible()
  expect(screen.queryByRole('link', { name: /LG–/ })).toBeNull()
})
test('mostra no painel o total em análise e a primeira prioridade', async () => {
  setup({ mode: 'dashboard' })
  await screen.findByText('R$ 0,00')
  expect(screen.getByText('Todas as competências').closest('dd')).toHaveTextContent(
    '6Todas as competências',
  )
  expect(screen.getByText('Competência atual')).toBeVisible()
  expect(screen.getByRole('link', { name: /Ana Ribeiro/ })).toHaveAttribute(
    'href',
    '/workspace/allowances/' + id,
  )
})
test('aprova pelo revisado, preserva original e autoriza R$ 10 adicionais', async () => {
  const seen = setup({ mode: 'detail', id })
  await screen.findByText('R$ 120,00')
  click('Aprovar')
  await screen.findByRole('heading', { name: 'Verba aprovada' })
  expect(JSON.parse(String(seen[0]?.body))).toEqual({ revision: 1, decision: 'approve' })
  click('Autorizar complemento')
  click('Autorizar complemento')
  const amount = screen.getByLabelText('Acréscimo (R$)', { exact: false })
  expect(amount).toHaveFocus()
  for (const value of ['0', '-1', 'abc', '92233720368547758,07']) {
    fireEvent.change(amount, { target: { value } })
    expect(amount).toHaveAttribute('aria-invalid', 'true')
  }
  expect(amount).toHaveAccessibleDescription('O total ultrapassa o limite de representação.')
  fireEvent.change(amount, { target: { value: '10,00' } })
  expect(amount).toHaveAttribute('aria-invalid', 'false')
  await screen.findByText('Total autorizado de R$ 110,00')
  click('Autorizar R$ 10,00')
  await screen.findByText('Complemento de R$ 10,00')
  expect(JSON.parse(String(seen[1]?.body))).toEqual({ revision: 2, amount_cents: '1000' })
  expect(screen.getByText('R$ 110,00')).toBeVisible()
})
test.each(['adjust', 'reject'])(
  'exige motivo e confirma só a avaliação individual %s',
  async (kind) => {
    const seen = setup({ mode: 'detail', id })
    await screen.findByText('R$ 120,00')
    const adjust = kind === 'adjust'
    const open = adjust ? 'Ajustar valor' : 'Reprovar'
    click(open)
    click('Cancelar')
    expect(screen.getByRole('button', { name: open })).toHaveFocus()
    click(open)
    const confirm = adjust ? 'Confirmar ajuste' : 'Confirmar reprovação'
    click(confirm)
    if (adjust) {
      const amount = screen.getByLabelText(/Valor autorizado \(R\$\)/)
      expect(amount).toHaveFocus()
      for (const value of ['0', '-1', 'um']) {
        fireEvent.change(amount, { target: { value } })
        expect(amount).toHaveAttribute('aria-invalid', 'true')
      }
      fireEvent.change(amount, { target: { value: '85,00' } })
      expect(amount).toHaveAttribute('aria-invalid', 'false')
      expect(screen.getByRole('textbox', { name: /Justificativa/ })).toHaveAttribute(
        'aria-invalid',
        'true',
      )
      click(confirm)
    }
    const reason = screen.getByRole('textbox', {
      name: adjust ? /Justificativa/ : /Motivo obrigatório/,
    })
    expect(reason).toHaveFocus()
    fireEvent.change(reason, { target: { value: 'Despesa coberta.' } })
    click(confirm)
    await screen.findByRole('heading', { name: adjust ? 'Verba ajustada' : 'Verba reprovada' })
    expect(JSON.parse(String(seen[0]?.body))).toMatchObject({
      decision: kind,
      reason: 'Despesa coberta.',
    })
    expect(screen.getByText(adjust ? 'Pendente' : 'Dispensada')).toBeVisible()
  },
)
test('repete uma tentativa recuperável com a mesma chave, exige nova leitura após conflito', async () => {
  const seen = setup({ mode: 'detail', id }, detail(), 'DEPENDENCY_UNAVAILABLE')
  await screen.findByText('R$ 120,00')
  click('Aprovar')
  await screen.findByRole('alert')
  click('Aprovar')
  await screen.findByText('Autorização inicial')
  expect(new Headers(seen[1]?.headers).get('Idempotency-Key')).toBe(
    new Headers(seen[0]?.headers).get('Idempotency-Key'),
  )
  cleanup()
  setup({ mode: 'detail', id }, detail(), 'STALE_REVISION')
  await screen.findByText('R$ 120,00')
  click('Aprovar')
  await screen.findByRole('button', { name: 'Atualizar verba' })
  expect(screen.getByRole('button', { name: 'Aprovar' })).toBeDisabled()
  click('Atualizar verba')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Aprovar' })).toBeEnabled())
})
test('remove beneficiário e valores depois de revogação durante a decisão', async () => {
  let revoked = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, request: RequestInit) => {
      if (request.method === 'POST') revoked = true
      return revoked
        ? Response.json({ error: { code: 'ACTION_FORBIDDEN' } }, { status: 403 })
        : Response.json({ data: detail() })
    }),
  )
  render(
    <AllowanceScreen
      initial={initial}
      page={{ mode: 'detail', id }}
      permissions={permissions}
      logout={() => {}}
      logoutFailed={false}
    />,
  )
  await screen.findByText('R$ 120,00')
  click('Aprovar')
  await screen.findByRole('alert')
  await waitFor(() => expect(screen.queryByText(/Ana Ribeiro/)).toBeNull())
  expect(screen.queryByText('R$ 120,00')).toBeNull()
})

test('exibe prestação registrada no detalhe da verba aprovada', async () => {
  setup(
    { mode: 'detail', id },
    {
      ...detail(),
      finance_state: 'approved',
      settlement_state: 'recorded',
      final_cents: '10000',
      total_cents: '10000',
      decided_at: '2026-01-31T10:00:00Z',
      decided_by_name: 'Bruno',
    },
  )
  expect(await screen.findByText('Registrada')).toBeVisible()
})
