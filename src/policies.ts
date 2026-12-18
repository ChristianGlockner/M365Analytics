import type { GraphPolicy } from './types.ts'

export type PolicyCard = {
  id: string
  displayName: string
  state: string
  audience: string
  apps: string
  grant: string
  session: string
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function names(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function audience(policy: GraphPolicy) {
  const users = record(record(policy.conditions).users)
  const included = names(users.includeUsers)
  if (included.some((item) => item.toLowerCase() === 'all')) return 'Alle Benutzer'
  const roles = names(users.includeRoles)
  if (roles.length) return `${roles.length} Rollen`
  const groups = names(users.includeGroups)
  if (groups.length) return groups.join(', ')
  return '—'
}

function apps(policy: GraphPolicy) {
  const applications = record(record(policy.conditions).applications)
  const included = names(applications.includeApplications)
  if (included.some((item) => item.toLowerCase() === 'all')) return 'Alle Cloud-Apps'
  return included.join(', ') || '—'
}

function grant(policy: GraphPolicy) {
  const controls = record(policy.grantControls)
  const builtIn = names(controls.builtInControls).map((item) => item.toLowerCase())
  const strength = String(record(controls.authenticationStrength).displayName || '')
  if (builtIn.includes('block')) return 'Block'
  if (strength) return strength
  if (builtIn.includes('mfa')) return 'MFA'
  return builtIn.join(', ') || '—'
}

function session(policy: GraphPolicy) {
  const controls = record(policy.sessionControls)
  const parts: string[] = []
  if (record(controls.signInFrequency).isEnabled === true) parts.push('Anmeldehäufigkeit')
  if (record(controls.persistentBrowser).mode === 'never') parts.push('Keine persistente Sitzung')
  return parts.join(', ') || '—'
}

export function policyCards(policies: GraphPolicy[]): PolicyCard[] {
  return policies.map((policy) => ({
    id: policy.id || policy.displayName || '',
    displayName: policy.displayName || '',
    state: policy.state || '',
    audience: audience(policy),
    apps: apps(policy),
    grant: grant(policy),
    session: session(policy),
  }))
}
