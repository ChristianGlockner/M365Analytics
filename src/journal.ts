export type Change = {
  kind: 'neu' | 'entfernt' | 'geändert'
  resource: string
  recordKey: string
  field: string
  before: string
  after: string
}

type Row = Record<string, unknown>
type Inventory = Record<string, { rows?: Row[]; count?: number; detail?: string }>

function text(value: unknown) {
  if (value == null) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value)
}

function keyOf(row: Row, index: number) {
  return text(row.id || row.name || row.displayName || index)
}

function diffRows(resource: string, before: Row[], after: Row[], changes: Change[]) {
  const previous = new Map(before.map((row, index) => [keyOf(row, index), row]))
  const current = new Map(after.map((row, index) => [keyOf(row, index), row]))
  for (const [key, row] of current) {
    const old = previous.get(key)
    if (!old) {
      changes.push({ kind: 'neu', resource, recordKey: key, field: 'Datensatz', before: '', after: text(row.name || row.displayName || key) })
      continue
    }
    const fields = new Set([...Object.keys(old), ...Object.keys(row)])
    for (const field of fields) {
      if (field === 'id') continue
      const left = text(old[field])
      const right = text(row[field])
      if (left !== right) changes.push({ kind: 'geändert', resource, recordKey: key, field, before: left, after: right })
    }
  }
  for (const [key, row] of previous) {
    if (!current.has(key)) changes.push({ kind: 'entfernt', resource, recordKey: key, field: 'Datensatz', before: text(row.name || row.displayName || key), after: '' })
  }
}

export function diffSnapshots(previous: { inventory?: Inventory; policies?: Row[] } | null, current: { inventory?: Inventory; policies?: Row[] }) {
  const changes: Change[] = []
  if (!previous) return changes
  const resources = new Set([...Object.keys(previous.inventory || {}), ...Object.keys(current.inventory || {})])
  for (const resource of resources) {
    const before = previous.inventory?.[resource]
    const after = current.inventory?.[resource]
    if ((before?.count ?? null) !== (after?.count ?? null) && (before?.count != null || after?.count != null)) {
      changes.push({ kind: 'geändert', resource, recordKey: resource, field: 'Anzahl', before: text(before?.count), after: text(after?.count) })
    }
    if ((before?.detail || '') !== (after?.detail || '') && (before?.detail || after?.detail)) {
      changes.push({ kind: 'geändert', resource, recordKey: resource, field: 'Hinweis', before: before?.detail || '', after: after?.detail || '' })
    }
    diffRows(resource, before?.rows || [], after?.rows || [], changes)
  }
  diffRows('conditionalAccess', (previous.policies || []) as Row[], (current.policies || []) as Row[], changes)
  return changes
}
