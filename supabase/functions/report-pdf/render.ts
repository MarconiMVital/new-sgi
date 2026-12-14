import { PDFDocument, type PDFFont, PDFName, StandardFonts } from 'pdf-lib'
import { columns, money, type Snapshot, version } from '../_shared/fixture.ts'

export const perPage = 31
const positions = [45, 100, 200, 300, 479]
const teal = '0.063 0.302 0.322'
const ink = '0.086 0.173 0.188'
const muted = '0.322 0.408 0.416'

// Um único bloco de texto por coluna. Só entram os caracteres codificados pela fonte.
function text(font: PDFFont, size: number, x: number, y: number, rows: string[], color = ink) {
  const operators = rows.map((value) => `${font.encodeText(value)} Tj T*`)
  return `BT ${color} rg /${font.name} ${size} Tf 19 TL ${x} ${y} Td ${operators.join(' ')} ET`
}

export async function renderPdf(snapshot: Snapshot) {
  const doc = await PDFDocument.create({ updateMetadata: false })
  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const mono = await doc.embedFont(StandardFonts.Courier)
  doc.setTitle(`SGI • Rateio por projeto • ${version}`)
  doc.setAuthor('SGI')
  const total = `R$ ${money(snapshot.total)}`
  const header = [
    `${teal} rg 0 831 595 11 re f`,
    text(bold, 20, 34, 793, ['SGI'], teal),
    text(bold, 11, 368, 797, ['AMOSTRA  /  DADOS SINTÉTICOS'], teal),
    text(bold, 24, 34, 746, ['Rateio por projeto']),
    text(normal, 11, 34, 726, [`Novembro de 2026   /   ${version}`], muted),
    text(bold, 10, 467, 759, ['TOTAL DA VERSÃO'], muted),
    text(bold, 16, 561 - bold.widthOfTextAtSize(total, 16), 733, [total], teal),
    '0.898 0.949 0.937 rg 34 674 527 30 re f 34 70 527 1 re f',
    ...columns.map((label, i) => text(bold, 10, positions[i]!, 685, [label], teal)),
    text(normal, 10, 34, 47, [`${snapshot.entries.length} itens   /   Sem valor contábil`], muted),
  ]
  const pageCount = Math.ceil(snapshot.entries.length / perPage)
  for (let index = 0; index < pageCount; index++) {
    const page = doc.addPage([595, 842])
    for (const font of [normal, bold, mono]) {
      page.node.setFontDictionary(PDFName.of(font.name), font.ref)
    }
    const batch = snapshot.entries.slice(index * perPage, (index + 1) * perPage)
    const content = [...header, '0.956 0.968 0.964 rg']
    for (let row = 1; row < batch.length; row += 2) {
      content.push(`34 ${651 - row * 19} 527 19 re f`)
    }
    const data = [
      batch.map((entry) => String(entry.item).padStart(5, '0')),
      batch.map((entry) => entry.date),
      batch.map((entry) => entry.project),
      batch.map((entry) => entry.source),
      batch.map((entry) => money(entry.cents).padStart(12)),
    ]
    data.forEach((values, i) =>
      content.push(text(i === 3 ? normal : mono, 10, positions[i]!, 657, values))
    )
    content.push(text(bold, 10, 455, 47, [`Página ${index + 1} de ${pageCount}`], teal))
    // Compactar antes de preparar a página seguinte reduz a memória retida por documento.
    page.node.addContentStream(doc.context.register(doc.context.flateStream(content.join('\n'))))
  }
  return doc.save({ objectsPerTick: Infinity })
}
