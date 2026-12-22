import { privateAccessCheck } from '@/lib/auth/browser'
import { maxRangeBytes } from '@/lib/files/contracts'

// Até 15 s desde a última autorização do arquivo. O HEAD aos 10 s deixa 5 s para renová-la.
const viewLifetimeMs = 15_000
const renewAfterMs = 10_000

// O consumidor remove a imagem ou fecha o visualizador em onInvalidate.
export async function openPrivateFile(
  context: string,
  id: string,
  variant: 'original' | 'preview',
  lifetime: AbortSignal,
  onInvalidate: () => void,
) {
  lifetime.throwIfAborted()
  if (document.hidden || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
    throw new Error('Arquivo indisponível.')
  const path =
    '/api/v1/files/' + id + '/content' + (variant === 'preview' ? '?variant=preview' : '')
  const control = new AbortController()
  const { signal } = control
  const options: RequestInit = {
    cache: 'no-store',
    redirect: 'error',
    signal,
    headers: { 'x-sgi-context': context },
  }
  let url: string | undefined
  let renewal: ReturnType<typeof setTimeout> | undefined
  let expiry: ReturnType<typeof setTimeout> | undefined

  function release() {
    control.abort()
    clearTimeout(renewal)
    clearTimeout(expiry)
    if (url) URL.revokeObjectURL(url)
    url = undefined
  }
  function invalidate() {
    if (signal.aborted) return
    release()
    onInvalidate()
  }
  lifetime.addEventListener('abort', invalidate, { signal })
  window.addEventListener(
    privateAccessCheck,
    (event) => {
      if (event instanceof CustomEvent && event.detail === context) invalidate()
    },
    { signal },
  )
  window.addEventListener('pagehide', invalidate, { signal })
  window.addEventListener('offline', invalidate, { signal })
  document.addEventListener('freeze', invalidate, { signal })
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) invalidate()
    },
    { signal },
  )

  try {
    const head = { ...options, method: 'HEAD' }
    const metadata = contentMetadata(await fetchWithRetry(path, head, signal))
    const content = await loadContent(path, options, metadata, signal)
    function metadataMatches(current: ReturnType<typeof contentMetadata>) {
      return current.size === metadata.size && current.type === metadata.type
    }
    let checkedAt = content.checkedAt
    if (Date.now() - checkedAt >= renewAfterMs) {
      const current = contentMetadata(await fetchWithRetry(path, head, signal))
      if (!metadataMatches(current)) throw new Error('Arquivo indisponível.')
      checkedAt = Date.now()
    }
    signal.throwIfAborted()
    url = URL.createObjectURL(content.blob)

    function watch(authorizedAt: number) {
      const deadline = authorizedAt + viewLifetimeMs
      expiry = setTimeout(invalidate, deadline - Date.now())
      renewal = setTimeout(
        async () => {
          try {
            if (Date.now() >= deadline) return invalidate()
            // Qualquer incerteza, inclusive 429, encerra a visualização já aberta.
            const current = contentMetadata(await fetch(path, head))
            if (signal.aborted) return
            if (Date.now() >= deadline || !metadataMatches(current)) return invalidate()
            clearTimeout(expiry)
            watch(Date.now())
          } catch {
            invalidate()
          }
        },
        authorizedAt + renewAfterMs - Date.now(),
      )
    }
    watch(checkedAt)
    return { url, release, mediaType: content.blob.type }
  } catch (error) {
    release()
    throw error
  }
}

function contentMetadata(meta: Response) {
  const httpSize = meta.headers.get('Content-Length')
  const length = meta.headers.get('x-sgi-file-size') ?? httpSize
  const type = meta.headers.get('Content-Type')?.split(';')[0]
  if (
    meta.status !== 200 ||
    !length ||
    !/^\d+$/.test(length) ||
    !type ||
    (httpSize !== null && (!/^\d+$/.test(httpSize) || Number(httpSize) !== Number(length)))
  )
    throw new Error('Arquivo indisponível.')
  const size = Number(length)
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error('Arquivo indisponível.')
  return { size, type }
}

function waitForQuota(ms: number, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, ms)
    function stop() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', stop, { once: true })
  })
}

async function fetchWithRetry(path: string, options: RequestInit, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    const response = await fetch(path, options)
    if (response.status !== 429 || attempt >= 3) return response
    const after = response.headers.get('Retry-After')?.trim() ?? ''
    await response.body?.cancel()
    const ms = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now()
    // O orçamento do servidor usa janelas de 60 s, compartilhadas entre HEAD e GET.
    const delay = Number.isNaN(ms) ? 60_000 : Math.max(1000, ms)
    if (delay > 2_147_483_647) throw new Error('Limite de leitura atingido.')
    await waitForQuota(delay, signal)
  }
}

async function loadContent(
  path: string,
  options: RequestInit,
  { size, type }: { size: number; type: string },
  signal: AbortSignal,
) {
  const parts: Blob[] = []
  let checkedAt = 0
  for (let start = 0; start < size; start += maxRangeBytes) {
    const end = Math.min(size, start + maxRangeBytes) - 1
    const reply = await fetchWithRetry(
      path,
      {
        ...options,
        headers: { ...options.headers, Range: 'bytes=' + start + '-' + end },
      },
      signal,
    )
    if (
      reply.status !== 206 ||
      reply.headers.get('Content-Range') !== 'bytes ' + start + '-' + end + '/' + size
    )
      throw new Error('A leitura do arquivo foi interrompida.')
    checkedAt = Date.now()
    const part = await reply.blob()
    if (part.size !== end - start + 1) throw new Error('Arquivo incompleto.')
    parts.push(part)
  }
  signal.throwIfAborted()
  // Formatos históricos desconhecidos ficam restritos a download.
  const safeType = ['application/pdf', 'image/jpeg', 'image/png'].includes(type)
    ? type
    : 'application/octet-stream'
  return { blob: new Blob(parts, { type: safeType }), checkedAt }
}
