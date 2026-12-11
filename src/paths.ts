import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
export const permissionCatalogPath = join(repoRoot, 'catalog', 'permissions.json')
export const workloadCatalogPath = join(repoRoot, 'catalog', 'workloads.json')
export const portalCatalogPath = join(repoRoot, 'catalog', 'portals.json')
export const defaultBaselineDir = process.env.BASELINE_DIR || join(repoRoot, 'baselines')
export const dataDir = process.env.DATA_DIR || join(repoRoot, 'data')
