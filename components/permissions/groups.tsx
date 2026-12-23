'use client'
import { useEffect, useRef, useState, type ReactNode, type FormEvent } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { listReturnHref, useListFocus, useListNavigation } from '@/components/ui/list-navigation'
import { CommandFeedback, showInvalid } from '@/components/directory/fields'
import { request, errorMessage } from '@/components/platform/request'
import { usePlatformCommand, useRead } from '@/components/platform/data'
import { account } from '@/lib/accounts/contracts'
import { mutationResult, unit, type UnitOption } from '@/lib/directory/contracts'
import {
  createGroup,
  membershipResult,
  group,
  permissionEntry,
  type Grant,
  type Group,
  type Member,
  type PermissionEntry,
} from '@/lib/permissions/contracts'
import {
  ActionLink,
  ConfirmDialog,
  MemberPicker,
  Pagination,
  ReadFailure,
  actionLabels,
  adminPath,
  groupsPath,
  memberRows,
  scopeLabels,
  scopeSummary,
} from './common'
import { equalGrants, mergeGroupRevision } from './group-revision'

const membershipsByAccount = account.pick({ id: true, groups: true }).strip()
const groups = group.array()
const catalog = permissionEntry.array()
const units = unit
  .array()
  .transform((rows) =>
    rows.filter((u) => u.kind === 'branch').map(({ id, name }) => ({ id, name })),
  )
function useBranches(context: string, enabled: boolean) {
  const [result, setResult] = useState<{ rows?: UnitOption[]; error?: string }>({})
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const abort = new AbortController()
    async function load() {
      const rows: UnitOption[] = []
      let cursor: string | null | undefined
      do {
        const params = new URLSearchParams({ limit: '100' })
        if (cursor) params.set('cursor', cursor)
        const page = await request(context, 'units?' + params, units, {
          signal: abort.signal,
          directory: true,
        })
        rows.push(...page.data)
        cursor = page.meta?.next_cursor
      } while (cursor && !abort.signal.aborted)
      if (!abort.signal.aborted) setResult({ rows })
    }
    void load().catch((e: unknown) => {
      if (!abort.signal.aborted) setResult({ error: errorMessage(e) })
    })
    return () => abort.abort()
  }, [context, enabled, attempt])
  return { ...result, retry: () => setAttempt((v) => v + 1) }
}

export type Completed = (
  title: string,
  detail: string,
  path: string,
  action: string,
  panel?: ReactNode,
) => void

export function GroupList({ context }: { context: string }) {
  const { params, update, remember, position, detailQuery } = useListNavigation(
    context,
    groupsPath,
    ['cursor'],
  )
  const cursor = params.get('cursor') ?? ''
  function setCursor(value: string) {
    update(new URLSearchParams(value ? { cursor: value } : {}))
  }
  const rows = useRead(
    context,
    'groups' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''),
    groups,
    true,
  )
  useListFocus(!!rows.data, position)
  return (
    <>
      <section className="platform-card">
        <h2>Grupos internos</h2>
        {!rows.data ? (
          <ReadFailure {...rows} />
        ) : rows.data.length === 0 ? (
          <p role="status">Nenhum grupo disponível.</p>
        ) : (
          <table className="platform-table">
            <thead>
              <tr>
                <th scope="col">Grupo</th>
                <th scope="col">Escopo</th>
                <th scope="col">Membros</th>
              </tr>
            </thead>
            <tbody>
              {rows.data.map((g) => (
                <tr key={g.id}>
                  <th scope="row">
                    <Link
                      id={'entry-' + g.id}
                      href={
                        (g.exclusive_lead ? adminPath + '/lead' : groupsPath + '/' + g.id) +
                        detailQuery
                      }
                      onNavigate={() => remember(g.id)}
                    >
                      {g.name}
                    </Link>
                    {g.deactivated && ' · Desativado'}
                  </th>
                  <td>
                    <span>Escopo · </span>
                    {scopeSummary(g.grants)}
                  </td>
                  <td>
                    <span>Membros · </span>
                    {String(g.member_count).padStart(2, '0')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Pagination cursor={cursor} setCursor={setCursor} next={rows.next} />
      </section>
      <div className="platform-actions">
        <ActionLink href={groupsPath + '/new'}>Criar grupo</ActionLink>
      </div>
    </>
  )
}

function GrantUnits({
  branches,
  index,
  grant: item,
  entry,
  onChange,
  onRemove,
}: {
  branches: ReturnType<typeof useBranches>
  index: number
  grant: Grant
  entry: PermissionEntry
  onChange: (v: Grant) => void
  onRemove?: () => void
}) {
  return (
    <div className="permission-scope">
      {entry.scopes.length > 1 ? (
        <label className="auth-field">
          Escopo de {actionLabels[entry.code] ?? entry.code}
          <select
            value={item.scope}
            onChange={(e) =>
              onChange({
                ...item,
                scope: entry.scopes.find((s) => s === e.target.value)!,
                unit_id: null,
              })
            }
          >
            {entry.scopes.map((s) => (
              <option value={s} key={s}>
                {scopeLabels[s] ?? s}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {item.scope === 'unit' && (
        <div className="auth-field">
          <label htmlFor={'unit-' + entry.code + '-' + index}>
            Filial de {actionLabels[entry.code] ?? entry.code}
          </label>
          <select
            id={'unit-' + entry.code + '-' + index}
            name={'unit-' + entry.code + '-' + index}
            required
            value={item.unit_id ?? ''}
            onChange={(e) => onChange({ ...item, unit_id: e.target.value || null })}
          >
            <option value="">Selecione</option>
            {branches.rows?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {onRemove && (
        <Button variant="ghost" onClick={onRemove}>
          Remover escopo
        </Button>
      )}
    </div>
  )
}
export function GroupEditor({
  context,
  item,
  reload,
  done,
}: {
  context: string
  item?: Group
  reload: () => void
  done: Completed
}) {
  const entries = useRead(context, 'permissions', catalog, true)
  const [base, setBase] = useState(item)
  const [name, setName] = useState(item?.name ?? '')
  const [grants, setGrants] = useState<Grant[]>(item?.grants ?? [])
  const [conflicts, setConflicts] = useState<ReturnType<typeof mergeGroupRevision>['conflicts']>([])
  const [nameConflict, setNameConflict] =
    useState<ReturnType<typeof mergeGroupRevision>['nameConflict']>()
  const [sentRevision, setSentRevision] = useState<number>()
  if (item && base && item.revision !== base.revision) {
    const merged = mergeGroupRevision(base, name, grants, item)
    setBase(item)
    setName(merged.name)
    setGrants(merged.grants)
    // Uma nova leitura não resolve por si só uma escolha que ainda estava pendente.
    const remaining = conflicts
      .filter((c) => !merged.conflicts.some((n) => n.permission === c.permission))
      .map((c) => ({ ...c, remote: item.grants.filter((g) => g.permission === c.permission) }))
      .filter((c) => !equalGrants(c.local, c.remote))
    setConflicts([...remaining, ...merged.conflicts])
    setNameConflict(
      merged.nameConflict ??
        (nameConflict && name !== item.name ? { ...nameConflict, remote: item.name } : undefined),
    )
  }
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [confirm, setConfirm] = useState<{ revision: number; trigger: HTMLButtonElement }>()
  const formRef = useRef<HTMLFormElement>(null)
  const command = usePlatformCommand(context, mutationResult, true)
  const needsBranches = [
    ...grants,
    ...(item?.grants ?? []),
    ...conflicts.flatMap((c) => [...c.previous, ...c.local, ...c.remote]),
  ].some((g) => g.scope === 'unit')
  const blocked = !!(
    nameConflict ||
    conflicts.length ||
    (item && command.issue?.code === 'STALE_REVISION' && sentRevision === item.revision)
  )
  const branches = useBranches(context, needsBranches && !item?.protected && !item?.deactivated)
  const staleSave = command.issue?.code === 'STALE_REVISION' && sentRevision !== undefined
  const revision = item?.revision
  const firstConflict = nameConflict ? 'name' : conflicts[0]?.permission
  const waitingForUnits = !!firstConflict && !branches.rows && needsBranches
  useEffect(() => {
    if (!staleSave || formRef.current?.querySelector('dialog')) return
    let selector = 'button[type="submit"]'
    if (sentRevision === revision) selector = '[data-revision-feedback] button'
    else if (firstConflict) selector = '[data-revision-choice]'
    formRef.current?.querySelector<HTMLButtonElement>(selector)?.focus()
  }, [staleSave, sentRevision, revision, firstConflict, waitingForUnits])
  const existingPath = 'groups/' + item?.id
  if (item?.deactivated || item?.protected)
    return (
      <section className="platform-card">
        <h2>{item.deactivated ? 'Grupo desativado' : 'Grupo reservado'}</h2>
        <p>
          {item.deactivated
            ? 'Seus vínculos e concessões foram encerrados.'
            : 'A titularidade exige uma designação própria.'}
        </p>
        <ActionLink
          href={
            item.exclusive_lead
              ? listReturnHref(adminPath + '/lead')
              : listReturnHref(groupsPath, item.id)
          }
        >
          {item.exclusive_lead ? 'Gestor Geral da matriz' : 'Ver grupos'}
        </ActionLink>
      </section>
    )
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (blocked) return
    const form = e.currentTarget
    const result = createGroup.safeParse({ name: new FormData(form).get('name'), grants })
    if (!result.success) {
      const fields: Record<string, string> = {}
      for (const err of result.error.issues) {
        if (err.path[0] === 'name') fields.name = 'Informe o nome do grupo, com até 200 caracteres.'
        else fields.grants = 'Selecione uma filial para cada concessão por unidade.'
      }
      showInvalid(form, fields, setErrors)
      if (!fields.name)
        form.querySelector<HTMLSelectElement>('select[name^="unit-"]:invalid')?.focus()
      return
    }
    if (
      new Set(grants.map((g) => [g.permission, g.scope, g.unit_id].join('/'))).size !==
      grants.length
    ) {
      setErrors({ grants: 'Cada ação deve aparecer uma vez em cada escopo.' })
      return
    }
    setErrors({})
    const changedName = item && result.data.name !== item.name
    const changedGrants = item && !equalGrants(grants, item.grants)
    if (item && !changedName && !changedGrants) {
      setErrors({ grants: 'Altere o nome ou uma permissão antes de salvar.' })
      return
    }
    setSentRevision(item?.revision)
    const saved = await command.send(
      item ? existingPath : 'groups',
      item
        ? {
            ...(changedName ? { name: result.data.name } : {}),
            ...(changedGrants ? { grants: result.data.grants } : {}),
            revision: item.revision,
          }
        : result.data,
      item ? 'PATCH' : 'POST',
    )
    if (saved)
      done(
        'Grupo salvo',
        'As permissões foram atualizadas para os membros.',
        listReturnHref(groupsPath + '/' + saved.id + '/members'),
        'Gerir membros',
      )
  }
  function select(entry: PermissionEntry, checked: boolean) {
    const scope = entry.scopes.includes('unit')
      ? 'unit'
      : entry.scopes.includes('self')
        ? 'self'
        : entry.scopes[0]
    if (!scope) return
    setGrants((prev) =>
      checked
        ? [...prev, { permission: entry.code, scope, unit_id: null }]
        : prev.filter((g) => g.permission !== entry.code),
    )
  }
  const referenceOrder = [
    'fleet.read',
    'service.write',
    'allowance.decide',
    ...(item?.grants.map((g) => g.permission) ?? []),
  ]
  const primary = (entries.data ?? [])
    .filter((e) => referenceOrder.includes(e.code))
    .sort((a, b) => referenceOrder.indexOf(a.code) - referenceOrder.indexOf(b.code))
  const others = (entries.data ?? []).filter((e) => !primary.includes(e))
  function renderGrant(entry: PermissionEntry) {
    const active = grants.filter((g) => g.permission === entry.code)
    return (
      <fieldset
        className="permission-choice"
        aria-label={actionLabels[entry.code] ?? entry.code}
        key={entry.code}
        disabled={conflicts.some((c) => c.permission === entry.code)}
      >
        <label className="permission-check">
          <input
            type="checkbox"
            checked={active.length > 0}
            onChange={(e) => select(entry, e.target.checked)}
          />
          <span>
            <strong>{actionLabels[entry.code] ?? entry.code}</strong>
            <small>{entry.scopes.map((s) => scopeLabels[s] ?? s).join(' · ')}</small>
          </span>
        </label>
        {active.map((g, i) => (
          <GrantUnits
            key={i}
            branches={branches}
            index={i}
            grant={g}
            entry={entry}
            onChange={(next) => setGrants((prev) => prev.map((v) => (v === g ? next : v)))}
            onRemove={
              active.length > 1 ? () => setGrants((prev) => prev.filter((v) => v !== g)) : undefined
            }
          />
        ))}
        {active.length > 0 && entry.scopes.includes('unit') && (
          <Button
            variant="ghost"
            onClick={() =>
              setGrants((prev) => [
                ...prev,
                { permission: entry.code, scope: 'unit', unit_id: null },
              ])
            }
          >
            Adicionar outra filial
          </Button>
        )}
      </fieldset>
    )
  }
  function describeGrant(g: Grant) {
    if (g.scope !== 'unit') return scopeLabels[g.scope] ?? g.scope
    if (!g.unit_id) return 'Filial a selecionar'
    if (!branches.rows) return 'Consultando filial…'
    return (
      branches.rows.find((u) => u.id === g.unit_id)?.name ?? 'Filial indisponível · ' + g.unit_id
    )
  }
  function describeGrants(list: Grant[]) {
    return list.length ? list.map(describeGrant).join(', ') : 'Sem concessão'
  }
  return (
    <form
      ref={formRef}
      onSubmit={save}
      className="platform-form"
      noValidate
      aria-busy={command.busy}
    >
      <section className="platform-card">
        <h2>Configuração</h2>
        {command.issue?.code === 'STALE_REVISION' && item && (
          <div className="platform-notice warning">
            <strong>Versão consultada do grupo</strong>
            <p>
              {item.name} · Revisão {item.revision}
            </p>
            <ul>
              {item.grants.map((g) => (
                <li key={[g.permission, g.scope, g.unit_id].join('/')}>
                  {actionLabels[g.permission] ?? g.permission} · {describeGrant(g)}
                </li>
              ))}
            </ul>
            <p>
              {sentRevision === item.revision
                ? 'Reabra o cadastro para comparar as alterações.'
                : 'Confira as alterações e salve a revisão atualizada.'}
            </p>
          </div>
        )}
        {nameConflict && (
          <fieldset className="platform-notice warning">
            <legend>Conflito no nome do grupo</legend>
            <p>Original · {nameConflict.previous}</p>
            <Button
              data-revision-choice
              variant="outline"
              onClick={() => {
                setName(nameConflict.local)
                setNameConflict(undefined)
              }}
            >
              Usar minha edição · {nameConflict.local}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setName(nameConflict.remote)
                setNameConflict(undefined)
              }}
            >
              Usar versão consultada · {nameConflict.remote}
            </Button>
          </fieldset>
        )}
        {conflicts.map((c) => (
          <fieldset key={c.permission} className="platform-notice warning">
            <legend>Conflito em {actionLabels[c.permission] ?? c.permission}</legend>
            <p>Original · {describeGrants(c.previous)}</p>
            {(
              [
                ['Usar minha edição', c.local],
                ['Usar versão consultada', c.remote],
              ] as const
            ).map(([label, choice]) => (
              <Button
                key={label}
                data-revision-choice
                disabled={
                  !branches.rows &&
                  [...c.local, ...c.remote, ...c.previous].some((g) => g.scope === 'unit')
                }
                variant="outline"
                onClick={() => {
                  setGrants((current) => [
                    ...current.filter((g) => g.permission !== c.permission),
                    ...choice,
                  ])
                  setConflicts((current) =>
                    current.filter((other) => other.permission !== c.permission),
                  )
                }}
              >
                {label} · {describeGrants(choice)}
              </Button>
            ))}
          </fieldset>
        ))}
        <div className="permission-group-fields">
          <div className="auth-field">
            <label htmlFor="name">Nome</label>
            <input
              id="name"
              name="name"
              required
              value={name}
              disabled={!!nameConflict}
              onChange={(event) => setName(event.currentTarget.value)}
              aria-invalid={!!errors.name}
              aria-describedby={errors.name ? 'name-error' : undefined}
            />
            {errors.name && (
              <p id="name-error" className="auth-error">
                {errors.name}
              </p>
            )}
          </div>
          <div className="directory-property">
            <span>Escopo</span>
            <output>{scopeSummary(grants)}</output>
          </div>
        </div>
        <h2>Permissões do grupo</h2>
        {!entries.data ? (
          <ReadFailure {...entries} />
        ) : (
          <div className="permission-choices">
            {primary.map(renderGrant)}
            {others.length > 0 && (
              <details className="permission-disclosure">
                <summary>Outras permissões do catálogo</summary>
                {others.map(renderGrant)}
              </details>
            )}
          </div>
        )}
        {needsBranches && !branches.rows && <ReadFailure {...branches} />}
        {errors.grants && (
          <p role="alert" className="auth-error">
            {errors.grants}
          </p>
        )}
        <div data-revision-feedback hidden={!command.issue}>
          <CommandFeedback issue={command.issue} onReopen={reload} />
        </div>
      </section>
      <div className="platform-actions">
        <Button type="submit" disabled={!entries.data || command.busy || blocked}>
          {command.busy ? 'Salvando…' : 'Salvar grupo'}
        </Button>
        {item && (
          <ActionLink secondary href={listReturnHref(groupsPath + '/' + item.id + '/members')}>
            Gerir membros
          </ActionLink>
        )}
        <ActionLink secondary href={listReturnHref(groupsPath, item?.id)}>
          Cancelar
        </ActionLink>
        {item && !item.protected && !item.template_code && (
          <Button
            variant="outline"
            className="permission-destructive"
            onClick={(event) =>
              setConfirm({ revision: item.revision, trigger: event.currentTarget })
            }
          >
            Desativar grupo
          </Button>
        )}
      </div>
      {confirm !== undefined && item && (
        <ConfirmDialog
          title="Desativar este grupo?"
          returnFocus={confirm.trigger}
          busy={command.busy}
          blocked={confirm.revision !== item.revision || command.issue?.code === 'STALE_REVISION'}
          label="Desativar"
          issue={
            <CommandFeedback
              issue={
                command.issue ??
                (confirm.revision !== item.revision
                  ? {
                      code: 'STALE_REVISION',
                      message: 'A revisão mudou. Confira o grupo novamente.',
                    }
                  : undefined)
              }
              onReopen={() => {
                setConfirm(undefined)
                command.reset()
                reload()
              }}
            />
          }
          onCancel={() => setConfirm(undefined)}
          onConfirm={async () => {
            if (await command.send(existingPath + '/deactivations', { revision: confirm.revision }))
              done(
                'Grupo desativado',
                'Os demais grupos e o histórico foram preservados.',
                listReturnHref(groupsPath, item.id),
                'Ver grupos',
              )
          }}
        >
          Revoga agora os vínculos deste grupo. O histórico e as permissões dos demais grupos serão
          mantidos.
        </ConfirmDialog>
      )}
    </form>
  )
}

export function GroupMembers({
  context,
  item,
  reload,
  done,
}: {
  context: string
  item: Group
  reload: () => void
  done: Completed
}) {
  const [selected, setSelected] = useState<Member | null>(null)
  const [cursor, setCursor] = useState('')
  const path = 'groups/' + item.id + '/members'
  const mutable = !item.deactivated && !item.protected
  const current = useRead(
    context,
    mutable ? path + (cursor ? '?cursor=' + encodeURIComponent(cursor) : '') : null,
    memberRows,
    true,
  )
  const listed = selected && current.data?.some((m) => m.id === selected.id)
  const incomplete = !!(cursor || current.next)
  const lookup =
    mutable && selected && current.data && !listed && incomplete ? 'accounts/' + selected.id : null
  const accountGroups = useRead(context, lookup, membershipsByAccount, true)
  let belongs: boolean | undefined
  if (selected && current.data) {
    if (listed) belongs = true
    else if (!incomplete) belongs = false
    else if (accountGroups.data?.id === selected.id)
      belongs = accountGroups.data.groups.some((g) => g.id === item.id)
  }
  const command = usePlatformCommand(context, membershipResult, true)
  if (!mutable)
    return <p role="alert">A edição comum de membros está indisponível para este grupo.</p>
  async function change(add: boolean) {
    if (!selected || belongs === undefined || belongs === add) return
    if (
      await command.send(
        path + '/' + selected.id,
        { revision: item.revision },
        add ? 'PUT' : 'DELETE',
      )
    )
      done(
        add ? 'Membro adicionado' : 'Membro removido',
        add
          ? 'O usuário acumula as concessões vigentes dos seus grupos.'
          : 'A permissão é revogada se nenhum outro grupo a conceder.',
        listReturnHref(groupsPath, item.id),
        'Ver grupos',
      )
  }
  return (
    <>
      <section className="platform-card permission-member-card">
        <h2>Gestão de membros</h2>
        <div className="platform-fields permission-member-fields">
          <div className="directory-property">
            <span>Grupo</span>
            <output>{item.name}</output>
          </div>
          <MemberPicker
            context={context}
            path="selectors/accounts?purpose=group_member"
            label="Colaborador"
            selected={selected}
            onSelect={setSelected}
          />
        </div>
        {lookup && !accountGroups.data && <ReadFailure {...accountGroups} />}
        <CommandFeedback
          issue={command.issue}
          onReopen={() => {
            reload()
            current.retry()
            accountGroups.retry()
          }}
        />
      </section>
      <div className="platform-actions">
        <Button disabled={belongs !== false || command.busy} onClick={() => change(true)}>
          Adicionar ao grupo
        </Button>
        <Button
          variant="outline"
          disabled={belongs !== true || command.busy}
          onClick={() => change(false)}
        >
          Remover do grupo
        </Button>
      </div>
      <details className="permission-disclosure">
        <summary>Membros atuais ({item.member_count})</summary>
        {!current.data ? (
          <ReadFailure {...current} />
        ) : current.data.length === 0 ? (
          <p>Nenhum membro no grupo.</p>
        ) : (
          current.data.map((m) => (
            <Button key={m.id} variant="ghost" onClick={() => setSelected(m)}>
              {m.full_name} · {m.unit_name}
            </Button>
          ))
        )}
        <Pagination cursor={cursor} next={current.next} setCursor={setCursor} />
      </details>
    </>
  )
}
