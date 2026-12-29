// ---- 행 페이지의 속성: db-row-layout.js ----------------------------------------------------

// ---- 팝오버 (속성·필터·정렬·옵션·날짜 편집) ---------------------------------------------
let pop = null
/** build()는 매번 모델에서 새로 그린다(실행 취소로 객체가 바뀌어도 id로 다시 찾는다).
 *  여는 단추를 다시 눌러 닫은 것이면 null(열지 않는다 — ui-menu.js popRepress). */
function openPop(anchor, build, { focus = null, onClose = null, cls = '' } = {}) {
  if (popRepress(anchor.getBoundingClientRect())) { closePop(); closeMenu(); return null }
  closePop(); closeMenu()
  const el = h('div', { class: 'dbpop ' + cls })
  pop = { el, build, focus, onClose, cls, anchor, rect: snapRect(anchor.getBoundingClientRect()) } // rect: 다시 그려져 anchor가 바뀌어도 쓸 마지막 자리
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); closePop() } })
  const content = build()
  if (!content) { pop = null; return null }
  el.append(content)
  placePop(el, anchor.getBoundingClientRect())
  focusPop()
  return pop
}
/** 기준 칸 아래에 둔다. 아래 공간이 모자라면 높이를 줄여 안에서 스크롤(기준 칸을 가리지 않게). 위가 훨씬 넓으면 위로. */
function placePop(el, rect) {
  el.style.left = '-9999px'; el.style.top = '0px'; el.style.maxHeight = ''
  mountFloat(el)
  const v = viewBox()
  const maxH = Math.max(80, v.height - 16)
  if (el.offsetHeight > maxH) el.style.maxHeight = maxH + 'px'
  const w = el.offsetWidth, ht = el.offsetHeight
  const x = popX(rect, w) // 화면 방향의 시작 쪽 가장자리에 맞춘다(text-dir.js)
  const below = v.bottom - rect.bottom - 14, above = rect.top - v.top - 14
  let y
  if (ht <= below || below >= Math.min(ht, 280) || below >= above) {
    y = rect.bottom + 6
    if (ht > below) el.style.maxHeight = Math.max(140, Math.min(below, maxH)) + 'px'
  } else {
    const hh = Math.min(ht, above, maxH)
    if (hh < ht) el.style.maxHeight = hh + 'px'
    y = rect.top - 6 - hh
  }
  el.style.left = x + 'px'; el.style.top = Math.max(v.top + 8, y) + 'px'
  moOrigin(el, rect) // 연 자리에서 펼쳐지게
  popOpened(el, rect)
  clampFloat(el)
}
function rebuildPop() {
  if (!pop) return
  const content = pop.build()
  if (!content) return closePop()
  const scroll = pop.el.scrollTop, inner = popScrolls(pop.el)
  pop.el.replaceChildren(content)
  pop.el.scrollTop = scroll
  if (inner.length) {
    const now = popScrolls(pop.el, true)
    for (const [key, top] of inner) { const el = now.get(key); if (el) el.scrollTop = top }
  }
  const r = pop.el.getBoundingClientRect()
  const v = viewBox()
  if (r.bottom > v.bottom - 8) pop.el.style.top = Math.max(v.top + 8, v.bottom - 8 - r.height) + 'px'
  clampFloat(pop.el)
  focusPop()
}
/** 팝오버 안에서 따로 스크롤하는 칸(속성 메뉴의 패널·유형 목록): class와 그 class 안의 차례로 짝지어 다시 그린 뒤에도 자리를 지킨다.
 *  all=false면 스크롤된 칸의 [열쇠, scrollTop] 목록, all=true면 열쇠 → 칸 Map. */
function popScrolls(root, all = false) {
  const seen = new Map(), out = all ? new Map() : []
  for (const el of root.querySelectorAll('[class]')) {
    const cls = el.getAttribute('class'), i = seen.get(cls) || 0
    seen.set(cls, i + 1)
    if (all) out.set(cls + '#' + i, el)
    else if (el.scrollTop) out.push([cls + '#' + i, el.scrollTop])
  }
  return out
}
function focusPop() {
  const f = pop && pop.focus && pop.el.querySelector(pop.focus)
  if (!f) return
  f.focus({ preventScroll: true })
  if (f.type === 'text' || f.type === 'textarea') { const n = f.value.length; f.setSelectionRange(n, n) }
}
function closePop() { if (!pop) return; const p = pop; pop = null; p.el.remove(); if (p.onClose) p.onClose() }
/** 단추: '🗑 삭제'처럼 기호로 시작하는 글은 고정 폭 아이콘 칸 + 글로 그린다(ico) */
const popBtn = (label, onclick, cls = '') => h('button', { class: 'pb ' + cls, type: 'button', onmousedown: (e) => e.preventDefault(), onclick }, ico(label))
/** 고르기 칸: pairs = [[값, 글, 아이콘?]] — 아이콘(이름이나 기호)은 펼친 목록과 닫힌 칸 왼쪽에 SVG로 보인다(ui-select.js) */
const popSel = (pairs, value, onchange) => {
  const s = h('select', null, pairs.map(([v, l, ic]) => {
    const o = h('option', { value: v }, l)
    const name = iconName(ic)
    if (name) o.dataset.ic = name
    if (v === value) o.selected = true
    return o
  }))
  selShowIcon(s)
  s.addEventListener('change', () => { selShowIcon(s); onchange(s.value) })
  return s
}
/** 속성을 고르는 칸: 펼친 목록 위에 검색 칸이 붙는다(ui-select.js) */
const popPropSel = (...args) => { const s = popSel(...args); s.classList.add('prop-sel'); return s }
/** commit 뒤 팝오버를 다시 그린다 */
const popCommit = (fn) => { commit(fn); rebuildPop() }
/** 글자 입력칸: Enter나 포커스가 떠날 때 한 번 반영한다(값이 같으면 무시). 팝오버는 다시 그리지 않는다
 *  — 이름을 고친 뒤 바로 옆 목록을 누를 때 그 목록이 다시 그려져 사라지지 않게. */
function bindTextCommit(input, cur, apply) {
  const run = () => { if (input.value !== cur()) commit(() => apply(input.value)) }
  input.addEventListener('change', run)
  input.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); run() } })
}

/** 칸 편집: 글자류는 칸 안 입력, 선택류·날짜는 팝오버, 체크박스는 바로 바꾸기. */
function editCell(dbId, rowId, propId, cell) {
  const ctx = () => { const dbp = dbPageOf(dbId), row = pageById(rowId), p = dbp && propById(dbp, propId); return dbp && row && p ? { dbp, row, p } : null }
  const c = ctx()
  if (!c || !editableProp(c.p)) return
  if (OPTION_TYPES.has(c.p.type)) return openOptionPop(dbId, rowId, propId, cell)
  if (c.p.type === 'person') return openPersonPop(dbId, rowId, propId, cell)
  if (c.p.type === 'date') return openDatePop(dbId, rowId, propId, cell)
  if (c.p.type === 'relation') return openRelationPop(dbId, rowId, propId, cell)
  if (c.p.type === 'files') return openFilesPop(dbId, rowId, propId, cell)
  if (c.p.type === 'checkbox') { dbCommit(() => { const x = ctx(); if (x) setPropVal(x.row, x.p, !propVal(x.row, x.p)) }); return }
  // 서식 · 멘션이 있는 제목(page-title.js)은 칸의 글자 입력으로 고치면 서식이 사라진다: 행을 열어 제목에서 고친다
  if (c.p.type === 'title' && richTitle(c.row)) {
    const root = cell.closest('.db')
    openRow(rowId, { dbId: root ? root.dataset.db : dbId, viewId: root ? root.dataset.view || '' : '', focusTitle: true })
    return
  }
  const old = String(c.p.type === 'number' ? (propVal(c.row, c.p) ?? '') : str(propVal(c.row, c.p)))
  const input = h('input', { type: 'text', class: 'db-cell-input', value: old, spellcheck: 'false', inputmode: c.p.type === 'number' ? 'decimal' : null })
  const tableKey = cell.closest('.db-table') && cell.closest('.db') ? cselKeyOf(cell.closest('.db')) : null
  for (const t of ['pointerdown', 'mousedown', 'click', 'dblclick']) input.addEventListener(t, (e) => e.stopPropagation())
  // 제목 칸(표 · 타임라인)의 [열기]: 고치는 동안에도 칸 오른쪽에 남긴다. 평소에는 숨었다가 마우스가 오른쪽 끝으로 오면 입력 칸 위에 뜬다.
  // 누르면 입력 칸의 포커스를 지키고(mousedown 막기) 고친 제목을 먼저 반영한 뒤 연다 — 칸이 다시 그려져 클릭이 사라지지 않게.
  const opener = cell.querySelector(':scope>.db-open') && h('button', { class: 'db-open', type: 'button', tabindex: '-1', title: tt('페이지로 열기'),
    onmousedown: (e) => e.preventDefault(),
    onclick: (e) => {
      e.stopPropagation()
      const root = cell.closest('.db'), src = root ? { dbId: root.dataset.db, viewId: root.dataset.view || '' } : null
      finish(true)
      openRow(rowId, src)
    } }, tt('열기'))
  cell.classList.add('editing-cell')
  cell.replaceChildren(input)
  if (opener) {
    cell.append(opener)
    cell.addEventListener('pointermove', (e) => { const b = opener.getBoundingClientRect(); cell.classList.toggle('open-near', e.clientX >= b.left - 32) })
    cell.addEventListener('pointerleave', () => cell.classList.remove('open-near'))
  }
  input.focus()
  input.setSelectionRange(input.value.length, input.value.length)
  let done = false
  const onDown = (ev) => {
    if (ev.target === input || ev.button !== 0) return
    const other = ev.target.closest && ev.target.closest('.db [data-prop].ed, .db-props [data-prop].ed')
    if (!other || ev.target.closest('a,button')) return
    ev.preventDefault()
    finish(true, { row: other.dataset.row, prop: other.dataset.prop, props: !!other.closest('.db-props') })
  }
  document.addEventListener('mousedown', onDown, true)
  const finish = (save, next) => {
    if (done) return
    done = true
    document.removeEventListener('mousedown', onDown, true)
    const val = input.value
    if (save && val !== old) {
      dbCommit(() => {
        const x = ctx()
        if (x) setPropVal(x.row, x.p, x.p.type === 'number' ? parseNum(val, x.p.format) : x.p.type === 'title' ? val : val.trim())
      })
    } else renderAll()
    if (next) startCellEdit(dbId, next.row, next.prop, next.props)
  }
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter') { e.preventDefault(); finish(true) }
    else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation()
      finish(false)
      // 노션처럼 편집을 그만두면 그 칸이 골라진 채로 남는다(화살표로 옮기고 Enter로 다시 편집)
      if (tableKey) cselSet(tableKey, { row: rowId, prop: propId }, { row: rowId, prop: propId })
    }
    else if (e.key === 'Tab') { e.preventDefault(); finish(true, nextCell(cell, e.shiftKey)) }
  })
  input.addEventListener('blur', () => finish(true))
}
function nextCell(cell, back) {
  const row = cell.closest('.db-tr, .db-props')
  if (!row) return null
  const cells = Array.from(row.querySelectorAll('[data-prop].ed'))
  const i = cells.indexOf(cell), n = cells[i + (back ? -1 : 1)]
  return n ? { row: n.dataset.row, prop: n.dataset.prop, props: !!n.closest('.db-props') } : null
}
function startCellEdit(dbId, rowId, propId, inProps = false) {
  const cell = findCell(dbId, rowId, propId, inProps) || document.querySelector(`.db[data-db="${CSS.escape(dbId)}"] [data-row="${CSS.escape(rowId)}"][data-prop="${CSS.escape(propId)}"]`)
    || (S.pageId === rowId ? document.querySelector(`.db-props [data-row="${CSS.escape(rowId)}"][data-prop="${CSS.escape(propId)}"]`) : null)
  if (!cell) return false
  cell.scrollIntoView({ block: 'nearest' })
  editCell(dbId, rowId, propId, cell)
  return true
}

/** 고르기 창 틀(선택 · 다중 선택 · 상태 옵션, 페이지 태그 — page-tags.js): 고른 것(× 로 빼기) · 입력칸(찾기 · 만들기) · 목록.
 *  입력칸은 그대로 두고 목록만 다시 그린다(한글 조합이 끊기지 않게). 고르면 입력칸을 비운다.
 *  model() → null(대상이 사라짐 — 닫는다) | { multi, hint, cur: [{ name, color, cls, item }], items(q) → [{ item, row: 노드들 }], empty: 글 | (q) → 글 }
 *  pick(item) → true면 열어 둔 채 다시 그리고, 아니면 닫는다. 고른 것의 × 와 빈 칸의 Backspace(multi일 때 마지막 것)도 pick(그 item)이다. */
function openPickPop(anchor, { placeholder, model, pick, onClose = null }) {
  let q = '', active = 0, items = []
  const choose = (item) => {
    if (!item) return
    const keep = pick(item)
    q = ''; active = 0
    if (keep) rebuildPop(); else closePop()
  }
  return openPop(anchor, () => {
    const m = model()
    if (!m) return null
    const input = h('input', { type: 'text', class: 'oq', placeholder, value: q })
    const curBox = h('div', { class: 'cur' }, m.cur.map((c) =>
      h('span', { class: c.cls || 'pill', dataset: { c: c.color } }, c.name || ' ', h('b', { class: 'x', title: tt('빼기'), onmousedown: (e) => e.preventDefault(), onclick: () => choose(c.item) }, svgIcon('x')))))
    const list = h('div', { class: 'olist' })
    const paint = () => {
      items = m.items(q.trim())
      if (active >= items.length) active = Math.max(0, items.length - 1)
      list.replaceChildren(...items.map((it, i) => h('div', { class: 'oi' + (i === active ? ' active' : ''), onmousedown: (e) => e.preventDefault(), onclick: () => choose(it.item), onmousemove: () => { if (active !== i) { active = i; for (const [k, el] of Array.from(list.children).entries()) el.classList.toggle('active', k === i) } } }, it.row)))
      if (!items.length) list.append(h('div', { class: 'faint pad' }, typeof m.empty === 'function' ? m.empty(q.trim()) : m.empty))
    }
    paint()
    input.addEventListener('input', () => { q = input.value; active = 0; paint() })
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; paint() } }
      else if (e.key === 'Enter') { e.preventDefault(); choose(items[active] && items[active].item) }
      else if (e.key === 'Backspace' && !input.value && m.cur.length && m.multi) { e.preventDefault(); choose(m.cur[m.cur.length - 1].item) }
    })
    return h('div', { class: 'opop' }, curBox, input, h('div', { class: 'sec' }, m.hint), list)
  }, { focus: '.oq', cls: 'wide', onClose })
}
function openOptionPop(dbId, rowId, propId, anchor) {
  const ctx = () => { const dbp = dbPageOf(dbId), row = pageById(rowId), p = dbp && propById(dbp, propId); return dbp && row && p ? { dbp, row, p } : null }
  openPickPop(anchor, {
    placeholder: tt('옵션 검색 또는 만들기'),
    model: () => {
      const x = ctx()
      if (!x) return null
      const { p, row } = x, multi = p.type === 'multi_select', status = p.type === 'status'
      const v = propVal(row, p), cur = multi ? (Array.isArray(v) ? v : []) : v ? [v] : []
      return {
        multi, hint: multi ? tt('옵션을 고르거나 만드세요 (여러 개)') : tt('옵션을 고르거나 만드세요'), empty: tt('옵션을 입력해 만드세요'),
        cur: cur.map((id) => optOf(p, id)).filter(Boolean).map((o) => ({ name: o.name, color: o.color, cls: pillCls(o, status), item: { o } })),
        items: (q) => {
          const ql = q.toLowerCase()
          const out = p.options.filter((o) => !ql || o.name.toLowerCase().includes(ql)).map((o) => ({ o }))
          if (status) { const gi = (o) => Object.keys(STATUS_GROUPS).indexOf(statusGroup(o)); out.sort((a, b) => gi(a.o) - gi(b.o)) } // 할 일 → 진행 중 → 완료 순
          if (q && !p.options.some((o) => o.name === q)) out.push({ create: q })
          return out.map((it) => ({ item: it, row: it.o
            ? [h('span', { class: pillCls(it.o, status), dataset: { c: it.o.color } }, it.o.name || ' '), status ? h('span', { class: 'faint og' }, STATUS_GROUPS[statusGroup(it.o)]) : null, cur.includes(it.o.id) ? h('span', { class: 'ck' }, svgIcon('check')) : null,
              h('button', { class: 'oe', title: tt('옵션 편집'), onmousedown: (e) => e.preventDefault(), onclick: (e) => { e.stopPropagation(); openOptionEdit(dbId, propId, it.o.id, e.currentTarget) } }, svgIcon('ellipsis'))]
            : [h('span', { class: 'faint' }, tt('만들기') + ' '), h('span', { class: 'pill', dataset: { c: nextOptColor(p) } }, it.create)] }))
        },
      }
    },
    pick: (it) => {
      const x = ctx()
      if (!x) return false
      const multi = x.p.type === 'multi_select'
      commit(() => {
        const y = ctx()
        const o = it.create ? optionByName(y.p, it.create, true) : optOf(y.p, it.o.id)
        if (!o) return
        if (multi) { const cur = Array.isArray(propVal(y.row, y.p)) ? propVal(y.row, y.p) : []; setPropVal(y.row, y.p, cur.includes(o.id) ? cur.filter((k) => k !== o.id) : [...cur, o.id]) }
        else setPropVal(y.row, y.p, propVal(y.row, y.p) === o.id ? null : o.id)
      })
      return multi
    },
  })
}
/** 옵션 하나: 이름·색·삭제 */
function openOptionEdit(dbId, propId, optId, anchor) {
  if (dbLockGuard(dbId)) return
  const P = () => { const d = dbPageOf(dbId); return d && propById(d, propId) }
  const back = pop && pop.build
  const backFocus = pop && pop.focus, backCls = pop ? pop.cls : ''
  const r = anchor.getBoundingClientRect()
  const p0 = P(), o0 = p0 && optOf(p0, optId)
  if (!o0) return
  const items = [
    { section: tt('옵션: {name}', { name: o0.name || ' ' }) },
    { label: tt('이름 바꾸기'), icon: '✎', action: () => promptPop(r, tt('옵션 이름'), o0.name, (name) => { commit(() => { const o = optOf(P(), optId); if (o && name.trim()) o.name = name.trim() }); reopen() }) },
    ...(p0.type === 'status' ? [{
      label: p0.defaultOption === optId ? tt('기본 설정 해제') : tt('기본으로 설정'),
      icon: p0.defaultOption === optId ? '✓' : '',
      action: () => {
        commit(() => toggleStatusDefault(dbPageOf(dbId), P(), optId))
        reopen()
      }
    }] : []),
    { section: tt('색') },
    ...OPT_COLORS.map((c) => ({ label: optColorLabel(c) + (c === o0.color ? ' ✓' : ''), icon: h('span', { class: 'pill sw', dataset: { c } }, ' '), action: () => { commit(() => { const o = optOf(P(), optId); if (o) o.color = c }); reopen() } })),
    ...(p0.type === 'status' ? [{ section: tt('그룹') }, ...Object.entries(STATUS_GROUPS).map(([g, name]) => ({ label: name, icon: statusGroup(o0) === g ? '✓' : ' ', action: () => { commit(() => { const o = optOf(P(), optId); if (o) o.group = g }); reopen() } }))] : []),
    { label: tt('옵션 삭제'), icon: '🗑', danger: true, action: () => { commit(() => deleteOption(dbId, propId, optId)); reopen() } },
  ]
  const reopen = () => { if (back) openPop({ getBoundingClientRect: () => r }, back, { focus: backFocus, cls: backCls }) }
  closePop()
  openMenu(r, items, { keyboard: true })
}
function deleteOption(dbId, propId, optId) {
  const dbp = dbPageOf(dbId), p = dbp && propById(dbp, propId)
  if (!p) return
  p.options = p.options.filter((o) => o.id !== optId)
  if (p.defaultOption === optId) { delete p.defaultOption; delete p.defaultBackfilled }
  for (const r of dbRows(dbp)) {
    const v = propVal(r, p)
    if (Array.isArray(v)) { if (v.includes(optId)) setPropVal(r, p, v.filter((k) => k !== optId)) } else if (v === optId) setPropVal(r, p, null)
  }
  for (const v of dbAllViews(dbp)) v.filters = v.filters.filter((f) => !(f.prop === propId && f.value === optId))
  for (const v of dbAllViews(dbp)) dbViewFix(dbp.db, v)
}
/** 글자 하나 묻기 (작은 팝오버) */
function promptPop(rect, label, value, onDone) {
  const anchor = { getBoundingClientRect: () => rect }
  openPop(anchor, () => {
    const input = h('input', { type: 'text', class: 'pq', value, 'aria-label': label })
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Enter') { e.preventDefault(); const v = input.value; closePop(); onDone(v) }
    })
    return h('div', null, h('div', { class: 'sec' }, label), input)
  }, { focus: '.pq' })
}

function openDatePop(dbId, rowId, propId, anchor) {
  const ctx = () => { const dbp = dbPageOf(dbId), row = pageById(rowId), p = dbp && propById(dbp, propId); return dbp && row && p ? { dbp, row, p } : null }
  const cur = () => { const x = ctx(); return (x && dateRange(propVal(x.row, x.p))) || { start: '', end: '' } }
  const head = () => {
    const x = ctx(), val = x && propVal(x.row, x.p), dy = x && dynDateOf(x.row, x.p)
    return h('div', { class: 'cur-date' }, dy ? [DYN_DATE_NAMES[dy], ' ', h('small', null, '— ' + DYN_DATE_HINTS[dy])] : dateRange(val) ? dateValText(x.row, x.p, val) : h('span', { class: 'faint' }, tt('날짜 없음')))
  }
  // 템플릿: 맨 위에 "지금 — 복제 일시" · "오늘 — 복제하는 날짜"(template-dyn-dates.js). 날짜를 고르면 풀린다(dateValInto)
  const dyn = (x) => (x.row.tpl ? dynDateChoices(x.row, x.p, (k) => popCommit(() => { const y = ctx(); if (y) setDynDate(y.row, y.p.id, dynDateOf(y.row, y.p) === k ? null : k) })) : null)
  // 날짜 단위(주 · 월 · 분기 · 연 — db-date-units.js): 값은 그 기간, 단위는 행에 따로
  const putUnit = (val, unit) => popCommit(() => { const x = ctx(); if (!x) return; setPropVal(x.row, x.p, val || null); setDateUnit(x.row, x.p.id, val ? unit : null) })
  const pickUnit = (u) => {
    const s = cur().start.slice(0, 10)
    if (!u) { putUnit(s, null); return } // 정확한 날짜로: 그 기간의 첫날
    const span = unitSpan(u, s || ymd(new Date()))
    putUnit(span.start + '/' + span.end, u)
  }
  // e: 칸에 글자로 친 change 면 다시 그리지 않고 위 표시만 바꾼다 — 다시 그리면 칸을 잃는다(ui-datetime.js dtTyped).
  // 그동안 팝오버의 다른 손잡이는 값을 그릴 때 잡아 두지 않고 문서(cur)나 칸에서 읽는다.
  const put = (s, end, e) => {
    const fn = () => { const x = ctx(); if (x) setPropVal(x.row, x.p, s ? s + (end ? '/' + end : '') : null) }
    if (!dtTyped(e)) return popCommit(fn)
    dtTypedEdit(e.target, () => commit(fn))
    const hd = pop && pop.el.querySelector('.cur-date')
    if (hd) hd.replaceWith(head())
  }
  openPop(anchor, () => {
    const x0 = ctx()
    if (!x0) return null
    const unit = dateUnitOf(x0.row, x0.p)
    if (unit) return h('div', { class: 'dpop' }, dyn(x0), dateUnitSeg(unit, pickUnit), ...dateUnitPicker(unit, cur(), putUnit)) // 이름은 ‹ › 사이에(위 머리와 겹치지 않게)
    // 값: 'YYYY-MM-DD' | 'YYYY-MM-DDTHH:mm' | '시작/끝'(기간). 시간 포함은 시작과 끝에 함께 적용한다.
    const r = cur(), hasTime = r.start.includes('T'), hasEnd = !!r.end
    const now = new Date(), nowStr = () => dateStr(now, hasTime)
    // 날짜 칸 + (시간 포함이면) 시간 칸을 나란히(노션처럼). 어느 쪽이 바뀌든 합쳐서 'YYYY-MM-DD[THH:mm]'.
    // 둘 다 앱의 달력·시간 목록으로 펼친다(ui-datetime.js) — datetime-local 은 브라우저 창 하나에 달력과 시간을 몰아 띄웠다.
    // 시작·끝은 칸에서 읽는다: 끝 연도를 "2027"로 치는 동안 "0002"처럼 시작보다 앞선 값이 지나가고, 문서는 그때 시작과 끝을 맞바꿔 둔다.
    const field = (val, cls, label, min, onSet) => {
      const d = h('input', { type: 'date', class: 'dq' + (cls ? ' ' + cls : ''), value: val.slice(0, 10), min: min ? min.slice(0, 10) : null, 'aria-label': label })
      const t = hasTime ? h('input', { type: 'time', class: 'dq-t', value: val.slice(11, 16) || '09:00', 'aria-label': tt('{label} 시간', { label }) }) : null
      const value = () => (d.value ? d.value + (t ? 'T' + (t.value || '09:00') : '') : '')
      const fire = (e) => {
        // 한 칸을 지우고 다시 치거나 연도를 다섯 자리 넘게 친 중: 날짜가 될 때까지 둔다(지우기는 단추로)
        if (dtTyped(e) && (!DATE_RE.test(d.value) || (t && !t.value))) return
        onSet(value(), e)
      }
      d.addEventListener('change', fire)
      if (t) t.addEventListener('change', fire)
      const show = (s) => { d.value = s.slice(0, 10); if (t) t.value = s.slice(11, 16) || '09:00' }
      return { el: t ? h('div', { class: 'dq-pair' }, d, t) : d, d, value, show }
    }
    const start = field(r.start, '', tt('시작일'), null, (s, e) => {
      const end = endF ? endF.value() : ''
      if (endF) { endF.d.min = s.slice(0, 10); if (end && s > end) endF.show(s) } // 끝이 따라온다(다시 그리지 않을 때도 보이게)
      put(s, end && s > end ? s : end, e)
    })
    const endF = hasEnd ? field(r.end, 'dq2', tt('종료일'), r.start, (end, e) => put(start.value(), end, e)) : null
    const ckEnd = h('input', { type: 'checkbox' })
    ckEnd.checked = hasEnd
    ckEnd.addEventListener('change', () => { // 끝의 기본값: 같은 날(시간이 있으면 1시간 뒤)
      const s = cur().start || nowStr()
      put(s, ckEnd.checked ? (hasTime ? dateStr(new Date(fxParseLocal(s).getTime() + 36e5), true) : s) : '')
    })
    const ck = h('input', { type: 'checkbox' })
    ck.checked = hasTime
    ck.addEventListener('change', () => {
      const c = cur(), s = c.start ? c.start.slice(0, 10) : ymd(now), e = c.end.slice(0, 10)
      put(ck.checked ? s + 'T09:00' : s, e ? (ck.checked ? e + (e === s ? 'T10:00' : 'T09:00') : e) : '')
    })
    return h('div', { class: 'dpop' },
      dyn(x0),
      dateUnitSeg(null, pickUnit),
      head(),
      start.el,
      endF && h('div', { class: 'row to' }, h('span', { class: 'faint' }, svgIcon('arrow-right')), endF.el),
      h('label', { class: 'row' }, ckEnd, ' ' + tt('종료일')),
      h('label', { class: 'row' }, ck, ' ' + tt('시간 포함')),
      h('div', { class: 'row' },
        popBtn(tt('오늘'), () => { const end = cur().end; put(nowStr(), end && end >= nowStr() ? end : '') }),
        popBtn(tt('지우기'), () => put(''))))
  }, { focus: '.dq' })
}

/** 속성 설명 말풍선의 내용: 이름(굵게) 아래 설명(줄바꿈 그대로). 사용자가 쓴 글이라 DOM 노드로 만든다 */
const propDescNode = (p, name = true) => h('div', { class: 'pd-tip' }, name ? h('b', null, p.name) : null, h('div', { class: 'pd-text' }, p.desc))
/** 속성 이름 자리(표 머리 · 행 페이지 속성 이름)에 설명을 단다: 마우스를 올리면 이름 + 설명 말풍선(노션처럼), 이름 뒤에 넣을 ⓘ를 돌려준다.
 *  편집 모드에서 누르면 그 자리의 원래 동작(속성 메뉴)이고, 보기 모드에서는 ⓘ를 누르면(터치 포함) 말풍선이 뜬다. 설명이 없으면 아무것도 하지 않는다. */
function propDescMark(el, p, place, edit) {
  if (!p.desc) return null
  const opts = { place, cls: 'pd' }, show = () => propDescNode(p)
  el.removeAttribute('title') // 브라우저 기본 말풍선이 겹쳐 뜨지 않게
  el.setAttribute('aria-description', p.desc)
  hoverTip(el, show, opts)
  const icon = h('span', { class: 'pdi', 'aria-hidden': 'true' }, svgIcon('info'))
  if (!edit) icon.addEventListener('click', (e) => { e.stopPropagation(); showTip(el, show, opts) })
  return icon
}

/** 속성 메뉴: 이름 · 설명, 유형, 형식·옵션, 정렬·필터·숨기기, 삽입·복제·삭제 */
function openPropMenu(dbId, propId, anchor, viewId) {
  if (dbLockGuard(dbId)) return
  const rect = anchor.getBoundingClientRect()
  let optionSettingsOpen = !viewId, typePanelOpen = false, selectedOption = '', descOpen = false
  const refresh = (focus) => {
    if (!pop) return
    pop.focus = focus
    rebuildPop()
    if (pop) {
      pop.el.style.left = popX(rect, pop.el.offsetWidth) + 'px'
      if (focus && pop.el.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest' })
    }
  }
  const save = (fn, focus) => { commit(fn); refresh(focus) }
  const P = () => { const d = dbPageOf(dbId); return d && propById(d, propId) }
  openPop(anchor, () => {
    const dbp = dbPageOf(dbId), p = dbp && propById(dbp, propId)
    if (!p) return null
    const box = h('div', { class: 'ppop property-main' })
    const panels = h('div', { class: 'property-panels' }, box)
    const name = h('input', { type: 'text', class: 'pname', value: p.name, placeholder: tt('속성 이름'), 'aria-label': tt('속성 이름') })
    bindTextCommit(name, () => (P() || {}).name, (v) => { const x = P(); if (x) renameProp(dbPageOf(dbId), x, v.trim() || DB_TYPES[x.type].label) })
    // 설명(노션처럼): 이름 칸 안 오른쪽 ⓘ — 마우스를 올리면 설명(없으면 "속성 설명 추가"), 누르면 이름 아래 설명 칸을 펴고 접는다.
    // 메뉴를 다시 열면 접혀 있다. Enter는 저장, Shift+Enter는 줄바꿈.
    const descBtn = h('button', { type: 'button', class: 'pdesc-btn' + (p.desc ? ' on' : ''), 'aria-label': tt('속성 설명'), 'aria-expanded': String(descOpen),
      onclick: () => { descOpen = !descOpen; hideTip(); refresh(descOpen ? '.pdesc' : '.pname') } }, svgIcon('info'))
    hoverTip(descBtn, () => { const x = P(); return x && x.desc ? propDescNode(x, false) : document.createTextNode(tt('속성 설명 추가')) }, { cls: 'pd' })
    box.append(h('div', { class: 'property-name' }, h('span', { class: 'property-type-icon' }, typeIcon(p.type)), h('div', { class: 'pname-wrap' }, name, descBtn)))
    if (descOpen) {
      const desc = h('textarea', { class: 'pdesc', rows: '1', maxlength: String(PROP_DESC_MAX), placeholder: tt('설명 추가…'), 'aria-label': tt('속성 설명'), spellcheck: 'false' })
      desc.value = p.desc || ''
      const fit = () => { desc.style.height = 'auto'; desc.style.height = desc.scrollHeight + 2 + 'px' }
      const run = () => {
        const v = cleanPropDesc(desc.value)
        if (v === ((P() || {}).desc || '')) return
        commit(() => { const x = P(); if (!x) return; if (v) x.desc = v; else delete x.desc })
        descBtn.classList.toggle('on', !!v)
      }
      desc.addEventListener('input', fit)
      desc.addEventListener('change', run)
      desc.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); run() } })
      box.append(desc)
      requestAnimationFrame(fit)
      pop.onClose = run // 바깥을 누르거나 Esc로 닫아도(칸이 change 없이 사라진다) 쓴 설명을 남긴다
    } else pop.onClose = null
    if (p.type === 'status') {
      box.append(h('button', { type: 'button', class: 'pb property-settings property-status-settings', 'aria-expanded': String(optionSettingsOpen),
        onclick: () => { optionSettingsOpen = !optionSettingsOpen; typePanelOpen = false; selectedOption = ''; refresh('.property-status-settings') } },
      svgIcon('settings'), tt('속성 편집'), h('span', { class: 'property-chevron' }, svgIcon('chevron-right'))))
      if (optionSettingsOpen) {
        const select = (id) => {
          const previous = selectedOption
          selectedOption = id
          refresh(id ? '.status-option-name' : previous ? `.status-option[data-opt="${CSS.escape(previous)}"]` : '.property-status-settings')
        }
        panels.append(...statusOptionPanels(dbId, P, p, selectedOption, select, save, (id) => deleteOption(dbId, propId, id)))
      }
    }
    if (p.type !== 'title') {
      box.append(h('button', { class: 'pb property-settings property-type-change', type: 'button', 'aria-expanded': String(typePanelOpen),
        onclick: () => {
          typePanelOpen = !typePanelOpen
          optionSettingsOpen = false
          selectedOption = ''
          refresh(typePanelOpen ? `.property-type-option[data-type="${p.type}"]` : '.property-type-change')
        } },
      svgIcon('refresh-cw'), tt('유형 변경'), h('span', { class: 'property-chevron' }, svgIcon('chevron-right'))))
      if (typePanelOpen) {
        const types = h('div', { class: 'property-types-list' })
        for (const [type, def] of Object.entries(DB_TYPES)) {
          if (type === 'title') continue
          types.append(h('button', { class: 'pb property-type-option', type: 'button', dataset: { type }, 'aria-pressed': String(type === p.type),
            onclick: () => {
              typePanelOpen = false
              if (type === p.type) { refresh('.property-type-change'); return }
              save(() => {
                const db = dbPageOf(dbId), prop = P()
                if (!prop) return
                if (prop.name === DB_TYPES[prop.type].label) prop.name = def.label
                convertProp(db, prop, type)
                viewsAfterConvert(db, prop)
              }, '.property-type-change')
              if (type === 'formula' && !str((P() || {}).expr).trim()) openFormulaEditor(dbId, propId) // 노션처럼 수식으로 바꾸면 바로 식을 쓴다
            } }, typeIcon(type), def.label, type === p.type ? h('span', { class: 'property-chevron' }, svgIcon('check')) : null))
        }
        panels.append(h('div', { class: 'property-types' }, types))
      }
    }
    for (const el of propExtraUI(dbId, propId)) box.append(el)
    if (p.type === 'number' || ((p.type === 'formula' || p.type === 'rollup') && effType(p) === 'number' && !str(p.calc).startsWith('percent'))) box.append(h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('형식')), popSel(Object.entries(NUM_FORMATS), p.format, (f) => popCommit(() => { const x = P(); if (x) x.format = f }))))
    if (OPTION_TYPES.has(p.type) && p.type !== 'status') {
      const ol = h('div', { class: 'oedit' })
      const optRow = (o) => {
        const oi = h('input', { type: 'text', value: o.name, 'aria-label': tt('옵션 이름') })
        bindTextCommit(oi, () => (optOf(P(), o.id) || {}).name, (v) => { const x = optOf(P(), o.id); if (x && v.trim()) x.name = v.trim() })
        return h('div', { class: 'row', dataset: { opt: o.id } },
          h('button', { class: 'sw-btn', type: 'button', title: tt('색 바꾸기'), onmousedown: (e) => e.preventDefault(), onclick: (e) => openOptionEdit(dbId, propId, o.id, e.currentTarget) }, h('span', { class: 'pill sw', dataset: { c: o.color } }, ' ')),
          oi, popBtn('×', () => popCommit(() => deleteOption(dbId, propId, o.id)), 'x'))
      }
      const addBtn = popBtn(tt('+ 옵션 추가'), () => {
        const nid = uid('o')
        popCommit(() => { const x = P(); x.options.push({ id: nid, name: tt('옵션 {n}', { n: x.options.length + 1 }), color: nextOptColor(x) }) })
        const inp = pop && pop.el.querySelector(`.oedit [data-opt="${nid}"] input`)
        if (inp) { inp.focus(); inp.select() }
      }, 'wide')
      ol.append(h('div', { class: 'sec' }, tt('옵션')), ...p.options.map(optRow), addBtn)
      box.append(ol)
    }
    const acts = h('div', { class: 'acts' })
    const action = (icon, label, onclick) => {
      const button = popBtn(label, onclick, 'property-action')
      button.prepend(svgIcon(icon))
      return button
    }
    const view = viewId && !viewLocked(dbId, viewId) && viewOf(dbId, viewId) // 잠긴 페이지의 링크된 보기: 보기를 바꾸는 동작은 내지 않는다
    if (view) {
      if (p.type !== 'button') acts.append(popBtn(tt('↑ 오름차순 정렬'), () => { closePop(); dbCommit(() => { const v = viewOf(dbId, viewId); v.sorts = [{ prop: propId, desc: false }] }) }),
        popBtn(tt('↓ 내림차순 정렬'), () => { closePop(); dbCommit(() => { const v = viewOf(dbId, viewId); v.sorts = [{ prop: propId, desc: true }] }) }),
        popBtn(tt('⏷ 이 속성으로 필터'), () => {
          closePop()
          dbCommit(() => { const v = viewOf(dbId, viewId), x = P(); v.filters.push(newFilterCond(x)) })
          const btn = document.querySelector(`${dbRootSel(dbId, viewId)} .db-filter`)
          if (btn) openFilterPop(dbId, viewId, btn)
        }))
      if (p.type !== 'title') acts.append(popBtn(tt('◌ 이 보기에서 숨기기'), () => { closePop(); dbCommit(() => { const v = viewOf(dbId, viewId); if (!v.hidden.includes(propId)) v.hidden.push(propId) }) }))
      if (GROUP_VIEWS.has(view.type) && p.type !== 'button') acts.append(action('list', view.group === propId ? tt('그룹화 해제') : tt('이 속성으로 그룹화'), () => {
        closePop()
        dbCommit(() => {
          const v = viewOf(dbId, viewId)
          if (v.group === propId) delete v.group
          else v.group = propId
          delete v.groupCfg
          if (!v.group || v.subGroup === v.group) { delete v.subGroup; delete v.subGroupCfg }
        })
      }))
      if (p.type === 'status') acts.append(h('label', { class: 'row st-show' }, svgIcon('square-check'), h('span', { class: 'lb' }, tt('다음과 같이 표시')), // 이 보기에서 상태를 체크박스로(노션처럼)
        popSel([['select', tt('선택', null, 'status-show')], ['checkbox', tt('체크박스')]], statusAsCheck(view, p) ? 'checkbox' : 'select', (val) => popCommit(() => {
          const v = viewOf(dbId, viewId), cur = (v.statusCheck || []).filter((id) => id !== propId)
          if (val === 'checkbox') cur.push(propId)
          if (cur.length) v.statusCheck = cur; else delete v.statusCheck
        }))))
      if (view.type === 'table') {
        acts.append(action('sigma', tt('계산'), (e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          closePop()
          openCalcMenu(dbId, viewId, propId, { getBoundingClientRect: () => rect })
        }),
          action('wrap-text', view.wrapCols?.includes(propId) ? tt('줄바꿈 해제') : tt('콘텐츠 줄바꿈'), () => popCommit(() => {
            const v = viewOf(dbId, viewId), cols = v.wrapCols || []
            v.wrapCols = cols.includes(propId) ? cols.filter((id) => id !== propId) : [...cols, propId]
            if (!v.wrapCols.length) delete v.wrapCols
          })),
          action('pin', view.freezeCol === propId ? tt('열 고정 해제') : tt('이 열까지 고정'), () => popCommit(() => {
            const v = viewOf(dbId, viewId)
            if (v.freezeCol === propId) delete v.freezeCol
            else v.freezeCol = propId
          })))
      }
    }
    if (!viewId && p.type !== 'title' && !(LAY && LAY.dbId === dbId)) { // 행 페이지에서 연 메뉴: 페이지 레이아웃(고정 · 숨기기). 레이아웃 편집기 안에서는 편집기가 맡는다
      acts.append(h('label', { class: 'row rl-vis' }, h('span', { class: 'lb' }, tt('페이지에서')),
        popSel([...ROW_VIS, ['pin', tt('제목 아래 고정')]], rowPropVis(dbp, propId), (v) => popCommit(() => rowLayoutSetVis(dbPageOf(dbId), propId, v)))),
      popBtn(tt('▦ 레이아웃 사용자 지정…'), () => openRowLayout(dbId)))
    }
    acts.append(popBtn(tt('← 왼쪽에 속성 삽입'), () => insertProp(dbId, propId, 0, viewId)), popBtn(tt('→ 오른쪽에 속성 삽입'), () => insertProp(dbId, propId, 1, viewId)))
    if (p.type !== 'title') {
      acts.append(popBtn(tt('⧉ 속성 복제'), () => { closePop(); dbCommit(() => duplicateProp(dbId, propId)) }),
        popBtn(tt('🗑 속성 삭제'), () => { closePop(); dbCommit(() => deleteProp(dbId, propId)) }, 'danger'))
    }
    box.append(acts)
    return panels
  }, { focus: '.pname', cls: 'property-pop' })
}
function statusOptionPanels(dbId, P, p, selected, select, save, remove) {
  const list = h('div', { class: 'status-options' })
  for (const [group, label] of Object.entries(STATUS_GROUPS)) {
    const add = h('button', { type: 'button', class: 'pb status-add', title: tt('+ 옵션 추가'), 'aria-label': label + ' · ' + tt('+ 옵션 추가'),
      onclick: () => {
        const id = uid('o')
        save(() => {
          const prop = P()
          prop.options.push({ id, name: tt('옵션 {n}', { n: prop.options.length + 1 }), color: nextOptColor(prop), group })
        })
        select(id)
        pop?.el.querySelector('.status-option-name')?.select()
      } }, svgIcon('plus'))
    list.append(h('div', { class: 'status-group-title' }, h('span', { class: 'sec' }, label), add))
    for (const o of p.options.filter((o) => statusGroup(o) === group)) {
      list.append(h('button', { type: 'button', class: 'pb status-option', dataset: { opt: o.id }, 'aria-expanded': String(selected === o.id),
        onclick: () => select(selected === o.id ? '' : o.id) },
      pill(o, true), p.defaultOption === o.id ? h('span', { class: 'status-default' }, tt('기본')) : null,
      h('span', { class: 'property-chevron' }, svgIcon('chevron-right'))))
    }
  }
  const o = optOf(p, selected)
  if (!o) return [list]
  const edit = (fn, focus) => save(() => { const prop = P(), option = prop && optOf(prop, o.id); if (option) fn(option, prop) }, focus)
  const currentOption = () => { const prop = P(); return prop && optOf(prop, o.id) }
  const name = h('input', { class: 'status-option-name', type: 'text', value: o.name, 'aria-label': tt('옵션 이름') })
  bindTextCommit(name, () => currentOption()?.name, (v) => {
    const option = currentOption()
    if (option && v.trim()) {
      option.name = v.trim()
      const badge = list.querySelector(`[data-opt="${CSS.escape(o.id)}"] .pill`)
      if (badge) badge.textContent = option.name
    }
  })
  const isDefault = o.id === p.defaultOption
  const group = popSel(Object.entries(STATUS_GROUPS), statusGroup(o), (g) => edit((option) => { option.group = g }, '.status-option-detail select'))
  group.setAttribute('aria-label', tt('그룹 옮기기'))
  const colors = h('div', { class: 'status-colors' }, OPT_COLORS.map((c) =>
    h('button', { type: 'button', class: 'pb', 'aria-pressed': String(c === o.color), dataset: { color: c },
      onclick: () => edit((option) => { option.color = c }, `[data-color="${c}"]`) },
    h('span', { class: 'pill sw', dataset: { c } }, ' '), optColorLabel(c), c === o.color ? svgIcon('check') : null)))
  const detail = h('div', { class: 'status-option-detail' },
    name,
    h('div', { class: 'acts' },
      popBtn(isDefault ? tt('기본 설정 해제') : tt('기본으로 설정'),
        () => save(() => toggleStatusDefault(dbPageOf(dbId), P(), o.id), '.status-set-default'), 'status-set-default'),
      h('label', { class: 'row' }, h('span', null, tt('그룹')), group),
      popBtn(tt('옵션 삭제'), () => { save(() => remove(o.id)); select('') }, 'danger status-delete')),
    h('div', { class: 'sec' }, tt('색')), colors)
  return [list, detail]
}
/** 속성 메뉴의 유형별 설정: 수식 · 관계형(대상, 양방향) · 롤업(관계·속성·계산) · 버튼(동작) · ID(접두사) */
function propExtraUI(dbId, propId) {
  const D = () => dbPageOf(dbId), P = () => { const d = D(); return d && propById(d, propId) }
  const dbp = D(), p = P(), out = []
  const line = (label, ctl) => h('label', { class: 'row' }, h('span', { class: 'lb' }, label), ctl)
  const hint = (text) => h('div', { class: 'faint pad hint' }, text)
  if (p.type === 'formula') out.push(formulaSummary(dbId, propId))
  if (p.type === 'relation') {
    const t = dbPageOf(p.db), dbs = S.doc.pages.filter((d) => d.db)
    out.push(line(tt('대상'), popSel([...(t ? [] : [['', tt('— 삭제된 데이터베이스 —')]]), ...dbs.map((d) => [d.id, (d.id === dbId ? tt('이 데이터베이스') + ' · ' : '') + (iconText(d.icon, '🗂️') + ' ' + (d.title || tt('제목 없음')))])], t ? p.db : '',
      (id) => { const x = P(), q = x && pairOf(x); if (q && x.db !== dbId && dbLockGuard(x.db)) { rebuildPop(); return } popCommit(() => setRelationTarget(D(), P(), id)) })))
    if (t) {
      const q = pairOf(p), ck = h('input', { type: 'checkbox' })
      ck.checked = !!q
      ck.addEventListener('change', () => {
        if (p.db !== dbId && dbLockGuard(p.db)) { ck.checked = !ck.checked; return } // 짝 속성은 대상 데이터베이스의 구조다: 잠겨 있으면 만들거나 지우지 않는다
        popCommit(() => { const d = D(), x = P(); if (!x) return; if (ck.checked) pairRelation(d, x); else unpairRelation(d, x, true) })
      })
      out.push(h('label', { class: 'row ptog' }, ck, ' ' + tt('양방향 — 대상에도 짝 속성 만들기')))
      out.push(hint(q ? tt('짝 속성: {db} › {prop}. 한쪽에서 이으면 다른 쪽에도 나타납니다.', { db: t.title || tt('제목 없음'), prop: q.name }) : tt('대상을 바꾸면 지금까지 이은 행은 지워집니다.')))
    }
  }
  if (p.type === 'rollup') {
    const rels = dbp.db.props.filter((x) => x.type === 'relation')
    if (!rels.length) out.push(hint(tt('롤업은 관계형 속성으로 이어진 행의 값을 모아 계산합니다. 먼저 관계형 속성을 만드세요.')))
    else {
      const parts = rollupParts(dbp, p)
      out.push(line(tt('관계형'), popSel([...(parts ? [] : [['', tt('— 고르세요 —')]]), ...rels.map((x) => [x.id, x.name])], parts ? p.rel : '', (v) => popCommit(() => { const x = P(); if (x && v) { x.rel = v; x.target = 'title'; fixViewsOf(D()) } }))))
      if (parts) out.push(line(tt('속성'), popPropSel(parts.t.db.props.filter((x) => x.type !== 'button').map((x) => [x.id, x.name, DB_TYPES[x.type].icon]), parts.tp.id, (v) => popCommit(() => { const x = P(); if (x) { x.target = v; fixViewsOf(D()) } }))))
      out.push(line(tt('계산'), popSel(Object.entries(ROLLUP_CALCS), ROLLUP_CALCS[p.calc] ? p.calc : 'show', (v) => popCommit(() => { const x = P(); if (x) { x.calc = v; fixViewsOf(D()) } }))))
    }
  }
  if (p.type === 'unique_id') {
    const pre = h('input', { type: 'text', value: str(p.prefix), placeholder: tt('없음'), maxlength: '12', 'aria-label': tt('ID 접두사') })
    bindTextCommit(pre, () => str((P() || {}).prefix), (v) => { const x = P(); if (x) x.prefix = cleanPrefix(v) })
    out.push(line(tt('접두사'), pre), hint(tt('예: TASK → TASK-12. 번호는 행을 만들 때 하나씩 늘고, 복제하거나 CSV로 가져온 행도 새 번호를 받습니다.')))
  }
  if (p.type === 'button') {
    const steps = normAction(p.action).steps
    const lab = h('input', { type: 'text', value: str(p.label), placeholder: p.name, 'aria-label': tt('버튼에 쓸 글자') })
    bindTextCommit(lab, () => str((P() || {}).label), (v) => { const x = P(); if (x) x.label = v.trim() })
    out.push(line(tt('버튼 글자'), lab))
    const box = h('div', { class: 'bsets' }, h('div', { class: 'sec' }, tt('누르면 차례로 실행할 동작')))
    if (!steps.length) box.append(h('div', { class: 'faint bstep' }, tt('아직 동작이 없습니다')))
    steps.forEach((s, i) => box.append(h('div', { class: 'bstep', title: btnStepText(dbp, steps, s) }, h('span', { class: 'no' }, String(i + 1)), h('span', { class: 'tx' }, btnStepText(dbp, steps, s)))))
    box.append(popBtn(tt('동작 편집…'), () => openDbButtonEditor(dbp.id, p.id), 'wide'))
    out.push(box)
  }
  return out
}
/** 수식·롤업의 결과 유형이 바뀌었을 때: 모든 보기(링크된 보기 포함)의 필터·계산을 새 유형에 맞춘다(commit 안에서 부른다). */
function fixViewsOf(dbp) {
  if (!dbp) return
  dbCacheClear()
  for (const v of dbAllViews(dbp)) dbViewFix(dbp.db, v)
}
/** 속성 메뉴의 수식: [수식 편집…](식은 db-formula-editor.js의 창에서 고친다) · 지금 식 · 첫 행 결과나 오류 */
function formulaSummary(dbId, propId) {
  const dbp = dbPageOf(dbId), p = propById(dbp, propId), expr = str(p.expr), r = formulaCheck(dbp, expr)
  const open = () => openFormulaEditor(dbId, propId)
  return h('div', { class: 'fx-sum' },
    h('button', { class: 'pb property-settings fx-open', type: 'button', onmousedown: (e) => e.preventDefault(), onclick: open },
      svgIcon('sigma'), tt('수식 편집…'), h('span', { class: 'property-chevron' }, svgIcon('chevron-right'))),
    expr.trim() ? h('div', { class: 'fx-peek', title: tt('수식 편집…'), onclick: open }, h('code', null, ...fxPaint(expr, new Set(dbp.db.props.map((x) => x.name))))) : null,
    h('div', { class: 'fx-msg' + (r.error ? ' err' : '') }, r.error ? '⚠ ' + r.error : r.sample || tt('아직 식이 없습니다')))
}
/** 관계형 칸: 대상 DB의 행 고르기(검색 · 여러 개 · 새 행 만들기) */
function openRelationPop(dbId, rowId, propId, anchor) {
  return openRelationPicker(dbId, [rowId], propId, anchor)
}
function openRelationPicker(dbId, rowIds, propId, anchor, bulk = false) {
  let q = ''
  const ctx = () => {
    const dbp = dbPageOf(dbId), p = dbp && propById(dbp, propId)
    const sources = rowIds.map(pageById).filter((row) => row && row.parent === dbId)
    return p?.type === 'relation' && sources.length ? { p, sources } : null
  }
  const toggle = (id) => {
    commit(() => {
      const y = ctx()
      if (!y) return
      const values = y.sources.map((row) => relIds(row, y.p))
      const remove = values.every((ids) => ids.includes(id))
      y.sources.forEach((row, i) => {
        const ids = values[i]
        if (ids.includes(id) !== remove) return
        setPropVal(row, y.p, remove ? ids.filter((k) => k !== id) : [...ids, id])
      })
    })
    rebuildPop()
  }
  const create = (title) => {
    q = ''
    commit(() => {
      const y = ctx(), t = y && dbPageOf(y.p.db)
      if (!t) return
      const nr = newRowPage(t.id)
      nr.title = title
      insertRowPage(t.id, nr)
      dbCacheClear()
      for (const row of y.sources) setPropVal(row, y.p, [...relIds(row, y.p), nr.id])
    })
    rebuildPop()
  }
  openPop(anchor, () => {
    const x = ctx()
    if (!x) return null
    const t = dbPageOf(x.p.db)
    if (!t) return h('div', { class: 'faint pad' }, tt('연결할 데이터베이스가 없습니다. 속성 이름을 눌러 대상 데이터베이스를 고르세요.'))
    const counts = new Map()
    for (const row of x.sources) for (const id of relIds(row, x.p)) counts.set(id, (counts.get(id) || 0) + 1)
    const cur = [...counts.keys()].filter((id) => counts.get(id) === x.sources.length), rows = dbRows(t)
    const label = (r) => [h('span', { class: 'li-ic' }, pageIcon(r)), h('span', { class: 'rt' }, r.title || tt('제목 없음'))]
    const input = h('input', { type: 'text', class: 'oq', placeholder: tt('“{db}”에서 행 검색', { db: t.title || tt('제목 없음') }), value: q })
    const curBox = h('div', { class: 'cur' }, cur.map(pageById).map((r) => h('span', { class: 'db-rel' }, pageIcon(r), ' ', r.title || tt('제목 없음'),
      h('b', { class: 'x', title: tt('이 행 열기'), onmousedown: (e) => e.preventDefault(), onclick: (e) => relChipClick(e, r.id) }, svgIcon('arrow-up-right')),
      h('b', { class: 'x', title: tt('연결 끊기'), onmousedown: (e) => e.preventDefault(), onclick: () => toggle(r.id) }, svgIcon('x')))))
    const list = h('div', { class: 'olist rel' })
    const footer = h('div', { class: 'acts' })
    let hits = []
    const paint = () => { // 입력칸은 그대로 두고 목록만 다시 그린다(한글 조합이 끊기지 않게)
      const ql = q.trim().toLowerCase()
      hits = rows.filter((r) => !ql || (r.title || '').toLowerCase().includes(ql))
      list.replaceChildren(...hits.slice(0, 100).map((r) => h('div', { class: 'oi', onmousedown: (e) => e.preventDefault(), onclick: () => toggle(r.id) }, label(r), cur.includes(r.id) ? h('span', { class: 'ck' }, svgIcon('check')) : null)))
      if (hits.length > 100) list.append(h('div', { class: 'faint pad' }, tt('… {n}개 더 — 검색해서 좁히세요', { n: hits.length - 100 })))
      if (bulk) {
        const title = q.trim()
        const canCreate = title && !hits.some((r) => (r.title || '').trim().toLowerCase() === ql)
        footer.replaceChildren()
        footer.hidden = !canCreate
        if (canCreate) footer.append(popBtn(tt('＋ {db}에 “{name}” 페이지 만들기', { db: t.title || tt('제목 없음'), name: title }), () => create(title)))
      } else if (q.trim()) list.append(h('div', { class: 'oi', onmousedown: (e) => e.preventDefault(), onclick: () => create(q.trim()) }, h('span', { class: 'faint' }, ico(tt('＋ 새 행 만들기') + ' ')), h('span', { class: 'rt' }, q.trim())))
      else if (!hits.length) list.append(h('div', { class: 'faint pad' }, tt('행이 없습니다. 이름을 입력해 새 행을 만드세요.')))
    }
    paint()
    input.addEventListener('input', () => { q = input.value; paint() })
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Enter' && q.trim()) {
        e.preventDefault()
        const exact = bulk && hits.find((r) => (r.title || '').trim().toLowerCase() === q.trim().toLowerCase())
        if (exact) toggle(exact.id)
        else if (!bulk && hits.length === 1) toggle(hits[0].id)
        else if (bulk || !hits.length) create(q.trim())
      }
      else if (e.key === 'Backspace' && !input.value && cur.length) { e.preventDefault(); toggle(cur[cur.length - 1]) }
    })
    const clear = bulk && counts.size ? popBtn(tt('값 비우기'), () => {
      popCommit(() => {
        const y = ctx()
        if (y) for (const row of y.sources) setPropVal(row, y.p, [])
      })
    }) : null
    return h('div', { class: 'opop' }, curBox, input, h('div', { class: 'sec' }, tt('이을 행을 고르세요 (여러 개)')), list, bulk ? footer : null, clear)
  }, { focus: '.oq', cls: bulk ? 'bulk-rel' : 'wide' })
}
/** 파일 칸: 올리기(이 파일에 담기) · 링크로 추가 · 이름 바꾸기 · 열기 · 내려받기 · 삭제 */
function openFilesPop(dbId, rowId, propId, anchor) {
  const ctx = () => { const dbp = dbPageOf(dbId), row = pageById(rowId), p = dbp && propById(dbp, propId); return dbp && row && p ? { dbp, row, p } : null }
  const edit = (fn) => popCommit(() => { const y = ctx(); if (y) setPropVal(y.row, y.p, fn(fileList(y.row, y.p))) })
  openPop(anchor, () => {
    const x = ctx()
    if (!x) return null
    const files = fileList(x.row, x.p), box = h('div', { class: 'filepop' })
    files.forEach((f, i) => {
      const href = fileHref(f), nm = h('input', { type: 'text', value: f.name, 'aria-label': tt('파일 이름') })
      bindTextCommit(nm, () => { const y = ctx(); return y ? (fileList(y.row, y.p)[i] || {}).name || '' : '' }, (v) => { const y = ctx(); if (!y || !v.trim()) return; const l = fileList(y.row, y.p); if (l[i]) { l[i].name = v.trim(); setPropVal(y.row, y.p, l) } })
      box.append(h('div', { class: 'row fitem' },
        isImageFile(f) && href ? h('img', { class: 'fthumb', src: href, alt: '', referrerpolicy: 'no-referrer' }) : h('span', { class: 'fthumb' }, svgIcon('paperclip')),
        nm, h('span', { class: 'faint fsz', title: f.src.startsWith('asset:') ? tt('이 파일에 담겨 있습니다') : f.src }, f.src.startsWith('asset:') ? (f.size != null ? fmtSize(f.size) : tt('담김')) : tt('링크')),
        popBtn(tt('열기'), () => openFile(f)), popBtn('⤓', () => downloadFile(f), 'x'), popBtn('×', () => edit((l) => l.filter((_, k) => k !== i)), 'x')))
    })
    if (!files.length) box.append(h('div', { class: 'faint pad' }, tt('파일이 없습니다')))
    const link = h('input', { type: 'text', class: 'pq flink', placeholder: tt('https://… 또는 이 HTML 파일 옆의 상대 경로'), 'aria-label': tt('링크로 추가') })
    const addLink = () => { const src = safeFileSrc(link.value); if (!src) { if (link.value.trim()) toast(tt('쓸 수 없는 주소입니다')); return } edit((l) => [...l, { name: fileNameOf(src), src }]) }
    link.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); addLink() } })
    box.append(popBtn(tt('⤒ 파일 올리기 — 이 HTML 파일에 담기'), () => pickAnyFiles((fl) => addFiles(dbId, rowId, propId, fl)), 'wide'),
      h('div', { class: 'sec' }, tt('링크로 추가 (파일에 담지 않음)')), h('div', { class: 'row' }, link, popBtn(tt('추가'), addLink)),
      h('div', { class: 'faint pad hint' }, tt('담은 파일은 이 HTML 파일의 크기를 키웁니다(파일 하나에 {size}까지). 큰 파일은 링크로 추가하세요.', { size: fmtSize(FILE_MAX) })))
    return box
  }, { cls: 'wide' })
}
function insertProp(dbId, refId, after, viewId) {
  closePop()
  const np = { id: uid('c'), name: DB_TYPES.text.label, type: 'text' } // 이름이 유형 이름과 같으면 유형을 바꿀 때 이름도 따라 바뀐다
  dbCommit(() => { const d = dbPageOf(dbId); const i = d.db.props.findIndex((p) => p.id === refId); d.db.props.splice(Math.max(1, i + after), 0, np); orderInsert(dbId, viewId, np.id, refId, after) })
  openNewPropMenu(dbId, np.id, viewId)
}
function addProp(dbId, anchor, viewId) {
  if (dbLockGuard(dbId)) return
  const np = { id: uid('c'), name: DB_TYPES.text.label, type: 'text' } // 이름이 유형 이름과 같으면 유형을 바꿀 때 이름도 따라 바뀐다
  dbCommit(() => { dbPageOf(dbId).db.props.push(np) })
  openNewPropMenu(dbId, np.id, viewId)
}
function openNewPropMenu(dbId, propId, viewId) {
  const a = document.querySelector(`.db[data-db="${CSS.escape(dbId)}"] .db-th[data-prop="${CSS.escape(propId)}"]`)
    || Array.from(document.querySelectorAll('.db-props .k')).pop()
  if (a) { a.scrollIntoView({ block: 'nearest', inline: 'nearest' }); openPropMenu(dbId, propId, a, viewId); const n = pop && pop.el.querySelector('.pname'); if (n) n.select() }
}
function duplicateProp(dbId, propId) {
  const d = dbPageOf(dbId), p = propById(d, propId)
  const copy = { ...JSON.parse(JSON.stringify(p)), id: uid('c'), name: tt('{name} (사본)', { name: p.name }) }
  const idMap = new Map()
  if (copy.options) copy.options = copy.options.map((o) => { const nid = uid('o'); idMap.set(o.id, nid); return { ...o, id: nid } })
  if (copy.defaultOption) {
    copy.defaultOption = idMap.get(p.defaultOption)
    if (copy.defaultOption && p.defaultBackfilled === p.defaultOption) copy.defaultBackfilled = copy.defaultOption
    else delete copy.defaultBackfilled
  }
  delete copy.pair // 관계형 사본은 한쪽 방향(짝 속성은 원본의 것)
  d.db.props.splice(d.db.props.indexOf(p) + 1, 0, copy)
  for (const r of dbRows(d)) {
    const v = r.props && r.props[propId]
    if (v == null) continue
    r.props[copy.id] = Array.isArray(v) ? v.map((k) => (isObj(k) ? { ...k } : idMap.get(k) || k)) : idMap.get(v) || v
  }
  dbCacheClear()
}
function deleteProp(dbId, propId) {
  const d = dbPageOf(dbId), gone = propById(d, propId)
  if (gone && gone.type === 'relation') unpairRelation(d, gone, false) // 짝 속성은 한쪽 방향 관계로 남긴다
  hierDropProp(d, propId)
  d.db.props = d.db.props.filter((p) => p.id !== propId)
  for (const r of [...dbRows(d), ...dbTemplates(d)]) if (r.props) delete r.props[propId]
  rowLayoutDrop(d, propId) // 페이지 레이아웃(고정 · 섹션 · 숨기기)
  btnDropProp(dbId, propId) // 버튼이 바꾸던 속성 · 조건
  dbCacheClear() // 이 속성을 쓰던 수식·롤업의 결과 유형이 바뀔 수 있다(dbViewFix가 새로 계산해 본다)
  for (const v of dbAllViews(d)) {
    if (v.cover === propId) delete v.cover
    v.sorts = v.sorts.filter((s) => s.prop !== propId)
    v.filters = filterPrune(v.filters, (f) => f.prop !== propId) // 묶음 안의 조건까지
    v.hidden = v.hidden.filter((x) => x !== propId)
    delete v.widths[propId]
    if (Array.isArray(v.order)) { v.order = v.order.filter((x) => x !== propId); if (!v.order.length) delete v.order }
    if (v.group === propId) delete v.group
    if (v.date === propId) delete v.date
    viewDropPropExtra(v, propId)
    viewRepick(d.db, v)
    dbViewFix(d.db, v)
  }
}
/** 보기가 꼭 있어야 하는 속성(보드의 그룹, 캘린더·타임라인의 날짜)이 없어졌으면 남은 속성 가운데서 다시 고른다. 새로 만들지는 않는다(없으면 보기가 안내 문구를 보여 준다). */
function viewRepick(db, v) {
  if (v.type === 'board' && !db.props.some((p) => p.id === v.group)) { const g = db.props.find((p) => p.type === 'status') || db.props.find((p) => p.type === 'select'); if (g) { v.group = g.id; delete v.groupCfg } }
  if ((v.type === 'calendar' || v.type === 'timeline') && !db.props.some((p) => p.id === v.date && p.type === 'date')) {
    const dp = db.props.find((p) => p.type === 'date')
    if (dp) { v.date = dp.id; if (isObj(v.timeline) && v.timeline.end === dp.id) delete v.timeline.end } else delete v.date
  }
}
/** 속성 유형을 바꾼 뒤(commit 안에서): 모든 보기(링크된 보기 포함)에서 그 속성에 걸린 필터·그룹 설정·차트·타임라인·양식·갤러리 설정 가운데 새 유형과 맞지 않는 것을 정리한다. */
function viewsAfterConvert(dbp, p) {
  dbCacheClear() // 이 속성을 쓰는 수식·롤업의 결과 유형도 바뀔 수 있다
  for (const v of dbAllViews(dbp)) {
    v.filters = filterPrune(v.filters, (f) => f.prop !== p.id) // 조건의 연산·값은 유형마다 다르다(묶음 안의 조건까지)
    for (const [gk, ck] of [['group', 'groupCfg'], ['subGroup', 'subGroupCfg']]) { // 묶는 법·구간·접은/숨긴 그룹의 키는 유형마다 다르다
      if (v[gk] !== p.id || !isObj(v[ck])) continue
      for (const k of ['by', 'step', 'collapsed', 'hidden']) delete v[ck][k]
      if (!Object.keys(v[ck]).length) delete v[ck]
    }
    if (v.cover === p.id && p.type !== 'files') delete v.cover
    if (isObj(v.chart) && v.chart.y === p.id && opKind(p) !== 'number') delete v.chart.y
    if (isObj(v.timeline) && v.timeline.end === p.id && p.type !== 'date') delete v.timeline.end
    if (isObj(v.form) && Array.isArray(v.form.fields) && !editableProp(p)) v.form.fields = v.form.fields.filter((q) => q.prop !== p.id)
    if ((v.type === 'calendar' || v.type === 'timeline') && v.date === p.id && p.type !== 'date') viewRepick(dbp.db, v) // 남은 날짜 속성이 있으면 그것으로(없으면 아래에서 새로 만든다)
    ensureViewDeps(dbp.db, v)
  }
}

/** i = 맨 위 순번 또는 묶음 안까지의 경로(filterAt) */
function filterValueControl(dbId, viewId, i, p, f) {
  if (NO_VALUE_OPS.has(f.op)) return null
  const setV = (val, e) => popCommitDt(e, () => { const v = viewOf(dbId, viewId), x = v && filterAt(v, i); if (x) x.value = val }) // e: 날짜 칸에 친 change(ui-datetime.js)
  const kind = opKind(p)
  if (kind === 'option' || kind === 'multi') return popSel([['', PERSON_TYPES.has(p.type) ? tt('— 사람 —') : tt('— 옵션 —')], ...(PERSON_TYPES.has(p.type) ? [[ME, tt('나') + (meId() ? ' (' + personName(meId()) + ')' : '')]] : []), ...(p.type === 'status' ? Object.entries(STATUS_GROUPS).map(([g, name]) => ['g:' + g, tt('그룹: {name}', { name })]) : []), ...propOpts(p).map((o) => [o.id, o.name || ' '])], f.value, setV)
  if (kind === 'date') {
    if (isRelDate(f.value)) return h('span', { class: 'row' }, h('span', { class: 'pill' }, DATE_REL[f.value][0]), popBtn('×', () => setV(''), 'x'))
    const d = h('input', { type: 'date', value: datePart(f.value) })
    d.addEventListener('change', (e) => { if (!d.value || DATE_RE.test(d.value)) setV(d.value, e) }) // 연도 칸은 여섯 자리까지 받는다
    // 상대 날짜(오늘 · 1주 전 …): 거를 때마다 오늘을 기준으로 푼다
    const rel = popSel([['', tt('상대…', null, 'date')], ...Object.entries(DATE_REL).map(([k, r]) => [k, r[0]])], '', (k) => { if (k) setV(k) })
    rel.classList.add('rel')
    rel.title = tt('오늘을 기준으로 거를 날짜')
    return h('span', { class: 'row' }, d, rel)
  }
  const t = h('input', { type: 'text', class: 'fv', value: String(f.value ?? ''), placeholder: tt('값'), inputmode: kind === 'number' ? 'decimal' : null })
  bindTextCommit(t, () => { const v = viewOf(dbId, viewId); return String(((v && filterAt(v, i)) || {}).value ?? '') }, (val) => {
    const v = viewOf(dbId, viewId), x = v && filterAt(v, i)
    if (x) x.value = kind === 'number' ? (parseNum(val) ?? '') : val
  })
  return t
}
function openFilterPop(dbId, viewId, anchor) {
  if (viewLockGuard(dbId, viewId)) return
  openPop(anchor, () => {
    const view = viewOf(dbId, viewId)
    if (!view) return null
    const box = h('div', { class: 'fpop' })
    if (!view.filters.length) box.append(h('div', { class: 'faint pad' }, tt('필터가 없습니다. 모든 행이 보입니다.')))
    box.append(filterListEl(dbId, viewId, []))
    if (view.filters.length) box.append(h('div', { class: 'acts' }, popBtn(tt('모든 필터 제거'), () => {
      popCommit(() => {
        const v = viewOf(dbId, viewId)
        v.filters = []
        delete v.filterOp
        DBUI.filterChips.delete(dbChipUiKey({ id: dbId }, v))
      })
    })))
    return box
  }, { cls: 'wide fwide' })
}
function openSortPop(dbId, viewId, anchor) {
  if (viewLockGuard(dbId, viewId)) return
  openPop(anchor, () => {
    const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
    if (!view) return null
    const box = h('div', { class: 'spop' })
    if (!view.sorts.length) box.append(h('div', { class: 'faint pad' }, tt('정렬이 없습니다. 직접 정한 순서대로 보입니다.')))
    view.sorts.forEach((s, i) => {
      box.append(h('div', { class: 'row' },
        popPropSel(dbp.db.props.filter((x) => x.type !== 'button' || x.id === s.prop).map((x) => [x.id, x.name, DB_TYPES[x.type].icon]), s.prop, (pid) => popCommit(() => { viewOf(dbId, viewId).sorts[i].prop = pid })),
        popSel([['asc', tt('오름차순')], ['desc', tt('내림차순')]], s.desc ? 'desc' : 'asc', (d) => popCommit(() => { viewOf(dbId, viewId).sorts[i].desc = d === 'desc' })),
        popBtn('×', () => popCommit(() => { viewOf(dbId, viewId).sorts.splice(i, 1) }), 'x')))
    })
    const nextProp = (d, v) => d.db.props.find((x) => x.type !== 'button' && !v.sorts.some((s) => s.prop === x.id)) // 버튼에는 값이 없다
    const unused = nextProp(dbp, view)
    if (unused) box.append(popBtn(tt('+ 정렬 추가'), () => popCommit(() => { const v = viewOf(dbId, viewId); const u = nextProp(dbPageOf(dbId), v); if (u) v.sorts.push({ prop: u.id, desc: false }) }), 'wide'))
    return box
  }, { cls: 'wide' })
}

/** 레이아웃 › 처음 불러오기(노션의 Load limit): 10 · 25 · 50 · 100. 고르지 않았으면 레이아웃의 기본값(db-core.js LOAD_DEFAULT)이 골라져 보인다 */
function loadLimitRow(dbId, viewId) {
  return h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('처음 불러오기')),
    popSel(LOAD_LIMITS.map((n) => [String(n), String(n)]), String(viewLoadLimit(viewOf(dbId, viewId))),
      (c) => { loadReset(dbId, viewId); popCommit(() => { const v = viewOf(dbId, viewId); if (v && LOAD_LIMITS.includes(Number(c))) v.limit = Number(c) }) }))
}
/** 보기 설정: 이름·레이아웃·그룹/날짜 기준·속성 표시·복제·삭제·CSV */
function openViewSettings(dbId, viewId, anchor, initialSection = '') {
  const edit = S.mode === 'edit' && !viewLocked(dbId, viewId), at = anchor.getBoundingClientRect()
  const inlineDb = !!(anchor.closest && anchor.closest('.db.inline')) // 페이지 안에 넣은 데이터베이스에서 열었다
  const origin = { getBoundingClientRect: () => at }
  const labels = { layout: tt('레이아웃'), visibility: tt('속성 표시'), properties: tt('속성 편집') }
  let section = edit ? initialSection : '', query = '' // query: 속성 목록(표시 · 편집)의 검색어. 체크할 때마다 다시 그려도 남는다
  const select = (next, focus) => {
    section = next
    query = ''
    pop.focus = focus
    pop.el.scrollTop = 0
    rebuildPop()
  }
  const toList = (id) => select(id, touchFirst() ? '.vsettings-back' : '.lay-q')
  /** 검색 칸 + 속성 줄들(rows: 맞는 속성들 → 줄). 칠 때는 줄만 다시 그린다 */
  const propList = (box, props, rows) => {
    const list = h('div', { class: 'vprops' })
    const paint = (q) => {
      const hit = props.filter((p) => layMatch(p, q))
      list.replaceChildren(...(hit.length ? rows(hit, q) : [h('div', { class: 'faint pad' }, tt('결과 없음'))]))
    }
    const input = laySearch((q) => { query = input.value; delete input.dataset.appUndo; paint(q) })
    input.dataset.appUndo = '1' // 체크 · 모두 숨기기 뒤에도 포커스는 이 칸이다: 치기 전의 Ctrl+Z는 문서를 되돌린다(events.js)
    input.value = query
    paint(query.trim().toLowerCase())
    box.append(input, list)
    return box
  }
  openPop(anchor, () => {
    const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
    if (!dbp || !view) return null
    const box = h('div', { class: 'vpop' })
    const entry = (id, icon, label, value, onclick, submenu = true) => h('button', {
      class: 'pb vsetting', type: 'button', dataset: { setting: id }, onclick
    }, h('span', { class: 'vsetting-icon' }, svgIcon(icon)), h('span', { class: 'vsetting-label' }, label),
    value === '' ? null : h('span', { class: 'vsetting-value' }, value),
    submenu ? h('span', { class: 'vsetting-chevron' }, svgIcon('chevron-right')) : null)
    const headerButton = (cls, label, icon, onclick) => h('button', { type: 'button', class: cls, title: label, 'aria-label': label, onclick }, svgIcon(icon))
    box.append(h('div', { class: 'vsettings-head' },
      section ? headerButton('vsettings-back', tt('이전'), 'arrow-left', () => select('', `[data-setting="${section}"]`)) : null,
      h('span', null, labels[section] || tt('보기 설정')),
      headerButton('vsettings-close', tt('닫기'), 'x', closePop)))
    if (edit && section === 'layout') {
      box.append(h('div', { class: 'layouts' }, Object.entries(VIEW_TYPES).filter(([t]) => t !== 'plugin').map(([t, d]) => h('button', { class: 'lay' + (t === view.type ? ' on' : ''), type: 'button', onmousedown: (e) => e.preventDefault(),
        onclick: () => popCommit(() => { const v = viewOf(dbId, viewId); if (v.name === VIEW_TYPES[v.type].label || v.name === viewTypeLabel(v)) v.name = d.label; v.type = t; delete v.plugin; delete v.kind; delete v.bind; ensureViewDeps(dbPageOf(dbId).db, v) }) }, h('span', null, uiIcon(d.icon)), d.label)),
        // 플러그인 보기(plugins-ui.js): 돌고 있는 플러그인이 views.define으로 등록한 것
        plgViewLayouts(view, (plugin, kind, label) => popCommit(() => { const v = viewOf(dbId, viewId); if (v.name === (VIEW_TYPES[v.type] || {}).label || v.name === viewTypeLabel(v)) v.name = label; v.type = 'plugin'; if (v.plugin !== plugin || v.kind !== kind) delete v.bind; v.plugin = plugin; v.kind = kind }))))
      if (view.type === 'gallery') {
        const fs = dbp.db.props.filter((p) => p.type === 'files')
        box.append(h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('미리보기')), popSel([['', tt('페이지 커버 · 내용')], ...fs.map((p) => [p.id, `📎 ${p.name}`]), ['none', tt('없음')]], view.cover || '',
          (c) => popCommit(() => { const v = viewOf(dbId, viewId); if (c) v.cover = c; else delete v.cover }))))
        box.append(h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('카드 크기')), popSel([['small', tt('작게')], ['', tt('보통')], ['large', tt('크게')]], view.card || '',
          (c) => popCommit(() => { const v = viewOf(dbId, viewId); if (c) v.card = c; else delete v.card }))))
      }
      if (view.type === 'feed') box.append(feedSettingsRow(dbId, viewId))
      if (view.type === 'calendar') {
        const ds = dbp.db.props.filter((p) => p.type === 'date')
        box.append(h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('날짜 기준')), popSel(ds.map((p) => [p.id, p.name]), view.date, (d) => popCommit(() => { viewOf(dbId, viewId).date = d }))))
      }
      if (inlineDb) {
        box.append(setToggle(tt('데이터베이스 제목 보이기'), view.showDbTitle !== false, (show) => popCommit(() => {
          const v = viewOf(dbId, viewId)
          if (show) delete v.showDbTitle; else v.showDbTitle = false
        })))
        if (LOAD_DEFAULT[view.type]) box.append(loadLimitRow(dbId, viewId))
      }
      box.append(openModeRow(dbId, viewId))
      viewSettingsExtra(box, dbId, viewId)
      return box
    }
    const props = orderedProps(dbp, view).filter((p) => p.type !== 'title' || view.type === 'list') // 목록에서는 제목도 자리를 옮긴다(숨길 수는 없다)
    if (edit && section === 'visibility') {
      // 노션처럼 보이는 속성과 숨긴 속성을 나누고, 머리마다 한 번에 바꾸는 단추를 둔다. 제목(목록 보기에만 나온다)은 숨길 수 없어 늘 표시된 쪽이다
      const isShown = (p) => p.type === 'title' || !view.hidden.includes(p.id)
      const visRow = (p, shown, q) => {
        const ck = h('input', { type: 'checkbox' })
        ck.checked = shown
        ck.disabled = p.type === 'title'
        ck.addEventListener('change', () => popCommit(() => { const v = viewOf(dbId, viewId); v.hidden = v.hidden.filter((x) => x !== p.id); if (!ck.checked) v.hidden.push(p.id) }))
        const row = h('label', { class: 'row ptog', dataset: { prop: p.id } }, ck, h('span', { class: 'pi' }, typeIcon(p.type)), p.name)
        return q ? row : propOrderRow(row, dbId, viewId, p.id, shown)
      }
      // 걸러 본 동안은 안 보이는 줄이 있어 순서를 바꾸지 않고, 모두 숨기기 · 모두 표시도 내지 않는다
      const part = (list, shown, q) => (list.length ? [
        h('div', { class: 'sec pvis-head' }, h('span', null, shown ? tt('표시된 속성') : tt('숨긴 속성')),
          !q && list.some((p) => p.type !== 'title') && h('button', { class: 'pvis-all', type: 'button', dataset: { all: shown ? 'hide' : 'show' }, onmousedown: (e) => e.preventDefault(),
            onclick: () => popCommit(() => { viewOf(dbId, viewId).hidden = shown ? dbPageOf(dbId).db.props.filter((p) => p.type !== 'title').map((p) => p.id) : [] }) },
          shown ? tt('모두 숨기기') : tt('모두 표시'))),
        ...list.map((p) => visRow(p, shown, q))] : [])
      return propList(box, props, (hit, q) => [...part(hit.filter(isShown), true, q), ...part(hit.filter((p) => !isShown(p)), false, q)])
    }
    if (edit && section === 'properties') {
      return propList(box, orderedProps(dbp, view), (hit) => hit.map((p) => entry(p.id, DB_TYPES[p.type].icon, p.name, '', () => openPropMenu(dbId, p.id, origin, viewId))))
    }
    if (edit) {
      const name = h('input', { type: 'text', class: 'vname', value: view.name, 'aria-label': tt('보기 이름') })
      bindTextCommit(name, () => (viewOf(dbId, viewId) || {}).name, (val) => { const v = viewOf(dbId, viewId); if (v) v.name = val.trim() || viewTypeLabel(v) })
      box.append(h('div', { class: 'vsettings-name' }, uiIcon(viewIcon(view)), name),
        entry('layout', 'layout-grid', labels.layout, viewTypeLabel(view), () => select('layout', '.vsettings-back')))
      if (view.type === 'plugin' && plgDeclAt(view, true)) box.append(entry('plgdata', 'database', tt('데이터 연결'), '', () => { closePop(); void plgOpenLink({ dbId, viewId }) }))
      if (props.length && !VIEW_SETTINGS[view.type]) {
        box.append(entry('visibility', 'eye', labels.visibility, String(props.filter((p) => !view.hidden.includes(p.id)).length),
          () => toList('visibility')))
      }
      box.append(entry('filter', 'list-filter', tt('필터'), view.filters.length || '', () => openFilterPop(dbId, viewId, origin)),
        entry('sort', 'arrow-left-right', tt('정렬'), view.sorts.map((s) => propById(dbp, s.prop)?.name).filter(Boolean).join(', '),
          () => openSortPop(dbId, viewId, origin)))
      if (GROUP_VIEWS.has(view.type)) {
        const gp = propById(dbp, view.group), sp = propById(dbp, view.subGroup)
        box.append(entry('group', 'rows-3', tt('그룹화'), gp ? gp.name + (sp ? ' › ' + sp.name : '') : '',
          () => openGroupPop(dbId, viewId, origin)))
      }
      box.append(h('div', { class: 'sec vsettings-section' }, tt('데이터 소스 설정')),
        ...(S.pageId !== dbId ? [entry('source', 'database', tt('데이터베이스'), dbp.title, () => { closePop(); go(dbId) }, false)] : []), // 기본 append는 null을 "null" 글자로 넣는다
        entry('properties', 'list', labels.properties, '', () => toList('properties')),
        entry('automation', 'zap', tt('자동화'), '', () => openAutomations(dbId, origin)),
        entry('pagelayout', 'layout-template', tt('페이지 레이아웃'), '', () => openRowLayout(dbId)))
      hierSettingsRows(box, dbId, viewId, at) // 하위 항목 · 종속성
    }
    const acts = h('div', { class: 'acts' })
    if (edit) {
      acts.append(popBtn(tt('⧉ 보기 복제'), () => { closePop(); const nv = { ...JSON.parse(JSON.stringify(view)), id: uid('v'), name: tt('{name} (사본)', { name: view.name }) }; const key = viewKey(dbId, viewId); dbCommit(() => { const l = viewList(dbId, viewId); l.splice(l.findIndex((v) => v.id === viewId) + 1, 0, nv) }); DBUI.view.set(key, nv.id); refreshDb(dbId) }))
      if (viewList(dbId, viewId).length > 1) acts.append(popBtn(tt('🗑 보기 삭제'), () => { closePop(); dbCommit(() => { const l = viewList(dbId, viewId), i = l.findIndex((v) => v.id === viewId); if (i >= 0 && l.length > 1) l.splice(i, 1) }) }, 'danger'))
    }
    acts.append(popBtn(tt('⤓ CSV로 내보내기'), () => { closePop(); exportCsv(dbId, viewId) }))
    if (edit) acts.append(popBtn(tt('⤒ CSV 가져오기 (행 추가)'), () => { closePop(); pickFile('.csv,.tsv,text/csv,text/plain', (text) => importCsv(dbId, text)) }))
    if (edit) acts.append(popBtn(tt('⇄ CSV 합치기 (열 연결 · 갱신)'), () => { closePop(); pickFile('.csv,.tsv,text/csv,text/plain', (text) => mergeCsv(dbId, text)) }))
    if (!edit && S.pageId !== dbId) acts.append(popBtn(tt('↗ 전체 페이지로 열기'), () => { closePop(); go(dbId) }))
    box.append(acts)
    if (S.mode === 'edit') box.append(entry('lock', 'lock', dbp.locked ? tt('데이터베이스 잠금 해제') : tt('데이터베이스 잠금'), '',
      () => { closePop(); setPageLook(dbId, 'locked', !dbp.locked) }, false))
    return box
  }, { cls: 'view-settings' })
}
function openAddView(dbId, anchor) {
  const lk = lkOf(anchor)
  if (viewLockGuard(dbId, lk ? ((linkedBlock(lk) || { views: [] }).views[0] || {}).id : '')) return
  const add = (t, extra) => {
    const nv = Object.assign(makeView(t, dbPageOf(dbId).db.props), extra)
    dbCommit(() => { const d = dbPageOf(dbId), b = lk ? linkedBlock(lk) : null; ensureViewDeps(d.db, nv); if (b && b.db !== d.id) nv.db = d.id; dbViews(d, lk).push(nv) }) // 원본이 여러 개인 링크된 보기: 지금 탭의 원본으로
    DBUI.view.set(lk || dbId, nv.id)
    refreshDb(dbId)
  }
  openMenu(anchor.getBoundingClientRect(), [{ section: tt('보기 추가') },
    ...Object.entries(VIEW_TYPES).filter(([t]) => t !== 'plugin').map(([t, d]) => ({ label: d.label, icon: d.icon, action: () => add(t) })),
    ...plgAddViewItems((plugin, kind, name) => add('plugin', { plugin, kind, name }))], { keyboard: true }) // 플러그인 보기는 하나하나 이름으로(plugins-ui.js)
}

