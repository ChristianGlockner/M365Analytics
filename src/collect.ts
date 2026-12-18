import { requiredRoles } from './access.ts'
import { materializePolicies } from './baseline.ts'
import { acquireToken, acquireTokenWithCertificate, graphCount, graphGet, graphGetAll, graphGetLimited, mapAppRoles, readGroups, readPolicies } from './graph.ts'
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
  const groups = [
    { id: '11111111-1111-1111-1111-111111111111', displayName: 'Break-glass' },
    { id: '55555555-5555-4555-8555-555555555555', displayName: 'IT-Admins' },
    { id: '66666666-6666-4666-8666-666666666666', displayName: 'Vertrieb' },
  ]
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
  const snapshot = {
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
      'entra.guests': { status: read },
      'm365.contacts': { status: read },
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
      'powerplatform.environments': { status: read },
      'powerplatform.dlp': { status: read },
      'powerplatform.apps': { status: read },
      'powerplatform.flows': { status: read },
      'powerplatform.pages': { status: read },
      'powerplatform.copilot': { status: read },
      'powerplatform.capacity': { status: read },
      'powerplatform.settings': { status: read },
    },
    inventory: {
      'entra.organization': { detail: 'Beispieltenant' },
      'entra.conditionalAccess.policies': { count: policies.length },
      'entra.groups': {
        count: groups.length,
        columns: [{ id: 'name', label: 'Gruppe' }],
        rows: groups.map((group) => ({ name: group.displayName })),
      },
      'entra.users': {
        count: 1280,
        detail: '4 von 1280',
        columns: [
          { id: 'name', label: 'Name' },
          { id: 'upn', label: 'Anmeldung' },
          { id: 'type', label: 'Typ' },
          { id: 'enabled', label: 'Aktiv' },
          { id: 'licenses', label: 'Lizenzen' },
        ],
        rows: [
          { name: 'Anna Berger', upn: 'anna.berger@beispiel.de', type: 'Member', enabled: 'ja', licenses: 'Microsoft 365 E5', id: '11111111-1111-4111-8111-111111111111', department: 'IT', title: 'Administratorin', office: 'Wien', company: 'Beispieltenant', domain: 'beispiel.de', created: '2024-03-12T08:15:00Z', memberOf: 'Break-glass, IT-Admins', ownerOf: 'IT-Admins' },
          { name: 'Jonas Keller', upn: 'jonas.keller@beispiel.de', type: 'Member', enabled: 'ja', licenses: 'Microsoft 365 E3', id: '22222222-2222-4222-8222-222222222222', department: 'Vertrieb', title: 'Sachbearbeiter', office: 'Linz', company: 'Beispieltenant', domain: 'beispiel.de', created: '2023-11-02T09:00:00Z', memberOf: 'Vertrieb', ownerOf: '—' },
          { name: 'Lea Hofmann', upn: 'lea.hofmann@beispiel.de', type: 'Member', enabled: 'nein', licenses: '', id: '33333333-3333-4333-8333-333333333333', department: 'Personal', title: 'Assistenz', office: 'Wien', company: 'Beispieltenant', domain: 'beispiel.de', created: '2022-06-18T07:40:00Z', memberOf: '—', ownerOf: '—' },
          { name: 'Dienst Backup', upn: 'backup@beispiel.de', type: 'Member', enabled: 'ja', licenses: '', id: '44444444-4444-4444-8444-444444444444', department: '', title: 'Dienstkonto', office: '', company: 'Beispieltenant', domain: 'beispiel.de', created: '2021-01-08T06:00:00Z', memberOf: 'Break-glass', ownerOf: '—' },
        ],
      },
      'entra.guests': {
        count: 36,
        detail: '2 von 36',
        columns: [
          { id: 'name', label: 'Name' },
          { id: 'upn', label: 'Anmeldung' },
          { id: 'enabled', label: 'Aktiv' },
        ],
        rows: [
          { name: 'Mira Soler', upn: 'mira.soler_partner.com#EXT#@beispiel.de', enabled: 'ja' },
          { name: 'Tom Meier', upn: 'tom.meier_fabrikam.com#EXT#@beispiel.de', enabled: 'nein' },
        ],
      },
      'm365.contacts': {
        count: 2,
        columns: [
          { id: 'name', label: 'Name' },
          { id: 'mail', label: 'E-Mail' },
        ],
        rows: [
          { name: 'Empfang', mail: 'empfang@beispiel.de' },
          { name: 'Partnerdesk', mail: 'partner@contoso.com' },
        ],
      },
      'entra.activatedRoles': {
        count: 18,
        detail: '1 von 18',
        columns: [{ id: 'name', label: 'Name' }],
        rows: [{ id: 'role-reader', name: 'Global Reader' }],
      },
      'admin.licenses': {
        count: 6,
        columns: [
          { id: 'name', label: 'Lizenz' },
          { id: 'used', label: 'Zugewiesen' },
          { id: 'total', label: 'Verfügbar' },
        ],
        rows: [
          { id: 'e5', name: 'Microsoft 365 E5', used: '420', total: '500' },
          { id: 'e3', name: 'Microsoft 365 E3', used: '610', total: '700' },
          { id: 'exo', name: 'Exchange Online (Plan 2)', used: '40', total: '50' },
        ],
      },
      'admin.domains': {
        count: 2,
        detail: 'beispiel.onmicrosoft.com, beispiel.de',
        columns: [
          { id: 'name', label: 'Domäne' },
          { id: 'default', label: 'Standard' },
        ],
        rows: [
          { name: 'beispiel.de', default: 'ja' },
          { name: 'beispiel.onmicrosoft.com', default: 'nein' },
        ],
      },
      'entra.devices': {
        count: 310,
        detail: '1 von 310',
        columns: [{ id: 'name', label: 'Gerät' }, { id: 'os', label: 'System' }, { id: 'enabled', label: 'Aktiv' }, { id: 'trust', label: 'Vertrauen' }],
        rows: [{ id: 'dev-anna', name: 'NB-ANNA', os: 'Windows', enabled: 'ja', trust: 'Azure AD joined' }],
      },
      'entra.applications': {
        count: 46,
        detail: '1 von 46',
        columns: [{ id: 'name', label: 'App' }, { id: 'appId', label: 'App-Id' }, { id: 'audience', label: 'Zielgruppe' }],
        rows: [{ id: 'app-analytics', name: 'M365-Analytics', appId: 'app-analytics', audience: 'AzureADMyOrg' }],
      },
      'entra.servicePrincipals': { count: 120 },
      'entra.namedLocations': { count: 3 },
      'entra.authenticationMethods': { detail: 'Microsoft Authenticator und FIDO2 gelesen' },
      'entra.authorizationPolicy': { detail: 'Tenant-Erstellung und Gastzugriff gelesen' },
      'entra.riskyUsers': { count: 4 },
      'sharepoint.sites': { count: 22 },
      'teams.teams': { count: 14 },
      'intune.devices': {
        count: 240,
        detail: '1 von 240',
        columns: [{ id: 'name', label: 'Gerät' }, { id: 'os', label: 'System' }, { id: 'compliance', label: 'Compliance' }, { id: 'user', label: 'Benutzer' }],
        rows: [{ id: 'mdm-anna', name: 'PHONE-ANNA', os: 'iOS', compliance: 'compliant', user: 'anna.berger@beispiel.de' }],
      },
      'intune.compliance': { count: 3 },
      'intune.configuration': { count: 8 },
      'purview.labels': { count: 7 },
      'defender.secureScore': { detail: '62 von 100' },
      'powerplatform.environments': {
        count: 2,
        columns: [{ id: 'name', label: 'Umgebung' }, { id: 'type', label: 'Typ' }, { id: 'region', label: 'Region' }],
        rows: [
          { id: 'env-prod', name: 'Produktion', type: 'Production', region: 'europe' },
          { id: 'env-dev', name: 'Entwicklung', type: 'Sandbox', region: 'europe' },
        ],
      },
      'powerplatform.dlp': {
        count: 1,
        columns: [{ id: 'name', label: 'Richtlinie' }, { id: 'scope', label: 'Bereich' }],
        rows: [{ id: 'dlp-default', name: 'Standard', scope: 'Alle Umgebungen außer Produktion' }],
      },
      'powerplatform.apps': {
        count: 1,
        columns: [{ id: 'name', label: 'App' }, { id: 'environment', label: 'Umgebung' }, { id: 'owner', label: 'Besitzer' }],
        rows: [{ id: 'app-leave', name: 'Urlaubsantrag', environment: 'Produktion', owner: 'Anna Berger' }],
      },
      'powerplatform.flows': {
        count: 1,
        columns: [{ id: 'name', label: 'Flow' }, { id: 'environment', label: 'Umgebung' }, { id: 'state', label: 'Status' }],
        rows: [{ id: 'flow-leave', name: 'Freigabe Urlaub', environment: 'Produktion', state: 'Started' }],
      },
      'powerplatform.pages': { count: 0, columns: [{ id: 'name', label: 'Site' }], rows: [] },
      'powerplatform.copilot': { count: 0, columns: [{ id: 'name', label: 'Copilot' }], rows: [] },
      'powerplatform.capacity': { detail: 'Dataverse 4 GB von 10 GB' },
      'powerplatform.settings': { detail: 'Umgebungserstellung nur für Administratoren' },
    },
  }
  attachKnownRows(snapshot)
  return snapshot
}

type Member = { '@odata.type'?: string; roleTemplateId?: string }

export async function collectWithToken(
  token: string,
  clientId: string,
  catalog: PermissionCatalog,
  fetchImpl: FetchLike = fetch,
): Promise<TenantSnapshot> {
  skuNames.clear()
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
  attachKnownRows(snapshot)
  return snapshot
}

function text(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'boolean') return value ? 'ja' : 'nein'
  if (typeof value === 'number') return String(value)
  return String(value)
}

function attachKnownRows(snapshot: TenantSnapshot) {
  const groups = snapshot.groups.slice(0, 200).map((group) => ({ id: group.id, name: group.displayName }))
  if (groups.length) {
    snapshot.inventory['entra.groups'] = {
      count: snapshot.groups.length,
      columns: [{ id: 'name', label: 'Gruppe' }],
      rows: groups,
      detail: snapshot.groups.length > groups.length ? `${groups.length} von ${snapshot.groups.length}` : undefined,
    }
  }
  const policies = snapshot.policies.slice(0, 200).map((policy) => ({ id: policy.id || policy.displayName || '', name: policy.displayName, state: policy.state || '' }))
  if (policies.length) {
    snapshot.inventory['entra.conditionalAccess.policies'] = {
      ...snapshot.inventory['entra.conditionalAccess.policies'],
      count: snapshot.policies.length,
      columns: [{ id: 'name', label: 'Policy' }, { id: 'state', label: 'Status' }],
      rows: policies,
    }
  }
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
      note.columns = [{ id: 'name', label: 'Domäne' }, { id: 'default', label: 'Standard' }]
      note.rows = rows.map((row) => ({ id: text(row.id), name: text(row.id), default: row.isDefault === true ? 'ja' : 'nein' }))
    }
    if (id === 'admin.licenses') {
      note.columns = [{ id: 'name', label: 'Lizenz' }, { id: 'used', label: 'Zugewiesen' }, { id: 'total', label: 'Verfügbar' }]
      note.rows = rows.map((row) => {
        const prepaid = row.prepaidUnits as { enabled?: number } | undefined
        const name = text(row.skuPartNumber)
        if (typeof row.skuId === 'string') skuNames.set(row.skuId, name)
        return { id: text(row.skuId) || name, name, used: text(row.consumedUnits), total: text(prepaid?.enabled) }
      })
    }
    if (id === 'entra.activatedRoles' || id === 'entra.namedLocations' || id === 'intune.compliance' || id === 'intune.configuration' || id === 'purview.labels') {
      note.columns = [{ id: 'name', label: 'Name' }]
      note.rows = rows.map((row) => ({ id: text(row.id), name: text(row.displayName || row.name) })).filter((row) => row.name)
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

  await readRecords(snapshot, token, fetchImpl)
}

const recordLimit = 200
const skuNames = new Map<string, string>()

async function readRecords(snapshot: TenantSnapshot, token: string, fetchImpl: FetchLike) {
  const specs: Array<{
    id: string
    path: string
    headers?: Record<string, string>
    columns: { id: string; label: string }[]
    map: (row: Record<string, unknown>) => Record<string, string>
  }> = [
    {
      id: 'entra.users',
      path: 'users?$select=id,displayName,userPrincipalName,userType,accountEnabled,assignedLicenses,department,jobTitle,officeLocation,companyName,createdDateTime&$top=200',
      columns: [
        { id: 'name', label: 'Name' },
        { id: 'upn', label: 'Anmeldung' },
        { id: 'type', label: 'Typ' },
        { id: 'enabled', label: 'Aktiv' },
        { id: 'licenses', label: 'Lizenzen' },
      ],
      map: (row) => ({
        name: text(row.displayName),
        upn: text(row.userPrincipalName),
        type: text(row.userType) || 'Member',
        enabled: row.accountEnabled === false ? 'nein' : 'ja',
        licenses: Array.isArray(row.assignedLicenses)
          ? row.assignedLicenses.map((item) => skuNames.get(String((item as { skuId?: string }).skuId)) || '').filter(Boolean).join(', ')
          : '',
        id: text(row.id),
        department: text(row.department),
        title: text(row.jobTitle),
        office: text(row.officeLocation),
        company: text(row.companyName),
        created: text(row.createdDateTime),
        domain: text(row.userPrincipalName).includes('@') ? text(row.userPrincipalName).split('@')[1] : '',
      }),
    },
    {
      id: 'entra.guests',
      path: "users?$filter=userType eq 'Guest'&$select=id,displayName,userPrincipalName,accountEnabled,department,jobTitle,officeLocation,createdDateTime&$top=200",
      headers: { ConsistencyLevel: 'eventual' },
      columns: [
        { id: 'name', label: 'Name' },
        { id: 'upn', label: 'Anmeldung' },
        { id: 'enabled', label: 'Aktiv' },
      ],
      map: (row) => ({
        name: text(row.displayName),
        upn: text(row.userPrincipalName),
        enabled: row.accountEnabled === false ? 'nein' : 'ja',
        id: text(row.id),
        department: text(row.department),
        title: text(row.jobTitle),
        office: text(row.officeLocation),
        created: text(row.createdDateTime),
        domain: text(row.userPrincipalName).includes('@') ? text(row.userPrincipalName).split('@')[1] : '',
        type: 'Guest',
      }),
    },
    {
      id: 'm365.contacts',
      path: 'contacts?$select=id,displayName,mail&$top=200',
      columns: [
        { id: 'name', label: 'Name' },
        { id: 'mail', label: 'E-Mail' },
      ],
      map: (row) => ({ id: text(row.id), name: text(row.displayName), mail: text(row.mail) }),
    },
    {
      id: 'entra.devices',
      path: 'devices?$select=id,displayName,operatingSystem,accountEnabled,trustType&$top=200',
      columns: [
        { id: 'name', label: 'Gerät' },
        { id: 'os', label: 'System' },
        { id: 'enabled', label: 'Aktiv' },
        { id: 'trust', label: 'Vertrauen' },
      ],
      map: (row) => ({
        id: text(row.id),
        name: text(row.displayName),
        os: text(row.operatingSystem),
        enabled: row.accountEnabled === false ? 'nein' : 'ja',
        trust: text(row.trustType),
      }),
    },
    {
      id: 'entra.applications',
      path: 'applications?$select=id,displayName,appId,signInAudience&$top=200',
      columns: [
        { id: 'name', label: 'App' },
        { id: 'appId', label: 'App-Id' },
        { id: 'audience', label: 'Zielgruppe' },
      ],
      map: (row) => ({ id: text(row.id), name: text(row.displayName), appId: text(row.appId), audience: text(row.signInAudience) }),
    },
    {
      id: 'entra.servicePrincipals',
      path: 'servicePrincipals?$select=id,displayName,appId,accountEnabled&$top=200',
      columns: [
        { id: 'name', label: 'Anwendung' },
        { id: 'appId', label: 'App-Id' },
        { id: 'enabled', label: 'Aktiv' },
      ],
      map: (row) => ({
        id: text(row.id),
        name: text(row.displayName),
        appId: text(row.appId),
        enabled: row.accountEnabled === false ? 'nein' : 'ja',
      }),
    },
    {
      id: 'entra.riskyUsers',
      path: 'identityProtection/riskyUsers?$select=id,userDisplayName,userPrincipalName,riskLevel,riskState&$top=200',
      columns: [
        { id: 'name', label: 'Benutzer' },
        { id: 'upn', label: 'Anmeldung' },
        { id: 'level', label: 'Risiko' },
        { id: 'state', label: 'Status' },
      ],
      map: (row) => ({
        id: text(row.id),
        name: text(row.userDisplayName),
        upn: text(row.userPrincipalName),
        level: text(row.riskLevel),
        state: text(row.riskState),
      }),
    },
    {
      id: 'sharepoint.sites',
      path: 'sites?$select=id,displayName,webUrl&$top=50',
      columns: [
        { id: 'name', label: 'Site' },
        { id: 'url', label: 'Adresse' },
      ],
      map: (row) => ({ id: text(row.id), name: text(row.displayName || row.name), url: text(row.webUrl) }),
    },
    {
      id: 'teams.teams',
      path: "groups?$filter=resourceProvisioningOptions/Any(x:x eq 'Team')&$select=id,displayName,mail&$top=200",
      headers: { ConsistencyLevel: 'eventual' },
      columns: [
        { id: 'name', label: 'Team' },
        { id: 'mail', label: 'E-Mail' },
      ],
      map: (row) => ({ id: text(row.id), name: text(row.displayName), mail: text(row.mail) }),
    },
    {
      id: 'intune.devices',
      path: 'deviceManagement/managedDevices?$select=id,deviceName,operatingSystem,complianceState,userPrincipalName&$top=200',
      columns: [
        { id: 'name', label: 'Gerät' },
        { id: 'os', label: 'System' },
        { id: 'compliance', label: 'Compliance' },
        { id: 'user', label: 'Benutzer' },
      ],
      map: (row) => ({
        id: text(row.id),
        name: text(row.deviceName),
        os: text(row.operatingSystem),
        compliance: text(row.complianceState),
        user: text(row.userPrincipalName),
      }),
    },
  ]
  for (const spec of specs) {
    try {
      const raw = await graphGetLimited<Record<string, unknown>>(token, spec.path, recordLimit, fetchImpl, spec.headers)
      const rows = raw.map(spec.map).filter((row) => Object.values(row).some(Boolean))
      const previous = snapshot.inventory[spec.id]
      const total = previous?.count ?? rows.length
      snapshot.inventory[spec.id] = {
        ...previous,
        count: total,
        columns: spec.columns,
        rows,
        detail: total > rows.length ? `${rows.length} von ${total}` : previous?.detail,
      }
      snapshot.attempts[spec.id] = { status: total || rows.length ? 'gelesen' : 'leer' }
    } catch (error) {
      if (!snapshot.attempts[spec.id]) snapshot.attempts[spec.id] = failure(error)
    }
  }
  const totals = [
    ['entra.guests', "users/$count?$filter=userType eq 'Guest'"],
    ['m365.contacts', 'contacts/$count'],
  ] as const
  for (const [id, path] of totals) {
    try {
      const count = await graphCount(token, path, fetchImpl)
      const note = snapshot.inventory[id] || {}
      const shown = note.rows?.length ?? 0
      snapshot.inventory[id] = {
        ...note,
        count,
        detail: shown && count > shown ? `${shown} von ${count}` : note.detail,
      }
      snapshot.attempts[id] = { status: count || shown ? 'gelesen' : 'leer' }
    } catch (error) {
      if (!snapshot.attempts[id]) snapshot.attempts[id] = failure(error)
    }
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
