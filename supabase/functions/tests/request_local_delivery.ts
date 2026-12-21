import { requestNotifications } from '../request-notifications/handler.ts'

// No host do emulador o Mailpit fica exposto por loopback.
if (import.meta.main) {
  if (
    Deno.env.get('SGI_ENV') !== 'local' || Deno.env.get('SUPABASE_URL') !== 'http://127.0.0.1:55421'
  ) throw new Error('O ensaio exige o emulador local.')
  const worker = requestNotifications(Deno.env, (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.href === 'http://supabase_inbucket_new-sgi:8025/api/v1/send') {
      return fetch('http://127.0.0.1:55424/api/v1/send', init)
    }
    if (url.origin !== 'http://127.0.0.1:55421') throw new Error('Destino fora do emulador.')
    return fetch(input, init)
  })
  // Três e-mails, uma entrega no app e uma leitura da fila vazia.
  for (let i = 0; i < 5; i++) {
    const result = await worker(
      new Request('http://localhost', {
        method: 'POST',
        headers: { 'x-sgi-job-secret': Deno.env.get('SGI_JOB_SECRET')! },
      }),
    )
    if (result.status !== 204) throw new Error('Não foi possível processar o aviso no emulador.')
  }
}
