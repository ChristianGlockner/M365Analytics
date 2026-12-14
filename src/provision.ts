import { X509Certificate } from 'node:crypto'
import { graphPost } from './graph.ts'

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
