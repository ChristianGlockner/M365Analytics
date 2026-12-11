const pages = [...document.querySelectorAll('.page')]

function show(page) {
  for (const section of pages) section.hidden = section.id !== page
  for (const button of document.querySelectorAll('nav button[data-page]')) {
    button.classList.toggle('active', button.dataset.page === page)
  }
}

document.querySelector('nav').addEventListener('click', (event) => {
  const button = event.target.closest('[data-page]')
  if (!button) return
  show(button.dataset.page)
})

async function getJson(path, options) {
  const response = await fetch(path, options)
  const body = await response.json()
  if (!response.ok) throw new Error(body.error || response.statusText)
  return body
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
}

const state = { connections: [], findings: [], filter: 'fail', catalog: null }

async function loadConnections() {
  const customers = await getJson('/api/customers')
  const lists = await Promise.all(customers.map(async (customer) => {
    const rows = await getJson(`/api/customers/${customer.id}/connections`)
    return rows.map((row) => ({ ...row, customerName: customer.name }))
  }))
  state.connections = lists.flat()
  const select = document.querySelector('#connection')
  select.innerHTML = state.connections.map((connection) =>
    `<option value="${connection.id}">${escapeHtml(connection.customerName)} · ${escapeHtml(connection.label)}</option>`).join('')
  if (state.connections[0]) {
    const scans = await getJson(`/api/connections/${state.connections[0].id}/scans`)
    if (scans[0]) await openScan(scans[0].id)
  }
}

async function openScan(id) {
  const scan = await getJson(`/api/scans/${id}`)
  state.findings = await getJson(`/api/scans/${id}/findings`)
  const summary = scan.summary || {}
  document.querySelector('#summary').innerHTML =
    `<p><strong>${summary.score ?? 0}%</strong> bestanden · ${summary.fail ?? 0} Abweichungen · ${summary.error ?? 0} Platzhalter · ${escapeHtml(summary.organizationName || '')}</p>`
  renderFindings()
}

function renderFindings() {
  const rows = state.findings.filter((finding) => state.filter === 'all' || finding.status === state.filter)
  document.querySelector('#findings').innerHTML = rows.length
    ? `<table><thead><tr><th>Status</th><th>Befund</th><th>Paket</th></tr></thead><tbody>
        ${rows.map((finding) => `<tr><td class="status ${finding.status}">${finding.status}</td><td><strong>${escapeHtml(finding.title)}</strong><div class="hint">${escapeHtml(finding.detail)}</div></td><td>${escapeHtml(finding.pack)}</td></tr>`).join('')}
      </tbody></table>`
    : '<p class="hint">Keine Einträge in dieser Ansicht.</p>'
}

document.querySelector('.filters').addEventListener('click', (event) => {
  const button = event.target.closest('[data-filter]')
  if (!button) return
  state.filter = button.dataset.filter
  renderFindings()
})

document.querySelector('#scan').addEventListener('click', async () => {
  const id = document.querySelector('#connection').value
  if (!id) return
  const scan = await getJson(`/api/connections/${id}/scans`, { method: 'POST' })
  await openScan(scan.id)
})

function renderCatalog() {
  const workloads = state.catalog?.workloads || []
  document.querySelector('#app-name').textContent = state.catalog?.appDisplayName || 'M365-Analytics'
  document.querySelector('#catalog').innerHTML = `<table><thead><tr><th>Service</th><th>Workload</th><th>Status</th><th>Zweck</th><th>Rechte</th></tr></thead><tbody>
    ${workloads.map((row) => `<tr><td>${escapeHtml(row.service)}</td><td>${escapeHtml(row.workload)}</td><td>${escapeHtml(row.status)}</td><td>${escapeHtml(row.purpose)}</td><td>${escapeHtml(row.permissions.join(', ') || '—')}</td></tr>`).join('')}
  </tbody></table>
  <p class="hint">Verzeichnisrolle: ${(state.catalog?.directoryRoles || []).map((role) => escapeHtml(role.name)).join(', ') || '—'}</p>`
}

state.catalog = await getJson('/api/catalog/permissions')
renderCatalog()
await loadConnections()
show('start')
