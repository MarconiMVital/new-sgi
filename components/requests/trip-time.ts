import type { TripDetail } from '@/lib/requests/transport'

const localClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function saoPauloTime(instant: Date) {
  return localClock.format(instant).replace(' ', 'T')
}

// Resolver o minuto civil no fuso da viagem, inclusive quando o navegador estiver em outro país.
export function tripInstant(local: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local)) return null
  const wall = Date.parse(local + ':00Z')
  if (!Number.isFinite(wall)) return null
  let stamp = wall
  for (let pass = 0; pass < 3; pass++) {
    const projected = saoPauloTime(new Date(stamp))
    if (projected === local) return new Date(stamp).toISOString()
    stamp += wall - Date.parse(projected + ':00Z')
  }
  return null
}

export function vehiclesOnDay(trip: TripDetail, day: string, asOf?: Date) {
  const options: Record<string, string> = {}
  if (!day || day < trip.departure_date || (trip.effective_end && day > trip.effective_end))
    return options
  for (const row of trip.assignments) {
    if (!row.vehicle_id || !row.plate) continue
    const start = new Date(row.valid_from),
      end = row.valid_until ? new Date(row.valid_until) : null
    if ((end && start >= end) || (asOf && start > asOf)) continue
    if (
      saoPauloTime(start).slice(0, 10) <= day &&
      (!end || saoPauloTime(new Date(end.getTime() - 1)).slice(0, 10) >= day)
    )
      options[row.vehicle_id] = row.plate
  }
  return options
}
