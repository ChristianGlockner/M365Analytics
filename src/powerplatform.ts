import type { CoverageStatus, TenantSnapshot } from './types.ts'

type FetchLike = typeof fetch

function text(value: unknown) {
  return value == null ? '' : String(value)
}

function failure(error: unknown): { status: CoverageStatus; detail: string } {
  const status = (error as { status?: number }).status
  if (status === 403 || status === 401) return { status: 'verweigert', detail: 'Power Platform hat den Zugriff verweigert. Die App muss als Management-App registriert sein.' }
  return { status: 'fehler', detail: error instanceof Error ? error.message : 'Power Platform nicht gelesen' }
}

async function readJson(token: string, url: string, fetchImpl: FetchLike) {
  const response = await fetchImpl(url, { headers: { authorization: `Bearer ${token}` } })
  const payload = await response.json() as { value?: Array<Record<string, unknown>>; error?: { message?: string } }
  if (!response.ok) {
    const error = new Error(payload.error?.message || `Power Platform (${response.status})`) as Error & { status?: number }
    error.status = response.status
    throw error
  }
  return payload
}

function mark(snapshot: TenantSnapshot, id: string, note: TenantSnapshot['inventory'][string], status: CoverageStatus) {
  snapshot.inventory[id] = note
  snapshot.attempts[id] = { status }
}

export async function readPowerPlatform(snapshot: TenantSnapshot, token: string, fetchImpl: FetchLike = fetch) {
  const ids = ['powerplatform.environments', 'powerplatform.dlp', 'powerplatform.apps', 'powerplatform.flows', 'powerplatform.pages', 'powerplatform.copilot', 'powerplatform.capacity', 'powerplatform.settings']
  try {
    const environments = (await readJson(token, 'https://api.bap.microsoft.com/providers/Microsoft.BusinessAppPlatform/scopes/admin/environments?api-version=2020-10-01', fetchImpl)).value || []
    const envRows = environments.slice(0, 200).map((row) => {
      const properties = (row.properties || {}) as Record<string, unknown>
      return {
        id: text(row.name),
        name: text(properties.displayName) || text(row.name),
        type: text(properties.environmentSku),
        region: text(row.location),
      }
    })
    mark(snapshot, 'powerplatform.environments', {
      count: environments.length,
      columns: [{ id: 'name', label: 'Umgebung' }, { id: 'type', label: 'Typ' }, { id: 'region', label: 'Region' }],
      rows: envRows,
      detail: environments.length > envRows.length ? `${envRows.length} von ${environments.length}` : undefined,
    }, environments.length ? 'gelesen' : 'leer')

    const apps: Record<string, string>[] = []
    const flows: Record<string, string>[] = []
    const pages: Record<string, string>[] = []
    const copilots: Record<string, string>[] = []
    for (const environment of envRows.slice(0, 20)) {
      try {
        const found = (await readJson(token, `https://api.powerapps.com/providers/Microsoft.PowerApps/scopes/admin/environments/${environment.id}/apps?api-version=2016-11-01`, fetchImpl)).value || []
        for (const app of found.slice(0, 50)) {
          const properties = (app.properties || {}) as Record<string, unknown>
          const owner = properties.owner as { displayName?: string } | undefined
          const row = { id: text(app.name), name: text(properties.displayName) || text(app.name), environment: environment.name, owner: text(owner?.displayName), type: text(properties.appType) }
          if (/page/i.test(row.type)) pages.push(row)
          else if (/copilot|bot/i.test(row.type)) copilots.push(row)
          else apps.push(row)
        }
      } catch { /* one environment does not hide the others */ }
      try {
        const found = (await readJson(token, `https://api.flow.microsoft.com/providers/Microsoft.ProcessSimple/scopes/admin/environments/${environment.id}/v2/flows?api-version=2016-11-01`, fetchImpl)).value || []
        for (const flow of found.slice(0, 50)) {
          const properties = (flow.properties || {}) as Record<string, unknown>
          flows.push({ id: text(flow.name), name: text(properties.displayName) || text(flow.name), environment: environment.name, state: text(properties.state) })
        }
      } catch { /* flows stay empty for this environment */ }
    }
    mark(snapshot, 'powerplatform.apps', { count: apps.length, columns: [{ id: 'name', label: 'App' }, { id: 'environment', label: 'Umgebung' }, { id: 'owner', label: 'Besitzer' }], rows: apps }, apps.length ? 'gelesen' : 'leer')
    mark(snapshot, 'powerplatform.flows', { count: flows.length, columns: [{ id: 'name', label: 'Flow' }, { id: 'environment', label: 'Umgebung' }, { id: 'state', label: 'Status' }], rows: flows }, flows.length ? 'gelesen' : 'leer')
    mark(snapshot, 'powerplatform.pages', { count: pages.length, columns: [{ id: 'name', label: 'Site' }, { id: 'environment', label: 'Umgebung' }], rows: pages }, pages.length ? 'gelesen' : 'leer')
    mark(snapshot, 'powerplatform.copilot', { count: copilots.length, columns: [{ id: 'name', label: 'Copilot' }, { id: 'environment', label: 'Umgebung' }], rows: copilots }, copilots.length ? 'gelesen' : 'leer')

    const used = environments.reduce((sum, row) => {
      const capacity = ((row.properties || {}) as { capacity?: Array<{ actualConsumption?: number }> }).capacity
      return sum + (capacity || []).reduce((inner, item) => inner + (item.actualConsumption || 0), 0)
    }, 0)
    mark(snapshot, 'powerplatform.capacity', { detail: used ? `${used} verbraucht` : `${environments.length} Umgebungen gelesen` }, 'gelesen')
  } catch (error) {
    const result = failure(error)
    for (const id of ids) if (!snapshot.attempts[id]) snapshot.attempts[id] = result
    return
  }

  try {
    const policies = (await readJson(token, 'https://api.bap.microsoft.com/providers/PowerPlatform.Governance/v2/policies?api-version=2020-06-01', fetchImpl)).value || []
    mark(snapshot, 'powerplatform.dlp', {
      count: policies.length,
      columns: [{ id: 'name', label: 'Richtlinie' }, { id: 'scope', label: 'Bereich' }],
      rows: policies.slice(0, 200).map((row) => ({ id: text(row.name || row.id), name: text(row.displayName || row.name), scope: text(row.environmentType) || 'Tenant' })),
    }, policies.length ? 'gelesen' : 'leer')
  } catch (error) {
    snapshot.attempts['powerplatform.dlp'] = failure(error)
  }

  try {
    const settings = await readJson(token, 'https://api.bap.microsoft.com/providers/Microsoft.BusinessAppPlatform/scopes/admin/tenantSettings?api-version=2020-10-01', fetchImpl)
    mark(snapshot, 'powerplatform.settings', { detail: text((settings as { disableEnvironmentCreationByNonAdminUsers?: boolean }).disableEnvironmentCreationByNonAdminUsers) === 'true' ? 'Umgebungserstellung nur für Administratoren' : 'Tenant-Einstellungen gelesen' }, 'gelesen')
  } catch (error) {
    snapshot.attempts['powerplatform.settings'] = failure(error)
  }
}
