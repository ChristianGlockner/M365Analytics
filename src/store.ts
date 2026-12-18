import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { decrypt, encrypt, isEncrypted } from './vault.ts'
import type { CoverageEntry, Finding } from './types.ts'

export type Customer = { id: string; name: string; createdAt: string }
export type Connection = {
  id: string
  customerId: string
  label: string
  kind: 'fixture' | 'client_secret' | 'certificate' | 'admin'
  tenantId: string | null
  clientId: string | null
  clientSecret: string | null
  certificatePem: string | null
  privateKeyPem: string | null
  accessToken: string | null
  createdAt: string
}
export type ScanRow = {
  id: string
  connectionId: string
  status: string
  startedAt: string
  finishedAt: string | null
  summaryJson: string
  error: string | null
}

export function openStore(path: string) {
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      owner_sub TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS connections (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      label TEXT NOT NULL,
      kind TEXT NOT NULL,
      tenant_id TEXT,
      client_id TEXT,
      client_secret TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS scans (
      id TEXT PRIMARY KEY,
      connection_id TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      summary_json TEXT NOT NULL,
      error TEXT
    );
    CREATE TABLE IF NOT EXISTS findings (
      scan_id TEXT NOT NULL,
      finding_id TEXT NOT NULL,
      pack TEXT NOT NULL,
      workload TEXT NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL,
      title TEXT NOT NULL,
      detail TEXT NOT NULL,
      evidence_json TEXT,
      PRIMARY KEY (scan_id, finding_id)
    );
  `)
  const columns = db.prepare(`PRAGMA table_info(customers)`).all() as { name: string }[]
  if (!columns.some((column) => column.name === 'owner_sub')) {
    db.exec(`ALTER TABLE customers ADD COLUMN owner_sub TEXT NOT NULL DEFAULT ''`)
  }
  const connectionColumns = db.prepare(`PRAGMA table_info(connections)`).all() as { name: string }[]
  for (const [name, ddl] of [
    ['auth_mode', `TEXT NOT NULL DEFAULT 'secret'`],
    ['certificate_pem', 'TEXT'],
    ['private_key_pem', 'TEXT'],
    ['access_token', 'TEXT'],
  ] as const) {
    if (!connectionColumns.some((column) => column.name === name)) db.exec(`ALTER TABLE connections ADD COLUMN ${name} ${ddl}`)
  }
  sealExisting(db)
  return db
}

function seal(value: string | null | undefined) {
  if (!value) return null
  return isEncrypted(value) ? value : encrypt(value)
}

function open(value: string | null | undefined) {
  return value ? decrypt(value) : null
}

function sealExisting(db: DatabaseSync) {
  const connections = db.prepare(
    `SELECT id, client_secret AS clientSecret, certificate_pem AS certificatePem, private_key_pem AS privateKeyPem, access_token AS accessToken FROM connections`,
  ).all() as { id: string; clientSecret: string | null; certificatePem: string | null; privateKeyPem: string | null; accessToken: string | null }[]
  const update = db.prepare(`UPDATE connections SET client_secret = ?, certificate_pem = ?, private_key_pem = ?, access_token = ? WHERE id = ?`)
  for (const row of connections) {
    if ([row.clientSecret, row.certificatePem, row.privateKeyPem, row.accessToken].some((value) => value && !isEncrypted(value))) {
      update.run(seal(row.clientSecret), seal(row.certificatePem), seal(row.privateKeyPem), seal(row.accessToken), row.id)
    }
  }
  const scans = db.prepare(`SELECT id, summary_json AS summaryJson, error FROM scans`).all() as { id: string; summaryJson: string; error: string | null }[]
  const updateScan = db.prepare(`UPDATE scans SET summary_json = ?, error = ? WHERE id = ?`)
  for (const row of scans) {
    if ((row.summaryJson && !isEncrypted(row.summaryJson) && row.summaryJson !== '{}') || (row.error && !isEncrypted(row.error))) {
      updateScan.run(row.summaryJson && row.summaryJson !== '{}' ? seal(row.summaryJson) : row.summaryJson, seal(row.error), row.id)
    }
  }
  const findings = db.prepare(`SELECT scan_id AS scanId, finding_id AS findingId, detail, evidence_json AS evidenceJson FROM findings`).all() as { scanId: string; findingId: string; detail: string; evidenceJson: string | null }[]
  const updateFinding = db.prepare(`UPDATE findings SET detail = ?, evidence_json = ? WHERE scan_id = ? AND finding_id = ?`)
  for (const row of findings) {
    if (!isEncrypted(row.detail) || (row.evidenceJson && !isEncrypted(row.evidenceJson))) {
      updateFinding.run(seal(row.detail), seal(row.evidenceJson), row.scanId, row.findingId)
    }
  }
}

export function seedFixture(db: DatabaseSync, ownerSub: string) {
  const existing = db.prepare(
    `SELECT connections.id FROM connections
     JOIN customers ON customers.id = connections.customer_id
     WHERE connections.kind = 'fixture' AND customers.owner_sub = ?`,
  ).get(ownerSub)
  if (existing) return
  const now = new Date().toISOString()
  const customerId = crypto.randomUUID()
  const connectionId = crypto.randomUUID()
  db.prepare(`INSERT INTO customers (id, name, created_at, owner_sub) VALUES (?, ?, ?, ?)`).run(
    customerId,
    'Beispieltenant',
    now,
    ownerSub,
  )
  db.prepare(
    `INSERT INTO connections (id, customer_id, label, kind, tenant_id, client_id, client_secret, created_at)
     VALUES (?, ?, ?, 'fixture', NULL, NULL, NULL, ?)`,
  ).run(connectionId, customerId, 'Fixture', now)
}

export function listCustomers(db: DatabaseSync, ownerSub: string): Customer[] {
  return db.prepare(
    `SELECT id, name, created_at AS createdAt FROM customers WHERE owner_sub = ? ORDER BY name`,
  ).all(ownerSub) as Customer[]
}

export function insertCustomer(db: DatabaseSync, ownerSub: string, name: string): Customer {
  const customer = { id: crypto.randomUUID(), name, createdAt: new Date().toISOString() }
  db.prepare(`INSERT INTO customers (id, name, created_at, owner_sub) VALUES (?, ?, ?, ?)`).run(
    customer.id,
    customer.name,
    customer.createdAt,
    ownerSub,
  )
  return customer
}

function customerOwned(db: DatabaseSync, ownerSub: string, customerId: string) {
  return db.prepare(`SELECT id FROM customers WHERE id = ? AND owner_sub = ?`).get(customerId, ownerSub)
}

export function getConnection(db: DatabaseSync, id: string, ownerSub: string): Connection | undefined {
  const row = db.prepare(
    `SELECT connections.id AS id, connections.customer_id AS customerId, connections.label AS label,
            connections.kind AS kind, connections.tenant_id AS tenantId, connections.client_id AS clientId,
            connections.client_secret AS clientSecret, connections.certificate_pem AS certificatePem,
            connections.private_key_pem AS privateKeyPem, connections.access_token AS accessToken,
            connections.created_at AS createdAt
     FROM connections
     JOIN customers ON customers.id = connections.customer_id
     WHERE connections.id = ? AND customers.owner_sub = ?`,
  ).get(id, ownerSub) as Connection | undefined
  if (!row) return undefined
  return {
    ...row,
    clientSecret: open(row.clientSecret),
    certificatePem: open(row.certificatePem),
    privateKeyPem: open(row.privateKeyPem),
    accessToken: open(row.accessToken),
  }
}

export function listConnections(db: DatabaseSync, ownerSub: string, customerId: string) {
  if (!customerOwned(db, ownerSub, customerId)) return []
  return db.prepare(
    `SELECT id, customer_id AS customerId, label, kind, tenant_id AS tenantId, client_id AS clientId,
            CASE WHEN client_secret IS NOT NULL AND client_secret != '' THEN 1 ELSE 0 END AS hasSecret,
            CASE WHEN certificate_pem IS NOT NULL AND certificate_pem != '' THEN 1 ELSE 0 END AS hasCertificate,
            CASE WHEN access_token IS NOT NULL AND access_token != '' THEN 1 ELSE 0 END AS hasAdmin,
            created_at AS createdAt
     FROM connections WHERE customer_id = ? ORDER BY label`,
  ).all(customerId)
}

export function insertConnection(
  db: DatabaseSync,
  ownerSub: string,
  input: {
    customerId: string
    label: string
    tenantId: string
    clientId: string
    clientSecret?: string
    certificatePem?: string
    privateKeyPem?: string
  },
): { id: string; label: string; kind: string } | undefined {
  if (!customerOwned(db, ownerSub, input.customerId)) return undefined
  const certificate = Boolean(input.certificatePem && input.privateKeyPem)
  const row = {
    id: crypto.randomUUID(),
    kind: certificate ? 'certificate' : 'client_secret',
    createdAt: new Date().toISOString(),
  }
  db.prepare(
    `INSERT INTO connections (id, customer_id, label, kind, tenant_id, client_id, client_secret, certificate_pem, private_key_pem, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    input.customerId,
    input.label,
    row.kind,
    input.tenantId,
    input.clientId,
    certificate ? null : seal(input.clientSecret),
    seal(input.certificatePem),
    seal(input.privateKeyPem),
    row.createdAt,
  )
  return { id: row.id, label: input.label, kind: row.kind }
}

export function ensureLoginConnection(
  db: DatabaseSync,
  ownerSub: string,
  input: { customerId: string; tenantId: string; clientId: string; label: string },
) {
  const existing = listConnections(db, ownerSub, input.customerId).find((item) => item.clientId === input.clientId)
  if (existing) return existing.id
  if (!customerOwned(db, ownerSub, input.customerId)) return undefined
  const id = crypto.randomUUID()
  db.prepare(
    `INSERT INTO connections (id, customer_id, label, kind, tenant_id, client_id, client_secret, created_at)
     VALUES (?, ?, ?, 'admin', ?, ?, NULL, ?)`,
  ).run(id, input.customerId, input.label || 'Tenant', input.tenantId, input.clientId, new Date().toISOString())
  return id
}

export function saveAdminToken(db: DatabaseSync, connectionId: string, accessToken: string) {
  db.prepare(`UPDATE connections SET access_token = ?, kind = CASE WHEN kind = 'fixture' THEN kind ELSE 'admin' END WHERE id = ?`).run(seal(accessToken), connectionId)
}

export function saveProvisionedApp(db: DatabaseSync, connectionId: string, clientId: string, clientSecret: string, accessToken: string) {
  db.prepare(
    `UPDATE connections SET client_id = ?, client_secret = ?, access_token = ?, kind = 'client_secret' WHERE id = ?`,
  ).run(clientId, seal(clientSecret), seal(accessToken), connectionId)
}

export function insertScan(db: DatabaseSync, connectionId: string): ScanRow {
  const row: ScanRow = {
    id: crypto.randomUUID(),
    connectionId,
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    summaryJson: '{}',
    error: null,
  }
  db.prepare(
    `INSERT INTO scans (id, connection_id, status, started_at, finished_at, summary_json, error)
     VALUES (?, ?, ?, ?, NULL, '{}', NULL)`,
  ).run(row.id, row.connectionId, row.status, row.startedAt)
  return row
}

export function finishScan(
  db: DatabaseSync,
  scanId: string,
  summary: unknown,
  findings: Finding[],
  coverage: CoverageEntry[],
) {
  const finishedAt = new Date().toISOString()
  const payload = { ...(summary as object), coverage }
  db.prepare(`UPDATE scans SET status = 'done', finished_at = ?, summary_json = ? WHERE id = ?`).run(
    finishedAt,
    seal(JSON.stringify(payload)),
    scanId,
  )
  const insert = db.prepare(
    `INSERT INTO findings (scan_id, finding_id, pack, workload, severity, status, title, detail, evidence_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const finding of findings) {
    insert.run(
      scanId,
      finding.id,
      finding.pack,
      finding.workload,
      finding.severity,
      finding.status,
      finding.title,
      seal(finding.detail),
      finding.evidence === undefined ? null : seal(JSON.stringify(finding.evidence)),
    )
  }
}

export function failScan(db: DatabaseSync, scanId: string, error: string) {
  db.prepare(`UPDATE scans SET status = 'error', finished_at = ?, error = ? WHERE id = ?`).run(
    new Date().toISOString(),
    seal(error),
    scanId,
  )
}

export function getScan(db: DatabaseSync, id: string, ownerSub: string) {
  const row = db.prepare(
    `SELECT scans.id AS id, scans.connection_id AS connectionId, scans.status AS status,
            scans.started_at AS startedAt, scans.finished_at AS finishedAt,
            scans.summary_json AS summaryJson, scans.error AS error
     FROM scans
     JOIN connections ON connections.id = scans.connection_id
     JOIN customers ON customers.id = connections.customer_id
     WHERE scans.id = ? AND customers.owner_sub = ?`,
  ).get(id, ownerSub) as ScanRow | undefined
  if (!row) return undefined
  return { ...row, error: open(row.error), summary: JSON.parse(open(row.summaryJson) || '{}') }
}

export function listScans(db: DatabaseSync, ownerSub: string, connectionId: string) {
  if (!getConnection(db, connectionId, ownerSub)) return []
  const rows = db.prepare(
    `SELECT id, connection_id AS connectionId, status, started_at AS startedAt, finished_at AS finishedAt,
            summary_json AS summaryJson, error
     FROM scans WHERE connection_id = ? ORDER BY started_at DESC`,
  ).all(connectionId) as ScanRow[]
  return rows.map((row) => ({ ...row, summary: JSON.parse(open(row.summaryJson) || '{}') }))
}

export function listFindings(db: DatabaseSync, ownerSub: string, scanId: string): Finding[] {
  if (!getScan(db, scanId, ownerSub)) return []
  const rows = db.prepare(
    `SELECT finding_id AS id, pack, workload, severity, status, title, detail, evidence_json AS evidenceJson
     FROM findings WHERE scan_id = ? ORDER BY status, title`,
  ).all(scanId) as (Finding & { evidenceJson: string | null })[]
  return rows.map((row) => ({
    id: row.id,
    pack: row.pack,
    workload: row.workload,
    severity: row.severity,
    status: row.status,
    title: row.title,
    detail: open(row.detail) || '',
    evidence: row.evidenceJson ? JSON.parse(open(row.evidenceJson) || 'null') : undefined,
  }))
}
