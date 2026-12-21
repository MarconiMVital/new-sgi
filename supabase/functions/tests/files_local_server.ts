// Transporte e worker reais em processo local de Deno, sem alterar os demais listeners do gateway.
import { fileTransfer } from '../file-transfer/handler.ts'
import { sha256 } from '../file-worker/content.ts'
import { fileWorker } from '../file-worker/handler.ts'

if (import.meta.main) {
  if (
    Deno.env.get('SGI_ENV') !== 'local' || Deno.env.get('SUPABASE_URL') !== 'http://127.0.0.1:55421'
  ) throw new Error('Selecione o emulador do SGI')
  const transfer = fileTransfer(Deno.env), worker = fileWorker(Deno.env)
  const fixtureOrigin = 'https://local-scanner.invalid'
  const synthetic: Record<string, string> = {
    SGI_FILE_SCANNER_APPROVED_ORIGIN: fixtureOrigin,
    SGI_FILE_SCANNER_TOKEN: 'fixture',
    SGI_FILE_SCANNER_URL: fixtureOrigin + '/scan',
  }
  const simulated = fileWorker(
    { get: (k) => synthetic[k] ?? Deno.env.get(k) },
    async (input, init) => {
      const request = new Request(input, init)
      const url = new URL(request.url)
      if (url.origin !== fixtureOrigin) return fetch(request)
      const hash = sha256(new Uint8Array(await request.arrayBuffer()))
      const refused = hash === Deno.env.get('SGI_FILE_LOCAL_REFUSAL_DIGEST')
      if (!refused && !Deno.env.get('SGI_FILE_LOCAL_FIXTURE_DIGEST')?.split(',').includes(hash)) {
        return new Response(null, { status: 422 })
      }
      return Response.json({
        digest: hash,
        request_id: request.headers.get('Idempotency-Key'),
        verdict: refused ? 'unsafe' : 'clean',
      })
    },
  )
  Deno.serve({ hostname: '127.0.0.1', port: 3198 }, (req) => {
    const path = new URL(req.url).pathname
    if (path === '/test/scan-fixture') return simulated(req)
    if (path === '/health') return new Response(null, { status: 204 })
    return path === '/functions/v1/file-worker' ? worker(req) : transfer(req)
  })
}
