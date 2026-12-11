import { requiredRoles } from './access.ts'
import { materializePolicies } from './baseline.ts'
import { acquireToken, graphGetAll, mapAppRoles, readGroups, readPolicies } from './graph.ts'
import type {
  AppRoleAssignment,
  BaselineFile,
  CoverageStatus,
  PermissionCatalog,
  ServiceRoleCatalog,
  TenantSnapshot,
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
      return snapshot
    }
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
  } catch (error) {
    const result = failure(error)
    if (!snapshot.attempts['entra.appRoleAssignments']) snapshot.attempts['entra.appRoleAssignments'] = result
    if (!snapshot.attempts['entra.directoryRoles']) snapshot.attempts['entra.directoryRoles'] = result
  }

  return snapshot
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
