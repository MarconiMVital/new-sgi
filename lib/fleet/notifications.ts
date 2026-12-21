import { z } from 'zod'

export const fleetEmailState = z.enum([
  'waiting_for_lead',
  'pending',
  'sending',
  'accepted',
  'failed',
  'uncertain',
  'ineligible',
])
export const fleetNotification = z.strictObject({
  id: z.uuid(),
  vehicle_id: z.uuid(),
  occurred_at: z.iso.datetime({ offset: true }),
  read_at: z.iso.datetime({ offset: true }).nullable(),
  email_state: fleetEmailState,
})
export type FleetNotification = z.infer<typeof fleetNotification>
export const fleetNotificationList = z.array(fleetNotification)
