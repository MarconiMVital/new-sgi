'use client'
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { UserRound } from 'lucide-react'
import { Brand } from '@/components/auth/layout'
import { Button } from '@/components/ui/button'
import { companiesPath } from './request'

export function Frame({
  title,
  headingRef,
  headingAction,
  notificationsUnavailable,
  description,
  task,
  back,
  children,
  logout,
  logoutFailed,
  tenant,
}: {
  title: string
  notificationsUnavailable?: boolean
  headingRef?: Ref<HTMLHeadingElement>
  headingAction?: ReactNode
  description?: string
  task?: boolean
  back?: string
  children: ReactNode
  logout: () => void
  logoutFailed: boolean
  tenant?: {
    notifications?: boolean
    breadcrumb?: string
    company: string
    person: string
    role: string
    section: string
    navigation: ReactNode
  }
}) {
  const [open, setOpen] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null),
    trigger = useRef<HTMLButtonElement>(null)
  const drawerId = useId()
  const sidebar = useRef<HTMLElement>(null)
  const equivalentHref = useRef<string | null>(null)
  const person = tenant?.person.trim()
  useEffect(() => {
    if (task || !window.matchMedia) return
    const wide = window.matchMedia('(min-width: 1200px)')
    let lastFocused = document.activeElement
    const remember = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement) lastFocused = event.target
    }
    const adapt = () => {
      if (wide.matches && drawer.current?.open) {
        equivalentHref.current = lastFocused?.closest('a')?.getAttribute('href') ?? null
        drawer.current.close()
      } else if (wide.matches && lastFocused === trigger.current) {
        sidebar.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus()
      } else if (!wide.matches && sidebar.current?.contains(lastFocused)) {
        trigger.current?.focus()
      }
    }
    document.addEventListener('focusin', remember)
    wide.addEventListener('change', adapt)
    return () => {
      document.removeEventListener('focusin', remember)
      wide.removeEventListener('change', adapt)
    }
  }, [task])
  useEffect(() => {
    const dialog = drawer.current
    if (!open || !dialog) return
    dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [open])
  const navigation = (
    <>
      <Brand />
      <div className="platform-nav-info">
        <p className="auth-kicker">{tenant ? 'Espaço da empresa' : 'Administração global'}</p>
        <strong>{tenant?.company ?? 'SGI Plataforma'}</strong>
      </div>
      <nav
        aria-label="Navegação principal"
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('a') && drawer.current?.open)
            drawer.current.close()
        }}
      >
        <p className="auth-kicker">Navegação</p>
        {tenant?.navigation ?? (
          <Link className="platform-current" aria-current="page" href={companiesPath}>
            <Image alt="" src="/auth/layers.svg" width={22} height={22} />
            Empresas
          </Link>
        )}
      </nav>
      <Button className="platform-logout" variant="ghost" onClick={logout}>
        <Image src="/platform/log-out.svg" alt="" width={22} height={22} /> Sair
      </Button>
    </>
  )
  return (
    <div className={'platform ' + (task ? 'platform-task' : 'platform-global')}>
      {!task && (
        <aside ref={sidebar} className="platform-sidebar">
          {navigation}
        </aside>
      )}
      <header className="platform-top">
        <div>
          {task ? (
            <>
              <Button asChild variant="soft" size="icon">
                <Link href={back ?? companiesPath} aria-label="Voltar">
                  <Image src="/auth/arrow-left.svg" alt="" width={22} height={22} />
                </Link>
              </Button>
              <Brand />
              <span className="platform-context">{tenant?.section ?? 'Administração global'}</span>
            </>
          ) : (
            <>
              <button
                type="button"
                ref={trigger}
                className="platform-menu"
                onClick={() => setOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-controls={open ? drawerId : undefined}
                aria-label="Abrir menu"
              >
                <Image src="/platform/menu.svg" alt="" width={22} height={22} />
              </button>
              <span className="platform-mobile-name">SGI</span>
              <span className="platform-breadcrumb">
                {tenant?.breadcrumb ?? tenant?.company ?? 'SGI / Administração global'}
              </span>
            </>
          )}
          {tenant?.notifications && !task && (
            <Button variant="ghost" size="icon" className="permission-bell" asChild>
              <Link href="/workspace/notifications" aria-label="Abrir notificações">
                <Image src="/directory/bell.svg" width={22} height={22} alt="" />
              </Link>
            </Button>
          )}
          {notificationsUnavailable && !tenant?.notifications && !task && (
            <span
              className="permission-bell"
              role="img"
              aria-label="Notificações indisponíveis"
              title="Notificações indisponíveis"
            >
              <Image src="/directory/bell.svg" width={22} height={22} alt="" />
            </span>
          )}
          <span className="platform-user">
            <span
              aria-hidden={person ? true : undefined}
              role={person ? undefined : 'img'}
              aria-label={person ? undefined : 'Avatar da conta'}
            >
              {person ? (
                person
                  .split(/\s+/)
                  .filter((_, i, a) => i === 0 || i === a.length - 1)
                  .map((n) => n[0])
                  .join('')
                  .toUpperCase()
              ) : (
                <UserRound size={18} />
              )}
            </span>
            {tenant ? (
              <b className="directory-person">
                <span>{tenant.person}</span>
                {notificationsUnavailable && !task && (
                  <span className="permission-first-name">
                    {tenant.person.trim().split(/\s+/)[0]}
                  </span>
                )}
                <small>{tenant.role}</small>
              </b>
            ) : (
              'Superadmin'
            )}
          </span>
        </div>
      </header>
      {open && (
        <dialog
          ref={drawer}
          id={drawerId}
          className="platform-drawer"
          aria-label="Menu de navegação"
          onCancel={(event) => {
            event.preventDefault()
            event.currentTarget.close()
            setOpen(false)
            trigger.current?.focus()
          }}
          onClose={(event) => {
            if (event.currentTarget !== drawer.current) return
            setOpen(false)
            if (window.matchMedia('(min-width: 1200px)').matches) {
              const links = Array.from(sidebar.current?.querySelectorAll('a') ?? [])
              const target = links.find(
                (link) => link.getAttribute('href') === equivalentHref.current,
              )
              const destination =
                target ?? links.find((link) => link.hasAttribute('aria-current')) ?? links[0]
              destination?.focus()
            } else trigger.current?.focus()
            equivalentHref.current = null
          }}
        >
          <Button variant="outline" onClick={() => drawer.current?.close()}>
            Fechar menu
          </Button>
          {navigation}
        </dialog>
      )}
      <main className="platform-main">
        <div className="access-heading">
          <p className="auth-kicker">{tenant?.section ?? 'Administração global'}</p>
          <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
            {title}
          </h1>
          {description && <p>{description}</p>}
          {headingAction}
        </div>
        {logoutFailed && (
          <p role="alert" className="auth-error">
            Não foi possível sair. Tente novamente.
          </p>
        )}
        {children}
      </main>
    </div>
  )
}
