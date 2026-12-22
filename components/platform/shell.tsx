'use client'
import { useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { company, setupStatus, type Company } from '@/lib/platform/contracts'
import { ModuleTask } from './modules'
import { Frame } from './frame'
import { AdminForm, CompanyForm, TaskLink } from './form'
import { CompanyList } from './list'
import { Loading, useRead } from './data'
import { ChangeStatus, SetupStatus, UsagePanel } from './tasks'
import { companiesPath } from './request'
export type CompanyView =
  | 'list'
  | 'new'
  | 'detail'
  | 'modules'
  | 'initial-administrator'
  | 'storage-usage'
  | 'suspend'
  | 'reactivate'

export function CompaniesScreen({
  view,
  id,
  context,
  logout,
  logoutFailed,
}: {
  view: CompanyView
  id?: string
  context: string
  logout: () => void
  logoutFailed: boolean
}) {
  const tracking = view === 'initial-administrator'
  const detail = useRead(context, id && !tracking ? 'companies/' + id : null, company)
  const setup = useRead(
    context,
    id && tracking ? 'companies/' + id + '/initial-administrator/status' : null,
    setupStatus,
  )
  const read = tracking ? setup : detail
  const [result, setResult] = useState<Company>()
  const [refreshing, setRefreshing] = useState(false)
  const task = view === 'initial-administrator' || view === 'storage-usage' || view === 'modules'
  const chrome = { task, back: id ? companiesPath + '/' + id : companiesPath, logout, logoutFailed }
  if (view === 'list')
    return (
      <Frame
        {...chrome}
        title="Empresas"
        description="Gerencie cada empresa pelo nome, CNPJ e situação de uso."
      >
        <CompanyList context={context} />
      </Frame>
    )
  if (result && !task) {
    const title =
      view === 'suspend'
        ? 'Empresa suspensa'
        : view === 'reactivate'
          ? 'Empresa reativada'
          : 'Empresa salva'
    return (
      <Frame
        {...chrome}
        title={title}
        description={
          view === 'suspend'
            ? result.name + ' · acesso interno bloqueado.'
            : view === 'reactivate'
              ? 'Dados, históricos e permissões preservados.'
              : view === 'new'
                ? 'Código, nome e CNPJ cadastrados. Complete o primeiro acesso da empresa.'
                : 'Dados cadastrais atualizados. O código de acesso foi preservado.'
        }
      >
        {view === 'suspend' && (
          <div className="platform-notice">
            <strong>Sessões encerradas</strong>
            <p>A reativação exige novo login dos usuários.</p>
          </div>
        )}
        {view === 'new' && (
          <div className="platform-links">
            <TaskLink href={companiesPath + '/' + result.id + '/modules'}>
              Configurar a empresa
            </TaskLink>
            <TaskLink href={companiesPath + '/' + result.id + '/initial-administrator'}>
              Configurar primeiro acesso
            </TaskLink>
          </div>
        )}
        <div className="platform-actions">
          {view === 'suspend' && (
            <Button asChild>
              <Link href={companiesPath + '/' + result.id + '/reactivate'}>Reativar empresa</Link>
            </Button>
          )}
          {(view === 'detail' || view === 'new') && (
            <Button asChild>
              <Link
                href={companiesPath + '/' + result.id}
                onClick={() => {
                  if (view === 'detail') {
                    setResult(undefined)
                    read.retry()
                  }
                }}
              >
                Voltar à empresa
              </Link>
            </Button>
          )}
          {view !== 'suspend' && (
            <Button asChild variant={view === 'reactivate' ? 'default' : 'outline'}>
              <Link href={companiesPath}>Voltar às empresas</Link>
            </Button>
          )}
        </div>
      </Frame>
    )
  }
  const item = read.data
  if (view === 'modules') {
    if (!item || read.error)
      return (
        <Frame {...chrome} title="Módulos contratados">
          <Loading error={read.error} retry={read.retry} />
        </Frame>
      )
    return <ModuleTask company={item} context={context} chrome={chrome} />
  }
  const title =
    view === 'new'
      ? 'Cadastrar empresa'
      : view === 'storage-usage'
        ? 'Consumo de arquivos'
        : view === 'initial-administrator'
          ? item?.provisioning_state === 'complete'
            ? 'Configuração concluída'
            : 'Configurar primeiro acesso'
          : view === 'detail'
            ? (item?.name ?? 'Empresa')
            : (view === 'suspend' ? 'Suspender ' : 'Reativar ') + (item?.name ?? 'empresa') + '?'
  const description =
    task && item
      ? item.name + ' · ' + item.company_code
      : view === 'new' || view === 'detail'
        ? 'O código da empresa será usado no login e não poderá ser alterado.'
        : view === 'suspend'
          ? 'Todas as sessões internas desta empresa serão encerradas imediatamente.'
          : view === 'reactivate'
            ? 'As contas autorizadas poderão iniciar novas sessões.'
            : undefined
  function setupSaved() {
    setRefreshing(true)
    read.retry()
  }
  return (
    <Frame {...chrome} title={title} description={description}>
      {view === 'new' ? (
        <CompanyForm context={context} onSaved={setResult} />
      ) : !item || read.error ? (
        <Loading error={read.error} retry={read.retry} />
      ) : view === 'detail' ? (
        <CompanyForm context={context} item={item} onSaved={setResult} />
      ) : view === 'initial-administrator' ? (
        item.provisioning_state === 'new' && item.status === 'active' ? (
          refreshing ? (
            <p role="status">Atualizando configuração…</p>
          ) : (
            <AdminForm item={item} context={context} onSaved={setupSaved} />
          )
        ) : (
          setup.data && (
            <SetupStatus
              context={context}
              item={setup.data}
              onUpdate={setupSaved}
              refresh={setup.retry}
            />
          )
        )
      ) : view === 'storage-usage' ? (
        <UsagePanel context={context} item={item} />
      ) : (
        <ChangeStatus
          context={context}
          item={item}
          suspend={view === 'suspend'}
          onSaved={setResult}
        />
      )}
    </Frame>
  )
}
