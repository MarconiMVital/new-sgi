// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AttachmentPicker } from '@/components/files/dialog'
import { Workspace } from '@/components/auth/workspace'
import type { Scope } from '@/lib/auth/contracts'
import * as wire from '@/components/files/upload'
import { PlatformError } from '@/components/platform/request'

const id = '0094be45-586b-4452-a15b-e00546d118b8'
const reserved: wire.Reservation = {
  id,
  state: 'reserved',
  upload_url: 'https://upload.invalid',
  expires_at: '2030-01-01T00:00:00Z',
  ticket: 'ticket',
  draft_handle: 'draft',
}
const pdf = new File(['pdf'], 'certificado.pdf', { type: 'application/pdf' })
function open() {
  const onReady = vi.fn()
  const view = render(
    <AttachmentPicker purpose="vehicle_document" context="session" onReady={onReady} />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar documento' }))
  return { ...view, onReady }
}
const choose = (file: File) =>
  fireEvent.change(screen.getByLabelText('Arquivo', { exact: true }), { target: { files: [file] } })
function fill() {
  fireEvent.change(screen.getByLabelText('Nome do documento'), { target: { value: 'Certificado' } })
  choose(pdf)
}
const save = () =>
  fireEvent.click(
    screen.getByRole('button', { name: /Salvar documento|Tentar novamente|Verificar inspeção/ }),
  )

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
  vi.spyOn(wire, 'reserveFile').mockResolvedValue(reserved)
  vi.spyOn(wire, 'transferFile').mockImplementation(async (_r, file, _signal, progress) =>
    progress(file.size),
  )
  vi.spyOn(wire, 'finishFile').mockResolvedValue(true)
  vi.spyOn(wire, 'cancelFile').mockResolvedValue()
})
afterEach(cleanup)

test('valida nome, arquivo, tamanho e tipo antes de reservar', () => {
  open()
  const cancel = screen.getByRole('button', { name: 'Cancelar' })
  expect(cancel).toHaveFocus()
  fireEvent.keyDown(cancel, { key: 'Tab' })
  const name = screen.getByLabelText('Nome do documento')
  expect(name).toHaveFocus()
  fireEvent.keyDown(name, { key: 'Tab', shiftKey: true })
  expect(cancel).toHaveFocus()
  save()
  expect(screen.getByLabelText('Nome do documento')).toHaveFocus()
  expect(screen.getByText('Selecione um arquivo.')).toBeVisible()
  fill()
  const big = new File(['x'], 'a.jpeg', { type: 'image/jpeg' })
  Object.defineProperty(big, 'size', { value: 10_000_001 })
  choose(big)
  save()
  expect(screen.getByText('Escolha um arquivo de até 10.000.000 bytes.')).toBeVisible()
  choose(new File(['x'], 'a.jpg', { type: 'application/pdf' }))
  save()
  expect(screen.getByText('Escolha um PDF, JPG, JPEG ou PNG válido.')).toBeVisible()
  expect(wire.reserveFile).not.toHaveBeenCalled()
})

test('retoma a mesma reserva, consulta a inspeção e entrega ao pai uma única referência', async () => {
  const view = open()
  fill()
  vi.mocked(wire.transferFile).mockRejectedValueOnce(new Error())
  vi.mocked(wire.finishFile).mockResolvedValueOnce(false)
  save()
  await screen.findByText('Tentar novamente')
  save()
  await screen.findByText('Verificar inspeção')
  expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus()
  expect(view.onReady).not.toHaveBeenCalled()
  save()
  await waitFor(() =>
    expect(view.onReady).toHaveBeenCalledWith({ id, draft_handle: 'draft', name: 'Certificado' }),
  )
  expect(wire.reserveFile).toHaveBeenCalledTimes(1)
  expect(wire.cancelFile).not.toHaveBeenCalled()
})

test('recusa preserva o título e permite corrigir em nova reserva', async () => {
  open()
  fill()
  vi.mocked(wire.finishFile).mockRejectedValueOnce(new PlatformError('FILE_UNSAFE'))
  save()
  await screen.findByText(/Arquivo recusado pela inspeção/)
  expect(screen.getByLabelText('Arquivo', { exact: true })).toHaveFocus()
  expect(screen.getByLabelText('Nome do documento')).toHaveValue('Certificado')
  expect(wire.cancelFile).toHaveBeenCalledWith('session', id)
  choose(pdf)
  save()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(wire.reserveFile).toHaveBeenCalledTimes(2)
})

test('um fechamento durante a reserva invalida a resposta tardia', async () => {
  let resolve!: (r: wire.Reservation) => void
  vi.mocked(wire.reserveFile).mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r
      }),
  )
  const view = open()
  fill()
  save()
  expect(screen.getByRole('button', { name: 'Processando…' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  await act(async () => resolve(reserved))
  expect(wire.cancelFile).toHaveBeenCalledWith('session', id)
  expect(wire.transferFile).not.toHaveBeenCalled()
  expect(view.onReady).not.toHaveBeenCalled()
})

test('remover o diálogo na revogação aborta a transferência e invalida a reserva', async () => {
  let transferSignal: AbortSignal | undefined
  vi.mocked(wire.transferFile).mockImplementation(
    (_r, _f, signal) =>
      new Promise((_ok, fail) => {
        transferSignal = signal
        signal.addEventListener('abort', () => fail(signal.reason))
      }),
  )
  const view = open()
  fill()
  save()
  await waitFor(() => expect(transferSignal).toBeDefined())
  view.unmount()
  expect(transferSignal?.aborted).toBe(true)
  expect(wire.cancelFile).toHaveBeenCalledTimes(1)
  expect(wire.finishFile).not.toHaveBeenCalled()
})

test('o formulário encerra a tentativa anterior após perda de permissão', async () => {
  open()
  fill()
  vi.mocked(wire.finishFile).mockRejectedValueOnce(new PlatformError('ACTION_FORBIDDEN'))
  save()
  await screen.findByText('Você não tem acesso a esta ação.')
  expect(wire.cancelFile).toHaveBeenCalledTimes(1)
})

async function openInWorkspace() {
  const view: Scope = {
    context: crypto.randomUUID(),
    role: 'member',
    org_id: crypto.randomUUID(),
    unit_id: crypto.randomUUID(),
    company_name: 'Empresa sintética',
    employee_name: 'Pessoa de teste',
  }
  const api = vi.fn(async () => Response.json({ ...view, permissions_revision: 'original' }))
  vi.stubGlobal('fetch', api)
  vi.stubGlobal(
    'EventSource',
    class extends EventTarget {
      close() {}
    },
  )
  const onReady = vi.fn()
  const workspace = (initial: Scope) => (
    <Workspace
      initial={initial}
      renderContent={(logout) => (
        <>
          <button onClick={logout}>Encerrar sessão</button>
          <AttachmentPicker
            context={initial.context}
            purpose="vehicle_document"
            onReady={onReady}
          />
        </>
      )}
    />
  )
  const { rerender } = render(workspace(view))
  fireEvent.click(await screen.findByRole('button', { name: 'Adicionar documento' }))
  fill()
  return { view, api, onReady, switchCompany: (next: Scope) => rerender(workspace(next)) }
}

test.each(['transferindo', '202', 'reservando'] as const)(
  'a revalidação pausa e retoma a mesma tentativa em %s',
  async (phase) => {
    const delayedReservation = Promise.withResolvers<wire.Reservation>()
    if (phase === 'reservando')
      vi.mocked(wire.reserveFile).mockReturnValueOnce(delayedReservation.promise)
    if (phase === '202') vi.mocked(wire.finishFile).mockResolvedValueOnce(false)
    let interrupted: AbortSignal | undefined
    if (phase === 'transferindo')
      vi.mocked(wire.transferFile).mockImplementationOnce(async (_r, _f, signal, progress) => {
        interrupted = signal
        progress(1)
        return new Promise((_ok, fail) =>
          signal.addEventListener('abort', () => fail(signal.reason)),
        )
      })
    const { view, api, onReady } = await openInWorkspace()
    save()
    if (phase === 'transferindo') await waitFor(() => expect(interrupted).toBeDefined())
    if (phase === '202') await screen.findByText('Verificar inspeção')
    const access = Promise.withResolvers<Response>()
    api.mockReturnValueOnce(access.promise)
    act(() => window.dispatchEvent(new Event('focus')))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(wire.cancelFile).not.toHaveBeenCalled()
    if (phase === 'transferindo') expect(interrupted?.aborted).toBe(true)
    if (phase === 'reservando') await act(async () => delayedReservation.resolve(reserved))
    expect(onReady).not.toHaveBeenCalled()
    await act(async () =>
      access.resolve(Response.json({ ...view, permissions_revision: 'original' })),
    )
    await waitFor(() => expect(onReady).toHaveBeenCalledTimes(1))
    expect(wire.reserveFile).toHaveBeenCalledTimes(1)
    expect(wire.cancelFile).not.toHaveBeenCalled()
    expect(wire.transferFile).toHaveBeenCalledTimes(phase === 'transferindo' ? 2 : 1)
    expect(new Set(vi.mocked(wire.finishFile).mock.calls.map(([, , key]) => key)).size).toBe(1)
  },
)

test('uma revisão de direitos diferente encerra a reserva em inspeção', async () => {
  vi.mocked(wire.finishFile).mockResolvedValueOnce(false)
  const { view, api, onReady } = await openInWorkspace()
  save()
  await screen.findByText('Verificar inspeção')
  api.mockResolvedValueOnce(Response.json({ ...view, permissions_revision: 'alterada' }))
  await act(async () => window.dispatchEvent(new Event('focus')))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onReady).not.toHaveBeenCalled()
  expect(wire.cancelFile).toHaveBeenCalledExactlyOnceWith(view.context, id)
})

test.each(['logout', 'outra empresa'] as const)(
  '%s encerra o documento pendente sem entregar o rascunho',
  async (action) => {
    vi.mocked(wire.finishFile).mockResolvedValueOnce(false)
    const { view, api, onReady, switchCompany } = await openInWorkspace()
    save()
    await screen.findByText('Verificar inspeção')
    if (action === 'logout') {
      // A decisão de sair já encerra o rascunho enquanto o servidor responde.
      const delayed = Promise.withResolvers<Response>()
      api.mockReturnValueOnce(delayed.promise)
      fireEvent.click(screen.getByRole('button', { name: 'Encerrar sessão' }))
      expect(wire.cancelFile).toHaveBeenCalledExactlyOnceWith(view.context, id)
      await act(async () => delayed.resolve(Response.json({}, { status: 503 })))
    } else {
      const next = { ...view, context: crypto.randomUUID(), org_id: crypto.randomUUID() }
      api.mockResolvedValueOnce(Response.json({ ...next, permissions_revision: 'original' }))
      await act(async () => switchCompany(next))
    }
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(wire.cancelFile).toHaveBeenCalledExactlyOnceWith(view.context, id)
    expect(onReady).not.toHaveBeenCalled()
  },
)

test('a checagem oculta até o seletor ainda sem reserva e só restaura o campo após autorização', async () => {
  const { view, api } = await openInWorkspace()
  const title = screen.getByLabelText('Nome do documento')
  title.focus()
  const access = Promise.withResolvers<Response>()
  api.mockReturnValueOnce(access.promise)
  act(() => window.dispatchEvent(new Event('focus')))
  expect(screen.queryByRole('dialog')).toBeNull()
  await act(async () =>
    access.resolve(Response.json({ ...view, permissions_revision: 'original' })),
  )
  expect(screen.getByRole('dialog')).toBeVisible()
  expect(title).toHaveValue('Certificado')
  expect(title).toHaveFocus()
  expect(wire.reserveFile).not.toHaveBeenCalled()
})

test.each(['TRANSFER_INTERRUPTED', 'RATE_LIMITED'])(
  'revalidação após falha de transporte %s antes de offline',
  async (code) => {
    vi.mocked(wire.transferFile).mockRejectedValueOnce(new PlatformError(code))
    const { view, api, onReady } = await openInWorkspace()
    save()
    await screen.findByRole('button', { name: 'Tentar novamente' })
    act(() => window.dispatchEvent(new Event('offline')))
    expect(screen.queryByRole('dialog')).toBeNull()
    const access = Promise.withResolvers<Response>()
    api.mockReturnValueOnce(access.promise)
    act(() => window.dispatchEvent(new Event('online')))
    expect(wire.transferFile).toHaveBeenCalledTimes(1)
    await act(async () =>
      access.resolve(Response.json({ ...view, permissions_revision: 'original' })),
    )
    if (code === 'TRANSFER_INTERRUPTED') {
      await waitFor(() => expect(onReady).toHaveBeenCalledTimes(1))
      expect(wire.transferFile).toHaveBeenCalledTimes(2)
    } else {
      expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeVisible()
      expect(wire.transferFile).toHaveBeenCalledTimes(1)
    }
    expect(wire.reserveFile).toHaveBeenCalledTimes(1)
    expect(wire.cancelFile).not.toHaveBeenCalled()
  },
)
