// Transporte e worker reais em processo local de Deno, sem alterar os demais listeners do gateway.
import { fileTransfer } from '../file-transfer/handler.ts'
import { fileWorker } from '../file-worker/handler.ts'

if (import.meta.main) {
  if (
    Deno.env.get('SGI_ENV') !== 'local' || Deno.env.get('SUPABASE_URL') !== 'http://127.0.0.1:55421'
  ) throw new Error('Selecione o emulador do SGI')
  const transfer = fileTransfer(Deno.env), worker = fileWorker(Deno.env)
  Deno.serve({ hostname: '127.0.0.1', port: 3198 }, (req) => {
    const path = new URL(req.url).pathname
    if (path === '/health') return new Response(null, { status: 204 })
    return path === '/functions/v1/file-worker' ? worker(req) : transfer(req)
  })
}
