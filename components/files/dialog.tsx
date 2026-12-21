'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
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
import { privateAccessCheck } from '@/lib/auth/browser'
import './files.css'

interface DraftDocument {
  id: string
  draft_handle: string
  name: string
}
interface AttachmentProps {
  context: string
  purpose: FilePurpose
  parentRef?: string
  onReady: (document: DraftDocument) => void
}
interface Attempt {
  reserveKey: string
  completionKey: string
  reservation?: Reservation
  transferred: boolean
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
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" />
        Adicionar documento
      </Button>
      {open && <AttachmentDialog key={props.context} {...props} onClose={() => setOpen(false)} />}
    </>
  )
}

function AttachmentDialog({
  context,
  purpose,
  parentRef,
  onReady,
  onClose,
}: AttachmentProps & { onClose: () => void }) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const attempt = useRef<Attempt | undefined>(undefined)
  const active = useRef<AbortController | undefined>(undefined)
  const [file, setFile] = useState<File>()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [issue, setIssue] = useState<string>()
  const [stage, setStage] = useState<'idle' | 'sending' | 'checking' | 'pending'>('idle')
  const [bytes, setBytes] = useState(0)
  const busy = stage === 'sending' || stage === 'checking'
  useEffect(() => {
    const element = dialog.current!
    const previous = document.activeElement
    element.showModal()
    cancel.current?.focus()
    return () => {
      active.current?.abort()
      const old = attempt.current
      attempt.current = undefined
      discard(context, old)
      element.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [context])

  useEffect(() => {
    const check = (event: Event) => {
      if (
        event instanceof CustomEvent &&
        event.detail === context &&
        (active.current || attempt.current)
      )
        onClose()
    }
    window.addEventListener(privateAccessCheck, check)
    return () => window.removeEventListener(privateAccessCheck, check)
  }, [context, onClose])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (active.current) return
    const form = event.currentTarget
    const name = String(new FormData(form).get('name') ?? '').trim()
    const fields: Record<string, string> = {}
    if (!name || name.length > 160)
      fields.name = 'Informe o nome do documento em até 160 caracteres.'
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
        if (control.signal.aborted) {
          discard(context, { ...current, reservation })
          return
        }
        attempt.current = { ...current, reservation }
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
        onReady({ id: reservation.id, draft_handle: reservation.draft_handle, name })
        onClose()
      } else {
        setStage('pending')
      }
    } catch (error) {
      if (!control.signal.aborted) {
        setStage('idle')
        const code = error instanceof PlatformError ? error.code : ''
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
      if (active.current === control) active.current = undefined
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
        Adicionar documento
      </h2>
      <form onSubmit={save} noValidate>
        <TextField
          id={id + '-name'}
          name="name"
          label="Nome do documento"
          required
          readOnly={busy || stage === 'pending'}
          error={errors.name}
        />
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
