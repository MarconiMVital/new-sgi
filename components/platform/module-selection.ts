import type { CapabilityCode, ModuleIssueField, ModulesSnapshot } from '@/lib/platform/contracts'

export type ModuleEdits = Partial<Record<CapabilityCode, boolean>>
type Capability = ModulesSnapshot['capabilities'][number]

function requirements(item: Capability) {
  const dependencies = new Set(item.requires)
  if (item.parent_code) dependencies.add(item.parent_code)
  return dependencies
}

export function moduleSelection(snapshot: ModulesSnapshot, edits: ModuleEdits) {
  const catalog = new Map(snapshot.capabilities.map((item) => [item.code, item]))
  const enabled = new Set<CapabilityCode>()
  const missing: ModuleIssueField[] = []
  function refused(code: CapabilityCode) {
    const parent = catalog.get(code)!.parent_code
    return edits[code] === false || (parent !== null && edits[parent] === false)
  }
  function include(code: CapabilityCode) {
    if (enabled.has(code)) return
    enabled.add(code)
    for (const prerequisite of requirements(catalog.get(code)!)) {
      if (refused(prerequisite)) missing.push({ path: code, code: prerequisite })
      else include(prerequisite)
    }
  }
  for (const item of snapshot.capabilities) {
    if (!refused(item.code) && (edits[item.code] || snapshot.capability_codes.includes(item.code)))
      include(item.code)
  }
  return {
    enabled,
    missing,
    added: [...enabled].filter((code) => !snapshot.capability_codes.includes(code)),
    removed: snapshot.capability_codes.filter((code) => !enabled.has(code)),
  }
}

export function toggleModule(
  snapshot: ModulesSnapshot,
  edits: ModuleEdits,
  code: CapabilityCode,
  enable: boolean,
) {
  const next = { ...edits, [code]: enable }
  // Só a seleção explícita de uma função volta a propor os seus pré-requisitos.
  if (enable) {
    const offered = moduleSelection({ ...snapshot, capability_codes: [] }, { [code]: true })
    for (const dependency of offered.enabled) {
      if (next[dependency] === false) delete next[dependency]
    }
  }
  return next
}
