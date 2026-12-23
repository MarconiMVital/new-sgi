import { strict as assert } from 'node:assert'
import { PDFDocument } from 'pdf-lib'
import { protocolWorker, renderProtocol } from '../request-notifications/protocol.ts'

const id = crypto.randomUUID()
const data = {
  id,
  revision: 3,
  issued_at: '2026-12-23T09:00:00-03:00',
  created_by_name: 'Jane Silva',
  creation_mode: 'direct',
  origin: 'São Paulo / SP',
  destination: 'Campinas / SP',
  departure_date: '2026-12-23',
  shipment: {
    sender: { id: crypto.randomUUID(), name: 'Ana' },
    recipient: { id: crypto.randomUUID(), name: 'André' },
    protocol_id: id,
    transport_need: 'Compartimento fechado',
    shipment_notes: null,
    items: [{ description: 'Caixas de peças', quantity: 30 }],
    attachments: [],
  },
}
const env = new Map(Object.entries({
  SGI_ENV: 'local',
  SUPABASE_URL: 'http://127.0.0.1:55421',
  SUPABASE_SERVICE_ROLE_KEY: 'mock',
  SGI_JOB_SECRET: 's'.repeat(32),
}))

Deno.test('o protocolo gerado é um PDF estável, pagina entradas extensas e rejeita dados financeiros', async () => {
  const long = {
    ...data,
    shipment: {
      ...data.shipment,
      items: Array(200).fill({ description: 'Equipamento de medição', quantity: 3 }),
    },
  }
  const bytes = await renderProtocol(long)
  assert.deepEqual(bytes, await renderProtocol(long))
  assert((await PDFDocument.load(bytes)).getPageCount() > 2)
  await assert.rejects(renderProtocol({ ...data, allowances: [] }))
})

Deno.test('revalida o lease e concilia o objeto imutável antes de concluir a geração', async () => {
  for (const mode of ['create', 'resume', 'changed', 'revoked', 'noJob']) {
    const urls: string[] = []
    const bytes = new Uint8Array(await renderProtocol(data))
    const handler = protocolWorker(env, async (url, init) => {
      const path = new URL(String(url)).pathname
      urls.push(path)
      if (path.endsWith('sgi_claim_protocol_render')) {
        return Response.json(
          mode === 'noJob' ? null : { lease: crypto.randomUUID(), snapshot: data },
        )
      }
      if (path.endsWith('sgi_protocol_render_authorized')) return Response.json(mode !== 'revoked')
      if (path.endsWith('sgi_finish_protocol_render')) {
        const args = await new Response(String(init?.body)).json()
        assert.match(args.digest, /^[0-9a-f]{64}$/)
        return Response.json(true)
      }
      assert.equal(path, '/storage/v1/object/sgi-documents/protocols/' + id + '.pdf')
      if (init?.method === 'POST') {
        assert.deepEqual(init.body, bytes)
        return mode === 'create'
          ? Response.json({})
          : Response.json({ error: 'Duplicate' }, { status: 400 })
      }
      return new Response(mode === 'changed' ? new Uint8Array([0]) : bytes)
    })
    const response = await handler(
      new Request('http://localhost/?job=protocol', {
        method: 'POST',
        headers: { 'x-sgi-job-secret': 's'.repeat(32) },
      }),
    )
    assert.equal(response.status, mode === 'changed' ? 503 : 204)
    assert.equal(
      urls.some((url) => url.endsWith('sgi_finish_protocol_render')),
      mode === 'create' || mode === 'resume',
    )
    if (mode === 'revoked' || mode === 'noJob') {
      assert(!urls.some((url) => url.includes('/storage/')))
    }
  }
})
