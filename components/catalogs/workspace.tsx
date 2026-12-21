'use client'
import { useState, type ReactNode } from 'react'
import { Workspace } from '@/components/auth/workspace'
import { Frame } from '@/components/platform/frame'
import { TaskLink } from '@/components/platform/form'
import { DirectoryList } from '@/components/directory/list'
import type { Scope } from '@/lib/auth/contracts'
import type { SessionPermissions } from '@/lib/permissions/contracts'
import { project, client } from '@/lib/catalogs/contracts'
import { catalogRoot, type CatalogPage } from './routes'
import { ClientEditor, ProjectEditor } from './forms'
import { VehicleCatalogs } from './vehicles'
import { Municipalities } from './municipalities'
import './screens.css'

const clientRows = client.array(),
  projectRows = project.array()

export function CatalogWorkspace({ initial, page }: { initial: Scope; page: CatalogPage }) {
  return (
    <Workspace
      initial={initial}
      renderContent={(logout, logoutFailed, permissions) => (
        <CatalogScreen {...{ initial, page, logout, logoutFailed, permissions }} />
      )}
    />
  )
}

export function CatalogScreen({
  initial,
  page,
  logout,
  logoutFailed,
  permissions,
}: {
  initial: Scope
  page: CatalogPage
  logout: () => void
  logoutFailed: boolean
  permissions?: SessionPermissions
}) {
  const [heading, setHeading] = useState('')
  const admin = permissions?.admin ?? initial.role === 'admin'
  const allows = (code: string) =>
    admin || !!permissions?.actions.some((g) => g.permission === code && g.scope === 'org')
  const clients = allows('client.manage'),
    projects = allows('project.manage')
  const company = initial.company_name ?? 'Empresa'
  const context = initial.context
  let title = 'Cadastros da empresa',
    description: string | undefined,
    content: ReactNode
  const back = page.area === 'home' ? '/workspace' : catalogRoot
  const allowed =
    page.area === 'home'
      ? clients || projects
      : page.area === 'clients'
        ? clients
        : page.area === 'projects'
          ? projects
          : admin
  if (!allowed) {
    title = 'Acesso indisponível'
    content = (
      <p className="platform-notice error" role="alert">
        Você não tem acesso a esta ação.
      </p>
    )
  } else if (page.area === 'home') {
    description = company + ' · Referências compartilhadas pelos módulos.'
    content = (
      <div className="platform-grid">
        <section className="platform-card">
          <h2>Clientes e projetos</h2>
          <div className="platform-links">
            {clients && (
              <TaskLink href={catalogRoot + '/clients/new'}>
                Novo cliente<small>Cadastre o cliente antes de criar um projeto externo.</small>
              </TaskLink>
            )}
            {projects && (
              <TaskLink href={catalogRoot + '/projects/new'}>
                Novo projeto<small>Use um cliente existente ou marque Projeto interno.</small>
              </TaskLink>
            )}
            {projects && (
              <TaskLink href={catalogRoot + '/projects'}>
                Consultar projetos
                <small>Diferencie os registros pelo cliente ou por Interno.</small>
              </TaskLink>
            )}
            {clients && <TaskLink href={catalogRoot + '/clients'}>Consultar clientes</TaskLink>}
          </div>
        </section>
        {admin && (
          <section className="platform-card">
            <h2>Frota e endereço</h2>
            <div className="platform-links">
              <TaskLink href={catalogRoot + '/vehicle-catalogs'}>
                Catálogos veiculares<small>Tipos de veículo e modalidades de propriedade</small>
              </TaskLink>
              <TaskLink href={catalogRoot + '/municipalities'}>
                Municípios<small>Consulta por nome e UF</small>
              </TaskLink>
            </div>
          </section>
        )}
      </div>
    )
  } else if (page.area === 'clients') {
    title =
      page.mode === 'list'
        ? 'Clientes'
        : page.mode === 'new'
          ? 'Cadastrar cliente'
          : 'Editar cliente'
    description = company + ' · Este cadastro vale apenas para a sua empresa.'
    content =
      page.mode === 'list' ? (
        <DirectoryList
          context={context}
          basePath={catalogRoot + '/clients'}
          area="clients"
          caption="Clientes cadastrados"
          columns={['Nome do cliente']}
          cells={(row) => [row.name]}
          schema={clientRows}
          createLabel="Novo cliente"
        />
      ) : (
        <ClientEditor onHeading={setHeading} context={context} id={page.id} />
      )
  } else if (page.area === 'projects') {
    title =
      page.mode === 'list'
        ? 'Projetos da empresa'
        : page.mode === 'new'
          ? 'Novo projeto'
          : 'Editar projeto'
    description = page.mode === 'list' ? company : 'Informe o código e o nome do projeto.'
    content =
      page.mode === 'list' ? (
        <DirectoryList
          context={context}
          basePath={catalogRoot + '/projects'}
          area="projects"
          caption="Projetos cadastrados"
          columns={['Código', 'Nome', 'Cliente']}
          cells={(row) => [row.code, row.label, row.client_name ?? 'Interno']}
          searchLabel="Buscar por código, nome ou cliente"
          schema={projectRows}
          createLabel="Novo projeto"
        />
      ) : (
        <ProjectEditor onHeading={setHeading} context={context} id={page.id} />
      )
  } else if (page.area === 'vehicle-catalogs') {
    title = 'Tipos e propriedade'
    description = 'Catálogos de ' + company + '.'
    content = <VehicleCatalogs onHeading={setHeading} context={context} />
  } else {
    title = 'Selecionar município'
    description = 'O catálogo do IBGE é compartilhado pelas unidades, veículos e trajetos.'
    content = <Municipalities onHeading={setHeading} context={context} />
  }
  return (
    <div className="catalog-workspace">
      <Frame
        task
        title={allowed && heading ? heading : title}
        description={allowed && heading ? undefined : description}
        back={back}
        logout={logout}
        logoutFailed={logoutFailed}
        tenant={{
          company,
          person: initial.employee_name ?? '',
          role: admin ? 'Administrador' : 'Colaborador',
          section: admin ? 'Administração da empresa' : 'Cadastros da empresa',
          navigation: null,
        }}
      >
        {content}
      </Frame>
    </div>
  )
}
