'use client'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import Link from 'next/link'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { useRead, Loading, usePlatformCommand } from '@/components/platform/data'
import { CommandFeedback } from '@/components/directory/fields'
import { vehicleHistory, type VehicleDetail, type DocumentVersion } from '@/lib/fleet/contracts'
import { mutationResult } from '@/lib/directory/contracts'
import { formatBusinessDate, formatInstant } from '@/lib/format'
import { AttachmentPicker, type DraftDocument } from '@/components/files/dialog'
import { openPrivateFile } from '@/components/files/content'
import { cancelFile } from '@/components/files/upload'
import { keepDialogFocus } from '@/components/ui/dialog-focus'
import { listReturnHref } from '@/components/ui/list-navigation'
import { SuccessNotice } from '@/components/ui/feedback'
import { fleetRoot } from './routes'
import { projectLabel } from './list'
import { documentInput } from './form'

const historyRows = vehicleHistory.array()

function DocumentViewer({
  context,
  doc,
  close,
}: {
  context: string
  doc: DocumentVersion
  close: () => void
}) {
  const element = useRef<HTMLDialogElement>(null)
  const [opened, setOpened] = useState<{ url: string; mediaType: string }>()
  const [issue, setIssue] = useState('')
  useEffect(() => {
    const lifetime = new AbortController()
    const dialog = element.current!
    const focused = document.activeElement
    dialog.showModal()
    function invalidate() {
      if (!lifetime.signal.aborted) {
        setOpened(undefined)
        setIssue('A visualização foi encerrada. Reabra o documento para verificar seu acesso.')
      }
    }
    void openPrivateFile(context, doc.file_id, 'original', lifetime.signal, invalidate)
      .then((result) => {
        if (lifetime.signal.aborted) result.release()
        else setOpened(result)
      })
      .catch(() => {
        if (!lifetime.signal.aborted) setIssue('Não foi possível abrir o documento.')
      })
    return () => {
      lifetime.abort()
      dialog.close()
      if (focused instanceof HTMLElement && focused.isConnected) focused.focus()
    }
  }, [context, doc.file_id])
  return (
    <dialog
      ref={element}
      className="directory-dialog fleet-viewer"
      aria-labelledby="view-title"
      onKeyDown={keepDialogFocus}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <h2 id="view-title">{doc.name}</h2>
      <p>
        Versão {doc.version} · {doc.reference_year ?? 'Sem ano de referência'}
      </p>
      {opened ? (
        <>
          {opened.mediaType.startsWith('image/') && (
            <Image
              className="fleet-document-image"
              src={opened.url}
              alt={doc.name}
              width={800}
              height={600}
              unoptimized
            />
          )}
          <Button asChild>
            <a
              href={opened.url}
              download={
                doc.name +
                (opened.mediaType === 'application/pdf'
                  ? '.pdf'
                  : opened.mediaType === 'image/jpeg'
                    ? '.jpg'
                    : opened.mediaType === 'image/png'
                      ? '.png'
                      : '')
              }
            >
              Baixar original
            </a>
          </Button>
        </>
      ) : (
        <p role="status">{issue || 'Abrindo documento…'}</p>
      )}
      <Button variant="outline" onClick={close}>
        Fechar documento
      </Button>
    </dialog>
  )
}

function Documents({
  context,
  v,
  write,
  reload,
}: {
  context: string
  v: VehicleDetail
  write: boolean
  reload: () => void
}) {
  const command = usePlatformCommand(context, mutationResult, true)
  const [selected, setSelected] = useState<DocumentVersion>()
  const [pending, setPending] = useState<{ document: DraftDocument; parent?: string }>()
  const [saved, setSaved] = useState(false)
  const groups = Map.groupBy(v.documents, (d) => d.document_id)
  async function bind(data: NonNullable<typeof pending>) {
    setPending(data)
    setSaved(false)
    const done = await command.send('vehicles/' + v.id + '/documents', {
      revision: v.revision,
      ...documentInput(data.document),
      ...(data.parent && { document_id: data.parent }),
    })
    if (done) {
      setPending(undefined)
      setSaved(true)
      reload()
    }
  }
  return (
    <section className="platform-card">
      <h2>Documentos e histórico</h2>
      {groups.size === 0 && <p>Nenhum documento vinculado.</p>}
      {[...groups].map(([id, versions]) => {
        const sorted = versions.toSorted((a, b) => b.version - a.version)
        const current = sorted[0]!
        return (
          <div key={id} className="fleet-doc">
            <h3>{current.name}</h3>
            <p>
              {current.kind === 'crlv' ? 'CRLV digital' : 'Documento do veículo'}
              {current.reference_year && ' · Exercício ' + current.reference_year}
            </p>
            <p>
              Versão {current.version} · {current.actor_name} · {formatInstant(current.created_at)}
            </p>
            <div className="platform-actions">
              <Button variant="outline" onClick={() => setSelected(current)}>
                Abrir documento
              </Button>
              {write && !pending && (
                <AttachmentPicker
                  purpose="vehicle_document"
                  context={context}
                  parentRef={v.id}
                  triggerId={'replace-document-' + id}
                  vehicleMetadata
                  replacing={current}
                  onReady={(document) => void bind({ document, parent: id })}
                />
              )}
            </div>
            {sorted.length > 1 && (
              <details>
                <summary>Versões anteriores ({sorted.length - 1})</summary>
                {sorted.slice(1).map((d) => (
                  <div key={d.id} className="fleet-doc">
                    <strong>{d.name}</strong>
                    <p>
                      Versão {d.version}
                      {d.reference_year && ' · ' + d.reference_year} · {d.actor_name} ·{' '}
                      {formatInstant(d.created_at)}
                    </p>
                    <Button variant="outline" onClick={() => setSelected(d)}>
                      Abrir versão {d.version}
                    </Button>
                  </div>
                ))}
              </details>
            )}
          </div>
        )
      })}
      {write && !pending && (
        <div>
          <AttachmentPicker
            purpose="vehicle_document"
            context={context}
            parentRef={v.id}
            triggerId="add-vehicle-document"
            vehicleMetadata
            onReady={(document) => void bind({ document })}
          />
        </div>
      )}
      {pending && (
        <>
          <p role="status">
            {command.busy ? 'Vinculando documento…' : 'Documento aguardando vínculo.'}
          </p>
          <CommandFeedback
            issue={command.issue}
            onReopen={reload}
            reopenLabel="Consultar revisão atual"
          />
          {!command.busy && (
            <div className="platform-actions">
              <Button variant="outline" onClick={() => void bind(pending)}>
                Conferir e vincular {pending.document.name}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  const trigger = pending.parent
                    ? 'replace-document-' + pending.parent
                    : 'add-vehicle-document'
                  void cancelFile(context, pending.document.id).catch(() => undefined)
                  flushSync(() => {
                    setPending(undefined)
                    command.reset()
                  })
                  document.getElementById(trigger)?.focus()
                }}
              >
                Descartar rascunho
              </Button>
            </div>
          )}
        </>
      )}
      {saved && <SuccessNotice>Documento vinculado.</SuccessNotice>}
      {selected && (
        <DocumentViewer context={context} doc={selected} close={() => setSelected(undefined)} />
      )}
    </section>
  )
}

export function VehicleDetails({
  context,
  v,
  write,
  reload,
}: {
  context: string
  v: VehicleDetail
  write: boolean
  reload: () => void
}) {
  return (
    <div className="platform-form fleet-stack">
      <section className="platform-card">
        <h2>Ficha do veículo</h2>
        <dl className="fleet-pair platform-fields">
          {Object.entries({
            Placa: v.plate,
            Marca: v.make,
            Modelo: v.model,
            Unidade: v.unit_name,
            Município: v.municipality_name,
            Propriedade: v.ownership_label,
            Tipo: v.vehicle_type_label,
          }).map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value ?? 'Não informado'}</dd>
            </div>
          ))}
          <div>
            <dt>Projetos</dt>
            <dd>
              {v.projects.length === 0
                ? 'Sem projeto'
                : v.projects.map((p) => (
                    <p key={p.id}>
                      {projectLabel(p)} · {formatBusinessDate(p.valid_from)} —{' '}
                      {p.valid_to ? formatBusinessDate(p.valid_to) : 'Em aberto'}
                    </p>
                  ))}
            </dd>
          </div>
        </dl>
      </section>
      <Documents {...{ context, v, write, reload }} />
      <div className="platform-actions">
        <Button variant="outline" asChild>
          <Link href={listReturnHref(fleetRoot + '/' + v.id + '/history')}>
            Histórico de vínculos
          </Link>
        </Button>
        {write && (
          <Button asChild>
            <Link href={listReturnHref(fleetRoot + '/' + v.id + '/edit')}>Editar veículo</Link>
          </Button>
        )}
        <Button variant="ghost" asChild>
          <Link href={listReturnHref(fleetRoot, v.id)}>Voltar à frota</Link>
        </Button>
      </div>
    </div>
  )
}

export function VehicleHistoryPanel({ context, id }: { context: string; id: string }) {
  const history = useRead(context, 'vehicles/' + id + '/history', historyRows, true)
  return (
    <div className="platform-form">
      <section className="platform-card">
        <h2>Movimentações</h2>
        {!history.data ? (
          <Loading error={history.error} retry={history.retry} />
        ) : (
          <ol>
            {history.data.map((h) => (
              <li key={h.id} className="fleet-doc">
                <strong>
                  {h.unit_name} · {h.plate}
                </strong>
                <p>
                  {formatInstant(h.effective_at)} —{' '}
                  {h.valid_until ? formatInstant(h.valid_until) : 'Vigente'}
                </p>
                <p>
                  {h.ownership_label} · {h.municipality_name ?? 'Município não informado'}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
      <div className="platform-actions">
        <Button variant="outline" asChild>
          <Link href={listReturnHref(fleetRoot + '/' + id)}>Voltar à ficha</Link>
        </Button>
      </div>
    </div>
  )
}
