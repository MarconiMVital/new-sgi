import { z } from 'zod'
import { directoryQuery } from '@/lib/directory/contracts'
import { revisionInput } from '@/lib/platform/contracts'

export const transportKind = z.enum(['company_vehicle', 'rental', 'bus', 'requester_vehicle'])
export type TransportKind = z.infer<typeof transportKind>
export const transportStage = z.enum(['common', 'transfer', 'execution'])
const id = z.uuid()
const day = z.iso.date()
const instant = z.iso.datetime({ offset: true })
const text = z.string().min(1)
const revision = revisionInput.shape.revision

// Levar o valor decimal até o banco sem arredondamento binário nem perda de escala.
const distance = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/, 'Informe km com até três casas decimais.')
const usageEntry = z.strictObject({ project_id: id, km: distance })
export const transportWrites = {
  replace: revisionInput.extend({
    assignment_id: id,
    vehicle_id: id,
    effective_at: instant,
    reason: z.string().trim().min(1),
  }),
  usage: revisionInput.extend({
    entries: z
      .array(usageEntry)
      .refine(
        (entries) =>
          new Set(entries.map((row) => row.project_id.toLowerCase())).size === entries.length,
        'Informe cada projeto uma única vez.',
      ),
  }),
  extend: revisionInput.extend({ extended_until: day }),
  finish: revisionInput.extend({ final_date: day }),
}
export const tripOptionsQuery = directoryQuery.pick({ limit: true, cursor: true })
export const tripOption = z.strictObject({
  id,
  departure_date: day,
  origin_label: text,
  destination_label: text,
  can_review: z.boolean(),
  can_use: z.boolean(),
})
export const tripDetail = z.strictObject({
  id,
  revision,
  departure_date: day,
  departure_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  return_date: day.nullable(),
  extended_until: day.nullable(),
  final_date: day.nullable(),
  effective_end: day.nullable(),
  status: z.enum(['scheduled', 'in_progress', 'ended']),
  can_review: z.boolean(),
  can_use: z.boolean(),
  assignments: z.array(
    z.strictObject({
      id,
      stage: transportStage,
      transport: transportKind,
      vehicle_id: id.nullable(),
      plate: text.nullable(),
      valid_from: instant,
      valid_until: instant.nullable(),
      replaces_id: id.nullable(),
      reason: text.nullable(),
      effective_at: instant.nullable(),
      actor_name: text,
      recorded_at: instant,
      reserved: z.boolean(),
    }),
  ),
  usage: z.array(usageEntry.extend({ vehicle_id: id, day })),
  projects: z.array(
    z.strictObject({
      id,
      code: text,
      name: text,
      client_name: text.nullable(),
      internal: z.boolean(),
    }),
  ),
  events: z.array(
    z.strictObject({
      revision,
      operation: z.enum(['trips.replace', 'trips.usage', 'trips.extend', 'trips.finish']),
      actor_name: text,
      at: instant,
      changes: z.record(z.string(), z.json()),
    }),
  ),
})
export type TripDetail = z.infer<typeof tripDetail>
