// A validação conta todos os blocos DCT e os bits de cada varredura. Não executa
// a transformada inversa nem materializa pixels. Nas varreduras progressivas,
// só a posição dos coeficientes não nulos interessa às passagens de refinamento.
function invalid(): never {
  throw new Error('Varredura JPEG inválida')
}
export interface JpegComponent {
  horizontalSampling: number
  verticalSampling: number
  quantizationTable: number
  progression: Int8Array
  nonzero: Map<number, Uint32Array>
}
export interface JpegFrame {
  width: number
  height: number
  components: Map<number, JpegComponent>
  progressive: boolean
  remainingBlocks: number
}
export interface ScanComponent {
  component: JpegComponent
  dc?: Map<number, number>
  ac?: Map<number, number>
}
class BitReader {
  private byte = 0
  private remaining = 0
  constructor(private readonly bytes: Uint8Array, public offset: number) {}
  take(count: number) {
    let value = 0
    while (count > 0) {
      if (this.remaining === 0) {
        const byte = this.bytes[this.offset++]
        if (byte === undefined || (byte === 255 && this.bytes[this.offset++] !== 0)) invalid()
        this.byte = byte
        this.remaining = 8
      }
      const used = Math.min(count, this.remaining)
      value = (value << used) | ((this.byte >> (this.remaining - used)) & ((1 << used) - 1))
      count -= used
      this.remaining -= used
    }
    return value
  }
  symbol(table?: Map<number, number>) {
    if (!table) invalid()
    let key = 1
    for (let length = 1; length <= 16; length++) {
      key = (key << 1) | this.take(1)
      const value = table.get(key)
      if (value !== undefined) return value
    }
    invalid()
  }
  restart(marker: number) {
    this.remaining = 0
    if (this.bytes[this.offset++] !== 255) invalid()
    while (this.bytes[this.offset] === 255) this.offset++
    if (this.bytes[this.offset++] !== marker) invalid()
  }
}

function mask(component: JpegComponent, block: number, band: number, set = false) {
  const page = block >>> 10, slot = ((block & 1023) << 1) + (band >>> 5)
  let words = component.nonzero.get(page)
  if (!words && set) {
    // Reservar no máximo 16 MiB por componente para o mapa de refinamento.
    if (component.nonzero.size >= 2048) invalid()
    words = new Uint32Array(2048)
    component.nonzero.set(page, words)
  }
  if (!words) return false
  const flag = 1 << (band & 31)
  if (set) words[slot] = words[slot]! | flag
  return (words[slot]! & flag) !== 0
}
export function readJpegScan(
  bytes: Uint8Array,
  offset: number,
  frame: JpegFrame,
  scan: ScanComponent[],
  first: number,
  last: number,
  approx: number,
  interval: number,
) {
  const reader = new BitReader(bytes, offset), refine = (approx >> 4) !== 0
  const maxH = Math.max(...[...frame.components.values()].map((c) => c.horizontalSampling))
  const maxV = Math.max(...[...frame.components.values()].map((c) => c.verticalSampling))
  const cols = Math.ceil(frame.width / (8 * maxH)), rows = Math.ceil(frame.height / (8 * maxV))
  const one = scan.length === 1 ? scan[0]!.component : null
  const units = one
    ? Math.ceil(frame.width * one.horizontalSampling / (8 * maxH)) *
      Math.ceil(frame.height * one.verticalSampling / (8 * maxV))
    : cols * rows
  const blocksPerUnit = one ? 1 : scan.reduce(
    (sum, entry) => sum + entry.component.horizontalSampling * entry.component.verticalSampling,
    0,
  )
  frame.remainingBlocks -= units * blocksPerUnit
  if (frame.remainingBlocks < 0) invalid()
  let eob = 0, nextRestart = 0
  function consumeBlock(entry: ScanComponent, blockIndex: number) {
    if (first === 0) {
      if (refine) reader.take(1)
      else {
        const dc = reader.symbol(entry.dc)
        if (dc > 11) invalid()
        reader.take(dc)
      }
      if (last === 0) return
    }
    let band = Math.max(1, first)
    while (band <= last && !eob) {
      const symbol = reader.symbol(entry.ac), size = symbol & 15, run = symbol >> 4
      if (size === 0 && run < 15) {
        if (!frame.progressive && run !== 0) invalid()
        eob = frame.progressive ? (1 << run) + reader.take(run) : 1
        break
      }
      if (size > 10 || (refine && size > 1)) invalid()
      if (refine && size) reader.take(1)
      let skip = size ? run : 16
      while (skip > 0 || (refine && band <= last && mask(entry.component, blockIndex, band))) {
        if (band > last) invalid()
        if (refine && mask(entry.component, blockIndex, band)) reader.take(1)
        else skip--
        band++
        if (!size && !skip) break
      }
      if (size) {
        if (band > last) invalid()
        if (!refine) reader.take(size)
        if (frame.progressive) mask(entry.component, blockIndex, band, true)
        band++
      }
    }
    if (eob) {
      if (refine) {
        for (; band <= last; band++) {
          if (mask(entry.component, blockIndex, band)) reader.take(1)
        }
      }
      eob--
    }
  }
  for (let unit = 0; unit < units; unit++) {
    if (interval && unit > 0 && unit % interval === 0) {
      if (eob) invalid()
      reader.restart(0xd0 + nextRestart)
      nextRestart = (nextRestart + 1) % 8
    }
    if (one) {
      consumeBlock(scan[0]!, unit)
    } else {
      // Só varreduras DC ou sequenciais podem intercalar componentes.
      for (const entry of scan) {
        const blockCount = entry.component.horizontalSampling * entry.component.verticalSampling
        for (let n = 0; n < blockCount; n++) consumeBlock(entry, unit)
      }
    }
  }
  if (eob || bytes[reader.offset] !== 255) invalid()
  return reader.offset
}
