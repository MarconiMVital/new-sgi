'use client'
import { useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import Link from 'next/link'
import { Workspace } from '@/components/auth/workspace'
import { NavigationLinks } from '@/components/directory/navigation-links'
import {
  canOpenWorkspace,
  directoryLinks,
  workspaceAccess,
} from '@/components/directory/navigation'
import { Frame } from '@/components/platform/frame'
import { Loading, useRead } from '@/components/platform/data'
import { Button } from '@/components/ui/button'
import { SuccessNotice } from '@/components/ui/feedback'
import type { Scope } from '@/lib/auth/contracts'
import type { SessionPermissions } from '@/lib/permissions/contracts'
import { requestDetail, type RequestResult } from '@/lib/requests/contracts'
import { RequestDetails } from './detail'
import { RequestsList } from './list'
import { financeLabels, reference, stepNames } from './model'
import { requestsRoot, type RequestPage } from './routes'
import { RequestWizard } from './wizard'
import './screens.css'

export function RequestWorkspace({ initial, page }: { initial: Scope; page: RequestPage }) {
  return (
    <Workspace
      initial={initial}
      renderContent={(logout, logoutFailed, permissions, live) => (
        <RequestScreen initial={live} {...{ page, logout, logoutFailed, permissions }} />
      )}
    />
  )
}
export function RequestScreen({
  initial,
  page,
  permissions,
  logout,
  logoutFailed,
}: {
  initial: Scope
  page: RequestPage
  permissions?: SessionPermissions
  logout: () => void
  logoutFailed: boolean
}) {
  const access = workspaceAccess(permissions ?? { admin: false, lead: false, actions: [] })
  const [step, setStep] = useState(0),
    [saved, setSaved] = useState<RequestResult>()
  const heading = useRef<HTMLHeadingElement>(null)
  const context = initial.context
  const queue = page.mode === 'queue'
  const self =
    permissions?.actions.some((g) => g.permission === 'request.read' && g.scope === 'self') ?? false
  const path =
    'id' in page
      ? ['requests', page.id, ...(page.mode === 'correct' ? ['correct'] : [])]
      : page.mode === 'list'
        ? ['requests']
        : ['requests', page.mode]
  const allowed = canOpenWorkspace(path, access)
  const record = useRead(
    context,
    allowed && 'id' in page && !saved ? 'requests/' + page.id : null,
    requestDetail,
    true,
  )
  const wizard = page.mode === 'new' || page.mode === 'correct'
  const direct = page.mode === 'new' && access.request_direct
  let title: string,
    section = 'Logística',
    description: string | undefined,
    content: ReactNode
  function advance(next: number) {
    flushSync(() => setStep(next))
    heading.current?.focus()
  }
  function complete(result: RequestResult) {
    flushSync(() => setSaved(result))
    heading.current?.focus()
  }
  if (!allowed) {
    title = 'Acesso indisponível'
    content = <p role="alert">Você não tem acesso a esta solicitação.</p>
  } else if (saved) {
    const reviewing = page.mode === 'detail'
    title =
      saved.state === 'approved'
        ? 'Logística aprovada'
        : saved.state === 'rejected'
          ? 'Solicitação reprovada'
          : saved.state === 'returned'
            ? 'Solicitação devolvida'
            : page.mode === 'correct'
              ? 'Pedido reenviado'
              : 'Solicitação enviada'
    description =
      page.mode === 'correct'
        ? reference(saved.id) + ' retornou à fila da matriz.'
        : 'Solicitação ' + reference(saved.id)
    const message = direct
      ? 'Criado pelo Gestor Geral · ' + initial.employee_name
      : saved.state === 'returned'
        ? 'O solicitante recebe e-mail e aviso no aplicativo para corrigir o pedido.'
        : saved.state === 'rejected'
          ? 'O solicitante recebe a decisão por e-mail. O pedido foi encerrado e não pode ser reenviado.'
          : saved.state === 'approved'
            ? 'Decisão operacional registrada.'
            : page.mode === 'correct'
              ? 'Histórico preservado.'
              : 'Pedido encaminhado à matriz.'
    content = (
      <>
        <SuccessNotice>{message}</SuccessNotice>
        {saved.state === 'approved' && access.request_read && (
          <ApprovalSummary context={context} id={saved.id} />
        )}
        <div className="platform-actions">
          <Button asChild>
            <Link
              href={access.request_read ? requestsRoot + (reviewing ? '/queue' : '') : '/workspace'}
            >
              {reviewing
                ? 'Voltar à fila'
                : access.request_read
                  ? 'Voltar aos pedidos'
                  : 'Concluir'}
            </Link>
          </Button>
        </div>
      </>
    )
  } else if ('id' in page && !record.data) {
    title = page.mode === 'correct' ? 'Corrigir solicitação' : 'Solicitação'
    content = <Loading error={record.error} retry={record.retry} />
  } else if (page.mode === 'correct' && !record.data?.can_correct) {
    title = 'Correção indisponível'
    content = <p role="alert">Esta revisão não está disponível para correção.</p>
  } else if (wizard) {
    section =
      (page.mode === 'correct' ? 'Correção' : direct ? 'Criação direta' : 'Pessoas') +
      ' / Etapa ' +
      (step + 1) +
      ' de 4'
    title =
      page.mode === 'correct' && (step === 0 || step === 3)
        ? 'Corrigir ' + reference(page.id)
        : stepNames[step]!
    description = [
      'Informe o trajeto e os projetos que receberão esta logística.',
      'Identifique quem vai viajar e o veículo necessário para o serviço.',
      'Informe o que a equipe precisa durante a viagem.',
      'Confira os dados antes de concluir.',
    ][step]
    if (page.mode === 'correct' && step === 0)
      description = 'A matriz devolveu a solicitação para correção.'
    content = (
      <RequestWizard
        unitName={initial.unit_name}
        context={context}
        initial={record.data}
        direct={direct}
        step={step}
        onStep={advance}
        onSaved={complete}
      />
    )
  } else if (page.mode === 'detail' && record.data) {
    title = reference(record.data.id)
    description = record.data.origin_label + ' → ' + record.data.destination_label
    content = (
      <RequestDetails
        d={record.data}
        context={context}
        review={access.request_review}
        onSaved={complete}
      />
    )
  } else {
    title = queue
      ? 'Revisão logística'
      : !access.request_org
        ? 'Minhas solicitações'
        : 'Solicitações'
    description = queue
      ? 'Avalie as solicitações de logística da empresa.'
      : access.request_org
        ? 'Pedidos de logística da empresa.'
        : 'Pedidos de logística criados por você.'
    content = (
      <RequestsList
        context={context}
        queue={queue}
        org={access.request_org}
        self={self}
        create={access.request_create}
      />
    )
  }
  return (
    <Frame
      title={title}
      headingRef={heading}
      description={description}
      logout={logout}
      logoutFailed={logoutFailed}
      tenant={{
        section,
        role: permissions?.lead
          ? 'Gestor Geral'
          : access.admin
            ? 'Administrador'
            : access.request_org
              ? 'Gerência local'
              : 'Solicitante',
        person: initial.employee_name ?? '',
        company: initial.company_name ?? 'Empresa',
        notifications: access.notifications,
        navigation: (
          <NavigationLinks
            active={queue ? 'queue' : 'requests'}
            links={directoryLinks(access, access.clients || access.projects)}
          />
        ),
      }}
    >
      {content}
    </Frame>
  )
}

function ApprovalSummary({ context, id }: { context: string; id: string }) {
  const receipt = useRead(context, 'requests/' + id, requestDetail, true)
  if (!receipt.data) return <Loading error={receipt.error} retry={receipt.retry} />
  return (
    <section className="platform-card request-details">
      <h2>Resumo da decisão</h2>
      <dl className="platform-fields">
        <div>
          <dt>Logística</dt>
          <dd>Aprovada</dd>
        </div>
        <div>
          <dt>Verba</dt>
          <dd>{financeLabels[receipt.data.finance_state]}</dd>
        </div>
      </dl>
      <Button asChild variant="outline">
        <Link href={requestsRoot + '/' + id}>Ver solicitação</Link>
      </Button>
    </section>
  )
}
