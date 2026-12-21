import { randomUUID } from 'node:crypto'
import { expect, test } from 'vitest'
import { compareRequestTenants, verifyOperationalApproval } from '../scripts/requests-dev-check'

test('o smoke só usa o titular e o gerente da mesma empresa em unidades distintas do solicitante', () => {
  const member = () => ({
    context: randomUUID(),
    org_id: randomUUID(),
    unit_id: randomUUID(),
    role: 'member' as const,
    employee_name: 'Colaborador de ensaio',
  })
  const requester = member(),
    lead = { ...member(), org_id: requester.org_id },
    manager = { ...member(), org_id: requester.org_id },
    other = member()
  expect(() => compareRequestTenants(requester, lead, manager, other)).not.toThrow()
  for (const invalid of [
    { ...lead, org_id: other.org_id },
    { ...lead, unit_id: requester.unit_id },
    { ...lead, context: manager.context },
  ]) {
    expect(() => compareRequestTenants(requester, invalid, manager, other)).toThrow()
  }
  expect(() =>
    compareRequestTenants(requester, lead, manager, { ...other, org_id: requester.org_id }),
  ).toThrow()
})
test('o aceite hospedado distingue aprovação comum, criação direta e decisão financeira', () => {
  const passenger = randomUUID(),
    vehicle = randomUUID(),
    author = randomUUID()
  const direct = {
    id: randomUUID(),
    revision: 1,
    state: 'approved',
    creation_mode: 'direct',
    created_by: author,
    created_by_name: 'Gestor',
    can_correct: false,
    can_review: false,
    projects: [],
    participants: [],
    finance_state: 'awaiting_finance',
    assignments: [{ vehicle_id: vehicle, transport: 'company_vehicle', stage: 'common' }],
    events: [{ event: 'direct_created', actor_id: author, revision: 1, reason: null }],
    allowances: [
      {
        id: randomUUID(),
        employee_id: passenger,
        requested_cents: '12000',
        reviewed_cents: '10000',
        finance_state: 'awaiting_finance',
      },
    ],
  }
  expect(() => verifyOperationalApproval(direct, passenger, vehicle, true)).not.toThrow()
  expect(() => verifyOperationalApproval(direct, passenger, vehicle, false)).toThrow()
  const submit = {
    ...direct,
    creation_mode: 'submitted',
    events: [{ ...direct.events[0]!, event: 'approved' }],
  }
  expect(() => verifyOperationalApproval(submit, passenger, vehicle, false)).not.toThrow()
  expect(() =>
    verifyOperationalApproval(
      { ...submit, events: [...submit.events, ...submit.events] },
      passenger,
      vehicle,
      false,
    ),
  ).toThrow()
  expect(() =>
    verifyOperationalApproval({ ...direct, finance_state: 'approved' }, passenger, vehicle, true),
  ).toThrow()
  expect(() =>
    verifyOperationalApproval(
      { ...direct, allowances: [{ ...direct.allowances[0]!, reviewed_cents: '12000' }] },
      passenger,
      vehicle,
      true,
    ),
  ).toThrow()
})
