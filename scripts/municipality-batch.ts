// Ferramenta de publicação do operador. A consulta dos usuários usa exclusivamente o banco.
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'

const base = 'https://servicodados.ibge.gov.br/api/v1/localidades'
const state = z.object({ id: z.number().int(), sigla: z.string().regex(/^[A-Z]{2}$/) })
const city = z.object({
  id: z.number().int().min(1000000).max(9999999),
  nome: z.string().trim().min(1),
})
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
type Download = (url: string) => Promise<Buffer>

async function download(url: string) {
  const result = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60000) })
  if (!result.ok) throw new Error('O IBGE não disponibilizou a publicação completa.')
  return Buffer.from(await result.arrayBuffer())
}

export async function prepareMunicipalityBatch(version: string, read: Download = download) {
  z.string()
    .regex(/^IBGE-\d{4}-\d{2}-\d{2}$/)
    .parse(version)
  z.iso.date().parse(version.slice(5))
  const source = await read(base + '/municipios?orderBy=nome')
  const national = city.array().parse(JSON.parse(source.toString('utf8')))
  const states = state
    .array()
    .length(27)
    .parse(JSON.parse((await read(base + '/estados')).toString('utf8')))
  if (
    new Set(states.map((s) => s.sigla)).size !== states.length ||
    new Set(states.map((s) => s.id)).size !== states.length
  )
    throw new Error('Lista de UFs repetida ou incompleta.')
  const official = new Map<number, { name: string; uf: string }>()
  // Conferir uma segunda listagem oficial, por UF, antes de publicar a relação nacional.
  for (const uf of states) {
    const data = await read(base + '/estados/' + uf.id + '/municipios')
    for (const item of city
      .array()
      .nonempty()
      .parse(JSON.parse(data.toString('utf8')))) {
      if (!String(item.id).startsWith(String(uf.id)) || official.has(item.id))
        throw new Error('Código repetido ou UF divergente na listagem por estado.')
      official.set(item.id, { name: item.nome, uf: uf.sigla })
    }
  }
  if (
    national.length !== official.size ||
    new Set(national.map((c) => c.id)).size !== official.size
  )
    throw new Error('Contagem nacional divergente das listagens estaduais.')
  const rows = national
    .sort((a, b) => a.id - b.id)
    .map((item) => {
      const match = official.get(item.id)
      if (!match || match.name !== item.nome)
        throw new Error('O conteúdo oficial mudou durante a leitura.')
      return { code: String(item.id), name: item.nome, uf: match.uf }
    })
  return {
    version,
    sourceDigest: digest(source),
    recordsDigest: digest(rows.map((r) => [r.code, r.name, r.uf].join('\t')).join('\n')),
    officialCount: official.size,
    rows,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , version, mode] = process.argv
  if (!version || (mode && mode !== '--sql'))
    throw new Error('Use IBGE-AAAA-MM-DD e, para gerar a migration, --sql.')
  const { rows, ...batch } = await prepareMunicipalityBatch(version)
  if (mode === '--sql') {
    const data = Buffer.from(JSON.stringify(rows)).toString('base64')
    console.log(
      `select sgi.publish_municipality_batch('${batch.version}','${batch.sourceDigest}','${batch.recordsDigest}',${batch.officialCount},convert_from(decode('${data}','base64'),'UTF8')::jsonb);`,
    )
  } else console.log(JSON.stringify(batch))
}
