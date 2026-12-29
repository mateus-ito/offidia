// ---- 그룹화 · 하위 그룹 ----------------------------------------------------------
// view.group / view.subGroup = 속성 id. view.groupCfg / view.subGroupCfg = { by, step, weekStart, sort, hideEmpty, collapsed: [키], hidden: [키] }
//  - by: 날짜는 단위(relative·day·week·month·year), 글자는 'alpha'(첫 글자). step: 숫자 구간 크기(없으면 값 그대로).
//  - weekStart: by가 week일 때 주의 시작 요일, 1 = 월요일(없으면 일요일). 노션처럼 보기에 저장한다: 주 그룹 키(그 주 첫날)가
//    접기 · 숨기기로 문서에 남으므로 보는 사람의 설정에 따라 바뀌면 안 된다. 새로 "주"를 고를 때만 이 브라우저 설정(UI_WEEK_START)을 따른다.
//  - 속성 유형을 직접 가리지 않고 opKind(필터와 같은 갈래)와 값 헬퍼(propVal·valText·fromText)를 거친다.
const GROUP_VIEWS = new Set(['table', 'board', 'list', 'gallery', 'timeline']) // 타임라인은 그룹만(하위 그룹 없음)
const GROUP_DATE_UNITS = [['relative', tt('상대 날짜')], ['day', tt('일', null, 'unit')], ['week', tt('주', null, 'unit')], ['month', tt('월', null, 'unit')], ['year', tt('년', null, 'unit')]]
const GROUP_TEXT_MODES = [['exact', tt('값 그대로')], ['alpha', tt('첫 글자')]]
const GROUP_SORTS = [['', tt('기본 순서')], ['asc', tt('오름차순')], ['desc', tt('내림차순')]]
// 상대 날짜 묶음: [화면 이름, 정렬용 날짜(오늘+n), 이 그룹으로 옮길 때의 날짜(오늘+n)]. 그룹 키(저장 값)는 last30 같은 영어 키다.
const GROUP_REL = { last30: [tt('지난 30일'), -30, -30], last7: [tt('지난 7일'), -7, -7], yesterday: [tt('어제'), -1, -1], today: [tt('오늘'), 0, 0], tomorrow: [tt('내일'), 1, 1], next7: [tt('다음 7일'), 2, 7], next30: [tt('다음 30일'), 8, 30] }
const GROUP_TEXT_WRITE = new Set(['title', 'text', 'url', 'email', 'phone']) // 그룹 이름을 그대로 값으로 써도 되는 유형
const DBG = { fold: new Map(), dragAt: 0 } // 문서에 넣지 않는 상태: 보기 모드에서 접은 그룹, 끌기를 끝낸 시각
const dayShift = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d) }
const dateUnit = (cfg) => (GROUP_DATE_UNITS.some(([k]) => k === cfg.by) ? cfg.by : 'relative')
/** 주로 묶을 때의 시작 요일(0 일요일 · 1 월요일) */
const groupWeekStart = (cfg) => (cfg && cfg.weekStart === 1 ? 1 : 0)
/** 숫자로 읽기(없거나 숫자가 아니면 null) */
function numOf(row, p) {
  const v = propVal(row, p)
  if (v == null || v === '' || typeof v === 'boolean' || typeof v === 'object') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
/** 날짜(YYYY-MM-DD)로 읽기. 기간('시작/끝')은 시작 날짜. valDate의 얇은 별칭 */
function dateOf(row, p) {
  const r = valDate(row, p)
  return r ? datePart(r.start) : datePart(propVal(row, p))
}
/** 기간의 끝 날짜(YYYY-MM-DD). 기간이 아니면 시작 날짜와 같다 */
function dateEndOf(row, p) {
  const r = valDate(row, p)
  return r ? datePart(r.end || r.start) : datePart(propVal(row, p))
}
/** 상태 속성을 상태 그룹(할 일·진행 중·완료)으로 묶는가: groupCfg.by === 'group' */
const byStatusGroup = (p, cfg) => !!p && p.type === 'status' && !!cfg && cfg.by === 'group'
/** 날짜 → 그룹 키. 주는 그 주 첫날(ws: 시작 요일 0 일요일 · 1 월요일) */
function dateGroupKey(d, by, ws = 0) {
  const [y, m, dd] = d.split('-').map(Number)
  if (by === 'day') return d
  if (by === 'year') return d.slice(0, 4)
  if (by === 'week') { const t = new Date(y, m - 1, dd); t.setDate(t.getDate() - weekPos(t.getDay(), ws)); return ymd(t) }
  if (by === 'relative') {
    const now = new Date(), n = Math.round((Date.UTC(y, m - 1, dd) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5)
    if (n === 0) return 'today'
    if (n === 1) return 'tomorrow'
    if (n === -1) return 'yesterday'
    if (n > 1 && n <= 7) return 'next7'
    if (n < -1 && n >= -7) return 'last7'
    if (n > 7 && n <= 30) return 'next30'
    if (n < -7 && n >= -30) return 'last30'
  }
  return d.slice(0, 7)
}
function dateGroupLabel(key, by) {
  if (GROUP_REL[key]) return GROUP_REL[key][0]
  if (/^\d{4}$/.test(key)) return fmtYear(+key)
  if (/^\d{4}-\d{2}$/.test(key)) return fmtYM(+key.slice(0, 4), +key.slice(5))
  return by === 'week' ? tt('{date} 주', { date: fmtDate(key) }) : fmtDate(key)
}
/** 그 그룹에 들어가도록 날짜를 옮긴다(되도록 요일·일·시간은 유지). ws: 주의 시작 요일 */
function dateForGroup(old, by, key, ws = 0) {
  const base = datePart(old), time = str(old).includes('T') && base ? str(old).slice(10) : ''
  const clamp = (y, m, d) => `${y}-${pad2(m)}-${pad2(Math.min(d, new Date(y, m, 0).getDate()))}`
  let out
  if (GROUP_REL[key]) out = dayShift(GROUP_REL[key][2])
  else if (/^\d{4}$/.test(key)) out = base ? clamp(+key, +base.slice(5, 7), +base.slice(8)) : `${key}-01-01`
  else if (/^\d{4}-\d{2}$/.test(key)) out = clamp(+key.slice(0, 4), +key.slice(5), base ? +base.slice(8) : 1)
  else if (by === 'week') { const [y, m, d] = key.split('-').map(Number), t = new Date(y, m - 1, d); if (base) { const [by_, bm, bd] = base.split('-').map(Number); t.setDate(t.getDate() + weekPos(new Date(by_, bm - 1, bd).getDay(), ws)) } out = ymd(t) }
  else out = key
  return out + time
}
const numStep = (cfg) => (Number(cfg.step) > 0 ? Number(cfg.step) : 0)
/** 주 시작 요일을 바꿀 때 저장된 주 키(접기 · 숨기기)를 새 주로 옮긴다. 옛 주와 가장 많이 겹치는 주 = 옛 첫날 + 3일이 든 주 */
function regroupWeekKeys(c, ws) {
  for (const k of ['collapsed', 'hidden']) {
    if (!Array.isArray(c[k])) continue
    c[k] = [...new Set(c[k].map((x) => (/^\d{4}-\d{2}-\d{2}$/.test(x) ? dateGroupKey(addDays(x, 3), 'week', ws) : x)))]
  }
}
/** 행이 속하는 그룹 키들. 빈 값은 ''. 다중 선택은 옵션마다 하나씩. */
function groupKeys(row, p, cfg) {
  const v = propVal(row, p)
  if (p.type === 'relation') { const ids = relIds(row, p); return ids.length ? ids : [''] } // 관계형: 이어진 행마다 한 그룹
  if (byStatusGroup(p, cfg)) { const o = optOf(p, v); return [o ? 'g:' + statusGroup(o) : ''] }
  switch (opKind(p)) {
    case 'option': return [optOf(p, v) ? v : '']
    case 'multi': { const ids = (Array.isArray(v) ? v : []).filter((id) => optOf(p, id)); return ids.length ? ids : [''] }
    case 'checkbox': return [v ? '1' : '0']
    case 'date': { const d = dateOf(row, p); return [d ? dateGroupKey(d, dateUnit(cfg), groupWeekStart(cfg)) : ''] }
    case 'number': { const n = numOf(row, p), st = numStep(cfg); return [n === null ? '' : String(st ? +(Math.floor(n / st) * st).toPrecision(12) : n)] }
    default: { const t = valText(row, p).trim(); return [t ? (cfg.by === 'alpha' ? Array.from(t)[0].toUpperCase() : t) : ''] }
  }
}
/** 키 → 그룹 정보 { key, label, opt?, ord(정렬 기준), empty? }. key는 저장·비교에 쓰는 값, label은 화면 이름(지금 언어). */
function groupInfo(p, cfg, key) {
  if (key === '') return { key, label: tt('{name} 없음', { name: p.name }), ord: null, empty: true }
  if (p.type === 'relation') { const r = pageById(key), label = r ? r.title || tt('제목 없음') : key; return { key, label, ord: label, named: true } }
  if (byStatusGroup(p, cfg)) { const g = key.slice(2), name = STATUS_GROUPS[g] || g; return { key, label: name, opt: { id: key, name, color: { todo: 'default', doing: 'blue', done: 'green' }[g] || 'default', group: g }, ord: Object.keys(STATUS_GROUPS).indexOf(g), named: true } }
  switch (opKind(p)) {
    case 'option': case 'multi': { const o = optOf(p, key); return { key, label: o ? o.name : PERSON_TYPES.has(p.type) ? personName(key) : key, opt: o, ord: propOpts(p).findIndex((x) => x.id === key), named: true } }
    case 'checkbox': return { key, label: key === '1' ? tt('체크됨') : tt('체크 안 됨'), ord: key === '1' ? 0 : 1 }
    case 'date': return { key, label: dateGroupLabel(key, dateUnit(cfg)), ord: GROUP_REL[key] ? dayShift(GROUP_REL[key][1]) : key }
    case 'number': { const a = Number(key), st = numStep(cfg); return { key, label: st ? `${fmtNumber(a, p.format)} ~ ${fmtNumber(+(a + st).toPrecision(12), p.format)}` : fmtNumber(a, p.format), ord: a } }
    default: return { key, label: key, ord: key }
  }
}
/** 행들을 그룹으로 나눈다 → [{ key, label, opt?, rows }] (보이는 순서).
 *  none: 빈 값 그룹을 행이 없어도 만든다(보드). emptyFirst: 빈 값 그룹을 맨 앞에. */
function buildGroups(p, cfg, rows, { none = false, emptyFirst = false } = {}) {
  const map = new Map(), kind = opKind(p)
  const get = (key) => { let g = map.get(key); if (!g) { g = { ...groupInfo(p, cfg, key), rows: [] }; map.set(key, g) } return g }
  if (byStatusGroup(p, cfg)) for (const g of Object.keys(STATUS_GROUPS)) get('g:' + g)
  else if (p.type === 'relation') { /* 이어진 행이 있는 대상만 */ }
  else if (kind === 'option' || kind === 'multi') for (const o of p.options || []) get(o.id)
  if (kind === 'checkbox') { get('1'); get('0') }
  else if (none) get('')
  for (const r of rows) for (const k of groupKeys(r, p, cfg)) get(k).rows.push(r)
  const list = [...map.values()].filter((g) => !g.empty)
  if (cfg.sort === 'asc' || cfg.sort === 'desc') list.sort((a, b) => cmpKeys(a.named ? a.label : a.ord, b.named ? b.label : b.ord, cfg.sort === 'desc'))
  else list.sort((a, b) => cmpKeys(a.ord, b.ord, false))
  const empty = map.get('')
  if (empty) { if (emptyFirst) list.unshift(empty); else list.push(empty) }
  const hidden = new Set(cfg.hidden || [])
  return list.filter((g) => !hidden.has(g.key) && !(cfg.hideEmpty && !g.rows.length))
}
/** 행을 그 그룹에 넣으려면 속성 값이 무엇이어야 하는가. undefined = 바꾸지 않는다(이미 그 그룹이거나 바꿀 수 없는 속성). */
function groupValueFor(row, p, cfg, key, fromKey) {
  if (key === undefined || key === fromKey || !editableProp(p)) return undefined
  const kind = opKind(p), cur = propVal(row, p)
  if (kind === 'multi' || p.type === 'relation') {
    if (!key) return p.type === 'relation' ? [] : null
    const ids = (Array.isArray(cur) ? cur : []).filter((id) => id !== fromKey)
    return ids.includes(key) ? ids : [...ids, key]
  }
  if (groupKeys(row, p, cfg).includes(key)) return undefined
  if (byStatusGroup(p, cfg)) return key ? boardColValue(p, key, cur) || undefined : null // 그 그룹의 첫 옵션
  switch (kind) {
    case 'option': return key || null
    case 'checkbox': return key === '1'
    case 'date': { // 기간은 길이를 지키며 시작을 그 그룹으로 옮긴다
      if (p.type !== 'date') return undefined
      if (!key) return null
      const r = dateRange(cur), start = dateForGroup(r ? r.start : '', dateUnit(cfg), key, groupWeekStart(cfg))
      return r && r.end ? shiftDateVal(cur, dayDiff(datePart(start), datePart(r.start))) : start
    }
    case 'number': return key === '' ? null : Number(key)
    default:
      if (!GROUP_TEXT_WRITE.has(p.type) || (key && cfg.by === 'alpha')) return undefined
      return key || (p.type === 'title' ? '' : null)
  }
}
/** 끌어 놓기: 행을 그룹(g)·하위 그룹(s)에 맞게 값 바꾸기. commit 안에서 부른다. */
function groupDrop(dbp, view, row, to, from = {}) {
  for (const [p, cfg, key, was] of [[propById(dbp, view.group), view.groupCfg, to.g, from.g], [propById(dbp, view.subGroup), view.subGroupCfg, to.s, from.s]]) {
    if (!p) continue
    const v = groupValueFor(row, p, cfg || {}, key, was)
    if (v !== undefined) setPropVal(row, p, v)
  }
}
/** 그 그룹에서 만든 새 행이 가질 값 */
function groupPreset(dbp, view, gkey, skey) {
  const out = {}
  for (const [p, cfg, key] of [[propById(dbp, view.group), view.groupCfg, gkey], [propById(dbp, view.subGroup), view.subGroupCfg, skey]]) {
    if (!p || !key || p.type === 'title') continue
    const v = groupValueFor({ title: '', props: {} }, p, cfg || {}, key)
    if (v != null && v !== false && v !== '') out[p.id] = v
  }
  return out
}
function groupFolded(dbp, view, sub, key) {
  const k = `${dbp.id}:${view.id}:${sub ? 's' : 'g'}:${key}`
  if (DBG.fold.has(k) && (S.mode !== 'edit' || viewLocked(dbp.id, view.id))) return DBG.fold.get(k)
  return (((sub ? view.subGroupCfg : view.groupCfg) || {}).collapsed || []).includes(key)
}
/** 접기/펴기. 편집 모드에서는 보기에 저장하고, 보기 모드·잠긴 보기에서는 화면에서만 바꾼다. */
function toggleGroupFold(dbId, viewId, sub, key) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
  if (!view) return
  const fold = !groupFolded(dbp, view, sub, key), k = `${dbId}:${viewId}:${sub ? 's' : 'g'}:${key}`
  if (S.mode !== 'edit' || viewLocked(dbId, viewId)) { DBG.fold.set(k, fold); refreshDb(dbId, true); return }
  DBG.fold.delete(k)
  dbCommit(() => {
    const v = viewOf(dbId, viewId), ck = sub ? 'subGroupCfg' : 'groupCfg', c = v[ck] || (v[ck] = {})
    const set = new Set(c.collapsed || [])
    if (fold) set.add(key); else set.delete(key)
    if (set.size) c.collapsed = [...set]; else delete c.collapsed
    if (!Object.keys(c).length) delete v[ck]
  })
}
function groupLabel(p, g, asPill = false) {
  if (g.opt) return pill(g.opt, p.type === 'status')
  return h('span', { class: asPill ? 'pill' : 'gl' + (g.empty ? ' faint' : '') }, g.label)
}
/** 그룹 머리글: 접기, 이름, 개수(또는 고른 계산), 이 그룹에 새 행 */
function groupHead(dbp, view, p, g, sub, foldKey, edit, folded, gkey, skey) {
  return h('div', { class: 'db-gh' + (sub ? ' sub' : '') },
    h('button', { class: 'tg', type: 'button', title: folded ? tt('펴기') : tt('접기'), 'aria-expanded': String(!folded), onclick: () => toggleGroupFold(dbp.id, view.id, sub, foldKey) }, folded ? '▸' : '▾'),
    groupLabel(p, g), h('span', { class: 'cnt' }, groupCalcText(dbp, view, g.rows)),
    edit && h('button', { class: 'ga', type: 'button', title: tt('이 그룹에 새로 만들기'), onclick: () => addRow(dbp.id, view.id, { preset: groupPreset(dbp, view, gkey, skey), edit: true }) }, svgIcon('plus')))
}
/** 표·목록·갤러리 본문을 채운다. 그룹이 없으면 행을 그대로, 있으면 그룹(과 하위 그룹) 머리글 아래에.
 *  mk(row) → 행 요소. o.foot(rows) → 그룹 끝에 붙일 요소(표의 계산 줄). o.drag: 행 요소를 끌어 다른 그룹으로. o.itemsClass: 행 묶음의 class(갤러리 격자). */
function groupedBody(dbp, view, rows, edit, body, mk, o = {}) {
  const gp = GROUP_VIEWS.has(view.type) ? propById(dbp, view.group) : null
  if (!gp) {
    const cut = loadCutSeq(dbp.id, view, '', subSeq(dbp, view, rows, true, { add: edit })) // 불러오기 제한(db-render.js)
    for (const s of cut.items) body.append(subEl(dbp, view, s, mk, edit))
    if (cut.more) body.append(cut.more)
    return false
  }
  const sp = propById(dbp, view.subGroup)
  body.classList.add('grouped')
  if (o.itemsClass) body.classList.replace(o.itemsClass, o.itemsClass + '-g')
  body.addEventListener('click', (e) => { if (Date.now() - DBG.dragAt < 80) { e.stopPropagation(); e.preventDefault() } }, true) // 끈 직후의 클릭(페이지 열기)을 막는다
  const fill = (el, rs, gkey, skey) => {
    const items = h('div', { class: 'db-gitems' + (o.itemsClass ? ' ' + o.itemsClass : '') })
    const cut = loadCutSeq(dbp.id, view, 'g\u0001' + gkey + (skey === undefined ? '' : '|' + skey), subSeq(dbp, view, rs, false, { add: edit })) // 그룹마다 따로
    for (const s of cut.items) {
      const r = s.r, it = subEl(dbp, view, s, mk, edit)
      if (edit && o.drag && r) it.addEventListener('pointerdown', (e) => onGroupDrag(e, dbp.id, view.id, r.id, it))
      items.append(it)
    }
    el.classList.add('leaf')
    el.append(items, cut.more || '', (rs.length && o.foot && o.foot(rs)) || '')
    if (edit) el.append(h('div', { class: 'db-add-row', onclick: () => addRow(dbp.id, view.id, { preset: groupPreset(dbp, view, gkey, skey), edit: true }) }, ico(tt('+ 새로 만들기'))))
  }
  for (const g of buildGroups(gp, view.groupCfg || {}, rows)) {
    const folded = groupFolded(dbp, view, false, g.key)
    const el = h('div', { class: 'db-grp' + (folded ? ' folded leaf' : ''), dataset: { g: g.key } }, groupHead(dbp, view, gp, g, false, g.key, edit, folded, g.key))
    if (!folded && !sp) fill(el, g.rows, g.key)
    else if (!folded) for (const sg of buildGroups(sp, view.subGroupCfg || {}, g.rows)) {
      const fk = g.key + '|' + sg.key, f2 = groupFolded(dbp, view, true, fk)
      const se = h('div', { class: 'db-grp sub' + (f2 ? ' folded leaf' : ''), dataset: { g: g.key, s: sg.key } }, groupHead(dbp, view, sp, sg, true, fk, edit, f2, g.key, sg.key))
      if (!f2) fill(se, sg.rows, g.key, sg.key)
      el.append(se)
    }
    body.append(el)
  }
  return true
}
/** 그룹화한 본문에 그룹(머리글의 +, 펼친 그룹의 "+ 새로 만들기")이 하나라도 그려졌는가 — 그러면 본문 맨 아래의 "+ 새로 만들기"는 겹치므로 뺀다. */
const groupHasAdd = (body, grouped) => !!grouped && !!body.querySelector('.db-grp')
/** 그룹이 있는 표·목록·갤러리에서 행 끌기: 놓은 그룹의 값으로 바꾸고(정렬이 없으면) 순서도 옮긴다 */
function onGroupDrag(e, dbId, viewId, rowId, el, click = null) {
  const root = el.closest('.db-body'), src = el.closest('.db-grp.leaf')
  if (!root || !src) return
  const from = { g: src.dataset.g, s: src.dataset.s }, grid = root.classList.contains('db-gallery-g')
  let moved = false
  window.addEventListener('pointerup', () => { if (moved) DBG.dragAt = Date.now() }, { once: true, capture: true })
  dbDrag(e, {
    ghost: () => (pageById(rowId) || {}).title || tt('제목 없음'),
    click,
    locate: (x, y, line) => {
      moved = true
      for (const c of root.querySelectorAll('.drop-on')) c.classList.remove('drop-on')
      line.hidden = true; line.style.height = ''
      const grp = Array.from(root.querySelectorAll('.db-grp.leaf')).find((c) => { const b = c.getBoundingClientRect(); return y >= b.top && y <= b.bottom })
      if (!grp) return null
      grp.classList.add('drop-on')
      const view = viewOf(dbId, viewId)
      const items = Array.from(grp.querySelectorAll('.db-tr[data-row], .db-li[data-row], .db-gcard[data-row]')).filter((c) => c.dataset.row !== rowId)
      let ref = null, after = false
      for (const c of items) { const b = c.getBoundingClientRect(); if (grid ? y < b.top || (y <= b.bottom && x < b.left + b.width / 2) : y < b.top + b.height / 2) { ref = c; break } }
      if (!ref && items.length) { ref = items[items.length - 1]; after = true }
      if (ref && view && !view.sorts.length) {
        const b = ref.getBoundingClientRect()
        if (grid) { line.hidden = false; Object.assign(line.style, { left: Math.round((after ? b.right + 6 : b.left - 8)) + 'px', top: b.top + 'px', width: '3px', height: b.height + 'px' }) }
        else { const rb = root.getBoundingClientRect(), left = Math.max(b.left, rb.left) + (ref.classList.contains('db-tr') ? 26 : 0); showLine(line, { left, width: Math.min(b.right, rb.right) - left }, after ? b.bottom : b.top) }
      }
      return { g: grp.dataset.g, s: grp.dataset.s, ref: ref ? ref.dataset.row : null, after }
    },
    drop: (t) => dbCommit(() => {
      const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId), row = pageById(rowId)
      if (!dbp || !view || !row) return
      groupDrop(dbp, view, row, t, from)
      if (t.ref && !view.sorts.length) moveRowPage(rowId, t.ref, t.after)
    }),
  })
}
/** 그룹 설정 팝오버: 기준 속성, 단위, 정렬, 빈 그룹 숨기기, 그룹별 표시, 하위 그룹, 머리글 계산 */
function openGroupPop(dbId, viewId, anchor) {
  if (viewLockGuard(dbId, viewId)) return
  openPop(anchor, () => {
    const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
    if (!view) return null
    const V = () => viewOf(dbId, viewId)
    const box = h('div', { class: 'gpop' })
    if (!GROUP_VIEWS.has(view.type)) { box.append(h('div', { class: 'faint pad' }, tt('이 보기에서는 그룹화를 쓸 수 없습니다.'))); return box }
    const propPairs = dbp.db.props.map((x) => [x.id, x.name, DB_TYPES[x.type].icon])
    const rows = viewRows(dbp, view, '')
    const line = (label, ctl) => h('label', { class: 'row' }, h('span', { class: 'lb' }, label), ctl)
    const part = (sub) => {
      const gk = sub ? 'subGroup' : 'group', ck = gk + 'Cfg', p = propById(dbp, view[gk]), cfg = view[ck] || {}
      const setCfg = (fn) => popCommit(() => { const v = V(), c = v[ck] || (v[ck] = {}); fn(c); if (!Object.keys(c).length) delete v[ck] })
      const rekey = (c) => { delete c.collapsed; delete c.hidden } // 묶는 법이 바뀌면 그룹 키도 바뀐다
      const pairs = [...(sub || view.type !== 'board' ? [['', tt('없음')]] : []), ...propPairs.filter(([id]) => !sub || id !== view.group)]
      box.append(h('div', { class: 'sec' }, sub ? (view.type === 'board' ? tt('하위 그룹 (가로 줄)') : tt('하위 그룹')) : tt('그룹화')),
        line(tt('기준'), popPropSel(pairs, view[gk] || '', (id) => popCommit(() => { const v = V(); if (id) v[gk] = id; else delete v[gk]; delete v[ck]; dbViewFix(dbPageOf(dbId).db, v) }))))
      if (!p) return
      const kind = opKind(p)
      if (kind === 'date') {
        // 새로 "주"를 고르면 이 브라우저의 주 시작 요일을 보기에 적는다(노션과 같음). 그 뒤로는 보기의 값을 쓴다
        box.append(line(tt('단위'), popSel(GROUP_DATE_UNITS, dateUnit(cfg), (u) => setCfg((c) => { c.by = u; rekey(c); if (u === 'week' && UI_WEEK_START === 1) c.weekStart = 1; else delete c.weekStart }))))
        if (dateUnit(cfg) === 'week') box.append(line(tt('시작 요일'), popSel([['0', fmtDow(0, 'long')], ['1', fmtDow(1, 'long')]], String(groupWeekStart(cfg)),
          (s) => setCfg((c) => { regroupWeekKeys(c, +s); if (+s === 1) c.weekStart = 1; else delete c.weekStart }))))
      }
      else if (kind === 'number') {
        const steps = [['0', tt('값 그대로')], ['1', '1'], ['10', '10'], ['100', '100'], ['1000', '1,000'], ['10000', '10,000']]
        if (numStep(cfg) && !steps.some(([k]) => k === String(numStep(cfg)))) steps.push([String(numStep(cfg)), String(numStep(cfg))])
        box.append(line(tt('구간 크기'), popSel(steps, String(numStep(cfg)), (s) => setCfg((c) => { if (+s) c.step = +s; else delete c.step; rekey(c) }))))
      } else if (p.type === 'status') { // 상태는 옵션마다 또는 그룹(할 일·진행 중·완료)마다 묶는다
        box.append(line(tt('묶는 법'), popSel([['opt', tt('옵션마다')], ['group', tt('상태 그룹마다')]], cfg.by === 'group' ? 'group' : 'opt', (m) => setCfg((c) => { if (m === 'group') c.by = 'group'; else delete c.by; rekey(c) }))))
      } else if (kind !== 'option' && kind !== 'multi' && kind !== 'checkbox' && p.type !== 'relation') {
        box.append(line(tt('묶는 법'), popSel(GROUP_TEXT_MODES, cfg.by === 'alpha' ? 'alpha' : 'exact', (m) => setCfg((c) => { if (m === 'alpha') c.by = 'alpha'; else delete c.by; rekey(c) }))))
      }
      box.append(line(tt('정렬'), popSel(GROUP_SORTS, cfg.sort || '', (s) => setCfg((c) => { if (s) c.sort = s; else delete c.sort }))))
      const he = h('input', { type: 'checkbox' })
      he.checked = !!cfg.hideEmpty
      he.addEventListener('change', () => setCfg((c) => { if (he.checked) c.hideEmpty = true; else delete c.hideEmpty }))
      box.append(h('label', { class: 'row ptog' }, he, tt('빈 그룹 숨기기')))
      const all = buildGroups(p, { ...cfg, hidden: [], hideEmpty: false }, rows, { none: view.type === 'board' && !sub, emptyFirst: view.type === 'board' && !sub })
      if (all.length) {
        const hidden = new Set(cfg.hidden || []), list = h('div', { class: 'glist' })
        for (const g of all.slice(0, 60)) {
          const ck2 = h('input', { type: 'checkbox' })
          ck2.checked = !hidden.has(g.key)
          ck2.addEventListener('change', () => setCfg((c) => { const s = new Set(c.hidden || []); if (ck2.checked) s.delete(g.key); else s.add(g.key); if (s.size) c.hidden = [...s]; else delete c.hidden }))
          list.append(h('label', { class: 'row ptog' }, ck2, groupLabel(p, g), h('span', { class: 'faint' }, String(g.rows.length))))
        }
        box.append(h('div', { class: 'sec' }, sub ? tt('하위 그룹 표시') : tt('그룹 표시')), list)
      }
    }
    part(false)
    if (propById(dbp, view.group)) {
      if (view.type !== 'timeline') part(true)
      const cc = view.colCalc || {}, cp = propById(dbp, cc.prop)
      box.append(h('div', { class: 'sec' }, view.type === 'board' ? tt('열 머리글 계산') : tt('그룹 머리글 계산')),
        line(tt('속성'), popPropSel([['', tt('행 개수')], ...propPairs], cp ? cp.id : '', (pid) => popCommit(() => {
          const v = V(), np = pid && propById(dbPageOf(dbId), pid)
          if (np) v.colCalc = { prop: pid, fn: calcDefault(np) }; else delete v.colCalc
        }))))
      if (cp) box.append(line(tt('계산'), popSel(calcsFor(cp).map((id) => [id, CALCS[id].label]), cc.fn, (fn) => popCommit(() => { const v = V(); if (v.colCalc) v.colCalc.fn = fn }))))
    }
    return box
  }, { cls: 'wide' })
}

