import type {
  AppRoleAssignment,
  AssignedRole,
  DirectoryGroup,
  GraphPolicy,
  ServiceRoleCatalog,
} from './types.ts'

type FetchLike = typeof fetch

export async function acquireToken(
  tenantId: string,
  clientId: string,
  clientSecret: string,
  fetchImpl: FetchLike = fetch,
): Promise<string> {
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  })
  const response = await fetchImpl(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  })
  const payload = (await response.json()) as { access_token?: string; error_description?: string; error?: string }
  if (!response.ok || !payload.access_token) {
    throw new Error(payload.error_description || payload.error || `Token-Anfrage fehlgeschlagen (${response.status})`)
  }
  return payload.access_token
}

export async function graphGetAll<T>(
  token: string,
  pathOrUrl: string,
  fetchImpl: FetchLike = fetch,
): Promise<T[]> {
  const items: T[] = []
  let next = pathOrUrl.startsWith('https://') ? pathOrUrl : `https://graph.microsoft.com/v1.0/${pathOrUrl.replace(/^\//, '')}`
  while (next) {
    const response = await fetchImpl(next, { headers: { authorization: `Bearer ${token}` } })
    const payload = (await response.json()) as { value?: T[]; '@odata.nextLink'?: string; error?: { message?: string } }
    if (response.status === 403) {
      const error = new Error(payload.error?.message || 'Zugriff verweigert') as Error & { status?: number }
      error.status = 403
      throw error
    }
    if (!response.ok) {
      throw new Error(payload.error?.message || `Graph-Aufruf fehlgeschlagen (${response.status})`)
    }
    if (Array.isArray(payload.value)) items.push(...payload.value)
    next = payload['@odata.nextLink'] || ''
  }
  return items
}

export async function graphCount(token: string, path: string, fetchImpl: FetchLike = fetch): Promise<number> {
  const response = await fetchImpl(`https://graph.microsoft.com/v1.0/${path.replace(/^\//, '')}`, {
    headers: { authorization: `Bearer ${token}`, ConsistencyLevel: 'eventual' },
  })
  const text = await response.text()
  if (response.status === 403) {
    const error = new Error('Zugriff verweigert') as Error & { status?: number }
    error.status = 403
    throw error
  }
  if (!response.ok) throw new Error(`Graph-Aufruf fehlgeschlagen (${response.status})`)
  const numeric = Number(text)
  if (Number.isFinite(numeric) && text.trim() !== '') return numeric
  const payload = JSON.parse(text) as { '@odata.count'?: number }
  if (typeof payload['@odata.count'] === 'number') return payload['@odata.count']
  throw new Error('Keine Anzahl')
}

export async function graphGet<T>(token: string, path: string, fetchImpl: FetchLike = fetch): Promise<T> {
  const response = await fetchImpl(`https://graph.microsoft.com/v1.0/${path.replace(/^\//, '')}`, {
    headers: { authorization: `Bearer ${token}` },
  })
  const payload = (await response.json()) as T & { error?: { message?: string } }
  if (response.status === 403) {
    const error = new Error(payload.error?.message || 'Zugriff verweigert') as Error & { status?: number }
    error.status = 403
    throw error
  }
  if (!response.ok) throw new Error(payload.error?.message || `Graph-Aufruf fehlgeschlagen (${response.status})`)
  return payload
}

export function mapAppRoles(assignments: AppRoleAssignment[], services: ServiceRoleCatalog[]): AssignedRole[] {
  const roles: AssignedRole[] = []
  for (const assignment of assignments) {
    const service = services.find((item) => item.id === assignment.resourceId)
    if (!service) continue
    const role = service.appRoles.find((item) => item.id.toLowerCase() === assignment.appRoleId.toLowerCase())
    if (!role) continue
    roles.push({ api: service.api, value: role.value })
  }
  return roles
}

export async function readPolicies(token: string, fetchImpl?: FetchLike): Promise<GraphPolicy[]> {
  return graphGetAll<GraphPolicy>(token, 'identity/conditionalAccess/policies', fetchImpl)
}

export async function readGroups(token: string, fetchImpl?: FetchLike): Promise<DirectoryGroup[]> {
  return graphGetAll<DirectoryGroup>(token, 'groups?$select=id,displayName', fetchImpl)
}
