import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { compareFindingSets } from '../src/evaluate.ts'
import type { Finding } from '../src/types.ts'

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'm365-analytics-'))

const { start } = await import('../src/server.ts')

const server = await start(0)
const address = server.address()
const port = typeof address === 'object' && address ? address.port : 0
const base = `http://127.0.0.1:${port}`

async function api(path: string, init?: RequestInit) {
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers || {}) },
  })
  const body = await response.json()
  return { status: response.status, body }
}

test('fixture scan is reachable from the API and the secret is not returned', async () => {
  const customers = await api('/api/customers')
  assert.equal(customers.status, 200)
  const customer = customers.body[0]
  const connections = await api(`/api/customers/${customer.id}/connections`)
  const fixture = connections.body.find((item: { kind: string }) => item.kind === 'fixture')
  assert.equal(fixture.clientSecret, undefined)
  const scan = await api(`/api/connections/${fixture.id}/scans`, { method: 'POST' })
  assert.equal(scan.status, 201)
  assert.equal(scan.body.status, 'done')
  assert.equal(scan.body.summary.organizationName, 'Beispieltenant')
  const users = scan.body.summary.inventory['entra.users']
  assert.equal(users.rows[0].name, 'Anna Berger')
  assert.equal(users.rows[0].licenses, 'Microsoft 365 E5')
  assert.equal(users.rows[0].department, 'IT')
  assert.match(users.rows[0].memberOf, /Break-glass/)
  const card = await api(`/api/connections/${fixture.id}/records/entra.users/${users.rows[0].id}`)
  assert.equal(card.status, 200)
  assert.equal(card.body.sections.some((section: { title: string; rows?: { source?: string }[] }) => section.title === 'Lizenzen' && section.rows?.[0]?.source?.includes('Gruppe')), true)
  assert.equal(card.body.sections.some((section: { title: string; rows?: { portal?: string }[] }) => section.title === 'Rollen' && section.rows?.some((row) => row.portal === 'Azure')), true)
  assert.ok(scan.body.summary.inventory['admin.licenses'].rows.length >= 3)
  assert.ok(scan.body.summary.fail >= 2)
  const findings = await api(`/api/scans/${scan.body.id}/findings`)
  assert.ok(findings.body.some((finding: Finding) => finding.id === 'ca.rule:ca002' && finding.status === 'fail'))
  const archive = await api(`/api/connections/${fixture.id}/archive`)
  assert.equal(archive.status, 200)
  assert.ok(archive.body.length >= 1)
  const stored = await api(`/api/archive/${archive.body[0].id}`)
  assert.equal(stored.body.intact, true)
  assert.equal(stored.body.payload.summary.organizationName, 'Beispieltenant')
  const audit = await api('/api/audit')
  assert.ok(audit.body.some((row: { action: string }) => row.action === 'Prüfung abgeschlossen'))
  const changes = await api(`/api/connections/${fixture.id}/changes`)
  assert.equal(changes.status, 200)
  const page = await fetch(`${base}/`)
  const html = await page.text()
  assert.match(html, /M365 Analytics/)
  const traversal = await fetch(`${base}/etc/passwd`)
  assert.equal(traversal.status, 404)
  const body = await traversal.text()
  assert.equal(body.includes('root:'), false)
  const encoded = await fetch(`${base}/%2e%2e/package.json`)
  assert.equal(encoded.status, 404)
  const rejected = await api(`/api/customers/${customer.id}/connections`, {
    method: 'POST',
    body: JSON.stringify({ label: 'x', tenantId: 'nope', clientId: 'nope', clientSecret: 's' }),
  })
  assert.equal(rejected.status, 400)
})

test('admin login uses an authorization code and standards stay editable', async () => {
  const settings = await api('/api/settings')
  assert.equal(settings.status, 200)
  assert.ok(settings.body.standards.some((item: { id: string }) => item.id === 'cis'))
  const customers = await api('/api/customers')
  const start = await fetch(`${base}/api/auth/start?tenantId=11111111-1111-1111-1111-111111111111&clientId=22222222-2222-2222-2222-222222222222&customerId=${customers.body[0].id}`, { redirect: 'manual' })
  assert.equal(start.status, 302)
  const location = start.headers.get('location') || ''
  assert.match(location, /response_type=code/)
  assert.equal(/device/i.test(location), false)
  const page = await fetch(`${base}/`)
  const html = await page.text()
  assert.match(html, /ic-globe/)
  assert.match(html, /themeBtn/)
})

test('two scans compare opened and closed findings', () => {
  const older: Finding[] = [
    { id: 'a', pack: 'p', workload: 'Entra', severity: 'high', status: 'fail', title: 'alt', detail: '' },
    { id: 'b', pack: 'p', workload: 'Entra', severity: 'high', status: 'fail', title: 'bleibt', detail: '' },
  ]
  const newer: Finding[] = [
    { id: 'b', pack: 'p', workload: 'Entra', severity: 'high', status: 'pass', title: 'bleibt', detail: '' },
    { id: 'c', pack: 'p', workload: 'Entra', severity: 'high', status: 'fail', title: 'neu', detail: '' },
  ]
  const diff = compareFindingSets(older, newer)
  assert.deepEqual(diff.opened.map((finding) => finding.id), ['c'])
  assert.deepEqual(diff.closed.map((finding) => finding.id).sort(), ['a', 'b'])
})

test.after(() => {
  server.close()
})
