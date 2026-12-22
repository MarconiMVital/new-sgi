'use client'
import { useRef, useState, type FormEvent } from 'react'
import { vehicleEntry, type VehicleEntry, type VehicleKind } from '@/lib/catalogs/contracts'
import { mutationResult } from '@/lib/directory/contracts'
import { usePlatformCommand, useRead } from '@/components/platform/data'
import { ConfirmDialog, ActionLink, ReadFailure } from '@/components/permissions/common'
import {
  CommandFeedback,
  RevisionFeedback,
  TextField,
  focusInvalid,
  requiresReview,
  updateUneditedText,
} from '@/components/directory/fields'
import { Button } from '@/components/ui/button'
import { catalogRoot } from './routes'

const rows = vehicleEntry.array()
const categories: Record<VehicleKind, string> = { vehicle_type: 'Tipos', ownership: 'Propriedade' }
function categoryPath(kind: VehicleKind) {
  return 'vehicle-catalogs/' + kind
}

export function VehicleCatalogs({
  context,
  onHeading,
}: {
  context: string
  onHeading: (title: string) => void
}) {
  const types = usePlatformCommand(context, mutationResult, true)
  const ownerships = usePlatformCommand(context, mutationResult, true)
  const [type, setType] = useState(''),
    [ownership, setOwnership] = useState('')
  const [error, setError] = useState(''),
    [summary, setSummary] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [completed, setCompleted] = useState<{ type: string; ownership: string } | null>(null)
  const pending = useRef(false)
  const busy = types.busy || ownerships.busy
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    const form = event.currentTarget,
      newType = type.trim(),
      newOwnership = ownership.trim()
    setSummary('')
    if (!newType && !newOwnership) {
      setError('Informe um tipo de veículo ou uma modalidade de propriedade.')
      focusInvalid(form, { vehicle_type: 'invalid' })
      return
    }
    setError('')
    pending.current = true
    const added: string[] = []
    try {
      if (newType && (await types.send(categoryPath('vehicle_type'), { label: newType }))) {
        added.push(newType)
        setType('')
      }
      if (
        newOwnership &&
        (await ownerships.send(categoryPath('ownership'), { label: newOwnership }))
      ) {
        added.push(newOwnership)
        setOwnership('')
      }
      if (added.length) {
        setSummary(added.join(', '))
        setRefresh((n) => n + 1)
        if (added.length === Number(!!newType) + Number(!!newOwnership)) {
          setCompleted({ type: newType, ownership: newOwnership })
          onHeading('Opções cadastradas')
        }
      }
    } finally {
      pending.current = false
    }
  }
  if (completed)
    return (
      <div className="platform-grid">
        <section className="platform-card">
          <h2>Catálogos atualizados</h2>
          <dl className="platform-fields" role="status">
            {completed.type && (
              <div>
                <dt>Novo tipo</dt>
                <dd>{completed.type}</dd>
              </div>
            )}
            {completed.ownership && (
              <div>
                <dt>Nova modalidade</dt>
                <dd>{completed.ownership}</dd>
              </div>
            )}
          </dl>
          <div className="platform-actions">
            <ActionLink href={catalogRoot}>Voltar a cadastros</ActionLink>
            <Button
              variant="outline"
              onClick={() => {
                setCompleted(null)
                setSummary('')
                onHeading('')
              }}
            >
              Gerenciar opções
            </Button>
          </div>
        </section>
        <aside className="platform-card">
          <h2>Aplicação</h2>
          <p>A alteração no catálogo mantém os vínculos dos veículos já registrados.</p>
        </aside>
      </div>
    )
  return (
    <div className="platform-grid">
      <form className="platform-card platform-form" noValidate onSubmit={submit}>
        <h2>Novos registros</h2>
        <p>As opções salvas ficam disponíveis nos seletores de veículos da empresa.</p>
        <div className="auth-field">
          <label htmlFor="vehicle_type">Tipo de veículo</label>
          <input
            name="vehicle_type"
            id="vehicle_type"
            maxLength={200}
            disabled={busy}
            value={type}
            onChange={(e) => setType(e.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? 'entry-error' : undefined}
          />
        </div>
        <div className="auth-field">
          <label htmlFor="ownership">Modalidade de propriedade</label>
          <input
            name="ownership"
            id="ownership"
            maxLength={200}
            disabled={busy}
            value={ownership}
            onChange={(e) => setOwnership(e.target.value)}
          />
        </div>
        {error && (
          <p role="alert" id="entry-error" className="auth-error">
            {error}
          </p>
        )}
        {types.issue && (
          <div>
            <strong>Tipo de veículo</strong>
            <CommandFeedback issue={types.issue} />
          </div>
        )}
        {ownerships.issue && (
          <div>
            <strong>Modalidade de propriedade</strong>
            <CommandFeedback issue={ownerships.issue} />
          </div>
        )}
        {summary && (
          <div role="status" className="platform-notice ok">
            <strong>Opções salvas</strong>
            <p>{summary}</p>
          </div>
        )}
        <div className="platform-actions">
          <Button type="submit" disabled={busy}>
            {busy ? 'Salvando…' : 'Salvar opções'}
          </Button>
          <ActionLink href={catalogRoot} secondary>
            Cancelar
          </ActionLink>
        </div>
      </form>
      <aside className="platform-card">
        <h2>Opções atuais</h2>
        <Category key={'type-' + refresh} context={context} kind="vehicle_type" />
        <Category key={'ownership-' + refresh} context={context} kind="ownership" />
      </aside>
    </div>
  )
}

function Category({ context, kind }: { context: string; kind: VehicleKind }) {
  const [cursor, setCursor] = useState(''),
    [edit, setEdit] = useState<VehicleEntry | null>(null)
  const params = new URLSearchParams({ limit: '25' })
  if (cursor) params.set('cursor', cursor)
  const items = useRead(context, categoryPath(kind) + '?' + params, rows, true)
  return (
    <section className="catalog-category">
      <h3>{categories[kind]}</h3>
      {!items.data ? (
        <ReadFailure {...items} />
      ) : (
        <>
          <p>
            {items.data
              .filter((i) => i.is_active)
              .map((i) => i.label)
              .join(', ') || 'Nenhuma opção ativa nesta página.'}
          </p>
          <details>
            <summary>Gerenciar {kind === 'ownership' ? 'modalidades' : 'tipos'}</summary>
            {items.data.map((entry) => (
              <div className="catalog-entry" key={entry.id}>
                <span>
                  {entry.label}
                  {!entry.is_active && <small>Inativa</small>}
                </span>
                <Button
                  variant="ghost"
                  aria-label={'Editar ' + entry.label}
                  onClick={() => setEdit(entry)}
                >
                  Editar
                </Button>
              </div>
            ))}
            <div className="platform-actions">
              {cursor && (
                <Button variant="outline" onClick={() => setCursor('')}>
                  Primeira página
                </Button>
              )}
              {items.next && (
                <Button variant="outline" onClick={() => setCursor(items.next!)}>
                  Próxima página
                </Button>
              )}
            </div>
          </details>
        </>
      )}
      {edit && (
        <EntryEditor
          key={edit.id}
          context={context}
          item={edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null)
            items.retry()
          }}
        />
      )}
    </section>
  )
}
function EntryEditor({
  context,
  item: initial,
  onClose,
  onSaved,
}: {
  context: string
  item: VehicleEntry
  onClose: () => void
  onSaved: () => void
}) {
  const [item, setItem] = useState(initial)
  const command = usePlatformCommand(context, mutationResult, true)
  const [confirm, setConfirm] = useState(false),
    [invalid, setInvalid] = useState(false)
  const path = categoryPath(item.kind) + '/' + item.id
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (requiresReview(command.issue)) return
    const form = event.currentTarget
    const label = String(new FormData(form).get('label') ?? '').trim()
    if (!label) {
      setInvalid(true)
      focusInvalid(form, { label: 'invalid' })
      return
    }
    setInvalid(false)
    if (await command.send(path, { revision: item.revision, label }, 'PATCH')) onSaved()
  }
  return (
    <form className="platform-form catalog-edit" onSubmit={save} noValidate>
      <TextField
        name="label"
        id={item.kind + '-label'}
        label={'Nome da opção · ' + item.label}
        initial={item.label}
        required
        error={invalid ? 'Informe o nome da opção.' : undefined}
      />
      {!confirm && (
        <RevisionFeedback
          issue={command.issue}
          context={context}
          path={path}
          schema={vehicleEntry}
          previousRevision={item.revision}
          values={(record) => [
            ['Nome', record.label],
            ['Situação', record.is_active ? 'Ativa' : 'Inativa'],
          ]}
          onConfirm={(record, form) => {
            updateUneditedText(form, 'label', item.label, record.label)
            setItem(record)
            command.reset()
          }}
        />
      )}
      <div className="platform-actions">
        <Button type="submit" disabled={command.busy || requiresReview(command.issue)}>
          Salvar nome
        </Button>
        <Button variant="outline" onClick={onClose} disabled={command.busy}>
          Cancelar edição
        </Button>
        {item.is_active && (
          <Button
            variant="ghost"
            disabled={command.busy || requiresReview(command.issue)}
            onClick={() => setConfirm(true)}
          >
            Desativar opção
          </Button>
        )}
      </div>
      {confirm && (
        <ConfirmDialog
          title="Desativar opção"
          label="Confirmar desativação"
          busy={command.busy}
          blocked={requiresReview(command.issue)}
          onCancel={() => setConfirm(false)}
          issue={<CommandFeedback issue={command.issue} onReopen={() => setConfirm(false)} />}
          onConfirm={async () => {
            if (await command.send(path, { revision: item.revision, is_active: false }, 'PATCH'))
              onSaved()
          }}
        >
          “{item.label}” ficará indisponível para novas escolhas. Os registros anteriores serão
          preservados.
        </ConfirmDialog>
      )}
    </form>
  )
}
