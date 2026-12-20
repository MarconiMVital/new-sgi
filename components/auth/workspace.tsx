'use client'
import { useEffect, useState } from 'react'
import { notifySessionChange, sessionChannel } from '@/lib/auth/browser'
import { Button } from '@/components/ui/button'
import { type Scope, scope } from '@/lib/auth/contracts'
import { AccessLayout } from './layout'

export function Workspace({ initial }: { initial: Scope }) {
  const [visible, setVisible] = useState(false),
    [failed, setFailed] = useState(false)
  const platform = initial.role === 'platform',
    base = platform ? '/api/v1/platform' : '/api/v1'
  const login = platform ? '/platform/login' : '/login'
  useEffect(() => {
    let mounted = true,
      revision = 0,
      lastActivity = 0,
      events: EventSource | undefined
    const finish = () => {
      if (mounted) {
        setVisible(false)
        window.location.replace('/session-ended' + (platform ? '?scope=platform' : ''))
      }
    }
    const hide = () => {
      revision++
      setVisible(false)
      events?.close()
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
        const view = scope.safeParse(await r.json())
        if (!mounted || current !== revision) return
        if (!r.ok || !view.success || view.data.context !== initial.context) {
          finish()
          return
        }
        setVisible(true)
        events = new EventSource(base + '/me/events?context=' + encodeURIComponent(initial.context))
        events.addEventListener('revoked', finish)
        events.onerror = () => {
          if (mounted && current === revision) setVisible(false)
        }
        events.addEventListener('verified', () => {
          if (mounted && current === revision && document.visibilityState !== 'hidden')
            setVisible(true)
        })
      } catch {
        if (mounted && current === revision) setVisible(false)
      }
    }
    function activity(e: Event) {
      if (!e.isTrusted || document.hidden || Date.now() - lastActivity < 10000) return
      lastActivity = Date.now()
      void fetch(base + '/me/activity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sgi-context': initial.context },
        body: '{}',
      })
        .then((r) => {
          if (!r.ok) finish()
        })
        .catch(() => {
          if (mounted) setVisible(false)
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
  }, [base, initial.context, platform])
  async function logout() {
    try {
      const r = await fetch(base + '/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sgi-context': initial.context },
        body: '{}',
      })
      if (!r.ok) throw new Error()
      setVisible(false)
      notifySessionChange(platform)
      window.location.replace(login)
    } catch {
      setFailed(true)
    }
  }
  if (!visible)
    return (
      <main aria-live="polite" className="p-6">
        Verificando acesso…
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
      {failed && <p role="alert">Não foi possível concluir agora. Tente novamente.</p>}
    </AccessLayout>
  )
}
