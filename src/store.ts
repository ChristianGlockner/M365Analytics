import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { CoverageEntry, Finding } from './types.ts'

export type Customer = { id: string; name: string; createdAt: string }
export type Connection = {
  id: string
  customerId: string
  label: string
  kind: 'fixture' | 'client_secret'
  tenantId: string | null
  clientId: string | null
  clientSecret: string | null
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
      created_at TEXT NOT NULL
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
  return db
}

export function seedFixture(db: DatabaseSync) {
  const existing = db.prepare(`SELECT id FROM connections WHERE kind = 'fixture'`).get()
  if (existing) return
  const now = new Date().toISOString()
  const customerId = crypto.randomUUID()
  const connectionId = crypto.randomUUID()
  db.prepare(`INSERT INTO customers (id, name, created_at) VALUES (?, ?, ?)`).run(customerId, 'Beispieltenant', now)
  db.prepare(
    `INSERT INTO connections (id, customer_id, label, kind, tenant_id, client_id, client_secret, created_at)
     VALUES (?, ?, ?, 'fixture', NULL, NULL, NULL, ?)`,
  ).run(connectionId, customerId, 'Fixture', now)
}

export function listCustomers(db: DatabaseSync): Customer[] {
  return db.prepare(`SELECT id, name, created_at AS createdAt FROM customers ORDER BY name`).all() as Customer[]
}

export function insertCustomer(db: DatabaseSync, name: string): Customer {
  const customer = { id: crypto.randomUUID(), name, createdAt: new Date().toISOString() }
  db.prepare(`INSERT INTO customers (id, name, created_at) VALUES (?, ?, ?)`).run(customer.id, customer.name, customer.createdAt)
  return customer
}

export function getConnection(db: DatabaseSync, id: string): Connection | undefined {
  return db.prepare(
    `SELECT id, customer_id AS customerId, label, kind, tenant_id AS tenantId, client_id AS clientId,
            client_secret AS clientSecret, created_at AS createdAt
     FROM connections WHERE id = ?`,
  ).get(id) as Connection | undefined
}

export function listConnections(db: DatabaseSync, customerId?: string) {
  const sql = `SELECT id, customer_id AS customerId, label, kind, tenant_id AS tenantId, client_id AS clientId, created_at AS createdAt
               FROM connections ${customerId ? 'WHERE customer_id = ?' : ''} ORDER BY label`
  const rows = (customerId ? db.prepare(sql).all(customerId) : db.prepare(sql).all()) as Omit<Connection, 'clientSecret'>[]
  return rows
}

export function insertConnection(
  db: DatabaseSync,
  input: { customerId: string; label: string; tenantId: string; clientId: string; clientSecret: string },
): Omit<Connection, 'clientSecret'> {
  const row = {
    id: crypto.randomUUID(),
    customerId: input.customerId,
    label: input.label,
    kind: 'client_secret' as const,
    tenantId: input.tenantId,
    clientId: input.clientId,
    createdAt: new Date().toISOString(),
  }
  db.prepare(
    `INSERT INTO connections (id, customer_id, label, kind, tenant_id, client_id, client_secret, created_at)
     VALUES (?, ?, ?, 'client_secret', ?, ?, ?, ?)`,
  ).run(row.id, row.customerId, row.label, row.tenantId, row.clientId, input.clientSecret, row.createdAt)
  return row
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
    JSON.stringify(payload),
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
      finding.detail,
      finding.evidence === undefined ? null : JSON.stringify(finding.evidence),
    )
  }
}

export function failScan(db: DatabaseSync, scanId: string, error: string) {
  db.prepare(`UPDATE scans SET status = 'error', finished_at = ?, error = ? WHERE id = ?`).run(
    new Date().toISOString(),
    error,
    scanId,
  )
}

export function getScan(db: DatabaseSync, id: string) {
  const row = db.prepare(
    `SELECT id, connection_id AS connectionId, status, started_at AS startedAt, finished_at AS finishedAt,
            summary_json AS summaryJson, error
     FROM scans WHERE id = ?`,
  ).get(id) as ScanRow | undefined
  if (!row) return undefined
  return { ...row, summary: JSON.parse(row.summaryJson || '{}') }
}

export function listScans(db: DatabaseSync, connectionId: string) {
  const rows = db.prepare(
    `SELECT id, connection_id AS connectionId, status, started_at AS startedAt, finished_at AS finishedAt,
            summary_json AS summaryJson, error
     FROM scans WHERE connection_id = ? ORDER BY started_at DESC`,
  ).all(connectionId) as ScanRow[]
  return rows.map((row) => ({ ...row, summary: JSON.parse(row.summaryJson || '{}') }))
}

export function listFindings(db: DatabaseSync, scanId: string): Finding[] {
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
    detail: row.detail,
    evidence: row.evidenceJson ? JSON.parse(row.evidenceJson) : undefined,
  }))
}
