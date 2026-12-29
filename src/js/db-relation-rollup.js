// ---- 관계형 ---------------------------------------------------------------------------
/** 이어진 행 id(지금 있는 대상 DB의 행만, 겹침 없이) */
function relIds(row, p) {
  const v = row.props && row.props[p.id]
  if (!Array.isArray(v) || !v.length) return []
  const pm = pageMap(), out = []
  for (const id of v) { const q = pm.get(id); if (q && q.parent === p.db && !q.tpl && !out.includes(id)) out.push(id) }
  return out
}
const relRows = (row, p) => { const pm = pageMap(); return relIds(row, p).map((id) => pm.get(id)) }
/** 관계 칩 클릭: 대상 행을 그 행의 데이터베이스 설정대로(기본은 옆 창) 연다. Ctrl/⌘/Shift+클릭은 브라우저 기본 동작. */
function relChipClick(e, rowId) {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return
  const row = pageById(rowId)
  if (!row) return
  e.preventDefault(); e.stopPropagation()
  closePop()
  openRow(rowId, { dbId: row.parent, viewId: '' })
}
/** 양방향일 때 대상 DB의 짝 속성 */
function pairOf(p) {
  const t = dbPageOf(p.db), q = t && p.pair ? propById(t, p.pair) : null
  return q && q.type === 'relation' ? q : null
}
function relListEdit(row, p, id, add) {
  if (!isObj(row.props)) row.props = {}
  const cur = Array.isArray(row.props[p.id]) ? row.props[p.id] : []
  const nv = add ? (cur.includes(id) ? cur : [...cur, id]) : cur.filter((x) => x !== id)
  if (nv.length) row.props[p.id] = nv; else delete row.props[p.id]
}
/** 관계 값을 바꾸고, 양방향이면 상대 행의 짝 속성도 맞춘다 */
function setRelation(row, p, ids) {
  ids = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => { const q = typeof id === 'string' && pageById(id); return q && q.parent === p.db }))]
  if (!isObj(row.props)) row.props = {}
  ids = hierGuard(row, p, ids) // 하위 항목(상위는 하나, 순환 금지) · 종속성(순환 금지)
  const old = Array.isArray(row.props[p.id]) ? row.props[p.id] : []
  const single = ids.length > 0 && subParentProp(row, p) // 하위 항목의 "상위"는 하나뿐: 새 상위를 고르면 휴지통에 있는 옛 상위와의 연결은 놓는다
  const kept = single ? [] : old.filter((id) => !ids.includes(id) && isTrashed(id)) // 휴지통에 있는 행과의 연결은 보이지 않을 뿐 남겨 둔다(복원하면 되살아난다)
  if (ids.length + kept.length) row.props[p.id] = [...ids, ...kept]; else delete row.props[p.id]
  const q = pairOf(p)
  if (q) {
    for (const id of old) if (!ids.includes(id)) { const o = pageById(id); if (o) relListEdit(o, q, row.id, false) }
    for (const id of ids) if (!old.includes(id)) relListEdit(pageById(id), q, row.id, true)
  }
  dbCacheClear()
}
/** 양방향으로: 대상 DB에 짝 속성을 만들고 지금까지의 연결을 거꾸로도 적는다 */
function pairRelation(dbp, p) {
  const t = dbPageOf(p.db)
  if (!t || pairOf(p)) return
  const names = new Set(t.db.props.map((x) => x.name))
  const base = t === dbp ? tt('{name} (역방향)', { name: p.name }) : dbp.title || tt('관계형')
  let name = base
  for (let n = 2; names.has(name); n++) name = `${base} ${n}`
  const q = { id: uid('c'), name, type: 'relation', db: dbp.id, pair: p.id }
  t.db.props.push(q)
  p.pair = q.id
  for (const r of dbRows(dbp)) for (const id of Array.isArray(r.props && r.props[p.id]) ? r.props[p.id] : []) { const o = pageById(id); if (o && o.parent === t.id) relListEdit(o, q, r.id, true) }
  dbCacheClear()
}
/** 양방향 끊기. removeOther면 짝 속성을 지우고, 아니면 한쪽 방향 관계로 남긴다. */
function unpairRelation(dbp, p, removeOther) {
  const q = pairOf(p), t = dbPageOf(p.db)
  delete p.pair
  if (!q || q === p) return
  delete q.pair
  if (removeOther) deleteProp(t.id, q.id)
}
function setRelationTarget(dbp, p, targetId) {
  if (p.db === targetId || !dbPageOf(targetId)) return
  unpairRelation(dbp, p, true)
  for (const r of dbRows(dbp)) if (r.props) delete r.props[p.id]
  p.db = targetId
  dbCacheClear()
}
/** 지워지는 페이지(doomed: id Set)를 가리키던 관계 값을 치운다(commit 안에서 부른다) */
function purgeRelations(doomed) {
  const rel = new Map()
  for (const d of S.doc.pages) { if (!d.db || doomed.has(d.id)) continue; const ps = d.db.props.filter((p) => p.type === 'relation'); if (ps.length) rel.set(d.id, ps) }
  if (!rel.size) return
  for (const r of S.doc.pages) {
    const ps = isObj(r.props) && rel.get(r.parent)
    if (!ps || doomed.has(r.id)) continue
    for (const p of ps) {
      const v = r.props[p.id]
      if (!Array.isArray(v) || !v.some((id) => doomed.has(id))) continue
      const nv = v.filter((id) => !doomed.has(id))
      if (nv.length) r.props[p.id] = nv; else delete r.props[p.id]
    }
  }
}
/** 이 속성이 그 행의 DB에서 하위 항목의 "상위 항목" 속성인가(값이 하나뿐인 관계형) */
function subParentProp(row, p) {
  const d = dbPageOf(row.parent), s = d && isObj(d.db.subitems) ? subCfg(d) : null
  return !!s && s.pp === p
}
/** 휴지통에서 돌아온 페이지들(commit 안에서): 행이면 ID 번호는 그대로 두고(없는 것만 매긴다), 양방향 관계의 상대 쪽에 다시 적는다.
 *  하위 항목: 상위는 하나뿐이므로, 그사이 다른 상위를 얻은 행은 돌아온 행의 하위로 되돌리지 않는다. */
function afterRowsRestored(pages) {
  for (const r of pages) {
    const d = !r.tpl && dbPageOf(r.parent)
    if (!d) continue
    if (!isObj(r.props)) r.props = {}
    const sub = isObj(d.db.subitems) ? subCfg(d) : null
    const liveRow = (id) => { const o = pageById(id); return o && o.parent === d.id && !o.tpl ? o : null }
    if (sub && Array.isArray(r.props[sub.pp.id])) { // 돌아온 행의 상위: 살아 있는 첫 행 하나(휴지통에 있는 상위는 남겨 둔다)
      const v = r.props[sub.pp.id], one = v.filter((id) => id !== r.id && liveRow(id)).slice(0, 1)
      const nv = one.length ? one : v.filter((id) => isTrashed(id)).slice(0, 1)
      if (nv.length) r.props[sub.pp.id] = nv; else delete r.props[sub.pp.id]
    }
    if (sub && Array.isArray(r.props[sub.cp.id])) { // 돌아온 행의 하위: 다른 (살아 있는) 상위를 얻은 행은 뺀다
      const nv = r.props[sub.cp.id].filter((id) => {
        const c = liveRow(id)
        if (!c) return isTrashed(id)
        const ups = isObj(c.props) && Array.isArray(c.props[sub.pp.id]) ? c.props[sub.pp.id] : []
        if (ups.some((u) => u !== r.id && liveRow(u))) { relListEdit(c, sub.pp, r.id, false); return false }
        c.props = isObj(c.props) ? c.props : {}
        c.props[sub.pp.id] = [r.id]
        return true
      })
      if (nv.length) r.props[sub.cp.id] = nv; else delete r.props[sub.cp.id]
    }
    for (const p of d.db.props) {
      if (p.type === 'unique_id' && !Number.isInteger(r.props[p.id])) assignUniqueIds(d, [r], p)
      if (p.type !== 'relation' || !Array.isArray(r.props[p.id]) || (sub && p === sub.cp)) continue
      const q = pairOf(p)
      if (q) for (const id of r.props[p.id]) { const o = pageById(id); if (o && o.parent === p.db && !o.tpl) relListEdit(o, q, r.id, true) }
    }
  }
  dbCacheClear()
}
/** 새로 들어온 행(추가·복제·CSV): ID 번호를 새로 매기고, 양방향 관계의 상대 쪽에 이 행을 적는다 */
function afterRowInsert(dbp, row, { fillDefaults = true } = {}) {
  if (!isObj(row.props)) row.props = {}
  if (row.tpl) { for (const p of dbp.db.props) if (p.type === 'unique_id') delete row.props[p.id]; return } // 행 템플릿: 번호를 매기지 않고, 관계의 상대 쪽에도 적지 않는다
  assignUniqueIds(dbp, [row])
  hierOnInsert(dbp, row)
  for (const p of dbp.db.props) {
    if (fillDefaults && p.type === 'status' && p.defaultOption) fillStatusDefault(row, p)
    if (p.type !== 'relation' || !Array.isArray(row.props[p.id])) continue
    const q = pairOf(p)
    if (q) for (const id of row.props[p.id]) { const o = pageById(id); if (o && o.parent === p.db) relListEdit(o, q, row.id, true) }
  }
  dbCacheClear()
}
/** 페이지 복제(duplicatePage) 뒤처리 — commit 안에서, 사본을 문서에 넣은 다음 부른다. idMap: 원본 페이지 id → 사본 id.
 *  함께 복제된 DB끼리의 관계는 사본끼리 잇고, 복제되지 않은 DB와의 양방향은 한쪽 방향으로 남긴다. 행만 복제했으면 ID를 새로 매긴다. */
function dbFixCopies(idMap) {
  const copies = [...idMap.values()].map((id) => pageById(id)).filter(Boolean)
  const fresh = new Set(copies.map((c) => c.id))
  for (const c of copies) {
    if (!c.db) continue
    for (const v of c.db.views) if (Array.isArray(v.subOpen)) v.subOpen = v.subOpen.map((id) => idMap.get(id) || id) // 하위 항목의 펼침 상태도 사본의 행으로
  }
  for (const c of copies) { // 링크된 보기(블록에 든 보기)의 펼침 상태: 대상 DB도 같이 복제됐을 때만
    if (Array.isArray(c.blocks)) for (const b of c.blocks) if (b.type === 'database' && Array.isArray(b.views)) for (const v of b.views) if (isObj(v) && fresh.has(viewSrc(b, v)) && Array.isArray(v.subOpen)) v.subOpen = v.subOpen.map((id) => idMap.get(id) || id)
  }
  for (const c of copies) {
    if (!c.db) continue
    for (const p of c.db.props) {
      if (p.type !== 'relation') continue
      if (idMap.has(p.db)) p.db = idMap.get(p.db); else delete p.pair
    }
    c.db.props = btnRemapProps(c.db.props, (id) => idMap.get(id) || id) // 버튼 단계: 함께 복제된 DB · 행은 사본으로
    if (isObj(c.db.layout)) c.db.layout = rowLayoutRemapped(c.db.layout, (id) => idMap.get(id) || id) // 레이아웃 탭: 함께 복제된 DB는 사본으로
  }
  const plgRef = (id) => idMap.get(id) || id // 커스텀 블록 · 보기의 데이터 연결도 사본으로
  for (const c of copies) { if (Array.isArray(c.blocks)) c.blocks = c.blocks.map((b) => plgNodeMapped(b, plgRef)); if (c.db) c.db.views = c.db.views.map((v) => plgNodeMapped(v, plgRef)) }
  for (const c of copies) for (const b of btnBlocksOf(c)) b.actions = btnRemapSteps(b.actions, (id) => idMap.get(id) || id) // 버튼 블록의 단계도
  for (const c of copies) {
    const d = dbPageOf(c.parent)
    if (!d || !isObj(c.props)) continue
    for (const p of d.db.props) if (p.type === 'relation' && Array.isArray(c.props[p.id])) c.props[p.id] = c.props[p.id].map((id) => (fresh.has(d.id) && idMap.get(id)) || id)
    if (!fresh.has(d.id)) afterRowInsert(d, c, { fillDefaults: false }) // 같은 DB 안에 행만 복제
  }
  dbCacheClear()
}

// ---- 롤업 ----------------------------------------------------------------------------
const rollupKind = (p) => (p.calc === 'show' || p.calc === 'show_unique' || !ROLLUP_CALCS[p.calc] ? 'text' : p.calc === 'earliest' || p.calc === 'latest' ? 'date' : 'number')
/** 롤업이 가리키는 것: { rel: 관계형 속성, t: 대상 DB 페이지, tp: 대상 속성 }. 설정이 덜 됐으면 null. */
function rollupParts(dbp, p) {
  const rel = dbp && propById(dbp, p.rel)
  if (!rel || rel.type !== 'relation') return null
  const t = dbPageOf(rel.db)
  if (!t) return null
  return { rel, t, tp: propById(t, p.target) || propById(t, 'title') }
}
/** 롤업 계산 → { kind: 'list' | 'number' | 'date', value } (list는 글자 배열, 비면 null) */
function rollupRaw(row, p, dbp = dbPageOf(row.parent)) {
  const c = dbCache(), key = row.id + '|' + p.id
  if (c.vals.has(key)) return c.vals.get(key)
  const kind = rollupKind(p) === 'text' ? 'list' : rollupKind(p)
  let out = { kind, value: kind === 'list' ? [] : null }
  if (c.stack.has(key)) return out // 순환 참조
  c.stack.add(key)
  try { out = { kind, value: rollupCompute(row, p, dbp) } } catch { /* 빈 값으로 */ } finally { c.stack.delete(key) }
  c.vals.set(key, out)
  return out
}
function rollupCompute(row, p, dbp) {
  const parts = rollupParts(dbp, p), calc = ROLLUP_CALCS[p.calc] ? p.calc : 'show'
  if (!parts) return calc === 'show' || calc === 'show_unique' ? [] : null
  const { rel, tp } = parts
  const rows = relRows(row, rel), n = rows.length
  const items = () => rows.flatMap((r) => valItems(r, tp))
  const filled = () => rows.filter((r) => !isEmptyVal(r, tp)).length
  const checked = () => rows.filter((r) => (effType(tp) === 'checkbox' ? !!propVal(r, tp) : !isEmptyVal(r, tp))).length
  const pct = (a) => (n ? Math.round((a / n) * 1000) / 10 : null)
  const nums = () => rows.map((r) => valNum(r, tp)).filter((x) => x != null)
  const dates = () => rows.map((r) => valDate(r, tp)).filter(Boolean)
  const tidy = (x) => +x.toFixed(10)
  switch (calc) {
    case 'show': return items()
    case 'show_unique': return [...new Set(items())]
    case 'count': return n
    case 'count_values': return items().length
    case 'unique': return new Set(items()).size
    case 'empty': return n - filled()
    case 'not_empty': return filled()
    case 'percent_empty': return pct(n - filled())
    case 'percent_not_empty': return pct(filled())
    case 'checked': return checked()
    case 'unchecked': return n - checked()
    case 'percent_checked': return pct(checked())
    case 'percent_unchecked': return pct(n - checked())
    case 'percent_done': return pct(rows.filter((r) => valDone(r, tp)).length) // 완료 비율(상태의 완료 그룹 · 체크)
    case 'earliest': { const d = dates().map((x) => x.start).sort(); return d.length ? d[0] : null }
    case 'latest': { const d = dates().map((x) => x.end || x.start).sort(); return d.length ? d[d.length - 1] : null }
    case 'date_range': { const d = dates(); if (!d.length) return null; const a = d.map((x) => x.start).sort()[0], b = d.map((x) => x.end || x.start).sort().pop(); return dayDiff(b, a) }
  }
  const xs = nums()
  if (calc === 'sum') return n ? tidy(xs.reduce((a, b) => a + b, 0)) : null
  if (!xs.length) return null
  xs.sort((a, b) => a - b)
  switch (calc) {
    case 'avg': return tidy(xs.reduce((a, b) => a + b, 0) / xs.length)
    case 'median': return tidy(xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2)
    case 'min': return xs[0]
    case 'max': return xs[xs.length - 1]
    case 'range': return tidy(xs[xs.length - 1] - xs[0])
  }
  return null
}
/** "원본 표시"에서 대상이 선택·상태면 알약으로 */
function rollupPills(row, p) {
  const parts = rollupParts(dbPageOf(row.parent), p)
  if (!parts || !OPTION_TYPES.has(parts.tp.type)) return null
  const names = rollupRaw(row, p).value
  return h('span', { class: 'pills' }, names.map((n) => parts.tp.options.find((o) => o.name === n)).filter(Boolean).map((o) => pill(o, parts.tp.type === 'status')))
}

