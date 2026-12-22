// O navegador acessa somente a ficha da fixture efêmera e o transporte do emulador.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { z } from 'zod'
import { samplePng } from './files-sample.ts'

export async function checkLocalUploadResume(
  cookie: string,
  vehicleId: string,
  approve: (id: string) => Promise<void>,
) {
  const app = 'http://127.0.0.1:3197'
  const chunk = 6 * 1024 * 1024
  const browser = await chromium.launch({
    args: process.platform === 'darwin' ? ['--in-process-gpu'] : [],
  })
  let step = 'abrir a ficha'
  let transportStatus = 0,
    lastWriteStatus = 0
  try {
    for (const partial of [true, false]) {
      const context = await browser.newContext({
        viewport: partial ? { width: 1360, height: 900 } : { width: 390, height: 844 },
        hasTouch: !partial,
        reducedMotion: 'reduce',
      })
      assert(cookie.startsWith('sgi_session='))
      await context.addCookies([
        {
          url: app,
          name: 'sgi_session',
          value: cookie.slice('sgi_session='.length),
          httpOnly: true,
          sameSite: 'Strict',
        },
      ])
      const page = await context.newPage()
      page.setDefaultTimeout(15000)
      let interrupted = false,
        reservations = 0,
        cancellations = 0,
        bindings = 0
      const requests: number[] = [],
        heads: string[] = []
      const release = Promise.withResolvers<void>()
      const name = partial ? 'Retomada de anexo de 10 MB' : 'Retomada da inspeção'
      const files = app + '/api/v1/files'
      const bind = app + '/api/v1/vehicles/' + vehicleId + '/documents'
      page.on('request', (req) => {
        if (req.url() === files && req.method() === 'POST') reservations++
        if (req.url().endsWith('/cancellation')) cancellations++
        if (req.url() === bind && req.method() === 'POST') bindings++
      })
      page.on('response', (res) => {
        if (res.url().includes('/functions/v1/file-transfer/')) transportStatus = res.status()
        if (res.url().startsWith(app + '/api/v1/') && res.request().method() === 'POST')
          lastWriteStatus = res.status()
        if (res.request().method() === 'HEAD' && res.url().includes('/functions/v1/file-transfer/'))
          heads.push(res.headers()['upload-offset'] ?? '')
      })
      // O BFF reserva no gateway local. Esta execução usa o mesmo handler Deno
      // em 3198 para poder reautorizar contra o build em 3197, como no ensaio da API.
      await page.route('http://127.0.0.1:55421/functions/v1/file-transfer/*', async (route) => {
        const req = route.request()
        if (req.method() === 'PATCH') {
          const offset = Number(req.headers()['upload-offset'])
          requests.push(offset)
          if (partial && offset === chunk && !interrupted) {
            interrupted = true
            await release.promise
            return route.abort()
          }
        }
        await route.continue({ url: 'http://127.0.0.1:3198' + new URL(req.url()).pathname })
      })
      step = 'abrir a ficha'
      await page.goto(app + '/workspace/vehicles/' + vehicleId, { waitUntil: 'domcontentloaded' })
      await page.getByRole('button', { name: 'Adicionar documento' }).click()
      const dialog = page.getByRole('dialog')
      await dialog.getByLabel('Nome do documento').fill(name)
      await dialog.getByLabel('Arquivo', { exact: true }).setInputFiles({
        name: 'ensaio.png',
        mimeType: 'image/png',
        buffer: samplePng(partial ? 10_000_000 : 2048),
      })
      step = 'reservar no formulário'
      const created = page.waitForResponse((res) => res.url() === files && res.status() === 201)
      await dialog.getByRole('button', { name: 'Salvar documento' }).click()
      const {
        data: { id },
      } = z.object({ data: z.object({ id: z.uuid() }) }).parse(await (await created).json())
      if (partial) {
        step = 'aguardar o segundo PATCH'
        await expect.poll(() => interrupted, { timeout: 15000 }).toBe(true)
        // A entrega do erro e do evento offline pode ocorrer em qualquer ordem.
        release.resolve()
        await expect(dialog.getByRole('button', { name: 'Tentar novamente' })).toBeVisible()
        await context.setOffline(true)
        await expect(dialog).toHaveCount(0)
        await context.setOffline(false)
      }
      step = 'consultar a quarentena do arquivo'
      await expect(dialog.getByText('Inspeção pendente.', { exact: false })).toBeVisible()
      if (!partial) {
        await context.setOffline(true)
        await expect(dialog).toHaveCount(0)
      }
      step = 'validar a reserva no worker local'
      await approve(id)
      step = 'retomar e vincular na ficha'
      if (partial) await dialog.getByRole('button', { name: 'Verificar inspeção' }).click()
      else await context.setOffline(false)
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
      assert.equal(reservations, 1)
      assert.equal(cancellations, 0)
      assert.equal(bindings, 1)
      assert.deepEqual(heads, partial ? ['0', String(chunk)] : ['0'])
      assert.deepEqual(requests, partial ? [0, chunk, chunk] : [0])
      await context.close()
    }
  } catch (error) {
    console.error(
      'Etapa do ensaio de retomada:',
      step,
      '· Último HTTP do TUS:',
      transportStatus,
      '· Último HTTP de escrita:',
      lastWriteStatus,
    )
    throw error
  } finally {
    await browser.close()
  }
}
