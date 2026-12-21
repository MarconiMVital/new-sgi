const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const distance = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 })
const dateTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
})
const missing = 'Não informado'

export function formatCents(cents: number | null) {
  if (cents === null) return missing
  // A fração decimal mantém inclusive o último centavo de um inteiro seguro grande.
  const digits = Math.abs(cents).toString().padStart(3, '0')
  const decimal = `${cents < 0 ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`
  return currency.format(decimal as Intl.StringNumericLiteral)
}

export function formatKilometers(km: number | null) {
  return km === null ? missing : distance.format(km) + ' km'
}

export function formatInstant(instant: string | null) {
  return instant === null ? missing : dateTime.format(new Date(instant))
}

// Datas de negócio chegam validadas como YYYY-MM-DD, sem deslocamento de fuso.
export function formatBusinessDate(date: string | null) {
  return date === null ? missing : date.split('-').reverse().join('/')
}
