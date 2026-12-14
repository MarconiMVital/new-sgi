import { z } from 'zod'
import { type Format, type Size, sizes } from '../_shared/fixture.ts'

const measurement = z.strictObject({
  format: z.enum(['pdf', 'xlsx']),
  rows: z.literal(sizes),
  ms: z.number().nonnegative(),
  cpuMs: z.number().nonnegative(),
  rssMiB: z.number().positive(),
  bytes: z.int().positive(),
  cents: z.int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
})

async function measure(format: Format, rows: Size) {
  // Cada formato roda em um processo Deno limpo, como tarefas independentes.
  const cmd = new Deno.Command('deno', {
    args: [
      'run',
      '--cached-only',
      '--frozen',
      '--allow-write=../../artifacts',
      'tests/measure.ts',
      format,
      String(rows),
    ],
    stdout: 'piped',
    stderr: 'inherit',
  })
  const result = await cmd.output()
  if (!result.success) throw Error(`Não foi possível medir ${format} de ${rows} linhas`)
  const sample = measurement.parse(JSON.parse(new TextDecoder().decode(result.stdout)))
  if (sample.format !== format || sample.rows !== rows) throw Error('Medição divergente')
  return sample
}

await Deno.mkdir('../../artifacts/reports', { recursive: true })
const results = []
const count = z.coerce.number().int().min(1).max(100).parse(Deno.args[0] ?? 3)
for (const rows of sizes) {
  const pairs = []
  for (let run = 0; run < count; run++) {
    const start = performance.now()
    const [pdf, xlsx] = await Promise.all([measure('pdf', rows), measure('xlsx', rows)])
    const ms = performance.now() - start
    if (pdf.cents !== xlsx.cents) throw Error('Diferença entre os totais do par')
    if (pairs[0] && (pdf.sha256 !== pairs[0].pdf.sha256 || xlsx.sha256 !== pairs[0].xlsx.sha256)) {
      throw Error('O replay alterou um dos arquivos')
    }
    pairs.push({ pdf, xlsx, ms })
  }
  const p95 = pairs.map((p) => p.ms).sort((a, b) => a - b)[Math.ceil(count * 0.95) - 1]!
  results.push({ rows, p95, pairs })
  console.log(`${rows} linhas · ${count} pares · p95 local ${p95.toFixed(1)} ms`)
}
await Deno.writeTextFile(
  '../../artifacts/reports/summary.json',
  JSON.stringify({ deno: Deno.version.deno, results }, null, 2) + '\n',
)
