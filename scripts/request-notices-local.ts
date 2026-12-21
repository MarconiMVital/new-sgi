// Ensaio de outbox com empresas sintéticas, fila e Mailpit do emulador.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { localStack } from './auth-local.ts'

const stack = localStack()
const sql = stack.sql
const secret = randomBytes(32).toString('hex')
const fixture = await readFile('supabase/tests/fixtures/requests.sql', 'utf8')
const response = z.object({ id: z.uuid(), revision: z.int().positive() })
const mailpit = 'http://127.0.0.1:55424/api/v1/search'
let fixtureCreated = false
async function isolated() {
  const [row] =
    await sql`select not exists(select from vault.secrets where name='sgi_request_worker_url') and
    not exists(select from pgmq.q_sgi_request_notices q left join sgi.deliveries d on d.id=(q.message->>'job')::uuid
    where not exists(select from request_tenants t where t.org=d.org_id)) as ok`
  assert.equal(row?.ok, true, 'A fila deve conter somente as obrigações da fixture deste ensaio.')
}
try {
  const [ready] = await sql`select not exists(select from pgmq.q_sgi_request_notices) as ok`
  assert.equal(ready?.ok, true, 'O ensaio requer a fila de pedidos local ociosa.')
  await sql.begin(async (tx) => {
    await tx.unsafe(fixture).simple()
    const [active] =
      await tx`select not exists(select from vault.secrets where name='sgi_request_worker_url') as ok`
    assert.equal(active?.ok, true)
    const form = (await tx`select pg_temp.people_form() as form`)[0]!.form
    const command = async (who: string, op: string, id: string | null, body: unknown) => {
      const [v] =
        await tx`select pg_temp.request_as(${who},${op},${id}::uuid,${JSON.stringify(body)}::text::jsonb,gen_random_uuid()) as result`
      return response.parse(v!.result)
    }
    const submitted = await command('requester', 'requests.create', null, form)
    const returned = await command('lead', 'requests.decide', submitted.id, {
      decision: 'return',
      revision: submitted.revision,
      reason: 'Conferir destino',
    })
    const resubmitted = await command('requester', 'requests.resubmit', returned.id, {
      ...form,
      revision: returned.revision,
    })
    await command('lead', 'requests.decide', submitted.id, {
      decision: 'reject',
      revision: resubmitted.revision,
      reason: 'Roteiro cancelado',
    })
    const simple = { ...form, needs_allowance: false, allowances: [] }
    const next = await command('requester', 'requests.create', null, simple)
    const [t] = await tx`select vehicle from request_tenants where n='X'`
    await command('lead', 'requests.decide', next.id, {
      decision: 'approve',
      revision: next.revision,
      assignments: [{ stage: 'common', transport: 'company_vehicle', vehicle_id: t!.vehicle }],
      reviewed_allowances: [],
    })
  })
  fixtureCreated = true
  await isolated()
  const [person] =
    await sql`select email from auth.users u join request_users p on p.subject=u.id where p.n='X' and p.label='requester'`
  const email = z.email().parse(person?.email)
  const status = await fetch(new URL('?query=' + encodeURIComponent('to:' + email), mailpit))
  assert.equal(
    z.object({ messages: z.array(z.unknown()) }).parse(await status.json()).messages.length,
    0,
  )
  execFileSync(
    'deno',
    [
      'run',
      '--frozen',
      '--allow-net=127.0.0.1:55421,127.0.0.1:55424',
      '--allow-env',
      'tests/request_local_delivery.ts',
    ],
    {
      cwd: 'supabase/functions',
      env: {
        NODE_ENV: 'test',
        HOME: process.env.HOME,
        PATH: process.env.PATH,
        SGI_ENV: 'local',
        SUPABASE_URL: stack.api,
        SUPABASE_SERVICE_ROLE_KEY: stack.admin,
        SGI_JOB_SECRET: secret,
        SGI_ALLOWED_RECIPIENTS: email,
      },
      stdio: 'inherit',
    },
  )
  const [evidence] = await sql`select count(*) filter(where d.state='accepted')::int as accepted,
    count(*) filter(where d.state='delivered')::int as delivered,
    count(*) filter(where d.attempts>1)::int as duplicate from sgi.deliveries d
    join request_tenants t on t.org=d.org_id where d.request_event_id is not null`
  assert.deepEqual({ ...evidence }, { accepted: 3, delivered: 1, duplicate: 0 })
  const delivered = await fetch(new URL('?query=' + encodeURIComponent('to:' + email), mailpit))
  assert.equal(delivered.status, 200)
  const messages = z
    .object({ messages: z.array(z.object({ ID: z.string(), Subject: z.string() })) })
    .parse(await delivered.json()).messages
  assert.deepEqual(messages.map((m) => m.Subject).sort(), [
    'Logística aprovada',
    'Solicitação devolvida',
    'Solicitação reprovada',
  ])
  const refs =
    await sql`select a.provider_ref from sgi.fleet_delivery_attempts a join request_tenants t on t.org=a.org_id where result='accepted'`
  assert.deepEqual(refs.map((r) => r.provider_ref).sort(), messages.map((m) => m.ID).sort())
  console.log(
    'Mailpit local: 3 decisões, 3 aceites com referências confirmadas na caixa, 1 aviso interno, 0 duplicatas.',
  )
} finally {
  if (fixtureCreated)
    await sql`update sgi.companies set status='suspended',generation=generation+1 where status='active' and id in (select org from request_tenants)`
  await sql.end()
}
