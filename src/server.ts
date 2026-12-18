import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beginAdminLogin, takeAdminLogin } from './auth.ts'
import { acquireToken, acquireTokenWithCertificate } from './graph.ts'
import { describeRecord, fixtureDetail } from './directory.ts'
import { createApplication, grantReadRoles } from './provision.ts'
import { compareFindingSets } from './evaluate.ts'
import { loadCatalogs, runScan } from './scan.ts'
import { readSettings, writeSettings } from './settings.ts'
import { dataDir, repoRoot } from './paths.ts'
import {
  getArchive,
  getConnection,
  getScan,
  listArchive,
  listAudit,
  listChanges,
  ensureLoginConnection,
  insertConnection,
  insertCustomer,
  listConnections,
  listCustomers,
  listFindings,
  listScans,
  openStore,
  saveAdminToken,
  saveProvisionedApp,
  seedFixture,
  writeAudit,
} from './store.ts'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const revealed = new Map<string, { secret: string; appId: string; assigned: string[]; skipped: string[]; expires: number }>()

const localOwner = 'local'
const db = openStore(join(dataDir, 'analytics.db'))
seedFixture(db, localOwner)

const webRoot = resolve(repoRoot, 'web')
const staticFiles = new Set(['/index.html', '/app.js', '/styles.css', '/i18n.js', '/standard.js'])
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

function send(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'private, no-store',
  })
  res.end(payload)
}

function webFile(pathname: string): string | null {
  let decoded = pathname
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.includes('..')) return null
  const allowed = decoded === '/' ? '/index.html' : decoded
  if (!staticFiles.has(allowed)) return null
  const full = resolve(webRoot, allowed.slice(1))
  const root = webRoot.endsWith(sep) ? webRoot : webRoot + sep
  if (full !== webRoot && !full.startsWith(root)) return null
  return full
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk)
    size += buffer.length
    if (size > 600_000) {
      const error = new Error('Anfrage ist zu groß') as Error & { status?: number }
      error.status = 413
      throw error
    }
    chunks.push(buffer)
  }
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || '/', 'http://localhost')
  const path = url.pathname
  try {
    if (path.startsWith('/api')) {
      const host = String(req.headers.host || '')
      if (host && !/^127\.0\.0\.1(:\d+)?$/.test(host) && !/^localhost(:\d+)?$/.test(host)) {
        send(res, 403, { error: 'Nur lokal' })
        return
      }
      await handleApi(req, res, db, localOwner, url)
      return
    }
    if (req.method === 'GET') {
      const full = webFile(path)
      if (!full) {
        send(res, 404, { error: 'Nicht gefunden' })
        return
      }
      const body = readFileSync(full)
      res.writeHead(200, {
        'content-type': types[extname(full)] || 'application/octet-stream',
        'cache-control': 'private, no-store',
      })
      res.end(body)
      return
    }
    send(res, 404, { error: 'Nicht gefunden' })
  } catch (error) {
    const status = (error as { status?: number }).status
    if (status === 413) {
      send(res, 413, { error: 'Anfrage ist zu groß' })
      return
    }
    send(res, 500, { error: 'Die Anfrage konnte nicht verarbeitet werden' })
  }
}

function portOf(req: IncomingMessage) {
  const host = String(req.headers.host || '')
  const match = host.match(/:(\d+)$/)
  return match?.[1] || '4173'
}

async function exchangeCode(tenantId: string, clientId: string, secret: string, code: string, redirectUri: string, verifier: string) {
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  })
  if (secret) body.set('client_secret', secret)
  const response = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  })
  const payload = (await response.json()) as { access_token?: string; error_description?: string }
  if (!response.ok || !payload.access_token) throw new Error(payload.error_description || 'Code-Tausch fehlgeschlagen')
  return payload.access_token
}

async function handleApi(
  req: IncomingMessage,
  res: ServerResponse,
  db: ReturnType<typeof openStore>,
  owner: string,
  url: URL,
) {
  const path = url.pathname
  try {
    if (req.method === 'GET' && path === '/api/health') {
      send(res, 200, { ok: true })
      return
    }
    if (req.method === 'GET' && path === '/api/settings') {
      send(res, 200, readSettings())
      return
    }
    if (req.method === 'PUT' && path === '/api/settings') {
      const body = await readBody(req)
      const current = readSettings()
      const saved = writeSettings({
        brand: { ...current.brand, ...(body.brand as object || {}) },
        standards: Array.isArray(body.standards) ? body.standards as never : current.standards,
      })
      writeAudit(db, localOwner, 'Einstellungen geändert', 'settings')
      send(res, 200, saved)
      return
    }
    if (req.method === 'GET' && path === '/api/auth/start') {
      const tenantId = url.searchParams.get('tenantId') || ''
      const clientId = url.searchParams.get('clientId') || ''
      const customerId = url.searchParams.get('customerId') || ''
      if (!GUID.test(tenantId) || !GUID.test(clientId) || !customerId) {
        send(res, 400, { error: 'Tenant-Id, Client-Id und Kunde sind nötig. Die Anmeldung läuft über einen Browser-Code, nicht über einen Gerätecode.' })
        return
      }
      const redirectUri = `http://127.0.0.1:${portOf(req)}/api/auth/callback`
      const label = url.searchParams.get('label') || 'Tenant'
      const provision = url.searchParams.get('provision') === '1'
      if (!ensureLoginConnection(db, localOwner, { customerId, tenantId, clientId, label })) {
        send(res, 404, { error: 'Mandant nicht gefunden' })
        return
      }
      const location = beginAdminLogin({ tenantId, clientId, customerId, redirectUri, provision, label })
      res.writeHead(302, { location, 'cache-control': 'private, no-store' })
      res.end()
      return
    }
    if (req.method === 'GET' && path === '/api/auth/callback') {
      const code = url.searchParams.get('code') || ''
      const state = url.searchParams.get('state') || ''
      const pending = takeAdminLogin(state)
      if (!pending || !code) {
        send(res, 400, { error: 'Die Anmeldung ist abgelaufen.' })
        return
      }
      const connection = listConnections(db, localOwner, pending.customerId).find((item) => item.clientId === pending.clientId)
      const stored = connection ? getConnection(db, connection.id, localOwner) : undefined
      if (!stored) {
        send(res, 400, { error: 'Die Anmeldung gehört zu keiner Verbindung.' })
        return
      }
      const redirectUri = `http://127.0.0.1:${portOf(req)}/api/auth/callback`
      const token = await exchangeCode(pending.tenantId, pending.clientId, stored.clientSecret || '', code, redirectUri, pending.verifier)
      if (pending.provision) {
        try {
          const created = await createApplication(token, 'M365-Analytics', 'secret', '')
          const roles = await grantReadRoles(token, created.appId, loadCatalogs().permissions)
          saveProvisionedApp(db, stored.id, created.appId, created.secret, token)
          const reveal = crypto.randomUUID()
          revealed.set(reveal, { secret: created.secret, appId: created.appId, assigned: roles.assigned, skipped: roles.skipped, expires: Date.now() + 120_000 })
          res.writeHead(302, { location: `/?reveal=${reveal}`, 'cache-control': 'private, no-store' })
          res.end()
        } catch (error) {
          send(res, 502, { error: error instanceof Error ? error.message : 'Die App konnte nicht angelegt werden.' })
        }
        return
      }
      saveAdminToken(db, stored.id, token)
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end('<!doctype html><title>M365 Analytics</title><p>Angemeldet. Dieses Fenster kann geschlossen werden.</p><script>location.replace("/")</script>')
      return
    }
    const reveal = path.match(/^\/api\/provision\/([^/]+)$/)
    if (reveal && req.method === 'GET') {
      const row = revealed.get(reveal[1])
      revealed.delete(reveal[1])
      if (!row || row.expires < Date.now()) return send(res, 404, { error: 'Das Secret wurde bereits angezeigt oder ist abgelaufen.' })
      writeAudit(db, localOwner, 'Secret einmal angezeigt', row.appId)
      send(res, 200, { appId: row.appId, secret: row.secret, assigned: row.assigned, skipped: row.skipped })
      return
    }
    if (req.method === 'POST' && path === '/api/apps') {
      const body = await readBody(req)
      const connection = getConnection(db, String(body.connectionId || ''), localOwner)
      if (!connection) return send(res, 404, { error: 'Verbindung nicht gefunden' })
      const mode = body.mode === 'certificate' ? 'certificate' : 'secret'
      const certificatePem = String(body.certificatePem || '')
      if (mode === 'certificate' && !certificatePem.includes('BEGIN CERTIFICATE')) {
        return send(res, 400, { error: 'Zertifikat im PEM-Format fehlt.' })
      }
      const token = connection.accessToken
        || (connection.clientSecret ? await acquireToken(connection.tenantId || '', connection.clientId || '', connection.clientSecret) : '')
      if (!token && connection.certificatePem && connection.privateKeyPem) {
        const minted = await acquireTokenWithCertificate(connection.tenantId || '', connection.clientId || '', connection.certificatePem, connection.privateKeyPem)
        const created = await createApplication(minted, String(body.displayName || 'M365-Analytics'), mode, certificatePem)
        send(res, 201, created)
        return
      }
      if (!token) return send(res, 400, { error: 'Keine berechtigte Anmeldung zum Anlegen der App.' })
      const created = await createApplication(token, String(body.displayName || 'M365-Analytics'), mode, certificatePem)
      if (created.secret) saveProvisionedApp(db, connection.id, created.appId, created.secret, token)
      else writeAudit(db, localOwner, 'App angelegt', connection.id, { appId: created.appId, mode })
      send(res, 201, created)
      return
    }
    if (req.method === 'GET' && path === '/api/catalog/permissions') {
      send(res, 200, loadCatalogs().permissions)
      return
    }
    if (req.method === 'GET' && path === '/api/catalog/workloads') {
      send(res, 200, loadCatalogs().workloads)
      return
    }
    if (req.method === 'GET' && path === '/api/catalog/portals') {
      send(res, 200, loadCatalogs().portals)
      return
    }
    if (req.method === 'GET' && path === '/api/baselines/conditional-access') {
      const catalogs = loadCatalogs()
      send(res, 200, {
        files: catalogs.baselines.map((file) => ({
          id: file.id,
          displayName: file.displayName,
          description: file.description,
          tags: file.tags ?? [],
          rules: file.rules.map((rule) => ({ id: rule.id, displayName: rule.displayName, description: rule.description, state: rule.state })),
        })),
      })
      return
    }
    if (req.method === 'GET' && path === '/api/customers') {
      send(res, 200, listCustomers(db, owner))
      return
    }
    if (req.method === 'POST' && path === '/api/customers') {
      const body = await readBody(req)
      const name = String(body.name || '').trim()
      if (!name) return send(res, 400, { error: 'Name fehlt' })
      send(res, 201, insertCustomer(db, owner, name))
      return
    }
    const connectionList = path.match(/^\/api\/customers\/([^/]+)\/connections$/)
    if (connectionList && req.method === 'GET') {
      send(res, 200, listConnections(db, owner, connectionList[1]))
      return
    }
    if (connectionList && req.method === 'POST') {
      const body = await readBody(req)
      const label = String(body.label || '').trim()
      const tenantId = String(body.tenantId || '').trim()
      const clientId = String(body.clientId || '').trim()
      const clientSecret = String(body.clientSecret || '')
      const certificatePem = String(body.certificatePem || '')
      const privateKeyPem = String(body.privateKeyPem || '')
      const certificate = certificatePem.includes('BEGIN CERTIFICATE') && privateKeyPem.includes('BEGIN ')
      if (!label || !GUID.test(tenantId) || !GUID.test(clientId) || (!clientSecret && !certificate)) {
        return send(res, 400, { error: 'Label, Tenant-Id, Client-Id und entweder ein Secret oder ein Zertifikat sind nötig.' })
      }
      const created = insertConnection(db, owner, { customerId: connectionList[1], label, tenantId, clientId, clientSecret, certificatePem, privateKeyPem })
      if (!created) return send(res, 404, { error: 'Mandant nicht gefunden' })
      send(res, 201, created)
      return
    }
    const recordCard = path.match(/^\/api\/connections\/([^/]+)\/records\/([^/]+)\/([^/]+)$/)
    if (recordCard && req.method === 'GET') {
      const connection = getConnection(db, recordCard[1], owner)
      if (!connection) return send(res, 404, { error: 'Verbindung nicht gefunden' })
      const resource = decodeURIComponent(recordCard[2])
      const key = decodeURIComponent(recordCard[3])
      if (!/^[a-z0-9.]+$/i.test(resource) || !key || key.length > 200) return send(res, 400, { error: 'Datensatz fehlt' })
      writeAudit(db, localOwner, 'Datensatz geöffnet', connection.id, { resource, key })
      if (connection.kind === 'fixture') {
        const detail = fixtureDetail(resource, key)
        if (detail) return send(res, 200, detail)
        const latest = listScans(db, owner, connection.id)[0]
        const scan = latest ? getScan(db, latest.id, owner) : undefined
        const inventory = (scan?.summary as { inventory?: Record<string, { rows?: Record<string, string>[] }> } | undefined)?.inventory
        const row = inventory?.[resource]?.rows?.find((item) => item.id === key || item.name === key)
        if (!row) return send(res, 404, { error: 'Datensatz nicht gefunden' })
        send(res, 200, {
          name: row.name || key,
          subtitle: row.upn || row.mail || '',
          chips: [],
          sections: [{ title: 'Stammdaten', facts: Object.entries(row).filter(([field]) => field !== 'name' && field !== 'id').map(([field, value]) => ({ label: field, value })) }],
          gaps: [],
        })
        return
      }
      const mint = async (scope: string) => {
        if (scope === 'https://graph.microsoft.com/.default' && connection.accessToken) return connection.accessToken
        if (connection.clientSecret) return acquireToken(connection.tenantId || '', connection.clientId || '', connection.clientSecret, fetch, scope)
        if (connection.certificatePem && connection.privateKeyPem) {
          return acquireTokenWithCertificate(connection.tenantId || '', connection.clientId || '', connection.certificatePem, connection.privateKeyPem, fetch, scope)
        }
        return ''
      }
      if (resource.startsWith('powerplatform.')) {
        const latest = listScans(db, owner, connection.id)[0]
        const row = latest?.summary && (latest.summary as { inventory?: Record<string, { rows?: Record<string, string>[] }> }).inventory?.[resource]?.rows?.find((item) => item.id === key || item.name === key)
        if (!row) return send(res, 404, { error: 'Datensatz nicht gefunden' })
        send(res, 200, {
          name: row.name || key,
          subtitle: row.environment || row.type || '',
          chips: [],
          sections: [{ title: 'Eigenschaften', facts: Object.entries(row).filter(([field]) => field !== 'id' && field !== 'name').map(([field, value]) => ({ label: ({ type: 'Typ', region: 'Region', environment: 'Umgebung', owner: 'Besitzer', state: 'Status', scope: 'Bereich' } as Record<string, string>)[field] || field, value })) }],
          gaps: [],
        })
        return
      }
      const graph = await mint('https://graph.microsoft.com/.default')
      if (!graph) return send(res, 400, { error: 'Keine Anmeldung für die Detailansicht.' })
      const optional = async (scope: string) => {
        try { return await mint(scope) } catch { return '' }
      }
      send(res, 200, await describeRecord({
        graph,
        azure: await optional('https://management.azure.com/.default'),
        exchange: await optional('https://outlook.office365.com/.default'),
        compliance: await optional('https://ps.compliance.protection.outlook.com/.default'),
        tenantId: connection.tenantId || '',
      }, resource, key))
      return
    }
    const scanCreate = path.match(/^\/api\/connections\/([^/]+)\/scans$/)
    if (scanCreate && req.method === 'POST') {
      const scanId = await runScan(db, scanCreate[1], owner)
      if (!scanId) return send(res, 404, { error: 'Verbindung nicht gefunden' })
      const scan = getScan(db, scanId, owner)
      if (!scan) return send(res, 404, { error: 'Verbindung nicht gefunden' })
      send(res, scan.status === 'error' ? 502 : 201, scan)
      return
    }
    if (scanCreate && req.method === 'GET') {
      send(res, 200, listScans(db, owner, scanCreate[1]))
      return
    }
    const scanGet = path.match(/^\/api\/scans\/([^/]+)$/)
    if (scanGet && req.method === 'GET') {
      const scan = getScan(db, scanGet[1], owner)
      if (!scan) return send(res, 404, { error: 'Lauf nicht gefunden' })
      send(res, 200, scan)
      return
    }
    const findings = path.match(/^\/api\/scans\/([^/]+)\/findings$/)
    if (findings && req.method === 'GET') {
      send(res, 200, listFindings(db, owner, findings[1]))
      return
    }
    if (req.method === 'GET' && path === '/api/audit') {
      send(res, 200, listAudit(db, owner))
      return
    }
    const archiveList = path.match(/^\/api\/connections\/([^/]+)\/archive$/)
    if (archiveList && req.method === 'GET') {
      send(res, 200, listArchive(db, owner, archiveList[1]))
      return
    }
    const changeList = path.match(/^\/api\/connections\/([^/]+)\/changes$/)
    if (changeList && req.method === 'GET') {
      send(res, 200, listChanges(db, owner, changeList[1]))
      return
    }
    const archiveGet = path.match(/^\/api\/archive\/([^/]+)$/)
    if (archiveGet && req.method === 'GET') {
      const row = getArchive(db, owner, archiveGet[1])
      if (!row) return send(res, 404, { error: 'Archiv nicht gefunden' })
      send(res, 200, row)
      return
    }
    const compare = path.match(/^\/api\/scans\/([^/]+)\/compare\/([^/]+)$/)
    if (compare && req.method === 'GET') {
      const older = listFindings(db, owner, compare[1])
      const newer = listFindings(db, owner, compare[2])
      if (!getScan(db, compare[1], owner) || !getScan(db, compare[2], owner)) {
        return send(res, 404, { error: 'Lauf nicht gefunden' })
      }
      send(res, 200, compareFindingSets(older, newer))
      return
    }
    send(res, 404, { error: 'Nicht gefunden' })
  } catch (error) {
    const status = (error as { status?: number }).status
    if (status === 413) {
      send(res, 413, { error: 'Anfrage ist zu groß' })
      return
    }
    send(res, 500, { error: 'Die Anfrage konnte nicht verarbeitet werden' })
  }
}

export function start(port = Number(process.env.PORT || 4173)) {
  const server = createServer((req, res) => {
    void handle(req, res)
  })
  return new Promise<ReturnType<typeof createServer>>((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  const server = await start()
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 4173
  console.log(`M365 Analytics hört auf http://127.0.0.1:${port}`)
}
