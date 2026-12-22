'use client'
import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronRight, CircleCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  capabilityCode,
  company as companySchema,
  modulesResult,
  modulesSnapshot,
  type Company,
  type ModulesSnapshot,
  type CapabilityCode,
  type ModuleIssueField,
  type PendingCategory,
} from '@/lib/platform/contracts'
import { Frame } from './frame'
import { Loading, usePlatformCommand, useRead } from './data'
import { companiesPath, errorMessage, PlatformError, request } from './request'
import { adminState } from './tasks'
import { moduleSelection, toggleModule, type ModuleEdits } from './module-selection'

interface TaskProps {
  company: Company
  context: string
  chrome: Omit<ComponentProps<typeof Frame>, 'title' | 'children'>
}
const featured: CapabilityCode[] = ['allocation', 'logistics']
const categories: Record<PendingCategory, string> = {
  request: 'Pedido em aberto',
  trip: 'Viagem em aberto',
  receipt: 'Recebimento em aberto',
  decision: 'Decisão financeira em aberto',
  settlement: 'Prestação de contas em aberto',
  revision: 'Revisão obrigatória em aberto',
}

export function ModuleTask(props: TaskProps) {
  const path = 'companies/' + props.company.id + '/modules'
  const read = useRead(props.context, path, modulesSnapshot)
  if (read.errorCode === 'AUTH_REQUIRED' || read.errorCode === 'ACTION_FORBIDDEN')
    return <ModuleAccessDenied chrome={props.chrome} code={read.errorCode} />
  if (!read.data || read.error)
    return (
      <Frame {...props.chrome} title="Módulos contratados" description={props.company.name}>
        <Loading error={read.error} retry={read.retry} />
      </Frame>
    )
  return <ModuleEditor {...props} initial={read.data} path={path} />
}

function ModuleAccessDenied({ chrome, code }: Pick<TaskProps, 'chrome'> & { code: string }) {
  const expired = code === 'AUTH_REQUIRED'
  return (
    <Frame {...chrome} title="Módulos contratados">
      <section className="platform-notice error" role="alert">
        <p>{new PlatformError(code).message}</p>
        <Button asChild variant="outline">
          <Link href={expired ? '/platform/login' : companiesPath}>
            {expired ? 'Entrar novamente' : 'Voltar às empresas'}
          </Link>
        </Button>
      </section>
    </Frame>
  )
}

function ModuleEditor({
  company: initialCompany,
  context,
  chrome,
  initial,
  path,
}: TaskProps & {
  initial: ModulesSnapshot
  path: string
}) {
  const [base, setBase] = useState(initial)
  const [company, setCompany] = useState(initialCompany)
  const [edits, setEdits] = useState<ModuleEdits>({})
  const [expanded, setExpanded] = useState(false)
  const [saved, setSaved] = useState(false)
  const [localBlock, setLocalBlock] = useState<CapabilityCode>()
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState('')
  const [refreshDenied, setRefreshDenied] = useState<string>()
  const [differences, setDifferences] = useState('')
  const command = usePlatformCommand(context, modulesResult)
  const selection = moduleSelection(base, edits)
  const { enabled, added, removed, missing } = selection
  const labels = new Map(base.capabilities.map((item) => [item.code, item.label]))
  const label = (code: CapabilityCode) => labels.get(code)!
  const list = (codes: CapabilityCode[]) => codes.map(label).join(', ')
  const changed = added.length > 0 || removed.length > 0
  const pendingDraft = changed || missing.length > 0
  const isStale =
    command.issue?.code === 'STALE_REVISION' || (!saved && base.revision !== company.revision)
  const pending = command.issue?.code === 'WORK_PENDING'
  const unverified = command.issue?.code === 'OBLIGATIONS_UNAVAILABLE'
  const blocked = !!localBlock || pending || command.issue?.code === 'DEPENDENCY_REQUIRED'
  const busy = command.busy || refreshing
  const hasLogistics = added.includes('logistics')
  const withAllocation = enabled.has('allocation')
  const onlyAllocation =
    added.includes('allocation') &&
    !hasLogistics &&
    !removed.length &&
    added.every((c) => ['finance', 'vehicle_registry', 'allocation'].includes(c))
  const shortcut = hasLogistics && withAllocation && !base.capability_codes.includes('allocation')
  const changeHeading = hasLogistics
    ? withAllocation
      ? 'Incluir Logística'
      : 'Ativar Logística'
    : onlyAllocation
      ? company.name
      : 'Módulos contratados'
  const firstIssue = command.issue?.fields[0]
  const affected = pending ? firstIssue?.path : capabilityCode.safeParse(firstIssue?.code).data
  const blockedCode = localBlock ?? affected ?? removed[0]
  const title = saved
    ? 'Módulos atualizados'
    : blocked
      ? blockedCode
        ? label(blockedCode) + ' em uso'
        : 'Desativação bloqueada'
      : changeHeading
  const description = blocked
    ? company.name + ' · Não foi possível desativar o módulo.'
    : hasLogistics
      ? company.name +
        (withAllocation
          ? ' · Confira os pré-requisitos antes de confirmar.'
          : ' · Ativação sem Rateio.')
      : onlyAllocation
        ? 'Selecione os módulos contratados para esta empresa.'
        : company.name + ' · ' + company.company_code
  const focus = useRef<HTMLButtonElement>(null)
  const returnTo = useRef<CapabilityCode | null>(null)
  const lastChoice = useRef<CapabilityCode>('allocation')
  const controls = useRef(new Map<CapabilityCode, HTMLInputElement>())
  const savedHeading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    if (busy) return
    if (saved) savedHeading.current?.focus()
    if (blocked || isStale || unverified) focus.current?.focus()
    else if (returnTo.current) {
      controls.current.get(returnTo.current)?.focus()
      returnTo.current = null
    }
  }, [busy, blocked, saved, isStale, unverified, pendingDraft, shortcut])

  function choose(code: CapabilityCode) {
    lastChoice.current = code
    const enable = !enabled.has(code)
    const next = toggleModule(base, edits, code, enable)
    const result = moduleSelection(base, next)
    command.reset()
    setEdits(next)
    setDifferences('')
    if (!enable && result.missing.some((edge) => base.capability_codes.includes(edge.path))) {
      setLocalBlock(code)
    }
  }
  function cancel() {
    returnTo.current =
      expanded || featured.includes(lastChoice.current) ? lastChoice.current : 'allocation'
    setEdits({})
    setDifferences('')
    setRefreshError('')
    setLocalBlock(undefined)
    command.reset()
  }
  async function reload() {
    setRefreshing(true)
    setRefreshError('')
    try {
      const [{ data }, { data: currentCompany }] = await Promise.all([
        request(context, path, modulesSnapshot),
        request(context, 'companies/' + company.id, companySchema),
      ])
      if (currentCompany.revision !== data.revision) {
        setRefreshError('A empresa mudou durante a consulta. Recarregue a configuração.')
        return
      }
      setCompany(currentCompany)
      returnTo.current = 'allocation'
      const addedElsewhere = data.capability_codes.filter((c) => !base.capability_codes.includes(c))
      const removedElsewhere = base.capability_codes.filter(
        (c) => !data.capability_codes.includes(c),
      )
      const summary = [
        addedElsewhere.length > 0 &&
          'Habilitados desde a sua leitura: ' + list(addedElsewhere) + '.',
        removedElsewhere.length > 0 &&
          'Retirados desde a sua leitura: ' + list(removedElsewhere) + '.',
      ]
        .filter(Boolean)
        .join(' ')
      setDifferences(
        summary ||
          'A configuração vigente foi recarregada. Os módulos contratados continuam iguais.',
      )
      // Reaplicar apenas diferenças explícitas. Um controle que voltou à situação original
      // não pode desfazer uma mudança concorrente da outra pessoa.
      setEdits(
        Object.fromEntries(
          Object.entries(edits).filter(
            ([code, value]) =>
              base.capability_codes.includes(code as CapabilityCode) !== value ||
              missing.some((edge) => edge.code === code),
          ),
        ),
      )
      setBase(data)
      command.reset()
    } catch (error) {
      if (
        error instanceof PlatformError &&
        ['AUTH_REQUIRED', 'ACTION_FORBIDDEN'].includes(error.code)
      )
        setRefreshDenied(error.code)
      else setRefreshError(errorMessage(error))
    } finally {
      setRefreshing(false)
    }
  }
  async function save() {
    const result = await command.send(
      path,
      { revision: base.revision, capability_codes: [...enabled].sort() },
      'PUT',
    )
    if (result) {
      setBase({ ...base, ...result })
      setEdits({})
      setSaved(true)
    }
  }
  function checkbox(code: CapabilityCode) {
    return (
      <label key={code} className="module-option">
        <input
          type="checkbox"
          ref={(node) => {
            if (node) controls.current.set(code, node)
            else controls.current.delete(code)
          }}
          checked={enabled.has(code)}
          onChange={() => choose(code)}
          disabled={busy || isStale}
        />
        <span aria-hidden="true" className="module-check">
          {enabled.has(code) && <CircleCheck size={22} />}
        </span>
        <span>{label(code)}</span>
      </label>
    )
  }
  function reason(field: ModuleIssueField) {
    if (field.code in categories)
      return categories[field.code as PendingCategory] + ' · ' + label(field.path)
    return label(field.path) + ' exige ' + label(field.code as CapabilityCode) + '.'
  }
  const errorFields = localBlock ? missing : (command.issue?.fields ?? [])
  const financeInUse =
    localBlock === 'finance' &&
    errorFields.some((edge) => edge.path === 'allocation') &&
    errorFields.some((edge) => edge.path === 'logistics')
  const currentPrerequisites = base.capability_codes.filter(
    (code) =>
      hasLogistics &&
      ['vehicle_registry', 'hr', 'employee_directory', 'finance', 'logistics_expenses'].includes(
        code,
      ) &&
      enabled.has(code),
  )
  const accessCode = refreshDenied ?? command.issue?.code
  if (accessCode === 'AUTH_REQUIRED' || accessCode === 'ACTION_FORBIDDEN')
    return <ModuleAccessDenied chrome={chrome} code={accessCode} />

  return (
    <Frame {...chrome} title={title} description={description}>
      {saved ? (
        <section className="platform-card">
          <h2 ref={savedHeading} tabIndex={-1}>
            Configuração salva
          </h2>
          <p role="status">
            {base.capability_codes.length
              ? list(base.capability_codes)
              : 'Nenhum módulo contratado.'}
          </p>
          <div className="platform-actions">
            <Button asChild>
              <Link href={companiesPath + '/' + company.id}>Voltar à empresa</Link>
            </Button>
          </div>
        </section>
      ) : blocked ? (
        <div className="platform-grid module-layout">
          <section className="platform-card">
            <h2>Desativação bloqueada</h2>
            <div className="platform-notice error" role="alert">
              <strong>{pending ? 'Há operações em aberto' : 'Há dependências ativas'}</strong>
              {financeInUse ? (
                <p>
                  Rateio e Logística dependem de Financeiro. Logística também exige Controle de
                  Gastos.
                </p>
              ) : errorFields.length ? (
                errorFields.map((field) => <p key={field.path + field.code}>{reason(field)}</p>)
              ) : (
                <p>{command.issue?.message}</p>
              )}
            </div>
            <p>
              {pending
                ? 'Conclua as pendências operacionais indicadas antes de solicitar a retirada.'
                : 'Para retirar esta opção, retire primeiro os módulos ou seções que dependem dela.'}
            </p>
            <div className="platform-actions">
              <Button ref={focus} onClick={cancel}>
                Manter configuração
              </Button>
            </div>
          </section>
          <aside className="platform-card">
            <h2>Configuração preservada</h2>
            <span className="platform-badge module-unchanged">Sem alterações</span>
            <p>
              A plataforma recebe o motivo do bloqueio sem abrir pedidos, prestações ou relatórios
              da empresa.
            </p>
          </aside>
        </div>
      ) : (
        <div className="platform-grid module-layout">
          <section className="platform-card module-editor" aria-busy={busy}>
            <h2>
              {onlyAllocation
                ? 'Módulos da empresa'
                : changed
                  ? 'Módulos selecionados'
                  : 'Ativação'}
            </h2>
            {onlyAllocation && (
              <dl className="platform-fields">
                <div>
                  <dt>Código de acesso · fixo</dt>
                  <dd>{company.company_code}</dd>
                </div>
                <div>
                  <dt>Configuração</dt>
                  <dd>{adminState(company)}</dd>
                </div>
              </dl>
            )}
            {featured.map(checkbox)}
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls="module-sections"
              className="module-expand"
              onClick={() => setExpanded(!expanded)}
            >
              Outros módulos e seções <ChevronDown size={18} aria-hidden="true" />
            </button>
            <div id="module-sections" className="module-others" hidden={!expanded}>
              {capabilityCode.options.filter((code) => !featured.includes(code)).map(checkbox)}
            </div>
            {hasLogistics && !missing.length && (
              <dl className="platform-fields">
                {(withAllocation
                  ? (['hr', 'finance', 'vehicle_registry'] as const)
                  : (['vehicle_registry', 'hr', 'finance'] as const)
                ).map((code) => (
                  <div key={code}>
                    <dt>{label(code)}</dt>
                    <dd>
                      {code === 'vehicle_registry'
                        ? base.capability_codes.includes(code)
                          ? 'Ativo'
                          : 'Incluído'
                        : label(code === 'hr' ? 'employee_directory' : 'logistics_expenses')}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {currentPrerequisites.length > 0 && (
              <p>
                <strong>Já ativos</strong> · {list(currentPrerequisites)}
              </p>
            )}
            {!changed && base.capability_codes.length > 0 && (
              <p>
                <strong>Em vigor</strong> · {list(base.capability_codes)}
              </p>
            )}
            {!changed && !base.capability_codes.length && (
              <div className="platform-notice">
                <strong>Escolha um módulo</strong>
                <p>Ao ativá-lo, confira também os pré-requisitos incluídos.</p>
              </div>
            )}
            {onlyAllocation && <p>O Rateio pode funcionar apenas com as fontes disponíveis.</p>}
            {changed &&
              !onlyAllocation &&
              (!hasLogistics || added.includes('maintenance')) &&
              added.length > 0 && (
                <p>
                  <strong>Incluir</strong> · {list(added)}
                </p>
              )}
            {removed.length > 0 && (
              <p>
                <strong>Retirar</strong> · {list(removed)}
              </p>
            )}
            {missing.length > 0 && (
              <div role="alert" className="platform-notice warning">
                {missing.map((field) => (
                  <p key={field.path + field.code}>{reason(field)}</p>
                ))}
              </div>
            )}
            {differences && (
              <p className="platform-notice" role="status">
                {differences} Confira a seleção antes de confirmar.
              </p>
            )}
            {(command.issue || isStale) && (
              <div role="alert" className="platform-notice error">
                <p>
                  {unverified
                    ? 'Não foi possível verificar as obrigações para esta retirada. Nada foi salvo. Sua seleção continua em rascunho.'
                    : (command.issue?.message ??
                      'A empresa mudou durante a consulta. Confira os dados atuais.')}
                </p>
                {unverified && <p>Configuração vigente · {list(base.capability_codes)}</p>}
                {(isStale || unverified) && (
                  <Button
                    ref={focus}
                    variant="outline"
                    disabled={busy}
                    onClick={() => void reload()}
                  >
                    Recarregar configuração
                  </Button>
                )}
                {refreshError && <p>{refreshError}</p>}
              </div>
            )}
            <div className="platform-actions">
              <Button
                disabled={busy || isStale || unverified || !changed || missing.length > 0}
                onClick={() => void save()}
              >
                Confirmar módulos
              </Button>
              {pendingDraft && !isStale && (
                <Button variant="outline" disabled={busy} onClick={cancel}>
                  Cancelar
                </Button>
              )}
            </div>
          </section>
          <ModuleContext
            hasLogistics={hasLogistics}
            onlyAllocation={onlyAllocation}
            withAllocation={withAllocation}
            active={base.capability_codes}
            shortcut={shortcut}
            disabled={busy || isStale}
            withoutAllocation={() => {
              returnTo.current = 'logistics'
              choose('allocation')
            }}
          />
        </div>
      )}
    </Frame>
  )
}
function ModuleContext({
  hasLogistics,
  onlyAllocation,
  withAllocation,
  active,
  shortcut,
  disabled,
  withoutAllocation,
}: {
  hasLogistics: boolean
  onlyAllocation: boolean
  withAllocation: boolean
  active: CapabilityCode[]
  shortcut: boolean
  disabled: boolean
  withoutAllocation: () => void
}) {
  if (hasLogistics && withAllocation)
    return (
      <aside className="platform-card">
        <h2>Ao confirmar</h2>
        <div className="platform-notice">
          <strong>Ativação conjunta</strong>
          <p>
            A configuração preserva as demais seções e não concede acesso operacional a contas
            individuais.
          </p>
        </div>
        {shortcut && (
          <button className="module-shortcut" disabled={disabled} onClick={withoutAllocation}>
            <span>
              <strong>Ativar sem Rateio</strong>
              <small>Conferir somente Logística e seus pré-requisitos.</small>
            </span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        )}
      </aside>
    )
  if (hasLogistics)
    return (
      <aside className="platform-card">
        <h2>Independência</h2>
        <p>
          A operação logística continua mesmo sem Rateio. Serviços e controles habilitados preservam
          seus dados.
        </p>
      </aside>
    )
  if (onlyAllocation)
    return (
      <aside className="platform-card">
        <h2>Dependências incluídas</h2>
        <strong>Rateio</strong>
        <dl className="platform-fields">
          <div>
            <dt>Registro Veicular</dt>
            <dd>{active.includes('vehicle_registry') ? 'Ativo' : 'Incluído'}</dd>
          </div>
          <div>
            <dt>Financeiro</dt>
            <dd>{active.includes('finance') ? 'Ativo' : 'Incluído'}</dd>
          </div>
        </dl>
        <p>Logística, Manutenção e Controle de Gastos são opcionais para o Rateio.</p>
      </aside>
    )
  return (
    <aside className="platform-card">
      <h2>Acesso da equipe</h2>
      <p>Depois da ativação, o Admin concede as ações por grupo e por escopo.</p>
    </aside>
  )
}
