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

export const workspaceNotificationV2 = z.discriminatedUnion('source', [
  fleetNotification.extend({ source: z.literal('fleet') }),
  fleetNotification.omit({ vehicle_id: true }).extend({
    source: z.literal('request'),
    request_id: z.uuid(),
    can_correct: z.boolean(),
  }),
  fleetNotification.omit({ vehicle_id: true }).extend({
    source: z.literal('allowance'),
    request_id: z.uuid(),
    decision: z.enum(['approve', 'adjust', 'reject']),
    beneficiary: z.string().min(1),
    reason: z.string().nullable(),
  }),
])

export const workspaceNotification = z.discriminatedUnion('source', [
  ...workspaceNotificationV2.options,
  fleetNotification.omit({ vehicle_id: true }).extend({
    source: z.literal('material'),
    protocol_id: z.uuid(),
    creator_name: z.string().min(1),
  }),
])
