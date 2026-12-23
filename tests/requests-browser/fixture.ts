import type { TripDetail } from '@/lib/requests/transport'
import type { SessionPermissions } from '@/lib/permissions/contracts'
import type { RequestDetail, RequestSummary } from '@/lib/requests/contracts'

export const id = '2ad2bc57-1449-4005-9dfe-92e23e1035b3',
  second = '77065346-2e4d-45c1-a0d8-31070b0b263a'
export const initial = {
  context: id,
  org_id: id,
  unit_id: id,
  unit_name: 'Unidade Campinas',
  company_name: 'Horizonte Operações',
  employee_name: 'Ana Ribeiro',
  role: 'member' as const,
}
export function rights(lead: boolean, org = lead): SessionPermissions {
  const grants: { permission: string; scope: 'org' | 'self' | 'lead' | 'own_direct' }[] = [
    { permission: 'request.read', scope: org ? 'org' : 'self' },
    { permission: 'request.create', scope: 'self' },
  ]
  if (lead)
    grants.push(
      { permission: 'request.review', scope: 'lead' },
      { permission: 'trip.usage', scope: 'lead' },
      { permission: 'request.create', scope: 'own_direct' },
    )
  return {
    admin: false,
    lead,
    actions: grants.map((g) => ({
      ...g,
      unit_id: null,
      group_id: id,
      group_name: 'Logística',
      unit_name: null,
    })),
  }
}
export const cities = [
  { code: '3509502', name: 'Campinas', uf: 'SP' },
  { code: '3548500', name: 'Santos', uf: 'SP' },
]
export const project = {
  id,
  code: 'P-104',
  label: 'Expansão Sul',
  is_internal: false,
  client_id: id,
  client_name: 'Vale',
  revision: 1,
}
export const person = { employee_id: second, label: 'Sofia Alves' }
export const summary: RequestSummary = {
  id,
  revision: 1,
  state: 'pending',
  origin: '3509502',
  destination: '3548500',
  origin_label: 'Campinas / SP',
  destination_label: 'Santos / SP',
  departure_date: '2026-12-10',
  departure_time: '07:30',
  return_date: null,
  requester_name: 'Ana Ribeiro',
  unit_name: 'Unidade Campinas',
  creation_mode: 'submitted',
  finance_state: 'not_submitted',
}
export function detail(state: RequestSummary['state'] = 'pending', legacy = false): RequestDetail {
  const snapshot = {
    ...summary,
    state,
    requester_id: id,
    created_by: id,
    unit_id: id,
    created_by_name: 'Ana Ribeiro',
    legacy_without_project: legacy,
    projects: legacy ? [] : [project],
    participants: [person],
    same_vehicle: true,
    mobilized: false,
    common_type: 'car',
    common_type_label: 'Automóvel',
    transfer_type: null,
    transfer_type_label: null,
    execution_type: null,
    execution_type_label: null,
    needs_lodging: true,
    lodging_type: 'hotel' as const,
    needs_allowance: true,
    notes: 'Visita ao projeto.',
    allowances: [
      {
        id,
        employee_id: second,
        requested_cents: '12000',
        reviewed_cents: null,
        finance_state: null,
      },
    ],
    assignments: [],
  }
  return {
    ...snapshot,
    can_review: state === 'pending',
    can_correct: state === 'returned',
    events: [
      {
        revision: 1,
        event: state === 'returned' ? 'returned' : 'submitted',
        at: '2026-12-01T10:00:00Z',
        actor_name: 'Rafael Lima',
        actor_id: id,
        reason: state === 'returned' ? 'Informe o projeto.' : null,
        snapshot,
      },
    ],
  }
}
export function fixtureData(path: string, returned: boolean = false) {
  if (path.endsWith('/shipment-parties'))
    return [
      { id, name: 'Marina Lima' },
      { id: second, name: 'Rafael Nunes' },
    ]
  if (path.endsWith('/employees')) return [person]
  if (path.endsWith('/municipalities')) return cities
  if (path.endsWith('/projects')) return [project]
  if (path.endsWith('/vehicle-catalogs'))
    return [{ id, kind: 'vehicle_type', code: 'car', label: 'Automóvel' }]
  if (path.endsWith('/vehicles')) return [{ id, plate: 'ABC-1234', make: 'Fiat', model: 'Strada' }]
  if (path.endsWith('/requests')) return [summary]
  if (path.endsWith('/' + id)) return detail(returned ? 'returned' : 'pending', returned)
  return null
}

export function trip(): TripDetail {
  return {
    id,
    revision: 2,
    departure_date: '2026-12-10',
    departure_time: '07:30',
    return_date: null,
    extended_until: null,
    final_date: null,
    effective_end: null,
    status: 'in_progress',
    can_review: true,
    can_use: true,
    assignments: [
      {
        id,
        stage: 'common',
        transport: 'company_vehicle',
        vehicle_id: id,
        plate: 'ABC-1234',
        valid_from: '2026-12-10T10:30:00Z',
        valid_until: null,
        effective_at: null,
        replaces_id: null,
        reason: null,
        actor_name: 'Rafael Lima',
        recorded_at: '2026-12-09T10:00:00Z',
        reserved: true,
      },
    ],
    projects: [
      { id, code: 'P-104', name: 'Expansão Sul', client_name: 'Vale', internal: false },
      { id: second, code: 'P-208', name: 'Operação Litoral', client_name: null, internal: true },
    ],
    usage: [],
    events: [],
  }
}
