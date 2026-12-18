import { getLang, onLang, setLang, t } from './i18n.js'
import { applyBrand, drawFlow, mountTable, openDrawer, openModal, setTheme } from './standard.js'

const titles = {
  home: ['Admin-Portal', 'Alle Microsoft-365-Portale in einer Oberfläche.'],
  flow: ['Policy Flow', 'Dieselbe Grafik wie in der Vorlage: Wer, Wo, Wann, Dann.'],
  cis: ['CIS Microsoft 365', 'Nur gelesene Kontrollen zählen.'],
  personal: ['Persönliche CA-Baseline', 'JSON-Vorlage aus dem Standards-Ordner.'],
  access: ['Zugang', 'Anmeldung als Global Admin per Autorisierungscode. Die App wird mit Secret angelegt, einmal angezeigt und verschlüsselt gespeichert.'],
  standards: ['Standards', 'CIS und weitere Vorgaben kommen aus dieser Liste. Ein Ordner oder eine Quelle wird beim nächsten Lauf gelesen.'],
  brand: ['Farben und Logo', 'Farben und Logo gelten für die ganze Oberfläche.'],
  archive: ['Archiv', 'Jeder abgeschlossene Lauf bleibt verschlüsselt erhalten und wird über eine Prüfsumme kontrolliert.'],
  changes: ['Änderungen', 'Unterschiede zwischen dem vorherigen und dem aktuellen Lauf.'],
  audit: ['Protokoll', 'Anmeldungen, Prüfungen, Einstellungen und geöffnete Datensätze.'],
}

const shortName = {
  m365: 'M365 Admin', entra: 'Entra', exchange: 'Exchange', sharepoint: 'SharePoint', teams: 'Teams',
  intune: 'Intune', purview: 'Purview', defender: 'Defender', powerplatform: 'Power Platform', m365apps: 'M365 Apps', azure: 'Azure',
}

const state = { portals: [], permissions: null, settings: null, findings: [], coverage: [], inventory: {}, policies: [], customers: [], scanned: false, portalId: null, bladeId: null, page: 'home', accessModule: 'all' }

function esc(value) {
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

function statusOf(resourceId) {
  if (!state.scanned) return { label: t('noch nicht geprüft'), kind: 'offen' }
  const entry = state.coverage.find((item) => item.id === resourceId)
  if (!entry || entry.status === 'noch kein Collector') return { label: t('Collector fehlt'), kind: 'offen' }
  if (entry.status === 'gelesen') return { label: t('gelesen'), kind: 'gelesen' }
  return { label: entry.status, kind: entry.status === 'verweigert' ? 'fail' : 'offen' }
}

function applyI18n() {
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n)
  document.querySelectorAll('[data-lang]').forEach((button) => button.classList.toggle('active', button.dataset.lang === getLang()))
  const [title, hint] = titles[state.page] || titles.home
  if (state.page !== 'portal') {
    document.querySelector('#pageTitle').textContent = t(title)
    document.querySelector('#pageHint').textContent = t(hint)
  }
  document.querySelector('#themeBtn').title = document.documentElement.dataset.theme === 'dark' ? t('Hell') : t('Dunkel')
}

function show(page) {
  state.page = page
  for (const section of document.querySelectorAll('.page')) section.classList.toggle('active', section.id === `page-${page}`)
  for (const button of document.querySelectorAll('.navitem[data-page], .navitem[data-portal]')) {
    button.classList.toggle('active', button.dataset.page === page || (page === 'portal' && button.dataset.portal === state.portalId))
  }
  document.querySelector('#modbar').hidden = page !== 'portal'
  document.querySelector('#settingsMenu').classList.remove('open')
  document.querySelector('#langMenu').classList.remove('open')
  applyI18n()
  if (page === 'home') renderHome()
  if (page === 'cis') renderFindings('#cisTable', (row) => row.pack === 'cis-m365', 'm365.cis')
  if (page === 'personal') renderFindings('#personalTable', (row) => row.pack !== 'cis-m365', 'm365.personal')
  if (page === 'flow') renderFlow()
  if (page === 'standards') renderStandards()
  if (page === 'brand') renderBrand()
  if (page === 'access') renderAccess()
  if (page === 'archive') renderArchive()
  if (page === 'changes') renderChanges()
  if (page === 'audit') renderAudit()
}

function connectionId() {
  return document.querySelector('#connection').value
}

function when(value) {
  if (!value) return '—'
  return new Date(value).toLocaleString('de-AT', { timeZone: 'Europe/Vienna' })
}

async function renderArchive() {
  const id = connectionId()
  const rows = id ? await getJson(`/api/connections/${id}/archive`) : []
  mountTable(document.querySelector('#archiveTable'), {
    storage: 'm365.archive',
    rows,
    columns: [
      { id: 'createdAt', label: 'Zeit', width: 190, text: (row) => when(row.createdAt) },
      { id: 'scanId', label: 'Lauf', text: (row) => row.scanId },
      { id: 'digest', label: 'Prüfsumme', text: (row) => row.digest },
    ],
    onOpen: async (row) => {
      const archived = await getJson(`/api/archive/${row.id}`)
      const body = document.createElement('div')
      body.innerHTML = `<p>${archived.intact ? 'Die Prüfsumme stimmt.' : 'Die Prüfsumme stimmt nicht.'}</p><p></p>`
      body.querySelectorAll('p')[1].textContent = `${archived.payload.summary?.organizationName || ''} · Befunde ${archived.payload.findings?.length || 0}`
      openModal('Archiv', body, [{ label: t('Schließen'), run: (modal) => modal.remove() }])
    },
  })
}

async function renderChanges() {
  const id = connectionId()
  const rows = id ? await getJson(`/api/connections/${id}/changes`) : []
  mountTable(document.querySelector('#changesTable'), {
    storage: 'm365.changes',
    rows,
    columns: [
      { id: 'at', label: 'Zeit', width: 190, text: (row) => when(row.at) },
      { id: 'kind', label: 'Art', width: 110, text: (row) => row.kind },
      { id: 'resource', label: 'Fläche', text: (row) => row.resource },
      { id: 'recordKey', label: 'Datensatz', text: (row) => row.recordKey },
      { id: 'field', label: 'Feld', text: (row) => row.field },
      { id: 'before', label: 'Vorher', text: (row) => row.before || '—' },
      { id: 'after', label: 'Nachher', text: (row) => row.after || '—' },
    ],
  })
}

async function renderAudit() {
  const rows = await getJson('/api/audit')
  mountTable(document.querySelector('#auditTable'), {
    storage: 'm365.audit',
    rows,
    columns: [
      { id: 'at', label: 'Zeit', width: 190, text: (row) => when(row.at) },
      { id: 'action', label: 'Vorgang', text: (row) => row.action },
      { id: 'target', label: 'Ziel', text: (row) => row.target },
      { id: 'detail', label: 'Detail', text: (row) => row.detail ? JSON.stringify(row.detail) : '—' },
    ],
  })
}

function renderNav() {
  document.querySelector('#portalNav').innerHTML = state.portals.map((portal) =>
    `<button class="navitem" type="button" data-portal="${portal.id}"><span>${esc(shortName[portal.id] || portal.name)}</span></button>`).join('')
}

function donut(parts) {
  const total = parts.reduce((sum, part) => sum + part.value, 0)
  const r = 42
  const cx = 60
  const cy = 60
  let angle = -Math.PI / 2
  const slices = total ? parts.filter((part) => part.value > 0).map((part) => {
    const sweep = (part.value / total) * Math.PI * 2
    const start = angle
    angle += sweep
    if (sweep >= Math.PI * 2 - 0.01) return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${part.color}" />`
    const x1 = cx + r * Math.cos(start)
    const y1 = cy + r * Math.sin(start)
    const x2 = cx + r * Math.cos(angle)
    const y2 = cy + r * Math.sin(angle)
    return `<path d="M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${part.color}" />`
  }).join('') : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="var(--line)" />`
  return `<svg class="donut" viewBox="0 0 120 120">${slices}<circle cx="${cx}" cy="${cy}" r="26" fill="var(--card)" /><text x="60" y="65" text-anchor="middle">${total}</text></svg>`
}

function dashHtml(parts, bars) {
  const max = Math.max(1, ...bars.map((bar) => bar.count))
  return `<article class="chartcard"><h3>${t('Überblick')}</h3><div class="chartrow">${donut(parts)}<div class="legend">${parts.map((part) => `<span><i style="background:${part.color}"></i>${esc(part.label)} <b>${part.value}</b></span>`).join('')}</div></div></article>
    <article class="chartcard"><h3>${t('Zahlen')}</h3><div class="bars">${bars.length ? bars.map((bar) => `<div class="bar"><span title="${esc(bar.name)}">${esc(bar.name)}</span><i><b style="width:${Math.round(bar.count / max * 100)}%"></b></i><em>${bar.count}</em></div>`).join('') : `<p class="hint">${t('Noch kein Lauf.')}</p>`}</div></article>`
}

function renderHome() {
  const blades = state.portals.flatMap(bladesOf)
  const read = blades.filter((blade) => statusOf(blade.resourceId).kind === 'gelesen').length
  const missing = blades.length - read
  document.querySelector('#homeStats').innerHTML = `
    <div class="stat"><b>${state.portals.length}</b><span>${t('Portale')}</span></div>
    <div class="stat"><b>${state.scanned ? read : '—'}</b><span>${t('Flächen gelesen')}</span></div>
    <div class="stat"><b>${state.scanned ? missing : '—'}</b><span>${t('ohne Collector')}</span></div>`
  const bars = state.portals.map((portal) => ({
    name: shortName[portal.id] || portal.name,
    count: bladesOf(portal).filter((blade) => statusOf(blade.resourceId).kind === 'gelesen').length,
  }))
  document.querySelector('#homeDash').innerHTML = dashHtml([
    { label: t('gelesen'), value: state.scanned ? read : 0, color: 'var(--ok)' },
    { label: t('ohne Collector'), value: state.scanned ? missing : blades.length, color: 'var(--av-amber)' },
  ], bars)
  document.querySelector('#portalCards').innerHTML = state.portals.map((portal) => {
    const blades = bladesOf(portal)
    const read = blades.filter((blade) => statusOf(blade.resourceId).kind === 'gelesen').length
    return `<button class="feature" type="button" data-portal="${portal.id}"><strong>${esc(portal.name)}</strong><span>${esc(portal.host)}</span><span>${state.scanned ? `${read} / ${blades.length}` : blades.length}</span></button>`
  }).join('')
}

const factLabels = {
  name: 'Anzeigename', upn: 'Anmeldename', type: 'Benutzertyp', enabled: 'Aktiv', licenses: 'Lizenzen',
  id: 'Objekt-Id', department: 'Abteilung', title: 'Position', office: 'Standort', company: 'Firma',
  domain: 'Domäne', created: 'Angelegt', memberOf: 'Mitglied von', ownerOf: 'Besitzer von',
  mail: 'E-Mail', state: 'Status', os: 'System', trust: 'Vertrauen', appId: 'App-Id', audience: 'Zielgruppe',
  used: 'Zugewiesen', total: 'Verfügbar', default: 'Standard', compliance: 'Compliance', user: 'Benutzer',
  level: 'Risiko', url: 'Adresse',
}

function initials(name) {
  const parts = String(name || '').split(/\s+/).filter(Boolean)
  return (parts[0]?.[0] || '') + (parts[1]?.[0] || '')
}

function formatFact(key, value) {
  if (key !== 'created' || !value) return value || '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(getLang() === 'en' ? 'en-GB' : 'de-AT', { dateStyle: 'medium', timeStyle: 'short' })
}

async function enrichRecord(row, resourceId) {
  const key = row?.id || row?.name
  if (!key || row.detail) return row
  const connectionId = document.querySelector('#connection').value
  if (!connectionId) return row
  try {
    row.detail = await getJson(`/api/connections/${connectionId}/records/${encodeURIComponent(resourceId)}/${encodeURIComponent(key)}`)
  } catch { /* the card still shows the fields from the list */ }
  return row
}

const trail = []

function linkButton(label, resource, key) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'link'
  button.textContent = label
  button.dataset.resource = resource
  button.dataset.key = key
  return button
}

function openLinked(resource, key) {
  if (!resource || !key) return
  const note = state.inventory[resource]
  const rows = note?.rows?.length ? note.rows : [{ id: key, name: key }]
  const index = Math.max(0, rows.findIndex((row) => row.id === key || row.name === key))
  const blade = state.portals.flatMap((portal) => portal.areas.flatMap((area) => area.blades)).find((item) => item.resourceId === resource)
  openRecord(blade?.name || resource, note?.count || rows.length, rows, index, resource, true)
}

function openRecord(listName, total, rows, start, resourceId, linked = false) {
  let index = start
  const body = document.createElement('div')
  body.className = 'recordcard'
  const shown = total && total !== rows.length ? `${rows.length} von ${total}` : String(rows.length)
  const drawer = openDrawer(listName, shown, body)
  if (linked && trail.length) {
    const back = document.createElement('button')
    back.type = 'button'
    back.className = 'btn tiny'
    back.textContent = t('Zurück')
    back.addEventListener('click', () => {
      const previous = trail.pop()
      if (previous) openRecord(previous.listName, previous.total, previous.rows, previous.index, previous.resourceId, trail.length > 0)
    })
    drawer.querySelector('.wifdiaghead')?.append(back)
  } else if (!linked) {
    trail.length = 0
  }
  async function draw() {
    const row = rows[index]
    await enrichRecord(row, resourceId)
    const detail = row.detail
    const name = detail?.name || row.name || row.upn || '—'
    const chipSource = detail?.chips?.length ? detail.chips : ['department', 'office', 'title', 'type', 'enabled'].filter((key) => row[key]).map((key) => ({ label: factLabels[key] || key, value: row[key] }))
    const chips = chipSource.map((chip) => `<span><b>${esc(chip.label)}</b>${esc(chip.value)}</span>`).join('')
    body.innerHTML = `<div class="recordstage"><button class="stepbtn" type="button" data-step="-1" aria-label="${t('Vorheriger')}">‹</button><article class="personcard"><div class="avatar">${esc(initials(name).toUpperCase() || '—')}</div><div><h4></h4><p></p><div class="chips">${chips}</div></div></article><button class="stepbtn" type="button" data-step="1" aria-label="${t('Nächster')}">›</button></div><div class="detailsections"></div><p class="hint"></p>`
    body.querySelector('h4').textContent = name
    body.querySelector('p').textContent = detail?.subtitle || row.upn || row.mail || ''
    const sections = body.querySelector('.detailsections')
    const blocks = detail?.sections?.length ? detail.sections : [{ title: 'Stammdaten', facts: Object.keys(factLabels).filter((key) => row[key] && key !== 'name').map((key) => ({ label: factLabels[key], value: formatFact(key, row[key]) })) }]
    for (const section of blocks) {
      const heading = document.createElement('h5')
      heading.textContent = section.title
      sections.append(heading)
      if (section.facts?.length) {
        const list = document.createElement('dl')
        list.className = 'facts'
        for (const item of section.facts) {
          const term = document.createElement('dt')
          term.textContent = item.label
          const value = document.createElement('dd')
          if (item.resource && item.key) value.append(linkButton(item.value, item.resource, item.key))
          else value.textContent = /^\d{4}-\d{2}-\d{2}T/.test(item.value) ? formatFact('created', item.value) : item.value
          list.append(term, value)
        }
        sections.append(list)
      }
      if (section.rows?.length && section.columns?.length) {
        const table = document.createElement('table')
        table.className = 'detailtable'
        const head = document.createElement('tr')
        for (const column of section.columns) {
          const cell = document.createElement('th')
          cell.textContent = column.label
          head.append(cell)
        }
        table.append(head)
        for (const item of section.rows) {
          const line = document.createElement('tr')
          for (const column of section.columns) {
            const cell = document.createElement('td')
            const linked = (column.id === 'name' || column.id === 'app' || column.id === 'role') && item.linkResource && item.linkKey
            const source = column.id === 'source' && item.sourceResource && item.sourceKey
            if (linked) cell.append(linkButton(item[column.id] || '—', item.linkResource, item.linkKey))
            else if (source) cell.append(linkButton(item[column.id] || '—', item.sourceResource, item.sourceKey))
            else cell.textContent = item[column.id] || '—'
            line.append(cell)
          }
          table.append(line)
        }
        sections.append(table)
      }
      if (section.note) {
        const note = document.createElement('p')
        note.className = 'hint'
        note.textContent = section.note
        sections.append(note)
      }
    }
    if (detail?.gaps?.length) {
      const heading = document.createElement('h5')
      heading.textContent = 'Nicht gelesen'
      const note = document.createElement('p')
      note.className = 'hint'
      note.textContent = detail.gaps.join(' · ')
      sections.append(heading, note)
    }
    body.querySelector('.hint').textContent = `${index + 1} / ${rows.length}`
    body.querySelectorAll('[data-step]').forEach((button) => {
      button.addEventListener('click', () => {
        index = (index + Number(button.dataset.step) + rows.length) % rows.length
        draw()
      })
    })
    body.querySelectorAll('.link').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.stopPropagation()
        trail.push({ listName, total, rows, index, resourceId })
        openLinked(button.dataset.resource, button.dataset.key)
      })
    })
  }
  draw()
  return drawer
}

function renderPortal() {
  const portal = state.portals.find((item) => item.id === state.portalId)
  if (!portal) return
  document.querySelector('#pageTitle').textContent = portal.name
  document.querySelector('#pageHint').textContent = portal.host
  document.querySelector('#portalNote').textContent = portal.note || ''
  const blades = bladesOf(portal)
  const read = blades.filter((blade) => statusOf(blade.resourceId).kind === 'gelesen').length
  const denied = blades.filter((blade) => statusOf(blade.resourceId).kind === 'fail').length
  const open = blades.length - read - denied
  const counts = blades.flatMap((blade) => {
    const count = state.inventory[blade.resourceId]?.count
    return count == null ? [] : [{ name: blade.name, count }]
  }).sort((a, b) => b.count - a.count).slice(0, 8)
  const kpis = counts.slice(0, 4)
  document.querySelector('#portalDash').innerHTML = `${kpis.length ? `<div class="kpis">${kpis.map((item) => `<article><b>${item.count}</b><span>${esc(item.name)}</span></article>`).join('')}</div>` : ''}<div class="dash">${dashHtml([
    { label: t('gelesen'), value: read, color: 'var(--ok)' },
    { label: t('Collector fehlt'), value: open, color: 'var(--av-amber)' },
    { label: t('verweigert'), value: denied, color: 'var(--fail)' },
  ], counts)}</div>`
  document.querySelector('#modbar').hidden = false
  document.querySelector('#modbar').innerHTML = portal.areas.map((area) => {
    const chosen = area.blades.find((blade) => blade.id === state.bladeId)
    return `<div class="pulldown"><button class="pullhead${chosen ? ' active' : ''}" type="button">${esc(chosen ? chosen.name : area.name)}</button>
      <div class="pullmenu">
        <button type="button" data-blade="" data-area="${esc(area.name)}" class="${chosen ? '' : 'active'}">${esc(t('Alle'))}</button>
        ${area.blades.map((blade) => `<button type="button" data-blade="${blade.id}" class="${blade.id === state.bladeId ? 'active' : ''}">${esc(blade.name)}</button>`).join('')}
      </div>
    </div>`
  }).join('')
  const chosenBlade = blades.find((blade) => blade.id === state.bladeId)
  const chosenNote = chosenBlade ? state.inventory[chosenBlade.resourceId] : null
  if (chosenNote?.rows?.length && chosenNote.columns?.length) {
    document.querySelector('#portalNote').textContent = [portal.note, chosenNote.detail].filter(Boolean).join(' · ')
    mountTable(document.querySelector('#portalBody'), {
      storage: `m365.rows.${chosenBlade.resourceId}`,
      rows: chosenNote.rows,
      columns: chosenNote.columns.map((column, index) => ({
        id: column.id,
        label: column.label,
        width: index === 0 ? 240 : 180,
        text: (row) => row[column.id] || '',
      })),
      onOpen: (_row, index, visible) => openRecord(chosenBlade.name, chosenNote.count, visible, index, chosenBlade.resourceId),
    })
    return
  }
  const rows = blades.filter((blade) => !state.bladeId || blade.id === state.bladeId).map((blade) => {
    const note = state.inventory[blade.resourceId] || {}
    return { id: blade.id, name: blade.name, area: portal.areas.find((area) => area.blades.includes(blade))?.name || '', status: statusOf(blade.resourceId).label, detail: [note.count != null ? String(note.count) : '', note.detail || ''].filter(Boolean).join(' · ') }
  })
  mountTable(document.querySelector('#portalBody'), {
    storage: `m365.portal.${portal.id}`,
    rows,
    columns: [
      { id: 'name', label: 'Fläche', width: 240, text: (row) => row.name },
      { id: 'area', label: 'Bereich', width: 180, text: (row) => row.area },
      { id: 'status', label: 'Stand', width: 140, text: (row) => row.status },
      { id: 'detail', label: 'Gelesen', text: (row) => row.detail },
    ],
  })
}

function renderFindings(selector, test, storage) {
  const rows = state.findings.filter(test)
  mountTable(document.querySelector(selector), {
    storage,
    rows,
    empty: t('Noch kein Lauf.'),
    filters: [
      { id: 'fail', label: 'fail', test: (row) => row.status === 'fail' },
      { id: 'pass', label: 'pass', test: (row) => row.status === 'pass' },
      { id: 'info', label: 'info', test: (row) => row.status === 'info' || row.status === 'error' },
    ],
    columns: [
      { id: 'status', label: 'Status', width: 110, text: (row) => row.status },
      { id: 'title', label: 'Befund', width: 360, text: (row) => row.title },
      { id: 'detail', label: 'Detail', text: (row) => row.detail },
      { id: 'pack', label: 'Paket', width: 140, text: (row) => row.pack },
    ],
  })
}

function renderFlow() {
  const pick = document.querySelector('#flowPick')
  const board = document.querySelector('#flowBoard')
  if (!state.policies.length) {
    pick.innerHTML = ''
    board.innerHTML = `<p class="hint">${t('Noch kein Lauf.')}</p>`
    return
  }
  pick.innerHTML = `<select id="policyPick">${state.policies.map((policy) => `<option value="${esc(policy.id)}">${esc(policy.displayName)}</option>`).join('')}</select>`
  const draw = () => {
    const policy = state.policies.find((item) => item.id === pick.querySelector('select').value) || state.policies[0]
    drawFlow(board, policy)
  }
  pick.querySelector('select').addEventListener('change', draw)
  dressSelect(pick.querySelector('select'))
  draw()
}

function dressSelect(select) {
  if (!select) return
  let wrap = select.closest('.selectcombo')
  if (!wrap) {
    wrap = document.createElement('div')
    wrap.className = 'pulldown selectcombo'
    select.replaceWith(wrap)
    wrap.append(select)
    select.classList.add('native')
    const face = document.createElement('button')
    face.type = 'button'
    face.className = 'selectface'
    const menu = document.createElement('div')
    menu.className = 'pullmenu'
    wrap.append(face, menu)
  }
  const face = wrap.querySelector('.selectface')
  const menu = wrap.querySelector('.pullmenu')
  const current = select.selectedOptions[0]
  face.textContent = current ? current.textContent : '—'
  menu.replaceChildren()
  for (const option of select.options) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = option.selected ? 'active' : ''
    button.textContent = option.textContent
    button.addEventListener('click', () => {
      select.value = option.value
      select.dispatchEvent(new Event('change', { bubbles: true }))
      dressSelect(select)
      wrap.classList.remove('open')
    })
    menu.append(button)
  }
}

function renderStandards() {
  const rows = state.settings?.standards || []
  mountTable(document.querySelector('#standardsTable'), {
    storage: 'm365.standards',
    rows,
    columns: [
      { id: 'name', label: 'Standard', width: 280, text: (row) => row.name },
      { id: 'source', label: 'Quelle', text: (row) => row.source || '—' },
      { id: 'enabled', label: 'Aktiv', width: 80, text: (row) => row.enabled ? 'ja' : 'nein' },
    ],
  })
  const bar = document.createElement('div')
  bar.className = 'actions'
  const edit = document.createElement('button')
  edit.className = 'btn'
  edit.type = 'button'
  edit.textContent = t('Speichern')
  edit.addEventListener('click', () => editStandards())
  bar.append(edit)
  document.querySelector('#standardsTable').prepend(bar)
}

function editStandards() {
  const form = document.createElement('div')
  form.className = 'formgrid'
  for (const item of state.settings.standards) {
    const label = document.createElement('label')
    label.className = 'field'
    label.textContent = item.name
    const input = document.createElement('input')
    input.dataset.id = item.id
    input.value = item.source || ''
    label.append(input)
    form.append(label)
  }
  openModal(t('Standards'), form, [{
    label: t('Speichern'),
    primary: true,
    run: async (modal) => {
      const standards = state.settings.standards.map((item) => ({ ...item, source: form.querySelector(`[data-id="${item.id}"]`).value }))
      state.settings = await getJson('/api/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...state.settings, standards }) })
      modal.remove()
      renderStandards()
    },
  }])
}

function renderBrand() {
  const brand = state.settings?.brand || {}
  const panel = document.querySelector('#brandPanel')
  panel.innerHTML = `<h2>${t('Farben und Logo')}</h2><div class="formgrid">
    <label class="field">${t('Produkt')}<input id="brandProduct" value="${esc(brand.product || '')}" /></label>
    <label class="field">Firma<input id="brandCompany" value="${esc(brand.company || '')}" /></label>
    <label class="field">Orange<input id="brandOrange" type="color" value="${esc(brand.orange || '#FF6B00')}" /></label>
    <label class="field">Amber<input id="brandAmber" type="color" value="${esc(brand.amber || '#FFB300')}" /></label>
    <label class="field">Magenta<input id="brandMagenta" type="color" value="${esc(brand.magenta || '#D6006D')}" /></label>
    <label class="field">Logo<input id="brandLogoFile" type="file" accept="image/*" /></label>
  </div><div class="actions"><button class="btn primary" id="saveBrand" type="button">${t('Speichern')}</button></div>`
  panel.querySelector('#saveBrand').addEventListener('click', async () => {
    const file = panel.querySelector('#brandLogoFile').files[0]
    let logo = brand.logo || ''
    if (file) logo = await fileToData(file)
    state.settings = await getJson('/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...state.settings, brand: { ...brand, product: panel.querySelector('#brandProduct').value, company: panel.querySelector('#brandCompany').value, orange: panel.querySelector('#brandOrange').value, amber: panel.querySelector('#brandAmber').value, magenta: panel.querySelector('#brandMagenta').value, logo } }),
    })
    applyBrand(state.settings.brand)
  })
}

function fileToData(file) {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.readAsDataURL(file)
  })
}

function renderAccess() {
  const panel = document.querySelector('#accessPanel')
  const customer = state.customers[0]
  panel.innerHTML = `<h2>${t('Zugang')}</h2>
    <p class="hint">Die Anmeldung als Global Admin öffnet den Browser mit einem Autorisierungscode und PKCE. Ein Gerätecode wird nicht verwendet. Danach legt das Portal die App M365-Analytics mit einem Secret an, zeigt das Secret einmal und speichert es mit AES-256-GCM. Dieselbe Verschlüsselung gilt für Zertifikate, Token und alle abgerufenen Läufe.</p>
    <div class="formgrid">
      <label class="field">Name<input id="accLabel" value="Tenant" /></label>
      <label class="field">Tenant-Id<input id="accTenant" /></label>
      <label class="field">Client-Id<input id="accClient" /></label>
      <label class="field">${t('Secret')}<input id="accSecret" type="password" /></label>
      <label class="field">${t('Zertifikat')} PEM<textarea id="accCert" rows="4"></textarea></label>
      <label class="field">Privater Schlüssel PEM<textarea id="accKey" rows="4"></textarea></label>
    </div>
    <div class="actions">
      <button class="btn primary" id="saveConn" type="button">${t('Speichern')}</button>
      <button class="btn" id="adminLogin" type="button">${t('Als Administrator anmelden')}</button>
      <button class="btn primary" id="adminProvision" type="button">Als Global Admin anmelden und App anlegen</button>
      <button class="btn" id="createSecret" type="button">${t('App anlegen')} · ${t('Secret')}</button>
      <button class="btn" id="createCert" type="button">${t('App anlegen')} · ${t('Zertifikat')}</button>
    </div>
    <p class="hint" id="accessNote"></p>`
  const note = panel.querySelector('#accessNote')
  panel.querySelector('#saveConn').addEventListener('click', async () => {
    if (!customer) return
    try {
      await getJson(`/api/customers/${customer.id}/connections`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          label: panel.querySelector('#accLabel').value,
          tenantId: panel.querySelector('#accTenant').value,
          clientId: panel.querySelector('#accClient').value,
          clientSecret: panel.querySelector('#accSecret').value,
          certificatePem: panel.querySelector('#accCert').value,
          privateKeyPem: panel.querySelector('#accKey').value,
        }),
      })
      note.textContent = t('Speichern')
      await loadConnections()
    } catch (error) {
      note.textContent = error.message
    }
  })
  const startLogin = (provision) => {
    if (!customer) return
    const params = new URLSearchParams({
      tenantId: panel.querySelector('#accTenant').value,
      clientId: panel.querySelector('#accClient').value,
      customerId: customer.id,
      label: panel.querySelector('#accLabel').value || 'Tenant',
    })
    if (provision) params.set('provision', '1')
    location.href = `/api/auth/start?${params}`
  }
  panel.querySelector('#adminLogin').addEventListener('click', () => startLogin(false))
  panel.querySelector('#adminProvision').addEventListener('click', () => startLogin(true))
  panel.querySelector('#createSecret').addEventListener('click', () => createApp('secret'))
  panel.querySelector('#createCert').addEventListener('click', () => createApp('certificate'))
  renderAccessRights()
}

function accessModules() {
  const modules = []
  for (const item of state.permissions?.workloads || []) {
    if (item.status !== 'Verfuegbar') continue
    let module = modules.find((entry) => entry.key === item.serviceKey)
    if (!module) {
      module = { key: item.serviceKey, name: item.service, rows: [] }
      modules.push(module)
    }
    for (const value of item.permissions) {
      module.rows.push({ workload: item.workload, right: value, purpose: item.purpose, api: item.api })
    }
  }
  const entra = modules.find((entry) => entry.key === 'entra')
  if (entra) {
    for (const role of state.permissions?.directoryRoles || []) {
      entra.rows.push({ workload: 'Verzeichnisrolle', right: role.name, purpose: role.purpose, api: 'Microsoft Entra' })
    }
  }
  return modules
}

function renderAccessRights() {
  const host = document.querySelector('#accessRights')
  const modules = accessModules()
  const selected = modules.some((item) => item.key === state.accessModule) ? state.accessModule : 'all'
  state.accessModule = selected
  host.innerHTML = `<div class="righthead"><h2>Rechte der App</h2>
    <label class="field">Modul<select id="accessModule"><option value="all">Alle Module</option>${modules.map((item) => `<option value="${esc(item.key)}"${item.key === selected ? ' selected' : ''}>${esc(item.name)}</option>`).join('')}</select></label>
  </div>`
  const select = host.querySelector('#accessModule')
  dressSelect(select)
  select.addEventListener('change', () => {
    state.accessModule = select.value
    renderAccessRights()
  })
  for (const module of modules) {
    if (selected !== 'all' && module.key !== selected) continue
    const frame = document.createElement('section')
    frame.className = 'panel rightmod'
    frame.dataset.module = module.key
    const outside = module.key === 'azure' || module.key === 'powerplatform'
    frame.innerHTML = `<h3>${esc(module.name)}</h3><p class="hint">${outside ? 'Diese Rolle wird im jeweiligen Portal zugewiesen, nicht als Graph-App-Rolle.' : 'Wofür dieses Modul die Rechte braucht.'}</p><div class="righttable"></div>`
    host.append(frame)
    mountTable(frame.querySelector('.righttable'), {
      storage: `m365.rights.${module.key}`,
      rows: module.rows,
      columns: [
        { id: 'workload', label: 'Bereich', width: 180, text: (row) => row.workload },
        { id: 'right', label: 'Recht', width: 280, text: (row) => row.right },
        { id: 'api', label: 'Schnittstelle', width: 200, text: (row) => row.api },
        { id: 'purpose', label: 'Wofür', text: (row) => row.purpose },
      ],
    })
  }
}

function showSecret(appId, secret, assigned, skipped) {
  const body = document.createElement('div')
  body.innerHTML = `<p>Diese Zeichenfolge wird nur jetzt angezeigt. Sie liegt danach verschlüsselt in der lokalen Datenbank.</p><p><b>App-Id</b></p><p></p><p><b>Secret</b></p><p></p>`
  const values = body.querySelectorAll('p')
  values[2].textContent = appId
  values[4].textContent = secret
  if (assigned.length) {
    const list = document.createElement('p')
    list.textContent = `Zugewiesen: ${assigned.join(' · ')}`
    body.append(list)
  }
  if (skipped.length) {
    const list = document.createElement('p')
    list.className = 'hint'
    list.textContent = `Nicht automatisch zugewiesen: ${skipped.join(' · ')}`
    body.append(list)
  }
  openModal('Secret einmal anzeigen', body, [{ label: t('Schließen'), run: (modal) => modal.remove() }])
}

async function createApp(mode) {
  const note = document.querySelector('#accessNote')
  const id = document.querySelector('#connection').value
  try {
    const created = await getJson('/api/apps', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ connectionId: id, displayName: 'M365-Analytics', mode, certificatePem: document.querySelector('#accCert')?.value || '' }),
    })
    if (created.secret) showSecret(created.appId, created.secret, created.assigned || [], created.skipped || [])
    else note.textContent = created.appId
  } catch (error) {
    note.textContent = error.message
  }
}

async function openScan(id) {
  const scan = await getJson(`/api/scans/${id}`)
  state.scanned = true
  state.findings = await getJson(`/api/scans/${id}/findings`)
  state.coverage = scan.summary?.coverage || []
  state.inventory = scan.summary?.inventory || {}
  state.policies = scan.summary?.policies || []
  if (state.page === 'home') renderHome()
  if (state.page === 'portal') renderPortal()
  if (state.page === 'flow') renderFlow()
  if (state.page === 'cis' || state.page === 'personal') show(state.page)
}

async function loadConnections() {
  state.customers = await getJson('/api/customers')
  const lists = await Promise.all(state.customers.map(async (customer) => {
    const rows = await getJson(`/api/customers/${customer.id}/connections`)
    return rows.map((row) => ({ ...row, customerName: customer.name }))
  }))
  const select = document.querySelector('#connection')
  select.innerHTML = lists.flat().map((connection) => `<option value="${connection.id}">${esc(connection.customerName)} · ${esc(connection.label)}</option>`).join('')
  dressSelect(select)
  if (select.value) {
    const scans = await getJson(`/api/connections/${select.value}/scans`)
    if (scans[0]) await openScan(scans[0].id)
  }
}

document.body.addEventListener('click', (event) => {
  const head = event.target.closest('.navhead')
  if (head) {
    head.parentElement.classList.toggle('open')
    return
  }
  const menuButton = event.target.closest('.pulldown > .bellbtn, .pulldown > .pullhead, .pulldown > .selectface')
  if (menuButton) {
    const menu = menuButton.parentElement
    const open = menu.classList.contains('open')
    document.querySelectorAll('.pulldown.open').forEach((item) => item.classList.remove('open'))
    menu.classList.toggle('open', !open)
    return
  }
  const blade = event.target.closest('[data-blade]')
  if (blade) {
    state.bladeId = blade.dataset.blade || null
    document.querySelectorAll('.pulldown.open').forEach((item) => item.classList.remove('open'))
    renderPortal()
    return
  }
  if (!event.target.closest('.pulldown')) {
    document.querySelectorAll('.pulldown.open').forEach((item) => item.classList.remove('open'))
  }
  const lang = event.target.closest('[data-lang]')
  if (lang) {
    setLang(lang.dataset.lang)
    return
  }
  const portal = event.target.closest('[data-portal]')
  if (portal) {
    state.portalId = portal.dataset.portal
    state.bladeId = null
    show('portal')
    renderPortal()
    return
  }
  const page = event.target.closest('[data-page]')
  if (page) show(page.dataset.page)
})

document.querySelector('#themeBtn').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
  setTheme(next)
  applyI18n()
})

document.querySelector('#scan').addEventListener('click', async () => {
  const id = document.querySelector('#connection').value
  const status = document.querySelector('#runstate')
  if (!id) return
  status.textContent = '…'
  try {
    const scan = await getJson(`/api/connections/${id}/scans`, { method: 'POST' })
    await openScan(scan.id)
    status.textContent = ''
  } catch (error) {
    status.textContent = error.message
  }
})

onLang(() => { applyI18n(); show(state.page) })
setTheme(localStorage.getItem('m365.theme') || 'light')
state.portals = await getJson('/api/catalog/portals')
state.permissions = await getJson('/api/catalog/permissions')
state.settings = await getJson('/api/settings')
applyBrand(state.settings.brand)
renderNav()
await loadConnections()
const reveal = new URLSearchParams(location.search).get('reveal')
if (reveal) {
  history.replaceState({}, '', '/')
  try {
    const created = await getJson(`/api/provision/${reveal}`)
    show('access')
    showSecret(created.appId, created.secret, created.assigned || [], created.skipped || [])
  } catch (error) {
    show('access')
    const note = document.querySelector('#accessNote')
    if (note) note.textContent = error.message
  }
} else show('home')
