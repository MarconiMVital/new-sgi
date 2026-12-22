import { strToU8, zipSync } from 'fflate'
import { columns, decimal, type Snapshot, version } from '../_shared/fixture.ts'

const sheetNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const relNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packageNS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
const styles = `<styleSheet xmlns="${sheetNS}">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;R$&quot; #,##0.00"/></numFmts>
  <fonts count="3">
    <font><sz val="11"/><color rgb="FF162C30"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="12"/><color rgb="FF104D52"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF104D52"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE5F2EF"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="4">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="164" fontId="2" fillId="3" borderId="0" xfId="0" applyFill="1" applyFont="1" applyNumberFormat="1"/>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

// Dados textuais ficam em inlineStr, inclusive se começarem por sinal de fórmula.
function label(ref: string, text: string, style = 0) {
  const value = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t>${value}</t></is></c>`
}

export function renderWorkbook({ entries, total }: Snapshot) {
  const last = entries.length + 3
  const sheet = `<worksheet xmlns="${sheetNS}">
  <sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>${
    [12, 19, 22, 30, 26].map((width, i) =>
      `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`
    ).join('')
  }</cols>
  <sheetData>
    <row r="1" ht="25" customHeight="1">${
    label('A1', 'SGI   /   Rateio por projeto   /   Novembro de 2026   /   ' + version, 1)
  }</row>
    <row r="2" ht="23" customHeight="1">${label('A2', 'Dados sintéticos · Sem valor contábil', 3)}${
    label('D2', 'Total da versão', 3)
  }<c r="E2" s="3"><v>${decimal(total)}</v></c></row>
    <row r="3" ht="22" customHeight="1">${
    columns.map((name, i) => label('ABCDE'.charAt(i) + '3', name, 1)).join('')
  }</row>
    ${
    entries.map(({ item, date, project, source, cents }) => {
      const r = item + 3
      return `<row r="${r}"><c r="A${r}"><v>${item}</v></c>${label('B' + r, date)}${
        label('C' + r, project)
      }${label('D' + r, source)}<c r="E${r}" s="2"><v>${decimal(cents)}</v></c></row>`
    }).join('')
  }
  </sheetData>
  <autoFilter ref="A3:E${last}"/>
  <mergeCells count="2"><mergeCell ref="A1:E1"/><mergeCell ref="A2:C2"/></mergeCells>
</worksheet>`
  const files = {
    '[Content_Types].xml': strToU8(
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>
    </Types>`,
    ),
    '_rels/.rels': strToU8(
      `<Relationships xmlns="${packageNS}"><Relationship Id="rId1" Type="${relNS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    'xl/workbook.xml': strToU8(
      `<workbook xmlns="${sheetNS}" xmlns:r="${relNS}"><sheets><sheet name="Rateio" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<Relationships xmlns="${packageNS}"><Relationship Id="rId1" Type="${relNS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${relNS}/styles" Target="styles.xml"/></Relationships>`,
    ),
    'xl/styles.xml': strToU8(styles),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  }
  // A data dos membros do ZIP é fixa para que reprocessar a versão preserve os bytes.
  return zipSync(files, { level: 4, mtime: new Date(2000, 0, 1) })
}
