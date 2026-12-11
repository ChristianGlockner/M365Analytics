import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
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

const db = openStore(join(dataDir, 'analytics.db'))
seedFixture(db)

const webRoot = join(repoRoot, 'web')
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

function send(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(payload)
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || '/', 'http://localhost')
  const path = url.pathname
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
        directory: catalogs.baselines[0]?.sourcePath ? catalogs.baselines[0].sourcePath.replace(/[/\\][^/\\]+$/, '') : null,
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
      send(res, 200, listCustomers(db))
      return
    }
    if (req.method === 'POST' && path === '/api/customers') {
      const body = await readBody(req)
      const name = String(body.name || '').trim()
      if (!name) return send(res, 400, { error: 'Name fehlt' })
      send(res, 201, insertCustomer(db, name))
      return
    }
    const connectionList = path.match(/^\/api\/customers\/([^/]+)\/connections$/)
    if (connectionList && req.method === 'GET') {
      send(res, 200, listConnections(db, connectionList[1]))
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
      send(res, 201, insertConnection(db, { customerId: connectionList[1], label, tenantId, clientId, clientSecret }))
      return
    }
    const scanCreate = path.match(/^\/api\/connections\/([^/]+)\/scans$/)
    if (scanCreate && req.method === 'POST') {
      const scanId = await runScan(db, scanCreate[1])
      const scan = getScan(db, scanId)
      send(res, scan?.status === 'error' ? 502 : 201, scan)
      return
    }
    if (scanCreate && req.method === 'GET') {
      send(res, 200, listScans(db, scanCreate[1]))
      return
    }
    const scanGet = path.match(/^\/api\/scans\/([^/]+)$/)
    if (scanGet && req.method === 'GET') {
      const scan = getScan(db, scanGet[1])
      if (!scan) return send(res, 404, { error: 'Lauf nicht gefunden' })
      send(res, 200, scan)
      return
    }
    const findings = path.match(/^\/api\/scans\/([^/]+)\/findings$/)
    if (findings && req.method === 'GET') {
      send(res, 200, listFindings(db, findings[1]))
      return
    }
    const compare = path.match(/^\/api\/scans\/([^/]+)\/compare\/([^/]+)$/)
    if (compare && req.method === 'GET') {
      send(res, 200, compareFindingSets(listFindings(db, compare[1]), listFindings(db, compare[2])))
      return
    }
    if (req.method === 'GET') {
      const file = path === '/' ? '/index.html' : path
      if (file.includes('..')) return send(res, 400, { error: 'Pfad ungültig' })
      try {
        const full = join(webRoot, file)
        const body = readFileSync(full)
        res.writeHead(200, { 'content-type': types[extname(full)] || 'application/octet-stream' })
        res.end(body)
        return
      } catch {
        send(res, 404, { error: 'Nicht gefunden' })
        return
      }
    }
    send(res, 404, { error: 'Nicht gefunden' })
  } catch (error) {
    send(res, 500, { error: error instanceof Error ? error.message : 'Fehler' })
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
