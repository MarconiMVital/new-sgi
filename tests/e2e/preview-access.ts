import type { Page } from '@playwright/test'

export async function enterPreview(page: Page, baseURL?: string) {
  const preview = process.env.SGI_PREVIEW_URL
  if (preview && baseURL) {
    const origin = new URL(baseURL)
    if (origin.origin !== preview) throw new Error('Origem inesperada da Preview.')
    await authorizePreviewPage(page, origin)
  }
}

export async function authorizePreviewPage(page: Page, origin: URL) {
  if (origin.protocol !== 'https:' || !/^[a-z0-9-]+\.vercel\.app$/.test(origin.host))
    throw new Error('Origem de Preview inválida.')
  const token = process.env.VERCEL_AUTOMATION_BYPASS_SECRET
  const context = page.context()
  if (token) {
    const exchange = await context.request
      .get(origin.origin, {
        headers: { 'x-vercel-protection-bypass': token, 'x-vercel-set-bypass-cookie': 'true' },
        maxRedirects: 0,
      })
      .catch(() => {
        throw new Error('Falha de transporte ao autenticar a Preview.')
      })
    const target = exchange.headers().location
    if (target && new URL(target, origin.origin).origin !== origin.origin)
      throw new Error('Destino de autenticação inválido')
    const valid = (await context.cookies(origin.origin)).some(
      (cookie) =>
        cookie.name === '_vercel_jwt' &&
        cookie.secure &&
        cookie.domain.replace(/^\./, '') === origin.hostname,
    )
    if (exchange.status() >= 400 || !valid) throw new Error('Falha na proteção da Preview.')
  }
  const oidc = token ? undefined : process.env.VERCEL_OIDC_TOKEN
  if (!oidc) {
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort(),
    )
    return
  }
  // O Chromium solicita autorização para cada salto HTTP, inclusive para redirecionamentos.
  // O cabeçalho vale apenas para esse salto e as respostas SSE podem continuar em streaming.
  const client = await context.newCDPSession(page)
  client.on('Fetch.requestPaused', ({ requestId, request }) => {
    const allowed = new URL(request.url).origin === origin.origin
    const operation = allowed
      ? client.send('Fetch.continueRequest', {
          requestId,
          headers: [
            ...Object.entries(request.headers).map(([name, value]) => ({
              name,
              value: String(value),
            })),
            { name: 'x-vercel-trusted-oidc-idp-token', value: oidc },
          ],
        })
      : client.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
    // Uma página pode fechar com requisições em andamento.
    void operation.catch(() => undefined)
  })
  await client.send('Fetch.enable', {
    patterns: [{ urlPattern: 'http*', requestStage: 'Request' }],
  })
}

export function readPrivateApi(page: Page, path: string) {
  if (!/^\/api\/v1\/[a-z/-]+$/.test(path)) throw new Error('Rota de teste inválida.')
  const oidc =
    process.env.SGI_PREVIEW_URL && !process.env.VERCEL_AUTOMATION_BYPASS_SECRET
      ? process.env.VERCEL_OIDC_TOKEN
      : undefined
  return page.request
    .get(path, {
      maxRedirects: 0,
      headers: oidc ? { 'x-vercel-trusted-oidc-idp-token': oidc } : {},
    })
    .catch(() => {
      throw new Error('Falha ao consultar a API privada da Preview.')
    })
}
