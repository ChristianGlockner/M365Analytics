import assert from 'node:assert/strict'
import test from 'node:test'
import { acquireToken, graphGetAll, mapAppRoles } from '../src/graph.ts'
import { describeUser } from '../src/directory.ts'
import { collectWithToken } from '../src/collect.ts'
import { readJson } from '../src/json.ts'
import { permissionCatalogPath } from '../src/paths.ts'
import type { PermissionCatalog } from '../src/types.ts'

const catalog = readJson<PermissionCatalog>(permissionCatalogPath)

test('client credentials token and paged graph reads', async () => {
  const seen: string[] = []
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input)
    seen.push(url)
    if (url.includes('/oauth2/v2.0/token')) {
      const body = String(init?.body)
      assert.match(body, /grant_type=client_credentials/)
      assert.match(body, /scope=https%3A%2F%2Fgraph.microsoft.com%2F.default/)
      return new Response(JSON.stringify({ access_token: 'token-1' }), { status: 200 })
    }
    if (url.endsWith('/identity/conditionalAccess/policies')) {
      return new Response(JSON.stringify({ value: [{ displayName: 'one' }], '@odata.nextLink': 'https://graph.microsoft.com/next' }), { status: 200 })
    }
    if (url.endsWith('/next')) {
      return new Response(JSON.stringify({ value: [{ displayName: 'two' }] }), { status: 200 })
    }
    return new Response(JSON.stringify({ error: { message: 'nein' } }), { status: 403 })
  }
  const token = await acquireToken('tenant', 'client', 'secret', fetchImpl)
  assert.equal(token, 'token-1')
  const policies = await graphGetAll<{ displayName: string }>(token, 'identity/conditionalAccess/policies', fetchImpl)
  assert.deepEqual(policies.map((policy) => policy.displayName), ['one', 'two'])
  await assert.rejects(() => graphGetAll(token, 'groups', fetchImpl), /nein/)
})

test('a selected user card reads identity and memberships', async () => {
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input)
    if (url.includes('/memberOf')) return new Response(JSON.stringify({ value: [{ displayName: 'IT-Admins' }] }), { status: 200 })
    if (url.includes('/ownedObjects')) return new Response(JSON.stringify({ value: [] }), { status: 200 })
    return new Response(JSON.stringify({
      displayName: 'Anna Berger',
      userPrincipalName: 'anna.berger@beispiel.de',
      id: '11111111-1111-4111-8111-111111111111',
      userType: 'Member',
      accountEnabled: true,
      department: 'IT',
      jobTitle: 'Administratorin',
      officeLocation: 'Wien',
    }), { status: 200 })
  }
  const card = await describeUser('token', '11111111-1111-4111-8111-111111111111', fetchImpl)
  assert.equal(card.name, 'Anna Berger')
  assert.equal(card.department, 'IT')
  assert.equal(card.memberOf, 'IT-Admins')
  assert.equal(card.ownerOf, '—')
})

test('app role assignments map back to catalog values', async () => {
  const graphSp = 'sp-graph'
  const exoSp = 'sp-exo'
  const appSp = 'sp-app'
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input)
    const value = (rows: unknown[]) => new Response(JSON.stringify({ value: rows }), { status: 200 })
    if (url.includes('organization')) return value([{ displayName: 'Contoso' }])
    if (url.includes('conditionalAccess/policies')) return value([{ displayName: 'CA000', state: 'enabled' }])
    if (url.includes('/groups?')) return value([{ id: 'g1', displayName: 'Break-glass' }])
    if (url.includes(`appId eq '${catalog.graphAppId}'`) || url.includes(encodeURIComponent(`appId eq '${catalog.graphAppId}'`))) {
      return value([{ id: graphSp, appRoles: [{ id: 'role-policy', value: 'Policy.Read.All' }] }])
    }
    if (url.includes(catalog.exchangeAppId)) {
      return value([{ id: exoSp, appRoles: [{ id: catalog.exchangeManageRoleId, value: 'Exchange.ManageAsApp' }] }])
    }
    if (url.includes(`appId eq 'client-id'`) || url.includes(encodeURIComponent(`appId eq 'client-id'`))) {
      return value([{ id: appSp }])
    }
    if (url.includes(`/servicePrincipals/${appSp}/appRoleAssignments`)) {
      return value([
        { resourceId: graphSp, appRoleId: 'role-policy' },
        { resourceId: exoSp, appRoleId: catalog.exchangeManageRoleId },
      ])
    }
    if (url.includes(`/servicePrincipals/${appSp}/memberOf`)) {
      return value([{ roleTemplateId: catalog.directoryRoles[0]?.templateId }])
    }
    return new Response(JSON.stringify({ error: { message: url } }), { status: 500 })
  }
  const snapshot = await collectWithToken('token', 'client-id', catalog, fetchImpl)
  assert.equal(snapshot.organizationName, 'Contoso')
  assert.equal(snapshot.attempts['entra.conditionalAccess.policies']?.status, 'gelesen')
  assert.deepEqual(snapshot.assignedRoles, [
    { api: 'Microsoft Graph', value: 'Policy.Read.All' },
    { api: 'Office 365 Exchange Online', value: 'Exchange.ManageAsApp' },
  ])
  assert.deepEqual(snapshot.directoryRoleTemplateIds, [catalog.directoryRoles[0]?.templateId])
  assert.equal(mapAppRoles([{ resourceId: graphSp, appRoleId: 'missing' }], [{ id: graphSp, api: 'Microsoft Graph', appRoles: [] }]).length, 0)
})
