interface ListPosition {
  context: string
  root: string
  filters: string
  rowId?: string
  offset?: number
}

// Somente a referência opaca entra no histórico do navegador.
const positions = new Map<string, ListPosition>()
const revisions = new Map<string, string | undefined>()

export function clearListNavigation(context: string) {
  for (const [token, position] of positions)
    if (position.context === context) positions.delete(token)
  revisions.delete(context)
}

export function verifyListNavigation(context: string, revision?: string) {
  if (revisions.has(context) && revisions.get(context) !== revision) clearListNavigation(context)
  revisions.set(context, revision)
}

export function saveListPosition(token: string, position: ListPosition) {
  positions.delete(token)
  if (positions.size >= 100) {
    const oldest = positions.keys().next().value
    if (oldest !== undefined) positions.delete(oldest)
  }
  positions.set(token, position)
}

export function getListPosition(token: string, context: string, root: string) {
  const value = positions.get(token)
  if (value?.context === context && value.root === root) return value
}
