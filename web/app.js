const state = {
  customers: [],
  connections: [],
  selectedCustomer: null,
  catalog: null,
  baselines: null,
  scan: null,
  findings: [],
  scans: [],
  tab: 'findings',
  filter: 'all',
  compare: null,
}

const customersEl = document.querySelector('#customers')
const connectionEl = document.querySelector('#connection')
const summaryEl = document.querySelector('#summary')
const panelEl = document.querySelector('#panel')
const compareButton = document.querySelector('#compare')

async function getJson(path, options) {
  const response = await fetch(path, options)
  const body = await response.json()
  if (!response.ok) throw new Error(body.error || response.statusText)
  return body
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
}

async function loadCustomers() {
  state.customers = await getJson('/api/customers')
  if (!state.selectedCustomer && state.customers[0]) state.selectedCustomer = state.customers[0].id
  customersEl.innerHTML = state.customers.map((customer) =>
    `<li><button type="button" class="ghost" data-customer="${customer.id}">${escapeHtml(customer.name)}</button></li>`).join('')
  await loadConnections()
}

async function loadConnections() {
  const lists = await Promise.all(state.customers.map(async (customer) => {
    const rows = await getJson(`/api/customers/${customer.id}/connections`)
    return rows.map((row) => ({ ...row, customerName: customer.name }))
  }))
  state.connections = lists.flat()
  const current = connectionEl.value
  connectionEl.innerHTML = state.connections.map((connection) =>
    `<option value="${connection.id}">${escapeHtml(connection.customerName)} · ${escapeHtml(connection.label)} (${connection.kind === 'fixture' ? 'Fixture' : 'App-Registrierung'})</option>`).join('')
  if ([...connectionEl.options].some((option) => option.value === current)) connectionEl.value = current
  await loadScans()
}

async function loadScans() {
  const id = connectionEl.value
  state.scans = id ? await getJson(`/api/connections/${id}/scans`) : []
  compareButton.disabled = state.scans.length < 2
  if (state.scans[0]) await openScan(state.scans[0].id)
  else {
    state.scan = null
    state.findings = []
    state.compare = null
    render()
  }
}

async function openScan(id) {
  state.scan = await getJson(`/api/scans/${id}`)
  state.findings = await getJson(`/api/scans/${id}/findings`)
  state.compare = null
  render()
}

function render() {
  const summary = state.scan?.summary
  summaryEl.innerHTML = summary
    ? `<div class="metrics">
        <div class="metric"><strong>${summary.score ?? 0}%</strong>bestanden</div>
        <div class="metric"><strong>${summary.fail ?? 0}</strong>Abweichungen</div>
        <div class="metric"><strong>${summary.error ?? 0}</strong>Platzhalter</div>
        <div class="metric"><strong>${summary.pass ?? 0}</strong>treffend</div>
      </div>
      <p class="hint">${escapeHtml(summary.organizationName || '')} · ${escapeHtml(state.scan.status)}${state.scan.error ? ` · ${escapeHtml(state.scan.error)}` : ''}</p>`
    : '<p class="empty">Noch kein Lauf.</p>'
  if (state.compare) {
    summaryEl.insertAdjacentHTML('beforeend', `<p class="hint">Vergleich: ${state.compare.opened.length} neu offen, ${state.compare.closed.length} geschlossen.</p>`)
  }
  if (state.tab === 'findings') renderFindings()
  if (state.tab === 'coverage') renderCoverage()
  if (state.tab === 'baseline') renderBaseline()
  if (state.tab === 'access') renderAccess()
}

function renderFindings() {
  const rows = state.findings.filter((finding) => state.filter === 'all' || finding.status === state.filter)
  panelEl.innerHTML = `
    <div class="filter">
      ${['all', 'fail', 'error', 'pass', 'info'].map((status) => `<button type="button" class="ghost" data-filter="${status}">${status === 'all' ? 'alle' : status}</button>`).join(' ')}
    </div>
    ${rows.length ? `<table><thead><tr><th>Status</th><th>Befund</th><th>Paket</th></tr></thead><tbody>
      ${rows.map((finding) => `<tr><td class="status ${finding.status}">${finding.status}</td><td><strong>${escapeHtml(finding.title)}</strong><div class="hint">${escapeHtml(finding.detail)}</div></td><td>${escapeHtml(finding.pack)}</td></tr>`).join('')}
    </tbody></table>` : '<p class="empty">Keine Befunde in dieser Ansicht.</p>'}`
}

function renderCoverage() {
  const coverage = state.scan?.summary?.coverage || []
  panelEl.innerHTML = coverage.length
    ? `<table><thead><tr><th>Workload</th><th>Fläche</th><th>Status</th></tr></thead><tbody>
        ${coverage.map((entry) => `<tr><td>${escapeHtml(entry.workload)}</td><td>${escapeHtml(entry.title)}</td><td class="status">${escapeHtml(entry.status)}</td></tr>`).join('')}
      </tbody></table>`
    : '<p class="empty">Abdeckung erscheint nach dem ersten Lauf.</p>'
}

function renderBaseline() {
  const files = state.baselines?.files || []
  panelEl.innerHTML = files.map((file) => `
    <h2>${escapeHtml(file.displayName)}</h2>
    <p class="hint">${escapeHtml(file.description || '')}</p>
    <ul>${file.rules.map((rule) => `<li><code>${escapeHtml(rule.id)}</code> ${escapeHtml(rule.displayName)}</li>`).join('')}</ul>
  `).join('') || '<p class="empty">Keine Baseline geladen.</p>'
}

function renderAccess() {
  const workloads = (state.catalog?.workloads || [])
  panelEl.innerHTML = `<table><thead><tr><th>Workload</th><th>API</th><th>Status</th><th>Application Permissions</th></tr></thead><tbody>
    ${workloads.map((workload) => `<tr><td>${escapeHtml(workload.service)} · ${escapeHtml(workload.workload)}</td><td>${escapeHtml(workload.api)}</td><td>${escapeHtml(workload.status)}</td><td>${escapeHtml(workload.permissions.join(', ') || '—')}</td></tr>`).join('')}
  </tbody></table>
  <p class="hint">Verzeichnisrolle: ${(state.catalog?.directoryRoles || []).map((role) => escapeHtml(role.name)).join(', ')}. Bootstrap vergibt nur Leserechte.</p>`
}

document.querySelector('#customer-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.currentTarget
  const data = new FormData(form)
  try {
    const created = await getJson('/api/customers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: data.get('name') }) })
    form.reset()
    state.selectedCustomer = created.id
    await loadCustomers()
  } catch (error) {
    summaryEl.innerHTML = `<p class="status fail">${escapeHtml(error.message)}</p>`
  }
})

customersEl.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-customer]')
  if (!button) return
  state.selectedCustomer = button.dataset.customer
  document.querySelector('#connection-form').scrollIntoView({ block: 'nearest' })
})

document.querySelector('#connection-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  if (!state.selectedCustomer) return
  const form = event.currentTarget
  const data = new FormData(form)
  try {
    const created = await getJson(`/api/customers/${state.selectedCustomer}/connections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(data.entries())),
    })
    form.reset()
    await loadConnections()
    connectionEl.value = created.id
    await loadScans()
  } catch (error) {
    summaryEl.innerHTML = `<p class="status fail">${escapeHtml(error.message)}</p>`
  }
})

connectionEl.addEventListener('change', () => loadScans())

document.querySelector('#scan').addEventListener('click', async () => {
  const id = connectionEl.value
  if (!id) return
  document.querySelector('#scan').disabled = true
  try {
    const scan = await getJson(`/api/connections/${id}/scans`, { method: 'POST' })
    await loadScans()
    await openScan(scan.id)
  } catch (error) {
    summaryEl.innerHTML = `<p class="status fail">${escapeHtml(error.message)}</p>`
  } finally {
    document.querySelector('#scan').disabled = false
  }
})

compareButton.addEventListener('click', async () => {
  if (state.scans.length < 2) return
  state.compare = await getJson(`/api/scans/${state.scans[1].id}/compare/${state.scans[0].id}`)
  render()
})

document.querySelector('.tabs').addEventListener('click', (event) => {
  const button = event.target.closest('[data-tab]')
  if (!button) return
  state.tab = button.dataset.tab
  document.querySelectorAll('.tabs button').forEach((item) => item.classList.toggle('active', item === button))
  render()
})

panelEl.addEventListener('click', (event) => {
  const button = event.target.closest('[data-filter]')
  if (!button) return
  state.filter = button.dataset.filter
  renderFindings()
})

const [catalog, baselines] = await Promise.all([
  getJson('/api/catalog/permissions'),
  getJson('/api/baselines/conditional-access'),
])
state.catalog = catalog
state.baselines = baselines
await loadCustomers()
