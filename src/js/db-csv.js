// ---- CSV -------------------------------------------------------------------------
function parseCsv(text) {
  text = str(text).replace(/^\uFEFF/, '')
  const firstLine = text.slice(0, text.search(/\r?\n|$/))
  const sep = (firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length ? '\t' : ','
  const rows = []
  let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c }
    else if (c === '"' && cell === '') q = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((x) => x.trim() !== ''))
}
function inferType(vals) {
  const xs = vals.map((v) => str(v).trim()).filter(Boolean)
  if (!xs.length) return 'text'
  if (xs.every((v) => /^-?[\d,]*\.?\d+%?$/.test(v.replace(/[₩$\s]/g, '')))) return 'number'
  if (UI_NUM_DEC === ',' && xs.every((v) => /^[-+]?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?%?$/.test(v.replace(/[₩$\s]/g, '')))) return 'number' // 1.234,5
  if (xs.every((v) => /^(yes|no|true|false|y|n|✓|✔|예|아니요|checked|unchecked)$/i.test(v))) return 'checkbox'
  if (xs.every((v) => parseDateLoose(v))) return 'date'
  if (xs.every((v) => /^https?:\/\/\S+$/i.test(v))) return 'url'
  if (xs.every((v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v))) return 'email'
  const parts = xs.flatMap((v) => v.split(/\s*,\s*/))
  if (xs.some((v) => /,\s/.test(v)) && parts.every((s) => s.length <= 30) && new Set(parts).size <= Math.max(12, xs.length)) return 'multi_select'
  const distinct = new Set(xs)
  if (xs.length >= 3 && distinct.size <= Math.max(2, Math.min(20, Math.ceil(xs.length / 2))) && xs.every((v) => v.length <= 40)) return 'select'
  return 'text'
}
/** CSV 첫 줄은 속성 이름. "이름/Name/제목/Title" 열(없으면 첫 열)이 제목이 된다. 같은 이름의 속성이 있으면 거기에 넣는다.
 *  fresh: CSV로 새로 만든 표 — 제목 속성 이름도 CSV를 따른다. */
function importCsv(dbId, text, { fresh = false } = {}) {
  const table = parseCsv(text)
  if (table.length < 2) { toast(tt('가져올 행이 없습니다 (첫 줄은 속성 이름이어야 합니다)')); return 0 }
  const [head, ...body] = table
  let n = 0
  dbCommit(() => {
    const dbp = dbPageOf(dbId), db = dbp.db
    let tc = head.findIndex((x) => /^(name|이름|제목|title)$/i.test(x.trim()))
    if (tc < 0) tc = 0
    const map = head.map((name, ci) => {
      if (ci === tc) { const t = propById(dbp, 'title'); if (fresh && name.trim()) t.name = name.trim(); return t }
      const nm = name.trim() || tt('열 {n}', { n: ci + 1 })
      let p = db.props.find((x) => x.name === nm && x.type !== 'title')
      if (!p) {
        p = { id: uid('c'), name: nm, type: inferType(body.map((r) => r[ci] ?? '')) }
        if (OPTION_TYPES.has(p.type)) p.options = []
        if (p.type === 'number') p.format = 'number'
        db.props.push(p)
      }
      return p
    })
    let after = null
    const desc = pageDescendants(dbId)
    if (desc.length) after = desc[desc.length - 1].id
    for (const r of body) {
      const row = newRowPage(dbId)
      map.forEach((p, ci) => { const raw = str(r[ci]).trim(); if (!raw) return; if (p.type === 'title') row.title = raw; else if (p.type === 'date' && parseDateUnit(raw)) dateValInto(row, p, raw); else { const v = fromText(p, raw); if (v != null && v !== '' && v !== false && !(Array.isArray(v) && !v.length)) row.props[p.id] = v } })
      insertRowPage(dbId, row, after)
      after = row.id
      n++
    }
  })
  toast(tt('{n}개 행을 가져왔습니다', { n }))
  return n
}
function csvOf(dbId, viewId) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId) || dbp.db.views[0]
  const props = dbp.db.props.filter((p) => p.type !== 'button')
  const cell = (s) => (/[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s)
  const text = (r, p) => {
    const v = propVal(r, p), t = effType(p)
    if (t === 'checkbox') return v ? 'Yes' : 'No'
    if (t === 'date') return (p.type === 'date' && dateUnitOf(r, p) && dateUnitIso(dateUnitOf(r, p), dateRange(v).start)) || str(v).replace('/', ' → ') // 기간은 "시작 → 끝" (가져올 때 다시 기간으로 읽는다), 단위 날짜는 2027-W33 · 2027-06 · 2027-Q3 · 2026
    if (t === 'number') return v == null ? '' : String(v) + (p.type === 'rollup' && str(p.calc).startsWith('percent') ? '%' : '')
    if (t === 'files') return v.map((f) => (f.src.startsWith('asset:') ? f.name : f.src)).join(', ')
    return valText(r, p)
  }
  return [props.map((p) => cell(p.name)).join(','), ...viewRows(dbp, view, '').map((r) => props.map((p) => cell(text(r, p))).join(','))].join('\r\n')
}
function exportCsv(dbId, viewId) {
  const dbp = dbPageOf(dbId)
  const base = (dbp.title || tt('데이터베이스')).replace(/[\\/:*?"<>|]/g, '_')
  saveText(base + '.csv', '\uFEFF' + csvOf(dbId, viewId), 'text/csv;charset=utf-8')
}
function saveText(name, text, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
function pickFile(accept, cb) {
  const input = h('input', { type: 'file', accept, style: 'display:none' })
  input.addEventListener('change', async () => { const f = input.files && input.files[0]; input.remove(); if (f) cb(await f.text(), f) })
  document.body.append(input)
  input.click()
}

// ---- 내보내기 (Markdown · HTML) ----------------------------------------------------------
function dbTable(dbp, lk = '') {
  const view = activeView(dbp, lk), props = visibleProps(dbp, view).filter((p) => p.type !== 'button'), rows = viewRows(dbp, view, '')
  return { props, rows: subSeq(dbp, view, rows, true, { all: true }).map((s) => props.map((p) => (p.type === 'title' && s.depth ? '　'.repeat(s.depth - 1) + '└ ' : '') + valText(s.r, p))) } // 하위 항목은 들여 쓴다
}
function dbToMarkdown(dbp, lk = '') {
  const { props, rows } = dbTable(dbp, lk)
  const esc = (s) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')
  return [`| ${props.map((p) => esc(p.name)).join(' | ')} |`, `| ${props.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(esc).join(' | ')} |`)].join('\n')
}
function dbToHtml(dbp, lk = '') {
  const { props, rows } = dbTable(dbp, lk)
  return `<table><thead><tr>${props.map((p) => `<th>${escapeHtml(p.name)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
}
/** 검색 색인(Ctrl+P)에 보태는 행의 속성 글자: " 속성: 값 · 속성: 값" */
function rowSearchText(page) {
  const dbp = page.parent && dbPageOf(page.parent)
  if (!dbp) return ''
  const parts = dbp.db.props.filter((p) => p.type !== 'title' && p.type !== 'button' && effType(p) !== 'checkbox').map((p) => { const t = valText(page, p); return t ? `${p.name}: ${t}` : '' }).filter(Boolean)
  return parts.length ? ' ' + parts.join(' · ') : ''
}
function rowPropsMarkdown(row) {
  const dbp = dbPageOf(row.parent)
  if (!dbp) return ''
  const md = (p) => (p.type === 'files' ? fileList(row, p).map((f) => (f.src.startsWith('asset:') ? f.name : `[${f.name}](${f.src})`)).join(', ') : valText(row, p))
  return dbp.db.props.filter((p) => p.type !== 'title' && p.type !== 'button' && !isEmptyVal(row, p)).map((p) => `- **${p.name}**: ${md(p)}`).join('\n')
}

