const titles = {
  start: ['Prüfung gegen Vorgaben', 'Ein Lauf liest den Tenant und hält ihn gegen CIS und die persönliche Baseline.'],
  cis: ['CIS Microsoft 365 Foundations', 'Bestanden zählt nur, was gelesen und entschieden wurde. Offene Abschnitte bleiben nicht abgefragt.'],
  personal: ['Persönliche CA-Baseline', 'Vergleich mit der JSON-Baseline aus CA_Policies.'],
  appreg: ['App-Registrierung', 'Eine App pro Tenant, nur Leserechte.'],
}

const pages = [...document.querySelectorAll('.page')]

function show(page) {
  for (const section of pages) section.hidden = section.id !== page
  for (const button of document.querySelectorAll('[data-page]')) {
    button.classList.toggle('active', button.dataset.page === page && button.classList.contains('navitem'))
  }
  const [title, lead] = titles[page] || titles.start
  document.querySelector('#title').textContent = title
  document.querySelector('#lead').textContent = lead
}

document.body.addEventListener('click', (event) => {
  const button = event.target.closest('[data-page]')
  if (!button || button.disabled) return
  show(button.dataset.page)
})

async function getJson(path, options) {
  const response = await fetch(path, options)
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || response.statusText)
  return body
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
}

function scoreOf(rows) {
  const pass = rows.filter((row) => row.status === 'pass').length
  const fail = rows.filter((row) => row.status === 'fail').length
  const decided = pass + fail
  return { pass, fail, score: decided === 0 ? 0 : Math.round((pass / decided) * 100) }
}

const state = { findings: [], filter: 'fail', catalog: null }

function renderCis() {
  const rows = state.findings.filter((finding) => finding.pack === 'cis-m365')
  const checks = rows.filter((finding) => finding.status !== 'info')
  const open = rows.filter((finding) => finding.status === 'info')
  const summary = scoreOf(checks)
  document.querySelector('#cis-summary').innerHTML = checks.length
    ? `<p><strong>${summary.score}%</strong> der geprüften Kontrollen bestanden · ${summary.fail} Abweichungen · ${open.length} Abschnitte nicht abgefragt</p>`
    : '<p>Noch kein Lauf. Oben eine Verbindung wählen und Prüfen.</p>'
  const table = (items) => items.length
    ? `<table><thead><tr><th>Status</th><th>Kontrolle</th><th>Bereich</th></tr></thead><tbody>
        ${items.map((finding) => `<tr><td class="status ${finding.status}">${finding.status === 'info' ? 'nicht abgefragt' : finding.status}</td><td><strong>${escapeHtml(finding.title)}</strong><div class="hint">${escapeHtml(finding.detail)}</div></td><td>${escapeHtml(finding.workload)}</td></tr>`).join('')}
      </tbody></table>`
    : ''
  document.querySelector('#cis-body').innerHTML = `${table(checks)}${open.length ? '<div class="area">Noch nicht abgefragt</div>' : ''}${table(open)}`
}

function renderPersonal() {
  const rows = state.findings.filter((finding) => finding.pack !== 'cis-m365')
  const visible = rows.filter((finding) => state.filter === 'all' || finding.status === state.filter)
  const summary = scoreOf(rows)
  document.querySelector('#personal-summary').innerHTML = rows.length
    ? `<p><strong>${summary.score}%</strong> der Baseline-Regeln bestanden · ${summary.fail} Abweichungen</p>`
    : '<p>Noch kein Lauf.</p>'
  document.querySelector('#personal-body').innerHTML = visible.length
    ? `<table><thead><tr><th>Status</th><th>Befund</th><th>Paket</th></tr></thead><tbody>
        ${visible.map((finding) => `<tr><td class="status ${finding.status}">${finding.status}</td><td><strong>${escapeHtml(finding.title)}</strong><div class="hint">${escapeHtml(finding.detail)}</div></td><td>${escapeHtml(finding.pack)}</td></tr>`).join('')}
      </tbody></table>`
    : '<p class="hint">Keine Einträge in dieser Ansicht.</p>'
}

function render() {
  renderCis()
  renderPersonal()
}

async function loadConnections() {
  const customers = await getJson('/api/customers')
  const lists = await Promise.all(customers.map(async (customer) => {
    const rows = await getJson(`/api/customers/${customer.id}/connections`)
    return rows.map((row) => ({ ...row, customerName: customer.name }))
  }))
  const select = document.querySelector('#connection')
  select.innerHTML = lists.flat().map((connection) =>
    `<option value="${connection.id}">${escapeHtml(connection.customerName)} · ${escapeHtml(connection.label)}</option>`).join('')
  if (select.value) {
    const scans = await getJson(`/api/connections/${select.value}/scans`)
    if (scans[0]) await openScan(scans[0].id)
  }
}

async function openScan(id) {
  state.findings = await getJson(`/api/scans/${id}/findings`)
  render()
}

document.querySelector('.filters').addEventListener('click', (event) => {
  const button = event.target.closest('[data-filter]')
  if (!button) return
  state.filter = button.dataset.filter
  renderPersonal()
})

document.querySelector('#scan').addEventListener('click', async () => {
  const id = document.querySelector('#connection').value
  const status = document.querySelector('#runstate')
  if (!id) {
    status.textContent = 'Keine Verbindung.'
    return
  }
  status.textContent = 'Läuft …'
  try {
    const scan = await getJson(`/api/connections/${id}/scans`, { method: 'POST' })
    await openScan(scan.id)
    status.textContent = 'Fertig.'
    if (document.querySelector('#start') && !document.querySelector('#start').hidden) show('cis')
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Prüfung fehlgeschlagen.'
  }
})

function renderCatalog() {
  const workloads = state.catalog?.workloads || []
  document.querySelector('#app-name').textContent = state.catalog?.appDisplayName || 'M365-Analytics'
  document.querySelector('#catalog').innerHTML = `<table><thead><tr><th>Service</th><th>Workload</th><th>Status</th><th>Zweck</th><th>Rechte</th></tr></thead><tbody>
    ${workloads.map((row) => `<tr><td>${escapeHtml(row.service)}</td><td>${escapeHtml(row.workload)}</td><td>${escapeHtml(row.status)}</td><td>${escapeHtml(row.purpose)}</td><td>${escapeHtml(row.permissions.join(', ') || '—')}</td></tr>`).join('')}
  </tbody></table>`
}

state.catalog = await getJson('/api/catalog/permissions')
renderCatalog()
await loadConnections()
show('start')
