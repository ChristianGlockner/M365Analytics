import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getIdentity } from '../cursor/identity.js'
import { compareFindingSets } from './evaluate.ts'
import { loadCatalogs, runScan } from './scan.ts'
import { dataDir, repoRoot } from './paths.ts'
import {
  getScan,
  insertConnection,
  insertCustomer,
  listConnections,
  listCustomers,
  listFindings,
  listScans,
  openStore,
  seedFixture,
} from './store.ts'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const stores = new Map<string, ReturnType<typeof openStore>>()

function storeFor(stage: string) {
  const key = stage === 'preview' ? 'preview' : 'production'
  const existing = stores.get(key)
  if (existing) return existing
  const db = openStore(join(dataDir, key === 'preview' ? 'analytics-preview.db' : 'analytics.db'))
  stores.set(key, db)
  return db
}

const webRoot = resolve(repoRoot, 'web')
const staticFiles = new Set(['/index.html', '/app.js', '/styles.css'])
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
    if (size > 32_768) {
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
      const identity = await getIdentity(req)
      if (!identity.verified) {
        send(res, 401, { error: 'Anmeldung fehlt' })
        return
      }
      const owner = identity.sub
      const db = storeFor(identity.stage)
      seedFixture(db, owner)
      await handleApi(req, res, db, owner, path)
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

async function handleApi(
  req: IncomingMessage,
  res: ServerResponse,
  db: ReturnType<typeof openStore>,
  owner: string,
  path: string,
) {
  try {
    if (req.method === 'GET' && path === '/api/health') {
      send(res, 200, { ok: true })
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
      if (!label || !GUID.test(tenantId) || !GUID.test(clientId) || !clientSecret) {
        return send(res, 400, { error: 'Label, Tenant-Id, Client-Id und Client-Secret sind nötig. Ids müssen GUIDs sein.' })
      }
      const created = insertConnection(db, owner, { customerId: connectionList[1], label, tenantId, clientId, clientSecret })
      if (!created) return send(res, 404, { error: 'Mandant nicht gefunden' })
      send(res, 201, created)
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
