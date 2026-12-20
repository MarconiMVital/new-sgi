import type { Page } from '@playwright/test'

export async function enterPreview(page: Page, baseURL?: string) {
  const preview = process.env.SGI_PREVIEW_URL
  if (preview && baseURL) {
    const token = process.env.VERCEL_AUTOMATION_BYPASS_SECRET
    const context = page.context()
    const origin = new URL(baseURL)
    if (token) {
      const exchange = await context.request.get(origin.origin, {
        headers: { 'x-vercel-protection-bypass': token, 'x-vercel-set-bypass-cookie': 'true' },
        maxRedirects: 0,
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
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort(),
    )
  }
}
