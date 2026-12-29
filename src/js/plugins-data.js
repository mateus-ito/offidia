// ---- 커스텀 블록의 데이터 연결(노션 Custom blocks의 data source · page binding) ------------------------------
// 블록 · 보기 · 페이지 종류의 정의는 쓸 데이터의 모양만 밝힌다(blocks.define의 dataSources · pages). 어느 데이터베이스의 어느 속성을
// 그 자리에 쓸지는 블록마다 사용자가 고른다("데이터 연결" 창). 그래서 같은 블록을 속성 이름이 다른 데이터베이스에도 쓸 수 있고,
// 플러그인은 문서 전체(doc:read)가 아니라 사용자가 연결한 것의 짝지은 속성만 본다.
//   dataSources: { tasks: { name, description?, optional?, properties: { done: { name, type: 'checkbox' | [유형…], optional? } } } }
//   pages: { brief: { name, description?, optional? } }
// 저장(블록 · 보기 · 레이아웃 모듈에 같은 모양): bind: { sources: { 키 → { db, props: { 키 → 속성 id } } }, pages: { 키 → 페이지 id } }
//   플러그인은 bind를 바꾸지 못한다(plugins-api.js가 걸러 낸다): 연결은 사용자(또는 허용받은 AI 에이전트)만 정한다.
// 권한: linked:read(연결한 데이터베이스 · 페이지와 블록이 놓인 페이지의 속성 읽기) · linked:write(바꾸기). doc:read · doc:write가 있으면 연결한 것은 그것으로도 된다.
//   데이터베이스 보기가 자기 데이터베이스를 읽는 것은 권한이 필요 없다(ctx.rows와 같다).
// 값은 그릴 때와 문서가 바뀔 때마다 틀에 밀어 넣는다(plgViewPush): 플러그인은 update(el, ctx)에서 새 ctx.sources를 받는다.
const PLG_SRC_ROWS = 2000 // 데이터 소스 하나에서 틀로 보내는 행 수
const PLG_TYPE_ALIAS = { rich_text: 'text', phone_number: 'phone', people: 'person', string: 'text', boolean: 'checkbox' }
const PLG_NEW = '@new' // 연결 창에서: 새 데이터베이스 · 새 속성
const PLG_NEW_TYPES = new Set(['text', 'number', 'select', 'multi_select', 'status', 'date', 'checkbox', 'url', 'email', 'phone', 'person', 'files'])
const plgKeyOk = (k) => plgIdOk(k) && k !== '__proto__'

// ---- 선언 · 저장 값의 정리 ----
/** 믿지 않는 선언 → { sources, pages }. 아무것도 없으면 null */
function plgDecl(d) {
  const sources = {}, pages = {}
  if (isObj(d.dataSources)) for (const [k, s] of Object.entries(d.dataSources).slice(0, 10)) {
    if (!plgKeyOk(k) || !isObj(s)) continue
    const props = {}
    if (isObj(s.properties)) for (const [pk, p0] of Object.entries(s.properties).slice(0, 50)) {
      if (!plgKeyOk(pk)) continue
      const p = isObj(p0) ? p0 : { type: p0 }
      const types = [].concat(p.type || []).map((t) => PLG_TYPE_ALIAS[t] || str(t)).filter((t) => Object.hasOwn(DB_TYPES, t)).slice(0, 10)
      props[pk] = { name: str(p.name).slice(0, 80) || pk, types, optional: !!p.optional }
    }
    sources[k] = { name: str(s.name).slice(0, 80) || k, description: str(s.description).slice(0, 300), optional: !!s.optional, props }
  }
  if (isObj(d.pages)) for (const [k, p] of Object.entries(d.pages).slice(0, 10)) {
    if (plgKeyOk(k)) pages[k] = { name: str(isObj(p) ? p.name : p).slice(0, 80) || k, description: str(isObj(p) && p.description).slice(0, 300), optional: !!(isObj(p) && p.optional) }
  }
  return Object.keys(sources).length || Object.keys(pages).length ? { sources, pages } : null
}
/** 문서에 저장된 연결 → 정리본. 비었으면 null */
function plgBindOf(v) {
  if (!isObj(v)) return null
  const sources = {}, pages = {}
  if (isObj(v.sources)) for (const [k, s] of Object.entries(v.sources).slice(0, 20)) {
    if (!plgKeyOk(k) || !isObj(s) || !str(s.db)) continue
    const props = {}
    if (isObj(s.props)) for (const [pk, id] of Object.entries(s.props).slice(0, 50)) if (plgKeyOk(pk) && typeof id === 'string') props[pk] = id.slice(0, 100)
    sources[k] = { db: str(s.db), props }
  }
  if (isObj(v.pages)) for (const [k, id] of Object.entries(v.pages).slice(0, 20)) if (plgKeyOk(k) && str(id)) pages[k] = str(id)
  const out = {}
  if (Object.keys(sources).length) out.sources = sources
  if (Object.keys(pages).length) out.pages = pages
  return Object.keys(out).length ? out : null
}
/** 노드(블록 · 보기 · 모듈)에 정리한 연결을 넣는다 */
function plgBindNorm(from, out) { const b = plgBindOf(from.bind); if (b) out.bind = b; else delete out.bind }
/** 페이지 id를 옮길 때(복제 · 가져오기 · 템플릿): ref(id) → 새 id, ''이면 그 연결을 뺀다. 새 객체를 돌려준다 */
function plgBindMapped(bind, ref) {
  const b = plgBindOf(bind)
  if (!b) return null
  for (const [k, s] of Object.entries(b.sources || {})) { const d = ref(s.db); if (d) b.sources[k] = { ...s, db: d }; else delete b.sources[k] }
  for (const [k, id] of Object.entries(b.pages || {})) { const d = ref(id); if (d) b.pages[k] = d; else delete b.pages[k] }
  return plgBindOf(b)
}
/** 플러그인 블록 · 보기 하나를 옮긴 사본(연결이 없으면 그대로) */
function plgNodeMapped(x, ref) {
  if (!isObj(x) || x.type !== 'plugin' || !isObj(x.bind)) return x
  const bind = plgBindMapped(x.bind, ref), out = { ...x }
  if (bind) out.bind = bind; else delete out.bind
  return out
}
/** 레이아웃 모듈의 정리(db-row-layout.js) */
function plgModNorm(m) {
  const out = { type: 'plugin' }
  BLOCK_DEFS.plugin.normalize(m, out)
  delete out.full
  return out
}

// ---- 짝 맞추기 ----
/** 이 속성을 그 자리에 쓸 수 있는가: 유형이 맞거나, 결과가 그 유형인 수식 · 롤업 */
const plgPropFits = (p, d) => p.type !== 'button' && (!d.types.length || d.types.includes(p.type) || ((p.type === 'formula' || p.type === 'rollup') && d.types.includes(effType(p))))
/** 선언한 속성 ↔ 데이터베이스의 속성: 이름(키)이 같은 것, 그다음 꼭 필요한 것은 유형이 맞는 첫 속성. keep에 있는 짝은 그대로 */
function plgAutoMap(dbp, decl, keep = {}) {
  const out = {}, used = new Set(), low = (s) => str(s).trim().toLowerCase()
  const take = (k, p) => { out[k] = p.id; used.add(p.id) }
  for (const [k, d] of Object.entries(decl.props)) { const p = keep[k] && propById(dbp, keep[k]); if (p && plgPropFits(p, d)) take(k, p) }
  for (const [k, d] of Object.entries(decl.props)) {
    if (k in out) continue
    const p = dbp.db.props.find((x) => !used.has(x.id) && plgPropFits(x, d) && (low(x.name) === low(d.name) || low(x.name) === low(k)))
    if (p) take(k, p)
  }
  for (const [k, d] of Object.entries(decl.props)) {
    if (k in out || d.optional || !d.types.length) continue
    const p = dbp.db.props.find((x) => !used.has(x.id) && plgPropFits(x, d))
    if (p) take(k, p)
  }
  return out
}

// ---- 틀 ↔ 문서의 자리 ----
// ref: { pageId, blockId } 블록 · { dbId, viewId } 보기 · { pageId, mod: { dbId, key } } 행 레이아웃의 모듈
const plgRefOf = (v) => (v.type === 'view' ? (v.payload ? { dbId: v.payload.dbId, viewId: v.payload.viewId } : {}) : { pageId: v.pageId, blockId: v.blockId, mod: v.mod })
/** 그 자리의 노드(블록 · 보기 · 모듈). 없어졌으면 null */
function plgNodeAt(ref) {
  if (ref.mod) { const d = dbPageOf(ref.mod.dbId), L = d && rowLayout(d); return (L && isObj(L.mods) && L.mods[ref.mod.key]) || null }
  if (ref.viewId) return viewOf(ref.dbId, ref.viewId) || null
  const p = pageById(ref.pageId)
  return (p && p.blocks.find((x) => x.id === ref.blockId && x.type === 'plugin')) || null
}
/** 노드의 선언(그 플러그인이 돌고 있을 때만) */
function plgDeclAt(node, view) {
  const host = node && PLR.hosts.get(str(node.plugin)), d = host && host.ready ? (view ? host.views : host.blocks)[str(node.kind)] : null
  return (d && d.decl) || null
}
/** 노드를 바꾼다(실행 취소 한 번). 레이아웃 편집기가 열려 있으면 그 임시본에 */
function plgNodeEdit(ref, fn) {
  if (ref.mod && LAY && LAY.dbId === ref.mod.dbId) { layDo((L) => { const m = L.mods && L.mods[ref.mod.key]; if (m) fn(m) }); return }
  commit(() => { const n = plgNodeAt(ref); if (n) fn(n) }, ref.pageId && pageById(ref.pageId) ? { page: pageById(ref.pageId) } : {})
}

// ---- 틀에 보낼 값 ----
const plgPerm = (rec, p) => (rec.manifest.permissions || []).includes(p)
const plgCanRead = (rec) => plgPerm(rec, 'linked:read') || plgPerm(rec, 'doc:read')
const plgCanWrite = (rec) => plgPerm(rec, 'linked:write') || plgPerm(rec, 'doc:write')
/** 데이터 소스 자리 하나: { decl, dbp, props: { 키 → 속성 | null }, own, bound }. 보기에서 연결하지 않은 자리는 그 보기의 데이터베이스다 */
function plgSourceAt(v, key) {
  const ref = plgRefOf(v), node = plgNodeAt(ref), decl = plgDeclAt(node, v.type === 'view'), d = decl && Object.hasOwn(decl.sources, key) ? decl.sources[key] : null
  if (!d) return null
  const set = isObj(node.bind) && isObj(node.bind.sources) ? node.bind.sources[key] : null
  const dbp = set ? dbPageOf(set.db) : v.type === 'view' ? dbPageOf(ref.dbId) : null
  const map = dbp ? (set && Object.keys(set.props || {}).length ? set.props : plgAutoMap(dbp, d)) : {}, props = {}
  for (const [k, x] of Object.entries(d.props)) { const p = dbp && map[k] ? propById(dbp, map[k]) : null; props[k] = p && plgPropFits(p, x) ? p : null }
  return { decl: d, dbp: dbp || null, props, own: v.type === 'view' && !!dbp && dbp.id === ref.dbId, bound: !!set }
}
function plgSourceOut(v, key) {
  const at = plgSourceAt(v, key), out = { key, name: at.decl.name, status: 'ok', id: null, title: '', properties: {}, missing: [], rows: [], more: false }
  if (!at.dbp) { out.status = at.bound ? 'unavailable' : 'not_bound'; return out }
  if (!at.own && !plgCanRead(v.rec)) { out.status = 'no_permission'; return out }
  out.id = at.dbp.id; out.title = at.dbp.title || ''
  const pairs = Object.entries(at.props)
  for (const [k, p] of pairs) {
    if (!p) { out.properties[k] = null; if (!at.decl.props[k].optional) out.missing.push(k); continue }
    out.properties[k] = { id: p.id, name: p.name, type: p.type }
    if (OPTION_TYPES.has(p.type)) out.properties[k].options = propOpts(p).map((x) => (p.type === 'status' ? { name: x.name, color: x.color || 'default', group: statusGroup(x) } : { name: x.name, color: x.color || 'default' }))
  }
  // 보기의 것은 그 보기의 필터 · 정렬을 거친 행이다
  const rows = at.own && v.rows ? v.rows : dbRows(at.dbp)
  out.more = rows.length > PLG_SRC_ROWS
  out.rows = rows.slice(0, PLG_SRC_ROWS).map((r) => {
    const values = {}
    for (const [k, p] of pairs) if (p) { const x = p.type === 'title' ? r.title || '' : aiRowValue(r, p); values[k] = x === undefined ? (p.type === 'checkbox' ? false : null) : x }
    return { id: r.id, title: r.title || '', icon: iconText(r.icon), values }
  })
  return out
}
/** 페이지 하나의 제목 · 아이콘 · (행이면) 속성 값 */
function plgPageInfo(p) {
  const o = { id: p.id, title: p.title || '', icon: iconText(p.icon) }
  if (isRowPage(p)) { const d = dbPageOf(p.parent); if (d) { o.databaseId = d.id; o.values = aiRowInfo(d, p).values } }
  return o
}
function plgPageRef(v, key) {
  const node = plgNodeAt(plgRefOf(v)), decl = plgDeclAt(node, v.type === 'view'), d = decl && Object.hasOwn(decl.pages, key) ? decl.pages[key] : null
  if (!d) return null
  const id = (isObj(node.bind) && isObj(node.bind.pages) && node.bind.pages[key]) || ''
  return { decl: d, id, page: id ? pageById(id) : null }
}
/** 이 틀에 보낼 연결 값: { sources, pages, containingPage }. 선언도 권한도 없으면 빈 객체 */
function plgLinked(v) {
  const node = plgNodeAt(plgRefOf(v)), decl = plgDeclAt(node, v.type === 'view'), out = {}
  if (decl) {
    out.sources = {}; out.pages = {}
    for (const k of Object.keys(decl.sources)) out.sources[k] = plgSourceOut(v, k)
    for (const k of Object.keys(decl.pages)) {
      const r = plgPageRef(v, k), o = { key: k, name: r.decl.name, status: !r.id ? 'not_bound' : !r.page ? 'unavailable' : plgCanRead(v.rec) ? 'ok' : 'no_permission' }
      out.pages[k] = o.status === 'ok' ? { ...plgPageInfo(r.page), ...o } : o
    }
  }
  // doc:read만으로는 보내지 않는다: 이미 있는 플러그인이 제목을 칠 때마다 다시 그려지지 않게
  if (v.type === 'block' && plgPerm(v.rec, 'linked:read')) { const p = pageById(v.pageId); if (p) out.containingPage = plgPageInfo(p) }
  return out
}
/** 문서가 바뀌면 값이 달라질 수 있는 틀인가 */
const plgWatches = (v) => (v.type === 'block' && plgPerm(v.rec, 'linked:read')) || (v.type !== 'panel' && !!plgDeclAt(plgNodeAt(plgRefOf(v)), v.type === 'view'))
let plgPushTimer = 0
changeHooks.push(() => {
  if (!PLR.views.size) return
  clearTimeout(plgPushTimer)
  plgPushTimer = setTimeout(() => {
    for (const v of PLR.views) {
      if (v.type === 'panel' || !v.frame.isConnected) continue
      if (plgWatches(v) || (v.type === 'block' && (Number((plgNodeAt(plgRefOf(v)) || {}).height) || 0) !== (v.fixed || 0))) plgViewPush(v)
    }
  }, 60)
})

// ---- 연결 안내 · 단추(틀 위) ----
/** 아직 채우지 않은 자리의 이름들: 연결하지 않은(또는 사라진) 데이터 소스 · 페이지, 짝이 없는 속성 */
function plgUnlinked(v) {
  const decl = plgDeclAt(plgNodeAt(plgRefOf(v)), v.type === 'view'), out = []
  if (!decl) return out
  for (const [k, d] of Object.entries(decl.sources)) {
    const at = plgSourceAt(v, k)
    if (!at.dbp) { if (!d.optional || at.bound) out.push(d.name); continue }
    for (const [pk, p] of Object.entries(at.props)) if (!p && !d.props[pk].optional) out.push(d.name + ' › ' + d.props[pk].name)
  }
  for (const [k, d] of Object.entries(decl.pages)) { const r = plgPageRef(v, k); if (!r.page && (!d.optional || r.id)) out.push(d.name) }
  return out
}
function plgLinkBar(v) {
  const slot = v.frame.parentElement && v.frame.parentElement.querySelector(':scope > .plg-link-slot')
  if (!slot) return
  const ref = plgRefOf(v), node = plgNodeAt(ref), decl = plgDeclAt(node, v.type === 'view')
  const page = pageById(v.type === 'view' ? ref.dbId : v.pageId), edit = !!decl && plgViewEdit(page), need = edit ? plgUnlinked(v) : []
  const sig = JSON.stringify([edit, need])
  if (slot.dataset.sig === sig) return
  slot.dataset.sig = sig
  const open = () => void plgOpenLink(ref)
  slot.replaceChildren(...(!edit ? [] : need.length
    ? [h('div', { class: 'plg-link' }, svgIcon('database'), h('span', null, tt('연결이 필요합니다: {names}', { names: need.slice(0, 4).join(', ') + (need.length > 4 ? ' …' : '') })), h('button', { type: 'button', class: 'xb', onclick: open }, tt('데이터 연결…')))]
    : [h('div', { class: 'plg-tools' }, h('button', { type: 'button', title: tt('데이터 연결…'), 'aria-label': tt('데이터 연결…'), onclick: open }, svgIcon('database')))]))
}
/** 블록 메뉴(⋮⋮)의 항목 */
function plgBlockMenu(b) {
  const ref = { pageId: (plgPageOfBlock(b.id) || curPage()).id, blockId: b.id }
  return [
    plgDeclAt(b, false) && { label: tt('데이터 연결…'), icon: 'database', hint: tt('이 블록이 쓸 데이터베이스와 속성'), action: () => void plgOpenLink(ref) },
    b.height && { label: tt('내용에 맞추기'), icon: 'chevrons-up-down', hint: tt('끌어서 정한 높이 지우기'), action: () => plgNodeEdit(ref, (n) => { delete n.height }) },
  ].filter(Boolean)
}

// ---- 데이터 연결 창 ----
/** 선언한 속성 하나를 새로 만들 때의 속성 */
function plgPropNew(dbp, d) {
  const type = d.types.find((t) => PLG_NEW_TYPES.has(t)) || 'text', names = new Set(dbp.db.props.map((p) => p.name))
  let name = d.name
  for (let n = 2; names.has(name); n++) name = `${d.name} ${n}`
  const p = { id: uid('c'), name, type }
  if (type === 'status') p.options = statusDefault(); else if (OPTION_TYPES.has(type)) p.options = []
  return p
}
/** 선언에 맞는 새 데이터베이스 페이지(commit 안에서) */
function plgDbNew(d, parentId) {
  const np = newPage(d.name, parentId)
  np.blocks = []
  np.db = { props: [{ id: 'title', name: (Object.values(d.props).find((p) => p.types.includes('title')) || { name: tt('이름') }).name, type: 'title' }], views: [] }
  for (const p of Object.values(d.props)) if (!p.types.includes('title') && (!p.types.length || p.types.some((t) => PLG_NEW_TYPES.has(t)))) np.db.props.push(plgPropNew(np, p))
  np.db = normalizeDb(np.db)
  S.doc.pages.push(np)
  return np
}
/** 데이터 연결 창: 자리마다 데이터베이스(페이지)와 속성을 고른다. 저장했으면 true */
async function plgOpenLink(ref) {
  const node = plgNodeAt(ref), view = !!ref.viewId, decl = plgDeclAt(node, view)
  if (!decl || !needEdit()) return false
  const rec = plgById(str(node.plugin)), bind = plgBindOf(node.bind) || {}
  const src = {}, pages = { ...(bind.pages || {}) }
  for (const [k, d] of Object.entries(decl.sources)) {
    const b = (bind.sources || {})[k], dbp = dbPageOf(b ? b.db : view ? ref.dbId : '')
    src[k] = { db: b ? b.db : '', props: dbp ? (b && Object.keys(b.props).length ? { ...b.props } : plgAutoMap(dbp, d)) : {} }
  }
  const all = livePages().filter((p) => !p.tpl), dbs = all.filter((p) => p.db)
  const label = (p) => (iconText(p.icon) ? iconText(p.icon) + ' ' : '') + titleOf(p) + (p.parent && pageById(p.parent) ? ' — ' + titleOf(pageById(p.parent)) : '')
  const select = (name, pairs, value, onchange) => { // 저장된 값이 목록에 없으면(지워진 것) 그대로 보인다
    if (value && !pairs.some(([v]) => v === value)) pairs = [...pairs, [value, tt('(찾을 수 없음)')]]
    return h('select', { class: 'st-sel', 'aria-label': name, onchange: (e) => onchange(e.target.value) }, pairs.map(([v, t]) => h('option', { value: v, selected: v === value }, t)))
  }
  const box = h('div', { class: 'plg-linkbox' })
  const paint = () => {
    box.replaceChildren(...Object.entries(decl.sources).map(([k, d]) => {
      const s = src[k], fresh = s.db === PLG_NEW, dbp = fresh ? null : dbPageOf(s.db || (view ? ref.dbId : ''))
      const none = view ? tt('이 보기의 데이터베이스') : tt('연결 안 함')
      return h('section', { class: 'plg-linksrc', dataset: { source: k } },
        h('div', { class: 'plg-link-h' }, svgIcon('database'), h('b', null, d.name), d.optional && h('small', null, tt('선택 사항'))),
        d.description && h('div', { class: 'plg-set-desc' }, d.description),
        select(d.name, [['', none], ...dbs.map((p) => [p.id, label(p)]), [PLG_NEW, tt('+ 맞는 새 데이터베이스 만들기')]], s.db, (v) => { s.db = v; const n = v === PLG_NEW ? null : dbPageOf(v || (view ? ref.dbId : '')); s.props = n ? plgAutoMap(n, d) : {}; paint() }),
        fresh && h('div', { class: 'plg-set-desc' }, tt('이 블록이 쓰는 속성을 모두 갖춘 데이터베이스를 만들어 연결합니다')),
        dbp && Object.keys(d.props).length > 0 && h('div', { class: 'plg-map' }, Object.entries(d.props).map(([pk, x]) => h('label', { class: 'plg-map-row' + (!s.props[pk] && !x.optional ? ' need' : ''), dataset: { prop: pk } },
          h('span', { class: 'plg-map-k' }, typeIcon(x.types[0] || 'text'), x.name, x.optional && h('small', null, tt('선택 사항'))),
          select(x.name, [['', tt('없음')], ...dbp.db.props.filter((p) => plgPropFits(p, x)).map((p) => [p.id, p.name]),
            ...(!dbLocked(dbp.id) && (!x.types.length || x.types.some((t) => PLG_NEW_TYPES.has(t))) ? [[PLG_NEW, tt('+ 새 속성 만들기')]] : [])], s.props[pk] || '', (v) => { s.props[pk] = v; paint() })))))
    }), ...Object.entries(decl.pages).map(([k, d]) => h('section', { class: 'plg-linksrc', dataset: { page: k } },
      h('div', { class: 'plg-link-h' }, svgIcon('file-text'), h('b', null, d.name), d.optional && h('small', null, tt('선택 사항'))),
      d.description && h('div', { class: 'plg-set-desc' }, d.description),
      select(d.name, [['', tt('연결 안 함')], ...all.map((p) => [p.id, label(p)])], pages[k] || '', (v) => { pages[k] = v }))),
    h('p', { class: 'x-note' }, plgCanWrite(rec) ? tt('이 플러그인은 연결한 데이터베이스 · 페이지에서 여기서 고른 속성을 읽고 바꿀 수 있습니다.') : tt('이 플러그인은 연결한 데이터베이스 · 페이지에서 여기서 고른 속성만 읽습니다.')))
  }
  paint()
  const ok = await modal({ title: tt('데이터 연결'), body: box, actions: [{ label: tt('취소'), value: false }, { label: tt('연결'), value: true, primary: true }] })
  if (!ok || !needEdit() || !plgNodeAt(ref)) return false
  const made = {}, parent = ref.pageId && pageById(ref.pageId) && !isRowPage(pageById(ref.pageId)) && !pageById(ref.pageId).db ? ref.pageId : null
  const apply = (n) => {
    const out = { sources: {}, pages }
    for (const [k, s] of Object.entries(src)) {
      const d = decl.sources[k]
      if (s.db === PLG_NEW) { const np = made[k] || (made[k] = plgDbNew(d, parent)); out.sources[k] = { db: np.id, props: plgAutoMap(np, d) }; continue }
      const dbp = dbPageOf(s.db || (view ? ref.dbId : ''))
      if (!dbp) { if (s.db) out.sources[k] = s; continue }
      const props = {}
      for (const [pk, id] of Object.entries(s.props)) {
        if (id !== PLG_NEW) { props[pk] = id; continue }
        const p = plgPropNew(dbp, d.props[pk])
        dbp.db.props.push(p)
        props[pk] = p.id
      }
      out.sources[k] = { db: dbp.id, props }
    }
    const b = plgBindOf(out)
    if (b) n.bind = b; else delete n.bind
  }
  plgNodeEdit(ref, apply)
  dbCacheClear()
  return true
}

// ---- 요청: 연결한 것을 바꾸고 연다(plugins-api.js의 plgOp가 넘긴다) ----
let plgUrlAsk = null // 외부 링크 묻기 { no: 거절한 시각들, until: 이때까지 묻지 않음 } — 플러그인마다
function plgDataOp(src, op, args) {
  const rec = src.rec
  const editing = () => {
    if (!plgCanWrite(rec)) throw new Error('add "linked:write" to permissions in manifest.json')
    if (S.mode !== 'edit') throw new Error('offidia is in view mode: documents change only in edit mode')
  }
  const own = (k) => { if (src.type !== 'block' && src.type !== 'view') throw new Error(op + ' works only inside a block or a view'); return str(k) }
  const source = (k) => {
    const at = plgSourceAt(src, own(k))
    if (!at) throw new Error('unknown data source key ' + JSON.stringify(k))
    if (!at.dbp) throw new Error(`data source ${JSON.stringify(k)} is ` + (at.bound ? 'unavailable' : 'not connected'))
    if (!at.own && !plgCanRead(rec)) throw new Error('add "linked:read" to permissions in manifest.json')
    return at
  }
  const rowOf = (at, id) => { const r = pageById(str(id)); if (!r || r.parent !== at.dbp.id || r.tpl) throw new Error('no row ' + JSON.stringify(id) + ' in this data source'); return r }
  const open = (p) => { if (pageLocked(p)) throw new Error('the page is locked'); return p }
  const ai = (f) => { try { return f() } catch (e) { if (e && e.aiTool) throw new Error(e.message); throw e } }
  /** { 선언한 키 → 값 } → { 속성 id → 값 }. 짝이 없는 키는 거절한다 */
  const byId = (at, values) => {
    const out = {}
    for (const [k, v] of Object.entries(isObj(values) ? values : {})) {
      const p = Object.hasOwn(at.props, k) ? at.props[k] : undefined
      if (p === undefined) throw new Error('unknown property key ' + JSON.stringify(k))
      if (!p) throw new Error(`property ${JSON.stringify(k)} is not connected`)
      out[p.id] = v
    }
    ai(() => { for (const [id, v] of Object.entries(out)) aiValue(aiProp(at.dbp, id), v, {}, true) }) // 먼저 맞춰 본다: 틀린 값이면 아무것도 바꾸지 않는다
    return out
  }
  switch (op) {
    case 'source.openRow': { const at = source(args[0]), r = rowOf(at, args[1]); openRow(r.id, { dbId: at.dbp.id, mode: ['side', 'center', 'full'].includes(args[2]) ? args[2] : '' }); return true }
    case 'source.update': {
      editing()
      const at = source(args[0]), r = open(rowOf(at, args[1])), values = byId(at, args[2])
      commit(() => ai(() => aiSetValues(at.dbp, r, values, {}, false)), { page: r })
      dbCacheClear()
      return true
    }
    case 'source.add': {
      editing()
      const at = source(args[0]), values = byId(at, args[1])
      let ids = []
      commit(() => { ids = ai(() => aiInsertRows(at.dbp, [{ values, markdown: '' }], {})) })
      return ids[0] || null
    }
    case 'source.remove': { editing(); const at = source(args[0]), r = open(rowOf(at, args[1])); trashRows([r.id]); return true }
    case 'page.open': case 'page.update': {
      const k = own(args[0]), r = k ? plgPageRef(src, k) : null
      if (k && !r) throw new Error('unknown page key ' + JSON.stringify(k))
      const p = k ? r.page : src.type === 'block' ? pageById(src.pageId) : null
      if (!p) throw new Error(k ? `page ${JSON.stringify(k)} is not connected` : 'there is no containing page here')
      if (op === 'page.open') { if (isRowPage(p) && p.id !== S.pageId) openRow(p.id, {}); else go(p.id); return true }
      editing(); open(p)
      const o = isObj(args[1]) ? args[1] : {}, dbp = isRowPage(p) ? dbPageOf(p.parent) : null, values = isObj(o.values) ? o.values : {}
      if (Object.keys(values).length && !dbp) throw new Error('this page is not a database row: it has no property values')
      ai(() => { for (const [n, v] of Object.entries(values)) aiValue(aiProp(dbp, n), v, {}, true) })
      if (typeof o.icon === 'string' && /^(?:[a-z][\w+.-]*:\/\/|(?:asset|blob|data):)/i.test(o.icon.trim())) throw new Error('page icon: use an emoji or "icon:<lucide name>"')
      commit(() => {
        if (typeof o.title === 'string') { p.title = o.title.replace(/\n/g, ' ').slice(0, 500); delete p.titleHtml }
        if (typeof o.icon === 'string') p.icon = o.icon.trim().slice(0, 200)
        if (Object.keys(values).length) ai(() => aiSetValues(dbp, p, values, {}, false))
      }, { page: p })
      dbCacheClear()
      return true
    }
    case 'ui.connect': {
      if (src.type !== 'block' && src.type !== 'view') throw new Error('ui.connect works only inside a block or a view')
      if (S.mode !== 'edit') throw new Error('offidia is in view mode: connections change only in edit mode')
      if ($('.modal-back')) throw new Error('another dialog is open')
      return plgOpenLink(plgRefOf(src))
    }
    case 'ui.openUrl': return plgOpenUrl(rec, str(args[0]))
  }
  throw new Error('unknown operation ' + JSON.stringify(op))
}
/** 바깥 링크 열기: 'net:'으로 밝힌 https 주소만, 주소 전체를 보이고 물은 뒤에. 10초 안에 세 번 거절하면 1분 동안 묻지 않는다(노션과 같다) */
async function plgOpenUrl(rec, url) {
  let u = null
  try { u = new URL(url) } catch { /* 아래에서 거절 */ }
  if (!u || u.protocol !== 'https:' || u.username || u.password || u.href.length > 2048) throw new Error('openUrl: give an absolute https address without credentials (2048 characters max)')
  if (!plgUrlOk(rec, u.href)) throw new Error(`${u.origin} is not allowed — add "net:${u.origin}" to permissions in manifest.json`)
  plgUrlAsk = plgUrlAsk || new Map()
  const st = plgUrlAsk.get(rec.id) || { no: [], until: 0 }
  plgUrlAsk.set(rec.id, st)
  if (Date.now() < st.until) throw new Error('the user declined several times: links are paused for a minute')
  if ($('.modal-back')) throw new Error('another dialog is open')
  const ok = await modal({ title: tt('외부 링크 열기'), body: h('div', null, h('p', null, tt('{name}이(가) 이 주소를 새 탭에서 열려고 합니다.', { name: rec.manifest.name })), h('p', { class: 'plg-sha' }, u.href)),
    actions: [{ label: tt('취소'), value: false }, { label: tt('열기'), primary: true, run: () => { window.open(u.href, '_blank', 'noopener,noreferrer'); return true } }] })
  if (ok) return true
  const now = Date.now()
  st.no = [...st.no.filter((t) => now - t < 10000), now]
  if (st.no.length >= 3) { st.until = now + 60000; st.no = [] }
  return false
}

// ---- 데이터베이스 페이지 레이아웃의 모듈(db-row-layout.js): 모든 행 페이지에 같은 블록이 놓이고, 놓인 행의 값을 받는다 ----
// 레이아웃 값: page · side 목록에 '@plg:id', 내용은 mods: { '@plg:id': { type: 'plugin', plugin, kind, data, snap?, bind? } }. data는 모든 행이 함께 쓴다
const LAY_PLG = '@plg:'
const layIsPlg = (x) => typeof x === 'string' && x.startsWith(LAY_PLG)
/** 모듈로 넣을 수 있는 블록: 돌고 있는 플러그인의 블록 종류(페이지 종류는 뺀다) */
function plgModChoices(q = '') {
  const out = []
  for (const host of PLR.hosts.values()) for (const [kind, d] of Object.entries(host.blocks)) {
    if (d.page || (q && !(d.name + ' ' + host.rec.manifest.name).toLowerCase().includes(q))) continue
    out.push({ plugin: host.rec.id, kind, name: d.name, icon: plgIcon(d.icon), by: host.rec.manifest.name, data: d.data })
  }
  return out
}
function plgModAdd(L, c, zone, index) {
  const key = LAY_PLG + uid('m')
  L.mods = { ...(L.mods || {}), [key]: plgModNorm({ plugin: c.plugin, kind: c.kind, data: c.data, snap: { text: c.name } }) }
  layModMove(L, key, zone, index)
  return key
}
function plgModName(m) {
  const host = PLR.hosts.get(str(m.plugin)), d = host && host.blocks[m.kind], rec = plgById(str(m.plugin))
  return { name: d ? d.name : rec ? rec.manifest.name : str(m.plugin) || tt('플러그인 블록'), icon: plgIcon(d && d.icon) }
}
/** 행 페이지에 그리기 */
function plgRenderMod(row, dbp, key) {
  const m = (rowLayout(dbp).mods || {})[key]
  if (!m) return null
  const rec = plgById(str(m.plugin)), state = rec ? plgState(rec) : 'missing', box = h('div', { class: 'row-mod plg-blk plg-mod', 'data-norubber': '', dataset: { mod: key } })
  if (state === 'run') box.append(h('div', { class: 'plg-link-slot' }), plgKeep('plgm:' + key + ':' + row.id + ':' + rec.sha, rec, 'block', { blockId: '', pageId: row.id, mod: { dbId: dbp.id, key } }))
  else { box.classList.add('plg-fallback'); box.append(plgFallbackHead(plgModName(m).name, state, rec)) }
  return box
}
/** 레이아웃 편집기의 미리 보기: 틀을 또 띄우지 않고 이름만(같은 모듈의 틀이 뒤 페이지에 살아 있다) */
function plgModPreview(m) { const n = plgModName(m); return h('div', { class: 'plg-modprev' }, uiIcon(n.icon), h('span', null, n.name)) }
