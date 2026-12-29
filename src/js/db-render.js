// ---- 렌더링 -------------------------------------------------------------------
const DBUI = { view: new Map(), query: new Map(), month: new Map(), filterChips: new Map(), sortChips: new Map() }
function activeView(dbp, lk = '') {
  const vs = dbViews(dbp, lk), id = DBUI.view.get(lk || dbp.id), b = lk ? linkedBlock(lk) : null
  const mine = b && vs === b.views ? linkedViewsIn(b, dbp.id) : vs // 링크된 보기: 이 원본을 보여 주는 탭 중에서
  return mine.find((v) => v.id === id) || mine[0] || vs[0]
}
function dbCommit(fn) { closeMenu(); commit(fn) }

function renderDb(dbp, opts = {}) {
  if (opts.lk) { const b = linkedBlock(opts.lk), d = b && blockDb(b); if (d && d.db) dbp = d } // 링크된 보기: 지금 탭의 원본을 그린다(탭마다 다를 수 있다)
  const edit = S.mode === 'edit', view = activeView(dbp, opts.lk)
  const root = h('div', { class: 'db' + (opts.inline ? ' inline' : ''), dataset: { db: dbp.id } })
  root._opts = opts
  if (viewLocked(dbp.id, view.id)) root.classList.add('locked')
  tagDbRoot(root, opts, view)
  if (opts.inline && view.showDbTitle !== false) {
    const head = h('div', { class: 'db-head' })
    if (opts.lk) head.append(linkedTitle(dbp))
    else if (edit && !dbLocked(dbp.id)) {
      const ti = h('input', { class: 'db-title', type: 'text', value: dbp.title, placeholder: tt('제목 없음'), spellcheck: 'false', 'aria-label': tt('데이터베이스 이름') })
      ti.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); ti.blur() } else if (e.key === 'Escape') { ti.value = dbp.title; ti.blur() } })
      ti.addEventListener('change', () => { const v = ti.value, d0 = dbPageOf(dbp.id); if (d0 && v !== d0.title) dbCommit(() => { const d = dbPageOf(dbp.id); if (d) d.title = v }) })
      head.append(ti)
    } else head.append(h('span', { class: 'db-title' }, dbp.title || tt('제목 없음')))
    root.append(head)
  }
  root.append(renderDbBar(dbp, view, edit, opts.lk, opts.inline), renderDbChips(dbp, view, edit), meHint(dbp, view) || '', (!opts.lk && dbSampleBar(dbp, edit)) || '', renderDbBody(dbp, view, edit, opts)) // 나로 거르는데 나를 정하지 않았으면 안내(people-me.js)
  adoptSelBar(root) // 고른 행이 있으면 작업 막대 자리도 바로(db-multiselect.js)
  return root
}
/** opts: renderDb의 opts. inline: 페이지 안에 넣은 데이터베이스(인라인 · 링크된 보기 · 레이아웃의 탭)면 처음 불러오기 제한을 건다(전체 페이지는 모두).
 *  데이터베이스 레이아웃의 탭이면 지금 행과 이어진 행만(layTabRows) */
function renderDbBody(dbp, view, edit, opts = null) {
  const rows = layTabRows(viewRows(dbp, view, DBUI.query.get(dbp.id) || ''), opts)
  LOAD_INLINE = !!(opts && opts.inline)
  try { return keepBodyScroll(decorateDbBody(VIEW_RENDER[view.type](dbp, view, rows, edit), dbp, view, edit), view.id) } finally { LOAD_INLINE = false }
}
/** 가로로 스크롤되는 본문(표·보드)은 다시 그려도 보던 가로 위치를 지킨다(오른쪽 끝 칸을 고칠 때마다 왼쪽으로 튀지 않게). 화면 상태라 문서에 넣지 않는다. */
const DB_SCROLL = new Map() // 보기 id → scrollLeft
function keepBodyScroll(body, viewId) {
  if (!body.classList.contains('db-table') && !body.classList.contains('db-board')) return body
  const left = DB_SCROLL.get(viewId)
  if (left) queueMicrotask(() => { if (body.isConnected) body.scrollLeft = left; else requestAnimationFrame(() => { if (body.isConnected) body.scrollLeft = left }) })
  body.addEventListener('scroll', () => { if (body.isConnected) DB_SCROLL.set(viewId, body.scrollLeft) }, { passive: true })
  return body
}
// ---- 처음 불러오기(노션의 Load limit) -----------------------------------------------------
// 페이지 안에 넣은 데이터베이스는 limit개까지만 그리고 아래에 "↓ 더 불러오기 ···"를 둔다. 누를 때마다 limit개씩 더, ···는 limit 고르기. 그룹 · 보드 열마다 따로 센다.
// 개수 · 계산(표 아래 "개수", 계산 줄, 그룹 머리글)은 모든 행으로 센다. 펼친 개수와 이 화면에서 만든 행은 화면 상태라 문서에 넣지 않는다.
const DB_LOAD = new Map() // 'DB id\0보기 id\0그룹 키' → 지금 보여 주는 묶음 수
const DB_LOAD_KEEP = new Set() // 이 화면에서 만들거나 복제한 행: 제한 밖이어도 보인다(노션처럼 불러온 행 바로 뒤에)
let LOAD_INLINE = false // renderDbBody가 그리는 동안: 페이지 안에 넣은 데이터베이스인가
/** 이 보기의 처음 불러오기 개수(고른 값, 없으면 레이아웃의 기본값). 행을 나열하지 않는 레이아웃은 0 */
const viewLoadLimit = (view) => (!view || !LOAD_DEFAULT[view.type] ? 0 : LOAD_LIMITS.includes(view.limit) ? view.limit : LOAD_DEFAULT[view.type])
const viewLimit = (view) => (LOAD_INLINE ? viewLoadLimit(view) : 0)
const loadKey = (dbId, viewId, gkey = '') => [dbId, viewId, gkey].join('\u0000')
/** 펼친 개수를 처음으로(검색어 · 제한을 바꿀 때). viewId가 없으면 그 DB의 모든 보기 */
function loadReset(dbId, viewId = '') {
  const pre = dbId + '\u0000' + (viewId ? viewId + '\u0000' : '')
  for (const k of [...DB_LOAD.keys()]) if (k.startsWith(pre)) DB_LOAD.delete(k)
}
/** 묶음(units: 배열의 배열 — 맨 위 행과 펼친 하위 항목)을 제한에 맞게 자른다. 돌려줌: { items: 그릴 항목, more: "더 불러오기" 줄 또는 null } */
function loadCut(dbId, view, gkey, units, idsOf) {
  const lim = viewLimit(view)
  if (!lim || units.length <= lim) return { items: units.flat(), more: null }
  const key = loadKey(dbId, view.id, gkey), n = Math.max(lim, DB_LOAD.get(key) || 0), items = []
  let rest = 0
  units.forEach((u, i) => { if (i < n || idsOf(u).some((id) => DB_LOAD_KEEP.has(id))) items.push(...u); else rest++ })
  return { items, more: rest ? loadMoreRow({ dbId, viewId: view.id, key, lim, n, rest }) : null }
}
/** subSeq의 항목들: 맨 위 행(depth 0) 하나와 그 아래 펼친 하위 항목 · "+ 새 하위 항목"을 한 묶음으로 센다 */
function loadCutSeq(dbId, view, gkey, seq) {
  const units = []
  for (const s of seq) { if (s.depth > 0 && units.length) units[units.length - 1].push(s); else units.push([s]) }
  return loadCut(dbId, view, gkey, units, (u) => u.map((s) => s.r && s.r.id).filter(Boolean))
}
const loadCutRows = (dbId, view, gkey, rows) => loadCut(dbId, view, gkey, rows.map((r) => [r]), (u) => [u[0].id])
/** "↓ 더 불러오기" 단추(+ 편집 모드면 ··· 처음 불러오기 고르기). 단추의 _load: cselLoadFor가 넓힐 때 쓴다 */
function loadMoreRow(cut) {
  const b = h('button', { class: 'db-load-more', type: 'button', title: tt('{n}개 더 보기', { n: cut.rest }), onclick: (e) => {
    e.stopPropagation()
    const kb = document.activeElement === b
    DB_LOAD.set(cut.key, cut.n + cut.lim)
    refreshDb(cut.dbId, true)
    if (kb) { const nb = Array.from(document.querySelectorAll('.db-load-more')).find((x) => x._load && x._load.key === cut.key); if (nb) nb.focus({ preventScroll: true }) } // 키보드로 눌렀으면 다음 "더 불러오기"로
  } }, withIcon('arrow-down', tt('더 불러오기')))
  b._load = cut
  const pick = S.mode === 'edit' && !viewLocked(cut.dbId, cut.viewId) && h('button', { class: 'db-load-pick', type: 'button', title: tt('처음 불러오기'), 'aria-label': tt('처음 불러오기'),
    onclick: (e) => { e.stopPropagation(); openLoadLimitMenu(cut.dbId, cut.viewId, e.currentTarget) } }, svgIcon('ellipsis'))
  return h('div', { class: 'db-load-row' }, b, pick || null)
}
/** ··· 메뉴: "처음 불러오기에서 보기" 10 · 25 · 50 · 100 페이지(지금 값에 ✓) */
function openLoadLimitMenu(dbId, viewId, anchor) {
  const cur = viewLoadLimit(viewOf(dbId, viewId))
  openMenu(anchor.getBoundingClientRect(), [{ section: tt('처음 불러오기에서 보기') },
    ...LOAD_LIMITS.map((n) => ({ label: tt('{n} 페이지', { n }), checked: n === cur, action: () => setLoadLimit(dbId, viewId, n) }))])
}
function setLoadLimit(dbId, viewId, n) {
  loadReset(dbId, viewId)
  dbCommit(() => { const v = viewOf(dbId, viewId); if (v && LOAD_LIMITS.includes(n)) v.limit = n })
}
/** 행을 이 화면에서 만들었다: 불러오기 제한 밖이어도 보이게 */
const loadKeep = (id) => { if (id) DB_LOAD_KEEP.add(id) }
function refreshDb(dbId, bodyOnly = false) {
  const dbp = dbPageOf(dbId)
  if (!dbp) return
  for (const el of document.querySelectorAll(`.db[data-db="${CSS.escape(dbId)}"]`)) {
    moDbRefresh(el, () => {
      if (bodyOnly) {
        const body = el.querySelector(':scope > .db-body')
        if (body) body.replaceWith(renderDbBody(dbp, activeView(dbp, (el._opts || {}).lk), S.mode === 'edit', el._opts))
        return el
      }
      const next = renderDb(dbp, el._opts || {})
      el.replaceWith(next)
      return next
    })
  }
  if (!bodyOnly) markTreeViews() // 탭을 바꿨으면 사이드바의 보기 줄 표시도
}
function renderDbBar(dbp, view, edit, lk = '', inline = false) {
  const tabs = h('div', { class: 'db-tabs' })
  for (const v of dbViews(dbp, lk)) {
    tabs.append(h('button', { class: 'db-tab' + (v === view ? ' on' : ''), dataset: { view: v.id }, onclick: (e) => {
      if (v !== view) { DBUI.view.set(lk || dbp.id, v.id); refreshDb(dbp.id) } else if (edit) openViewSettings(dbp.id, v.id, e.currentTarget)
    } }, h('span', { class: 'vi' }, uiIcon(viewIcon(v))), v.name))
  }
  if (edit) tabs.append(h('button', { class: 'db-tab add', title: tt('보기 추가'), onclick: (e) => openAddView(dbp.id, e.currentTarget) }, svgIcon('plus')))
  keepTabScroll(tabs, lk || dbp.id)
  const key = dbChipUiKey(dbp, view)
  const toolButton = (cls, label, icon, on, onclick, extra = {}) => h('button', {
    class: 'db-tool-icon ' + cls + (on ? ' on' : ''), type: 'button', title: label, 'aria-label': label, onclick, ...extra
  }, svgIcon(icon))
  const filtersOpen = DBUI.filterChips.get(key) ?? !!view.filters.length
  const sortsOpen = DBUI.sortChips.get(key) ?? !!view.sorts.length
  const tools = h('div', { class: 'db-tools' },
    edit && toolButton('db-filter', tt('필터'), 'list-filter', view.filters.length,
      (e) => {
        const button = e.currentTarget
        if (!view.filters.length) { DBUI.filterChips.delete(key); openFilterPop(dbp.id, view.id, button) }
        else toggleDbChips(button, '.db-filter-rules', DBUI.filterChips, key)
      }, { 'aria-expanded': view.filters.length ? String(filtersOpen) : null }),
    edit && toolButton('db-sort', tt('정렬'), 'arrow-left-right', view.sorts.length,
      (e) => toggleDbChips(e.currentTarget, '.db-sort-rules', DBUI.sortChips, key), { 'aria-expanded': String(sortsOpen) }),
    autoBarButton(dbp, edit),
    searchBox(dbp),
    inline && h('a', { class: 'db-full db-tool-icon', href: '#p/' + dbp.id, title: tt('전체 페이지로 열기'), 'aria-label': tt('전체 페이지로 열기') }, svgIcon('maximize-2')),
    toolButton('db-more', tt('보기 설정'), 'settings', false, (e) => openViewSettings(dbp.id, view.id, e.currentTarget)),
    edit && h('button', { class: 'db-new', onclick: () => newRowFromBar(dbp.id, view.id) }, tt('새로 만들기')),
    edit && h('button', { class: 'db-new-more', title: tt('템플릿'), 'aria-label': tt('템플릿'), onclick: (e) => openTemplateMenu(dbp.id, view.id, e.currentTarget) }, svgIcon('chevron-down')))
  return h('div', { class: 'db-bar' }, tabs, tools)
}
/** 보기 탭이 넘칠 때: 다시 그려도 보던 가로 위치를 지키고, 지금 보기의 탭이 가려져 있으면 보이는 곳으로 민다. 화면 상태라 문서에 넣지 않는다. */
const DB_TAB_SCROLL = new Map() // 보기 묶음 열쇠(링크된 블록 id 또는 DB id) → scrollLeft
function keepTabScroll(tabs, key) {
  const place = () => {
    if (!tabs.isConnected) return false
    if (tabs.scrollWidth > tabs.clientWidth + 1) {
      tabs.scrollLeft = DB_TAB_SCROLL.get(key) || 0
      const on = tabs.querySelector('.db-tab.on')
      if (on) {
        const t = tabs.getBoundingClientRect(), o = on.getBoundingClientRect()
        if (o.left < t.left) tabs.scrollLeft -= t.left - o.left + 8
        else if (o.right > t.right) tabs.scrollLeft += o.right - t.right + 8
      }
      DB_TAB_SCROLL.set(key, tabs.scrollLeft)
    }
    tabs.addEventListener('scroll', () => { if (tabs.isConnected) DB_TAB_SCROLL.set(key, tabs.scrollLeft) }, { passive: true })
    return true
  }
  queueMicrotask(() => { if (!place()) requestAnimationFrame(place) })
}
function searchBox(dbp) {
  const q = DBUI.query.get(dbp.id) || ''
  const input = h('input', { class: 'db-search' + (q ? ' on' : ''), type: 'text', placeholder: tt('검색…'), value: q, 'aria-label': tt('데이터베이스 검색') })
  input.addEventListener('input', () => { if (input.value) DBUI.query.set(dbp.id, input.value); else DBUI.query.delete(dbp.id); input.classList.toggle('on', !!input.value); loadReset(dbp.id); refreshDb(dbp.id, true) })
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); input.value = ''; DBUI.query.delete(dbp.id); loadReset(dbp.id); refreshDb(dbp.id, true); input.blur() } })
  return h('label', { class: 'db-sbox', title: tt('검색') }, h('span', null, svgIcon('search')), input)
}
const dbChipUiKey = (dbp, view) => JSON.stringify([dbp.id, view.id])
function toggleDbChips(button, selector, state, key) {
  const box = button.closest('.db').querySelector(':scope > .db-chips')
  const group = box.querySelector(selector)
  if (!group) return
  const opening = button.getAttribute('aria-expanded') !== 'true'
  button.setAttribute('aria-expanded', String(opening))
  state.set(key, opening)
  moDbChips(box, group, opening)
}
function renderDbChips(dbp, view, edit) {
  const box = h('div', { class: 'db-chips' })
  const key = dbChipUiKey(dbp, view)
  const sorts = h('div', { class: 'db-sort-rules', hidden: edit && !(DBUI.sortChips.get(key) ?? !!view.sorts.length) })
  const openSort = (e) => openSortPop(dbp.id, view.id, e.currentTarget)
  for (const s of view.sorts) {
    const p = propById(dbp, s.prop)
    if (p) sorts.append(h('button', { class: 'db-chip', type: 'button', disabled: !edit, onclick: openSort }, ico(`${s.desc ? '↓' : '↑'} ${p.name}`)))
  }
  if (edit && !view.sorts.length) sorts.append(h('button', { class: 'db-chip db-sort-add', type: 'button', onclick: openSort }, tt('+ 정렬 추가')))
  if (sorts.children.length) box.append(sorts)
  const open = (e) => openFilterPop(dbp.id, view.id, e.currentTarget)
  const collapsed = edit && DBUI.filterChips.get(key) === false
  const rules = h('div', { class: 'db-filter-rules', hidden: collapsed })
  const advanced = view.filters.some(isFilterGroup) || (view.filterOp === 'or' && view.filters.length > 1)
  if (advanced) filterGroupChips(dbp, view, edit, rules)
  else for (const f of view.filters) {
    const p = propById(dbp, f.prop)
    if (!p) continue
    let val = ''
    if (!NO_VALUE_OPS.has(f.op)) {
      if (PERSON_TYPES.has(p.type) && f.value === ME) val = tt('나') // people-me.js
      else if (OPTION_TYPES.has(p.type) || PERSON_TYPES.has(p.type)) val = str(f.value).startsWith('g:') ? tt('그룹 {name}', { name: STATUS_GROUPS[f.value.slice(2)] || '' }) : (optOf(p, f.value) || {}).name || ''
      else if (opKind(p) === 'date') val = filterDateText(f.value)
      else val = String(f.value ?? '')
    }
    rules.append(h('button', { class: 'db-chip', type: 'button', disabled: !edit, onclick: open },
      `${filterPropText(p, f)}: ${opLabel(p, f.op)}${val ? ' ' + val : ''}`))
  }
  if (edit && view.filters.length) rules.append(h('button', { class: 'db-chip db-filter-add', type: 'button', onclick: open }, tt('+ 필터 추가')))
  if (rules.children.length) box.append(rules)
  box.hidden = Array.from(box.children).every((el) => el.hidden)
  return box
}

/** 속성 값 하나를 그린다(읽기용) */
/** opt.links: 제목의 멘션 · 링크를 누를 수 있게(기본). 카드처럼 전체가 눌리거나 끌리는 곳은 false(page-title.js titleView) */
function renderValue(row, p, opt) {
  const v = propVal(row, p)
  switch (effType(p)) {
    case 'relation': return h('span', { class: 'pills' }, relRows(row, p).map((r) => h('a', { class: 'db-rel', href: '#p/' + r.id, title: tt('이 행 열기'), onclick: (e) => relChipClick(e, r.id) }, pageIcon(r), ' ', r.title || tt('제목 없음'))))
    case 'files': return v.length ? h('span', { class: 'db-files' }, v.map((f) => fileChip(f))) : ''
    case 'button': return h('button', { class: 'db-btn', type: 'button', title: buttonHint(p, dbPageOf(row.parent)), onclick: (e) => { e.stopPropagation(); runDbButton(row.parent, row.id, p.id) } }, str(p.label) || p.name)
    case 'unique_id': return h('span', { class: 'faint' }, valText(row, p))
    case 'date': { const dy = dynDateOf(row, p); if (dy) return h('span', { class: 'db-date dyn', title: DYN_DATE_HINTS[dy] }, svgIcon('repeat'), DYN_DATE_NAMES[dy]); return v ? h('span', { class: 'db-date' }, valText(row, p)) : '' } // 템플릿의 오늘 · 지금(template-dyn-dates.js)
    case 'text':
      if (p.type === 'rollup') { const el = rollupPills(row, p); if (el) return el }
      if (p.type === 'formula') { const el = fxNode(formulaRaw(row, p)); if (el) return el } // 페이지 · 사람 · 꾸민 글자
      return valText(row, p)
    case 'title': return h('span', { class: 'tv' }, row.icon ? [iconNode(row.icon), ' '] : '', titleView(row, opt), hierMarks(row)) // 서식 제목(page-title.js)
    case 'select': case 'status': { if (opt && statusAsCheck(opt.view, p)) return statusCheckBox(row, p); const o = optOf(p, v); return o ? pill(o, p.type === 'status') : '' } // 보기에서 상태를 체크박스로
    case 'multi_select': return h('span', { class: 'pills' }, (Array.isArray(v) ? v : []).map((id) => optOf(p, id)).filter(Boolean).map((o) => pill(o)))
    case 'checkbox': { const c = h('input', { type: 'checkbox', tabindex: '-1', 'aria-label': p.name, onclick: (e) => e.preventDefault() }); c.checked = !!v; return c }
    case 'number': return h('span', { class: 'num' }, valText(row, p))
    case 'url': { const s = str(v); return s ? h('a', { href: /^(https?:|mailto:)/i.test(s) ? s : 'https://' + s, target: '_blank', rel: 'noopener' }, s) : '' }
    case 'email': { const s = str(v); return s ? h('a', { href: 'mailto:' + s }, s) : '' }
    case 'phone': { const s = str(v); return s ? h('a', { href: 'tel:' + s.replace(/[^\d+]/g, '') }, s) : '' }
    case 'created_time': case 'last_edited_time': return h('span', { class: 'faint' }, valText(row, p))
    case 'person': case 'created_by': case 'last_edited_by': return h('span', { class: 'pills people' }, (Array.isArray(v) ? v : []).map((id) => personChip(id)))
    default: return valText(row, p)
  }
}
/** 값의 복사 단추(이슈 #30): 표 · 타임라인 칸, 보드 · 갤러리 카드의 줄, 행 페이지의 속성 줄에 마우스를 올리면 뜬다(db-base.css).
 *  누르면 화면에 보이는 값 그대로의 글을 복사한다 — 날짜는 표시 형식, 선택 · 관계형 · 사람은 이름들, 체크박스는 ✓.
 *  표의 칸 범위 Ctrl+C(db-cellsel.js)와 같은 valText이되 줄바꿈은 남긴다. 빈 값 · 버튼에는 단추가 없다.
 *  글은 누를 때 만든다(큰 표를 그릴 때 칸마다 서식을 한 번 더 만들지 않게). 보기 모드에서도 쓴다.
 *  누를 때 칸 편집 · 행 열기 · 카드 끌기 · 사각형 선택으로 가지 않는다. */
const propCopyText = (row, p) => (!row || !p || p.type === 'button' ? '' : valText(row, p))
function copyValueBtn(row, p) {
  if (!row || !p || p.type === 'button' || isEmptyVal(row, p)) return null
  const rowId = row.id, propId = p.id, label = tt('클립보드에 복사')
  return h('button', { class: 'db-copy', type: 'button', tabindex: '-1', title: label, 'aria-label': label,
    onpointerdown: (e) => e.stopPropagation(),
    onmousedown: (e) => e.preventDefault(), // 다른 칸을 고치는 중이면 그 입력 칸의 포커스를 지킨다(편집이 끝나 칸이 다시 그려지지 않게)
    onclick: (e) => {
      e.preventDefault(); e.stopPropagation()
      const r = pageById(rowId) || row, dbp = dbPageOf(r.parent), q = (dbp && propById(dbp, propId)) || p, text = propCopyText(r, q)
      if (text) copyText(text, tt('클립보드에 복사했습니다'))
    } }, svgIcon('copy'))
}
/** 상태 알약은 점이 붙고, 완료 그룹은 점 대신 ✓ */
const pillCls = (o, status) => 'pill' + (status ? ' st' + (statusGroup(o) === 'done' ? ' done' : '') : '')
function pill(o, status = false) { return h('span', { class: pillCls(o, status), dataset: { c: o.color } }, o.name || ' ') }
// ---- 상태를 체크박스로 표시(보기마다, 노션의 "다음과 같이 표시: 체크박스") ----
// view.statusCheck = [상태 속성 id]. 할 일 그룹(값 없음 포함) = 빈 칸, 진행 중 그룹 = −, 완료 그룹 = ✓.
// 누르면 빈 칸 · − → 완료 그룹의 첫 옵션, ✓ → 기본 옵션(없으면 할 일 그룹의 첫 옵션). 편집 모드에서만.
const statusAsCheck = (view, p) => !!(view && p && p.type === 'status' && Array.isArray(view.statusCheck) && view.statusCheck.includes(p.id))
function statusCheckNext(p, cur) {
  const o = optOf(p, cur), first = (g) => ((p.options || []).find((x) => statusGroup(x) === g) || {}).id || null
  if (o && statusGroup(o) === 'done') return p.defaultOption && optOf(p, p.defaultOption) && statusGroup(optOf(p, p.defaultOption)) !== 'done' ? p.defaultOption : first('todo')
  return first('done')
}
function statusCheckBox(row, p) {
  const o = optOf(p, propVal(row, p)), g = o ? statusGroup(o) : 'todo'
  const c = h('input', { type: 'checkbox', class: 'st-check', tabindex: '-1', 'aria-label': p.name + (o ? ': ' + o.name : ''), title: o ? o.name : p.name, dataset: { g } })
  c.checked = g === 'done'
  c.indeterminate = g === 'doing'
  const stop = (e) => e.stopPropagation()
  c.addEventListener('pointerdown', stop) // 보드 카드 끌기 · 칸 범위 고르기가 시작되지 않게
  c.addEventListener('mousedown', stop)
  c.addEventListener('click', (e) => {
    e.stopPropagation(); e.preventDefault() // 다시 그릴 때 문서 값으로 그린다
    if (S.mode !== 'edit' || !editableProp(p) || (row.id === S.pageId && pageLocked())) return
    const next = statusCheckNext(p, propVal(row, p))
    if (next) dbCommit(() => { const r = pageById(row.id), dbp = r && dbPageOf(r.parent), q = dbp && propById(dbp, p.id); if (r && q) setPropVal(r, q, next) })
  })
  return c
}
const isEmptyVal = (row, p) => { if (p.type === 'button' || dynDateOf(row, p)) return false; const v = propVal(row, p); return v == null || v === '' || v === false || (Array.isArray(v) && !v.length) }

/** 값 칸의 클릭: 보기 모드는 제목만 페이지 열기, 편집 모드는 유형별 편집기 */
function bindValueCell(cell, dbId, rowId, propId, { openOnTitle = false } = {}) {
  cell.dataset.row = rowId
  cell.dataset.prop = propId
  cell.addEventListener('click', (e) => {
    if (e.target.closest('a,button') || cell.querySelector('.db-cell-input')) return
    const dbp = dbPageOf(dbId), p = dbp && propById(dbp, propId)
    if (!p) return
    if (S.mode !== 'edit') { if (p.type === 'title' || openOnTitle) openRow(rowId, cell); return }
    if (rowId === S.pageId && pageLocked()) return
    e.stopPropagation()
    editCell(dbId, rowId, propId, cell)
  })
}

