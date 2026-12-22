import { z } from 'zod'
import { PlatformError, request } from '@/components/platform/request'

import { checkUpload, type filePurpose, fileResult, reservedFile } from '@/lib/files/contracts'

export type FilePurpose = z.infer<typeof filePurpose>

const reservation = reservedFile.extend({
  upload_url: z.url(),
  ticket: z.string().min(1),
  draft_handle: z.string().min(1),
})

export type Reservation = z.infer<typeof reservation>

const chunkSize = 6 * 1024 * 1024
export function selectedFileIssue(purpose: FilePurpose, file?: File) {
  if (!file) return 'Selecione um arquivo.'
  try {
    checkUpload({
      name: file.name,
      media_type: file.type,
      size_bytes: file.size,
      purpose,
    })
  } catch (error) {
    if (error instanceof Error && error.message === 'FILE_TOO_LARGE')
      return 'Escolha um arquivo de até 10.000.000 bytes.'
    return 'Escolha um PDF, JPG, JPEG ou PNG válido.'
  }
}

function connectionFailure(error: unknown): never {
  if (error instanceof TypeError) throw new PlatformError('TRANSFER_INTERRUPTED')
  throw error
}

export async function reserveFile(
  context: string,
  purpose: FilePurpose,
  parentRef: string | undefined,
  file: File,
  key: string,
) {
  const { data } = await request(context, 'files', reservation, {
    directory: true,
    method: 'POST',
    key,
    body: {
      purpose,
      parent_ref: parentRef,
      name: file.name,
      media_type: file.type,
      size_bytes: file.size,
    },
  }).catch(connectionFailure)
  return data
}

export async function finishFile(context: string, id: string, key: string, signal: AbortSignal) {
  const { data } = await request(context, 'files/' + id + '/completion', fileResult, {
    directory: true,
    method: 'POST',
    key,
    body: {},
    signal,
  }).catch(connectionFailure)
  if (data.id !== id) throw new Error()
  if (data.state === 'approved' || data.state === 'linked') return true
  if (!['quarantined', 'pending'].includes(data.state)) throw new Error()
  return false
}

export async function cancelFile(context: string, id: string) {
  await request(context, 'files/' + id + '/cancellation', fileResult, {
    directory: true,
    method: 'POST',
    key: crypto.randomUUID(),
    body: {},
  })
}

function checkedOffset(raw: string | null, size: number) {
  if (!raw || !/^\d+$/.test(raw)) throw new Error()
  const offset = Number(raw)
  if (!Number.isSafeInteger(offset) || offset > size) throw new Error()
  return offset
}

function transferError(status: number) {
  if ([401, 403, 404, 410].includes(status)) return new PlatformError('TRANSFER_CLOSED')
  if (status === 413) return new PlatformError('FILE_TOO_LARGE')
  return new Error()
}

function sendChunk(
  upload: Reservation,
  file: File,
  offset: number,
  signal: AbortSignal,
  progress: (bytes: number) => void,
) {
  const end = Math.min(offset + chunkSize, file.size)
  return new Promise<number>((resolve, reject) => {
    signal.throwIfAborted()
    const xhr = new XMLHttpRequest()
    xhr.open('PATCH', upload.upload_url)
    xhr.setRequestHeader('Authorization', 'Bearer ' + upload.ticket)
    xhr.setRequestHeader('Tus-Resumable', '1.0.0')
    xhr.setRequestHeader('Upload-Offset', String(offset))
    xhr.setRequestHeader('Content-Type', 'application/offset+octet-stream')
    const abort = () => xhr.abort()
    signal.addEventListener('abort', abort, { once: true })
    xhr.timeout = 120_000
    xhr.onloadend = () => signal.removeEventListener('abort', abort)
    xhr.onabort = () => reject(new DOMException('Transferência cancelada.', 'AbortError'))
    xhr.onerror = xhr.ontimeout = () => reject(new PlatformError('TRANSFER_INTERRUPTED'))
    xhr.upload.onprogress = (event) => progress(Math.min(offset + event.loaded, end))
    xhr.onload = () => {
      if (xhr.status !== 204) return reject(transferError(xhr.status))
      if (xhr.getResponseHeader('Upload-Offset') !== String(end)) return reject(new Error())
      progress(end)
      resolve(end)
    }
    xhr.send(file.slice(offset, end))
  })
}

export async function transferFile(
  upload: Reservation,
  file: File,
  signal: AbortSignal,
  progress: (bytes: number) => void,
) {
  const uri = new URL(upload.upload_url)
  const local = window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost'
  const edge = local && /^http:\/\/(127\.0\.0\.1|localhost):55421$/.test(uri.origin)
  if (
    (!edge && uri.origin !== 'https://voiwimgnyneiakdcksot.supabase.co') ||
    uri.pathname !== '/functions/v1/file-transfer/' + upload.id ||
    uri.username ||
    uri.password ||
    uri.search ||
    uri.hash
  )
    throw new Error()
  const headers = { Authorization: 'Bearer ' + upload.ticket, 'Tus-Resumable': '1.0.0' }
  const options: RequestInit = {
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal,
  }
  const create = await fetch(uri, {
    ...options,
    method: 'POST',
    headers: { ...headers, 'Upload-Length': String(file.size) },
  }).catch(connectionFailure)
  if (!create.ok) throw transferError(create.status)
  // O endereço de retomada permanece opaco e fixo em todas as etapas.
  const head = await fetch(uri, { ...options, method: 'HEAD', headers }).catch(connectionFailure)
  if (!head.ok) throw transferError(head.status)
  let offset = checkedOffset(head.headers.get('Upload-Offset'), file.size)
  progress(offset)
  while (offset < file.size) offset = await sendChunk(upload, file, offset, signal, progress)
}
