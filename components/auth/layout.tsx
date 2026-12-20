import Image from 'next/image'
import type { ReactNode, Ref } from 'react'
import Link from 'next/link'

export function Brand() {
  return (
    <span className="auth-brand">
      <span aria-hidden="true">
        <Image src="/auth/layers.svg" width={22} height={22} alt="" />
      </span>
      SGI
    </span>
  )
}
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-shell">
      <aside className="auth-editorial" aria-label="Sistema de Gestão Integrada">
        <div className="auth-photograph" />
        <div className="auth-caption">
          <span>SISTEMA DE GESTÃO INTEGRADA</span>
          <strong>Operações integradas</strong>
          <p>Frotas, logística e gestão empresarial</p>
        </div>
      </aside>
      <section className="auth-content">
        <Brand />
        {children}
      </section>
    </main>
  )
}
export function AccessLayout({
  label,
  heading,
  headingRef,
  description,
  children,
  aside,
  trail,
  className,
  back = '/login',
}: {
  label: string
  heading: string
  headingRef?: Ref<HTMLHeadingElement>
  description: string
  children: ReactNode
  aside?: ReactNode
  back?: string
  trail?: ReactNode
  className?: string
}) {
  return (
    <main className={className ? 'access-shell ' + className : 'access-shell'}>
      <header>
        <div>
          <Link href={back} aria-label="Voltar ao login" className="access-back">
            <Image src="/auth/arrow-left.svg" width={22} height={22} alt="" />
          </Link>
          <Brand />
          <span className="access-label">{label}</span>
          {trail && <span className="access-context">{trail}</span>}
        </div>
      </header>
      <div className="access-body">
        <div className="access-heading">
          <p className="auth-kicker">{label}</p>
          <h1 tabIndex={-1} ref={headingRef}>
            {heading}
          </h1>
          <p>{description}</p>
        </div>
        <div className="access-grid">
          <section className="access-card">{children}</section>
          {aside && <aside className="access-card">{aside}</aside>}
        </div>
      </div>
    </main>
  )
}
