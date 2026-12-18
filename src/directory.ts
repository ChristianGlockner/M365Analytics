import { graphGet, graphGetLimited } from './graph.ts'

type FetchLike = typeof fetch

export type DetailFact = { label: string; value: string }
export type DetailSection = {
  title: string
  facts?: DetailFact[]
  columns?: { id: string; label: string }[]
  rows?: Record<string, string>[]
  note?: string
}
export type RecordDetail = {
  name: string
  subtitle: string
  chips: DetailFact[]
  sections: DetailSection[]
  gaps: string[]
  department?: string
  memberOf?: string
  ownerOf?: string
}

type Tokens = {
  graph: string
  azure?: string
  exchange?: string
  compliance?: string
  tenantId?: string
}

const userSelect = [
  'id', 'displayName', 'userPrincipalName', 'userType', 'accountEnabled', 'mail', 'mailNickname',
  'givenName', 'surname', 'jobTitle', 'department', 'officeLocation', 'companyName', 'employeeId',
  'employeeType', 'employeeHireDate', 'createdDateTime', 'usageLocation', 'preferredLanguage',
  'mobilePhone', 'businessPhones', 'otherMails', 'proxyAddresses', 'streetAddress', 'city', 'state',
  'postalCode', 'country', 'faxNumber', 'ageGroup', 'showInAddressList', 'onPremisesSyncEnabled',
  'onPremisesLastSyncDateTime', 'onPremisesSamAccountName', 'onPremisesDomainName',
  'onPremisesDistinguishedName', 'onPremisesSecurityIdentifier', 'onPremisesUserPrincipalName',
  'externalUserState', 'creationType', 'identities', 'assignedLicenses', 'licenseAssignmentStates',
  'passwordPolicies', 'lastPasswordChangeDateTime',
].join(',')

function text(value: unknown): string {
  if (value == null || value === '') return ''
  if (typeof value === 'boolean') return value ? 'ja' : 'nein'
  if (typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(', ')
  if (typeof value === 'object') return ''
  return String(value)
}

function fact(label: string, value: unknown): DetailFact | null {
  const shown = text(value)
  return shown ? { label, value: shown } : null
}

function facts(pairs: Array<[string, unknown]>): DetailFact[] {
  return pairs.map(([label, value]) => fact(label, value)).filter((item): item is DetailFact => Boolean(item))
}

async function list(token: string, path: string, limit: number, fetchImpl: FetchLike) {
  return graphGetLimited<Record<string, unknown>>(token, path, limit, fetchImpl)
}

async function attempt<T>(gaps: string[], label: string, run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run()
  } catch {
    gaps.push(label)
    return fallback
  }
}

function kindOf(row: Record<string, unknown>) {
  const type = text(row['@odata.type']).replace('#microsoft.graph.', '')
  if (type === 'group') return 'Gruppe'
  if (type === 'directoryRole') return 'Verzeichnisrolle'
  if (type === 'administrativeUnit') return 'Verwaltungseinheit'
  return type || 'Objekt'
}

const secretKeys = /password|secret|key|token|certificate/i

function flatten(row: Record<string, unknown>, prefix = ''): DetailFact[] {
  const out: DetailFact[] = []
  for (const [key, value] of Object.entries(row)) {
    if (key.startsWith('@') || secretKeys.test(key)) continue
    const label = prefix ? `${prefix}.${key}` : key
    if (value == null || value === '') continue
    if (Array.isArray(value)) {
      const shown = value.map((item) => (item && typeof item === 'object' ? text((item as { displayName?: string }).displayName) || '' : text(item))).filter(Boolean).join(', ')
      if (shown) out.push({ label, value: shown })
      continue
    }
    if (typeof value === 'object') {
      out.push(...flatten(value as Record<string, unknown>, label))
      continue
    }
    out.push({ label, value: text(value) })
  }
  return out
}

export function fixtureDetail(resource: string, key: string): RecordDetail | null {
  if ((resource === 'entra.users' || resource === 'entra.guests') && key.startsWith('11111111')) {
    return {
      name: 'Anna Berger',
      subtitle: 'anna.berger@beispiel.de',
      department: 'IT',
      memberOf: 'Break-glass, IT-Admins',
      ownerOf: 'IT-Admins',
      chips: [
        { label: 'Abteilung', value: 'IT' },
        { label: 'Standort', value: 'Wien' },
        { label: 'Position', value: 'Administratorin' },
        { label: 'Aktiv', value: 'ja' },
      ],
      sections: [
        { title: 'Stammdaten', facts: facts([
          ['Anzeigename', 'Anna Berger'], ['Anmeldename', 'anna.berger@beispiel.de'], ['Objekt-Id', key],
          ['Benutzertyp', 'Member'], ['Aktiv', 'ja'], ['Vorname', 'Anna'], ['Nachname', 'Berger'],
          ['Position', 'Administratorin'], ['Abteilung', 'IT'], ['Firma', 'Beispieltenant'],
          ['Standort', 'Wien'], ['Nutzungsstandort', 'AT'], ['Angelegt', '2024-03-12T08:15:00Z'],
          ['Letzte Kennwortänderung', '2026-11-02T07:10:00Z'], ['Kennwortrichtlinie', 'DisablePasswordExpiration'],
        ]) },
        { title: 'Kontakt', facts: facts([
          ['E-Mail', 'anna.berger@beispiel.de'], ['Weitere Adressen', 'SMTP:anna.berger@beispiel.de, smtp:anna@beispiel.de'],
          ['Mobil', '+43 660 000000'], ['Geschäftlich', '+43 1 000000'], ['Straße', 'Beispielgasse 1'],
          ['Ort', 'Wien'], ['PLZ', '1010'], ['Land', 'Österreich'], ['Sprache', 'de-AT'],
        ]) },
        { title: 'Organisation', facts: facts([
          ['Vorgesetzte', 'Jonas Keller'], ['Direkt unterstellt', 'Lea Hofmann'],
          ['Mitarbeiter-Id', 'E-1042'], ['Mitarbeitertyp', 'Employee'],
        ]) },
        { title: 'Synchronisierung', facts: facts([
          ['Aus lokalem Verzeichnis', 'nein'], ['Domäne', 'beispiel.de'],
        ]) },
        {
          title: 'Lizenzen',
          columns: [
            { id: 'name', label: 'Lizenz' },
            { id: 'source', label: 'Zuweisung' },
            { id: 'state', label: 'Status' },
            { id: 'services', label: 'Dienste' },
          ],
          rows: [{
            name: 'Microsoft 365 E5',
            source: 'Gruppe IT-Admins',
            state: 'Active',
            services: 'Exchange Online, SharePoint, Teams, Microsoft 365 Apps, Defender for Office, Purview',
          }],
        },
        {
          title: 'Gruppen und Besitz',
          columns: [{ id: 'name', label: 'Name' }, { id: 'kind', label: 'Art' }, { id: 'relation', label: 'Bezug' }],
          rows: [
            { name: 'Break-glass', kind: 'Gruppe', relation: 'Mitglied' },
            { name: 'IT-Admins', kind: 'Gruppe', relation: 'Mitglied und Besitzer' },
          ],
        },
        {
          title: 'Geräte',
          columns: [{ id: 'name', label: 'Gerät' }, { id: 'os', label: 'System' }, { id: 'relation', label: 'Bezug' }, { id: 'compliance', label: 'Compliance' }],
          rows: [
            { name: 'NB-ANNA', os: 'Windows', relation: 'Registriert', compliance: 'compliant' },
            { name: 'PHONE-ANNA', os: 'iOS', relation: 'Intune', compliance: 'compliant' },
          ],
        },
        {
          title: 'Rollen',
          columns: [{ id: 'portal', label: 'Portal' }, { id: 'role', label: 'Rolle' }, { id: 'scope', label: 'Bereich' }, { id: 'kind', label: 'Art' }],
          rows: [
            { portal: 'Entra', role: 'Global Reader', scope: 'Verzeichnis', kind: 'Aktiv' },
            { portal: 'Entra', role: 'User Administrator', scope: 'Verwaltungseinheit Wien', kind: 'Berechtigt' },
            { portal: 'Azure', role: 'Reader', scope: 'Abonnement Produktion', kind: 'Aktiv' },
            { portal: 'Exchange Online', role: 'Recipient Management', scope: 'Organisation', kind: 'Aktiv' },
            { portal: 'Purview', role: 'Compliance Administrator', scope: 'Organisation', kind: 'Aktiv' },
            { portal: 'Intune', role: 'Helpdesk Operator', scope: 'Alle Geräte', kind: 'Aktiv' },
            { portal: 'Microsoft 365', role: 'Exchange-Administrator', scope: 'Verzeichnis', kind: 'Aktiv' },
          ],
        },
        {
          title: 'Anwendungen',
          columns: [{ id: 'app', label: 'Anwendung' }, { id: 'role', label: 'App-Rolle' }],
          rows: [{ app: 'M365-Analytics', role: 'Standard' }],
        },
        {
          title: 'Anmeldung',
          facts: facts([['Letzte Anmeldung', '2026-12-16T16:40:00Z'], ['Letzte nicht interaktive Anmeldung', '2026-12-17T06:02:00Z']]),
          columns: [{ id: 'method', label: 'Methode' }, { id: 'detail', label: 'Angabe' }],
          rows: [
            { method: 'Microsoft Authenticator', detail: 'Registriert' },
            { method: 'FIDO2', detail: 'Sicherheitsschlüssel' },
          ],
        },
      ],
      gaps: ['Power Platform: noch kein Collector'],
    }
  }
  if (resource === 'admin.licenses' && (key === 'e3' || key === 'exo' || key === 'e5' || key === 'Microsoft 365 E5' || key === 'Microsoft 365 E3' || key.startsWith('Exchange Online'))) {
    const licenses: Record<string, { name: string; sku: string; used: string; total: string; services: string[][] }> = {
      e5: { name: 'Microsoft 365 E5', sku: 'SPE_E5', used: '420', total: '500', services: [['Exchange Online', 'EXCHANGE_S_ENTERPRISE'], ['SharePoint', 'SHAREPOINTENTERPRISE'], ['Teams', 'TEAMS1'], ['Microsoft 365 Apps', 'OFFICESUBSCRIPTION'], ['Defender for Office', 'ATP_ENTERPRISE'], ['Purview', 'MIP_S_CLP2']] },
      e3: { name: 'Microsoft 365 E3', sku: 'SPE_E3', used: '610', total: '700', services: [['Exchange Online', 'EXCHANGE_S_ENTERPRISE'], ['SharePoint', 'SHAREPOINTENTERPRISE'], ['Teams', 'TEAMS1'], ['Microsoft 365 Apps', 'OFFICESUBSCRIPTION']] },
      exo: { name: 'Exchange Online (Plan 2)', sku: 'EXCHANGEENTERPRISE', used: '40', total: '50', services: [['Exchange Online', 'EXCHANGE_S_ENTERPRISE']] },
    }
    const id = key === 'e3' || key === 'Microsoft 365 E3' ? 'e3' : key === 'exo' || key.startsWith('Exchange Online') ? 'exo' : 'e5'
    const license = licenses[id]
    return {
      name: license.name,
      subtitle: license.sku,
      chips: [{ label: 'Zugewiesen', value: license.used }, { label: 'Verfügbar', value: license.total }],
      sections: [
        { title: 'Lizenz', facts: facts([['SKU', license.sku], ['Zugewiesen', license.used], ['Verfügbar', license.total]]) },
        {
          title: 'Dienste',
          columns: [{ id: 'name', label: 'Dienst' }, { id: 'plan', label: 'Plan' }, { id: 'target', label: 'Ziel' }],
          rows: license.services.map(([name, plan]) => ({ name, plan, target: 'User' })),
        },
        { title: 'Zuweisung', note: id === 'e5' ? 'Im Beispieltenant kommt die E5 von Anna Berger über die Gruppe IT-Admins. Die direkte Zuweisung steht in der Benutzerkarte.' : 'Die Zuweisung an Personen und Gruppen steht in der jeweiligen Benutzerkarte.' },
      ],
      gaps: [],
    }
  }
  return null
}

export async function describeUser(token: string, userId: string, fetchImpl: FetchLike = fetch, tokens: Partial<Tokens> = {}): Promise<RecordDetail> {
  const gaps: string[] = []
  const user = await graphGet<Record<string, unknown>>(token, `users/${userId}?$select=${userSelect}&$expand=manager($select=displayName,userPrincipalName)`, fetchImpl)
  const upn = text(user.userPrincipalName)
  const sections: DetailSection[] = []

  sections.push({
    title: 'Stammdaten',
    facts: facts([
      ['Anzeigename', user.displayName], ['Anmeldename', upn], ['Objekt-Id', user.id], ['Benutzertyp', user.userType || 'Member'],
      ['Aktiv', user.accountEnabled !== false], ['Vorname', user.givenName], ['Nachname', user.surname],
      ['Position', user.jobTitle], ['Abteilung', user.department], ['Firma', user.companyName], ['Standort', user.officeLocation],
      ['Nutzungsstandort', user.usageLocation], ['Angelegt', user.createdDateTime], ['Erstellungsart', user.creationType],
      ['Letzte Kennwortänderung', user.lastPasswordChangeDateTime], ['Kennwortrichtlinie', user.passwordPolicies],
      ['Gaststatus', user.externalUserState], ['Im Adressbuch', user.showInAddressList], ['Altersgruppe', user.ageGroup],
    ]),
  })
  sections.push({
    title: 'Kontakt',
    facts: facts([
      ['E-Mail', user.mail], ['Alias', user.mailNickname], ['Weitere Adressen', user.proxyAddresses], ['Weitere E-Mails', user.otherMails],
      ['Mobil', user.mobilePhone], ['Geschäftlich', user.businessPhones], ['Fax', user.faxNumber], ['Straße', user.streetAddress],
      ['Ort', user.city], ['Bundesland', user.state], ['PLZ', user.postalCode], ['Land', user.country], ['Sprache', user.preferredLanguage],
    ]),
  })
  const manager = user.manager as { displayName?: string; userPrincipalName?: string } | undefined
  const reports = await attempt(gaps, 'Direkt unterstellte Personen', () => list(token, `users/${userId}/directReports?$select=displayName,userPrincipalName&$top=50`, 50, fetchImpl), [])
  sections.push({
    title: 'Organisation',
    facts: facts([
      ['Vorgesetzte', manager?.displayName || manager?.userPrincipalName],
      ['Direkt unterstellt', reports.map((row) => text(row.displayName)).filter(Boolean).join(', ')],
      ['Mitarbeiter-Id', user.employeeId], ['Mitarbeitertyp', user.employeeType], ['Eintritt', user.employeeHireDate],
    ]),
  })
  sections.push({
    title: 'Synchronisierung',
    facts: facts([
      ['Aus lokalem Verzeichnis', user.onPremisesSyncEnabled], ['Letzte Synchronisierung', user.onPremisesLastSyncDateTime],
      ['SAM', user.onPremisesSamAccountName], ['Lokale Domäne', user.onPremisesDomainName], ['DN', user.onPremisesDistinguishedName],
      ['SID', user.onPremisesSecurityIdentifier], ['Lokaler Anmeldename', user.onPremisesUserPrincipalName],
      ['Domäne', upn.includes('@') ? upn.split('@')[1] : ''],
    ]),
  })

  const skuNames = new Map<string, string>()
  const skus = await attempt(gaps, 'Lizenznamen', () => list(token, 'subscribedSkus?$select=skuId,skuPartNumber', 200, fetchImpl), [])
  for (const sku of skus) if (typeof sku.skuId === 'string') skuNames.set(sku.skuId, text(sku.skuPartNumber))
  const details = await attempt(gaps, 'Lizenzdienste', () => list(token, `users/${userId}/licenseDetails`, 50, fetchImpl), [])
  const states = Array.isArray(user.licenseAssignmentStates) ? user.licenseAssignmentStates as Array<Record<string, unknown>> : []
  const licenseRows = (details.length ? details : (Array.isArray(user.assignedLicenses) ? user.assignedLicenses as Array<Record<string, unknown>> : [])).map((item) => {
    const skuId = text(item.skuId)
    const state = states.find((entry) => text(entry.skuId) === skuId)
    const groupId = text(state?.assignedByGroup)
    const plans = Array.isArray(item.servicePlans) ? item.servicePlans as Array<Record<string, unknown>> : []
    return {
      name: skuNames.get(skuId) || text(item.skuPartNumber) || skuId,
      source: groupId ? `Gruppe ${groupId}` : 'Direkt',
      state: text(state?.state) || 'zugewiesen',
      services: plans.map((plan) => `${text(plan.servicePlanName)} (${text(plan.provisioningStatus)})`).filter((name) => name !== ' ()').join(', '),
    }
  })
  sections.push({
    title: 'Lizenzen',
    columns: [{ id: 'name', label: 'Lizenz' }, { id: 'source', label: 'Zuweisung' }, { id: 'state', label: 'Status' }, { id: 'services', label: 'Dienste' }],
    rows: licenseRows,
    note: licenseRows.length ? undefined : 'Keine Lizenz zugewiesen.',
  })

  const memberships = await attempt(gaps, 'Mitgliedschaften', () => list(token, `users/${userId}/memberOf?$select=id,displayName&$top=100`, 100, fetchImpl), [])
  const owned = await attempt(gaps, 'Besitz', () => list(token, `users/${userId}/ownedObjects?$select=id,displayName&$top=50`, 50, fetchImpl), [])
  const ownedIds = new Set(owned.map((row) => text(row.id)))
  sections.push({
    title: 'Gruppen und Besitz',
    columns: [{ id: 'name', label: 'Name' }, { id: 'kind', label: 'Art' }, { id: 'relation', label: 'Bezug' }],
    rows: [
      ...memberships.map((row) => ({ name: text(row.displayName), kind: kindOf(row), relation: ownedIds.has(text(row.id)) ? 'Mitglied und Besitzer' : 'Mitglied' })),
      ...owned.filter((row) => !memberships.some((item) => text(item.id) === text(row.id))).map((row) => ({ name: text(row.displayName), kind: kindOf(row), relation: 'Besitzer' })),
    ],
  })

  const registered = await attempt(gaps, 'Registrierte Geräte', () => list(token, `users/${userId}/registeredDevices?$select=id,displayName,operatingSystem,trustType,accountEnabled&$top=50`, 50, fetchImpl), [])
  const ownedDevices = await attempt(gaps, 'Eigene Geräte', () => list(token, `users/${userId}/ownedDevices?$select=id,displayName,operatingSystem,trustType&$top=50`, 50, fetchImpl), [])
  const managed = await attempt(gaps, 'Intune-Geräte', () => list(token, `deviceManagement/managedDevices?$filter=userId eq '${userId}'&$select=deviceName,operatingSystem,complianceState,managedDeviceOwnerType&$top=50`, 50, fetchImpl), [])
  sections.push({
    title: 'Geräte',
    columns: [{ id: 'name', label: 'Gerät' }, { id: 'os', label: 'System' }, { id: 'relation', label: 'Bezug' }, { id: 'compliance', label: 'Compliance' }],
    rows: [
      ...registered.map((row) => ({ name: text(row.displayName), os: text(row.operatingSystem), relation: 'Registriert', compliance: text(row.trustType) })),
      ...ownedDevices.map((row) => ({ name: text(row.displayName), os: text(row.operatingSystem), relation: 'Besitzer', compliance: text(row.trustType) })),
      ...managed.map((row) => ({ name: text(row.deviceName), os: text(row.operatingSystem), relation: 'Intune', compliance: text(row.complianceState) })),
    ],
  })

  const roleRows: Record<string, string>[] = []
  const definitions = await attempt(gaps, 'Rollendefinitionen', () => list(token, 'roleManagement/directory/roleDefinitions?$select=id,displayName&$top=200', 200, fetchImpl), [])
  const roleName = new Map(definitions.map((row) => [text(row.id), text(row.displayName)]))
  const assignments = await attempt(gaps, 'Entra-Rollenzuweisungen', () => list(token, `roleManagement/directory/roleAssignments?$filter=principalId eq '${userId}'`, 100, fetchImpl), [])
  for (const row of assignments) {
    roleRows.push({ portal: 'Entra', role: roleName.get(text(row.roleDefinitionId)) || text(row.roleDefinitionId), scope: text(row.directoryScopeId) || '/', kind: 'Aktiv' })
  }
  const eligible = await attempt(gaps, 'Berechtigte Entra-Rollen', () => list(token, `roleManagement/directory/roleEligibilityScheduleInstances?$filter=principalId eq '${userId}'`, 100, fetchImpl), [])
  for (const row of eligible) {
    roleRows.push({ portal: 'Entra', role: roleName.get(text(row.roleDefinitionId)) || text(row.roleDefinitionId), scope: text(row.directoryScopeId) || '/', kind: 'Berechtigt' })
  }
  for (const row of memberships.filter((item) => kindOf(item) === 'Verzeichnisrolle')) {
    if (!roleRows.some((role) => role.role === text(row.displayName))) {
      roleRows.push({ portal: 'Entra', role: text(row.displayName), scope: 'Verzeichnis', kind: 'Aktiv' })
    }
  }
  roleRows.push(...await azureRoles(tokens.azure, userId, gaps, fetchImpl))
  roleRows.push(...await commandRoles(tokens.exchange, tokens.tenantId, upn, 'Exchange Online', 'https://outlook.office365.com', gaps, fetchImpl))
  roleRows.push(...await commandRoles(tokens.compliance, tokens.tenantId, upn, 'Purview', 'https://ps.compliance.protection.outlook.com', gaps, fetchImpl))
  sections.push({
    title: 'Rollen',
    columns: [{ id: 'portal', label: 'Portal' }, { id: 'role', label: 'Rolle' }, { id: 'scope', label: 'Bereich' }, { id: 'kind', label: 'Art' }],
    rows: roleRows,
    note: roleRows.length ? undefined : 'Keine Rolle gelesen.',
  })

  const apps = await attempt(gaps, 'App-Rollen', () => list(token, `users/${userId}/appRoleAssignments?$top=50`, 50, fetchImpl), [])
  sections.push({
    title: 'Anwendungen',
    columns: [{ id: 'app', label: 'Anwendung' }, { id: 'role', label: 'App-Rolle' }],
    rows: apps.map((row) => ({ app: text(row.resourceDisplayName), role: text(row.appRoleId) })),
  })

  const signIn = await attempt(gaps, 'Anmeldeaktivität', () => graphGet<Record<string, unknown>>(token, `users/${userId}?$select=signInActivity`, fetchImpl), {})
  const activity = signIn.signInActivity as Record<string, unknown> | undefined
  const methods = await attempt(gaps, 'Authentifizierungsmethoden', () => list(token, `users/${userId}/authentication/methods`, 20, fetchImpl), [])
  sections.push({
    title: 'Anmeldung',
    facts: facts([
      ['Letzte Anmeldung', activity?.lastSignInDateTime],
      ['Letzte nicht interaktive Anmeldung', activity?.lastNonInteractiveSignInDateTime],
      ['Letzte erfolgreiche Anmeldung', activity?.lastSuccessfulSignInDateTime],
    ]),
    columns: [{ id: 'method', label: 'Methode' }, { id: 'detail', label: 'Angabe' }],
    rows: methods.map((row) => ({
      method: text(row['@odata.type']).replace('#microsoft.graph.', '').replace('AuthenticationMethod', ''),
      detail: text(row.displayName) || text(row.createdDateTime),
    })),
  })

  gaps.push('Power Platform: noch kein Collector')
  const memberNames = memberships.map((row) => text(row.displayName)).filter(Boolean)
  const ownerNames = owned.map((row) => text(row.displayName)).filter(Boolean)
  return {
    name: text(user.displayName),
    subtitle: upn,
    department: text(user.department),
    memberOf: memberNames.length ? memberNames.join(', ') : '—',
    ownerOf: ownerNames.length ? ownerNames.join(', ') : '—',
    chips: facts([
      ['Abteilung', user.department], ['Standort', user.officeLocation], ['Position', user.jobTitle],
      ['Typ', user.userType || 'Member'], ['Aktiv', user.accountEnabled !== false],
    ]),
    sections: sections.filter((section) => (section.facts && section.facts.length) || (section.rows && section.rows.length) || section.note),
    gaps,
  }
}

async function azureRoles(token: string | undefined, userId: string, gaps: string[], fetchImpl: FetchLike) {
  if (!token) {
    gaps.push('Azure-Rollen: keine Anmeldung für die Azure-Verwaltung')
    return []
  }
  try {
    const response = await fetchImpl('https://management.azure.com/subscriptions?api-version=2022-12-01', { headers: { authorization: `Bearer ${token}` } })
    const payload = await response.json() as { value?: Array<{ subscriptionId?: string; displayName?: string }> }
    if (!response.ok) throw new Error('Azure')
    const rows: Record<string, string>[] = []
    for (const subscription of (payload.value || []).slice(0, 15)) {
      const id = subscription.subscriptionId
      if (!id) continue
      const assigned = await fetchImpl(`https://management.azure.com/subscriptions/${id}/providers/Microsoft.Authorization/roleAssignments?api-version=2022-04-01&$filter=principalId eq '${userId}'`, { headers: { authorization: `Bearer ${token}` } })
      const body = await assigned.json() as { value?: Array<{ properties?: { roleDefinitionId?: string; scope?: string } }> }
      if (!assigned.ok) continue
      for (const item of body.value || []) {
        const definitionId = item.properties?.roleDefinitionId || ''
        let role = definitionId.split('/').pop() || definitionId
        if (definitionId) {
          const definition = await fetchImpl(`https://management.azure.com${definitionId}?api-version=2022-04-01`, { headers: { authorization: `Bearer ${token}` } })
          if (definition.ok) {
            const named = await definition.json() as { properties?: { roleName?: string } }
            role = named.properties?.roleName || role
          }
        }
        rows.push({ portal: 'Azure', role, scope: item.properties?.scope || subscription.displayName || id, kind: 'Aktiv' })
      }
    }
    return rows
  } catch {
    gaps.push('Azure-Rollen: nicht gelesen. Dafür braucht die App die Rolle Reader auf den Abonnements.')
    return []
  }
}

async function commandRoles(
  token: string | undefined,
  tenantId: string | undefined,
  upn: string,
  portal: string,
  host: string,
  gaps: string[],
  fetchImpl: FetchLike,
) {
  if (!token || !tenantId || !upn) {
    gaps.push(`${portal}-Rollen: keine Anmeldung für die Admin-API`)
    return []
  }
  try {
    const response = await fetchImpl(`${host}/adminapi/beta/${tenantId}/InvokeCommand`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'X-AnchorMailbox': `APP:SystemMailbox{bb558c35-97f1-4cb9-8ff7-d53741dc928c}@${tenantId}`,
      },
      body: JSON.stringify({ CmdletInput: { CmdletName: 'Get-ManagementRoleAssignment', Parameters: { RoleAssignee: upn } } }),
    })
    const payload = await response.json() as { value?: Array<Record<string, unknown>> }
    if (!response.ok) throw new Error(portal)
    return (payload.value || []).map((row) => ({
      portal,
      role: text(row.Role) || text(row.Name),
      scope: text(row.RecipientWriteScope) || text(row.CustomRecipientWriteScope) || 'Organisation',
      kind: 'Aktiv',
    })).filter((row) => row.role)
  } catch {
    gaps.push(`${portal}-Rollen: nicht gelesen`)
    return []
  }
}

const objectPaths: Record<string, (id: string) => string> = {
  'entra.groups': (id) => `groups/${id}`,
  'entra.devices': (id) => `devices/${id}`,
  'entra.applications': (id) => `applications/${id}`,
  'entra.servicePrincipals': (id) => `servicePrincipals/${id}`,
  'entra.riskyUsers': (id) => `identityProtection/riskyUsers/${id}`,
  'sharepoint.sites': (id) => `sites/${id}`,
  'teams.teams': (id) => `groups/${id}`,
  'intune.devices': (id) => `deviceManagement/managedDevices/${id}`,
  'admin.domains': (id) => `domains/${id}`,
  'entra.activatedRoles': (id) => `directoryRoles/${id}`,
  'entra.namedLocations': (id) => `identity/conditionalAccess/namedLocations/${id}`,
  'intune.compliance': (id) => `deviceManagement/deviceCompliancePolicies/${id}`,
  'intune.configuration': (id) => `deviceManagement/deviceConfigurations/${id}`,
  'entra.conditionalAccess.policies': (id) => `identity/conditionalAccess/policies/${id}`,
  'm365.contacts': (id) => `contacts/${id}`,
}

export async function describeRecord(tokens: Tokens, resource: string, key: string, fetchImpl: FetchLike = fetch): Promise<RecordDetail> {
  if (resource === 'entra.users' || resource === 'entra.guests') return describeUser(tokens.graph, key, fetchImpl, tokens)
  const gaps: string[] = []
  if (resource === 'admin.licenses') {
    const skus = await list(tokens.graph, 'subscribedSkus', 200, fetchImpl)
    const sku = skus.find((row) => text(row.skuId) === key || text(row.skuPartNumber) === key)
    if (!sku) throw new Error('Lizenz nicht gefunden')
    const plans = Array.isArray(sku.servicePlans) ? sku.servicePlans as Array<Record<string, unknown>> : []
    const prepaid = sku.prepaidUnits as Record<string, unknown> | undefined
    return {
      name: text(sku.skuPartNumber),
      subtitle: text(sku.skuId),
      chips: facts([['Zugewiesen', sku.consumedUnits], ['Verfügbar', prepaid?.enabled]]),
      sections: [
        { title: 'Lizenz', facts: flatten(sku).filter((item) => item.label !== 'servicePlans') },
        {
          title: 'Dienste',
          columns: [{ id: 'name', label: 'Dienst' }, { id: 'plan', label: 'Plan' }, { id: 'target', label: 'Ziel' }, { id: 'status', label: 'Status' }],
          rows: plans.map((plan) => ({
            name: text(plan.servicePlanName),
            plan: text(plan.servicePlanId),
            target: text(plan.appliesTo),
            status: text(plan.provisioningStatus),
          })),
        },
      ],
      gaps,
    }
  }
  if (resource === 'purview.labels') {
    const labels = await list(tokens.graph, 'security/informationProtection/sensitivityLabels', 200, fetchImpl)
    const label = labels.find((row) => text(row.id) === key || text(row.name) === key || text(row.displayName) === key)
    if (!label) throw new Error('Label nicht gefunden')
    return { name: text(label.displayName || label.name), subtitle: text(label.id), chips: [], sections: [{ title: 'Label', facts: flatten(label) }], gaps }
  }
  const path = objectPaths[resource]
  if (!path) {
    return { name: key, subtitle: resource, chips: [], sections: [], gaps: ['Für diese Fläche gibt es noch keine Detailabfrage.'] }
  }
  const object = await graphGet<Record<string, unknown>>(tokens.graph, path(key), fetchImpl)
  const sections: DetailSection[] = [{ title: 'Eigenschaften', facts: flatten(object) }]
  if (resource === 'entra.groups' || resource === 'teams.teams') {
    const members = await attempt(gaps, 'Mitglieder', () => list(tokens.graph, `groups/${key}/members?$select=id,displayName&$top=100`, 100, fetchImpl), [])
    const owners = await attempt(gaps, 'Besitzer', () => list(tokens.graph, `groups/${key}/owners?$select=id,displayName&$top=50`, 50, fetchImpl), [])
    sections.push({
      title: 'Mitglieder',
      columns: [{ id: 'name', label: 'Name' }, { id: 'kind', label: 'Art' }],
      rows: members.map((row) => ({ name: text(row.displayName), kind: kindOf(row) })),
    })
    sections.push({
      title: 'Besitzer',
      columns: [{ id: 'name', label: 'Name' }],
      rows: owners.map((row) => ({ name: text(row.displayName) })),
    })
  }
  if (resource === 'entra.devices') {
    const owners = await attempt(gaps, 'Gerätebesitzer', () => list(tokens.graph, `devices/${key}/registeredOwners?$select=displayName,userPrincipalName&$top=20`, 20, fetchImpl), [])
    const users = await attempt(gaps, 'Gerätenutzer', () => list(tokens.graph, `devices/${key}/registeredUsers?$select=displayName,userPrincipalName&$top=20`, 20, fetchImpl), [])
    sections.push({ title: 'Besitzer', columns: [{ id: 'name', label: 'Name' }, { id: 'upn', label: 'Anmeldung' }], rows: owners.map((row) => ({ name: text(row.displayName), upn: text(row.userPrincipalName) })) })
    sections.push({ title: 'Benutzer', columns: [{ id: 'name', label: 'Name' }, { id: 'upn', label: 'Anmeldung' }], rows: users.map((row) => ({ name: text(row.displayName), upn: text(row.userPrincipalName) })) })
  }
  if (resource === 'entra.applications') {
    const owners = await attempt(gaps, 'App-Besitzer', () => list(tokens.graph, `applications/${key}/owners?$select=displayName&$top=20`, 20, fetchImpl), [])
    sections.push({ title: 'Besitzer', columns: [{ id: 'name', label: 'Name' }], rows: owners.map((row) => ({ name: text(row.displayName) })) })
  }
  return {
    name: text(object.displayName || object.deviceName || object.id) || key,
    subtitle: text(object.userPrincipalName || object.mail || object.webUrl || object.appId),
    chips: [],
    sections,
    gaps,
  }
}
