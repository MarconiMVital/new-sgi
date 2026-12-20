// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { notifySessionChange, sessionChannel } from '@/lib/auth/browser'
import { AuthForm } from '@/components/auth/form'
import { Workspace } from '@/components/auth/workspace'
import Login from '@/app/login/page'
import Activate from '@/app/activate/page'
import Recover from '@/app/recover/page'
import Platform from '@/app/platform/login/page'
import Ended from '@/app/session-ended/page'
import type { Scope } from '@/lib/auth/contracts'

const challenge = { kind: 'challenge', challenge_id: 'a'.repeat(43), resend_after: 60 }
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
function mockApi() {
  const f = vi.fn()
  vi.stubGlobal('fetch', f)
  return (data: object, status = 200) => f.mockResolvedValueOnce(Response.json(data, { status }))
}
function fill(emailLabel = 'E-mail') {
  change('Código da empresa', 'emp')
  change(emailLabel, 'nome@sgi.example')
}
test('rotas públicas, foco no primeiro erro e falha de login mantêm os campos', async () => {
  const reply = mockApi()
  const { unmount } = render(<Login />)
  click('Entrar')
  expect(screen.getByLabelText('Código da empresa')).toHaveFocus()
  fill()
  change('Senha', 'Senha123')
  reply({ code: 'INVALID_CREDENTIALS' }, 401)
  click('Entrar')
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível entrar')
  expect(screen.getByLabelText('E-mail')).toHaveValue('nome@sgi.example')
  expect(screen.getByRole('link', { name: 'Primeiro acesso' })).toHaveAttribute('href', '/activate')
  unmount()
  render(await Ended({ searchParams: Promise.resolve({ scope: 'platform' }) }))
  expect(screen.getAllByRole('link', { name: 'Voltar ao login' }).at(-1)).toHaveAttribute(
    'href',
    '/platform/login',
  )
})
test.each(['activate', 'recover'] as const)(
  'percorre código e confirmação da nova senha em %s',
  async (mode) => {
    const activate = mode === 'activate',
      reply = mockApi()
    render(activate ? <Activate /> : <Recover />)
    fill(activate ? 'E-mail cadastrado' : 'E-mail')
    reply(challenge)
    click('Enviar código')
    await screen.findByLabelText('Código de 6 dígitos')
    expect(screen.getByRole('button', { name: 'Reenviar em 60 s' })).toBeDisabled()
    click('Confirmar código')
    expect(screen.getByRole('alert')).toHaveTextContent('Preencha todos os dígitos')
    change('Código de 6 dígitos', '01a23456')
    expect(screen.getByLabelText('Código de 6 dígitos')).toHaveValue('012345')
    reply({ code: 'CHALLENGE_INVALID' }, 422)
    click('Confirmar código')
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível verificar'),
    )
    reply({ kind: 'password' })
    click('Confirmar código')
    await screen.findByLabelText('Nova senha')
    click('Salvar senha')
    expect(screen.getByLabelText('Nova senha')).toHaveFocus()
    change('Nova senha', 'a1234567')
    change('Confirme a senha', 'diferente')
    click('Salvar senha')
    expect(screen.getByLabelText('Confirme a senha')).toHaveFocus()
    change('Confirme a senha', 'a1234567')
    reply({ code: 'UNAVAILABLE' }, 503)
    click('Salvar senha')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      activate ? 'ativar a conta' : 'redefinir a senha',
    )
    reply({ kind: 'done' })
    click('Salvar senha')
    expect(await screen.findByRole('status')).toHaveTextContent(
      activate ? 'Conta ativada' : 'Redefinição concluída',
    )
    expect(screen.getByRole('link', { name: 'Voltar ao login' })).toHaveAttribute('href', '/login')
  },
)
test('reenvio, cancelamento e recuperação dos campos no acesso global', async () => {
  const reply = mockApi()
  render(<Platform />)
  change('E-mail de acesso', 'global@sgi.example')
  change('Senha', 's')
  reply({ ...challenge, resend_after: 0 })
  click('Continuar')
  await screen.findByRole('button', { name: 'Reenviar código' })
  reply({ ...challenge, resend_after: 60 })
  click('Reenviar código')
  await screen.findByRole('heading', { name: 'Novo código enviado' })
  reply({ kind: 'done' })
  click('Cancelar')
  await screen.findByRole('heading', { name: 'Administração global' })
  expect(screen.getByLabelText('E-mail de acesso')).toHaveValue('global@sgi.example')
})
test('vínculo existente retorna ao login e a falha de rede permite nova tentativa', async () => {
  const reply = mockApi()
  render(<AuthForm mode="activate" />)
  fill('E-mail cadastrado')
  vi.mocked(fetch).mockRejectedValueOnce(new Error())
  click('Enviar código')
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível concluir')
  reply(challenge)
  click('Enviar código')
  await screen.findByLabelText('Código de 6 dígitos')
  change('Código de 6 dígitos', '011111')
  reply({ kind: 'linked' })
  click('Confirmar código')
  expect(await screen.findByRole('heading', { name: 'Empresa vinculada' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Ir para o login' })).toHaveAttribute('href', '/login')
})
test('dados do workspace ficam ocultos offline e reaparecem só depois da revalidação', async () => {
  const view: Scope = {
    context: crypto.randomUUID(),
    org_id: crypto.randomUUID(),
    company_name: 'Empresa sintética',
    employee_name: 'Pessoa sintética',
    unit_id: crypto.randomUUID(),
    role: 'member',
  }
  let online = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  const f = vi.fn(async () => Response.json(view))
  vi.stubGlobal('fetch', f)
  const sources: Events[] = []
  class Events extends EventTarget {
    onerror: (() => void) | null = null
    onopen: (() => void) | null = null
    close = vi.fn()
    constructor() {
      super()
      sources.push(this)
    }
  }
  vi.stubGlobal('EventSource', Events)
  f.mockResolvedValueOnce(Response.json({}, { status: 503 }))
  render(<Workspace initial={view} />)
  await screen.findByText('Não foi possível verificar seu acesso.')
  expect(screen.queryByText('Pessoa sintética')).not.toBeInTheDocument()
  click('Tentar novamente')
  await screen.findByText('Pessoa sintética')
  f.mockResolvedValueOnce(Response.json({}, { status: 503 }))
  await act(async () => {
    sources.at(-1)?.onerror?.()
  })
  expect(screen.queryByText('Pessoa sintética')).not.toBeInTheDocument()
  act(() => {
    sources.at(-1)?.dispatchEvent(new Event('verified'))
  })
  expect(screen.queryByText('Pessoa sintética')).not.toBeInTheDocument()
  click('Tentar novamente')
  await screen.findByText('Pessoa sintética')
  // Uma queda admite uma reconexão; outra queda antes de "verified" pede ação humana.
  await act(async () => sources.at(-1)?.onerror?.())
  await screen.findByText('Pessoa sintética')
  const readsBeforeFailure = f.mock.calls.length
  act(() => sources.at(-1)?.onerror?.())
  expect(f).toHaveBeenCalledTimes(readsBeforeFailure)
  expect(screen.queryByText('Pessoa sintética')).not.toBeInTheDocument()
  click('Tentar novamente')
  await screen.findByText('Pessoa sintética')
  online = false
  act(() => {
    window.dispatchEvent(new Event('offline'))
    window.dispatchEvent(new Event('focus'))
  })
  expect(screen.queryByText('Pessoa sintética')).not.toBeInTheDocument()
  online = true
  act(() => window.dispatchEvent(new Event('online')))
  await screen.findByText('Pessoa sintética')
  const pendingLogout = Promise.withResolvers<Response>()
  f.mockReturnValueOnce(pendingLogout.promise)
  const activeEvents = sources.at(-1)
  click('Sair')
  expect(activeEvents?.close).toHaveBeenCalled()
  expect(screen.queryByText('Pessoa sintética')).not.toBeInTheDocument()
  act(() => activeEvents?.dispatchEvent(new Event('revoked')))
  await act(async () => pendingLogout.resolve(Response.json({}, { status: 503 })))
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível concluir')
})

test('a troca de login sinaliza somente a revalidação das abas do mesmo escopo', async () => {
  const post = vi.fn(),
    close = vi.fn(),
    names: string[] = []
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      postMessage = post
      close = close
      constructor(name: string) {
        names.push(name)
      }
    },
  )
  notifySessionChange(false)
  notifySessionChange(true)
  expect(names).toEqual(['sgi-company-session', 'sgi-platform-session'])
  expect(post.mock.calls).toEqual([['revalidate'], ['revalidate']])
  expect(close).toHaveBeenCalledTimes(2)
  vi.stubGlobal('BroadcastChannel', undefined)
  expect(sessionChannel(false)).toBeNull()
})
