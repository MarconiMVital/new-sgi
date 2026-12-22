import { Buffer } from 'node:buffer'
import { Readable } from 'node:stream'
import { createInflate } from 'node:zlib'
import CrcCalculator from 'pngjs/crc'

const channels = new Map([[0, 1], [2, 3], [3, 1], [4, 2], [6, 4]])
const adam7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const
function invalid(): never {
  throw new Error('PNG inválido')
}

// Acima do orçamento de rasterização, ler amostras descomprimidas por blocos.
// Cada linha (inclusive em Adam7) começa com filtro 0–4 e tem comprimento determinado pelo IHDR.
export async function validatePngStructure(bytes: Uint8Array) {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (
    data.length < 45 || data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    data.readUInt32BE(8) !== 13 || data.toString('ascii', 12, 16) !== 'IHDR'
  ) invalid()
  const width = data.readUInt32BE(16),
    height = data.readUInt32BE(20),
    depth = data[24]!,
    color = data[25]!
  const components = channels.get(color)
  if (
    !width || !height || width > 0x7fffffff || height > 0x7fffffff || !components ||
    ![1, 2, 4, 8, 16].includes(depth) || (color === 3 && depth === 16) ||
    (color !== 0 && color !== 3 && depth < 8) || data[26] !== 0 || data[27] !== 0 || data[28]! > 1
  ) invalid()
  const compressed = Buffer.allocUnsafe(data.length)
  let hasImageData = false
  let palette = false, ended = false, afterData = false, compressedLength = 0
  for (let offset = 8; offset < data.length;) {
    if (offset + 12 > data.length) invalid()
    const size = data.readUInt32BE(offset), start = offset + 8, end = start + size
    if (
      end + 4 > data.length ||
      (CrcCalculator.crc32(data.subarray(offset + 4, end)) >>> 0) !== data.readUInt32BE(end)
    ) {
      invalid()
    }
    const type = data.toString('latin1', offset + 4, start)
    if (!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type)) invalid()
    if (hasImageData && type !== 'IDAT') afterData = true
    switch (type) {
      case 'IHDR':
        if (offset !== 8) invalid()
        break
      case 'PLTE':
        if (
          palette || hasImageData || !size || size > 768 || size % 3 || color === 0 ||
          color === 4 ||
          (color === 3 && size / 3 > 2 ** depth)
        ) invalid()
        palette = true
        break
      case 'IDAT':
        if (afterData || (color === 3 && !palette)) invalid()
        hasImageData = true
        data.copy(compressed, compressedLength, start, end)
        compressedLength += size
        break
      case 'IEND':
        if (!compressedLength || size || end + 4 !== data.length) invalid()
        ended = true
        break
      default:
        if (type[0] === type[0]?.toUpperCase()) invalid()
    }
    offset = end + 4
  }
  if (!ended) invalid()
  const passes = data[28] === 1 ? adam7 : [[0, 0, 1, 1] as const]
  const rows = passes.map(([x, y, dx, dy]) => {
    const w = Math.ceil((width - x) / dx), h = Math.ceil((height - y) / dy)
    return { count: w > 0 ? h : 0, size: 1 + Math.ceil(w * depth * components / 8) }
  }).filter((p) => p.count > 0)
  // O tamanho descomprimido é conhecido antes de abrir o zlib. Mesmo em stream,
  // expansão extrema custaria CPU até esgotar o worker.
  const expandedSize = rows.reduce((total, row) => total + row.count * row.size, 0)
  if (!Number.isSafeInteger(expandedSize) || expandedSize > 512 * 1024 * 1024) invalid()
  let pass = 0, remaining = 0
  const inflater = createInflate(),
    source = Readable.from([compressed.subarray(0, compressedLength)])
  source.pipe(inflater)
  try {
    for await (const block of inflater) {
      const decoded = block as Uint8Array
      let at = 0
      while (at < decoded.length) {
        const current = rows[pass]
        if (!current) invalid()
        if (!remaining) {
          if (decoded[at]! > 4) invalid()
          remaining = current.size
        }
        const take = Math.min(remaining, decoded.length - at)
        at += take
        remaining -= take
        if (!remaining && --current.count === 0) pass++
      }
    }
    if (pass !== rows.length || remaining || inflater.bytesWritten !== compressedLength) invalid()
  } finally {
    source.destroy()
    inflater.destroy()
  }
}
