'use client'
import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { Workspace } from '@/components/auth/workspace'
import { Frame } from '@/components/platform/frame'
import { useRead, Loading } from '@/components/platform/data'
import {
  workspaceAccess,
  canOpenWorkspace,
  directoryLinks,
} from '@/components/directory/navigation'
import { NavigationLinks } from '@/components/directory/navigation-links'
import { Button } from '@/components/ui/button'
import { SuccessNotice } from '@/components/ui/feedback'
import { listReturnHref } from '@/components/ui/list-navigation'
import type { Scope } from '@/lib/auth/contracts'
import type { SessionPermissions } from '@/lib/permissions/contracts'
import { vehicleScreenData } from '@/lib/fleet/contracts'
import { FleetList } from './list'
import { FleetForm } from './form'
import { VehicleDetails, VehicleHistoryPanel } from './detail'
import { FleetNotifications } from './notifications'
import { type FleetPage, fleetRoot } from './routes'
import './screens.css'

export function FleetWorkspace({ initial, page }: { initial: Scope; page: FleetPage }) {
  return (
    <Workspace
      initial={initial}
      renderContent={(logout, logoutFailed, permissions, live = initial) => (
        <FleetScreen {...{ initial: live, page, logout, logoutFailed, permissions }} />
      )}
    />
  )
}
export function FleetScreen({
  initial,
  page,
  logout,
  logoutFailed,
  permissions,
}: {
  initial: Scope
  page: FleetPage
  logout: () => void
  logoutFailed: boolean
  permissions?: SessionPermissions
}) {
  const access = workspaceAccess(permissions ?? { admin: false, lead: false, actions: [] })
  const { mode } = page
  const [saved, setSaved] = useState('')
  const section = mode === 'notifications' ? 'notifications' : 'vehicles'
  const path =
    mode === 'new' ? [section, 'new'] : 'id' in page ? [section, page.id, mode] : [section]
  const allowed = canOpenWorkspace(path, access)
  const context = initial.context
  const detail = useRead(
    context,
    allowed && !saved && 'id' in page && mode !== 'history'
      ? 'vehicles/' + page.id + (mode === 'edit' ? '?view=edit-v2' : '')
      : null,
    vehicleScreenData,
    true,
  )
  let title = 'Registro veicular',
    description: string | undefined,
    content: ReactNode
  if (!allowed) {
    title = 'Acesso indisponível'
    content = <p role="alert">Você não tem acesso a esta ação.</p>
  } else if (saved) {
    title = mode === 'new' ? 'Veículo cadastrado' : 'Cadastro atualizado'
    content = (
      <>
        <SuccessNotice>
          {mode === 'new' ? 'Cadastro salvo.' : 'Histórico preservado.'}
        </SuccessNotice>
        <div className="platform-actions">
          {!access.fleet_read && mode === 'new' && (
            <Button variant="outline" asChild>
              <Link href={fleetRoot + '/' + saved + '/edit'}>Corrigir cadastro</Link>
            </Button>
          )}
          <Button asChild>
            <Link
              href={
                access.fleet_read
                  ? listReturnHref(mode === 'new' ? fleetRoot : fleetRoot + '/' + saved)
                  : '/workspace'
              }
            >
              {access.fleet_read
                ? mode === 'new'
                  ? 'Voltar à frota'
                  : 'Voltar à ficha'
                : 'Concluir'}
            </Link>
          </Button>
        </div>
      </>
    )
  } else if (mode === 'notifications') {
    title = 'Notificações'
    content = (
      <FleetNotifications
        context={context}
        read={access.fleet_read}
        combined={access.request_read || access.protocol_read}
      />
    )
  } else if (mode === 'list') {
    description = 'Frota da empresa, documentos e histórico por unidade.'
    content = <FleetList context={context} write={access.fleet_write} />
  } else if (mode === 'history') {
    title = 'Histórico de vínculos'
    content = <VehicleHistoryPanel context={context} id={page.id} />
  } else if (mode === 'new' || mode === 'edit') {
    title = mode === 'new' ? 'Cadastrar veículo' : 'Editar veículo'
    description =
      mode === 'new' ? 'Informe os dados cadastrais e os vínculos do veículo.' : detail.data?.plate
    content =
      mode === 'edit' && !detail.data ? (
        <Loading error={detail.error} retry={detail.retry} />
      ) : (
        <FleetForm
          context={context}
          initial={detail.data}
          read={access.fleet_read}
          onSaved={setSaved}
        />
      )
  } else {
    title = detail.data?.plate ?? 'Ficha do veículo'
    description =
      detail.data &&
      [detail.data.unit_name, [detail.data.make, detail.data.model].filter(Boolean).join(' ')]
        .filter(Boolean)
        .join(' · ')
    content = detail.data ? (
      <VehicleDetails
        context={context}
        v={detail.data}
        write={access.fleet_write}
        reload={detail.retry}
      />
    ) : (
      <Loading error={detail.error} retry={detail.retry} />
    )
  }
  return (
    <Frame
      {...{ title, description, logout, logoutFailed }}
      tenant={{
        notifications: access.notifications,
        company: initial.company_name ?? 'Empresa',
        person: initial.employee_name ?? '',
        role: access.lead ? 'Gestor Geral' : access.admin ? 'Administrador' : 'Colaborador',
        section: mode === 'notifications' ? 'Avisos' : 'Registro veicular',
        navigation: (
          <NavigationLinks
            active={section}
            links={directoryLinks(access, access.clients || access.projects)}
          />
        ),
      }}
    >
      {content}
    </Frame>
  )
}
