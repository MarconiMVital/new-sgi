// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { notifySessionChange, privateAccessCheck, sessionChannel } from '@/lib/auth/browser'
import { AuthForm } from '@/components/auth/form'
import { Workspace } from '@/components/auth/workspace'
import { PlatformWorkspace } from '@/components/platform/workspace'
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
test.each(['login', 'activate', 'recover'] as const)(
  'corrige somente o campo editado antes de enviar em %s',
  (mode) => {
    const api = vi.fn()
    vi.stubGlobal('fetch', api)
    render(<AuthForm mode={mode} />)
    click(mode === 'login' ? 'Entrar' : 'Enviar código')
    const company = screen.getByLabelText('Código da empresa')
    const email = screen.getByLabelText(/E-mail/)
    expect(company).toHaveFocus()
    change('Código da empresa', 'Q')
    expect(company).toHaveAccessibleDescription(/3 a 12/)
    change('Código da empresa', 'QA10')
    fireEvent.blur(company)
    expect(company).toHaveAttribute('aria-invalid', 'false')
    expect(company).not.toHaveAttribute('aria-describedby')
    expect(email).toHaveAccessibleDescription('Informe um e-mail válido.')
    if (mode === 'login')
      expect(screen.getByLabelText('Senha')).toHaveAttribute('aria-invalid', 'true')
    expect(api).not.toHaveBeenCalled()
  },
)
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
    const digits = await screen.findByLabelText('Código de 6 dígitos')
    expect(digits.closest('form')).toHaveAttribute('method', 'post')
    expect(digits).toHaveAccessibleDescription(/10 min.*5 tentativas.*60 s/)
    expect(screen.getAllByText(/Use os 6 dígitos em até 10 min/)).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Reenviar em 60 s' })).toBeDisabled()
    click('Confirmar código')
    expect(screen.getByRole('alert')).toHaveTextContent('Preencha todos os dígitos')
    change('Código de 6 dígitos', '01a23456')
    expect(digits).toHaveValue('012345')
    expect(digits).toHaveAttribute('aria-invalid', 'false')
    expect(digits).toHaveAccessibleDescription(/10 min.*5 tentativas.*60 s/)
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
    expect(screen.getByLabelText('Confirme a senha')).toHaveAttribute('aria-invalid', 'false')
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
  const person = await screen.findByText('Pessoa sintética')
  f.mockResolvedValueOnce(Response.json({}, { status: 503 }))
  await act(async () => {
    sources.at(-1)?.onerror?.()
  })
  expect(person).not.toBeVisible()
  act(() => {
    sources.at(-1)?.dispatchEvent(new Event('verified'))
  })
  expect(person).not.toBeVisible()
  click('Tentar novamente')
  await waitFor(() => expect(person).toBeVisible())
  // Uma queda admite uma reconexão; outra queda antes de "verified" pede ação humana.
  await act(async () => sources.at(-1)?.onerror?.())
  await waitFor(() => expect(person).toBeVisible())
  const readsBeforeFailure = f.mock.calls.length
  act(() => sources.at(-1)?.onerror?.())
  expect(f).toHaveBeenCalledTimes(readsBeforeFailure)
  expect(person).not.toBeVisible()
  click('Tentar novamente')
  await waitFor(() => expect(person).toBeVisible())
  const hideFiles = vi.fn()
  window.addEventListener(privateAccessCheck, hideFiles, { once: true })
  online = false
  act(() => {
    window.dispatchEvent(new Event('offline'))
    window.dispatchEvent(new Event('focus'))
  })
  expect(person).not.toBeVisible()
  expect(hideFiles.mock.calls[0]?.[0].detail).toBe(view.context)
  online = true
  act(() => window.dispatchEvent(new Event('online')))
  await waitFor(() => expect(person).toBeVisible())
  const pendingLogout = Promise.withResolvers<Response>()
  f.mockReturnValueOnce(pendingLogout.promise)
  const activeEvents = sources.at(-1)
  click('Sair')
  expect(activeEvents?.close).toHaveBeenCalled()
  expect(person).not.toBeVisible()
  act(() => activeEvents?.dispatchEvent(new Event('revoked')))
  await act(async () => pendingLogout.resolve(Response.json({}, { status: 503 })))
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível concluir')
})

test('cadastro preserva a edição somente no mesmo contexto e aguarda a checagem mais recente', async () => {
  const initial: Scope = {
    context: crypto.randomUUID(),
    role: 'platform',
    org_id: null,
    unit_id: null,
    company_name: null,
    employee_name: null,
  }
  const api = vi.fn(() => Promise.resolve(Response.json(initial)))
  vi.stubGlobal('fetch', api)
  vi.stubGlobal(
    'EventSource',
    class extends EventTarget {
      close() {}
    },
  )
  const { rerender } = render(<PlatformWorkspace initial={initial} view="new" />)
  const field = await screen.findByRole('textbox', { name: 'Nome' })
  change('Nome', 'Empresa em edição')

  const old = Promise.withResolvers<Response>()
  const latest = Promise.withResolvers<Response>()
  api.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise)
  act(() => {
    window.dispatchEvent(new Event('pageshow'))
    window.dispatchEvent(new Event('focus'))
  })
  expect(field).not.toBeVisible()
  expect(field.closest('[inert]')).not.toBeNull()
  expect(screen.queryByRole('button', { name: 'Salvar cadastro' })).toBeNull()
  await act(async () => old.resolve(Response.json(initial)))
  expect(field).not.toBeVisible()
  await act(async () => latest.resolve(Response.json(initial)))
  expect(field).toBeVisible()
  expect(field.closest('[inert]')).toBeNull()
  expect(field).toHaveValue('Empresa em edição')

  const pending = Promise.withResolvers<Response>()
  api.mockReturnValueOnce(pending.promise)
  act(() => document.dispatchEvent(new Event('visibilitychange')))
  expect(field).not.toBeVisible()
  const next = { ...initial, context: crypto.randomUUID() }
  api.mockResolvedValueOnce(Response.json(next))
  rerender(<PlatformWorkspace initial={next} view="new" />)
  const fresh = await screen.findByRole('textbox', { name: 'Nome' })
  expect(field).not.toBeInTheDocument()
  expect(fresh).toHaveValue('')
  await act(async () => pending.resolve(Response.json({}, { status: 403 })))
  expect(fresh).toBeVisible()
})

test('a negativa de atividade desmonta a área privada antes mesmo de chegar o motivo', async () => {
  const view: Scope = {
    context: crypto.randomUUID(),
    role: 'member',
    org_id: crypto.randomUUID(),
    unit_id: crypto.randomUUID(),
    employee_name: 'Pessoa de ensaio',
    company_name: 'Empresa de ensaio',
  }
  const api = vi.fn(async () => Response.json(view))
  vi.stubGlobal('fetch', api)
  vi.stubGlobal(
    'EventSource',
    class extends EventTarget {
      close() {}
    },
  )
  const listeners = vi.spyOn(window, 'addEventListener')
  const { unmount } = render(<Workspace initial={view} />)
  const person = await screen.findByText('Pessoa de ensaio')
  const handleKey = listeners.mock.calls.find(([name]) => name === 'keydown')?.[1]
  if (typeof handleKey !== 'function') throw new Error('Evento de atividade ausente')
  const reason = Promise.withResolvers<ReadableStreamDefaultController<Uint8Array>>()
  const response = new Response(new ReadableStream({ start: reason.resolve }), { status: 403 })
  api.mockResolvedValueOnce(response)
  const key: Event = Object.create(new Event('keydown'), { isTrusted: { value: true } })
  await act(async () => handleKey(key))
  expect(api).toHaveBeenLastCalledWith(
    '/api/v1/me/activity',
    expect.objectContaining({ method: 'POST' }),
  )
  expect(person).not.toBeInTheDocument()
  unmount()
  const body = await reason.promise
  body.enqueue(new TextEncoder().encode(JSON.stringify({ code: 'COMPANY_SUSPENDED' })))
  body.close()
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

test('mudança de direitos pela sessão atual oculta o painel e descarta os dados da revisão anterior', async () => {
  const view: Scope = {
    context: crypto.randomUUID(),
    role: 'member',
    company_name: 'Empresa',
    employee_name: 'Pessoa',
    org_id: crypto.randomUUID(),
    unit_id: crypto.randomUUID(),
  }
  const permissions = {
    admin: false,
    lead: false,
    actions: [
      {
        permission: 'service.write',
        scope: 'unit',
        unit_id: crypto.randomUUID(),
        unit_name: 'Filial',
        group_id: crypto.randomUUID(),
        group_name: 'Grupo',
      },
    ],
  }
  const delayed = Promise.withResolvers<Response>()
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...view, permissions, permissions_revision: 'um' }))
    .mockReturnValueOnce(delayed.promise)
  vi.stubGlobal('fetch', request)
  const signals: EventTarget[] = []
  vi.stubGlobal(
    'EventSource',
    class extends EventTarget {
      constructor() {
        super()
        signals.push(this)
      }
      close() {}
    },
  )
  render(
    <Workspace
      initial={view}
      renderContent={(_logout, _failed, rights) => (
        <input aria-label="Ação" defaultValue={rights?.actions[0]?.permission ?? 'Sem ação'} />
      )}
    />,
  )
  const field = await screen.findByLabelText('Ação')
  fireEvent.change(field, { target: { value: 'Dado da filial' } })
  act(() =>
    signals
      .at(-1)
      ?.dispatchEvent(
        new MessageEvent('verified', { data: JSON.stringify({ permissions_revision: 'um' }) }),
      ),
  )
  expect(request).toHaveBeenCalledTimes(1)
  act(() =>
    signals
      .at(-1)
      ?.dispatchEvent(
        new MessageEvent('verified', { data: JSON.stringify({ permissions_revision: 'dois' }) }),
      ),
  )
  expect(field).not.toBeVisible()
  await act(async () =>
    delayed.resolve(
      Response.json({
        ...view,
        permissions: { ...permissions, actions: [] },
        permissions_revision: 'dois',
      }),
    ),
  )
  await waitFor(() => expect(screen.getByLabelText('Ação')).toHaveValue('Sem ação'))
  expect(field).not.toBeInTheDocument()
})
