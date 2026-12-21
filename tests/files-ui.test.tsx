// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AttachmentPicker } from '@/components/files/dialog'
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
