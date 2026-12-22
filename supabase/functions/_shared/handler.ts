import { z } from 'zod'
import { type Format, media, sizes, type Snapshot, synthetic, version } from './fixture.ts'

const sample = z.strictObject({ rows: z.literal(sizes) })
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }

export interface Environment {
  get(key: string): string | undefined
}
type Renderer = (input: Snapshot) => Uint8Array | Promise<Uint8Array>

function reject(status: number) {
  return new Response(null, { status, headers })
}

// Recusar corpos sem limite, inclusive quando a requisição usa transferência em blocos.
async function parse(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json') return
  const reader = request.body?.getReader()
  if (!reader) return
  const bytes = new Uint8Array(128)
  let length = 0
  while (true) {
    const chunk = await reader.read()
    if (chunk.done) break
    if (length + chunk.value.length > bytes.length) {
      await reader.cancel()
      return
    }
    bytes.set(chunk.value, length)
    length += chunk.value.length
  }
  return sample.safeParse(JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)))).data
}

// Sem habilitação explícita em desenvolvimento o endpoint não existe para o solicitante.
export function reportProbe(format: Format, render: Renderer, environment: Environment = Deno.env) {
  return async (request: Request): Promise<Response> => {
    const env = environment.get('SGI_ENV')
    const key = environment.get('SGI_REPORT_PROBE_KEY')
    if ((env !== 'local' && env !== 'development') || !key || key.length < 32) return reject(404)
    if (request.method !== 'POST') return reject(405)
    if (request.headers.get('x-sgi-probe-key') !== key) return reject(403)
    let input
    try {
      input = await parse(request)
    } catch {
      return reject(400)
    }
    if (!input) return reject(400)
    try {
      const snapshot = synthetic(input.rows)
      const bytes = new Uint8Array(await render(snapshot))
      const digest = await crypto.subtle.digest('SHA-256', bytes)
      return new Response(bytes, {
        headers: {
          ...headers,
          'Content-Type': media[format],
          'Content-Disposition': `attachment; filename="${version}-${input.rows}.${format}"`,
          'X-SGI-Version': version,
          'X-SGI-Total-Cents': String(snapshot.total),
          'X-SGI-SHA256': Array.from(
            new Uint8Array(digest),
            (byte) => byte.toString(16).padStart(2, '0'),
          ).join(''),
        },
      })
    } catch {
      console.error('Falha ao renderizar amostra sintética', { format, rows: input.rows })
      return reject(500)
    }
  }
}
