// Integração EXCLUSIVAMENTE local. O orquestrador de teste usa o socket Docker
// para simular a retirada de IDs da fila. As duas renderizações rodam no Edge Runtime.
import { z } from 'zod'
import { type Format, media, type Size, sizes, synthetic, version } from '../_shared/fixture.ts'

function check(pass: boolean, message: string): asserts pass {
  if (!pass) throw new Error(message)
}

const local = 'http://127.0.0.1:55421'
const input = (await new Response(Deno.stdin.readable).text()).split('\n')
const value = (key: string) =>
  input.find((line) => line.startsWith(key + '='))?.slice(key.length + 1).replace(/^"|"$/g, '')
const anon = value('ANON_KEY')
const service = value('SERVICE_ROLE_KEY')
const probe = Deno.env.get('SGI_REPORT_PROBE_KEY')
check(value('API_URL') === local && !!anon && !!service, 'Inicie o Supabase local do SGI')
check(
  Deno.env.get('SGI_ENV') === 'local' && !!probe && probe.length >= 32,
  'Habilite a prova local',
)
const runs = z.coerce.number().int().min(1).max(50).parse(Deno.args[0] ?? 1)
const name = 'probe_' + crypto.randomUUID().replaceAll('-', '')
const objects: string[] = []
const expectedHashes = new Map<string, string>()

// Encerrar as duas operações antes da limpeza, mesmo se uma delas falhar.
async function finish<T>(operations: Promise<T>[]) {
  const completed = await Promise.allSettled(operations)
  return completed.map((result) => {
    if (result.status === 'rejected') throw result.reason
    return result.value
  })
}

async function sql(query: string) {
  // Apenas instruções estáticas com nomes e IDs gerados e validados neste processo.
  const res = await new Deno.Command('docker', {
    args: [
      'exec',
      'supabase_db_new-sgi',
      'psql',
      '-XAtq',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-c',
      query,
    ],
    stdout: 'piped',
    stderr: 'piped',
  }).output()
  check(res.success, 'Falhou a operação de fila local')
  return new TextDecoder().decode(res.stdout).trim()
}

async function storage(
  path: string,
  method = 'GET',
  body?: BodyInit,
  type = 'application/json',
  key = service,
) {
  const response = await fetch(local + '/storage/v1/' + path, {
    method,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    headers: { 'content-type': type, apikey: key!, authorization: 'Bearer ' + key },
  })
  if (method !== 'GET') {
    await response.body?.cancel()
    check(response.ok, `Storage local: ${method} ${path} (${response.status})`)
  }
  return response
}

function invoke(
  format: Format,
  rows: Size,
  mode: 'authorized' | 'anonymous' | 'invalid' = 'authorized',
) {
  return fetch(local + '/functions/v1/report-' + format, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
    headers: {
      'content-type': 'application/json',
      ...(mode === 'anonymous' ? {} : { authorization: 'Bearer ' + anon }),
      'x-sgi-probe-key': mode === 'invalid' ? 'invalid' : probe!,
    },
    body: JSON.stringify({ rows }),
  })
}

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('')
}

const ticket = z.object({
  msg_id: z.int().positive(),
  read_ct: z.int().positive(),
  message: z.strictObject({ id: z.uuid() }),
})
async function reserve(count: number) {
  const json = await sql(
    `select coalesce(json_agg(r),'[]') from pgmq.read('${name}',60,${count}) r;`,
  )
  return z.array(ticket).length(count).parse(JSON.parse(json))
}

async function runPair(rows: Size, retry: boolean) {
  const formats = ['pdf', 'xlsx'] as const
  const work = new Map<string, Format>(formats.map((format) => [crypto.randomUUID(), format]))
  const expected = String(synthetic(rows).total)
  const start = performance.now()
  await sql(
    [...work.keys()].map((id) => `select pgmq.send('${name}','{"id":"${id}"}'::jsonb);`).join(' '),
  )
  const tasks = await reserve(2)
  check(new Set(tasks.map((item) => item.message.id)).size === 2, 'ID duplicado')
  async function deliver(job: z.infer<typeof ticket>) {
    const format = work.get(job.message.id)
    check(!!format, 'ID de trabalho desconhecido')
    const fail = retry && format === 'xlsx' && job.read_ct === 1
    const response = await invoke(format, rows, fail ? 'invalid' : 'authorized')
    if (fail) {
      await response.body?.cancel()
      check(response.status === 403, 'Chave inválida não foi recusada')
      await sql(`select pgmq.set_vt('${name}',${job.msg_id},0);`)
      return
    }
    check(response.ok, `Falha na função ${format} (${response.status})`)
    const bytes = await response.bytes()
    const sha = await digest(bytes)
    const key = rows + '.' + format
    check((expectedHashes.get(key) ?? sha) === sha, 'O conteúdo mudou entre tentativas')
    expectedHashes.set(key, sha)
    check(
      sha === response.headers.get('x-sgi-sha256') &&
        response.headers.get('x-sgi-version') === version &&
        response.headers.get('x-sgi-total-cents') === expected,
      'Versão, integridade ou total divergente',
    )
    const path = name + '/' + job.message.id + '.' + format
    await storage('object/' + path, 'POST', bytes, media[format])
    objects.push(path.slice(name.length + 1))
    check(
      await sql(`select pgmq.archive('${name}',${job.msg_id});`) === 't',
      'Falha ao concluir a tarefa',
    )
    return { path, sha, format }
  }

  const results = await finish(tasks.map(deliver))
  if (retry) {
    const [pending] = await reserve(1)
    check(
      !!pending && pending.read_ct === 2 && work.get(pending.message.id) === 'xlsx',
      'Retomada incorreta',
    )
    results.push(await deliver(pending))
  }
  const ms = performance.now() - start
  const ready = results.filter((record) => record !== undefined)
  check(new Set(ready.map((record) => record.format)).size === 2, 'Par incompleto')
  await finish(ready.map(async ({ path, sha }) => {
    if (retry) {
      for (const mode of ['public', 'authenticated']) {
        const denied = await storage(
          'object/' + mode + '/' + path,
          'GET',
          undefined,
          undefined,
          anon,
        )
        await denied.body?.cancel()
        check([400, 401, 403, 404].includes(denied.status), 'Leitura indevida de arquivo privado')
      }
    }
    await finish(Array.from({ length: 2 }, async () => {
      const read = await storage('object/authenticated/' + path)
      check(read.ok && await digest(await read.bytes()) === sha, 'Cópia privada divergente')
    }))
  }))
  return ms
}

for (const format of ['pdf', 'xlsx'] as const) {
  const denied = await invoke(format, 100, 'anonymous')
  await denied.body?.cancel()
  check(denied.status === 401, 'O gateway aceitou chamada anônima')
}

await storage('bucket', 'POST', JSON.stringify({ id: name, name, public: false }))
try {
  await sql(`select pgmq.create('${name}');`)
  try {
    await runPair(100, true)
    console.log('Acesso anônimo negado. Falha isolada e retomada do XLSX verificadas.')
    for (const rows of sizes) {
      const times: number[] = []
      for (let attempt = 0; attempt < runs; attempt++) times.push(await runPair(rows, false))
      const p95 = times.sort((a, b) => a - b)[Math.ceil(runs * 0.95) - 1]!
      console.log(
        `${rows} linhas · ${runs} par(es) · ${
          runs === 1 ? 'tempo' : 'p95'
        } local com fila e Storage ${p95.toFixed(1)} ms`,
      )
    }
  } finally {
    await sql(`select pgmq.drop_queue('${name}');`)
  }
} finally {
  if (objects.length) {
    await storage('object/' + name, 'DELETE', JSON.stringify({ prefixes: objects }))
  }
  await storage('bucket/' + name, 'DELETE')
}
