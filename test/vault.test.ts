import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'm365-vault-'))
process.env.ANALYTICS_KEY = Buffer.alloc(32, 7).toString('base64')

const { encrypt, decrypt, isEncrypted } = await import('../src/vault.ts')
const { openStore, insertCustomer, insertConnection, getConnection, finishScan, insertScan, listFindings } = await import('../src/store.ts')

test('secrets and collected rows are stored with AES-256-GCM', () => {
  const sealed = encrypt('client-secret-value')
  assert.equal(isEncrypted(sealed), true)
  assert.equal(sealed.includes('client-secret-value'), false)
  assert.equal(decrypt(sealed), 'client-secret-value')
  const db = openStore(join(process.env.DATA_DIR || '', 'analytics.db'))
  const customer = insertCustomer(db, 'local', 'Kunde')
  const created = insertConnection(db, 'local', {
    customerId: customer.id,
    label: 'Tenant',
    tenantId: '11111111-1111-4111-8111-111111111111',
    clientId: '22222222-2222-4222-8222-222222222222',
    clientSecret: 'client-secret-value',
  })
  const raw = db.prepare(`SELECT client_secret AS secret FROM connections WHERE id = ?`).get(created?.id) as { secret: string }
  assert.equal(isEncrypted(raw.secret), true)
  assert.equal(raw.secret.includes('client-secret-value'), false)
  assert.equal(getConnection(db, created?.id || '', 'local')?.clientSecret, 'client-secret-value')
  const scan = insertScan(db, created?.id || '')
  finishScan(db, scan.id, { organizationName: 'Geheim' }, [{
    id: 'f1', pack: 'p', workload: 'Entra', severity: 'info', status: 'info', title: 'Hinweis', detail: 'Anna Berger',
  }], [])
  const stored = db.prepare(`SELECT summary_json AS summary, detail FROM scans JOIN findings ON findings.scan_id = scans.id`).get() as { summary: string; detail: string }
  assert.equal(isEncrypted(stored.summary), true)
  assert.equal(stored.summary.includes('Geheim'), false)
  assert.equal(stored.detail.includes('Anna Berger'), false)
  assert.equal(listFindings(db, 'local', scan.id)[0]?.detail, 'Anna Berger')
  const title = db.prepare(`SELECT title FROM findings WHERE scan_id = ?`).get(scan.id) as { title: string }
  assert.equal(isEncrypted(title.title), true)
  assert.equal(title.title.includes('Hinweis'), false)
  const archived = db.prepare(`SELECT payload_json AS payload FROM archive`).get() as { payload: string }
  assert.equal(isEncrypted(archived.payload), true)
  assert.equal(archived.payload.includes('Geheim'), false)
  const audit = db.prepare(`SELECT detail_json AS detail FROM audit_log WHERE action = 'Prüfung abgeschlossen'`).get() as { detail: string }
  assert.equal(isEncrypted(audit.detail), true)
})

test('a second snapshot records encrypted field changes', async () => {
  const { diffSnapshots } = await import('../src/journal.ts')
  const changes = diffSnapshots(
    { inventory: { 'entra.users': { rows: [{ id: 'u1', name: 'Anna', department: 'IT' }] } } },
    { inventory: { 'entra.users': { rows: [{ id: 'u1', name: 'Anna', department: 'Vertrieb' }, { id: 'u2', name: 'Ben' }] } } },
  )
  assert.equal(changes.some((row) => row.kind === 'geändert' && row.field === 'department' && row.after === 'Vertrieb'), true)
  assert.equal(changes.some((row) => row.kind === 'neu' && row.recordKey === 'u2'), true)
})
