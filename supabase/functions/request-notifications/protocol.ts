import { PDFDocument, StandardFonts } from 'pdf-lib'
import { z } from 'zod'
import { noticeHandler } from '../_shared/business-notice.ts'
import { boundedBody, type FileEnvironment, fileProject } from '../_shared/files.ts'

const party = z.strictObject({ id: z.uuid(), name: z.string() })
const snapshot = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  issued_at: z.iso.datetime({ offset: true }),
  created_by_name: z.string(),
  creation_mode: z.enum(['submitted', 'direct']),
  origin: z.string(),
  destination: z.string(),
  departure_date: z.iso.date(),
  shipment: z.strictObject({
    sender: party,
    recipient: party,
    protocol_id: z.uuid(),
    transport_need: z.string(),
    shipment_notes: z.string().nullable(),
    items: z.array(z.strictObject({ description: z.string(), quantity: z.int().positive() })).min(
      1,
    ),
    attachments: z.array(party),
  }),
})

export async function renderProtocol(value: unknown) {
  const s = snapshot.parse(value)
  const doc = await PDFDocument.create({ updateMetadata: false })
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const supported = new Set(font.getCharacterSet())
  const packet = s.shipment
  const heading = 'Protocolo de envio de materiais'
  doc.setTitle(heading)
  doc.setCreationDate(new Date(s.issued_at))
  doc.setModificationDate(new Date(s.issued_at))
  const rows = [
    heading,
    s.id,
    'Revisão ' + s.revision,
    'Emissão: ' + new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'medium',
      timeZone: 'America/Sao_Paulo',
    }).format(new Date(s.issued_at)),
    (s.creation_mode === 'direct' ? 'Criado pelo Gestor Geral: ' : 'Solicitante: ') +
    s.created_by_name,
    'Remetente: ' + packet.sender.name,
    'Destinatário: ' + packet.recipient.name,
    'Origem: ' + s.origin,
    'Destino: ' + s.destination,
    'Saída: ' + s.departure_date.split('-').reverse().join('/'),
    'Necessidade de transporte: ' + packet.transport_need,
    'Materiais',
    ...packet.items.map((item) => item.quantity + ' × ' + item.description),
    ...(packet.shipment_notes ? ['Observações: ' + packet.shipment_notes] : []),
    ...packet.attachments.map((attachment) => 'Anexo: ' + attachment.name),
  ]
  let page = doc.addPage([595, 842]), y = 791
  const write = (line: string) => {
    if (y < 49) {
      page = doc.addPage([595, 842])
      y = 791
    }
    page.drawText(line, { font, size: 11, x: 36, y })
    y -= 16
  }
  for (const row of rows) {
    let line = '', width = 0
    for (const char of row.normalize('NFC')) {
      if (char === '\n') {
        write(line)
        line = ''
        width = 0
        continue
      }
      const code = char.codePointAt(0)!
      const glyph = supported.has(code)
        ? char
        : code < 32
        ? ' '
        : '[U+' + code.toString(16).toUpperCase() + ']'
      const increment = font.widthOfTextAtSize(glyph, 11)
      if (width + increment > 523) {
        write(line)
        line = ''
        width = 0
      }
      line += glyph
      width += increment
    }
    write(line)
  }
  return doc.save()
}

export function protocolWorker(env: FileEnvironment, send: typeof fetch = fetch) {
  return noticeHandler(env, send, async (_local, rpc) => {
    const job = z.strictObject({ lease: z.uuid(), snapshot }).nullable().parse(
      await (await rpc('sgi_claim_protocol_render', {})).json(),
    )
    if (!job) return
    const target = job.snapshot.id
    const lease = { target, lease_id: job.lease }
    const bytes = new Uint8Array(await renderProtocol(job.snapshot))
    if (!z.boolean().parse(await (await rpc('sgi_protocol_render_authorized', lease)).json())) {
      return
    }
    const { base } = fileProject(env)
    const key = z.string().min(1).parse(env.get('SUPABASE_SERVICE_ROLE_KEY'))
    const headers = { Authorization: 'Bearer ' + key, apikey: key }
    const path = '/storage/v1/object/sgi-documents/protocols/' + target + '.pdf'
    const options = { redirect: 'error' as const, signal: AbortSignal.timeout(8000) }
    const written = await send(new URL(path, base), {
      ...options,
      method: 'POST',
      body: bytes,
      headers: { ...headers, 'Content-Type': 'application/pdf', 'x-upsert': 'false' },
    })
    if (!written.ok) {
      // O upload pode ter terminado antes de uma perda da resposta ou do lease.
      const duplicate = z.object({
        statusCode: z.coerce.number().optional(),
        error: z.string().optional(),
      })
        .safeParse(await written.json().catch(() => null))
      if (
        written.status !== 409 &&
        !(duplicate.success &&
          (duplicate.data.statusCode === 409 || duplicate.data.error === 'Duplicate'))
      ) {
        throw new Error('Falha ao gravar protocolo')
      }
      const stored = await send(new URL(path, base), { ...options, headers })
      if (!stored.ok) throw new Error('Falha ao conferir protocolo')
      const previous = await boundedBody(stored, bytes.length)
      if (previous.length !== bytes.length || !previous.every((byte, i) => byte === bytes[i])) {
        throw new Error('Documento divergente')
      }
    }
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    const digest = Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')
    if (
      !z.boolean().parse(
        await (await rpc('sgi_finish_protocol_render', { ...lease, digest })).json(),
      )
    ) {
      throw new Error('Não foi possível confirmar o protocolo')
    }
  })
}
