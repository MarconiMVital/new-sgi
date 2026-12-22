import { fleetNotifications } from '../fleet-notifications/handler.ts'

// No host do emulador, o mesmo capturador Mailpit é publicado por loopback.
// O corpo e a resposta seguem intactos até os serviços locais reais.
if (import.meta.main) {
  if (
    Deno.env.get('SGI_ENV') !== 'local' || Deno.env.get('SUPABASE_URL') !== 'http://127.0.0.1:55421'
  ) {
    throw new Error('O ensaio exige o Supabase local new-sgi.')
  }
  const worker = fleetNotifications(Deno.env, (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.href === 'http://supabase_inbucket_new-sgi:8025/api/v1/send') {
      return fetch('http://127.0.0.1:55424/api/v1/send', init)
    }
    if (url.origin !== 'http://127.0.0.1:55421') throw new Error('Destino fora do emulador.')
    return fetch(input, init)
  })
  Deno.serve({ hostname: '127.0.0.1', port: 3186 }, worker)
}
