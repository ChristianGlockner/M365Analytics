import type { Finding, GraphPolicy } from './types.ts'

type Area = { id: string; title: string; checked: boolean }

const areas: Area[] = [
  { id: '1', title: 'Microsoft 365 Admin Center', checked: false },
  { id: '2', title: 'Microsoft 365 Defender', checked: false },
  { id: '3', title: 'Microsoft Purview', checked: false },
  { id: '4', title: 'Microsoft Intune', checked: false },
  { id: '5', title: 'Microsoft Entra', checked: true },
  { id: '6', title: 'Exchange Online', checked: false },
  { id: '7', title: 'SharePoint', checked: false },
  { id: '8', title: 'Microsoft Teams', checked: false },
  { id: '9', title: 'Microsoft Fabric', checked: false },
]

function enabled(policy: GraphPolicy) {
  return policy.state === 'enabled'
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function list(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function includesAll(policy: GraphPolicy, key: 'includeUsers' | 'includeApplications') {
  const conditions = asRecord(policy.conditions)
  const bucket = key === 'includeUsers' ? asRecord(conditions.users) : asRecord(conditions.applications)
  return list(bucket[key]).some((item) => item.toLowerCase() === 'all')
}

function grantControls(policy: GraphPolicy) {
  return list(asRecord(policy.grantControls).builtInControls).map((item) => item.toLowerCase())
}

function hasBlock(policy: GraphPolicy) {
  return grantControls(policy).includes('block')
}

function hasMfa(policy: GraphPolicy) {
  const grants = grantControls(policy)
  if (grants.includes('mfa')) return true
  return Boolean(asRecord(asRecord(policy.grantControls).authenticationStrength).id)
}

function phishingResistant(policy: GraphPolicy) {
  const strength = asRecord(asRecord(policy.grantControls).authenticationStrength)
  const id = String(strength.id || '')
  const name = String(strength.displayName || '')
  return id.endsWith('0004') || /phishing/i.test(name)
}

function targetsAdmins(policy: GraphPolicy) {
  const roles = list(asRecord(asRecord(policy.conditions).users).includeRoles)
  return roles.length > 0 || /admin/i.test(policy.displayName || '')
}

function clientApps(policy: GraphPolicy) {
  return list(asRecord(policy.conditions).clientAppTypes).map((item) => item.toLowerCase())
}

function risk(policy: GraphPolicy, key: 'userRiskLevels' | 'signInRiskLevels') {
  return list(asRecord(policy.conditions)[key]).map((item) => item.toLowerCase())
}

function session(policy: GraphPolicy) {
  return asRecord(policy.sessionControls)
}

export function evaluateCis(policies: GraphPolicy[]): Finding[] {
  const active = policies.filter(enabled)
  const check = (id: string, title: string, ok: boolean, detail: string): Finding => ({
    id: `cis:${id}`,
    pack: 'cis-m365',
    workload: 'Entra',
    severity: ok ? 'info' : 'high',
    status: ok ? 'pass' : 'fail',
    title: `${id} ${title}`,
    detail,
  })

  const findings: Finding[] = [
    check(
      '5.2.2.1',
      'MFA für Administratorkonten',
      active.some((policy) => targetsAdmins(policy) && hasMfa(policy) && !hasBlock(policy)),
      'Eine aktivierte Conditional-Access-Regel muss Administratorkonten mit MFA oder einer Authentifizierungsstärke belegen.',
    ),
    check(
      '5.2.2.2',
      'MFA für alle Benutzer',
      active.some((policy) => includesAll(policy, 'includeUsers') && includesAll(policy, 'includeApplications') && hasMfa(policy) && !hasBlock(policy)),
      'Eine aktivierte Regel muss alle Benutzer an allen Apps mit MFA belegen. Report-only zählt nicht.',
    ),
    check(
      '5.2.2.3',
      'Legacy-Authentifizierung blockieren',
      active.some((policy) => {
        const apps = clientApps(policy)
        return includesAll(policy, 'includeUsers') && hasBlock(policy) && apps.includes('exchangeactivesync') && apps.includes('other')
      }),
      'Eine aktivierte Regel muss Exchange ActiveSync und sonstige Legacy-Clients blockieren.',
    ),
    check(
      '5.2.2.4',
      'Anmeldehäufigkeit und keine persistente Sitzung',
      active.some((policy) => asRecord(session(policy).signInFrequency).isEnabled === true) &&
        active.some((policy) => asRecord(session(policy).persistentBrowser).mode === 'never'),
      'Aktivierte Regeln müssen eine Anmeldehäufigkeit setzen und die persistente Browsersitzung verbieten.',
    ),
    check(
      '5.2.2.5',
      'Phishing-resistente MFA für Administratoren',
      active.some((policy) => targetsAdmins(policy) && phishingResistant(policy)),
      'Administratoren brauchen eine aktivierte Regel mit phishing-resistenter Authentifizierungsstärke.',
    ),
    check(
      '5.2.2.6',
      'Benutzerrisiko blockieren',
      active.some((policy) => hasBlock(policy) && risk(policy, 'userRiskLevels').includes('high')),
      'Hohes Benutzerrisiko muss durch eine aktivierte Regel blockiert werden.',
    ),
    check(
      '5.2.2.7',
      'Anmelderisiko blockieren',
      active.some((policy) => hasBlock(policy) && risk(policy, 'signInRiskLevels').includes('high')),
      'Hohes Anmelderisiko muss durch eine aktivierte Regel blockiert werden.',
    ),
  ]

  for (const area of areas) {
    if (area.checked) continue
    findings.push({
      id: `cis.area:${area.id}`,
      pack: 'cis-m365',
      workload: area.title,
      severity: 'info',
      status: 'info',
      title: `${area.id} ${area.title}`,
      detail: 'Dieser Abschnitt des CIS Microsoft 365 Foundations Benchmarks wird noch nicht abgefragt.',
    })
  }
  return findings
}
