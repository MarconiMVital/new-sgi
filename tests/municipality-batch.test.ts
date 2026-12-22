import { expect, test } from 'vitest'
import { prepareMunicipalityBatch } from '../scripts/municipality-batch'

const states =
  '11RO 12AC 13AM 14RR 15PA 16AP 17TO 21MA 22PI 23CE 24RN 25PB 26PE 27AL 28SE 29BA 31MG 32ES 33RJ 35SP 41PR 42SC 43RS 50MS 51MT 52GO 53DF'
    .split(' ')
    .map((s) => ({ id: Number(s.slice(0, 2)), sigla: s.slice(2) }))
const rows = states.map(({ id }) => ({ id: id * 100000 + 1, nome: 'Município ' + id }))
function official(national: typeof rows, stateRows = rows) {
  return async (url: string) =>
    Buffer.from(
      JSON.stringify(
        url.endsWith('/estados')
          ? states
          : url.includes('orderBy')
            ? national
            : stateRows.filter((c) => url.endsWith('/' + String(c.id).slice(0, 2) + '/municipios')),
      ),
    )
}
test('compara o lote nacional com as listagens estaduais e conserva a projeção em ordem de código', async () => {
  const a = await prepareMunicipalityBatch('IBGE-2026-12-21', official(rows))
  const b = await prepareMunicipalityBatch('IBGE-2026-12-21', official([...rows].reverse()))
  expect(a.officialCount).toBe(rows.length)
  expect(a.recordsDigest).toBe(b.recordsDigest)
  expect(a.sourceDigest).not.toBe(b.sourceDigest)
})
test('recusa lote truncado, código duplicado, divergência de nome ou versão inválida', async () => {
  for (const national of [
    rows.slice(1),
    [rows[1]!, ...rows.slice(1)],
    rows.map((c) => ({ ...c, nome: 'Alterado' })),
  ])
    await expect(prepareMunicipalityBatch('IBGE-2026-12-21', official(national))).rejects.toThrow()
  await expect(prepareMunicipalityBatch('IBGE-2026-02-30', official(rows))).rejects.toThrow()
})
