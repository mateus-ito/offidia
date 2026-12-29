// ---- 필터·정렬 ----------------------------------------------------------------
// [연산 id(저장 값), 화면 이름]. 화면 이름은 필터 맥락('filter::')으로 옮긴다.
const FILTER_OPS = {
  text: [['contains', tt('포함', null, 'filter')], ['not_contains', tt('포함하지 않음', null, 'filter')], ['is', tt('같음', null, 'filter')], ['is_not', tt('같지 않음', null, 'filter')], ['starts', tt('시작', null, 'filter')], ['empty', tt('비어 있음', null, 'filter')], ['not_empty', tt('비어 있지 않음', null, 'filter')]],
  number: [['eq', '='], ['ne', '≠'], ['gt', '>'], ['lt', '<'], ['ge', '≥'], ['le', '≤'], ['empty', tt('비어 있음', null, 'filter')], ['not_empty', tt('비어 있지 않음', null, 'filter')]],
  option: [['is', tt('같음', null, 'filter')], ['is_not', tt('같지 않음', null, 'filter')], ['empty', tt('비어 있음', null, 'filter')], ['not_empty', tt('비어 있지 않음', null, 'filter')]],
  multi: [['has', tt('포함', null, 'filter')], ['has_not', tt('포함하지 않음', null, 'filter')], ['empty', tt('비어 있음', null, 'filter')], ['not_empty', tt('비어 있지 않음', null, 'filter')]],
  date: [['is', tt('같음', null, 'filter')], ['before', tt('이전', null, 'filter')], ['after', tt('이후', null, 'filter')], ['on_before', tt('같거나 이전', null, 'filter')], ['on_after', tt('같거나 이후', null, 'filter')], ['empty', tt('비어 있음', null, 'filter')], ['not_empty', tt('비어 있지 않음', null, 'filter')]],
  checkbox: [['checked', tt('체크됨', null, 'filter')], ['unchecked', tt('체크 안 됨', null, 'filter')]],
}
const NO_VALUE_OPS = new Set(['empty', 'not_empty', 'checked', 'unchecked'])
// 날짜 필터의 상대 날짜(저장 값 = 노션 API와 같은 이름): [화면 이름, 옮길 양, 단위(d 일 · m 달)]. 거를 때마다 오늘을 기준으로 푼다
const DATE_REL = { today: [tt('오늘'), 0, 'd'], yesterday: [tt('어제'), -1, 'd'], tomorrow: [tt('내일'), 1, 'd'],
  one_week_ago: [tt('1주 전'), -7, 'd'], one_week_from_now: [tt('1주 후'), 7, 'd'], one_month_ago: [tt('1개월 전'), -1, 'm'],
  one_month_from_now: [tt('1개월 후'), 1, 'm'], one_year_ago: [tt('1년 전'), -12, 'm'], one_year_from_now: [tt('1년 후'), 12, 'm'] }
const isRelDate = (v) => typeof v === 'string' && Object.hasOwn(DATE_REL, v)
function relDateYmd(v) {
  const [, n, unit] = DATE_REL[v], d = new Date()
  if (unit === 'm') { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())) }
  else d.setDate(d.getDate() + n)
  return ymd(d)
}
/** 날짜 필터 값 → 비교할 날짜(YYYY-MM-DD). 상대 날짜는 오늘 기준 */
const filterDate = (v) => (isRelDate(v) ? relDateYmd(v) : datePart(v))
/** 날짜 필터 값의 화면 글자 */
const filterDateText = (v) => (isRelDate(v) ? DATE_REL[v][0] : fmtDate(v))
/** 필터 연산의 종류. 속성(권장 — 수식·롤업의 결과 유형을 푼다)이나 유형 이름을 받는다. */
function opKind(type) {
  if (isObj(type)) type = effType(type)
  return { number: 'number', select: 'option', status: 'option', multi_select: 'multi', person: 'multi', created_by: 'multi', last_edited_by: 'multi', date: 'date', created_time: 'date', last_edited_time: 'date', checkbox: 'checkbox' }[type] || 'text'
}
// 날짜 조건이 기간의 어느 쪽을 보는가(조건의 part): 'start' 시작일 · 'end' 종료일(끝이 없으면 시작일) — 노션과 같다.
// part가 없으면 기간 전체로 본다(같음 = 그 날이 기간 안, 이전 = 시작일, 이후 = 종료일). part가 생기기 전 문서의 조건이 이렇다.
const DATE_PARTS = [['start', tt('시작일')], ['end', tt('종료일')], ['', tt('기간 전체')]]
const datePartOf = (f) => (f.part === 'start' || f.part === 'end' ? { part: f.part } : null)
/** 시작 · 종료를 고를 수 있는 조건인가: 기간을 담는 날짜(만든 · 고친 시각은 하루뿐)이고 값을 견주는 연산 */
const hasDatePart = (p, op) => effType(p) === 'date' && !NO_VALUE_OPS.has(op)
/** 조건 글에 붙일 속성 이름: 종료일을 보는 조건만 밝힌다 */
const filterPropText = (p, f) => p.name + (f.part === 'end' && hasDatePart(p, f.op) ? ` (${tt('종료일')})` : '')
/** 이 속성으로 거르는 새 조건 */
const newFilterCond = (p) => ({ prop: p.id, op: FILTER_OPS[opKind(p)][0][0], value: '', ...(effType(p) === 'date' ? { part: 'start' } : null) })
const opLabel = (type, op) => (FILTER_OPS[opKind(type)].find(([k]) => k === op) || [op, op])[1]
function matchFilter(row, p, f) {
  const kind = opKind(p), v = propVal(row, p)
  const isEmpty = v == null || v === '' || (Array.isArray(v) && !v.length) || (kind === 'checkbox' && !v)
  if (f.op === 'empty') return isEmpty
  if (f.op === 'not_empty') return !isEmpty
  switch (kind) {
    case 'checkbox': return f.op === 'unchecked' ? !v : !!v
    case 'number': {
      if (f.value === '' || f.value == null) return true
      const a = Number(v), b = Number(f.value)
      if (isEmpty || !Number.isFinite(a)) return false
      return { eq: a === b, ne: a !== b, gt: a > b, lt: a < b, ge: a >= b, le: a <= b }[f.op] ?? true
    }
    case 'option': {
      if (!f.value) return true
      const g = str(f.value).startsWith('g:') // 상태 그룹으로 거르기: 'g:todo' | 'g:doing' | 'g:done'
      const same = g ? !!optOf(p, v) && statusGroup(optOf(p, v)) === f.value.slice(2) : v === f.value
      return f.op === 'is_not' ? !same : same
    }
    case 'multi': { if (!f.value) return true; const want = filterPersonVal(p, f.value), has = !!want && Array.isArray(v) && v.includes(want); return f.op === 'has_not' ? !has : has } // 사람의 'me' = 이 브라우저의 나(people-me.js)
    case 'date': {
      const b = filterDate(f.value)
      if (!b) return true
      let a = datePart(v), z = dateEndPart(v) // 기간이면 시작 a ~ 끝 z
      if (f.part === 'start') z = a
      else if (f.part === 'end') a = z
      if (!a) return false
      return { is: a <= b && b <= z, before: a < b, after: z > b, on_before: a <= b, on_after: z >= b }[f.op] ?? true
    }
    default: {
      const b = String(f.value ?? '').toLowerCase()
      if (!b) return true
      const a = valText(row, p).toLowerCase()
      return { contains: a.includes(b), not_contains: !a.includes(b), is: a === b, is_not: a !== b, starts: a.startsWith(b) }[f.op] ?? true
    }
  }
}
function sortKey(row, p) {
  const v = propVal(row, p)
  switch (effType(p)) {
    case 'number': case 'unique_id': { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) ? null : n }
    case 'select': { const i = (p.options || []).findIndex((o) => o.id === v); return i < 0 ? null : i }
    case 'status': { const i = (p.options || []).findIndex((o) => o.id === v); return i < 0 ? null : Object.keys(STATUS_GROUPS).indexOf(statusGroup(p.options[i])) * 10000 + i }
    case 'checkbox': return v ? 1 : 0
    case 'date': case 'created_time': case 'last_edited_time': return v ? str(v) : null
    default: { const t = valText(row, p); return t || null }
  }
}
function cmpKeys(a, b, desc) {
  if (a === null && b === null) return 0
  if (a === null) return 1 // 빈 값은 방향과 상관없이 맨 뒤
  if (b === null) return -1
  const c = typeof a === 'number' && typeof b === 'number' ? a - b : cmpText(a, b)
  return desc ? -c : c
}
function viewRows(dbp, view, query = '') {
  const props = new Map(dbp.db.props.map((p) => [p.id, p]))
  let rows = dbRows(dbp)
  rows = filterRows(rows, view, props)
  const q = query.trim().toLowerCase()
  if (q) rows = rows.filter((r) => dbp.db.props.some((p) => valText(r, p).toLowerCase().includes(q)))
  if (view.sorts.length) {
    rows = rows.map((r, i) => [r, i]).sort((x, y) => {
      for (const s of view.sorts) { const p = props.get(s.prop); if (!p) continue; const c = cmpKeys(sortKey(x[0], p), sortKey(y[0], p), s.desc); if (c) return c }
      return x[1] - y[1]
    }).map((x) => x[0])
  }
  return subViewRows(dbp, view, rows)
}
const visibleProps = (dbp, view) => orderedProps(dbp, view).filter((p) => p.type === 'title' || !view.hidden.includes(p.id))

// ---- 필터 묶음 (그리고/또는) ------------------------------------------------------
// view.filters = [노드…]. 노드 = 조건 { prop, op, value, part?: 날짜의 'start'|'end' } | 묶음 { group: 'and'|'or', items: [노드…] }.
// 맨 위 줄을 잇는 말은 view.filterOp('or'일 때만 저장). 1.3.0의 평면 배열은 "조건만 있는 그리고"로 그대로 읽힌다.
const FILTER_DEPTH = 3 // 맨 위를 포함한 묶음 단계 수
const isFilterGroup = (n) => isObj(n) && Array.isArray(n.items)
function normFilterNodes(list, ids, depth = 1) {
  const out = []
  for (const f of Array.isArray(list) ? list : []) {
    if (!isObj(f)) continue
    if (Array.isArray(f.items)) { if (depth < FILTER_DEPTH) out.push({ group: f.group === 'or' ? 'or' : 'and', items: normFilterNodes(f.items, ids, depth + 1) }) }
    else if (ids.has(f.prop)) out.push({ prop: f.prop, op: str(f.op) || 'contains', value: typeof f.value === 'string' || typeof f.value === 'number' ? f.value : '', ...datePartOf(f) })
  }
  return out
}
/** 값을 아직 안 넣은 조건은 없는 것으로 친다("또는" 묶음에서 전부 통과시키지 않게) */
const filterActive = (f) => NO_VALUE_OPS.has(f.op) || (f.value !== '' && f.value != null)
/** 노드가 행에 맞는가. 없는 것으로 치는 조건·빈 묶음은 null */
function matchFilterNode(row, n, props) {
  if (isFilterGroup(n)) return matchFilterList(row, n.items, n.group, props)
  const p = props.get(n.prop)
  return p && filterActive(n) ? !!matchFilter(row, p, n) : null
}
function matchFilterList(row, items, op, props) {
  let seen = false
  for (const n of items) {
    const r = matchFilterNode(row, n, props)
    if (r === null) continue
    seen = true
    if (op === 'or' ? r : !r) return op === 'or'
  }
  return seen ? op !== 'or' : null
}
const filterRows = (rows, view, props) => rows.filter((r) => matchFilterList(r, view.filters, view.filterOp, props) !== false)
/** 반드시 만족해야 하는 조건들(맨 위부터 "그리고"로만 이어진 것). 새 행의 값 자동 채우기에 쓴다. */
function filterAndConds(view) {
  const out = []
  const walk = (items, op) => { if (op === 'or' && items.length > 1) return; for (const n of items) { if (isFilterGroup(n)) walk(n.items, n.group); else out.push(n) } }
  walk(view.filters, view.filterOp)
  return out
}
/** path = 맨 위에서부터의 순번들. filterList는 그 묶음의 items(빈 path = 맨 위), filterAt은 그 노드 */
const filterList = (view, path) => path.reduce((list, i) => (list && isFilterGroup(list[i]) ? list[i].items : null), view.filters)
function filterAt(view, path) {
  if (typeof path === 'number') return view.filters[path]
  const list = filterList(view, path.slice(0, -1))
  return list ? list[path[path.length - 1]] : undefined
}
/** keep(조건)이 거짓인 조건을 뺀다. 그래서 비게 된 묶음도 뺀다(원래 빈 묶음은 둔다). */
const filterPrune = (items, keep) => items.filter((n) => { if (!isFilterGroup(n)) return keep(n); const had = n.items.length; n.items = filterPrune(n.items, keep); return !had || n.items.length > 0 })
function filterNodeText(dbp, n) {
  if (isFilterGroup(n)) {
    const parts = n.items.map((x) => filterNodeText(dbp, x)).filter(Boolean)
    return parts.length ? `(${parts.join(' ' + (n.group === 'or' ? tt('또는', null, 'filterJoin') : tt('그리고', null, 'filterJoin')) + ' ')})` : ''
  }
  const p = propById(dbp, n.prop)
  if (!p || !filterActive(n)) return ''
  let val = ''
  if (!NO_VALUE_OPS.has(n.op)) {
    if (OPTION_TYPES.has(p.type) || PERSON_TYPES.has(p.type)) val = (optOf(p, n.value) || {}).name || ''
    else if (opKind(p) === 'date') val = filterDateText(n.value)
    else val = String(n.value ?? '')
  }
  return `${filterPropText(p, n)}: ${opLabel(p, n.op)}${val ? ' ' + val : ''}`
}
/** 중첩 및 OR 필터는 전체 표현식을 한 칩으로 연다. */
function filterGroupChips(dbp, view, edit, box) {
  const title = filterNodeText(dbp, { group: view.filterOp === 'or' ? 'or' : 'and', items: view.filters })
  box.append(h('button', { class: 'db-chip grp', type: 'button', disabled: !edit, title,
    onclick: (e) => openFilterPop(dbp.id, view.id, e.currentTarget) },
  svgIcon('list-filter'), tt('규칙 {n}개', { n: view.filters.length }), svgIcon('chevron-down')))
}
/** 필터 편집기의 한 단계(재귀). path = 이 묶음의 위치 */
function filterListEl(dbId, viewId, path) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId), V = () => viewOf(dbId, viewId)
  const items = filterList(view, path) || []
  const op = path.length ? filterAt(view, path).group : view.filterOp === 'or' ? 'or' : 'and'
  const setOp = (o) => popCommit(() => { const v = V(); if (path.length) filterAt(v, path).group = o; else if (o === 'or') v.filterOp = 'or'; else delete v.filterOp })
  const canNest = path.length < FILTER_DEPTH - 1
  const tip = (b, t) => { b.title = t; return b }
  const el = h('div', { class: 'flist' })
  items.forEach((n, i) => {
    const at = [...path, i]
    const lead = h('span', { class: 'fj' }, i === 0 ? tt('조건', null, 'filter') : i === 1 ? popSel([['and', tt('그리고')], ['or', tt('또는')]], op, setOp) : op === 'or' ? tt('또는') : tt('그리고'))
    const del = tip(popBtn('×', () => popCommit(() => { filterList(V(), path).splice(i, 1) }), 'x'), tt('삭제'))
    if (isFilterGroup(n)) {
      el.append(h('div', { class: 'fnode' }, lead, h('div', { class: 'fgrp' }, filterListEl(dbId, viewId, at)),
        tip(popBtn(tt('풀기'), () => popCommit(() => { const list = filterList(V(), path); list.splice(i, 1, ...list[i].items) }), 'x'), tt('묶음을 풀어 조건들로 바꾸기')), del))
      return
    }
    const p = propById(dbp, n.prop)
    if (!p) { el.append(h('div', { class: 'fnode' }, lead, h('div', { class: 'fcond faint' }, tt('(없는 속성)')), del)); return }
    const propSel = popPropSel(dbp.db.props.map((x) => [x.id, x.name, DB_TYPES[x.type].icon]), n.prop, (pid) => popCommit(() => {
      filterList(V(), path)[i] = newFilterCond(propById(dbPageOf(dbId), pid))
    }))
    const opSel = popSel(FILTER_OPS[opKind(p)], n.op, (o) => popCommit(() => { filterAt(V(), at).op = o }))
    const partSel = hasDatePart(p, n.op) && popSel(DATE_PARTS, n.part || '', (k) => popCommit(() => { const x = filterAt(V(), at); if (k) x.part = k; else delete x.part }))
    if (partSel) { partSel.classList.add('fpart'); partSel.title = tt('기간의 어느 날짜로 거를지') }
    el.append(h('div', { class: 'fnode' }, lead, h('div', { class: 'fcond' }, propSel, partSel, opSel, filterValueControl(dbId, viewId, at, p, n)),
      canNest && tip(popBtn('⊞', () => popCommit(() => { const list = filterList(V(), path); list[i] = { group: op === 'or' ? 'and' : 'or', items: [list[i]] } }), 'x'), tt('필터 그룹으로 바꾸기')), del))
  })
  const fresh = () => ({ prop: 'title', op: 'contains', value: '' })
  el.append(h('div', { class: 'fadd' },
    popBtn(tt('+ 필터 추가'), () => popCommit(() => { filterList(V(), path).push(fresh()) }), 'wide'),
    canNest && popBtn(tt('+ 필터 그룹 추가'), () => popCommit(() => { filterList(V(), path).push({ group: op === 'or' ? 'and' : 'or', items: [fresh()] }) }), 'wide')))
  return el
}

