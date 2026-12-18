import { X509Certificate } from 'node:crypto'
import { graphGetAll, graphPost } from './graph.ts'
import type { PermissionCatalog } from './types.ts'

type FetchLike = typeof fetch

function der(certificatePem: string) {
  const certificate = new X509Certificate(certificatePem)
  return Buffer.from(certificate.raw).toString('base64')
}

export async function createApplication(
  token: string,
  displayName: string,
  mode: 'secret' | 'certificate',
  certificatePem: string,
  fetchImpl: FetchLike = fetch,
) {
  const created = await graphPost<{ id: string; appId: string }>(token, 'applications', {
    displayName,
    signInAudience: 'AzureADMyOrg',
  }, fetchImpl)
  if (mode === 'certificate') {
    await graphPost(token, `applications/${created.id}/addKey`, {
      keyCredential: {
        type: 'AsymmetricX509Cert',
        usage: 'Verify',
        key: der(certificatePem),
        displayName: 'M365 Analytics',
      },
    }, fetchImpl)
    return { appId: created.appId, objectId: created.id }
  }
  const password = await graphPost<{ secretText?: string }>(token, `applications/${created.id}/addPassword`, {
    passwordCredential: { displayName: 'M365 Analytics' },
  }, fetchImpl)
  return { appId: created.appId, objectId: created.id, secret: password.secretText || '' }
}

type ServicePrincipal = { id: string; appId: string; appRoles?: { id: string; value: string }[] }

export async function grantReadRoles(
  token: string,
  clientId: string,
  catalog: PermissionCatalog,
  fetchImpl: FetchLike = fetch,
) {
  const principal = (await graphGetAll<ServicePrincipal>(token, `servicePrincipals?$filter=${encodeURIComponent(`appId eq '${clientId}'`)}&$select=id,appId`, fetchImpl))[0]
    || await graphPost<ServicePrincipal>(token, 'servicePrincipals', { appId: clientId }, fetchImpl)
  const resources = new Map<string, ServicePrincipal>()
  const assigned: string[] = []
  const skipped: string[] = []
  for (const workload of catalog.workloads) {
    if (workload.status !== 'Verfuegbar') continue
    const appId = workload.api === 'Office 365 Exchange Online' ? catalog.exchangeAppId : workload.api === 'Microsoft Graph' ? catalog.graphAppId : ''
    if (!appId) {
      for (const value of workload.permissions) skipped.push(`${workload.service}: ${value} (${workload.purpose})`)
      continue
    }
    let resource = resources.get(appId)
    if (!resource) {
      const found = await graphGetAll<ServicePrincipal>(token, `servicePrincipals?$filter=${encodeURIComponent(`appId eq '${appId}'`)}&$select=id,appId,appRoles`, fetchImpl)
      resource = found[0]
      if (resource) resources.set(appId, resource)
    }
    if (!resource) {
      for (const value of workload.permissions) skipped.push(`${value}: Dienstprinzipal fehlt`)
      continue
    }
    for (const value of workload.permissions) {
      const role = resource.appRoles?.find((item) => item.value === value)
      if (!role) {
        skipped.push(`${value}: keine App-Rolle bei ${workload.api}`)
        continue
      }
      try {
        await graphPost(token, 'servicePrincipals/' + principal.id + '/appRoleAssignedTo', {
          principalId: principal.id,
          resourceId: resource.id,
          appRoleId: role.id,
        }, fetchImpl)
        assigned.push(`${value}: ${workload.purpose}`)
      } catch {
        skipped.push(`${value}: Zuweisung fehlgeschlagen`)
      }
    }
  }
  for (const role of catalog.directoryRoles) {
    try {
      await graphPost(token, `directoryRoles/roleTemplateId=${role.templateId}/members/$ref`, {
        '@odata.id': `https://graph.microsoft.com/v1.0/servicePrincipals/${principal.id}`,
      }, fetchImpl)
      assigned.push(`${role.name}: ${role.purpose}`)
    } catch {
      skipped.push(`${role.name}: Verzeichnisrolle nicht zugewiesen. ${role.purpose}`)
    }
  }
  return { assigned, skipped }
}
