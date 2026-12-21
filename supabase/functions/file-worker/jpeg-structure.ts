import { Buffer } from 'node:buffer'
import {
  type JpegComponent,
  type JpegFrame,
  readJpegScan,
  type ScanComponent,
} from './jpeg-scan.ts'

function invalid(): never {
  throw new Error('JPEG inválido')
}

// A rasterização da prévia tem um orçamento próprio. Para um original maior,
// validar a estrutura do JPEG e os segmentos de todas as varreduras sem criar
// um bitmap RGBA proporcional às dimensões declaradas.
export function validateJpegStructure(bytes: Uint8Array) {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) invalid()
  const quantization = new Set<number>(),
    huffman = new Map<number, Map<number, number>>(),
    scanned = new Set<number>()
  let frame: JpegFrame | undefined, offset = 2, restart = 0
  while (offset < data.length) {
    if (data[offset++] !== 0xff) invalid()
    while (data[offset] === 0xff) offset++
    const marker = data[offset++]
    if (marker === 0xd9) {
      if (!frame || scanned.size !== frame.components.size || offset !== data.length) invalid()
      return
    }
    if (marker === undefined || offset + 2 > data.length) invalid()
    const size = data.readUInt16BE(offset), end = offset + size
    if (size < 2 || end > data.length) invalid()
    offset += 2
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (
        frame || size < 11 || data[offset] !== 8 || !data.readUInt16BE(offset + 1) ||
        !data.readUInt16BE(offset + 3)
      ) invalid()
      const count = data[offset + 5]!
      if (!count || count > 4 || size !== 8 + count * 3) invalid()
      const components = new Map<number, JpegComponent>()
      for (let i = offset + 6; i < end; i += 3) {
        const id = data[i]!, sampling = data[i + 1]!, table = data[i + 2]!
        if (
          components.has(id) || !(sampling >> 4) || (sampling >> 4) > 4 || !(sampling & 15) ||
          (sampling & 15) > 4 || table > 3
        ) invalid()
        components.set(id, {
          horizontalSampling: sampling >> 4,
          verticalSampling: sampling & 15,
          quantizationTable: table,
          progression: new Int8Array(64).fill(-1),
          nonzero: new Map(),
        })
      }
      frame = {
        width: data.readUInt16BE(offset + 3),
        height: data.readUInt16BE(offset + 1),
        components,
        progressive: marker === 0xc2,
        remainingBlocks: 32_000_000,
      }
    } else if (marker === 0xdb) {
      if (size < 67) invalid()
      for (let i = offset; i < end;) {
        const t = data[i++]!, precision = t >> 4
        if (precision > 1 || (t & 15) > 3 || i + 64 * (precision + 1) > end) invalid()
        for (let n = 0; n < 64; n++) {
          if (!(precision ? data.readUInt16BE(i) : data[i])) invalid()
          i += precision + 1
        }
        quantization.add(t & 15)
      }
    } else if (marker === 0xc4) {
      if (size < 20) invalid()
      for (let i = offset; i < end;) {
        const t = data[i++]!
        if ((t >> 4) > 1 || (t & 15) > 3 || i + 16 > end) invalid()
        const counts = data.subarray(i, i + 16)
        let symbols = 0, slots = 1
        for (let n = 0; n < 16; n++) {
          const count = data[i++]!
          symbols += count
          slots = 2 * slots - count
          if (slots < 1) invalid()
        }
        if (!symbols || symbols > 256 || i + symbols > end) invalid()
        const codes = new Map<number, number>()
        let code = 0
        for (let n = 0; n < 16; n++) {
          for (let c = 0; c < counts[n]!; c++) {
            codes.set((1 << (n + 1)) + code, data[i]!)
            code++
            i++
          }
          code *= 2
        }
        huffman.set(t, codes)
      }
    } else if (marker === 0xdd) {
      if (size !== 4) invalid()
      restart = data.readUInt16BE(offset)
    } else if (marker === 0xda) {
      if (!frame || size < 8) invalid()
      const count = data[offset]!,
        start = data[end - 3]!,
        stop = data[end - 2]!,
        approximation = data[end - 1]!
      if (!count || count > frame.components.size || size !== 6 + 2 * count) invalid()
      if (frame.progressive) {
        if (
          start > stop || stop > 63 || (start === 0 && stop !== 0) || (start > 0 && count !== 1) ||
          (approximation & 15) > 13 || (approximation >> 4) > 13 ||
          ((approximation >> 4) !== 0 && (approximation >> 4) !== (approximation & 15) + 1)
        ) invalid()
      } else if (start !== 0 || stop !== 63 || approximation !== 0) invalid()
      const used = new Set<number>(), scan: ScanComponent[] = []
      for (let i = offset + 1; i < end - 3; i += 2) {
        const id = data[i]!, t = data[i + 1]!, component = frame.components.get(id)
        if (
          component === undefined || used.has(id) ||
          !quantization.has(component.quantizationTable) ||
          (start === 0 && !(approximation >> 4) && !huffman.has(t >> 4)) ||
          (stop > 0 && !huffman.has(0x10 + (t & 15)))
        ) invalid()
        if (!frame.progressive && scanned.has(id)) invalid()
        if (frame.progressive) {
          for (let k = start; k <= stop; k++) {
            const previous = component.progression[k]
            if (
              (approximation >> 4) ? previous !== (approximation >> 4) : previous !== -1
            ) invalid()
            component.progression[k] = approximation & 15
          }
        }
        scan.push({ component, dc: huffman.get(t >> 4), ac: huffman.get(0x10 + (t & 15)) })
        used.add(id)
        if (start === 0 && !(approximation >> 4)) scanned.add(id)
      }
      offset = readJpegScan(data, end, frame, scan, start, stop, approximation, restart)
      continue
    } else if (!((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe)) invalid()
    offset = end
  }
  invalid()
}
