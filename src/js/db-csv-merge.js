// ---- CSV 합치기 (기존 DB에) ---------------------------------------------------------------
const csvKeyOfRaw = (p, raw) => {
  raw = str(raw).trim()
  if (!raw) return ''
  if (p.type === 'number') { const n = parseNum(raw, p.format); return n == null ? raw : String(n) }
  if (p.type === 'date') return normDateVal(fromText(p, raw)) || parseDateLoose(raw) || raw
  return raw.toLowerCase()
}
const csvKeyOfRow = (row, p) => {
  const v = propVal(row, p)
  if (p.type === 'number') return v == null || v === '' ? '' : String(v)
  if (p.type === 'date') return normDateVal(v) || str(v)
  return valText(row, p).trim().toLowerCase()
}
/** 열-속성 매핑 화면 → 모드 → 미리보기 요약 → 적용(실행 취소 한 번) */
async function mergeCsv(dbId, text) {
  const table = parseCsv(text), dbp0 = dbPageOf(dbId)
  if (!dbp0 || dbLockGuard(dbId)) return
  if (table.length < 2) { toast(tt('합칠 행이 없습니다 (첫 줄은 속성 이름이어야 합니다)')); return }
  const [head, ...body] = table
  const targets = dbp0.db.props.filter((p) => p.type === 'title' || editableProp(p))
  // 자동 매칭: 이름이 같은 속성 → (제목이 아직 안 잡혔으면) 이름/Name/제목/Title 열 → 나머지는 새 속성
  const st = { map: [], mode: 'upsert', key: 'title' }
  const used = new Set()
  head.forEach((name, ci) => {
    const nm = name.trim().toLowerCase()
    const p = targets.find((x) => !used.has(x.id) && x.name.trim().toLowerCase() === nm)
    st.map[ci] = p ? p.id : ''
    if (p) used.add(p.id)
  })
  if (!used.has('title')) { const ci = head.findIndex((x, i) => !st.map[i] && /^(name|이름|제목|title)$/i.test(x.trim())); if (ci >= 0) { st.map[ci] = 'title'; used.add('title') } }
  head.forEach((name, ci) => { if (!st.map[ci]) st.map[ci] = name.trim() ? '+' : '' })
  const keyChoices = () => [...new Set(st.map.filter((m) => m && m !== '+'))].map((id) => propById(dbp0, id)).filter(Boolean)
  const plan = () => {
    const keys = keyChoices()
    const kp = st.mode === 'upsert' ? keys.find((p) => p.id === st.key) || keys[0] || null : null
    const kc = kp ? st.map.lastIndexOf(kp.id) : -1
    const seen = new Set(kp ? dbRows(dbp0).map((r) => csvKeyOfRow(r, kp)).filter(Boolean) : [])
    let add = 0, update = 0
    for (const r of body) { const k = kp ? csvKeyOfRaw(kp, r[kc]) : ''; if (k && seen.has(k)) update++; else { add++; if (k) seen.add(k) } }
    return { kp, kc, add, update, fresh: st.map.filter((m) => m === '+').length, skipped: st.map.filter((m) => !m).length }
  }
  const box = h('div', { class: 'csvm' })
  const paint = () => {
    const pl = plan(), keys = keyChoices()
    const rows = head.map((name, ci) => {
      const sample = body.map((r) => str(r[ci]).trim()).find(Boolean) || ''
      const sel = popSel([['', tt('— 무시 —')], ['+', tt('새 속성으로 만들기'), 'plus'], ...targets.map((p) => [p.id, p.name, (DB_TYPES[p.type] || {}).icon])], st.map[ci], (v) => { st.map[ci] = v; paint() })
      return h('div', { class: 'mrow' }, h('div', { class: 'col' }, h('b', null, name.trim() || tt('열 {n}', { n: ci + 1 })), sample ? h('small', null, sample) : null), h('span', { class: 'ar' }, svgIcon('arrow-right')), sel)
    })
    const radio = (val, label) => {
      const r = h('input', { type: 'radio', name: 'csvm-mode' })
      r.checked = st.mode === val
      r.addEventListener('change', () => { st.mode = val; paint() })
      return h('label', { class: 'mode' }, r, label)
    }
    const dup = st.map.some((m, i) => m && m !== '+' && st.map.indexOf(m) !== i)
    box.replaceChildren(...[
      h('div', { class: 'sec' }, tt('열 → 속성 ({n}개 행)', { n: body.length })), h('div', { class: 'map' }, rows),
      dup ? h('div', { class: 'warn' }, tt('같은 속성에 여러 열이 연결되어 있습니다. 뒤쪽 열의 값이 남습니다.')) : null,
      h('div', { class: 'sec' }, tt('방식')),
      radio('append', tt('행 추가만')),
      radio('upsert', [tt('키 속성이 같은 행은 갱신하고, 없으면 추가') + ' ', keys.length ? popSel(keys.map((p) => [p.id, p.name]), pl.kp ? pl.kp.id : '', (v) => { st.key = v; st.mode = 'upsert'; paint() }) : h('span', { class: 'faint' }, tt('(연결된 기존 속성이 없어 모두 추가됩니다)'))]),
      h('div', { class: 'sum' }, tt('추가 {add}개 · 갱신 {update}개', { add: pl.add, update: pl.update }), pl.fresh ? ' · ' + tt('새 속성 {n}개', { n: pl.fresh }) : '', pl.skipped ? ' · ' + tt('무시하는 열 {n}개', { n: pl.skipped }) : ''),
      h('div', { class: 'faint note' }, tt('갱신할 때 CSV의 빈 칸은 기존 값을 지우지 않습니다. 선택 속성에 없는 옵션은 자동으로 추가됩니다.')),
    ].filter(Boolean))
  }
  paint()
  const ok = await modal({ title: tt('CSV 합치기'), body: box, actions: [{ label: tt('취소') }, { label: tt('적용'), value: true, primary: true }] })
  if (!ok) return
  const pl = plan()
  let add = 0, update = 0
  dbCommit(() => {
    const dbp = dbPageOf(dbId)
    if (!dbp) return
    const cols = st.map.map((m, ci) => {
      if (!m) return null
      if (m !== '+') return propById(dbp, m) || null
      const p = { id: uid('c'), name: head[ci].trim() || tt('열 {n}', { n: ci + 1 }), type: inferType(body.map((r) => r[ci] ?? '')) }
      if (OPTION_TYPES.has(p.type)) p.options = []
      if (p.type === 'number') p.format = 'number'
      dbp.db.props.push(p)
      return p
    })
    const kp = pl.kp && propById(dbp, pl.kp.id)
    const index = new Map()
    if (kp) for (const r of dbRows(dbp)) { const k = csvKeyOfRow(r, kp); if (k && !index.has(k)) index.set(k, r) }
    const desc = pageDescendants(dbId)
    let after = desc.length ? desc[desc.length - 1].id : null
    for (const r of body) {
      const k = kp ? csvKeyOfRaw(kp, r[pl.kc]) : ''
      let row = k ? index.get(k) : null
      if (row) update++
      else {
        row = newRowPage(dbId)
        insertRowPage(dbId, row, after)
        after = row.id
        if (k) index.set(k, row)
        add++
      }
      cols.forEach((p, ci) => {
        const raw = str(r[ci]).trim()
        if (!p || !raw) return
        if (p.type === 'title') setPropVal(row, p, raw)
        else { const v = p.type === 'date' && parseDateUnit(raw) ? raw : fromText(p, raw); if (v != null && v !== '') setPropVal(row, p, v) } // 단위 날짜 글자는 setPropVal이 기간 + 단위로
      })
    }
  })
  toast(tt('CSV를 합쳤습니다: 추가 {add}개 · 갱신 {update}개 (Ctrl+Z로 되돌리기)', { add, update }))
}

