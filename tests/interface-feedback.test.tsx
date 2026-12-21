// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { useState } from 'react'
import { Loading } from '@/components/platform/data'
import { SuccessNotice } from '@/components/ui/feedback'
import { LinkStatus } from '@/components/ui/link-status'
import { Button } from '@/components/ui/button'
import { formatBusinessDate, formatCents, formatInstant, formatKilometers } from '@/lib/format'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const tick = (duration: number) => act(() => vi.advanceTimersByTime(duration))

test('a lista reserva a linha após 300 ms e mantém o erro com a ação de repetir', () => {
  vi.useFakeTimers()
  const retry = vi.fn()
  const { rerender, container } = render(<Loading retry={retry} />)
  tick(299)
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  expect(container.querySelector('.sgi-loading-records')).toBeNull()
  tick(1)
  expect(screen.getByRole('status')).toHaveTextContent('Carregando…')
  expect(container.querySelector('.sgi-loading-records')).toHaveAttribute('aria-hidden', 'true')
  rerender(<Loading error="Consulta indisponível" retry={retry} />)
  tick(10000)
  expect(screen.getByRole('alert')).toHaveTextContent('Consulta indisponível')
  expect(container.querySelector('.sgi-loading-records')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))
  expect(retry).toHaveBeenCalledOnce()
  rerender(<Loading retry={retry} />)
  tick(299)
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

test('o sucesso pausa quando foco ou ponteiro continua no aviso e retoma o tempo restante', () => {
  vi.useFakeTimers()
  render(
    <>
      <Button>Outra ação</Button>
      <SuccessNotice>Cadastro salvo.</SuccessNotice>
    </>,
  )
  const other = screen.getByRole('button', { name: 'Outra ação' })
  const dismiss = screen.getByRole('button', { name: 'Dispensar mensagem' })
  act(() => other.focus())
  tick(3000)
  fireEvent.pointerEnter(dismiss)
  act(() => dismiss.focus())
  tick(6000)
  fireEvent.pointerLeave(dismiss)
  tick(6000)
  expect(dismiss).toHaveFocus()
  expect(screen.getByRole('status')).toHaveTextContent('Cadastro salvo.')
  act(() => other.focus())
  tick(1999)
  expect(dismiss).toBeVisible()
  tick(1)
  expect(screen.queryByRole('status')).toBeNull()
  expect(other).toHaveFocus()
})

test('um envio pendente bloqueia repetição, confirma o resultado e admite dispensa antecipada', () => {
  const save = vi.fn()
  function Form() {
    const [busy, setBusy] = useState(false)
    return (
      <>
        <Button
          variant="destructive"
          busy={busy}
          onClick={() => {
            setBusy(true)
            save()
          }}
        >
          {busy ? 'Enviando…' : 'Confirmar'}
        </Button>
        <SuccessNotice>Etapa anterior salva.</SuccessNotice>
      </>
    )
  }
  render(<Form />)
  fireEvent.click(screen.getByText('Confirmar'))
  const sending = screen.getByRole('button', { name: 'Enviando…' })
  expect(sending).toBeDisabled()
  expect(sending).toHaveAttribute('aria-busy', 'true')
  fireEvent.click(sending)
  expect(save).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'Dispensar mensagem' }))
  expect(screen.queryByText('Etapa anterior salva.')).toBeNull()
})

test('apresenta valores em pt-BR, preserva centavos, zero e as duas formas de data', () => {
  render(
    <section>
      {[formatCents(123456), formatKilometers(0), formatKilometers(null)].map((text) => (
        <p key={text}>{text}</p>
      ))}
    </section>,
  )
  expect(screen.getByText('R$ 1.234,56')).toBeVisible()
  expect(screen.getByText('0 km')).toBeVisible()
  expect(screen.getByText('Não informado')).toBeVisible()
  expect(formatKilometers(1234.56)).toBe('1.234,56 km')
  expect(formatCents(0)).toMatch(/R\$\s0,00/)
  expect(formatCents(-1)).toMatch(/-R\$\s0,01/)
  expect(formatCents(Number.MAX_SAFE_INTEGER)).toMatch(/90\.071\.992\.547\.409,91/)
  expect(formatCents(null)).toBe('Não informado')
  expect(formatInstant(null)).toBe('Não informado')
  expect(formatBusinessDate(null)).toBe('Não informado')
  expect(formatBusinessDate('2026-01-02')).toBe('02/01/2026')
  expect(formatInstant('2026-01-02T02:59:00Z')).toMatch(/01\/01\/2026.*23:59/)
  expect(formatInstant('2026-01-02T03:00:00Z')).toMatch(/02\/01\/2026.*00:00/)
})

test('o estado do link anuncia autenticação e prazo ou o impedimento em texto', () => {
  const { rerender } = render(<LinkStatus state="active" expiresAt="2026-01-02T03:00:00Z" />)
  const message = screen.getByText(/autenticação até 02\/01\/2026.*00:00.*São Paulo/)
  expect(message).toHaveAttribute('aria-live', 'polite')
  expect(message).toHaveAttribute('aria-atomic', 'true')
  rerender(<LinkStatus state="expired" />)
  expect(message).toHaveTextContent('Link expirado.')
  rerender(<LinkStatus state="revoked" />)
  expect(message).toHaveTextContent('Link revogado.')
  expect(screen.queryByRole('link')).toBeNull()
})

test('uma nova ocorrência reinicia o sucesso e dispensar devolve o foco à ação anterior', () => {
  vi.useFakeTimers()
  const notice = (revision: number, message: string) => (
    <>
      <Button>Salvar</Button>
      <SuccessNotice key={revision}>{message}</SuccessNotice>
    </>
  )
  const view = render(notice(1, 'Primeira alteração'))
  tick(4500)
  view.rerender(notice(2, 'Segunda alteração'))
  tick(4999)
  expect(screen.getByRole('status')).toHaveTextContent('Segunda alteração')
  tick(1)
  expect(screen.queryByRole('status')).toBeNull()
  view.rerender(notice(3, 'Terceira alteração'))
  const save = screen.getByRole('button', { name: 'Salvar' })
  const dismiss = screen.getByRole('button', { name: 'Dispensar mensagem' })
  act(() => save.focus())
  act(() => dismiss.focus())
  fireEvent.click(dismiss)
  expect(save).toHaveFocus()
  expect(screen.queryByRole('status')).toBeNull()
})
