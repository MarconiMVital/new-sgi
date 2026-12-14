export interface SampleEntry {
  item: number
  source: string
  project: string
  date: string
  cents: number
}

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

// Os cálculos usam inteiros. Converter a amostra somente para exibição.
export function formatCents(cents: number) {
  return currency.format(cents / 100)
}
