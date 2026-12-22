'use client'
import { createContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { z } from 'zod'
import { sessionPermissions, type SessionPermissions } from '@/lib/permissions/contracts'
import { notifySessionChange, privateAccessCheck, sessionChannel } from '@/lib/auth/browser'
import { clearListNavigation, verifyListNavigation } from '@/lib/list-navigation'
import { upgradeListLocation } from '@/components/ui/list-navigation'
import { Button } from '@/components/ui/button'
import { type Scope, scope } from '@/lib/auth/contracts'
import { AccessLayout } from './layout'

export function AccessUnavailable({ retry }: { retry?: () => void }) {
  return (
    <main aria-live="polite" className="p-6">
      <p className="mb-4">Não foi possível verificar seu acesso.</p>
      <Button onClick={retry ?? (() => window.location.reload())}>Tentar novamente</Button>
    </main>
  )
}

const workspaceView = scope.extend({
  permissions: sessionPermissions.optional(),
  permissions_revision: z.string().min(1).max(128).optional(),
})

// A referência muda a cada leitura autorizada de /me, inclusive no mesmo contexto.
export const PrivateAccessContext = createContext<Scope | null | undefined>(undefined)

interface WorkspaceProps {
  initial: Scope
  renderContent?: (
    logout: () => void,
    logoutFailed: boolean,
    permissions: SessionPermissions | undefined,
    live: Scope,
  ) => ReactNode
}

export function Workspace(props: WorkspaceProps) {
  return <SessionWorkspace key={props.initial.context} {...props} />
}

function SessionWorkspace({ initial, renderContent }: WorkspaceProps) {
  const [access, setAccess] = useState<'checking' | 'verified' | 'unavailable'>('checking'),
    [hasVerified, setHasVerified] = useState(false),
    [rights, setRights] = useState<{
      view: Scope
      version?: string
      permissions?: SessionPermissions
    }>({ view: initial }),
    [attempt, setAttempt] = useState(0),
    [logoutState, setLogoutState] = useState<'idle' | 'pending' | 'failed'>('idle')
  const privateRoot = useRef<HTMLDivElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const leaving = logoutState === 'pending'
  const platform = initial.role === 'platform',
    base = platform ? '/api/v1/platform' : '/api/v1'
  const login = platform ? '/platform/login' : '/login'
  useEffect(() => {
    if (leaving) return
    let mounted = true,
      revision = 0,
      lastActivity = 0,
      reconnecting = false,
      events: EventSource | undefined
    const hide = () => {
      // A página pode ser congelada antes do próximo commit do React.
      if (privateRoot.current) {
        const focused = document.activeElement
        if (focused instanceof HTMLElement && privateRoot.current.contains(focused))
          returnFocus.current = focused
        privateRoot.current.hidden = true
        privateRoot.current.inert = true
      }
      window.dispatchEvent(new CustomEvent(privateAccessCheck, { detail: initial.context }))
      revision++
      setAccess('checking')
      events?.close()
      events = undefined
    }
    const finish = (suspended = false) => {
      if (!mounted) return
      mounted = false
      hide()
      returnFocus.current = null
      clearListNavigation(initial.context)
      setHasVerified(false)
      window.location.replace(
        '/session-ended' + (platform ? '?scope=platform' : suspended ? '?reason=suspended' : ''),
      )
    }
    async function endFromResponse(response: Response) {
      hide()
      returnFocus.current = null
      clearListNavigation(initial.context)
      setHasVerified(false)
      const current = revision
      const denial = await response.json().catch(() => null)
      if (mounted && current === revision) finish(denial?.code === 'COMPANY_SUSPENDED')
    }
    const unavailable = () => {
      hide()
      setAccess('unavailable')
    }
    async function check() {
      if (!mounted) return
      hide()
      if (document.visibilityState === 'hidden' || !navigator.onLine) return
      const current = revision
      try {
        const r = await fetch(base + '/me', {
          cache: 'no-store',
          headers: { 'x-sgi-context': initial.context },
        })
        if (!mounted || current !== revision) return
        if (r.status === 401 || r.status === 403) {
          await endFromResponse(r)
          return
        }
        if (!r.ok) {
          unavailable()
          return
        }
        const view = workspaceView.safeParse(await r.json())
        if (!mounted || current !== revision) return
        if (!view.success || view.data.context !== initial.context) {
          finish()
          return
        }
        const version = view.data.permissions_revision
        verifyListNavigation(initial.context, version)
        upgradeListLocation(initial.context)
        setRights({ view: view.data, version, permissions: view.data.permissions })
        setHasVerified(true)
        setAccess('verified')
        events = new EventSource(base + '/me/events?context=' + encodeURIComponent(initial.context))
        events.addEventListener('revoked', (event) => {
          let suspended = false
          try {
            suspended = JSON.parse(event.data)?.reason === 'suspended'
          } catch {
            /* Evento legado, sem motivo. */
          }
          if (mounted && current === revision) finish(suspended)
        })
        events.onerror = () => {
          if (!mounted || current !== revision) return
          if (reconnecting) unavailable()
          else {
            reconnecting = true
            void check()
          }
        }
        events.addEventListener('verified', (event) => {
          if (mounted && current === revision && document.visibilityState !== 'hidden') {
            if (version !== undefined) {
              let next: unknown
              try {
                next = JSON.parse(event.data)?.permissions_revision
              } catch {
                unavailable()
                return
              }
              if (next !== version) {
                void check()
                return
              }
            }
            reconnecting = false
            setAccess('verified')
          }
        })
      } catch {
        if (mounted && current === revision) unavailable()
      }
    }
    function activity(e: Event) {
      if (!events || !e.isTrusted || document.hidden || Date.now() - lastActivity < 10000) return
      lastActivity = Date.now()
      const current = revision
      void fetch(base + '/me/activity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sgi-context': initial.context },
        body: '{}',
      })
        .then((r) => {
          if (!mounted || current !== revision) return
          if (r.status === 401 || r.status === 403) return endFromResponse(r)
          if (!r.ok) unavailable()
        })
        .catch(() => {
          if (mounted && current === revision) unavailable()
        })
    }
    const refresh = () => void check()
    const channel = sessionChannel(platform)
    if (channel)
      channel.onmessage = () => {
        returnFocus.current = null
        clearListNavigation(initial.context)
        setHasVerified(false)
        refresh()
      }
    refresh()
    window.addEventListener('online', refresh)
    window.addEventListener('offline', hide)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('pagehide', hide)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('pointerdown', activity)
    window.addEventListener('keydown', activity)
    return () => {
      channel?.close()
      mounted = false
      events?.close()
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', hide)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('pointerdown', activity)
      window.removeEventListener('keydown', activity)
    }
  }, [base, initial.context, platform, attempt, leaving])
  async function logout() {
    window.dispatchEvent(new CustomEvent(privateAccessCheck, { detail: initial.context }))
    setHasVerified(false)
    setLogoutState('pending')
    setAccess('checking')
    try {
      const r = await fetch(base + '/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sgi-context': initial.context },
        body: '{}',
      })
      if (!r.ok) throw new Error()
      clearListNavigation(initial.context)
      setHasVerified(false)
      notifySessionChange(platform)
      window.location.replace(login)
    } catch {
      setLogoutState('failed')
    }
  }
  const title = platform
    ? 'Administração global'
    : rights.view.role === 'admin'
      ? 'Administração da empresa'
      : 'Minha área'
  const visible = access === 'verified' && !leaving
  useLayoutEffect(() => {
    // Só revelar a árvore já reconciliada com a autorização recém-verificada.
    if (!hasVerified) returnFocus.current = null
    if (privateRoot.current) {
      privateRoot.current.hidden = !visible
      privateRoot.current.inert = !visible
      if (visible) {
        const previous = returnFocus.current
        returnFocus.current = null
        if (
          previous &&
          privateRoot.current.contains(previous) &&
          document.activeElement === document.body
        )
          previous.focus({ preventScroll: true })
      }
    }
  }, [visible, rights, hasVerified])
  return (
    <>
      {access === 'unavailable' && <AccessUnavailable retry={() => setAttempt(attempt + 1)} />}
      {access === 'checking' && (
        <main aria-live="polite" className="p-6">
          {leaving ? 'Encerrando sessão…' : 'Verificando acesso…'}
        </main>
      )}
      {hasVerified && (
        <div ref={privateRoot} key={rights.version} hidden={!visible} inert={!visible}>
          <PrivateAccessContext.Provider value={visible ? rights.view : null}>
            {renderContent ? (
              renderContent(
                () => void logout(),
                logoutState === 'failed',
                rights.permissions,
                rights.view,
              )
            ) : (
              <AccessLayout
                label={platform ? 'Plataforma' : (rights.view.company_name ?? 'Acesso')}
                heading={title}
                description={
                  platform
                    ? 'Acesso à plataforma'
                    : (rights.view.employee_name ?? 'Acesso à empresa')
                }
                back={login}
              >
                <h2>Sessão ativa</h2>
                <div className="auth-actions">
                  <Button onClick={() => void logout()}>Sair</Button>
                </div>
                {logoutState === 'failed' && (
                  <p role="alert">Não foi possível concluir agora. Tente novamente.</p>
                )}
              </AccessLayout>
            )}
          </PrivateAccessContext.Provider>
        </div>
      )}
    </>
  )
}
