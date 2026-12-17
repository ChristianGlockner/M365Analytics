import { t } from './i18n.js'

let closeOpenMenu = () => {}
document.addEventListener('pointerdown', (event) => {
  if (event.target.closest('.mxpicker, .mxcolmenu, .colmenu, thead th')) return
  closeOpenMenu()
})

export function applyBrand(brand = {}) {
  const root = document.documentElement
  const map = { orange: '--av-orange', amber: '--av-amber', magenta: '--av-magenta' }
  root.style.removeProperty('--ink')
  for (const [key, variable] of Object.entries(map)) {
    if (brand[key]) root.style.setProperty(variable, brand[key])
  }
  const title = document.querySelector('#brandTitle')
  if (title && brand.product) title.textContent = brand.product
  const logo = document.querySelector('#brandLogo')
  if (logo) {
    if (brand.logo) {
      logo.src = brand.logo
      logo.hidden = false
    } else logo.hidden = true
  }
}

export function setTheme(theme) {
  const next = theme === 'dark' ? 'dark' : 'light'
  document.documentElement.dataset.theme = next
  localStorage.setItem('m365.theme', next)
  return next
}

export function openDrawer(title, subtitle, body) {
  document.querySelector('#drawer')?.remove()
  const drawer = document.createElement('div')
  drawer.id = 'drawer'
  drawer.className = 'drawer'
  drawer.innerHTML = `<button class="drawerscrim" type="button" data-close aria-label="${t('Schließen')}"></button>
    <aside class="drawersheet" role="dialog" aria-modal="true">
      <div class="wifdiaghead"><div><h3></h3><p class="hint"></p></div><button class="btn tiny" type="button" data-close>${t('Schließen')}</button></div>
      <div class="drawerbody"></div>
    </aside>`
  drawer.querySelector('h3').textContent = title
  drawer.querySelector('.hint').textContent = subtitle || ''
  drawer.querySelector('.drawerbody').append(body)
  const close = () => {
    document.removeEventListener('keydown', onKey)
    drawer.remove()
  }
  const onKey = (event) => { if (event.key === 'Escape') close() }
  drawer.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', close))
  document.addEventListener('keydown', onKey)
  document.body.append(drawer)
  return drawer
}

export function openModal(title, body, actions) {
  const existing = document.querySelector('#modal')
  existing?.remove()
  const modal = document.createElement('div')
  modal.id = 'modal'
  modal.className = 'modal'
  modal.innerHTML = `<div class="modalbox wide" role="dialog" aria-modal="true">
    <div class="wifdiaghead"><h3></h3><button class="btn tiny" type="button" data-close>${t('Schließen')}</button></div>
    <div class="modalbody"></div>
    <div class="actions"></div>
  </div>`
  modal.querySelector('h3').textContent = title
  modal.querySelector('.modalbody').append(body)
  const bar = modal.querySelector('.actions')
  for (const action of actions || []) {
    const button = document.createElement('button')
    button.className = action.primary ? 'btn primary' : 'btn'
    button.type = 'button'
    button.textContent = action.label
    button.addEventListener('click', () => action.run(modal))
    bar.append(button)
  }
  const close = () => modal.remove()
  modal.addEventListener('click', (event) => { if (event.target === modal) close() })
  modal.querySelector('[data-close]').addEventListener('click', close)
  document.body.append(modal)
  return modal
}

export function mountTable(container, options) {
  const storage = options.storage || 'm365.table'
  const columns = options.columns
  const filters = options.filters || []
  const widths = {}
  columns.forEach((column, index) => { widths[column.id] = column.width || (index === 0 ? 240 : 160) })
  try {
    const saved = JSON.parse(localStorage.getItem(`${storage}.cols`) || '{}')
    for (const [id, value] of Object.entries(saved)) {
      if (widths[id] != null && value >= 48 && value <= 640) widths[id] = value
    }
  } catch { /* defaults */ }
  let hidden = []
  try {
    const saved = JSON.parse(localStorage.getItem(`${storage}.hidden`) || '[]')
    if (Array.isArray(saved)) hidden = saved
  } catch { /* defaults */ }
  let query = ''
  const columnFilters = {}
  const hiddenValues = {}
  let sort = { key: columns[0]?.id || '', dir: 1 }
  let hiddenFilters = []
  let menu = ''

  function persistWidths() {
    localStorage.setItem(`${storage}.cols`, JSON.stringify(widths))
  }
  function shownColumns() {
    return columns.filter((column, index) => index === 0 || !hidden.includes(column.id))
  }
  function visibleRows() {
    const needle = query.trim().toLowerCase()
    return options.rows.filter((row) => {
      if (hiddenFilters.length && filters.some((filter) => hiddenFilters.includes(filter.id) && filter.test(row))) return false
      for (const column of columns) {
        const text = String(column.text(row) ?? '')
        const value = (columnFilters[column.id] || '').trim().toLowerCase()
        if (value && !text.toLowerCase().includes(value)) return false
        if (hiddenValues[column.id]?.has(text)) return false
      }
      if (!needle) return true
      return columns.some((column) => String(column.text(row) || '').toLowerCase().includes(needle))
    }).sort((a, b) => {
      const column = columns.find((item) => item.id === sort.key) || columns[0]
      return String(column?.text(a) || '').localeCompare(String(column?.text(b) || ''), 'de') * sort.dir
    })
  }
  function startResize(event, id) {
    event.preventDefault()
    event.stopPropagation()
    const startX = event.clientX
    const start = widths[id] || 160
    const move = (pointer) => {
      widths[id] = Math.max(48, Math.min(640, Math.round(start + pointer.clientX - startX)))
      persistWidths()
      paintBody()
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  document.querySelector('.mxcolmenu')?.remove()
  container.innerHTML = `<div class="tableblock">
    <div class="mxlegend">
      <label class="mxsearch"><svg class="ic"><use href="#ic-search"></use></svg><input placeholder="${t('Suche')}" /></label>
      ${filters.length ? `<div class="mxpicker" data-menu="filter"><button type="button">${t('Filter')}</button></div>` : ''}
      <span class="mxcount"></span>
      <div class="mxpicker" data-menu="cols"><button type="button">${t('Spalten')}</button></div>
    </div>
    <div class="tablewrap"><table class="matrixtable"><colgroup></colgroup><thead><tr></tr></thead><tbody></tbody></table></div>
  </div>`
  const input = container.querySelector('input')
  input.addEventListener('input', () => { query = input.value; paintBody() })
  function closeMenu() {
    menu = ''
    document.querySelector('.mxcolmenu')?.remove()
    document.querySelector('.colmenu')?.remove()
    container.querySelectorAll('.mxpicker > button').forEach((button) => button.classList.remove('on'))
  }
  closeOpenMenu = closeMenu
  function openMenu(kind, anchor) {
    closeMenu()
    menu = kind
    anchor.classList.add('on')
    const box = anchor.getBoundingClientRect()
    const panel = document.createElement('div')
    panel.className = 'mxcolmenu'
    panel.style.top = `${box.bottom + 6}px`
    panel.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - 296))}px`
    panel.addEventListener('pointerdown', (event) => event.stopPropagation())
    if (kind === 'cols') fillColumns(panel)
    else fillFilters(panel)
    document.body.append(panel)
  }
  container.querySelectorAll('.mxpicker > button').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      const picker = button.parentElement
      if (menu === picker.dataset.menu) closeMenu()
      else openMenu(picker.dataset.menu, button)
    })
  })
  function paintHead() {
    const shown = shownColumns()
    container.querySelector('colgroup').innerHTML = shown.map((column) => `<col style="width:${widths[column.id]}px" />`).join('')
    const row = container.querySelector('thead tr')
    row.innerHTML = ''
    for (const column of shown) {
      const cell = document.createElement('th')
      const picked = hiddenValues[column.id]?.size
      cell.className = `sortable${sort.key === column.id ? ' sorted' : ''}${(columnFilters[column.id] || '').trim() || picked ? ' filtered' : ''}`
      if (sort.key === column.id) cell.dataset.sort = sort.dir > 0 ? 'auf' : 'ab'
      cell.style.width = `${widths[column.id]}px`
      const button = document.createElement('button')
      button.type = 'button'
      button.className = sort.key === column.id ? 'on' : ''
      button.innerHTML = '<span></span><i class="colchev"></i>'
      button.querySelector('span').textContent = column.label
      button.addEventListener('click', (event) => {
        event.stopPropagation()
        if (menu === column.id) closeMenu()
        else openColumnMenu(cell, column)
      })
      const grip = document.createElement('span')
      grip.className = 'colgrip'
      grip.title = t('Spalte ziehen')
      grip.addEventListener('pointerdown', (event) => startResize(event, column.id))
      cell.append(button, grip)
      row.append(cell)
    }
  }
  function openColumnMenu(cell, column) {
    closeMenu()
    menu = column.id
    const box = cell.getBoundingClientRect()
    const panel = document.createElement('div')
    panel.className = 'colmenu'
    panel.style.top = `${box.bottom + 4}px`
    panel.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - 228))}px`
    const ascending = document.createElement('button')
    ascending.type = 'button'
    ascending.textContent = t('Aufsteigend')
    ascending.addEventListener('click', () => { sort = { key: column.id, dir: 1 }; closeMenu(); paintHead(); paintBody() })
    const descending = document.createElement('button')
    descending.type = 'button'
    descending.textContent = t('Absteigend')
    descending.addEventListener('click', () => { sort = { key: column.id, dir: -1 }; closeMenu(); paintHead(); paintBody() })
    const label = document.createElement('label')
    label.textContent = t('Filter')
    const field = document.createElement('input')
    field.className = 'colfilter'
    field.value = columnFilters[column.id] || ''
    const values = valueList(column)
    const list = document.createElement('div')
    list.className = 'colvalues'
    function paintValues() {
      const needle = field.value.trim().toLowerCase()
      const shown = values.filter(([text]) => !needle || text.toLowerCase().includes(needle))
      const excluded = hiddenValues[column.id] || new Set()
      list.innerHTML = ''
      const all = document.createElement('label')
      const allBox = document.createElement('input')
      allBox.type = 'checkbox'
      const visibleValues = shown.slice(0, 80)
      allBox.checked = visibleValues.every(([text]) => !excluded.has(text))
      allBox.addEventListener('change', () => {
        const next = hiddenValues[column.id] || new Set()
        for (const [text] of visibleValues) {
          if (allBox.checked) next.delete(text)
          else next.add(text)
        }
        hiddenValues[column.id] = next
        markFiltered()
        paintValues()
        paintBody()
      })
      const allText = document.createElement('span')
      allText.textContent = t('Alle Werte')
      all.append(allBox, allText)
      list.append(all)
      for (const [text, count] of visibleValues) {
        const row = document.createElement('label')
        const box = document.createElement('input')
        box.type = 'checkbox'
        box.checked = !excluded.has(text)
        box.addEventListener('change', () => {
          const next = hiddenValues[column.id] || new Set()
          if (box.checked) next.delete(text)
          else next.add(text)
          hiddenValues[column.id] = next
          markFiltered()
          paintBody()
          allBox.checked = visibleValues.every(([value]) => !next.has(value))
        })
        const name = document.createElement('span')
        name.textContent = text || '—'
        name.title = text
        const badge = document.createElement('b')
        badge.textContent = String(count)
        row.append(box, name, badge)
        list.append(row)
      }
      if (shown.length > visibleValues.length) {
        const more = document.createElement('div')
        more.className = 'more'
        more.textContent = t('Eingabe grenzt die Liste ein.')
        list.append(more)
      }
    }
    function markFiltered() {
      cell.classList.toggle('filtered', Boolean(field.value.trim() || hiddenValues[column.id]?.size))
    }
    field.addEventListener('input', () => {
      columnFilters[column.id] = field.value
      markFiltered()
      paintValues()
      paintBody()
    })
    label.append(field)
    panel.append(ascending, descending, label, list)
    paintValues()
    document.body.append(panel)
    field.focus()
  }
  function valueList(column) {
    const counts = new Map()
    for (const row of options.rows) {
      const text = String(column.text(row) ?? '')
      counts.set(text, (counts.get(text) || 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'de'))
  }
  function fillColumns(panel) {
    columns.forEach((column, index) => {
      const label = document.createElement('label')
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.checked = index === 0 || !hidden.includes(column.id)
      box.disabled = index === 0
      box.addEventListener('change', () => {
        hidden = box.checked ? hidden.filter((id) => id !== column.id) : [...hidden, column.id]
        localStorage.setItem(`${storage}.hidden`, JSON.stringify(hidden))
        paintHead()
        paintBody()
      })
      label.append(box, document.createTextNode(column.label))
      panel.append(label)
    })
    const all = document.createElement('button')
    all.type = 'button'
    all.textContent = t('Alle einblenden')
    all.addEventListener('click', () => {
      hidden = []
      localStorage.setItem(`${storage}.hidden`, '[]')
      paintHead()
      paintBody()
    })
    panel.append(all)
  }
  function fillFilters(panel) {
    for (const filter of filters) {
      const label = document.createElement('label')
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.checked = !hiddenFilters.includes(filter.id)
      box.addEventListener('change', () => {
        hiddenFilters = box.checked ? hiddenFilters.filter((id) => id !== filter.id) : [...hiddenFilters, filter.id]
        const count = label.querySelector('b')
        if (count) count.textContent = String(options.rows.filter(filter.test).length)
        paintBody()
      })
      const count = document.createElement('b')
      count.textContent = String(options.rows.filter(filter.test).length)
      label.append(box, document.createTextNode(filter.label), count)
      panel.append(label)
    }
    const all = document.createElement('button')
    all.type = 'button'
    all.textContent = t('Alle einblenden')
    all.addEventListener('click', () => {
      hiddenFilters = []
      panel.querySelectorAll('input').forEach((box) => { box.checked = true })
      paintBody()
    })
    panel.append(all)
  }
  function paintBody() {
    const body = container.querySelector('tbody')
    const rows = visibleRows()
    const shown = shownColumns()
    const table = container.querySelector('table')
    table.style.minWidth = `${shown.reduce((sum, column) => sum + (widths[column.id] || 160), 0)}px`
    container.querySelector('.mxcount').textContent = String(rows.length)
    body.innerHTML = rows.length ? '' : `<tr><td class="empty" colspan="${shown.length}">${options.empty || t('Keine Einträge.')}</td></tr>`
    for (const row of rows) {
      const tr = document.createElement('tr')
      for (const column of shown) {
        const td = document.createElement('td')
        const value = column.cell ? column.cell(row) : column.text(row)
        if (value instanceof Node) td.append(value)
        else if (column.id === 'status' || column.id === 'enabled') td.append(statusBadge(value))
        else td.textContent = value ?? ''
        tr.append(td)
      }
      if (options.onOpen) {
        tr.classList.add('pick')
        tr.addEventListener('click', () => options.onOpen(row, rows.indexOf(row), rows))
      }
      body.append(tr)
    }
  }
  paintHead()
  paintBody()
}

function statusBadge(value) {
  const text = String(value ?? '')
  const key = text.toLowerCase()
  const badge = document.createElement('span')
  const good = key === 'pass' || key === 'gelesen' || key === 'ja' || key === 'bestanden'
  const bad = key === 'fail' || key === 'error' || key === 'fehler' || key === 'lücke' || key === 'verweigert'
  badge.className = `badge ${good ? 'ok' : bad ? 'bad' : 'off'}`
  badge.textContent = text
  return badge
}

function esc(value) {
  return String(value ?? '').replace(/[&<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char])
}

function clip(text, max) {
  const value = String(text || '')
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

export function drawFlow(container, policy) {
  const nodes = [
    { id: 'policy', x: 270, y: 18, w: 240, h: 72, kicker: 'Policy', title: clip(policy.displayName, 36), sub: policy.state, tone: 'policy' },
    { id: 'who', x: 36, y: 168, w: 214, h: 68, kicker: t('Wer'), title: clip(policy.audience, 32), sub: t('Einschließen'), tone: '' },
    { id: 'where', x: 283, y: 168, w: 214, h: 68, kicker: t('Wo'), title: clip(policy.apps, 32), sub: t('Einschließen'), tone: '' },
    { id: 'when', x: 530, y: 168, w: 214, h: 68, kicker: t('Wann'), title: clip(policy.session === '—' ? 'Beliebig' : policy.session, 32), sub: t('Bedingungen'), tone: '' },
    { id: 'grant', x: 270, y: 312, w: 240, h: 68, kicker: t('Dann'), title: clip(policy.grant, 36), sub: 'Grant', tone: 'grant' },
  ]
  const edges = [['policy', 'who', t('Ziele')], ['policy', 'where', t('Gilt für')], ['policy', 'when', t('Wenn')], ['who', 'grant', ''], ['where', 'grant', ''], ['when', 'grant', '']]
  const byId = Object.fromEntries(nodes.map((node) => [node.id, node]))
  let zoom = 1
  let pan = { x: 0, y: 0 }
  let motion = true
  container.innerHTML = `<div class="flowboard"><div class="flowbar"><h2>${t('Policy Flow')}</h2><label class="motiontoggle">${t('Bewegung')}<button class="switch on" type="button"><i></i></button></label></div><div class="flowstage"><div class="zoombar"><button type="button" data-zoom="out">−</button><button type="button" class="pct" data-zoom="reset">100%</button><button type="button" data-zoom="+">+</button></div><svg class="flowgraph motion" viewBox="0 0 780 400"></svg></div></div>`
  const svg = container.querySelector('svg')
  const stage = container.querySelector('.flowstage')
  function anchor(node, side) {
    if (side === 'n') return { x: node.x + node.w / 2, y: node.y }
    return { x: node.x + node.w / 2, y: node.y + node.h }
  }
  function curve(from, to) {
    const start = anchor(from, 's')
    const end = anchor(to, 'n')
    const mid = (start.y + end.y) / 2
    return { path: `M ${start.x} ${start.y} C ${start.x} ${mid}, ${end.x} ${mid}, ${end.x} ${end.y}`, start, end }
  }
  function paint() {
    svg.setAttribute('class', motion ? 'flowgraph motion' : 'flowgraph')
    svg.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`
    container.querySelector('.pct').textContent = `${Math.round(zoom * 100)}%`
    svg.innerHTML = edges.map(([fromId, toId, label], index) => {
      const drawn = curve(byId[fromId], byId[toId])
      return `<g><path d="${drawn.path}" class="wire" /><text class="elabel" x="${(drawn.start.x + drawn.end.x) / 2}" y="${(drawn.start.y + drawn.end.y) / 2 - 6}">${esc(label)}</text>${motion ? `<circle r="3.2" class="pulse"><animateMotion dur="${2.1 + index * 0.18}s" repeatCount="indefinite" path="${drawn.path}" /></circle>` : ''}</g>`
    }).join('') + nodes.map((node) => `<g class="fnode ${node.tone}"><rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="10" /><text x="${node.x + 12}" y="${node.y + 18}" class="kicker">${esc(node.kicker)}</text><text x="${node.x + 12}" y="${node.y + 38}" class="title">${esc(node.title)}</text><text x="${node.x + 12}" y="${node.y + 54}" class="sub">${esc(node.sub || '')}</text></g>`).join('')
  }
  container.querySelector('.switch').addEventListener('click', (event) => {
    motion = !motion
    event.currentTarget.classList.toggle('on', motion)
    paint()
  })
  container.querySelector('[data-zoom="out"]').addEventListener('click', () => { zoom = Math.max(0.45, zoom * 0.8); paint() })
  container.querySelector('[data-zoom="+"]').addEventListener('click', () => { zoom = Math.min(2.8, zoom * 1.25); paint() })
  container.querySelector('[data-zoom="reset"]').addEventListener('click', () => { zoom = 1; pan = { x: 0, y: 0 }; paint() })
  let drag = null
  stage.addEventListener('pointerdown', (event) => {
    if (event.target.closest('.zoombar')) return
    drag = { x: event.clientX, y: event.clientY, pan: { ...pan } }
  })
  stage.addEventListener('pointermove', (event) => {
    if (!drag) return
    pan = { x: drag.pan.x + event.clientX - drag.x, y: drag.pan.y + event.clientY - drag.y }
    stage.classList.add('drag')
    paint()
  })
  stage.addEventListener('pointerup', () => { drag = null; stage.classList.remove('drag') })
  paint()
}
