import { accessFindings, diffAccess } from './access.ts'
import { evaluateBaselines } from './baseline.ts'
import { evaluateCis } from './cis.ts'
import { coverageReport } from './coverage.ts'
import type { BaselineFile, Finding, PermissionCatalog, TenantSnapshot, WorkloadResource } from './types.ts'

export function evaluateSnapshot(
  snapshot: TenantSnapshot,
  baselines: BaselineFile[],
  catalog: PermissionCatalog,
  resources: WorkloadResource[],
): { findings: Finding[]; coverage: ReturnType<typeof coverageReport> } {
  const findings = [
    ...accessFindings(diffAccess(catalog, snapshot.assignedRoles, snapshot.directoryRoleTemplateIds)),
    ...evaluateCis(snapshot.policies),
    ...evaluateBaselines(baselines, snapshot.policies, snapshot.groups),
  ]
  return { findings, coverage: coverageReport(resources, snapshot.attempts) }
}

export function summarize(findings: Finding[]) {
  const summary = { pass: 0, fail: 0, error: 0, info: 0 }
  for (const finding of findings) summary[finding.status] += 1
  const decided = summary.pass + summary.fail
  return {
    ...summary,
    score: decided === 0 ? 0 : Math.round((summary.pass / decided) * 100),
  }
}

export function compareFindingSets(older: Finding[], newer: Finding[]) {
  const rank = (status: Finding['status']) => (status === 'pass' ? 0 : status === 'info' ? 1 : 2)
  const previous = new Map(older.map((finding) => [finding.id, finding]))
  const current = new Map(newer.map((finding) => [finding.id, finding]))
  const opened = []
  const closed = []
  const changed = []
  for (const finding of newer) {
    const before = previous.get(finding.id)
    if (!before) {
      if (rank(finding.status) > 1) opened.push(finding)
      continue
    }
    if (before.status !== finding.status) {
      changed.push({ id: finding.id, title: finding.title, from: before.status, to: finding.status })
      if (rank(before.status) <= 1 && rank(finding.status) > 1) opened.push(finding)
      if (rank(before.status) > 1 && rank(finding.status) <= 1) closed.push(finding)
    }
  }
  for (const finding of older) {
    if (!current.has(finding.id) && rank(finding.status) > 1) closed.push(finding)
  }
  return { opened, closed, changed }
}
