import type { BaselineFile, DirectoryGroup, ExpectedPolicy, Finding, GraphPolicy } from './types.ts'
import { listJsonFiles, readJson } from './json.ts'

const RESERVED = new Set([
  'All',
  'None',
  'GuestsOrExternalUsers',
  'AllTrusted',
  'Office365',
  'MicrosoftAdminPortals',
  'AllDevices',
])

const GROUP_LISTS = ['includeGroups', 'excludeGroups'] as const

export function loadBaselines(dir: string): BaselineFile[] {
  const files = listJsonFiles(dir)
  const baselines: BaselineFile[] = []
  for (const path of files) {
    let parsed: BaselineFile
    try {
      parsed = readJson<BaselineFile>(path)
    } catch {
      continue
    }
    if (!parsed || !Array.isArray(parsed.rules) || typeof parsed.displayName !== 'string') continue
    baselines.push({ ...parsed, sourcePath: path })
  }
  return baselines.sort((a, b) => a.displayName.localeCompare(b.displayName))
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function merge(base: unknown, extra: unknown): unknown {
  if (extra === undefined) return base
  if (base === undefined) return extra
  if (Array.isArray(base) && Array.isArray(extra)) {
    const seen = new Set<string>()
    const out: unknown[] = []
    for (const item of [...base, ...extra]) {
      const key = JSON.stringify(item)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(item)
    }
    return out
  }
  if (isObject(base) && isObject(extra)) {
    const out: Record<string, unknown> = {}
    for (const key of new Set([...Object.keys(base), ...Object.keys(extra)])) {
      out[key] = merge(base[key], extra[key])
    }
    return out
  }
  return extra
}

export function expectedFromRule(file: BaselineFile, rule: BaselineFile['rules'][number]): ExpectedPolicy {
  return {
    state: rule.state,
    conditions: merge(file.sharedConditions ?? {}, rule.conditions ?? {}) as Record<string, unknown>,
    grantControls: rule.controls?.grantControls,
    sessionControls: rule.controls?.sessionControls,
  }
}

export function materializePolicies(files: BaselineFile[], groups: DirectoryGroup[] = []): GraphPolicy[] {
  const policies: GraphPolicy[] = []
  for (const file of files) {
    for (const rule of file.rules) {
      const resolved = resolveGroupNames(expectedFromRule(file, rule), groups)
      policies.push(toGraphPolicy(rule.displayName, resolved.policy))
    }
  }
  return policies
}

export function toGraphPolicy(displayName: string, expected: ExpectedPolicy): GraphPolicy {
  return {
    id: displayName,
    displayName,
    state: expected.state,
    conditions: expected.conditions ?? {},
    grantControls: expected.grantControls ?? null,
    sessionControls: expected.sessionControls ?? null,
  }
}

function isGuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

export function groupNamesInBaselines(files: BaselineFile[]): string[] {
  const names = new Set<string>()
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit)
      return
    }
    if (!isObject(value)) return
    for (const [key, child] of Object.entries(value)) {
      if (GROUP_LISTS.includes(key as (typeof GROUP_LISTS)[number]) && Array.isArray(child)) {
        for (const item of child) {
          if (typeof item === 'string' && !isGuid(item) && !RESERVED.has(item)) names.add(item)
        }
      } else {
        visit(child)
      }
    }
  }
  for (const file of files) {
    visit(file.sharedConditions)
    for (const rule of file.rules) visit(rule.conditions)
  }
  return [...names].sort()
}

export function resolveGroupNames(
  expected: ExpectedPolicy,
  groups: DirectoryGroup[],
): { policy: ExpectedPolicy; unresolved: string[] } {
  const byName = new Map(groups.map((group) => [group.displayName.toLowerCase(), group.id]))
  const unresolved = new Set<string>()
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit)
    if (!isObject(value)) return value
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value)) {
      if (GROUP_LISTS.includes(key as (typeof GROUP_LISTS)[number]) && Array.isArray(child)) {
        out[key] = child.map((item) => {
          if (typeof item !== 'string' || isGuid(item) || RESERVED.has(item)) return item
          const id = byName.get(item.toLowerCase())
          if (!id) {
            unresolved.add(item)
            return item
          }
          return id
        })
      } else {
        out[key] = visit(child)
      }
    }
    return out
  }
  return {
    policy: visit(expected) as ExpectedPolicy,
    unresolved: [...unresolved].sort(),
  }
}

function canonicalize(value: unknown): unknown {
  if (value == null) return undefined
  if (typeof value === 'string') {
    return isGuid(value) ? value.toLowerCase() : value
  }
  if (Array.isArray(value)) {
    const items = value.map(canonicalize).filter((item) => item !== undefined)
    if (items.length === 0) return undefined
    items.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    return items
  }
  if (isObject(value)) {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value).sort()) {
      if (key.startsWith('@odata.') && key !== '@odata.type') continue
      const child = canonicalize(value[key])
      if (child !== undefined) out[key] = child
    }
    return Object.keys(out).length === 0 ? undefined : out
  }
  return value
}

export type Drift = { path: string; expected: unknown; actual: unknown }

export function diffPolicy(expected: ExpectedPolicy, actual: GraphPolicy): Drift[] {
  const left = canonicalize({
    state: expected.state,
    conditions: expected.conditions,
    grantControls: expected.grantControls,
    sessionControls: expected.sessionControls,
  })
  const right = canonicalize({
    state: actual.state,
    conditions: actual.conditions,
    grantControls: actual.grantControls,
    sessionControls: actual.sessionControls,
  })
  const drifts: Drift[] = []
  walk(left, right, '', drifts)
  return drifts
}

function walk(expected: unknown, actual: unknown, path: string, drifts: Drift[]) {
  if (JSON.stringify(expected) === JSON.stringify(actual)) return
  if (isObject(expected) && isObject(actual)) {
    for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
      walk(expected[key], actual[key], path ? `${path}.${key}` : key, drifts)
    }
    return
  }
  drifts.push({ path: path || '$', expected: expected ?? null, actual: actual ?? null })
}

export function evaluateBaselines(
  files: BaselineFile[],
  policies: GraphPolicy[],
  groups: DirectoryGroup[],
): Finding[] {
  const findings: Finding[] = []
  const knownNames = new Set<string>()
  const byName = new Map<string, GraphPolicy>()
  for (const policy of policies) {
    if (!policy.displayName) continue
    byName.set(policy.displayName, policy)
  }

  for (const name of groupNamesInBaselines(files)) {
    const found = groups.some((group) => group.displayName.toLowerCase() === name.toLowerCase())
    if (found) continue
    findings.push({
      id: `ca.group:${name}`,
      pack: 'conditional-access',
      workload: 'Entra',
      severity: 'high',
      status: 'error',
      title: `Gruppe „${name}“ ist in der Baseline ein Platzhalter`,
      detail: 'Der Anzeigename kommt in den Vorgaben vor, im Tenant gibt es keine Gruppe mit diesem Namen. Vor dem Ausrollen ersetzen, wie in der CA-Baseline beschrieben.',
      evidence: { group: name },
    })
  }

  for (const file of files) {
    for (const rule of file.rules) {
      knownNames.add(rule.displayName)
      const expected = expectedFromRule(file, rule)
      const resolved = resolveGroupNames(expected, groups)
      const actual = byName.get(rule.displayName)
      if (!actual) {
        findings.push({
          id: `ca.rule:${rule.id}`,
          pack: file.id,
          workload: 'Entra',
          severity: 'high',
          status: 'fail',
          title: `${rule.displayName} fehlt im Tenant`,
          detail: rule.description || file.description || 'Die Regel aus der Baseline ist nicht angelegt.',
          evidence: { baseline: file.displayName, ruleId: rule.id },
        })
        continue
      }
      const drifts = diffPolicy(resolved.policy, actual)
      if (drifts.length === 0) {
        findings.push({
          id: `ca.rule:${rule.id}`,
          pack: file.id,
          workload: 'Entra',
          severity: 'info',
          status: 'pass',
          title: rule.displayName,
          detail: rule.description || 'Entspricht der Baseline.',
        })
        continue
      }
      findings.push({
        id: `ca.rule:${rule.id}`,
        pack: file.id,
        workload: 'Entra',
        severity: 'high',
        status: 'fail',
        title: `${rule.displayName} weicht von der Baseline ab`,
        detail: drifts.map((drift) => `${drift.path}: Vorgabe ${preview(drift.expected)}, Tenant ${preview(drift.actual)}`).join('; '),
        evidence: drifts,
      })
    }
  }

  for (const policy of policies) {
    const name = policy.displayName
    if (!name || knownNames.has(name)) continue
    findings.push({
      id: `ca.extra:${name}`,
      pack: 'conditional-access',
      workload: 'Entra',
      severity: 'low',
      status: 'info',
      title: `${name} steht nicht in der Baseline`,
      detail: 'Die Policy ist im Tenant vorhanden und in keiner geladenen Vorgabe enthalten.',
      evidence: { state: policy.state ?? null },
    })
  }
  return findings
}

function preview(value: unknown): string {
  const text = JSON.stringify(value)
  if (!text) return 'leer'
  return text.length > 180 ? `${text.slice(0, 177)}...` : text
}
