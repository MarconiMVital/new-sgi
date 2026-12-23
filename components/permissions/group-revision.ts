import type { Grant, Group } from '@/lib/permissions/contracts'

interface GrantConflict {
  permission: string
  previous: Grant[]
  local: Grant[]
  remote: Grant[]
}

const grantKey = (grant: Grant) => [grant.permission, grant.scope, grant.unit_id].join('/')
export const equalGrants = (left: Grant[], right: Grant[]) =>
  left.map(grantKey).sort().join('|') === right.map(grantKey).sort().join('|')

function difference(left: Grant[], right: Grant[]) {
  const exclude = new Set(right.map(grantKey))
  return left.filter((grant) => !exclude.has(grantKey(grant)))
}

export function mergeGroupGrants(previous: Grant[], local: Grant[], remote: Grant[]) {
  const actions = new Set([...previous, ...local, ...remote].map((grant) => grant.permission))
  const grants: Grant[] = []
  const conflicts: GrantConflict[] = []
  for (const permission of actions) {
    const forAction = (items: Grant[]) => items.filter((grant) => grant.permission === permission)
    const base = forAction(previous)
    const draft = forAction(local)
    const saved = forAction(remote)
    if (equalGrants(base, draft) || equalGrants(saved, draft)) {
      grants.push(...saved)
      continue
    }
    if (equalGrants(base, saved)) {
      grants.push(...draft)
      continue
    }
    const localRemovals = difference(base, draft)
    const remoteRemovals = difference(base, saved)
    const localAdds = difference(draft, base)
    const remoteAdds = difference(saved, base)
    // Sem IDs de vínculo, duas substituições da mesma concessão exigem decisão.
    const sameRemoval = localRemovals.some((g) =>
      remoteRemovals.some((r) => grantKey(g) === grantKey(r)),
    )
    const changedScope = [...localAdds, ...localRemovals, ...remoteAdds, ...remoteRemovals].some(
      (grant) => grant.scope !== 'unit',
    )
    if (
      changedScope ||
      (sameRemoval && !equalGrants(localAdds, remoteAdds)) ||
      !draft.length ||
      !saved.length
    ) {
      conflicts.push({ permission, previous: base, local: draft, remote: saved })
      grants.push(...draft)
    } else {
      grants.push(...difference(saved, localRemovals), ...difference(localAdds, saved))
    }
  }
  return { grants, conflicts }
}

export function mergeGroupRevision(
  base: Group,
  localName: string,
  localGrants: Grant[],
  remote: Group,
) {
  const nameConflict =
    localName !== base.name && remote.name !== base.name && localName !== remote.name
  return {
    ...mergeGroupGrants(base.grants, localGrants, remote.grants),
    name: localName === base.name ? remote.name : localName,
    nameConflict: nameConflict
      ? { previous: base.name, local: localName, remote: remote.name }
      : undefined,
  }
}
