// Prova integrada com filas, RPCs, consumidor Deno e recebimento na caixa do emulador.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { localStack } from './auth-local.ts'

const stack = localStack()
const sql = stack.sql
const fixture = await readFile('supabase/tests/fixtures/requests.sql', 'utf8')
const secret = randomBytes(32).toString('hex')
const mailpit = 'http://127.0.0.1:55424/api/v1'
let created = false

async function consume(addresses: string[]) {
  const [guard] =
    await sql`select not exists(select from vault.secrets where name='sgi_allowance_worker_url')
    and not exists(select from pgmq.q_sgi_allowance_notices q left join sgi.deliveries d on d.id=(q.message->>'job')::uuid
      where not exists(select from request_tenants t where t.org=d.org_id)) as ok`
  assert.equal(guard?.ok, true, 'A fila local deve conter somente os itens do ensaio.')
  execFileSync(
    'deno',
    [
      'run',
      '--frozen',
      '--allow-net=127.0.0.1:55421,127.0.0.1:55424',
      '--allow-env',
      'tests/request_local_delivery.ts',
      'allowances',
    ],
    {
      cwd: 'supabase/functions',
      env: {
        NODE_ENV: 'test',
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        SGI_ENV: 'local',
        SUPABASE_URL: stack.api,
        SUPABASE_SERVICE_ROLE_KEY: stack.admin,
        SGI_JOB_SECRET: secret,
        SGI_ALLOWED_RECIPIENTS: addresses.join(','),
      },
      stdio: 'inherit',
    },
  )
}
async function received(address: string) {
  const r = await fetch(new URL(mailpit + '/search?query=' + encodeURIComponent('to:' + address)), {
    redirect: 'error',
  })
  assert.equal(r.status, 200)
  return z
    .object({ messages: z.array(z.object({ ID: z.string(), Subject: z.string() })) })
    .parse(await r.json()).messages
}
try {
  await sql.begin(async (tx) => {
    await tx.unsafe(fixture).simple()
    const [safe] =
      await tx`select not exists(select from vault.secrets where name='sgi_allowance_worker_url')
      and not exists(select from pgmq.q_sgi_allowance_notices)
      and not exists(select from sgi.pending_allowance_months p join sgi.allowance_summary_recipients f on f.org_id=p.org_id) as ok`
    assert.equal(
      safe?.ok,
      true,
      'O ensaio precisa de fila financeira e resumos elegíveis ociosos no emulador.',
    )
    await tx`update sgi.employees e set department_id=d.id,corporate_email=u.email
      from request_users p join auth.users u on u.id=p.subject join sgi.departments d on d.org_id=p.org and d.is_finance
      where p.n='X' and p.label='finance' and e.id=p.emp`
    for (let i = 0; i < 2; i++)
      await tx`select pg_temp.request_as('lead','requests.create',null,pg_temp.people_form()||jsonb_build_object(
        'departure_date', date_trunc('month',current_date)::date-1,
        'assignments',jsonb_build_array(jsonb_build_object('stage','common','transport','company_vehicle','vehicle_id',vehicle)),
        'reviewed_allowances',jsonb_build_array(jsonb_build_object('employee_id',traveler,'reviewed_cents','10000'))),gen_random_uuid())
        from request_tenants where n='X'`
    for (let i = 0; i < 2; i++)
      await tx`select sgi.enqueue_allowance_summaries((((now() at time zone 'America/Sao_Paulo')::date+time '08:00') at time zone 'America/Sao_Paulo'))`
  })
  created = true
  const actors =
    await sql`select p.label,u.email from request_users p join auth.users u on u.id=p.subject where p.n='X' and p.label in ('lead','finance')`
  const address = (label: string) => z.email().parse(actors.find((p) => p.label === label)?.email)
  const lead = address('lead'),
    evaluator = address('finance')
  await consume([lead, evaluator])
  const summary = await received(evaluator)
  assert.deepEqual(
    summary.map((m) => m.Subject),
    ['Resumo de decisões de verba pendentes'],
  )
  const allowances =
    await sql`select id from sgi.allowances where org_id=(select org from request_tenants where n='X') order by id`
  const reason = 'Transporte coberto pela empresa.'
  for (const [i, a] of allowances.entries()) {
    await sql`select sgi.allowance_command(sid,subject,'allowances.decide',${a.id}::uuid,${JSON.stringify(i === 0 ? { revision: 1, decision: 'reject', reason } : { revision: 1, decision: 'approve' })}::text::jsonb,gen_random_uuid()) from request_users where n='X' and label='finance'`
  }
  await consume([lead, evaluator])
  const decisions = await received(lead)
  assert.deepEqual(decisions.map((m) => m.Subject).sort(), ['Verba aprovada', 'Verba reprovada'])
  const rejected = decisions.find((m) => m.Subject === 'Verba reprovada')!
  const detail = await fetch(mailpit + '/message/' + encodeURIComponent(rejected.ID), {
    redirect: 'error',
  })
  assert.equal(detail.status, 200)
  assert.ok(
    z
      .object({ Text: z.string() })
      .parse(await detail.json())
      .Text.includes(reason),
  )
  const refs =
    await sql`select a.provider_ref from sgi.fleet_delivery_attempts a join request_tenants t on t.org=a.org_id where a.result='accepted'`
  assert.deepEqual(
    refs.map((a) => a.provider_ref).sort(),
    [...decisions, ...summary].map((m) => m.ID).sort(),
  )
  const [inbox] =
    await sql`select sgi.workspace_notifications_v2(sid,subject,'list',null) as notices from request_users where n='X' and label='lead'`
  const rows = z
    .array(z.object({ source: z.literal('allowance'), reason: z.string().nullable() }))
    .length(2)
    .parse(inbox?.notices)
  assert.ok(rows.some((n) => n.reason === reason))
  console.log(
    'Mailpit local: duas decisões nos dois canais, motivo conferido, um resumo para duas pendências e três IDs de aceite encontrados nas caixas.',
  )
} finally {
  if (created)
    await sql`update sgi.companies set status='suspended',generation=generation+1 where id in (select org from request_tenants) and status='active'`
  await sql.end()
}
