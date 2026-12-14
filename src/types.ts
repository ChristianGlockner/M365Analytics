export type Severity = 'high' | 'medium' | 'low' | 'info'
export type FindingStatus = 'pass' | 'fail' | 'error' | 'info'

export type Finding = {
  id: string
  pack: string
  workload: string
  severity: Severity
  status: FindingStatus
  title: string
  detail: string
  evidence?: unknown
}

export type PermissionWorkload = {
  serviceKey: string
  service: string
  workloadKey: string
  workload: string
  status: 'Verfuegbar' | 'Geplant'
  api: string
  purpose: string
  permissions: string[]
}

export type DirectoryRoleRequirement = {
  name: string
  templateId: string
  purpose: string
}

export type PermissionCatalog = {
  appDisplayName: string
  signInAudience: string
  graphAppId: string
  exchangeAppId: string
  exchangeManageRoleId: string
  bootstrapScopes: string[]
  directoryRoles: DirectoryRoleRequirement[]
  workloads: PermissionWorkload[]
}

export type WorkloadResource = {
  id: string
  workload: string
  title: string
  implemented: boolean
}

export type PortalBlade = {
  id: string
  name: string
  resourceId: string
}

export type AdminPortal = {
  id: string
  name: string
  host: string
  note?: string
  areas: { name: string; blades: PortalBlade[] }[]
}

export type InventoryColumn = {
  id: string
  label: string
}

export type InventoryNote = {
  count?: number
  detail?: string
  columns?: InventoryColumn[]
  rows?: Record<string, string>[]
}

export type AssignedRole = {
  api: string
  value: string
}

export type CoverageStatus = 'gelesen' | 'leer' | 'verweigert' | 'noch kein Collector' | 'fehler'

export type CoverageEntry = {
  id: string
  workload: string
  title: string
  status: CoverageStatus
  detail?: string
}

export type GraphPolicy = {
  id?: string
  displayName?: string
  state?: string
  conditions?: Record<string, unknown> | null
  grantControls?: Record<string, unknown> | null
  sessionControls?: Record<string, unknown> | null
}

export type DirectoryGroup = {
  id: string
  displayName: string
}

export type ServiceRoleCatalog = {
  id: string
  api: string
  appRoles: { id: string; value: string }[]
}

export type AppRoleAssignment = {
  resourceId: string
  appRoleId: string
}

export type TenantSnapshot = {
  organizationName?: string
  policies: GraphPolicy[]
  groups: DirectoryGroup[]
  assignedRoles: AssignedRole[]
  directoryRoleTemplateIds: string[]
  attempts: Record<string, { status: CoverageStatus; detail?: string }>
  inventory: Record<string, InventoryNote>
}

export type BaselineRule = {
  id: string
  displayName: string
  description?: string
  state?: string
  conditions?: Record<string, unknown>
  controls?: {
    grantControls?: Record<string, unknown>
    sessionControls?: Record<string, unknown>
  }
}

export type BaselineFile = {
  id: string
  displayName: string
  description?: string
  tags?: string[]
  sharedConditions?: Record<string, unknown>
  rules: BaselineRule[]
  sourcePath?: string
}

export type ExpectedPolicy = {
  state?: string
  conditions?: Record<string, unknown>
  grantControls?: Record<string, unknown>
  sessionControls?: Record<string, unknown>
}
