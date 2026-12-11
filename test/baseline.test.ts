import assert from 'node:assert/strict'
import test from 'node:test'
import { diffAccess, isWritePermission, requiredRoles } from '../src/access.ts'
import { evaluateBaselines, loadBaselines, materializePolicies } from '../src/baseline.ts'
import { evaluateCis } from '../src/cis.ts'
import { fixtureSnapshot } from '../src/collect.ts'
import { evaluateSnapshot } from '../src/evaluate.ts'
import { readJson } from '../src/json.ts'
import { defaultBaselineDir, permissionCatalogPath, workloadCatalogPath } from '../src/paths.ts'
import type { PermissionCatalog, WorkloadResource } from '../src/types.ts'

const catalog = readJson<PermissionCatalog>(permissionCatalogPath)
const workloads = readJson<WorkloadResource[]>(workloadCatalogPath)
const baselines = loadBaselines(defaultBaselineDir)

test('shipped baselines round-trip when placeholder groups exist', () => {
  assert.ok(baselines.length >= 6)
  const groups = [
    { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', displayName: 'Break-glass' },
    { id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', displayName: 'Service-Accounts' },
  ]
  const findings = evaluateBaselines(baselines, materializePolicies(baselines, groups), groups)
  const bad = findings.filter((finding) => finding.status !== 'pass')
  assert.deepEqual(bad, [])
})

test('CIS checks the tenant policies, not the personal baseline text', () => {
  const snapshot = fixtureSnapshot(baselines, catalog)
  const byId = new Map(evaluateCis(snapshot.policies).map((finding) => [finding.id, finding.status]))
  assert.equal(byId.get('cis:5.2.2.2'), 'fail')
  assert.equal(byId.get('cis:5.2.2.3'), 'fail')
  assert.equal(byId.get('cis:5.2.2.1'), 'pass')
  assert.equal(byId.get('cis:5.2.2.5'), 'pass')
  assert.equal(byId.get('cis.area:2'), 'info')
  assert.equal(byId.get('cis.area:5'), undefined)
})

test('fixture tenant shows the CA gaps the baseline is meant to catch', () => {
  const snapshot = fixtureSnapshot(baselines, catalog)
  const { findings } = evaluateSnapshot(snapshot, baselines, catalog, workloads)
  const byId = new Map(findings.map((finding) => [finding.id, finding.status]))
  assert.equal(byId.get('ca.rule:ca000'), 'fail')
  assert.equal(byId.get('ca.rule:ca002'), 'fail')
  assert.equal(byId.get('ca.group:Service-Accounts'), 'error')
  assert.equal(byId.get('ca.group:Break-glass'), undefined)
  assert.equal(byId.get('ca.extra:CA999-Custom-Block-Legacy'), 'info')
  assert.equal(byId.get('access.complete'), 'pass')
  assert.equal(byId.get('ca.rule:ca003'), 'pass')
})

test('analytics catalog is read-only and names every workload role once', () => {
  const roles = requiredRoles(catalog)
  assert.ok(roles.some((role) => role.value === 'Policy.Read.All' && role.api === 'Microsoft Graph'))
  assert.ok(roles.some((role) => role.value === 'Exchange.ManageAsApp' && role.api === 'Office 365 Exchange Online'))
  assert.equal(roles.some((role) => isWritePermission(role.value)), false)
  assert.equal(catalog.directoryRoles[0]?.templateId, 'f2ef992c-3afb-46b9-b7cf-a126ee74c451')
  const planned = catalog.workloads.filter((workload) => workload.status === 'Geplant')
  assert.equal(planned.some((workload) => workload.permissions.length > 0), false)
})

test('missing app role and write permission are both findings', () => {
  const diff = diffAccess(
    catalog,
    [
      { api: 'Microsoft Graph', value: 'Policy.ReadWrite.ConditionalAccess' },
      { api: 'Microsoft Graph', value: 'Group.Read.All' },
    ],
    [],
  )
  assert.ok(diff.missing.some((role) => role.value === 'Policy.Read.All'))
  assert.equal(diff.missing.some((role) => role.value === 'Group.Read.All'), false)
  assert.equal(diff.missingDirectoryRoles.length, 1)
  assert.equal(diff.tooBroad[0]?.value, 'Policy.ReadWrite.ConditionalAccess')
})
