'use client'
import { useEffect, useState } from 'react'
import { notifySessionChange, sessionChannel } from '@/lib/auth/browser'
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

export function Workspace({ initial }: { initial: Scope }) {
  const [access, setAccess] = useState<'checking' | 'verified' | 'unavailable'>('checking'),
    [attempt, setAttempt] = useState(0),
    [logoutState, setLogoutState] = useState<'idle' | 'pending' | 'failed'>('idle')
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
    const finish = () => {
      if (mounted) {
        hide()
        window.location.replace('/session-ended' + (platform ? '?scope=platform' : ''))
      }
    }
    const hide = () => {
      revision++
      setAccess('checking')
      events?.close()
    }
    const unavailable = () => {
      hide()
      setAccess('unavailable')
    }
    async function check() {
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
          finish()
          return
        }
        if (!r.ok) {
          unavailable()
          return
        }
        const view = scope.safeParse(await r.json())
        if (!mounted || current !== revision) return
        if (!view.success || view.data.context !== initial.context) {
          finish()
          return
        }
        setAccess('verified')
        events = new EventSource(base + '/me/events?context=' + encodeURIComponent(initial.context))
        events.addEventListener('revoked', () => {
          if (mounted && current === revision) finish()
        })
        events.onerror = () => {
          if (!mounted || current !== revision) return
          if (reconnecting) unavailable()
          else {
            reconnecting = true
            void check()
          }
        }
        events.addEventListener('verified', () => {
          if (mounted && current === revision && document.visibilityState !== 'hidden') {
            reconnecting = false
            setAccess('verified')
          }
        })
      } catch {
        if (mounted && current === revision) unavailable()
      }
    }
    function activity(e: Event) {
      if (!e.isTrusted || document.hidden || Date.now() - lastActivity < 10000) return
      lastActivity = Date.now()
      const current = revision
      void fetch(base + '/me/activity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sgi-context': initial.context },
        body: '{}',
      })
        .then((r) => {
          if (!mounted || current !== revision) return
          if (r.status === 401 || r.status === 403) finish()
          else if (!r.ok) unavailable()
        })
        .catch(() => {
          if (mounted && current === revision) unavailable()
        })
    }
    const refresh = () => void check()
    const channel = sessionChannel(platform)
    if (channel) channel.onmessage = refresh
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
    setLogoutState('pending')
    setAccess('checking')
    try {
      const r = await fetch(base + '/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sgi-context': initial.context },
        body: '{}',
      })
      if (!r.ok) throw new Error()
      notifySessionChange(platform)
      window.location.replace(login)
    } catch {
      setLogoutState('failed')
    }
  }
  if (access === 'unavailable') return <AccessUnavailable retry={() => setAttempt(attempt + 1)} />
  if (access === 'checking')
    return (
      <main aria-live="polite" className="p-6">
        {leaving ? 'Encerrando sessão…' : 'Verificando acesso…'}
      </main>
    )
  const title = platform
    ? 'Administração global'
    : initial.role === 'admin'
      ? 'Administração da empresa'
      : 'Minha área'
  return (
    <AccessLayout
      label={platform ? 'Plataforma' : (initial.company_name ?? 'Acesso')}
      heading={title}
      description={platform ? 'Acesso à plataforma' : (initial.employee_name ?? 'Acesso à empresa')}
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
  )
}
