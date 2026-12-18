import { createHash, randomBytes, randomUUID } from 'node:crypto'

const pending = new Map<string, { verifier: string; tenantId: string; clientId: string; customerId: string; provision: boolean; label: string }>()

function base64url(buffer: Buffer) {
  return buffer.toString('base64').replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

export function authorizeUrl(input: {
  tenantId: string
  clientId: string
  redirectUri: string
  state: string
  challenge: string
}) {
  const url = new URL(`https://login.microsoftonline.com/${input.tenantId}/oauth2/v2.0/authorize`)
  url.searchParams.set('client_id', input.clientId)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('response_mode', 'query')
  url.searchParams.set('redirect_uri', input.redirectUri)
  url.searchParams.set('scope', [
    'openid',
    'offline_access',
    'https://graph.microsoft.com/Directory.Read.All',
    'https://graph.microsoft.com/Policy.Read.All',
    'https://graph.microsoft.com/Application.ReadWrite.All',
    'https://graph.microsoft.com/AppRoleAssignment.ReadWrite.All',
    'https://graph.microsoft.com/RoleManagement.ReadWrite.Directory',
    'https://graph.microsoft.com/Directory.ReadWrite.All',
  ].join(' '))
  url.searchParams.set('code_challenge', input.challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('state', input.state)
  return url.toString()
}

export function beginAdminLogin(input: { tenantId: string; clientId: string; customerId: string; redirectUri: string; provision?: boolean; label?: string }) {
  const verifier = base64url(randomBytes(32))
  const challenge = base64url(createHash('sha256').update(verifier).digest())
  const state = randomUUID()
  pending.set(state, { verifier, tenantId: input.tenantId, clientId: input.clientId, customerId: input.customerId, provision: Boolean(input.provision), label: input.label || 'Tenant' })
  return authorizeUrl({ ...input, state, challenge })
}

export function takeAdminLogin(state: string) {
  const row = pending.get(state)
  if (row) pending.delete(state)
  return row
}
