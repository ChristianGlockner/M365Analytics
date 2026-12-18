import type { AssignedRole, Finding, PermissionCatalog } from './types.ts'

export type RequiredRole = {
  api: string
  value: string
  workload: string
  purpose: string
}

export function requiredRoles(catalog: PermissionCatalog): RequiredRole[] {
  const seen = new Set<string>()
  const roles: RequiredRole[] = []
  for (const workload of catalog.workloads) {
    if (workload.status !== 'Verfuegbar') continue
    for (const value of workload.permissions) {
      const key = `${workload.api}|${value}`
      if (seen.has(key)) continue
      seen.add(key)
      roles.push({
        api: workload.api,
        value,
        workload: workload.workload,
        purpose: workload.purpose,
      })
    }
  }
  return roles
}

export function isWritePermission(value: string): boolean {
  return /ReadWrite|\.Write\.|Write\.All/i.test(value)
}

export type AccessDiff = {
  missing: RequiredRole[]
  missingDirectoryRoles: PermissionCatalog['directoryRoles']
  tooBroad: AssignedRole[]
}

export function diffAccess(
  catalog: PermissionCatalog,
  assigned: AssignedRole[],
  directoryRoleTemplateIds: string[],
): AccessDiff {
  const have = new Set(assigned.map((role) => `${role.api}|${role.value}`))
  const missing = requiredRoles(catalog).filter((role) => !have.has(`${role.api}|${role.value}`))
  const assignedIds = new Set(directoryRoleTemplateIds.map((id) => id.toLowerCase()))
  const missingDirectoryRoles = catalog.directoryRoles.filter(
    (role) => !assignedIds.has(role.templateId.toLowerCase()),
  )
  const tooBroad = assigned.filter((role) => isWritePermission(role.value))
  return { missing, missingDirectoryRoles, tooBroad }
}

export function accessFindings(diff: AccessDiff): Finding[] {
  const findings: Finding[] = []
  if (diff.missing.length === 0 && diff.missingDirectoryRoles.length === 0 && diff.tooBroad.length === 0) {
    findings.push({
      id: 'access.complete',
      pack: 'app-registration',
      workload: 'Entra',
      severity: 'info',
      status: 'pass',
      title: 'App-Registrierung hat die Leserechte aus dem Katalog',
      detail: 'Jede verfügbare Application Permission und die Verzeichnisrolle Global Reader sind zugewiesen.',
    })
  }
  for (const role of diff.missing) {
    findings.push({
      id: `access.missing:${role.api}:${role.value}`,
      pack: 'app-registration',
      workload: role.workload,
      severity: 'high',
      status: 'fail',
      title: `${role.value} fehlt an der App-Registrierung`,
      detail: `${role.api}: ${role.purpose}`,
      evidence: { api: role.api, value: role.value },
    })
  }
  for (const role of diff.missingDirectoryRoles) {
    findings.push({
      id: `access.directoryRole:${role.templateId}`,
      pack: 'app-registration',
      workload: 'Entra',
      severity: 'high',
      status: 'fail',
      title: `Verzeichnisrolle ${role.name} ist nicht zugewiesen`,
      detail: role.purpose,
      evidence: { templateId: role.templateId },
    })
  }
  for (const role of diff.tooBroad) {
    findings.push({
      id: `access.write:${role.api}:${role.value}`,
      pack: 'app-registration',
      workload: 'Entra',
      severity: 'medium',
      status: 'fail',
      title: `${role.value} ist ein Schreibrecht und gehört nicht an die Analytics-App`,
      detail: `${role.api}. Auswertungen laufen nur mit Leserechten.`,
      evidence: role,
    })
  }
  return findings
}
