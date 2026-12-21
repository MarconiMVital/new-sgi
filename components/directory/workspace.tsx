'use client'
import { useEffect, useId, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { NavigationLinks } from './navigation-links'
import { Button } from '@/components/ui/button'
import { listReturnHref } from '@/components/ui/list-navigation'
import { Workspace } from '@/components/auth/workspace'
import { AccessLayout } from '@/components/auth/layout'
import { Frame } from '@/components/platform/frame'
import { TaskLink } from '@/components/platform/form'
import { Loading, useRead } from '@/components/platform/data'
import {
  directoryAccess,
  employeeDetail,
  unit,
  type DirectoryAccess,
  type Unit,
  type Employee,
} from '@/lib/directory/contracts'
import type { Scope } from '@/lib/auth/contracts'
import { EffectivePermissions } from '@/components/permissions/workspace'
import type { SessionPermissions } from '@/lib/permissions/contracts'
import { directoryLinks, workspaceAccess } from './navigation'
import type { DirectoryPage } from './page'
import { accountLabels, EmployeeForm, kindLabel, UnitForm, type Saved } from './forms'
import { DepartmentList, DepartmentForm } from './departments'
import { EmployeeList, UnitList, returnToList } from './list'

interface ScreenProps {
  permissions?: SessionPermissions
  initial: Scope
  page: DirectoryPage
  logout: () => void
  logoutFailed: boolean
}
export function DirectoryWorkspace({ initial, page }: { initial: Scope; page: DirectoryPage }) {
  return (
    <Workspace
      initial={initial}
      renderContent={(logout, logoutFailed, permissions, live = initial) => (
        <DirectoryScreen
          initial={live}
          permissions={permissions}
          page={page}
          logout={logout}
          logoutFailed={logoutFailed}
        />
      )}
    />
  )
}
export function DirectoryScreen({ initial, page, logout, logoutFailed, permissions }: ScreenProps) {
  const access = useRead(initial.context, 'directory/access', directoryAccess, true)
  const retry = access.retry
  useEffect(() => {
    function refresh() {
      if (!document.hidden) retry()
    }
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [retry])
  if (!access.data)
    return (
      <main className="p-6">
        <Loading error={access.error} retry={retry} />
      </main>
    )
  const a = access.data
  if (
    page.area === 'home' &&
    !a.admin &&
    !a.employee_read &&
    !a.employee_write &&
    !permissions?.actions.length &&
    !permissions?.lead
  ) {
    return (
      <AccessLayout
        label={initial.company_name ?? 'Acesso'}
        heading="Minha área"
        description={initial.employee_name ?? 'Acesso à empresa'}
      >
        <h2>Sessão ativa</h2>
        <div className="auth-actions">
          <Button onClick={logout}>Sair</Button>
        </div>
        {logoutFailed && (
          <p className="auth-error" role="alert">
            Não foi possível sair. Tente novamente.
          </p>
        )}
      </AccessLayout>
    )
  }
  return (
    <AuthorizedDirectory
      key={[initial.context, page.area, page.mode, page.id].join('/')}
      initial={initial}
      page={page}
      access={a}
      permissions={permissions}
      logout={logout}
      logoutFailed={logoutFailed}
    />
  )
}
function Properties({ values }: { values: [string, string, string?][] }) {
  const prefix = useId()
  return (
    <div className="platform-fields">
      {values.map(([label, value, note], index) => (
        <div key={label} className="directory-property">
          <label htmlFor={prefix + index}>
            <span>{label}</span>
          </label>
          <input
            id={prefix + index}
            readOnly
            value={value}
            aria-describedby={note ? prefix + index + '-note' : undefined}
          />
          {note && <p id={prefix + index + '-note'}>{note}</p>}
        </div>
      ))}
    </div>
  )
}
function UnitDetail({ item, company }: { item: Unit; company: string }) {
  return (
    <>
      <section className="platform-card">
        <h2>Identificação</h2>
        <Properties
          values={[
            ['Nome', item.name],
            ['Tipo', kindLabel(item.kind)],
            ['Empresa', company],
            ['Município / UF', item.city ? item.city.name + ' / ' + item.city.uf : 'Não informado'],
          ]}
        />
      </section>
      <div className="platform-actions">
        {item.kind === 'branch' && (
          <Button asChild>
            <Link href={listReturnHref('/workspace/units/' + item.id + '/edit')}>
              Editar filial
            </Link>
          </Button>
        )}
        <Button variant="outline" asChild>
          <Link href={returnToList('units', item.id)}>Ver unidades</Link>
        </Button>
      </div>
    </>
  )
}
function EmployeeDetail({ item, write }: { item: Employee; write: boolean }) {
  return (
    <>
      <section className="platform-card">
        <h2>Dados do colaborador</h2>
        <Properties
          values={[
            ['Nome completo', item.full_name],
            ['Unidade', item.unit_name],
            [
              'Setor',
              item.department_name ?? 'Não informado',
              item.department_active === false ? 'Inativo · vínculo histórico' : undefined,
            ],
            ['Acesso ao SGI', accountLabels[item.account_state]],
            ['E-mail corporativo', item.corporate_email ?? 'Não informado'],
          ]}
        />
      </section>
      <div className="platform-actions">
        {write && (
          <Button asChild>
            <Link href={listReturnHref('/workspace/employees/' + item.id + '/edit')}>
              Editar colaborador
            </Link>
          </Button>
        )}
        <Button variant="outline" asChild>
          <Link href={returnToList('employees', item.id)}>Voltar à lista</Link>
        </Button>
      </div>
    </>
  )
}
function AuthorizedDirectory({
  initial,
  page,
  access,
  permissions,
  logout,
  logoutFailed,
}: ScreenProps & { access: DirectoryAccess }) {
  const { area, mode, id } = page
  const { admin } = access
  const read = admin || access.employee_read
  const write = admin || access.employee_write
  const [saved, setSaved] = useState<Saved>()
  const [ownEntry, setOwnEntry] = useState<Employee>()
  const unitItem = useRead(
    initial.context,
    area === 'units' && admin && id ? 'units/' + id : null,
    unit,
    true,
  )
  const person = useRead(
    initial.context,
    area === 'employees' && read && id ? 'employees/' + id + '?view=employment' : null,
    employeeDetail,
    true,
  )
  const company = initial.company_name ?? 'Empresa'
  const href = listReturnHref('/workspace/' + area, id)
  let title = '',
    description: string | undefined,
    content: ReactNode
  const managesCatalogs = permissions?.actions.some(
    ({ permission, scope }) =>
      scope === 'org' && (permission === 'client.manage' || permission === 'project.manage'),
  )
  const menu = directoryLinks(
    { ...(permissions && workspaceAccess(permissions)), ...access },
    managesCatalogs,
  )
  const denied =
    area !== 'home' &&
    (area === 'employees' ? (mode === 'new' || mode === 'edit' ? !write : !read) : !admin)
  if (denied) {
    title = 'Acesso indisponível'
    content = <p role="alert">Você não tem acesso a esta ação.</p>
  } else if (area === 'home') {
    title = admin
      ? 'Administração da empresa'
      : access.employee_read || access.employee_write
        ? 'Painel de RH'
        : 'Minha área'
    description = company
    content = (
      <div className="platform-form">
        {menu.length > 1 && (
          <section className="platform-card">
            <h2>
              {admin
                ? 'Bloco do Admin'
                : managesCatalogs
                  ? 'Cadastros'
                  : access.employee_read || access.employee_write
                    ? 'Cadastro de colaboradores'
                    : 'Acessos'}
            </h2>
            <div className="platform-links">
              {menu.slice(1).map((link) => (
                <TaskLink key={link.path} href={link.path}>
                  {link.label}
                </TaskLink>
              ))}
            </div>
          </section>
        )}
        {permissions && <EffectivePermissions permissions={permissions} />}
      </div>
    )
  } else if (saved) {
    title =
      area === 'units'
        ? 'Unidade salva'
        : area === 'departments'
          ? 'Setor cadastrado'
          : mode === 'new' && !ownEntry
            ? 'Colaborador cadastrado'
            : 'Cadastro atualizado'
    description =
      area === 'units'
        ? 'Cadastro atualizado.'
        : [saved.name, saved.detail].filter(Boolean).join(' · ')
    const actions = (
      <div className="platform-actions">
        {saved.vacated && (
          <p role="status" className="platform-notice">
            A função de Gestor Geral ficou sem titular.
          </p>
        )}
        {area === 'employees' && admin && saved.submitted?.account_state === 'none' && (
          <Button asChild>
            <Link href={'/workspace/accounts/new/' + saved.submitted.id}>
              Criar conta de acesso
            </Link>
          </Button>
        )}
        {area === 'employees' && !read && write && saved.submitted && (
          <Button
            onClick={() => {
              setOwnEntry(saved.submitted)
              setSaved(undefined)
            }}
          >
            Corrigir cadastro
          </Button>
        )}
        <Button asChild variant={area === 'employees' && admin ? 'outline' : 'default'}>
          <Link href={area === 'employees' && !read ? '/workspace' : href}>
            {area === 'units'
              ? 'Ver unidades'
              : area === 'departments'
                ? 'Ver setores'
                : admin && mode === 'new'
                  ? 'Concluir sem conta'
                  : read
                    ? 'Ver colaboradores'
                    : 'Concluir'}
          </Link>
        </Button>
      </div>
    )
    if (area === 'employees' && admin && saved.submitted)
      content = (
        <div className="platform-grid">
          <section className="platform-card">
            <h2>Vínculo com a empresa</h2>
            <p>
              <span className="platform-badge">{accountLabels[saved.submitted.account_state]}</span>
            </p>
            <dl className="platform-fields">
              <div>
                <dt>Setor</dt>
                <dd>
                  {saved.submitted.department_name}
                  {saved.submitted.department_active === false && ' · Inativo · vínculo histórico'}
                </dd>
              </div>
              <div>
                <dt>Unidade</dt>
                <dd>{saved.submitted.unit_name}</dd>
              </div>
            </dl>
            {actions}
          </section>
          <aside className="platform-card">
            <h2>Acesso ao sistema</h2>
            <p>O cadastro não gera um convite automático ou permissões no SGI.</p>
          </aside>
        </div>
      )
    else
      content = (
        <>
          {area === 'departments' && <p className="platform-notice ok">{saved.name}</p>}
          <span role="status" className="sr-only">
            {title}
          </span>
          {area === 'employees' && (
            <div className="platform-notice ok">
              <strong>Cadastro disponível</strong>
              <p>O colaborador pode ser incluído em uma logística mesmo sem conta.</p>
            </div>
          )}
          {actions}
        </>
      )
  } else if (area === 'units') {
    if (mode === 'list') {
      title = 'Unidades'
      description = 'Matriz e filiais pertencem à mesma empresa.'
      content = <UnitList context={initial.context} company={company} />
    } else {
      title =
        mode === 'new'
          ? 'Adicionar filial'
          : mode === 'edit'
            ? 'Editar filial'
            : (unitItem.data?.name ?? 'Unidade')
      description = 'Dados da unidade'
      if (id && !unitItem.data) content = <Loading error={unitItem.error} retry={unitItem.retry} />
      else if (mode === 'detail' && unitItem.data)
        content = <UnitDetail item={unitItem.data} company={company} />
      else if (mode === 'edit' && unitItem.data?.kind !== 'branch')
        content = <p role="alert">Apenas filiais podem ser editadas nesta tela.</p>
      else
        content = (
          <UnitForm
            context={initial.context}
            company={company}
            item={unitItem.data}
            onSaved={setSaved}
          />
        )
    }
  } else if (area === 'departments') {
    if (mode === 'list') {
      title = 'Setores'
      description = 'Consulte os setores da empresa e gerencie as opções para novos vínculos.'
      content = <DepartmentList context={initial.context} />
    } else {
      title = 'Novo setor'
      description = company
      content = <DepartmentForm context={initial.context} onSaved={setSaved} />
    }
  } else if (area === 'employees') {
    if (mode === 'list') {
      title = 'Cadastro de colaboradores'
      description = 'Cadastre pessoas com ou sem acesso. Somente o Admin cria contas na empresa.'
      content = <EmployeeList context={initial.context} write={write} admin={admin} />
    } else {
      title =
        mode === 'new'
          ? admin
            ? 'Novo colaborador'
            : 'Cadastrar colaborador'
          : mode === 'edit'
            ? 'Editar colaborador'
            : (person.data?.full_name ?? 'Colaborador')
      description =
        admin && mode === 'new'
          ? company + ' · Cadastro disponível ao Admin, com ou sem RH.'
          : 'Cadastro interno · ' + company
      if (ownEntry) title = 'Editar colaborador'
      if (mode === 'edit' && !read && !ownEntry)
        content = (
          <p role="status">
            A edição exige a revisão recebida ao salvar. Para corrigir os dados que você informou,
            selecione “Corrigir cadastro” na confirmação do cadastro.
          </p>
        )
      else if (id && !person.data) content = <Loading error={person.error} retry={person.retry} />
      else if (mode === 'detail' && person.data)
        content = <EmployeeDetail item={person.data} write={write} />
      else
        content = (
          <EmployeeForm
            context={initial.context}
            admin={admin}
            canRead={read}
            item={ownEntry ?? person.data}
            onSaved={setSaved}
          />
        )
    }
  }
  const task = admin && area === 'employees' && (mode === 'new' || mode === 'edit')
  return (
    <Frame
      title={title}
      description={description}
      task={task}
      back={href}
      logout={logout}
      logoutFailed={logoutFailed}
      tenant={{
        notifications: !!permissions && workspaceAccess(permissions).notifications,
        company,
        person: initial.employee_name ?? '',
        role: admin
          ? 'Administrador'
          : access.employee_read || access.employee_write
            ? 'RH'
            : 'Colaborador',
        section: admin
          ? task
            ? 'Administração da empresa'
            : 'Administração'
          : access.employee_read || access.employee_write
            ? 'RH'
            : 'Minha área',
        navigation: <NavigationLinks links={menu} active={area} />,
      }}
    >
      {content}
    </Frame>
  )
}
