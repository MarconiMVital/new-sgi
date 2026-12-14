import { media, synthetic, version } from '../_shared/fixture.ts'
import { renderPdf } from '../report-pdf/render.ts'
import { renderWorkbook } from '../report-xlsx/render.ts'

// Amostra sintética pequena. Nenhum acesso à rede, ao banco ou às credenciais.
const snapshot = synthetic(100)
const [pdf, xlsx] = await Promise.all([renderPdf(snapshot), renderWorkbook(snapshot)])
const sample = {
  version,
  ...snapshot,
  downloads: {
    pdf: `data:${media.pdf};base64,${btoa(String.fromCharCode(...pdf))}`,
    xlsx: `data:${media.xlsx};base64,${btoa(String.fromCharCode(...xlsx))}`,
  },
}
const path = '../../lib/fixtures/report.json'
if (Deno.args[0] === '--check') {
  const onDisk = JSON.parse(await Deno.readTextFile(path))
  if (JSON.stringify(onDisk) !== JSON.stringify(sample)) {
    throw new Error('Execute npm run reports:sample para atualizar a amostra')
  }
} else {
  await Deno.mkdir('../../lib/fixtures', { recursive: true })
  await Deno.writeTextFile(path, JSON.stringify(sample, null, 2) + '\n')
}
