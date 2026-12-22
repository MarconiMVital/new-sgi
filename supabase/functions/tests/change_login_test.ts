import { createHash } from 'node:crypto'
import { reconcileChange, sendChange } from '../auth-code/change_login.ts'
const job = crypto.randomUUID(),
  person = crypto.randomUUID(),
  email = 'fixture@sgi.example',
  hash = 'test-token-stamp'
const tag = 'sgi-change-' + job
function check(value: unknown): asserts value {
  if (!value) throw Error('Resultado inesperado na entrega de troca')
}
const respond = (body: unknown, init?: ResponseInit) => Promise.resolve(Response.json(body, init))
function fixture(
  options: {
    local?: boolean
    allowed?: boolean
    known?: boolean
    prepared?: boolean
    wrongSubject?: boolean
    withoutReference?: boolean
    outcome?: number
    uncertain?: boolean
  } = {},
) {
  const calls: { name: string; body: Record<string, unknown> }[] = []
  const values: Record<string, string> = {
    SGI_APP_ORIGIN: options.local
      ? 'http://127.0.0.1:3107'
      : 'https://new-sgi-git-develop-osiris-7bfb.vercel.app',
    BREVO_ACCESS_FROM: 'acesso@sgi.example',
    BREVO_API_KEY: 'fixture',
  }
  const worker = {
    local: !!options.local,
    get: (name: string) => values[name],
    recipients: new Set(options.allowed === false ? [] : [email]),
    rpc(name: string, body: Record<string, unknown>) {
      calls.push({ name, body })
      switch (name) {
        case 'sgi_change_destination':
          return respond([{ email, known: !!options.known }])
        case 'sgi_claim_change_code':
          return respond([{
            email,
            subject: person,
            native_kind: options.known ? 'magiclink' : 'signup',
          }])
        case 'sgi_prepare_change_mail':
          return respond(options.prepared !== false)
        case 'sgi_change_mail_uncertain':
          return respond(options.uncertain !== false)
        default:
          return respond(null)
      }
    },
    admin(name: string, body: Record<string, unknown>) {
      calls.push({ name, body })
      return respond(
        name === 'users' ? {} : {
          id: options.wrongSubject ? crypto.randomUUID() : person,
          email,
          verification_type: options.known ? 'magiclink' : 'signup',
          hashed_token: hash,
          email_otp: '000019',
          action_link: 'NAO-ENVIAR',
        },
      )
    },
    send: ((url, init) => {
      const name = String(url)
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
      calls.push({ name, body })
      if (name.includes('statistics')) {
        return respond({
          events: [{ messageId: 'alheia', tag: 'outra', event: 'delivered' }, {
            messageId: 'comprovado',
            tag,
            event: 'delivered',
          }],
        })
      }
      return respond(options.withoutReference ? {} : { messageId: 'aceito' }, {
        status: options.outcome ?? 201,
      })
    }) as typeof fetch,
  }
  return { calls, worker }
}
Deno.test('a troca entrega o contexto opaco e o código somente ao novo endereço permitido', async () => {
  for (const local of [true, false]) {
    for (const known of [true, false]) {
      const { calls, worker } = fixture({ local, known })
      await sendChange(worker, job)
      check(calls.filter((x) => x.name === 'users').length === (known ? 0 : 1))
      check(
        calls.find((x) => x.name === 'generate_link')?.body.type ===
          (known ? 'magiclink' : 'signup'),
      )
      const mail = calls.find((x) =>
        x.name ===
          (local
            ? 'http://supabase_inbucket_new-sgi:8025/api/v1/send'
            : 'https://api.brevo.com/v3/smtp/email')
      )
      const content = String(mail?.body.Text ?? mail?.body.textContent)
      const handle = /confirm-login-email#([A-Za-z0-9_-]{43})/.exec(content)?.[1]
      check(handle && content.includes('000019') && !content.includes('NAO-ENVIAR'))
      check(
        calls.find((x) => x.name === 'sgi_claim_change_code')?.body.handle_stamp ===
          createHash('sha256').update(handle).digest('hex'),
      )
      check(
        calls.find((x) => x.name === 'sgi_prepare_change_mail')?.body.token_stamp ===
          createHash('sha256').update(hash).digest('hex'),
      )
      check(calls.at(-1)?.body.reference === 'aceito')
    }
  }
})
Deno.test('revogação, destino indevido e conflito de subject impedem o disparo', async () => {
  for (const options of [{ allowed: false }, { prepared: false }, { wrongSubject: true }]) {
    const { worker, calls } = fixture(options)
    await sendChange(worker, job)
    check(!calls.some((x) => x.name.startsWith('http')))
  }
})
Deno.test('conciliação busca a referência da tentativa sem repetir a mensagem', async () => {
  for (const [status, outcome] of [[500, 'uncertain'], [403, 'failed']] as const) {
    const { worker, calls } = fixture({ outcome: status })
    await sendChange(worker, job)
    check(calls.at(-1)?.body.outcome === outcome)
  }
  const { worker, calls } = fixture()
  await reconcileChange(worker, job)
  check(calls.at(-1)?.body.reference === 'comprovado')
  check(!calls.some((c) => c.name.endsWith('/smtp/email')))
  const settled = fixture({ uncertain: false })
  await reconcileChange(settled.worker, job)
  check(settled.calls.length === 1)
})

Deno.test('a função hospedada envia sempre a URL da develop mesmo se o front local usar loopback', async () => {
  const { worker, calls } = fixture()
  const get = worker.get
  worker.get = (key) => key === 'SGI_APP_ORIGIN' ? 'http://localhost:3107' : get(key)
  await sendChange(worker, job)
  const mail = calls.find((call) => call.name.endsWith('/smtp/email'))
  check(
    String(mail?.body.textContent).includes(
      'https://new-sgi-git-develop-osiris-7bfb.vercel.app/confirm-login-email#',
    ),
  )
  check(!String(mail?.body.textContent).includes('localhost'))
})

Deno.test('sucesso HTTP sem referência é conciliado antes de qualquer repetição', async () => {
  const { worker, calls } = fixture({ withoutReference: true })
  await sendChange(worker, job)
  check(calls.at(-1)?.body.outcome === 'uncertain')
  check(calls.at(-1)?.body.reference === null)
})
