import { collectLive, collectWithCertificate, collectWithToken, fixtureSnapshot } from './collect.ts'
import { evaluateSnapshot, summarize } from './evaluate.ts'
import { policyCards } from './policies.ts'
import { readJson } from './json.ts'
import { permissionCatalogPath, portalCatalogPath, workloadCatalogPath } from './paths.ts'
import { baselineDirectory } from './settings.ts'
import { loadBaselines } from './baseline.ts'
import { failScan, finishScan, getConnection, insertScan, type openStore } from './store.ts'
import type { AdminPortal, PermissionCatalog, WorkloadResource } from './types.ts'

type Store = ReturnType<typeof openStore>

export function loadCatalogs() {
  return {
    permissions: readJson<PermissionCatalog>(permissionCatalogPath),
    workloads: readJson<WorkloadResource[]>(workloadCatalogPath),
    portals: readJson<AdminPortal[]>(portalCatalogPath),
    baselines: loadBaselines(baselineDirectory()),
  }
}

export async function runScan(db: Store, connectionId: string, ownerSub: string) {
  const connection = getConnection(db, connectionId, ownerSub)
  if (!connection) return null
  const scan = insertScan(db, connectionId)
  const catalogs = loadCatalogs()
  try {
    const snapshot = connection.kind === 'fixture'
      ? fixtureSnapshot(catalogs.baselines, catalogs.permissions)
      : connection.clientSecret
        ? await collectLive(connection.tenantId || '', connection.clientId || '', connection.clientSecret, catalogs.permissions)
        : connection.certificatePem && connection.privateKeyPem
          ? await collectWithCertificate(connection.tenantId || '', connection.clientId || '', connection.certificatePem, connection.privateKeyPem, catalogs.permissions)
          : connection.accessToken
            ? await collectWithToken(connection.accessToken, connection.clientId || '', catalogs.permissions)
            : (() => { throw new Error('Keine Anmeldung hinterlegt') })()
    const evaluated = evaluateSnapshot(snapshot, catalogs.baselines, catalogs.permissions, catalogs.workloads)
    const summary = {
      ...summarize(evaluated.findings),
      organizationName: snapshot.organizationName ?? null,
      baselineDir: baselineDirectory(),
      inventory: snapshot.inventory,
      policies: policyCards(snapshot.policies),
    }
    finishScan(db, scan.id, summary, evaluated.findings, evaluated.coverage)
  } catch (error) {
    failScan(db, scan.id, error instanceof Error ? error.message : 'Scan fehlgeschlagen')
  }
  return scan.id
}
