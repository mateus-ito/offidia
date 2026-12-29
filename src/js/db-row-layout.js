// ---- 데이터베이스 페이지 레이아웃(노션의 "레이아웃 사용자 지정") ---------------------------------------
// 데이터베이스마다 하나(db.layout)이고 그 DB의 모든 행 페이지가 같은 모습이 된다(노션: "모든 페이지에 적용").
// 고치는 화면은 db-layout-editor.js(전체 화면 편집기 — 임시본을 고치고 적용할 때 한 번에 넣는다).
//  pin: [속성 id…]           제목 모듈에 고정(15개까지). 고정한 속성은 속성 그룹에서 빠진다
//  pinLabels: false          고정 속성의 라벨(이름)을 숨긴다(기본은 보인다)
//  hide: { 속성 id: 'empty' | 'always' }   속성 그룹에서 비어 있으면 숨기기 · 항상 숨기기 → "속성 N개 더 보기"로 펼친다
//  main: [속성 id…]          속성 그룹에서 섹션 밖에 있는 속성의 순서(없는 것은 뒤에 속성 순서대로)
//  sections: [{ id, name, props: [속성 id…] }]   속성 그룹의 이름 있는 섹션(접을 수 있다)
//  page: ['@group' | 속성 id…]   본문 쪽 속성 자리의 모듈 순서: 속성 그룹과 속성 하나짜리 모듈(노션의 "+ → 페이지에 추가"). 기본 ['@group']
//                            '@plg:id'는 커스텀 블록 모듈(plugins-data.js), 내용은 mods: { '@plg:id': { plugin, kind, data, bind? } }
//  side: [같은 모양]          오른쪽 세부 정보 패널의 모듈. 예전의 panel: true는 side: ['@group']로 읽는다
//  bottom: 'content'         콘텐츠를 페이지 토론 위에(기본은 토론 → 콘텐츠)
//  discuss: false            페이지 토론 숨기기
//  icons: false              속성 아이콘 숨기기
//  fullWidth: true           이 데이터베이스의 모든 페이지를 전체 너비로
//  tpl: false                빈 페이지에 템플릿 선택기를 보이지 않는다
//  tabbed: true              탭 구조: 제목 아래 탭 줄 — 콘텐츠(이름 contentName) + tabs
//  tabs: [{ id, name, db, views, rel? }]   연결한 데이터 소스의 보기. 링크된 보기 블록과 같은 모양이라 db-linked.js가 함께 찾는다
//                            (보기 설정 · 속성 지우기 · 보기 id 겹침). rel: 원본 DB의 관계형 속성 id — 있으면 지금 행과 이어진 행만 보인다.
//                            relNew: true는 편집기 임시본에서만 — 적용할 때 원본 DB에 이 DB를 가리키는 관계형을 만들어 rel로 바꾼다
const LAYOUT_PIN_MAX = 15
const LAYOUT_TAB_MAX = 20
const LAY_GROUP = '@group' // 모듈 목록에서 속성 그룹 자리
const ROW_SEC_FOLD = new Set() // 접은 섹션(이 세션에서만)
let ROW_MORE_OPEN = false // "속성 N개 더 보기"를 펼쳤다(이 세션에서만)
const ROW_PANEL_KEY = 'offidia.rowPanelHidden'
const ROW_TAB = new Map() // DB id → 보고 있는 탭 id(''이면 콘텐츠). 이 세션에서만
const LAYTAB_ROW = new Map() // 탭 id → 그 탭을 마지막으로 그린 행 id(탭 보기에서 만든 새 행을 이을 행)
const ROW_VIS = [['', tt('항상 표시'), 'eye'], ['empty', tt('비어 있으면 숨기기'), 'eye-off'], ['always', tt('항상 숨기기'), 'ban']]
let LAY = null // 열린 레이아웃 편집기(db-layout-editor.js): { dbId, rowId, draft, base, sel, tab }

/** 레이아웃 값 L을 속성 목록 props에 맞춰 정규화한 새 객체(빈 레이아웃이면 null). 앞선 자리가 이긴다: 고정 → 모듈 → 섹션 → 섹션 밖 */
function rowLayoutNormL(L, props) {
  if (!isObj(L)) return null
  const ids = new Set((props || []).filter((p) => p.type !== 'title').map((p) => p.id))
  const out = {}, used = new Set()
  const take = (list, max = 500) => { const r = []; for (const x of Array.isArray(list) ? list : []) if (ids.has(x) && !used.has(x) && r.length < max) { used.add(x); r.push(x) } return r }
  const pin = take(L.pin, LAYOUT_PIN_MAX)
  if (pin.length) out.pin = pin
  if (L.pinLabels === false) out.pinLabels = false
  let group = false
  const plgs = {}
  const mods = (list) => {
    const r = []
    for (const x of Array.isArray(list) ? list : []) {
      if (x === LAY_GROUP) { if (!group) { group = true; r.push(x) } }
      else if (layIsPlg(x)) { if (isObj(L.mods) && isObj(L.mods[x]) && !plgs[x] && Object.keys(plgs).length < 20) { plgs[x] = plgModNorm(L.mods[x]); r.push(x) } }
      else if (ids.has(x) && !used.has(x)) { used.add(x); r.push(x) }
    }
    return r
  }
  const page = mods(L.page), side = mods(Array.isArray(L.side) ? L.side : L.panel === true ? [LAY_GROUP] : [])
  if (!group) page.unshift(LAY_GROUP)
  if (!(page.length === 1 && page[0] === LAY_GROUP)) out.page = page
  if (side.length) out.side = side
  if (Object.keys(plgs).length) out.mods = plgs
  const hide = {}
  if (isObj(L.hide)) for (const [k, v] of Object.entries(L.hide)) if (ids.has(k) && (v === 'empty' || v === 'always')) hide[k] = v
  if (Object.keys(hide).length) out.hide = hide
  const sseen = new Set()
  const sections = (Array.isArray(L.sections) ? L.sections : []).filter(isObj).slice(0, 30).map((s, i) => {
    let id = str(s.id).slice(0, 40) || 'g' + (i + 1)
    while (sseen.has(id)) id += '~'
    sseen.add(id)
    return { id, name: str(s.name).slice(0, 100), props: take(s.props) }
  })
  const main = take(L.main)
  if (main.length) out.main = main
  if (sections.length) out.sections = sections
  if (L.bottom === 'content') out.bottom = 'content'
  if (L.discuss === false) out.discuss = false
  if (L.icons === false) out.icons = false
  if (L.fullWidth === true) out.fullWidth = true
  if (L.tpl === false) out.tpl = false
  if (L.tabbed === true) out.tabbed = true
  const cn = str(L.contentName).trim().slice(0, 100)
  if (cn) out.contentName = cn
  const tseen = new Set()
  const tabs = (Array.isArray(L.tabs) ? L.tabs : []).filter((t) => isObj(t) && str(t.db)).slice(0, LAYOUT_TAB_MAX).map((t, i) => {
    let id = str(t.id).slice(0, 40) || 'lt' + (i + 1)
    while (tseen.has(id)) id += '~'
    tseen.add(id)
    const o = { id, name: str(t.name).slice(0, 100), db: str(t.db), views: Array.isArray(t.views) ? t.views.filter(isObj) : [] }
    if (str(t.rel)) o.rel = str(t.rel)
    else if (t.relNew === true) o.relNew = true
    return o
  })
  if (tabs.length) out.tabs = tabs
  return Object.keys(out).length ? out : null
}
/** normalizeDb에서(함수 선언만 쓴다) */
function rowLayoutNorm(db) {
  const out = rowLayoutNormL(db.layout, db.props)
  if (out) db.layout = out; else delete db.layout
  return db
}
/** 지금 보이는 레이아웃: 편집기가 그 DB를 고치는 중이면 임시본 */
const rowLayout = (dbp) => (!dbp ? {} : LAY && LAY.dbId === dbp.id ? LAY.draft : isObj(dbp.db.layout) ? dbp.db.layout : {})
/** applyPageLook에서: 행 페이지가 DB 레이아웃으로 전체 너비인가 */
function rowFullWidth(p) { return !!(p && isRowPage(p) && rowLayout(dbPageOf(p.parent)).fullWidth) }
/** 고쳐 쓸 레이아웃(commit 안에서) */
function rowLayoutEdit(dbp) { if (!isObj(dbp.db.layout)) dbp.db.layout = {}; return dbp.db.layout }
/** 다 고친 뒤(commit 안에서): 빈 것을 걷는다 */
function rowLayoutTidy(dbp) { rowLayoutNorm(dbp.db) }
/** deleteProp에서 */
function rowLayoutDrop(dbp, propId) { if (isObj(dbp.db.layout)) rowLayoutNorm(dbp.db) }
/** 모듈로 뺀 속성(본문 쪽 · 패널) */
const layModProps = (L) => new Set([...(L.page || []), ...(L.side || [])].filter((x) => x !== LAY_GROUP))
/** 속성 그룹에서 섹션 밖에 있는 속성의 순서 */
function rowLayoutOrderL(L, props) {
  const pin = new Set(L.pin || []), inSec = new Set((L.sections || []).flatMap((s) => s.props)), mods = layModProps(L)
  const order = new Map((L.main || []).map((id, i) => [id, i]))
  return props.filter((p) => p.type !== 'title' && !pin.has(p.id) && !inSec.has(p.id) && !mods.has(p.id))
    .map((p, i) => [p, order.has(p.id) ? order.get(p.id) : 1e4 + i]).sort((a, b) => a[1] - b[1]).map(([p]) => p)
}
const rowLayoutOrder = (dbp) => rowLayoutOrderL(rowLayout(dbp), dbp.db.props)
/** 속성 그룹의 구성 */
function rowLayoutPlan(row, dbp) {
  const L = rowLayout(dbp), hide = L.hide || {}
  const hidden = []
  const show = (p) => { const hd = hide[p.id] === 'always' || (hide[p.id] === 'empty' && isEmptyVal(row, p)); if (hd) hidden.push(p); return !hd }
  const main = rowLayoutOrder(dbp).filter(show)
  const secs = (L.sections || []).map((s) => ({ s, props: s.props.map((id) => propById(dbp, id)).filter((p) => p && show(p)) }))
  return { main, secs, hidden, pins: (L.pin || []).map((id) => propById(dbp, id)).filter(Boolean) }
}

// ---- 레이아웃 바꾸기(값 L을 직접 고친다 — 편집기의 임시본이나 commit 안의 db.layout. 끝나면 정규화한다) -------------------
/** 제목 모듈에 고정 · 해제. 고정하면 모듈 · 섹션에서 빠진다. 반환: 바뀌었는가(15개가 차면 false) */
function layPin(L, id, on) {
  const pins = (L.pin || []).filter((x) => x !== id)
  if (on) {
    if (pins.length >= LAYOUT_PIN_MAX) { toast(tt('제목 아래에는 속성을 {n}개까지 고정할 수 있습니다', { n: LAYOUT_PIN_MAX })); return false }
    pins.push(id)
    L.page = (L.page || [LAY_GROUP]).filter((x) => x !== id)
    L.side = (L.side || []).filter((x) => x !== id)
    for (const s of L.sections || []) s.props = s.props.filter((x) => x !== id)
  }
  L.pin = pins
  return true
}
/** 속성 하나의 페이지 표시: '' 항상 표시 · 'empty' · 'always' · 'pin' 제목 아래 고정 */
function layVis(L, id, mode) {
  if (mode === 'pin') { if (!layPin(L, id, true)) return } else layPin(L, id, false)
  L.hide = { ...(L.hide || {}) }
  if (mode === 'empty' || mode === 'always') L.hide[id] = mode; else delete L.hide[id]
}
/** 모듈(속성 그룹 · 속성 · 'discuss' · 'content')을 zone('page' | 'side' | 'bottom')의 index 자리로 */
function layModMove(L, key, zone, index) {
  if (zone === 'bottom') {
    if (key !== 'discuss' && key !== 'content') return
    const order = L.bottom === 'content' ? ['content', 'discuss'] : ['discuss', 'content']
    const j = order.indexOf(key)
    order.splice(j, 1)
    order.splice(Math.max(0, Math.min(j < index ? index - 1 : index, order.length)), 0, key)
    if (order[0] === 'content') L.bottom = 'content'; else delete L.bottom
    return
  }
  if (key === 'discuss' || key === 'content') return
  const page = [...(L.page || [LAY_GROUP])], side = [...(L.side || [])]
  const src = page.includes(key) ? page : side.includes(key) ? side : null
  const dst = zone === 'side' ? side : page
  let i = index
  if (src) { const j = src.indexOf(key); src.splice(j, 1); if (src === dst && j < i) i-- }
  dst.splice(Math.max(0, Math.min(i, dst.length)), 0, key)
  L.page = page; L.side = side
}
/** 같은 자리 안에서 한 칸 옮기기 */
function layModShift(L, key, d) {
  if (key === 'discuss' || key === 'content') { layModMove(L, key, 'bottom', d < 0 ? 0 : 2); return }
  const list = (L.side || []).includes(key) ? L.side : (L.page || [LAY_GROUP])
  const i = list.indexOf(key)
  if (i < 0) return
  layModMove(L, key, list === L.side ? 'side' : 'page', d < 0 ? i - 1 : i + 2)
}
/** 속성을 모듈로(zone 끝에). 고정 · 섹션에서 빠진다 */
function layModAdd(L, id, zone, index = Infinity) {
  L.pin = (L.pin || []).filter((x) => x !== id)
  for (const s of L.sections || []) s.props = s.props.filter((x) => x !== id)
  layModMove(L, id, zone, index)
}
/** 레이아웃에서 제거: 속성 그룹으로 돌아간다(secId 섹션 또는 섹션 밖 끝) */
function layModRemove(L, id, secId = '') {
  L.page = (L.page || [LAY_GROUP]).filter((x) => x !== id)
  L.side = (L.side || []).filter((x) => x !== id)
  const s = (L.sections || []).find((x) => x.id === secId)
  if (s) s.props.push(id)
}
/** 속성 그룹 안에서 옮기기: secId 섹션(''이면 섹션 밖)의 beforeId 앞(없으면 끝)으로 */
function layGroupMove(L, props, id, secId, beforeId = '') {
  const main = rowLayoutOrderL(L, props).map((p) => p.id).filter((x) => x !== id)
  for (const s of L.sections || []) s.props = s.props.filter((x) => x !== id)
  const s = secId ? (L.sections || []).find((x) => x.id === secId) : null
  const list = s ? s.props : main
  const i = beforeId ? list.indexOf(beforeId) : -1
  list.splice(i < 0 ? list.length : i, 0, id)
  L.main = main
}
/** 섹션 추가: 처음이면 지금 속성을 모두 담은 섹션, 아니면 맨 위에 빈 섹션(노션과 같다). 반환: 새 섹션 id */
function laySecAdd(L, props) {
  const id = uid('g')
  if (!(L.sections || []).length) { L.sections = [{ id, name: tt('새 섹션'), props: rowLayoutOrderL(L, props).map((p) => p.id) }]; delete L.main }
  else L.sections = [{ id, name: tt('새 섹션'), props: [] }, ...L.sections]
  return id
}
/** 속성 하나의 페이지 표시(속성 메뉴의 "페이지에서"): '' · 'empty' · 'always' · 'pin' */
function rowPropVis(dbp, propId) {
  const L = rowLayout(dbp)
  return (L.pin || []).includes(propId) ? 'pin' : (L.hide || {})[propId] || ''
}
function rowLayoutSetVis(dbp, propId, mode) { layVis(rowLayoutEdit(dbp), propId, mode); rowLayoutTidy(dbp) }
/** 페이지 id를 옮길 때(복제 · 가져오기): 레이아웃 탭이 보여 주는 원본 DB. ref(id) → 새 id, ''이면 그 탭을 뺀다. 새 레이아웃 객체를 돌려준다 */
function rowLayoutRemapped(L, ref) {
  if (isObj(L) && isObj(L.mods)) L = { ...L, mods: Object.fromEntries(Object.entries(L.mods).map(([k, m]) => [k, plgNodeMapped(m, ref)])) } // 커스텀 블록 모듈의 데이터 연결
  if (!isObj(L) || !Array.isArray(L.tabs)) return L
  const tabs = L.tabs.filter(isObj).map((t) => {
    const d = ref(str(t.db))
    if (!d) return null
    return { ...t, db: d, views: (Array.isArray(t.views) ? t.views : []).map((v) => (isObj(v) && str(v.db) ? { ...v, db: ref(v.db) || v.db } : v)) }
  }).filter(Boolean)
  const out = { ...L, tabs }
  if (!tabs.length) delete out.tabs
  return out
}

// ---- 레이아웃 탭(연결한 데이터 소스의 보기) -------------------------------------------------------
/** 문서의 레이아웃 탭. all=false: 같은 id면 편집기 임시본의 것이 앞선다(그리기). all=true: 임시본과 문서의 것을 모두(속성 지우기 등 보기 손질) */
function layTabsAll(all = false) {
  const out = [], seen = new Set()
  if (LAY && Array.isArray(LAY.draft.tabs)) for (const t of LAY.draft.tabs) { out.push(t); seen.add(t.id) }
  for (const p of S.doc.pages) {
    const L = p.db && p.db.layout
    if (isObj(L) && Array.isArray(L.tabs)) for (const t of L.tabs) if (isObj(t) && Array.isArray(t.views) && (all || !seen.has(t.id))) out.push(t)
  }
  return out
}
const layTabById = (id) => layTabsAll().find((t) => t.id === id) || null
/** 문서 안(편집기 임시본 말고)의 레이아웃 탭: linkedFix · 정규화 */
function layTabsIn(doc) {
  const out = []
  for (const p of doc.pages) { const L = p.db && p.db.layout; if (isObj(L) && Array.isArray(L.tabs)) for (const t of L.tabs) if (isObj(t) && Array.isArray(t.views)) out.push(t) }
  return out
}
const rowTabName = (t) => t.name || (dbPageOf(t.db) ? titleOf(dbPageOf(t.db)) : tt('찾을 수 없는 데이터베이스'))
/** 행 페이지에서 보고 있는 탭(콘텐츠면 null) */
function rowTabActive(dbp) {
  const L = rowLayout(dbp)
  if (!L.tabbed) return null
  const id = LAY && LAY.dbId === dbp.id ? LAY.tab : ROW_TAB.get(dbp.id)
  return (L.tabs || []).find((t) => t.id === id) || null
}
/** renderDbBody에서: 탭 보기는 관계형으로 지금 행과 이어진 행만 */
function layTabRows(rows, opts) {
  const lt = opts && opts.layTab, t = lt && layTabById(lt.tab)
  if (!t) return rows
  if (t.relNew) return []
  const src = dbPageOf(t.db), p = t.rel && src ? propById(src, t.rel) : null
  if (!p || p.type !== 'relation') return rows
  return rows.filter((r) => relIds(r, p).includes(lt.row))
}
/** addRow에서(commit 안): 레이아웃 탭의 보기에서 만든 새 행은 그 탭을 그린 행과 잇는다 */
function layTabLink(dbId, viewId, row) {
  const k = viewKey(dbId, viewId), t = k !== dbId ? layTabById(k) : null
  if (!t || !t.rel) return
  const rid = LAYTAB_ROW.get(t.id), src = dbPageOf(t.db), p = src && propById(src, t.rel)
  if (!rid || !p || p.type !== 'relation' || !pageById(rid) || src.id !== dbId) return
  setRelation(row, p, [...(Array.isArray(row.props && row.props[p.id]) ? row.props[p.id] : []), rid])
}

// ---- 그리기 ------------------------------------------------------------------------------------
function rowPropValue(row, dbp, p, edit) {
  const v = h('div', { class: 'v' + (edit && editableProp(p) ? ' ed' : '') + ' t-' + p.type }, renderValue(row, p))
  if (isEmptyVal(row, p) && effType(p) !== 'checkbox') v.append(h('span', { class: 'faint' }, tt('비어 있음')))
  const copy = copyValueBtn(row, p) // 마우스를 올리면 줄 오른쪽에 복사 단추(이슈 #30)
  if (copy) v.append(copy)
  bindValueCell(v, dbp.id, row.id, p.id)
  return v
}
function rowPropKey(dbp, p, edit) {
  const k = h('div', { class: 'k', title: edit ? tt('눌러서 속성 편집') : p.name, onclick: edit ? (e) => openPropMenu(dbp.id, p.id, e.currentTarget, null) : null },
    h('span', { class: 'pi' }, typeIcon(p.type)), h('span', { class: 'pn' }, p.name))
  const di = propDescMark(k, p, 'left', edit) // 설명: 이름 뒤 ⓘ, 마우스를 올리면 노션처럼 이름 왼쪽에 말풍선(이슈 #29)
  if (di) k.append(di)
  return k
}
const rowPropLine = (row, dbp, p, edit) => h('div', { class: 'db-prop', dataset: { pid: p.id } }, rowPropKey(dbp, p, edit), rowPropValue(row, dbp, p, edit))
/** 속성 그룹(섹션 밖 · 이름 있는 섹션 · 숨긴 속성 · 하위 항목) */
function renderRowProps(row, dbp, edit) {
  const L = rowLayout(dbp), plan = rowLayoutPlan(row, dbp)
  const box = h('div', { class: 'db-props row-group' + (L.icons === false ? ' no-icons' : '') })
  if (dbLocked(dbp.id)) box.classList.add('locked')
  for (const p of plan.main) box.append(rowPropLine(row, dbp, p, edit))
  for (const x of plan.secs) {
    const fold = ROW_SEC_FOLD.has(dbp.id + ':' + x.s.id)
    box.append(h('div', { class: 'db-sec' + (fold ? ' fold' : ''), dataset: { sec: x.s.id } },
      h('button', { type: 'button', class: 'db-sec-hd', 'aria-expanded': String(!fold), onclick: () => { const k = dbp.id + ':' + x.s.id; if (fold) ROW_SEC_FOLD.delete(k); else ROW_SEC_FOLD.add(k); renderPage() } },
        h('span', null, x.s.name || tt('새 섹션')), svgIcon(fold ? 'chevron-right' : 'chevron-down'), fold && x.props.length ? h('span', { class: 'faint' }, String(x.props.length)) : null),
      fold ? null : x.props.map((p) => rowPropLine(row, dbp, p, edit))))
  }
  if (plan.hidden.length) {
    box.append(h('button', { type: 'button', class: 'db-more-props', onclick: () => { ROW_MORE_OPEN = !ROW_MORE_OPEN; renderPage() } },
      svgIcon(ROW_MORE_OPEN ? 'chevron-down' : 'chevron-right'), ROW_MORE_OPEN ? tt('속성 {n}개 숨기기', { n: plan.hidden.length }) : tt('속성 {n}개 더 보기', { n: plan.hidden.length })))
    if (ROW_MORE_OPEN) for (const p of plan.hidden) box.append(rowPropLine(row, dbp, p, edit))
  }
  hierRowPanel(box, row, dbp, edit)
  if (edit) box.append(h('div', { class: 'db-prop-acts' },
    h('div', { class: 'db-prop-add', onclick: (e) => addProp(dbp.id, e.currentTarget, null) }, ico(tt('+ 속성 추가')))))
  return box
}
/** 속성 하나짜리 모듈: 라벨(작게) 아래에 값 */
function renderRowMod(row, dbp, p, edit) {
  const L = rowLayout(dbp)
  return h('div', { class: 'db-props row-mod' + (L.icons === false ? ' no-icons' : '') + (dbLocked(dbp.id) ? ' locked' : ''), dataset: { mod: p.id } }, rowPropLine(row, dbp, p, edit))
}
/** 모듈 목록의 한 자리 */
function renderRowItem(row, dbp, it, edit) {
  if (it === LAY_GROUP) return renderRowProps(row, dbp, edit)
  if (layIsPlg(it)) return plgRenderMod(row, dbp, it)
  const p = propById(dbp, it)
  return p ? renderRowMod(row, dbp, p, edit) : null
}
/** 제목 아래 고정 속성(머리 안). 값 칸은 속성 그룹과 같은 방식으로 편집한다. */
function renderRowPins(row, dbp, edit) {
  const L = rowLayout(dbp), pins = rowLayoutPlan(row, dbp).pins
  if (!pins.length) return null
  const box = h('div', { class: 'db-props db-pins' + (L.pinLabels === false ? ' no-labels' : '') + (L.icons === false ? ' no-icons' : ''), dataset: { mo: 'pins' } })
  if (dbLocked(dbp.id)) box.classList.add('locked')
  for (const p of pins) {
    const v = rowPropValue(row, dbp, p, edit), line = h('div', { class: 'db-prop db-pin', dataset: { pid: p.id } }, rowPropKey(dbp, p, edit), v)
    if (L.pinLabels === false && isEmptyVal(row, p) && effType(p) !== 'checkbox') { // 라벨이 없으면 빈 값 자리에 아이콘 + 이름을 흐리게(노션)
      line.classList.add('blank')
      const f = v.querySelector(':scope > .faint')
      if (f) f.replaceChildren(h('span', { class: 'pi' }, typeIcon(p.type)), p.name)
    }
    box.append(line)
  }
  return box
}
/** 세부 정보 패널을 쓰는가(패널에 모듈이 있고, 사용자가 숨기지 않았다) */
const rowPanelHas = (dbp) => !!(rowLayout(dbp).side || []).length
const rowPanelOn = (dbp) => rowPanelHas(dbp) && !lsGet(ROW_PANEL_KEY, false)
function rowPanelHide(hide) { lsSet(ROW_PANEL_KEY, !!hide); renderAll() }
/** 패널을 옆에 둘 너비가 되는지: 모자라면(창 · 좁은 화면) 제목 아래에 그대로 둔다 */
function rowPanelFit(page) {
  const wide = (page.parentElement ? page.parentElement.clientWidth : innerWidth) >= 1000
  page.classList.toggle('panel-narrow', !wide)
  if (!rowPanelFit.bound) { rowPanelFit.bound = true; addEventListener('resize', () => { for (const el of document.querySelectorAll('.page.with-panel')) rowPanelFit(el) }) }
}
/** 오른쪽 세부 정보 패널(숨겼거나 비었으면 null) */
function renderRowPanel(row, dbp, edit) {
  if (!rowPanelOn(dbp)) return null
  const box = h('div', { class: 'row-panel' },
    h('div', { class: 'row-panel-hd' }, h('button', { type: 'button', class: 'row-panel-x', title: tt('세부 정보 숨기기'), 'aria-label': tt('세부 정보 숨기기'), onclick: () => rowPanelHide(true) }, svgIcon('chevrons-right'))))
  for (const it of rowLayout(dbp).side) { const el = renderRowItem(row, dbp, it, edit); if (el) box.append(el) }
  return box
}
/** renderPageBody에서: 행 페이지 머리(세부 정보 보기/숨기기 · 고정 속성) */
function rowPageHead(head, row, dbp, edit) {
  if (rowPanelHas(dbp)) {
    const on = rowPanelOn(dbp)
    head.append(h('button', { type: 'button', class: 'row-panel-show', 'aria-pressed': String(on), onclick: () => rowPanelHide(on) }, on ? tt('세부 정보 숨기기') : tt('세부 정보 보기')))
  }
  const pins = renderRowPins(row, dbp, edit)
  if (pins) head.append(pins)
}
/** 탭 줄: 콘텐츠 + 연결한 데이터 소스 */
function renderRowTabs(dbp, active) {
  const L = rowLayout(dbp)
  const btn = (id, icon, name, on) => h('button', { type: 'button', class: 'row-tab' + (on ? ' on' : ''), role: 'tab', 'aria-selected': String(on), dataset: { tab: id },
    onclick: () => { if (on) return; ROW_TAB.set(dbp.id, id); renderPage() } }, svgIcon(icon), h('span', null, name))
  return h('div', { class: 'row-tabs', role: 'tablist' }, btn('', 'file-text', L.contentName || tt('콘텐츠'), !active),
    (L.tabs || []).map((t) => btn(t.id, 'table', rowTabName(t), active === t)))
}
/** 탭이 보여 주는 데이터 소스의 보기(링크된 보기처럼 그린다) */
function renderRowTabView(row, t) {
  const src = dbPageOf(t.db)
  const box = h('div', { class: 'row-tabview', dataset: { tab: t.id } })
  if (!src) { box.append(h('div', { class: 'faint pad' }, tt('원본 데이터베이스를 찾을 수 없습니다'))); return box }
  if (row.id) LAYTAB_ROW.set(t.id, row.id)
  box.append(renderDb(src, { lk: t.id, inline: true, layTab: { tab: t.id, row: row.id } }))
  return box
}
/** renderPageBody에서: 행 페이지의 몸(패널 · 탭 줄 · 속성 모듈 · 토론과 콘텐츠). discussion은 페이지 토론 상자(없으면 null) */
function rowPageBody(p, dbp, edit, discussion) {
  const L = rowLayout(dbp), tab = rowTabActive(dbp)
  const panel = renderRowPanel(p, dbp, edit)
  if (panel) ui.page.append(panel)
  if (L.tabbed) ui.page.append(renderRowTabs(dbp, tab))
  if (tab) {
    ui.page.append(renderRowTabView(p, tab))
    ui.blocks.hidden = true
    ui.page.append(ui.blocks)
    hideGutter()
    return
  }
  for (const it of L.page || [LAY_GROUP]) { const el = renderRowItem(p, dbp, it, edit); if (el) ui.page.append(el) }
  for (const k of L.bottom === 'content' ? ['content', 'discuss'] : ['discuss', 'content']) {
    if (k === 'discuss') { if (discussion) { ui.page.append(discussion); cmAfterAppend(discussion) } continue }
    ui.page.append(ui.blocks)
    renderBlocks()
    appendTemplateHint(p, dbp, edit)
    renderTplHint(p, edit)
  }
}
/** 행 페이지의 페이지 토론을 레이아웃이 숨겼는가 */
const rowDiscussOff = (p) => !!(p && isRowPage(p) && rowLayout(dbPageOf(p.parent)).discuss === false)
