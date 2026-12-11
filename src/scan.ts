import { collectLive, fixtureSnapshot } from './collect.ts'
import { evaluateSnapshot, summarize } from './evaluate.ts'
import { readJson } from './json.ts'
import { defaultBaselineDir, permissionCatalogPath, workloadCatalogPath } from './paths.ts'
import { loadBaselines } from './baseline.ts'
import { failScan, finishScan, getConnection, insertScan, type openStore } from './store.ts'
import type { PermissionCatalog, WorkloadResource } from './types.ts'

type Store = ReturnType<typeof openStore>

export function loadCatalogs() {
  return {
    permissions: readJson<PermissionCatalog>(permissionCatalogPath),
    workloads: readJson<WorkloadResource[]>(workloadCatalogPath),
    baselines: loadBaselines(defaultBaselineDir),
  }
}

export async function runScan(db: Store, connectionId: string) {
  const connection = getConnection(db, connectionId)
  if (!connection) throw new Error('Verbindung nicht gefunden')
  const scan = insertScan(db, connectionId)
  const catalogs = loadCatalogs()
  try {
    const snapshot =
      connection.kind === 'fixture'
        ? fixtureSnapshot(catalogs.baselines, catalogs.permissions)
        : await collectLive(
            connection.tenantId || '',
            connection.clientId || '',
            connection.clientSecret || '',
            catalogs.permissions,
          )
    const evaluated = evaluateSnapshot(snapshot, catalogs.baselines, catalogs.permissions, catalogs.workloads)
    const summary = {
      ...summarize(evaluated.findings),
      organizationName: snapshot.organizationName ?? null,
      baselineDir: defaultBaselineDir,
    }
    finishScan(db, scan.id, summary, evaluated.findings, evaluated.coverage)
  } catch (error) {
    failScan(db, scan.id, error instanceof Error ? error.message : 'Scan fehlgeschlagen')
  }
  return scan.id
}
