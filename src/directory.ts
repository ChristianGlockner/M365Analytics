import { graphGet, graphGetLimited } from './graph.ts'

type FetchLike = typeof fetch

function text(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'boolean') return value ? 'ja' : 'nein'
  return String(value)
}

function names(rows: Array<{ displayName?: string }>) {
  const labels = rows.map((row) => row.displayName).filter((name): name is string => Boolean(name))
  return labels.length ? labels.join(', ') : '—'
}

export async function describeUser(token: string, userId: string, fetchImpl: FetchLike = fetch) {
  const user = await graphGet<Record<string, unknown>>(
    token,
    `users/${userId}?$select=displayName,userPrincipalName,id,userType,accountEnabled,department,jobTitle,officeLocation,companyName,createdDateTime,usageLocation`,
    fetchImpl,
  )
  const upn = text(user.userPrincipalName)
  const domain = upn.includes('@') ? upn.split('@')[1] : ''
  let memberOf = '—'
  let ownerOf = '—'
  try {
    const groups = await graphGetLimited<{ displayName?: string }>(token, `users/${userId}/memberOf?$select=displayName&$top=50`, 50, fetchImpl)
    memberOf = names(groups)
  } catch { /* membership is optional on the card */ }
  try {
    const owned = await graphGetLimited<{ displayName?: string }>(token, `users/${userId}/ownedObjects?$select=displayName&$top=20`, 20, fetchImpl)
    ownerOf = names(owned)
  } catch { /* ownership is optional on the card */ }
  return {
    name: text(user.displayName),
    upn,
    type: text(user.userType) || 'Member',
    enabled: user.accountEnabled === false ? 'nein' : 'ja',
    id: text(user.id),
    department: text(user.department),
    title: text(user.jobTitle),
    office: text(user.officeLocation),
    company: text(user.companyName),
    created: text(user.createdDateTime),
    domain,
    memberOf,
    ownerOf,
  }
}
