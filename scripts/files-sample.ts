import { crc32 } from 'node:zlib'

// PNG sintético com chunk auxiliar de preenchimento e CRC válido para o teto decimal.
export function samplePng(size: number) {
  const original = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWP4DwQACfsD/c8LaHIAAAAASUVORK5CYII=',
    'base64',
  )
  const extra = Buffer.alloc(size - original.length)
  extra.writeUInt32BE(extra.length - 12)
  extra.write('paDd', 4)
  extra.writeUInt32BE(crc32(extra.subarray(4, -4)), extra.length - 4)
  return Buffer.concat([original.subarray(0, 33), extra, original.subarray(33)])
}
