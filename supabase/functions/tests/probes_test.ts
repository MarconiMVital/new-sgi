import { strict as assert } from 'node:assert'
import { PDFDocument } from 'pdf-lib'
import { strFromU8, unzipSync } from 'fflate'
import { decimal, media, money, synthetic, version } from '../_shared/fixture.ts'
import { reportProbe } from '../_shared/handler.ts'
import { perPage, renderPdf } from '../report-pdf/render.ts'
import { renderWorkbook } from '../report-xlsx/render.ts'

const key = crypto.randomUUID()
const env = new Map([['SGI_ENV', 'local'], ['SGI_REPORT_PROBE_KEY', key]])
function sample(body: unknown = { rows: 100 }, token: string = key) {
  return new Request('http://localhost/report', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sgi-probe-key': token },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

Deno.test('A prova só aceita chave privada e volumes sintéticos conhecidos', async () => {
  const fail = (): never => {
    throw new Error('renderização indevida')
  }
  for (
    const values of [
      new Map(),
      new Map([['SGI_ENV', 'production'], ['SGI_REPORT_PROBE_KEY', key]]),
      new Map([['SGI_ENV', 'local'], ['SGI_REPORT_PROBE_KEY', 'curta']]),
    ]
  ) {
    assert.equal((await reportProbe('pdf', fail, values)(sample())).status, 404)
  }
  const handler = reportProbe('pdf', fail, env)
  assert.equal((await handler(new Request('http://localhost'))).status, 405)
  assert.equal((await handler(sample(undefined, 'incorreta'))).status, 403)
  for (
    const invalid of [
      { rows: 0 },
      { rows: 9999 },
      { rows: '100' },
      { rows: 100, org_id: 'A' },
      {},
      '{',
      ' '.repeat(150) + '{"rows":100}',
    ]
  ) {
    assert.equal((await handler(sample(invalid))).status, 400)
  }
  assert.equal(
    (await handler(
      new Request('http://localhost', {
        method: 'POST',
        headers: { 'x-sgi-probe-key': key },
        body: '{}',
      }),
    )).status,
    400,
  )
})

Deno.test('Centavos são exatos nos totais e na apresentação', () => {
  assert.equal(money(1), '0,01')
  assert.equal(money(100001), '1.000,01')
  assert.equal(decimal(39552), '395.52')
  assert.equal(synthetic(100).total, 4430850)
  assert.equal(synthetic(10000).total, 485241000)
})

Deno.test('PDF abre, preserva a versão e termina com uma página parcial', async () => {
  const output = await renderPdf(synthetic(100))
  const pdf = await PDFDocument.load(output)
  assert.equal(pdf.getPageCount(), Math.ceil(100 / perPage))
  assert.ok(pdf.getTitle()?.includes(version))
  assert.deepEqual(output, await renderPdf(synthetic(100)))
})

Deno.test('XLSX preserva linhas, total e valores, sem executar células como fórmulas', () => {
  const snapshot = synthetic(100)
  const files = unzipSync(renderWorkbook(snapshot))
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!)
  assert.ok(sheet.includes(version))
  assert.equal((sheet.match(/<row /g) ?? []).length, 103)
  assert.ok(sheet.includes('<v>44308.50</v>'))
  for (const row of snapshot.entries) {
    assert.ok(sheet.includes(`<c r="E${row.item + 3}" s="2"><v>${decimal(row.cents)}</v></c>`))
  }
  const custom = { ...snapshot, entries: [{ ...snapshot.entries[0]!, project: '=1+1<&>' }] }
  const xml = strFromU8(unzipSync(renderWorkbook(custom))['xl/worksheets/sheet1.xml']!)
  assert.ok(xml.includes('<t>=1+1&lt;&amp;&gt;</t>'))
  assert.ok(!xml.includes('<f>'))
})

Deno.test('Gerações paralelas preservam o par e cada nova tentativa devolve os mesmos bytes', async () => {
  const pdf = reportProbe('pdf', renderPdf, env)
  const xlsx = reportProbe('xlsx', renderWorkbook, env)
  const [one, two, another] = await Promise.all([
    pdf(sample()),
    xlsx(sample()),
    xlsx(sample({ rows: 500 })),
  ])
  for (const [res, format] of [[one, 'pdf'], [two, 'xlsx']] as const) {
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('content-type'), media[format])
    assert.equal(res.headers.get('cache-control'), 'private, no-store')
    assert.equal(res.headers.get('x-sgi-version'), version)
    assert.equal(res.headers.get('x-sgi-total-cents'), '4430850')
    assert.match(res.headers.get('x-sgi-sha256') ?? '', /^[0-9a-f]{64}$/)
  }
  assert.notEqual(another.headers.get('x-sgi-total-cents'), two.headers.get('x-sgi-total-cents'))
  assert.deepEqual(await two.bytes(), await (await xlsx(sample())).bytes())
})

Deno.test('Uma falha do formato mantém a resposta vazia e permite retomar a parte que falhou', async () => {
  let attempts = 0
  const xlsx = reportProbe('xlsx', (snapshot) => {
    if (++attempts === 1) throw new Error('conteúdo protegido')
    return renderWorkbook(snapshot)
  }, env)
  const error = await xlsx(sample())
  assert.equal(error.status, 500)
  assert.equal(await error.text(), '')
  const recovered = await xlsx(sample())
  assert.equal(recovered.status, 200)
  assert.deepEqual(await recovered.bytes(), renderWorkbook(synthetic(100)))
})
