'use client'
import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { keepDialogFocus } from '@/components/ui/dialog-focus'
import { openPrivateFile } from './content'
import './files.css'

export function DocumentViewer({
  context,
  doc,
  close,
}: {
  context: string
  doc: { file_id: string; name: string; version?: number; reference_year?: number | null }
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
      className="directory-dialog file-viewer"
      aria-labelledby="view-title"
      onKeyDown={keepDialogFocus}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <h2 id="view-title">{doc.name}</h2>
      {doc.version !== undefined && (
        <p>
          Versão {doc.version} · {doc.reference_year ?? 'Sem ano de referência'}
        </p>
      )}
      {opened ? (
        <>
          {opened.mediaType.startsWith('image/') && (
            <Image
              className="file-document-image"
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
                doc.version === undefined
                  ? doc.name
                  : doc.name +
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
