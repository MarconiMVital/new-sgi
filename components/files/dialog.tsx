'use client'

import { useContext, useLayoutEffect, useId, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { keepDialogFocus } from '@/components/ui/dialog-focus'
import { TextField, CommandFeedback, showInvalid } from '@/components/directory/fields'
import { PlatformError, errorMessage } from '@/components/platform/request'
import {
  cancelFile,
  finishFile,
  reserveFile,
  selectedFileIssue,
  transferFile,
  type FilePurpose,
  type Reservation,
} from './upload'
import { PrivateAccessContext } from '@/components/auth/workspace'
import { privateAccessCheck } from '@/lib/auth/browser'
import './files.css'

export interface DraftDocument {
  kind?: 'crlv' | 'other'
  reference_year?: number
  id: string
  draft_handle: string
  name: string
}
interface AttachmentProps {
  triggerId?: string
  context: string
  purpose: FilePurpose
  parentRef?: string
  vehicleMetadata?: boolean
  replacing?: { name: string; kind: 'crlv' | 'other'; reference_year: number | null }
  onReady: (document: DraftDocument) => void
}
interface Attempt {
  reserveKey: string
  completionKey: string
  reservation?: Reservation
  transferred: boolean
  retryOnAccessCheck?: boolean
}
const issues: Record<string, string> = {
  FILE_TYPE_REJECTED:
    'O conteúdo do arquivo não corresponde ao formato permitido. Escolha outro arquivo.',
  FILE_TOO_LARGE: 'Escolha um arquivo de até 10.000.000 bytes.',
  FILE_UNSAFE: 'Arquivo recusado pela inspeção. Escolha outro arquivo.',
  TRANSFER_CLOSED:
    'A reserva de envio está indisponível. Verifique seu acesso e selecione novamente.',
}

function discard(context: string, old: Attempt | undefined) {
  if (old?.reservation)
    void cancelFile(context, old.reservation.id).catch(() => {
      // Sem rede, o rascunho sem vínculo continua privado e vence no servidor.
    })
}

export function AttachmentPicker(props: AttachmentProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button id={props.triggerId} variant="outline" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" />
        {props.replacing ? 'Nova versão' : 'Adicionar documento'}
      </Button>
      {open &&
        createPortal(
          <AttachmentDialog key={props.context} {...props} onClose={() => setOpen(false)} />,
          document.body,
        )}
    </>
  )
}

function AttachmentDialog({
  context,
  purpose,
  parentRef,
  onReady,
  vehicleMetadata,
  replacing,
  onClose,
}: AttachmentProps & { onClose: () => void }) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const attempt = useRef<Attempt | undefined>(undefined)
  const active = useRef<AbortController | undefined>(undefined)
  const [kind, setKind] = useState<'crlv' | 'other'>(replacing?.kind ?? 'other')
  const [file, setFile] = useState<File>()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [issue, setIssue] = useState<string>()
  const [stage, setStage] = useState<'idle' | 'sending' | 'checking' | 'pending'>('idle')
  const [bytes, setBytes] = useState(0)
  const busy = stage === 'sending' || stage === 'checking'
  const access = useContext(PrivateAccessContext)
  const paused = useRef(false)
  const resumePending = useRef(false)
  const dialogFocus = useRef<HTMLElement | null>(null)

  function continueUpload(form: HTMLFormElement) {
    if (!paused.current && resumePending.current && !active.current && attempt.current) {
      resumePending.current = false
      form.requestSubmit()
    }
  }
  function suspend() {
    if (paused.current) return
    paused.current = true
    resumePending.current = !!active.current || !!attempt.current?.retryOnAccessCheck
    const focused = document.activeElement
    dialogFocus.current =
      focused instanceof HTMLElement && dialog.current?.contains(focused) ? focused : null
    active.current?.abort()
    dialog.current?.close()
  }

  useLayoutEffect(() => {
    const element = dialog.current!
    const previous = document.activeElement
    const check = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === context) suspend()
    }
    window.addEventListener(privateAccessCheck, check)
    return () => {
      window.removeEventListener(privateAccessCheck, check)
      resumePending.current = false
      active.current?.abort()
      const old = attempt.current
      attempt.current = undefined
      discard(context, old)
      element.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [context])

  useLayoutEffect(() => {
    if (access === null || (access && access.context !== context)) {
      suspend()
      return
    }
    const element = dialog.current!
    if (element.open) return
    paused.current = false
    element.showModal()
    const focused = dialogFocus.current ?? cancel.current
    focused?.focus()
    continueUpload(element.querySelector('form')!)
  }, [access, context])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (active.current || paused.current) return
    const form = event.currentTarget
    const input = new FormData(form)
    const name = String(input.get('name') ?? '').trim()
    const year = String(input.get('reference_year') ?? '').trim()
    const fields: Record<string, string> = {}
    if (!name || name.length > 160)
      fields.name = 'Informe o nome do documento em até 160 caracteres.'
    if (vehicleMetadata && ((kind === 'crlv' && !year) || (year && !/^[1-9]\d{3}$/.test(year))))
      fields.reference_year = 'Informe o exercício com quatro dígitos.'
    const invalid = selectedFileIssue(purpose, file)
    if (invalid) fields.file = invalid
    if (!file || Object.keys(fields).length) {
      showInvalid(form, fields, setErrors)
      return
    }
    setErrors({})
    // Os controles de envio e arquivo ficam indisponíveis durante a inspeção.
    cancel.current?.focus()
    const current: Attempt = attempt.current ?? {
      reserveKey: crypto.randomUUID(),
      completionKey: crypto.randomUUID(),
      transferred: false,
    }
    attempt.current = current
    const control = new AbortController()
    active.current = control
    setIssue(undefined)
    try {
      let reservation = current.reservation
      if (!reservation) {
        setStage('sending')
        reservation = await reserveFile(context, purpose, parentRef, file, current.reserveKey)
        if (attempt.current !== current) {
          discard(context, { ...current, reservation })
          return
        }
        attempt.current = { ...current, reservation }
        if (control.signal.aborted) return
      }
      if (!current.transferred) {
        setStage('sending')
        await transferFile(reservation, file, control.signal, setBytes)
        if (control.signal.aborted) return
        attempt.current = { ...current, reservation, transferred: true }
      }
      setStage('checking')
      const approved = await finishFile(
        context,
        reservation.id,
        current.completionKey,
        control.signal,
      )
      if (control.signal.aborted) return
      if (approved) {
        attempt.current = undefined
        onReady({
          id: reservation.id,
          draft_handle: reservation.draft_handle,
          name,
          ...(vehicleMetadata && { kind, ...(year && { reference_year: Number(year) }) }),
        })
        onClose()
      } else {
        attempt.current = { ...current, reservation, transferred: true, retryOnAccessCheck: true }
        setStage('pending')
      }
    } catch (error) {
      if (!control.signal.aborted) {
        setStage('idle')
        const code = error instanceof PlatformError ? error.code : ''
        if (attempt.current) {
          // O transporte pode falhar antes de o navegador disparar offline.
          attempt.current = {
            ...attempt.current,
            retryOnAccessCheck: code === 'TRANSFER_INTERRUPTED',
          }
        }
        if (
          issues[code] ||
          ['ACTION_FORBIDDEN', 'AUTH_REQUIRED', 'NOT_FOUND', 'STATE_CONFLICT'].includes(code)
        ) {
          discard(context, attempt.current)
          attempt.current = undefined
          setBytes(0)
          const message = issues[code]
          if (message) {
            const input = form.elements.namedItem('file')
            if (input instanceof HTMLInputElement) input.value = ''
            setFile(undefined)
            showInvalid(form, { file: message }, setErrors)
            return
          }
        }
        setIssue(errorMessage(error))
      }
    } finally {
      if (active.current === control) {
        active.current = undefined
        continueUpload(form)
      }
    }
  }
  return (
    <dialog
      className="file-dialog"
      ref={dialog}
      aria-labelledby={id + '-title'}
      onKeyDown={keepDialogFocus}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <h2 className="type-section" id={id + '-title'}>
        {replacing ? 'Nova versão do documento' : 'Adicionar documento'}
      </h2>
      <form onSubmit={save} noValidate>
        <TextField
          id={id + '-name'}
          name="name"
          label="Nome do documento"
          initial={replacing?.name}
          required
          readOnly={busy || stage === 'pending'}
          error={errors.name}
        />
        {vehicleMetadata && (
          <>
            <label className="auth-field">
              Tipo de documento
              <select
                value={kind}
                disabled={!!replacing || busy || stage === 'pending'}
                onChange={(e) => setKind(e.target.value === 'crlv' ? 'crlv' : 'other')}
              >
                <option value="other">Outro documento</option>
                <option value="crlv">CRLV digital</option>
              </select>
            </label>
            <TextField
              name="reference_year"
              id={id + '-year'}
              label={kind === 'crlv' ? 'Exercício' : 'Ano de referência (opcional)'}
              initial={replacing?.reference_year?.toString()}
              required={kind === 'crlv'}
              readOnly={busy || stage === 'pending'}
              error={errors.reference_year}
            />
          </>
        )}
        <div className="auth-field">
          <label htmlFor={id + '-file'}>Arquivo</label>
          <p className="type-caption" id={id + '-hint'}>
            PDF, JPG, JPEG ou PNG de até 10.000.000 bytes.
          </p>
          <div className="file-selector">
            <span aria-hidden="true">{file?.name ?? 'Escolher arquivo'}</span>
            <input
              type="file"
              id={id + '-file'}
              name="file"
              required
              accept=".pdf,.jpg,.jpeg,.png"
              disabled={busy || stage === 'pending'}
              aria-invalid={!!errors.file}
              aria-describedby={[id + '-hint', errors.file && id + '-error']
                .filter(Boolean)
                .join(' ')}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  event.currentTarget.click()
                }
              }}
              onChange={(e) => {
                const next = e.target.files?.[0]
                discard(context, attempt.current)
                attempt.current = undefined
                setFile(next)
                setBytes(0)
                setErrors({})
                setIssue(undefined)
              }}
            />
          </div>
          {errors.file && (
            <p className="auth-error" id={id + '-error'} role="alert">
              {errors.file}
            </p>
          )}
        </div>
        {stage === 'sending' && file && (
          <div>
            <label htmlFor={id + '-progress'}>
              Enviando arquivo · {Math.round((bytes * 100) / file.size)}%
            </label>
            <progress id={id + '-progress'} max={file.size} value={bytes} />
          </div>
        )}
        <p role="status" aria-atomic="true" className="file-status">
          {stage === 'checking'
            ? 'Verificando inspeção…'
            : stage === 'pending'
              ? 'Inspeção pendente. O arquivo permanece indisponível.'
              : ''}
        </p>
        <CommandFeedback issue={issue ? { message: issue } : undefined} />
        <Button type="submit" busy={busy}>
          {busy
            ? 'Processando…'
            : stage === 'pending'
              ? 'Verificar inspeção'
              : issue
                ? 'Tentar novamente'
                : 'Salvar documento'}
        </Button>
        <Button ref={cancel} variant="soft" onClick={onClose}>
          Cancelar
        </Button>
      </form>
    </dialog>
  )
}
