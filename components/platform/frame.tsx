'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { UserRound } from 'lucide-react'
import { Brand } from '@/components/auth/layout'
import { Button } from '@/components/ui/button'
import { companiesPath } from './request'

export function Frame({
  title,
  description,
  task,
  back,
  children,
  logout,
  logoutFailed,
  tenant,
}: {
  title: string
  description?: string
  task?: boolean
  back?: string
  children: ReactNode
  logout: () => void
  logoutFailed: boolean
  tenant?: { company: string; person: string; role: string; section: string; navigation: ReactNode }
}) {
  const [open, setOpen] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null),
    trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const dialog = drawer.current
    dialog?.showModal()
    const wide = window.matchMedia('(min-width: 1200px)')
    const close = () => {
      if (wide.matches) dialog?.close()
    }
    wide.addEventListener('change', close)
    return () => {
      wide.removeEventListener('change', close)
      dialog?.close()
    }
  }, [open])
  const navigation = (
    <>
      <Brand />
      <div className="platform-nav-info">
        <p className="auth-kicker">{tenant ? 'Espaço da empresa' : 'Administração global'}</p>
        <strong>{tenant?.company ?? 'SGI Plataforma'}</strong>
      </div>
      <nav aria-label="Navegação principal">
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
      {!task && <aside className="platform-sidebar">{navigation}</aside>}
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
              <span className="platform-context">
                {tenant ? 'Administração da empresa' : 'Administração global'}
              </span>
            </>
          ) : (
            <>
              <button
                type="button"
                ref={trigger}
                className="platform-menu"
                onClick={() => setOpen(true)}
                aria-haspopup="dialog"
                aria-label="Abrir menu"
              >
                <Image src="/platform/menu.svg" alt="" width={22} height={22} />
              </button>
              <span className="platform-mobile-name">SGI</span>
              <span className="platform-breadcrumb">
                {tenant?.company ?? 'SGI / Administração global'}
              </span>
            </>
          )}
          <span className="platform-user">
            <span aria-hidden="true">
              {tenant?.person ? (
                tenant.person
                  .trim()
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
          className="platform-drawer"
          aria-label="Menu de navegação"
          onClose={() => {
            setOpen(false)
            trigger.current?.focus()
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
          <h1>{title}</h1>
          {description && <p>{description}</p>}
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
