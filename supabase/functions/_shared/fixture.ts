// Prova isolada. Nenhum campo livre ou registro de empresa é aceito.
export const sizes = [100, 500, 1000, 5000, 10000] as const
export type Size = (typeof sizes)[number]
export type Format = 'pdf' | 'xlsx'

export const media = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const

export const columns = ['Item', 'Data', 'Projeto', 'Origem', 'Valor (R$)'] as const
export const version = 'SIM-2026-11-V01'

export interface Entry {
  item: number
  date: string
  project: string
  source: string
  cents: number
}

export interface Snapshot {
  entries: readonly Entry[]
  total: number
}

export function synthetic(size: Size): Snapshot {
  const sources = ['Combustível', 'Manutenção', 'Verba de logística'] as const
  let total = 0
  const entries = Array.from({ length: size }, (_, index): Entry => {
    const cents = 1550 + ((index * 2381 + 1979) % 94000)
    total += cents
    return {
      item: index + 1,
      date: `${String(Math.floor((index * 30) / size) + 1).padStart(2, '0')}/11/2026`,
      project: `PRJ-${String(101 + (index * 7) % 12)}`,
      source: sources[index % sources.length]!,
      cents,
    }
  })
  return { entries, total }
}

// O conjunto sintético tem somente centavos positivos representáveis como inteiros.
export function decimal(cents: number) {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
}

export function money(cents: number) {
  return decimal(cents).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.')
}
