import { privateAccessCheck } from '@/lib/auth/browser'
import { maxRangeBytes } from '@/lib/files/contracts'

// O consumidor remove a imagem ou fecha o visualizador em onInvalidate.
export async function openPrivateFile(
  context: string,
  id: string,
  variant: 'original' | 'preview',
  lifetime: AbortSignal,
  onInvalidate: () => void,
) {
  lifetime.throwIfAborted()
  const control = new AbortController()
  const signal = AbortSignal.any([lifetime, control.signal])
  const check = (event: Event) => {
    if (event instanceof CustomEvent && event.detail === context) control.abort()
  }
  let url: string | undefined
  const release = () => {
    if (url) URL.revokeObjectURL(url)
    url = undefined
    window.removeEventListener(privateAccessCheck, check)
    signal.removeEventListener('abort', invalidate)
  }
  function invalidate() {
    release()
    onInvalidate()
  }
  window.addEventListener(privateAccessCheck, check)
  signal.addEventListener('abort', invalidate, { once: true })
  try {
    const blob = await loadContent(context, id, variant, signal)
    signal.throwIfAborted()
    url = URL.createObjectURL(blob)
    return { url, release }
  } catch (error) {
    release()
    throw error
  }
}

async function loadContent(
  context: string,
  id: string,
  variant: 'original' | 'preview',
  signal: AbortSignal,
) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
    throw new Error('Arquivo indisponível.')
  const path =
    '/api/v1/files/' + id + '/content' + (variant === 'preview' ? '?variant=preview' : '')
  const headers = { 'x-sgi-context': context }
  const options: RequestInit = { cache: 'no-store', redirect: 'error', signal }
  const meta = await fetch(path, { ...options, headers, method: 'HEAD' })
  const length = meta.headers.get('Content-Length')
  const type = meta.headers.get('Content-Type')?.split(';')[0]
  if (!meta.ok || !length || !/^\d+$/.test(length) || !type)
    throw new Error('Arquivo indisponível.')
  const size = Number(length)
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error('Arquivo indisponível.')
  const parts: Blob[] = []
  for (let start = 0; start < size; start += maxRangeBytes) {
    const end = Math.min(size, start + maxRangeBytes) - 1
    const reply = await fetch(path, {
      ...options,
      headers: { ...headers, Range: 'bytes=' + start + '-' + end },
    })
    if (
      reply.status !== 206 ||
      reply.headers.get('Content-Range') !== 'bytes ' + start + '-' + end + '/' + size
    )
      throw new Error('A leitura do arquivo foi interrompida.')
    const part = await reply.blob()
    if (part.size !== end - start + 1) throw new Error('Arquivo incompleto.')
    parts.push(part)
  }
  signal.throwIfAborted()
  // Formatos históricos desconhecidos ficam restritos a download.
  const safeType = ['application/pdf', 'image/jpeg', 'image/png'].includes(type)
    ? type
    : 'application/octet-stream'
  return new Blob(parts, { type: safeType })
}
