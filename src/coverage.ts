import type { CoverageEntry, CoverageStatus, WorkloadResource } from './types.ts'

export function coverageReport(
  resources: WorkloadResource[],
  attempts: Record<string, { status: CoverageStatus; detail?: string }>,
): CoverageEntry[] {
  return resources.map((resource) => {
    if (!resource.implemented) {
      return {
        id: resource.id,
        workload: resource.workload,
        title: resource.title,
        status: 'noch kein Collector',
      }
    }
    const attempt = attempts[resource.id]
    return {
      id: resource.id,
      workload: resource.workload,
      title: resource.title,
      status: attempt?.status ?? 'fehler',
      detail: attempt?.detail,
    }
  })
}
