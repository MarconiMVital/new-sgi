import { cpuUsage } from 'node:process'
import { z } from 'zod'
import { sizes } from '../_shared/fixture.ts'
import { reportProbe } from '../_shared/handler.ts'

const [format, rows] = z.tuple([z.enum(['pdf', 'xlsx']), z.coerce.number().pipe(z.literal(sizes))])
  .parse(Deno.args)
const render = format === 'pdf'
  ? (await import('../report-pdf/render.ts')).renderPdf
  : (await import('../report-xlsx/render.ts')).renderWorkbook
const key = crypto.randomUUID()
const environment = new Map([['SGI_ENV', 'local'], ['SGI_REPORT_PROBE_KEY', key]])
const handle = reportProbe(format, render, environment)
const cpu = cpuUsage()
const start = performance.now()
const response = await handle(
  new Request('http://localhost/benchmark', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sgi-probe-key': key },
    body: JSON.stringify({ rows }),
  }),
)
if (!response.ok) throw Error(`Falha local no formato ${format}, HTTP ${response.status}`)
const bytes = await response.bytes()
const ms = performance.now() - start
const usage = cpuUsage(cpu)
const rss = Deno.memoryUsage().rss
await Deno.writeFile(`../../artifacts/reports/sgi-${rows}.${format}`, bytes)
console.log(JSON.stringify({
  format,
  rows,
  ms,
  cpuMs: (usage.user + usage.system) / 1000,
  rssMiB: rss / 1048576,
  bytes: bytes.byteLength,
  cents: Number(response.headers.get('x-sgi-total-cents')),
  sha256: response.headers.get('x-sgi-sha256'),
}))
