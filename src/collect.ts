import { requiredRoles } from './access.ts'
import { materializePolicies } from './baseline.ts'
import { acquireToken, acquireTokenWithCertificate, graphCount, graphGet, graphGetAll, mapAppRoles, readGroups, readPolicies } from './graph.ts'
import type {
  AppRoleAssignment,
  BaselineFile,
  CoverageStatus,
  PermissionCatalog,
  ServiceRoleCatalog,
  TenantSnapshot,
  InventoryNote,
} from './types.ts'

type FetchLike = typeof fetch

function failure(error: unknown): { status: CoverageStatus; detail: string } {
  const statusCode = (error as { status?: number }).status
  if (statusCode === 403) return { status: 'verweigert', detail: error instanceof Error ? error.message : 'Zugriff verweigert' }
  return { status: 'fehler', detail: error instanceof Error ? error.message : 'Unbekannter Fehler' }
}

export function fixtureSnapshot(files: BaselineFile[], catalog: PermissionCatalog): TenantSnapshot {
  const groups = [{ id: '11111111-1111-1111-1111-111111111111', displayName: 'Break-glass' }]
  const policies = materializePolicies(files, groups).filter((policy) => policy.displayName !== 'CA002-Global-IdentityProtection-AnyApp-AnyPlatform-Block-LegacyAuthentication')
  const ca000 = policies.find((policy) => policy.displayName === 'CA000-Global-IdentityProtection-AnyApp-AnyPlatform-MFA')
  if (ca000) ca000.state = 'enabledForReportingButNotEnforced'
  policies.push({
    id: 'extra',
    displayName: 'CA999-Custom-Block-Legacy',
    state: 'enabled',
    conditions: { clientAppTypes: ['exchangeActiveSync', 'other'] },
    grantControls: { operator: 'OR', builtInControls: ['block'] },
    sessionControls: null,
  })
  const read: CoverageStatus = 'gelesen'
  return {
    organizationName: 'Beispieltenant',
    policies,
    groups,
    assignedRoles: requiredRoles(catalog).map((role) => ({ api: role.api, value: role.value })),
    directoryRoleTemplateIds: catalog.directoryRoles.map((role) => role.templateId),
    attempts: {
      'entra.organization': { status: read },
      'entra.conditionalAccess.policies': { status: read },
      'entra.groups': { status: read },
      'entra.appRoleAssignments': { status: read },
      'entra.directoryRoles': { status: read },
      'entra.users': { status: read },
      'entra.activatedRoles': { status: read },
      'admin.licenses': { status: read },
      'admin.domains': { status: read },
      'entra.devices': { status: read },
      'entra.applications': { status: read },
      'entra.servicePrincipals': { status: read },
      'entra.namedLocations': { status: read },
      'entra.authenticationMethods': { status: read },
      'entra.authorizationPolicy': { status: read },
      'entra.riskyUsers': { status: read },
      'sharepoint.sites': { status: read },
      'teams.teams': { status: read },
      'intune.devices': { status: read },
      'intune.compliance': { status: read },
      'intune.configuration': { status: read },
      'purview.labels': { status: read },
      'defender.secureScore': { status: read },
    },
    inventory: {
      'entra.organization': { detail: 'Beispieltenant' },
      'entra.conditionalAccess.policies': { count: policies.length },
      'entra.groups': { count: groups.length },
      'entra.users': { count: 1280 },
      'entra.activatedRoles': { count: 18 },
      'admin.licenses': { count: 6 },
      'admin.domains': { count: 2, detail: 'beispiel.onmicrosoft.com, beispiel.de' },
      'entra.devices': { count: 310 },
      'entra.applications': { count: 46 },
      'entra.servicePrincipals': { count: 120 },
      'entra.namedLocations': { count: 3 },
      'entra.authenticationMethods': { detail: 'Microsoft Authenticator und FIDO2 gelesen' },
      'entra.authorizationPolicy': { detail: 'Tenant-Erstellung und Gastzugriff gelesen' },
      'entra.riskyUsers': { count: 4 },
      'sharepoint.sites': { count: 22 },
      'teams.teams': { count: 14 },
      'intune.devices': { count: 240 },
      'intune.compliance': { count: 3 },
      'intune.configuration': { count: 8 },
      'purview.labels': { count: 7 },
      'defender.secureScore': { detail: '62 von 100' },
    },
  }
}

type Member = { '@odata.type'?: string; roleTemplateId?: string }

export async function collectWithToken(
  token: string,
  clientId: string,
  catalog: PermissionCatalog,
  fetchImpl: FetchLike = fetch,
): Promise<TenantSnapshot> {
  const snapshot: TenantSnapshot = {
    policies: [],
    groups: [],
    assignedRoles: [],
    directoryRoleTemplateIds: [],
    attempts: {},
    inventory: {},
  }

  try {
    const orgs = await graphGetAll<{ displayName?: string }>(token, 'organization?$select=displayName', fetchImpl)
    snapshot.organizationName = orgs[0]?.displayName
    snapshot.attempts['entra.organization'] = { status: orgs.length ? 'gelesen' : 'leer' }
  } catch (error) {
    snapshot.attempts['entra.organization'] = failure(error)
  }

  try {
    snapshot.policies = await readPolicies(token, fetchImpl)
    snapshot.attempts['entra.conditionalAccess.policies'] = {
      status: snapshot.policies.length ? 'gelesen' : 'leer',
    }
  } catch (error) {
    snapshot.attempts['entra.conditionalAccess.policies'] = failure(error)
  }

  try {
    snapshot.groups = await readGroups(token, fetchImpl)
    snapshot.attempts['entra.groups'] = { status: snapshot.groups.length ? 'gelesen' : 'leer' }
  } catch (error) {
    snapshot.attempts['entra.groups'] = failure(error)
  }

  try {
    const apps = await graphGetAll<{ id: string }>(
      token,
      `servicePrincipals?$filter=${encodeURIComponent(`appId eq '${clientId}'`)}&$select=id,appId`,
      fetchImpl,
    )
    const app = apps[0]
    if (!app) {
      snapshot.attempts['entra.appRoleAssignments'] = { status: 'fehler', detail: 'Service Principal der App-Registrierung wurde nicht gefunden.' }
      snapshot.attempts['entra.directoryRoles'] = { status: 'fehler', detail: 'Service Principal der App-Registrierung wurde nicht gefunden.' }
    } else {
    const assignments = await graphGetAll<AppRoleAssignment>(
      token,
      `servicePrincipals/${app.id}/appRoleAssignments?$select=resourceId,appRoleId`,
      fetchImpl,
    )
    const services: ServiceRoleCatalog[] = []
    for (const service of [
      { id: catalog.graphAppId, api: 'Microsoft Graph' },
      { id: catalog.exchangeAppId, api: 'Office 365 Exchange Online' },
    ]) {
      const found = await graphGetAll<{ id: string; appRoles?: { id: string; value: string }[] }>(
        token,
        `servicePrincipals?$filter=${encodeURIComponent(`appId eq '${service.id}'`)}&$select=id,appRoles`,
        fetchImpl,
      )
      if (found[0]) services.push({ id: found[0].id, api: service.api, appRoles: found[0].appRoles ?? [] })
    }
    snapshot.assignedRoles = mapAppRoles(assignments, services)
    snapshot.attempts['entra.appRoleAssignments'] = { status: 'gelesen' }

    const members = await graphGetAll<Member>(token, `servicePrincipals/${app.id}/memberOf`, fetchImpl)
    snapshot.directoryRoleTemplateIds = members
      .filter((member) => member.roleTemplateId)
      .map((member) => member.roleTemplateId as string)
    snapshot.attempts['entra.directoryRoles'] = { status: 'gelesen' }
    }
  } catch (error) {
    const result = failure(error)
    if (!snapshot.attempts['entra.appRoleAssignments']) snapshot.attempts['entra.appRoleAssignments'] = result
    if (!snapshot.attempts['entra.directoryRoles']) snapshot.attempts['entra.directoryRoles'] = result
  }

  await readSurfaces(snapshot, token, fetchImpl)
  return snapshot
}

async function rememberList(snapshot: TenantSnapshot, id: string, token: string, path: string, fetchImpl: FetchLike) {
  try {
    const rows = await graphGetAll<Record<string, unknown>>(token, path, fetchImpl)
    const note: InventoryNote = { count: rows.length }
    if (id === 'defender.secureScore' && rows[0]) {
      const current = rows[0].currentScore
      const max = rows[0].maxScore
      if (typeof current === 'number' && typeof max === 'number' && max > 0) note.detail = `${Math.round((current / max) * 100)} von 100`
    }
    if (id === 'admin.domains') {
      const names = rows.map((row) => row.id).filter((name): name is string => typeof name === 'string')
      if (names.length) note.detail = names.join(', ')
    }
    snapshot.inventory[id] = note
    snapshot.attempts[id] = { status: rows.length ? 'gelesen' : 'leer' }
  } catch (error) {
    snapshot.attempts[id] = failure(error)
  }
}

async function rememberCount(snapshot: TenantSnapshot, id: string, token: string, path: string, fetchImpl: FetchLike) {
  try {
    const count = await graphCount(token, path, fetchImpl)
    snapshot.inventory[id] = { count }
    snapshot.attempts[id] = { status: count ? 'gelesen' : 'leer' }
  } catch (error) {
    snapshot.attempts[id] = failure(error)
  }
}

async function readSurfaces(snapshot: TenantSnapshot, token: string, fetchImpl: FetchLike) {
  const lists = [
    ['admin.domains', 'domains?$select=id,isDefault'],
    ['admin.licenses', 'subscribedSkus?$select=skuId,skuPartNumber,consumedUnits'],
    ['entra.activatedRoles', 'directoryRoles?$select=id,displayName'],
    ['entra.namedLocations', 'identity/conditionalAccess/namedLocations?$select=id,displayName'],
    ['intune.compliance', 'deviceManagement/deviceCompliancePolicies?$select=id,displayName'],
    ['intune.configuration', 'deviceManagement/deviceConfigurations?$select=id,displayName'],
    ['purview.labels', 'security/informationProtection/sensitivityLabels'],
    ['defender.secureScore', 'security/secureScores?$top=1'],
  ] as const
  for (const [id, path] of lists) await rememberList(snapshot, id, token, path, fetchImpl)

  const counts = [
    ['entra.users', 'users/$count'],
    ['entra.applications', 'applications/$count'],
    ['entra.servicePrincipals', 'servicePrincipals/$count'],
    ['entra.devices', 'devices/$count'],
    ['entra.riskyUsers', 'identityProtection/riskyUsers/$count'],
    ['sharepoint.sites', 'sites/$count'],
    ['teams.teams', "groups/$count?$filter=resourceProvisioningOptions/Any(x:x eq 'Team')"],
    ['intune.devices', 'deviceManagement/managedDevices/$count'],
  ] as const
  for (const [id, path] of counts) await rememberCount(snapshot, id, token, path, fetchImpl)

  try {
    const policy = await graphGet<Record<string, unknown>>(token, 'policies/authorizationPolicy', fetchImpl)
    const guests = policy.allowInvitesFrom
    snapshot.inventory['entra.authorizationPolicy'] = { detail: typeof guests === 'string' ? `Einladungen: ${guests}` : 'Benutzereinstellungen gelesen' }
    snapshot.attempts['entra.authorizationPolicy'] = { status: 'gelesen' }
  } catch (error) {
    snapshot.attempts['entra.authorizationPolicy'] = failure(error)
  }

  try {
    await graphGet(token, 'policies/authenticationMethodsPolicy', fetchImpl)
    snapshot.inventory['entra.authenticationMethods'] = { detail: 'Richtlinie gelesen' }
    snapshot.attempts['entra.authenticationMethods'] = { status: 'gelesen' }
  } catch (error) {
    snapshot.attempts['entra.authenticationMethods'] = failure(error)
  }
}

export async function collectWithCertificate(
  tenantId: string,
  clientId: string,
  certificatePem: string,
  privateKeyPem: string,
  catalog: PermissionCatalog,
  fetchImpl: FetchLike = fetch,
) {
  const token = await acquireTokenWithCertificate(tenantId, clientId, certificatePem, privateKeyPem, fetchImpl)
  return collectWithToken(token, clientId, catalog, fetchImpl)
}

export async function collectLive(
  tenantId: string,
  clientId: string,
  clientSecret: string,
  catalog: PermissionCatalog,
  fetchImpl: FetchLike = fetch,
): Promise<TenantSnapshot> {
  const token = await acquireToken(tenantId, clientId, clientSecret, fetchImpl)
  return collectWithToken(token, clientId, catalog, fetchImpl)
}
