import { expect, test } from 'vitest'
import { mergeGroupGrants, mergeGroupRevision } from '@/components/permissions/group-revision'
import type { Grant, Group } from '@/lib/permissions/contracts'

const unit = (unit_id: string): Grant => ({ permission: 'fleet.read', scope: 'unit', unit_id })
const org: Grant = { permission: 'fleet.read', scope: 'org', unit_id: null }

test('conserva acréscimos e remoções independentes em filiais da mesma ação', () => {
  const a = unit('a'),
    b = unit('b'),
    c = unit('c'),
    d = unit('d')
  expect(mergeGroupGrants([a, b], [b, c], [a, d])).toEqual({ grants: [d, c], conflicts: [] })
  expect(mergeGroupGrants([a], [b], [b])).toEqual({ grants: [b], conflicts: [] })
})

test('substituições, remoção da ação e ampliação de escopo requerem decisão', () => {
  const a = unit('a'),
    b = unit('b'),
    c = unit('c')
  for (const [previous, local, remote] of [
    [[a], [b], [c]],
    [[a], [a, b], []],
    [[a], [], [a, b]],
    [[a], [a, b], [org]],
    [[], [a], [org]],
  ] as [Grant[], Grant[], Grant[]][]) {
    expect(mergeGroupGrants(previous, local, remote)).toEqual({
      grants: local,
      conflicts: [{ permission: 'fleet.read', previous, local, remote }],
    })
  }
})

test('nome salvo, rascunho e nome original são preservados em alterações simultâneas', () => {
  const base: Group = {
    id: 'grupo',
    name: 'A',
    revision: 1,
    grants: [],
    protected: false,
    exclusive_lead: false,
    template_code: null,
    deactivated: false,
    member_count: 0,
    lead_account_id: null,
    waiting_count: null,
  }
  const remote = { ...base, name: 'B', revision: 2 }
  expect(mergeGroupRevision(base, 'C', [], remote).nameConflict).toEqual({
    previous: 'A',
    local: 'C',
    remote: 'B',
  })
  expect(mergeGroupRevision(base, 'A', [], remote).name).toBe('B')
  expect(mergeGroupRevision(base, 'B', [], remote).nameConflict).toBeUndefined()
})
