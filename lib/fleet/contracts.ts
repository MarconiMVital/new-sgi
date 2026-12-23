import { z } from 'zod'
import { projectOption } from '@/lib/catalogs/contracts'
import { directoryQuery, mutationResult, unitOption } from '@/lib/directory/contracts'
import { city, revisionInput } from '@/lib/platform/contracts'

const id = z.uuid()
const name = unitOption.shape.name
const year = z.int().min(1000).max(9999)
const code = z.string().trim().min(1).max(80)
const plate = z
  .string()
  .min(1)
  .max(40)
  .refine((text) => text.replace(/[\s-]/g, '').length > 0)
const instant = z.iso.datetime({ offset: true })
const kind = z.enum(['crlv', 'other'])

export const fleetUnit = unitOption.extend({ city: city.nullable() })
export const fleetProjectOption = projectOption.safeExtend(revisionInput.shape)
export const transportOption = z.strictObject({
  id,
  plate,
  make: name.nullable(),
  model: name.nullable(),
})
export const vehicle = transportOption.extend({
  ...mutationResult.shape,
  unit_id: id,
  unit_name: name,
  municipality: city.shape.code.nullable(),
  municipality_name: name.nullable(),
  ownership: code,
  ownership_label: name,
  vehicle_type: code.nullable(),
  vehicle_type_label: name.nullable(),
})
export const projectLink = projectOption.safeExtend({
  project_id: id,
  valid_from: z.iso.date(),
  valid_to: z.iso.date().nullable(),
})
export const documentVersion = z.strictObject({
  id,
  document_id: id,
  file_id: id,
  kind,
  name,
  reference_year: year.nullable(),
  version: z.int().positive(),
  actor_name: name,
  created_at: instant,
})
export const vehicleDetail = vehicle.extend({
  projects: z.array(projectLink),
  documents: z.array(documentVersion),
})
const documentSeries = documentVersion.pick({
  document_id: true,
  kind: true,
  name: true,
  reference_year: true,
  version: true,
})
export const vehicleEdit = vehicleDetail.extend({ document_series: documentSeries.array() })
export const vehicleScreenData = vehicleEdit.partial({ document_series: true })
export const vehicleHistory = vehicle
  .pick({
    id: true,
    unit_id: true,
    unit_name: true,
    plate: true,
    municipality: true,
    municipality_name: true,
    ownership: true,
    ownership_label: true,
  })
  .extend({ effective_at: instant, valid_until: instant.nullable() })
export const fleetFacets = z.strictObject({
  units: z.array(unitOption),
  municipalities: z.array(city.omit({ code: true }).extend({ ibge_code: city.shape.code })),
  clients: z.array(unitOption),
  projects: z.array(projectOption),
})

const selectedProject = z
  .strictObject({
    project_id: id,
    expected_revision: revisionInput.shape.revision.optional(),
    valid_from: z.iso.date(),
    valid_to: z.iso.date().nullish(),
  })
  .refine((p) => !p.valid_to || p.valid_from <= p.valid_to, { path: ['valid_to'] })
const draftFields = {
  file_id: id,
  draft_handle: z.string().regex(/^[a-f0-9]{64}$/),
  name: z.string().trim().min(1).max(160),
  kind,
  reference_year: year.nullish(),
  document_id: id.optional(),
}
const documentDraft = z
  .strictObject(draftFields)
  .refine((d) => d.kind !== 'crlv' || d.reference_year != null, { path: ['reference_year'] })
export const vehicleDocument = documentDraft.safeExtend(revisionInput.shape)
export const createVehicle = z.strictObject({
  plate,
  make: name,
  model: name,
  unit_id: id,
  ownership: code,
  vehicle_type: code.nullish(),
  municipality: city.shape.code.nullish(),
  projects: z.array(selectedProject).optional(),
  document: documentDraft.optional(),
})
export const editVehicle = createVehicle
  .partial()
  .extend({
    ...revisionInput.shape,
    end_projects: z.array(z.strictObject({ id, valid_to: z.iso.date() })).optional(),
  })
  .refine((value) => Object.keys(value).some((k) => k !== 'revision'))
export const vehicleQuery = z.strictObject({
  plate: z.string().trim().max(80).optional(),
  unit_id: id.optional(),
  municipality: city.shape.code.optional(),
  project_id: id.optional(),
  client_id: id.optional(),
  is_internal: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  limit: directoryQuery.shape.limit,
  cursor: directoryQuery.shape.cursor,
})
export type Vehicle = z.infer<typeof vehicle>
export type VehicleDetail = z.infer<typeof vehicleScreenData>
export type ProjectLink = z.infer<typeof projectLink>
export type DocumentVersion = z.infer<typeof documentVersion>
export type VehicleHistory = z.infer<typeof vehicleHistory>
export type FleetFacets = z.infer<typeof fleetFacets>
export type FleetUnit = z.infer<typeof fleetUnit>
