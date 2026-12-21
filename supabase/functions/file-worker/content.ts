import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { inflateSync } from 'node:zlib'
import jpeg from 'jpeg-js'
import { validateJpegStructure } from './jpeg-structure.ts'
import { validatePngStructure } from './png-structure.ts'
import { PDFDocument } from 'pdf-lib'
import { PNG } from 'pngjs'
import { type z } from 'zod'
import { type fileMime, maxBytes } from '../_shared/files.ts'

type Mime = z.infer<typeof fileMime>
const formats: Record<Mime, readonly string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'application/pdf': ['pdf'],
}
export class ContentError extends Error {
  constructor(readonly code: 'FILE_TYPE_REJECTED' | 'FILE_TOO_LARGE') {
    super(code)
  }
}
export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
class DecoderCapacity extends Error {}
function exceedsDecoderCapacity(error: unknown) {
  return error instanceof DecoderCapacity ||
    (error instanceof Error &&
      (/maxMemoryUsageInMB limit exceeded|maxResolutionInMP limit exceeded/.test(error.message) ||
        ('code' in error && error.code === 'ERR_BUFFER_TOO_LARGE')))
}

function readPng(bytes: Uint8Array) {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (
    data.length < 33 || data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    data.toString('ascii', 12, 16) !== 'IHDR'
  ) throw new Error('PNG')
  const pixels = data.readUInt32BE(16) * data.readUInt32BE(20)
  if (pixels > 8_000_000) throw new DecoderCapacity()
  const compressed: Uint8Array[] = []
  let pos = 8
  while (pos + 12 <= data.length) {
    const size = data.readUInt32BE(pos), type = data.toString('ascii', pos + 4, pos + 8)
    const end = pos + size + 12
    if (end > data.length) throw new Error('PNG')
    // A biblioteca usa inflate sem limite para imagens entrelaçadas.
    if (data[28] === 1 && type === 'IDAT') compressed.push(data.subarray(pos + 8, end - 4))
    pos = end
    if (type === 'IEND') break
  }
  if (pos !== data.length || data.toString('ascii', pos - 8, pos - 4) !== 'IEND') {
    throw new Error('PNG')
  }
  if (compressed.length) {
    inflateSync(Buffer.concat(compressed), { maxOutputLength: 64 * 1024 * 1024 })
  }
  const decoded: { width: number; height: number; data: Uint8Array } = PNG.sync.read(data, {
    checkCRC: true,
  })
  if (!decoded.data.length || decoded.width * decoded.height !== pixels) throw new Error('PNG')
  return decoded
}

function readImage(bytes: Uint8Array, mime: 'image/png' | 'image/jpeg') {
  if (mime === 'image/png') return readPng(bytes)
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) {
    throw new Error('JPEG')
  }
  const decoded = jpeg.decode(bytes, {
    useTArray: true,
    tolerantDecoding: false,
    maxResolutionInMP: 8,
    maxMemoryUsageInMB: 64,
  })
  if (!decoded.data.length) throw new Error('JPEG')
  return decoded
}

// A prévia é um novo PNG sem os metadados do original, limitado a 320 px no lado maior.
export function renderPreview(bytes: Uint8Array, mime: 'image/png' | 'image/jpeg') {
  let image: ReturnType<typeof readImage>
  try {
    image = readImage(bytes, mime)
  } catch (error) {
    if (exceedsDecoderCapacity(error)) return null
    throw error
  }
  const ratio = Math.min(1, 320 / Math.max(image.width, image.height))
  const width = Math.max(1, Math.round(image.width * ratio)),
    height = Math.max(1, Math.round(image.height * ratio))
  const scaled = new PNG({ width, height })
  for (let y = 0; y < height; y++) {
    const sy = Math.min(image.height - 1, Math.floor((y + .5) * image.height / height))
    for (let x = 0; x < width; x++) {
      const sx = Math.min(image.width - 1, Math.floor((x + .5) * image.width / width))
      const offset = (sy * image.width + sx) * 4
      scaled.data.set(image.data.subarray(offset, offset + 4), (y * width + x) * 4)
    }
  }
  return new Uint8Array(PNG.sync.write(scaled))
}

export async function verifyContent(bytes: Uint8Array, name: string, mime: Mime, expected: number) {
  if (bytes.length > maxBytes) throw new ContentError('FILE_TOO_LARGE')
  const extension = name.toLowerCase().split('.')
  if (
    !bytes.length || expected !== bytes.length || extension.length < 2 ||
    !formats[mime].includes(extension.at(-1) ?? '')
  ) throw new ContentError('FILE_TYPE_REJECTED')
  try {
    if (mime !== 'application/pdf') {
      try {
        readImage(bytes, mime)
      } catch (error) {
        if (!exceedsDecoderCapacity(error)) throw error
        if (mime === 'image/png') await validatePngStructure(bytes)
        else validateJpegStructure(bytes)
      }
    } else {
      const text = new TextDecoder('ascii')
      if (
        !/^%PDF-\d\.\d/.test(text.decode(bytes.subarray(0, 8))) ||
        !/%%EOF\s*$/.test(text.decode(bytes.subarray(-128)))
      ) throw new Error('PDF')
      const pdf = await PDFDocument.load(bytes, {
        throwOnInvalidObject: true,
        updateMetadata: false,
      })
      if (pdf.getPageCount() < 1) throw new Error('PDF')
      // Percorre o catálogo e as páginas para detectar referências estruturais incompletas.
      for (const page of pdf.getPages()) {
        if (!(page.getWidth() > 0 && page.getHeight() > 0)) throw new Error('PDF')
      }
    }
  } catch {
    throw new ContentError('FILE_TYPE_REJECTED')
  }
}
