const titles = {
  home: ['Admin-Portal', 'Alle Microsoft-365-Portale in einer Oberfläche.'],
  cis: ['CIS Microsoft 365 Foundations', 'Nur gelesene Kontrollen zählen. Offene Flächen bleiben offen.'],
  personal: ['Persönliche CA-Baseline', 'Vergleich mit der JSON aus CA_Policies. Eine Fläche unter Entra, nicht das Portal.'],
  settings: ['App Registration', 'Leserechte für die Portale, eine App pro Tenant.'],
}

const shortName = {
  m365: 'M365 Admin',
  entra: 'Entra',
  exchange: 'Exchange',
  sharepoint: 'SharePoint',
  teams: 'Teams',
  intune: 'Intune',
  purview: 'Purview',
  defender: 'Defender',
  powerplatform: 'Power Platform',
  m365apps: 'M365 Apps',
  azure: 'Azure',
}

const state = {
  portals: [],
  catalog: null,
  findings: [],
  coverage: [],
  inventory: {},
  filter: 'fail',
  scanned: false,
  portalId: null,
  bladeId: null,
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
}

async function getJson(path, options) {
  const response = await fetch(path, options)
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || response.statusText)
  return body
}

function bladesOf(portal) {
  return portal.areas.flatMap((area) => area.blades)
}

function coverageOf(resourceId) {
  return state.coverage.find((entry) => entry.id === resourceId)
}

function statusOf(resourceId) {
  if (!state.scanned) return { label: 'noch nicht geprüft', kind: 'offen' }
  const entry = coverageOf(resourceId)
  if (!entry || entry.status === 'noch kein Collector') return { label: 'Collector fehlt', kind: 'offen' }
  if (entry.status === 'gelesen') return { label: 'gelesen', kind: 'gelesen' }
  if (entry.status === 'leer') return { label: 'leer', kind: 'offen' }
  if (entry.status === 'verweigert') return { label: 'verweigert', kind: 'verweigert' }
  return { label: entry.status, kind: 'fail' }
}

function portalReadCount(portal) {
  const blades = bladesOf(portal)
  const read = blades.filter((blade) => statusOf(blade.resourceId).kind === 'gelesen').length
  return { read, total: blades.length }
}

function show(page) {
  for (const section of document.querySelectorAll('.page')) section.classList.toggle('active', section.id === `page-${page}`)
  for (const button of document.querySelectorAll('.navitem[data-page], .navitem[data-portal]')) {
    const on = button.dataset.page === page || (page === 'portal' && button.dataset.portal === state.portalId)
    button.classList.toggle('active', on)
  }
  const [title, hint] = titles[page] || titles.home
  if (page !== 'portal') {
    document.querySelector('#pageTitle').textContent = title
    document.querySelector('#pageHint').textContent = hint
    document.querySelector('#modbar').hidden = true
  }
}

function renderNav() {
  document.querySelector('#portalNav').innerHTML = state.portals.map((portal) =>
    `<button class="navitem" type="button" data-portal="${portal.id}"><span>${escapeHtml(shortName[portal.id] || portal.name)}</span></button>`).join('')
}

function renderHome() {
  const blades = state.portals.flatMap(bladesOf)
  const read = blades.filter((blade) => statusOf(blade.resourceId).kind === 'gelesen').length
  const open = state.scanned ? blades.length - read : blades.length
  document.querySelector('#homeStats').innerHTML = `
    <div class="stat"><b>${state.portals.length}</b><span>Portale</span></div>
    <div class="stat"><b>${state.scanned ? read : '—'}</b><span>Flächen gelesen</span></div>
    <div class="stat"><b>${state.scanned ? open : '—'}</b><span>ohne Collector</span></div>`
  document.querySelector('#portalCards').innerHTML = state.portals.map((portal) => {
    const counts = portalReadCount(portal)
    return `<button class="feature" type="button" data-portal="${portal.id}"><strong>${escapeHtml(portal.name)}</strong><span>${escapeHtml(portal.host)}</span><span>${state.scanned ? `${counts.read} von ${counts.total} Flächen gelesen` : `${counts.total} Flächen`}</span></button>`
  }).join('')
}

function renderPortal() {
  const portal = state.portals.find((item) => item.id === state.portalId)
  if (!portal) return
  document.querySelector('#pageTitle').textContent = portal.name
  document.querySelector('#pageHint').textContent = portal.host
  document.querySelector('#portalNote').textContent = portal.note || ''
  document.querySelector('#modbar').hidden = false
  document.querySelector('#modbar').innerHTML = portal.areas.map((area) => `
    <div class="pulldown">
      <button class="pullhead" type="button">${escapeHtml(area.name)}</button>
      <div class="pullmenu">
        ${area.blades.map((blade) => `<button class="navitem" type="button" data-blade="${blade.id}">${escapeHtml(blade.name)}</button>`).join('')}
      </div>
    </div>`).join('')
  const selected = state.bladeId
  document.querySelector('#portalBody').innerHTML = portal.areas.map((area) => `
    <div class="panel">
      <h2>${escapeHtml(area.name)}</h2>
      <table><thead><tr><th>Fläche</th><th>Stand</th><th>Gelesen</th></tr></thead><tbody>
        ${area.blades.map((blade) => {
          const status = statusOf(blade.resourceId)
          const note = state.inventory[blade.resourceId] || {}
          const text = [note.count != null ? String(note.count) : '', note.detail || ''].filter(Boolean).join(' · ')
          return `<tr id="blade-${blade.id}"><td><strong>${escapeHtml(blade.name)}</strong></td><td class="status ${status.kind}">${escapeHtml(status.label)}</td><td>${escapeHtml(text || '—')}</td></tr>`
        }).join('')}
      </tbody></table>
    </div>`).join('')
  if (selected) document.querySelector(`#blade-${CSS.escape(selected)}`)?.scrollIntoView({ block: 'center' })
}

function scoreOf(rows) {
  const pass = rows.filter((row) => row.status === 'pass').length
  const fail = rows.filter((row) => row.status === 'fail').length
  const decided = pass + fail
  return { pass, fail, score: decided === 0 ? 0 : Math.round((pass / decided) * 100) }
}

function renderStandards() {
  const cis = state.findings.filter((finding) => finding.pack === 'cis-m365')
  const checks = cis.filter((finding) => finding.status !== 'info')
  const open = cis.filter((finding) => finding.status === 'info')
  const summary = scoreOf(checks)
  document.querySelector('#cis-summary').innerHTML = checks.length
    ? `<p><strong>${summary.score}%</strong> der geprüften Entra-Kontrollen · ${open.length} Abschnitte ohne Collector</p>`
    : '<p>Noch kein Lauf.</p>'
  const table = (items) => items.length ? `<table><thead><tr><th>Status</th><th>Kontrolle</th><th>Bereich</th></tr></thead><tbody>
    ${items.map((finding) => `<tr><td class="status ${finding.status}">${finding.status === 'info' ? 'offen' : finding.status}</td><td><strong>${escapeHtml(finding.title)}</strong><div class="hint">${escapeHtml(finding.detail)}</div></td><td>${escapeHtml(finding.workload)}</td></tr>`).join('')}
  </tbody></table>` : ''
  document.querySelector('#cis-body').innerHTML = table(checks) + table(open)

  const personal = state.findings.filter((finding) => finding.pack !== 'cis-m365')
  const visible = personal.filter((finding) => state.filter === 'all' || finding.status === state.filter)
  const personalScore = scoreOf(personal)
  document.querySelector('#personal-summary').innerHTML = personal.length
    ? `<p><strong>${personalScore.score}%</strong> der Baseline-Regeln · ${personalScore.fail} Abweichungen</p>`
    : '<p>Noch kein Lauf.</p>'
  document.querySelector('#personal-body').innerHTML = visible.length
    ? `<table><thead><tr><th>Status</th><th>Befund</th><th>Paket</th></tr></thead><tbody>
        ${visible.map((finding) => `<tr><td class="status ${finding.status}">${finding.status}</td><td><strong>${escapeHtml(finding.title)}</strong><div class="hint">${escapeHtml(finding.detail)}</div></td><td>${escapeHtml(finding.pack)}</td></tr>`).join('')}
      </tbody></table>`
    : '<p class="hint">Keine Einträge in dieser Ansicht.</p>'
}

function renderCatalog() {
  const workloads = state.catalog?.workloads || []
  document.querySelector('#app-name').textContent = state.catalog?.appDisplayName || 'M365-Analytics'
  document.querySelector('#catalog').innerHTML = `<table><thead><tr><th>Service</th><th>Workload</th><th>Status</th><th>Zweck</th><th>Rechte</th></tr></thead><tbody>
    ${workloads.map((row) => `<tr><td>${escapeHtml(row.service)}</td><td>${escapeHtml(row.workload)}</td><td>${escapeHtml(row.status)}</td><td>${escapeHtml(row.purpose)}</td><td>${escapeHtml((row.permissions || []).join(', ') || '—')}</td></tr>`).join('')}
  </tbody></table>`
}

function openPortal(id, bladeId) {
  state.portalId = id
  state.bladeId = bladeId || null
  show('portal')
  renderPortal()
}

document.body.addEventListener('click', (event) => {
  const head = event.target.closest('.navhead')
  if (head) {
    head.parentElement.classList.toggle('open')
    return
  }
  const portal = event.target.closest('[data-portal]')
  if (portal) {
    openPortal(portal.dataset.portal)
    return
  }
  const blade = event.target.closest('[data-blade]')
  if (blade) {
    state.bladeId = blade.dataset.blade
    renderPortal()
    return
  }
  const page = event.target.closest('[data-page]')
  if (page) show(page.dataset.page)
})

document.querySelector('.filters').addEventListener('click', (event) => {
  const button = event.target.closest('[data-filter]')
  if (!button) return
  state.filter = button.dataset.filter
  renderStandards()
})

async function openScan(id) {
  const scan = await getJson(`/api/scans/${id}`)
  state.scanned = true
  state.findings = await getJson(`/api/scans/${id}/findings`)
  state.coverage = scan.summary?.coverage || []
  state.inventory = scan.summary?.inventory || {}
  renderHome()
  renderStandards()
  if (state.portalId) renderPortal()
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
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Prüfung fehlgeschlagen.'
  }
})

state.portals = await getJson('/api/catalog/portals')
state.catalog = await getJson('/api/catalog/permissions')
renderNav()
renderHome()
renderCatalog()
await loadConnections()
show('home')
