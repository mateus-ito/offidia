// ---- AI 에이전트: 데이터베이스 도구 (만들기 · 속성 · 행 · 보기) -------------------------------------
// ai-agent.js의 도구 목록에 더한다(aiAddTools). DB 모듈(DB_TYPES · VIEW_TYPES …) 뒤에 읽힌다.
// · 바꾸기는 앱의 편집 함수를 그대로 쓴다: 값 setPropVal · setRelation, 속성 renameProp · convertProp · deleteProp · pairRelation ·
//   assignUniqueIds, 보기 makeView · ensureViewDeps, 행 insertRowPage · trashRows. 그래서 양방향 관계 · ID 번호 · 자동화 · 하위 항목이
//   사용자가 화면에서 바꾼 것과 같게 맞춰진다.
// · 모델이 쓰는 모양: 속성은 이름(또는 id), 선택 · 상태 값은 옵션 이름, 다중 선택은 이름 배열, 관계형은 대상 행 id나 제목 배열,
//   날짜는 'YYYY-MM-DD' · 'YYYY-MM-DDTHH:mm' · '시작/끝', 체크박스는 true/false, 파일은 링크 배열.
// · 잠긴 데이터베이스는 앱과 같이 행(값)은 바꿀 수 있고 속성 · 보기 구조는 바꾸지 않는다. 잠긴 행 페이지는 바꾸지 않는다.
// · prep은 문서를 바꾸지 않는다(새 DB는 초안 객체로 만들어 두고 apply에서 문서에 넣는다. 새 선택 옵션도 apply에서 만든다).
const AI_DB_PROP_TYPES = Object.keys(DB_TYPES).filter((t) => t !== 'title')
const AI_VIEW_TYPES = Object.keys(VIEW_TYPES)
const AI_DB_ROW_MAX = 200 // 한 번에 더하거나 고치는 행 수

// ---- 찾기 · 읽기 ----
function aiDb(id, { structure = false } = {}) {
  const p = aiLivePage(id)
  if (!p.db) throw aiErr(`Page "${titleOf(p)}" is not a database.` + (isRowPage(p) ? ` It is a row of database ${p.parent}.` : ''))
  if (p.tpl) throw aiErr('This is a template, not a database.')
  if (structure && dbLocked(p.id)) throw aiErr(`Database "${titleOf(p)}" is locked: its rows can change but not its properties or views. Ask the user to unlock it.`)
  return p
}
/** 속성: id, 이름, 대소문자를 무시한 이름 순으로 찾는다 */
function aiFindProp(props, key) {
  const k = str(key).trim()
  return props.find((x) => x.id === k) || props.find((x) => x.name === k) || props.find((x) => x.name.toLowerCase() === k.toLowerCase()) || null
}
function aiProp(dbp, key) {
  const p = aiFindProp(dbp.db.props, key)
  if (!p) throw aiErr(`Database "${titleOf(dbp)}" has no property ${JSON.stringify(str(key))}. Its properties: ${dbp.db.props.map((x) => x.name).join(', ')}.`)
  return p
}
const aiOptNames = (p) => propOpts(p).map((o) => o.name).join(', ') || '(none)'
function aiPropInfo(p, dbp) {
  const o = { id: p.id, name: p.name, type: p.type }
  if (p.desc) o.description = p.desc
  if (p.options) o.options = p.options.map((x) => (p.type === 'status' ? { name: x.name, group: statusGroup(x) } : x.name))
  if (p.type === 'person') o.people = peopleOf().slice(0, 100).map((x) => x.name) // 고를 수 있는 사람(문서의 구성원)
  if (p.format && p.format !== 'number') o.number_format = p.format
  if (p.type === 'formula') o.expression = p.expr
  if (p.type === 'relation') { const t = dbPageOf(p.db); o.relation_database_id = p.db; if (t) o.relation_database = t.title || ''; o.two_way = !!pairOf(p) }
  if (p.type === 'rollup') {
    const rel = dbp && propById(dbp, p.rel), t = rel && dbPageOf(rel.db), tp = t && propById(t, p.target)
    o.rollup_relation = rel ? rel.name : p.rel; o.rollup_property = tp ? tp.name : p.target; o.rollup_calc = p.calc
  }
  if (p.type === 'unique_id' && p.prefix) o.prefix = p.prefix
  if (p.type === 'button' && dbp) {
    o.button_label = p.label || ''
    o.button_action = aiButtonInfo(dbp, p)
  }
  if (READONLY_TYPES.has(p.type) || p.type === 'button') o.read_only = true
  return o
}
/** 행 값 → 모델이 읽을 값(비었으면 undefined) */
function aiRowValue(row, p) {
  if (p.type === 'button' || isEmptyVal(row, p)) return undefined
  const v = propVal(row, p)
  switch (p.type) {
    case 'number': return typeof v === 'number' ? v : parseNumPlain(v)
    case 'checkbox': return !!v
    case 'select': case 'status': return (optOf(p, v) || {}).name
    case 'multi_select': return (Array.isArray(v) ? v : []).map((id) => (optOf(p, id) || {}).name).filter(Boolean)
    case 'person': case 'created_by': case 'last_edited_by': return valItems(row, p)
    case 'date': return dateValIso(row, p, v) // 단위 날짜는 2027-W33 · 2027-06 · 2027-Q3 · 2026(db-date-units.js)
    case 'relation': return relRows(row, p).filter(Boolean).map((r) => ({ id: r.id, title: r.title || '' }))
    case 'files': return v.map((f) => (f.src.startsWith('asset:') ? { name: f.name } : { name: f.name, url: f.src }))
    case 'created_time': case 'last_edited_time': return str(v)
    case 'title': case 'text': case 'url': case 'email': case 'phone': return str(v)
    default: return valText(row, p) // 수식 · 롤업 · ID: 보이는 글자
  }
}
function aiRowInfo(dbp, row) {
  const values = {}
  if (dbp) for (const p of dbp.db.props) { if (p.type === 'title') continue; const v = aiRowValue(row, p); if (v !== undefined && v !== '') values[p.name] = v }
  return { id: row.id, title: row.title || '', values }
}
function aiFilterInfo(dbp, list) {
  return list.map((n) => {
    if (isFilterGroup(n)) return { group: n.group, filters: aiFilterInfo(dbp, n.items) }
    const p = propById(dbp, n.prop)
    let value = n.value
    if (p && OPTION_TYPES.has(p.type) && value) value = str(value).startsWith('g:') ? str(value).slice(2) : (optOf(p, value) || {}).name || value
    return { property: p ? p.name : n.prop, operator: n.op, ...datePartOf(n), ...(value !== '' && value != null ? { value } : null) }
  })
}
// 보기의 세부 설정(앱이 저장하는 모양 그대로): 열 너비 · 열 순서 · 계산 · 그룹 방식 · 하위 그룹 · 페이지 열기 방식 · 카드 · 차트 · 폼 · 타임라인 · 불러오기 제한 …
// 속성은 모델과 이름으로 주고받는다(aiMapViewProps가 이름 ↔ id를 바꾼다)
const AI_VIEW_SETTINGS = ['widths', 'order', 'calc', 'colCalc', 'groupCfg', 'subGroup', 'subGroupCfg', 'open', 'card', 'cover', 'feed', 'chart', 'form', 'timeline', 'sub', 'limit']
function aiMapViewProps(st, f) {
  const o = cloneJson(st)
  const keys = (x) => (isObj(x) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [f(k), v])) : x)
  if (isObj(o.widths)) o.widths = keys(o.widths)
  if (Array.isArray(o.order)) o.order = o.order.map(f)
  if (isObj(o.calc)) o.calc = keys(o.calc)
  if (isObj(o.colCalc) && o.colCalc.prop) o.colCalc.prop = f(o.colCalc.prop)
  if (typeof o.subGroup === 'string' && o.subGroup) o.subGroup = f(o.subGroup)
  if (typeof o.cover === 'string' && o.cover && o.cover !== 'none') o.cover = f(o.cover)
  if (isObj(o.chart)) { for (const k of ['x', 'group']) if (o.chart[k]) o.chart[k] = f(o.chart[k]); if (o.chart.y && o.chart.y !== 'count') o.chart.y = f(o.chart.y) }
  if (isObj(o.form) && Array.isArray(o.form.fields)) o.form.fields = o.form.fields.map((q) => { if (!isObj(q)) return q; const { property, ...rest } = q; return { ...rest, prop: f(q.prop || property) } })
  if (isObj(o.timeline)) { if (o.timeline.end) o.timeline.end = f(o.timeline.end); if (Array.isArray(o.timeline.cols)) o.timeline.cols = o.timeline.cols.map(f) }
  return o
}
function aiViewSettingsInfo(dbp, v) {
  const st = {}
  for (const k of AI_VIEW_SETTINGS) if (v[k] != null && !(Array.isArray(v[k]) && !v[k].length) && !(isObj(v[k]) && !Object.keys(v[k]).length)) st[k] = v[k]
  if (!Object.keys(st).length) return null
  const out = aiMapViewProps(st, (id) => (propById(dbp, id) || {}).name || id)
  if (out.form && Array.isArray(out.form.fields)) out.form.fields = out.form.fields.map((q) => { const { prop, ...rest } = q; return { property: prop, ...rest } })
  return out
}
function aiAutoInfo(dbp) {
  const name = (id) => (propById(dbp, id) || {}).name || id
  const val = (id, v) => { const p = propById(dbp, id); if (!p || !OPTION_TYPES.has(p.type)) return v; return Array.isArray(v) ? v.map((x) => (optOf(p, x) || {}).name || x) : (optOf(p, v) || {}).name || v }
  return (dbp.db.automations || []).map((a) => ({ id: a.id, name: a.name || '', enabled: !a.off,
    trigger: a.trigger.type === 'edit' ? { type: 'edit', property: name(a.trigger.prop), ...(a.trigger.to !== undefined ? { to: val(a.trigger.prop, a.trigger.to) } : null) } : { type: 'add' },
    actions: a.actions.map((x) => ({ property: name(x.prop), ...(x.clear ? { clear: true } : x.now ? { now: true } : { value: val(x.prop, x.value) }) })) }))
}
function aiViewInfo(dbp, v) {
  const name = (id) => (propById(dbp, id) || {}).name || id
  const o = { id: v.id, name: v.name, type: v.type }
  if (v.type === 'plugin') Object.assign(o, { plugin: v.plugin, kind: v.kind, ...(v.bind ? { bind: v.bind } : null) }) // 커스텀 보기
  if (v.filters.length) { o.filters = aiFilterInfo(dbp, v.filters); if (v.filterOp === 'or') o.filter_operator = 'or' }
  if (v.sorts.length) o.sorts = v.sorts.map((s) => ({ property: name(s.prop), direction: s.desc ? 'desc' : 'asc' }))
  if (v.group) o.group_by = name(v.group)
  if (v.date) o.date_property = name(v.date)
  if (v.hidden.length) o.hidden_properties = v.hidden.map(name)
  const st = aiViewSettingsInfo(dbp, v)
  if (st) o.settings = st
  return o
}
/** 행 템플릿 · 자동화 · 하위 항목 · 종속성 */
function aiDbExtrasInfo(dbp) {
  const o = {}, tpls = dbTemplates(dbp), sub = subCfg(dbp), dep = depCfg(dbp)
  if (tpls.length) o.row_templates = tpls.map((t) => ({ id: t.id, title: t.title || '', ...(dbp.db.defaultTemplate === t.id ? { default: true } : null) }))
  const au = aiAutoInfo(dbp)
  if (au.length) o.automations = au
  if (sub) o.subitems = { parent_property: sub.pp.name, children_property: sub.cp.name }
  if (dep) o.dependencies = { blocked_by_property: dep.bp.name, blocking_property: dep.sp.name, shift: dep.shift, weekends: dep.weekends, ...(dbp.db.deps.date ? { date_property: (propById(dbp, dbp.db.deps.date) || {}).name } : null) }
  return o
}
/** read_page가 데이터베이스에 돌려주는 것: 속성 · 보기 · 행(문서 순서, 넘치면 next_offset) */
function aiDbInfo(dbp, offset) {
  const rows = dbRows(dbp), from = Math.max(0, Math.floor(Number(offset)) || 0), out = []
  let used = 0, i = from
  for (; i < rows.length; i++) {
    const r = aiRowInfo(dbp, rows[i]), n = JSON.stringify(r).length
    if (out.length && used + n > AI_READ_CHARS) break
    used += n
    out.push(r)
  }
  return {
    note: 'This is a database: its rows are child pages (read_page on a row id shows its body). Change it with the database tools.',
    ...(dbLocked(dbp.id) ? { locked: true } : null),
    properties: dbp.db.props.map((p) => aiPropInfo(p, dbp)), views: dbp.db.views.map((v) => aiViewInfo(dbp, v)),
    ...aiDbExtrasInfo(dbp),
    row_count: rows.length, rows: out, ...(i < rows.length ? { next_offset: i } : null),
  }
}

// ---- 값 ----
/** 모델이 준 값 → 속성 값. dry면 확인만 하고 문서를 바꾸지 않는다(새 선택 옵션을 만들지 않는다). 빈 값은 지우기(null) */
function aiValue(p, v, ctx, dry) {
  if (p.type === 'button' || READONLY_TYPES.has(p.type)) throw aiErr(`"${p.name}" is a ${p.type} property; its value is computed and cannot be set.`)
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return p.type === 'checkbox' ? false : null
  const bad = (want) => aiErr(`"${p.name}" (${p.type}) needs ${want}; got ${aiClip(JSON.stringify(v), 80)}.`)
  const one = (x) => (typeof x === 'string' || typeof x === 'number' ? String(x).trim() : isObj(x) && typeof x.name === 'string' ? x.name.trim() : '')
  switch (p.type) {
    case 'title': if (typeof v !== 'string' && typeof v !== 'number') throw bad('a string'); return String(v).replace(/\s*\n\s*/g, ' ').slice(0, 2000)
    case 'text': case 'url': case 'email': case 'phone': if (typeof v !== 'string' && typeof v !== 'number') throw bad('a string'); return String(v).slice(0, 20000)
    case 'number': { const n = typeof v === 'number' ? v : typeof v === 'string' ? parseNumPlain(v) : null; if (n == null || !Number.isFinite(n)) throw bad('a number'); return n }
    case 'checkbox':
      if (typeof v === 'boolean') return v
      if (typeof v === 'string' || typeof v === 'number') return /^(yes|true|y|✓|✔|o|예|1|checked|on)$/i.test(String(v).trim())
      throw bad('true or false')
    case 'date': {
      if (typeof v === 'string' && parseDateUnit(v)) return v.trim() // 단위 날짜: setPropVal · dateValInto가 기간 + 단위로 적는다
      const r = typeof v === 'string' ? parseDateRangeLoose(v) : isObj(v) || Array.isArray(v) ? normDateVal(v) : ''
      if (!r) throw bad('a date like "2026-12-12", "2026-12-12T09:30" or "2026-12-01/2026-12-05", or an inexact date "2027-W33" (ISO week), "2027-06" (month), "2027-Q3" (quarter), "2026" (year)')
      return r
    }
    case 'select': case 'status': {
      const n = one(v)
      if (!n) throw bad('an option name')
      if (p.type === 'status' && !optionByName(p, n, false)) throw aiErr(`"${n}" is not a status of "${p.name}" (statuses: ${aiOptNames(p)}). Add it with update_database_properties first.`)
      return dry ? n : optionByName(p, n, true).id
    }
    case 'multi_select': {
      const list = Array.isArray(v) ? v.map(one) : typeof v === 'string' ? v.split(/\s*,\s*/) : null
      if (!list || list.some((x) => !x)) throw bad('a list of option names')
      return dry ? list : [...new Set(list)].map((n) => optionByName(p, n, true).id)
    }
    case 'person': { // 구성원 이름(없는 이름은 구성원을 더한다)
      const list = Array.isArray(v) ? v.map(one) : typeof v === 'string' ? v.split(/\s*,\s*/) : null
      if (!list || list.some((x) => !x)) throw bad('a list of people names')
      return dry ? list : [...new Set(list.map((n) => personByName(n, true).id))]
    }
    case 'relation': {
      const t = dbPageOf(p.db)
      if (!t) throw aiErr(`The database that "${p.name}" relates to no longer exists.`)
      const rows = dbRows(t)
      return (Array.isArray(v) ? v : [v]).map((x) => {
        const k = isObj(x) ? str(x.id) || str(x.title) : String(x).trim()
        const r = rows.find((q) => q.id === k) || rows.find((q) => (q.title || '') === k)
        if (!r) throw aiErr(`"${p.name}": no row ${JSON.stringify(k)} in the related database "${titleOf(t)}". Use its row ids or exact titles.`)
        return r.id
      })
    }
    case 'files': {
      const allowed = aiAllowedUrls(ctx && ctx.chat)
      return (Array.isArray(v) ? v : [v]).map((x) => {
        const src = typeof x === 'string' ? x.trim() : isObj(x) ? str(x.url || x.src).trim() : ''
        if (!/^https?:\/\//i.test(src)) throw bad('links (https URLs) to files')
        if (!allowed.has(src)) throw aiErr(`"${p.name}": the assistant can attach only links the user wrote in this chat or that are already in the notes (${aiClip(src, 80)}).`)
        return { src, ...(isObj(x) && str(x.name) ? { name: str(x.name) } : null) }
      })
    }
  }
  throw aiErr(`"${p.name}" (${p.type}) cannot be set.`)
}
/** commit 안에서: 값들을 행에 넣는다. fresh(새 행)면 화면의 "새로 만들기"처럼 바로 넣고(편집 자동화 없이), 아니면 setPropVal */
function aiSetValues(dbp, row, values, ctx, fresh) {
  for (const [k, v] of Object.entries(values)) {
    const p = aiProp(dbp, k)
    let val = aiValue(p, v, ctx, false)
    if (p.type === 'files') val = normFiles(val || [])
    if (!fresh) { setPropVal(row, p, val); continue }
    if (p.type === 'title') row.title = str(val)
    else if (p.type === 'relation') setRelation(row, p, val || [])
    else if (p.type === 'date') dateValInto(row, p, val) // 단위 날짜도
    else {
      if (val == null || val === '' || val === false || (Array.isArray(val) && !val.length)) delete row.props[p.id]; else row.props[p.id] = val
    }
  }
}
/** 미리보기의 값 글자 */
function aiShow(p, v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return tt('(비움)')
  if (typeof v === 'boolean') return v ? '✓' : '✗'
  if (p && p.type === 'relation') return (Array.isArray(v) ? v : [v]).map((x) => { const k = isObj(x) ? str(x.id) || str(x.title) : String(x); const r = pageById(k); return r ? r.title || tt('제목 없음') : k }).join(', ')
  if (Array.isArray(v)) return v.map((x) => (isObj(x) ? str(x.name) || str(x.url) || str(x.title) : String(x))).join(', ')
  if (isObj(v)) return str(v.start) + (v.end ? ' → ' + str(v.end) : '')
  return String(v)
}
const aiCell = (s) => aiClip(String(s), 60).replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')
const aiPrev = (md) => mdToBlocks(md, { join: true })
/** 행 목록 → 미리보기 표(Markdown) */
function aiRowsTable(dbp, specs) {
  const tp = propById(dbp, 'title'), cols = []
  for (const s of specs) for (const k of Object.keys(s.values)) { const p = aiProp(dbp, k); if (p.type !== 'title' && !cols.includes(p)) cols.push(p) }
  const shown = cols.slice(0, 6)
  const lines = [`| ${[tp.name, ...shown.map((p) => p.name)].map(aiCell).join(' | ')} |`, `| ${['---', ...shown.map(() => '---')].join(' | ')} |`]
  for (const s of specs.slice(0, 30)) {
    const tk = Object.keys(s.values).find((k) => aiProp(dbp, k) === tp)
    lines.push(`| ${[tk ? s.values[tk] : '', ...shown.map((p) => { const k = Object.keys(s.values).find((x) => aiProp(dbp, x) === p); return k == null ? '' : aiShow(p, s.values[k]) })].map(aiCell).join(' | ')} |`)
  }
  return lines.join('\n') + (specs.length > 30 ? '\n\n' + tt('…외 {n}개 행', { n: specs.length - 30 }) : '') + (cols.length > shown.length ? '\n\n' + tt('(속성 {n}개 더)', { n: cols.length - shown.length }) : '')
}
/** 모델이 준 행들 확인(dry). update면 row_id로 기존 행을 찾는다 */
function aiRowSpecs(dbp, rows, ctx, update) {
  if (!Array.isArray(rows) || !rows.length) throw aiErr('rows is empty.')
  if (rows.length > AI_DB_ROW_MAX) throw aiErr(`At most ${AI_DB_ROW_MAX} rows per call.`)
  return rows.map((r, i) => {
    if (!isObj(r)) throw aiErr(`rows[${i}] must be an object.`)
    if (r.values != null && !isObj(r.values)) throw aiErr(`rows[${i}].values must be an object of property name → value.`)
    let row = null
    if (update) {
      row = pageById(str(r.row_id))
      if (!row || row.parent !== dbp.id) throw aiErr(`rows[${i}]: no row (or row template) ${JSON.stringify(str(r.row_id))} in database "${titleOf(dbp)}".`)
      if (pageLocked(row)) throw aiErr(`Row "${titleOf(row)}" is locked. Ask the user to unlock it.`)
    }
    const values = { ...(r.values || {}) }
    if (r.title != null) values.title = r.title
    for (const [k, v] of Object.entries(values)) aiValue(aiProp(dbp, k), v, ctx, true)
    if (update && !Object.keys(values).length) throw aiErr(`rows[${i}] changes nothing (give title or values).`)
    if (update && r.markdown != null) throw aiErr('update_database_rows does not change row bodies; edit the row page with the block tools.')
    return { row, values, markdown: str(r.markdown) }
  })
}
/** 행 템플릿 찾기: id 또는 이름. 'none'이면 템플릿 없이 */
function aiRowTemplate(dbp, key) {
  const k = str(key).trim()
  if (!k) return null
  if (k === 'none') return 'none'
  const list = dbTemplates(dbp), t = list.find((x) => x.id === k) || list.find((x) => (x.title || '') === k)
  if (!t) throw aiErr(`No row template ${JSON.stringify(k)} in "${titleOf(dbp)}". Templates: ${list.map((x) => `${x.title || tt('제목 없음')} (${x.id})`).join(', ') || 'none'}.`)
  return t.id
}
/** commit 안에서: 새 행들을 넣는다(템플릿 · ID 번호 · 양방향 관계 · 추가 자동화). opt.after: 이 행 뒤, opt.start: 맨 앞, 없으면 끝 */
function aiInsertRows(dbp, specs, ctx, opt = {}) {
  const ids = []
  const first = opt.start ? dbRows(dbp)[0] : null
  let after = opt.after || null
  for (const s of specs) {
    const row = newRowPage(dbp.id)
    templateForNewRow(dbp, row, opt.tpl || null)
    if (s.markdown.trim()) row.blocks = cloneJson(aiMdBlocks(s.markdown, ctx))
    insertRowPage(dbp.id, row, after)
    if (first && !after) moveRowPage(row.id, first.id, false)
    aiSetValues(dbp, row, s.values, ctx, true)
    autoOnAdd(dbp.id, row)
    after = row.id
    ids.push(row.id)
  }
  dbCacheClear()
  return ids
}

// ---- 속성 정의 ----
/** 옵션 목록(이름 또는 {name, color, group}) → 옵션 객체들. 있던 옵션(같은 이름)은 id를 이어받는다 */
function aiOptions(list, p, keep = []) {
  if (!Array.isArray(list)) throw aiErr(`options of "${p.name}" must be a list.`)
  const seen = new Set()
  const out = list.map((o, i) => {
    const x = typeof o === 'string' ? { name: o } : isObj(o) ? o : null
    const name = x ? str(x.name).trim().slice(0, 100) : ''
    if (!name) throw aiErr(`Options of "${p.name}" must be names or {"name", "color", "group"}.`)
    if (seen.has(name)) throw aiErr(`Option "${name}" appears twice in "${p.name}".`)
    seen.add(name)
    if (x.color != null && !OPT_COLORS.includes(x.color)) throw aiErr(`Option color must be one of ${OPT_COLORS.join(', ')}.`)
    if (x.group != null && (p.type !== 'status' || !STATUS_GROUPS[x.group])) throw aiErr('group applies only to status options and must be todo, doing or done.')
    const old = keep.find((k) => k.name === name)
    const o2 = old ? { ...old } : { id: uid('o'), name, color: COLOR_NAMES[i % COLOR_NAMES.length] }
    if (x.color != null) o2.color = x.color
    if (p.type === 'status' && x.group != null) o2.group = x.group
    return o2
  })
  if (p.type === 'status') { if (!out.length) throw aiErr(`A status property needs at least one option.`); fixStatusGroups(out) }
  return out
}
const AI_PROP_PARAMS = {
  name: { type: 'string' },
  type: { type: 'string', enum: AI_DB_PROP_TYPES },
  description: { type: 'string', description: `Optional guidance shown to people next to the property name, e.g. what to enter (up to ${PROP_DESC_MAX} characters; on update "" removes it).` },
  options: { type: 'array', description: 'For select, multi_select and status: the options (group for status: todo | doing | done). On update this is the complete new list: options left out are deleted.', items: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, color: { type: 'string', enum: OPT_COLORS }, group: { type: 'string', enum: ['todo', 'doing', 'done'] } } } },
  number_format: { type: 'string', enum: Object.keys(NUM_FORMATS) },
  expression: { type: 'string', description: 'Formula in Notion formula 2.0 syntax, e.g. prop("Price") * prop("Qty"), if(prop("Done"), "✓", ""), let(x, prop("Qty"), x * 2), or prop("Tasks").filter(current.prop("Status") == "Done").length() (a relation is a list of pages; current and index inside map/filter/find/findIndex/some/every).' },
  relation_database_id: { type: 'string', description: 'For relation: the database it links to ("self" for this database).' },
  two_way: { type: 'boolean', description: 'For relation: also add a matching property on the other database.' },
  rollup_relation: { type: 'string', description: 'For rollup: a relation property of this database.' },
  rollup_property: { type: 'string', description: 'For rollup: the property of the related database to roll up (default its title).' },
  rollup_calc: { type: 'string', enum: Object.keys(ROLLUP_CALCS) },
  prefix: { type: 'string', description: 'For unique_id: text before the number, e.g. "TASK".' },
  button_label: { type: 'string', description: 'For button: the text on the button.' },
  button_action: { type: 'object', description: 'For button. Simple: {"kind": "set", "sets": [{"property": "Status", "value": "Done"}]} (changes the clicked row), {"kind": "open"} (opens the row) or {"kind": "url", "url": "https://…/{{Property}}"}. '
    + 'Several steps, run in order: {"steps": [step…]}. Steps: {"type": "edit", "target"?, "sets"} changes pages; {"type": "add", "database_id", "sets"} adds a page to a database; '
    + '{"type": "open", "target", "page_id"?, "url"?, "open_as"?: "side"|"center"|"full"}; {"type": "confirm", "message", "ok_text"?, "cancel_text"?} asks the user first (cancel stops the rest); {"type": "icon", "target"?, "icon"} sets the page icon (emoji, "" clears). '
    + 'target: "this" (the clicked row, default), "created" + "step": N (the page added by step N, 1-based), "related" + "relation": a relation property of this database, "database" + "database_id" + "where"?: [{"property", "op", "value", "part"?}] + "match"?: "all"|"any" (pages of a database; ops as in filters); open also takes "page" + "page_id" and "url" + "url". '
    + 'sets items: {"property", "value"?, "mode"?: "add"|"remove"|"toggle" (multi-select, person, relation), "source"?: "today"|"now"|"clear"|"this_page" (relation to the clicked row)|"created" + "step"|"copy" + "from_property" (a property of the clicked row)|"formula" + "formula" (computed on the clicked row)}. '
    + 'value: option names (array for multi-select), people names, related page titles or ids, checkbox true|false|toggle, date YYYY-MM-DD|today|now|clear, number N|+N|-N, text with {{Property}}.' },
}
/** 새 속성 하나(초안 객체). c = { dbId, props: 지금까지의 속성(새로 만든 것 포함), names: 쓰는 이름 Set } */
function aiNewProp(s, c) {
  if (!isObj(s)) throw aiErr('Each property must be an object like {"name": "...", "type": "..."}.')
  const name = str(s.name).trim().slice(0, 100)
  if (!name) throw aiErr('A property needs a name.')
  if (c.names.has(name)) throw aiErr(`There is already a property named "${name}".`)
  const type = str(s.type)
  if (!AI_DB_PROP_TYPES.includes(type)) throw aiErr(`Unknown property type ${JSON.stringify(type)} for "${name}". Use one of: ${AI_DB_PROP_TYPES.join(', ')}.`)
  const p = { id: uid('c'), name, type }
  aiPropFields(p, s, c, true)
  c.names.add(name)
  return p
}
/** 속성의 유형별 필드를 s대로 채운다(p는 초안 또는 바꿀 속성의 사본). fresh: 새 속성(유형별 기본값을 넣는다) */
function aiPropFields(p, s, c, fresh) {
  const type = p.type
  if (s.description != null) { const d = cleanPropDesc(str(s.description)); if (d) p.desc = d; else delete p.desc }
  if (s.options != null) { if (!OPTION_TYPES.has(type)) throw aiErr(`options apply only to select, multi_select and status ("${p.name}" is ${type}).`); p.options = aiOptions(s.options, p, p.options || []) }
  else if (fresh && OPTION_TYPES.has(type)) p.options = type === 'status' ? statusDefault() : []
  if (s.number_format != null) {
    if (!['number', 'formula', 'rollup'].includes(type) || !NUM_FORMATS[s.number_format]) throw aiErr(`number_format applies to number, formula and rollup and must be one of ${Object.keys(NUM_FORMATS).join(', ')}.`)
    p.format = s.number_format
  } else if (fresh && ['number', 'formula', 'rollup'].includes(type)) p.format = 'number'
  if (s.expression != null || (fresh && type === 'formula')) {
    if (type !== 'formula') throw aiErr(`expression applies only to formula properties ("${p.name}" is ${type}).`)
    p.expr = str(s.expression).trim()
    if (!p.expr) throw aiErr(`Formula "${p.name}" needs an expression, e.g. prop("Price") * 2.`)
  }
  if (s.relation_database_id != null || (fresh && type === 'relation')) {
    if (type !== 'relation') throw aiErr(`relation_database_id applies only to relation properties.`)
    const raw = str(s.relation_database_id)
    if (!raw || raw === 'self' || raw === c.dbId) p.db = c.dbId
    else if (dbPageOf(raw)) p.db = raw
    else throw aiErr(`relation_database_id ${JSON.stringify(raw)} is not a database. Use list_pages to find database ids.`)
  }
  if (s.two_way != null && type !== 'relation') throw aiErr('two_way applies only to relation properties.')
  if (s.rollup_relation != null || s.rollup_property != null || s.rollup_calc != null || (fresh && type === 'rollup')) {
    if (type !== 'rollup') throw aiErr('rollup_* fields apply only to rollup properties.')
    const rel = s.rollup_relation != null ? aiFindProp(c.props, s.rollup_relation) : c.props.find((x) => x.id === p.rel)
    if (!rel || rel.type !== 'relation') throw aiErr(`Rollup "${p.name}" needs rollup_relation: a relation property of this database (${c.props.filter((x) => x.type === 'relation').map((x) => x.name).join(', ') || 'none yet'}).`)
    const tprops = rel.db === c.dbId ? c.props : (dbPageOf(rel.db) || { db: { props: [] } }).db.props
    const tp = s.rollup_property != null ? aiFindProp(tprops, s.rollup_property) : tprops.find((x) => x.id === p.target) || tprops.find((x) => x.type === 'title')
    if (!tp) throw aiErr(`rollup_property ${JSON.stringify(str(s.rollup_property))} is not a property of the related database (${tprops.map((x) => x.name).join(', ')}).`)
    const calc = s.rollup_calc != null ? str(s.rollup_calc) : p.calc || 'show'
    if (!ROLLUP_CALCS[calc]) throw aiErr(`rollup_calc must be one of ${Object.keys(ROLLUP_CALCS).join(', ')}.`)
    p.rel = rel.id; p.target = tp.id; p.calc = calc
  }
  if (s.prefix != null) { if (type !== 'unique_id') throw aiErr('prefix applies only to unique_id properties.'); p.prefix = cleanPrefix(s.prefix) }
  else if (fresh && type === 'unique_id') { p.prefix = ''; p.next = 1 }
  if (s.button_label != null || s.button_action != null || (fresh && type === 'button')) {
    if (type !== 'button') throw aiErr('button_label and button_action apply only to button properties.')
    if (s.button_label != null || fresh) p.label = str(s.button_label).slice(0, 100)
    if (s.button_action != null || fresh) p.action = aiButtonAction(s.button_action, c.props, c.dbId)
  }
}
/** 버튼 동작을 이름으로(read 도구). 한 단계짜리 단순한 것은 예전 모양 { kind, sets, url }으로 보인다. */
function aiButtonInfo(dbp, p) {
  const steps = normAction(p.action).steps
  const simple = (x) => !x.mode && !Array.isArray(x.value) && (!x.src || ['today', 'now', 'clear'].includes(x.src))
  const one = steps.length === 1 && steps[0]
  if (one && one.type === 'open' && one.target === 'this' && !one.how) return { kind: 'open' }
  if (one && one.type === 'open' && one.target === 'url') return { kind: 'url', url: one.url }
  if (one && one.type === 'edit' && one.target === 'this' && one.sets.every(simple)) return { kind: 'set', sets: one.sets.map((x) => aiButtonSetInfo(dbp, steps, dbp, x)) }
  const target = (s) => {
    if (s.target === 'made') return { target: 'created', step: btnStepNo(steps, s.from) }
    if (s.target === 'rel') return { target: 'related', relation: (propById(dbp, s.rel) || {}).name || s.rel }
    if (s.target === 'db') { const d = dbPageOf(s.db); return { target: 'database', database_id: s.db, ...(d ? { database: titleOf(d) } : null), ...(s.where && s.where.length ? { where: s.where.map((f) => ({ property: (d && propById(d, f.prop) || {}).name || f.prop, op: f.op, ...datePartOf(f), value: aiWhereValue(d, f) })), match: s.whereOp === 'or' ? 'any' : 'all' } : null) } }
    if (s.target === 'page') return { target: 'page', page_id: s.page }
    if (s.target === 'url') return { target: 'url', url: s.url }
    return { target: 'this' }
  }
  return { steps: steps.map((s) => {
    if (s.type === 'edit') { const tdb = btnTargetDb(dbp, steps, s); return { type: 'edit', ...target(s), sets: s.sets.map((x) => aiButtonSetInfo(dbp, steps, tdb, x)) } }
    if (s.type === 'add') { const d = dbPageOf(s.db); return { type: 'add', database_id: s.db, ...(d ? { database: titleOf(d) } : null), sets: s.sets.map((x) => aiButtonSetInfo(dbp, steps, d, x)) } }
    if (s.type === 'open') return { type: 'open', ...target(s), ...(s.how ? { open_as: s.how } : null) }
    if (s.type === 'confirm') return { type: 'confirm', message: s.text, ...(s.ok ? { ok_text: s.ok } : null), ...(s.cancel ? { cancel_text: s.cancel } : null) }
    return { type: 'icon', ...target(s), icon: s.icon }
  }) }
}
const aiWhereValue = (d, f) => { const p = d && propById(d, f.prop); return p && (OPTION_TYPES.has(p.type) || PERSON_TYPES.has(p.type)) ? (optOf(p, f.value) || {}).name || f.value : f.value }
function aiButtonSetInfo(dbp, steps, tdb, x) {
  const t = tdb && propById(tdb, x.prop), o = { property: t ? t.name : x.prop }
  if (x.mode) o.mode = x.mode
  if (x.src === 'today' || x.src === 'now' || x.src === 'clear') o.value = x.src
  else if (x.src === 'this') o.source = 'this_page'
  else if (x.src === 'made') { o.source = 'created'; o.step = btnStepNo(steps, x.from) }
  else if (x.src === 'copy') { o.source = 'copy'; o.from_property = (propById(dbp, x.copy) || {}).name || x.copy }
  else if (x.src === 'fx') { o.source = 'formula'; o.formula = x.fx }
  else if (t && t.type === 'relation') o.value = (Array.isArray(x.value) ? x.value : [x.value]).filter(Boolean).map((id) => titleOf(pageById(id)))
  else if (t && (OPTION_TYPES.has(t.type) || t.type === 'person')) { const names = (Array.isArray(x.value) ? x.value : [x.value]).filter(Boolean).map((id) => (optOf(t, id) || {}).name || id); o.value = Array.isArray(x.value) ? names : names[0] || '' }
  else o.value = x.value
  return o
}
/** 버튼 동작(이름) → 앱의 action(속성 id · 옵션 id). c = { dbId, props } */
function aiButtonAction(a, props, dbId = '') {
  if (a == null) return normAction(null)
  if (!isObj(a)) throw aiErr('button_action must be an object: {"kind": "set", "sets": […]}, {"kind": "open"}, {"kind": "url", "url"} or {"steps": […]}.')
  let steps = a.steps
  if (!Array.isArray(steps)) {
    if (a.kind === 'url') { if (!str(a.url).trim()) throw aiErr('A url button needs url.'); steps = [{ type: 'open', target: 'url', url: a.url }] }
    else if (a.kind === 'open') steps = [{ type: 'open', target: 'this' }]
    else if (a.kind === 'set') { if (!Array.isArray(a.sets) || !a.sets.length) throw aiErr('A set button needs sets: [{"property", "value"}].'); steps = [{ type: 'edit', target: 'this', sets: a.sets }] }
    else throw aiErr('button_action must be {"kind": "set", "sets": […]}, {"kind": "open"}, {"kind": "url", "url"} or {"steps": […]}.')
  }
  if (!steps.length || steps.length > 30) throw aiErr('button_action.steps needs 1 to 30 steps.')
  const propsOf = (id) => (id === dbId ? props : (dbPageOf(id) || { db: { props: null } }).db.props)
  const out = []
  const refStep = (n, at, where) => {
    const k = Math.floor(Number(n)) - 1
    if (!(k >= 0 && k < at) || out[k].type !== 'add') throw aiErr(`${where}: "step" must be the number of an earlier "add" step.`)
    return out[k]
  }
  steps.forEach((x, i) => {
    const at = `steps[${i}]`
    if (!isObj(x)) throw aiErr(`${at} must be an object.`)
    const s = { id: 's' + (i + 1), type: x.type }
    let tprops = props
    const target = (kinds) => {
      const t = x.target == null ? 'this' : str(x.target)
      if (!kinds.includes(t)) throw aiErr(`${at}.target must be one of ${kinds.join(', ')}.`)
      if (t === 'this') s.target = 'this'
      else if (t === 'created') { const m = refStep(x.step, i, at); s.target = 'made'; s.from = m.id; tprops = propsOf(m.db) }
      else if (t === 'related') {
        const r = aiFindProp(props, x.relation)
        if (!r || r.type !== 'relation') throw aiErr(`${at}.relation must be a relation property of this database (${props.filter((q) => q.type === 'relation').map((q) => q.name).join(', ') || 'none'}).`)
        s.target = 'rel'; s.rel = r.id; tprops = propsOf(r.db)
      } else if (t === 'database') {
        const id = str(x.database_id)
        tprops = propsOf(id === 'self' ? dbId : id)
        if (!tprops) throw aiErr(`${at}.database_id must be a database.`)
        s.target = 'db'; s.db = id === 'self' ? dbId : id
        s.where = (Array.isArray(x.where) ? x.where : []).map((f, j) => aiButtonWhere(f, tprops, `${at}.where[${j}]`))
        if (x.match === 'any') s.whereOp = 'or'
      } else if (t === 'page') { if (!pageById(str(x.page_id))) throw aiErr(`${at}.page_id must be a page.`); s.target = 'page'; s.page = str(x.page_id) }
      else if (t === 'url') { if (!str(x.url).trim()) throw aiErr(`${at}.url is empty.`); s.target = 'url'; s.url = str(x.url).trim() }
    }
    const sets = () => {
      if (!Array.isArray(x.sets)) throw aiErr(`${at}.sets must be an array of {"property", "value"}.`)
      return x.sets.map((v, j) => aiButtonSet(v, tprops, props, out, i, `${at}.sets[${j}]`, dbId))
    }
    if (x.type === 'edit') { target(['this', 'created', 'related', 'database']); s.sets = sets() }
    else if (x.type === 'add') {
      const id = str(x.database_id) === 'self' ? dbId : str(x.database_id)
      tprops = propsOf(id)
      if (!tprops) throw aiErr(`${at}.database_id must be a database.`)
      s.db = id; s.sets = sets()
    } else if (x.type === 'open') { target(['this', 'created', 'page', 'url']); if (['side', 'center', 'full'].includes(x.open_as)) s.how = x.open_as }
    else if (x.type === 'confirm') { s.text = str(x.message); s.ok = str(x.ok_text); s.cancel = str(x.cancel_text) }
    else if (x.type === 'icon') { target(['this', 'created', 'related', 'database']); s.icon = str(x.icon).trim() }
    else throw aiErr(`${at}.type must be edit, add, open, confirm or icon.`)
    out.push(s)
  })
  return btnNormAction({ steps: out })
}
/** 날짜 조건의 part(기간의 시작일 · 종료일). 안 주면 기간 전체 */
function aiDatePart(p, op, f) {
  if (f.part == null || f.part === '') return null
  if (!datePartOf(f)) throw aiErr(`Filter on "${p.name}": part must be start or end.`)
  return hasDatePart(p, op) ? datePartOf(f) : null
}
function aiButtonWhere(f, tprops, at) {
  if (!isObj(f)) throw aiErr(`${at} must be {"property", "op", "value"}.`)
  const p = aiFindProp(tprops, f.property)
  if (!p) throw aiErr(`${at}: no property ${JSON.stringify(str(f.property))} (${tprops.map((q) => q.name).join(', ')}).`)
  const ops = FILTER_OPS[opKind(p)], op = str(f.op)
  if (!ops.some(([k]) => k === op)) throw aiErr(`${at}.op for "${p.name}" must be one of ${ops.map(([k]) => k).join(', ')}.`)
  let value = f.value == null ? '' : String(f.value)
  if (value && (OPTION_TYPES.has(p.type) || PERSON_TYPES.has(p.type))) { const o = propOpts(p).find((q) => q.name === value || q.id === value); if (!o) throw aiErr(`${at}: "${value}" is not an option of "${p.name}" (${aiOptNames(p)}).`); value = o.id }
  return { prop: p.id, op, value, ...aiDatePart(p, op, f) }
}
/** 값 하나. tprops = 바꿀 페이지의 DB 속성, props = 누른 행의 DB 속성 */
function aiButtonSet(x, tprops, props, steps, at, where, dbId) {
  if (!isObj(x)) throw aiErr(`${where} must be {"property", "value"}.`)
  const t = aiFindProp(tprops, x.property)
  if (!t || !BTN_SETTABLE.has(t.type)) throw aiErr(`${where}: ${JSON.stringify(str(x.property))} is not a property a button can set (${tprops.filter((q) => BTN_SETTABLE.has(q.type)).map((q) => q.name).join(', ')}).`)
  const o = { prop: t.id }, multi = BTN_MULTI.has(t.type)
  if (x.mode != null && x.mode !== 'set') { if (!multi || !['add', 'remove', 'toggle'].includes(x.mode)) throw aiErr(`${where}.mode (add, remove, toggle) is for multi-select, person and relation properties.`); o.mode = x.mode }
  const src = x.source == null || x.source === 'value' ? '' : str(x.source)
  if (src === 'this_page') { if (t.type !== 'relation' || (t.db !== dbId && t.db !== 'self')) throw aiErr(`${where}: source "this_page" needs a relation to this database.`); o.src = 'this'; return o }
  if (src === 'created') { const m = steps[Math.floor(Number(x.step)) - 1]; if (!m || Math.floor(Number(x.step)) > at || m.type !== 'add' || t.type !== 'relation' || t.db !== m.db) throw aiErr(`${where}: source "created" needs "step" = an earlier add step into the database "${t.name}" relates to.`); o.src = 'made'; o.from = m.id; return o }
  if (src === 'copy') { const sp = aiFindProp(props, x.from_property); if (!sp) throw aiErr(`${where}.from_property must be a property of this database.`); o.src = 'copy'; o.copy = sp.id; return o }
  if (src === 'formula') { const r = formulaCheck({ id: '\u0000ai-check', db: { props } }, str(x.formula)); if (!str(x.formula).trim() || r.error) throw aiErr(`${where}.formula: ${r.error || 'empty'}`); o.src = 'fx'; o.fx = str(x.formula); return o }
  if (['today', 'now', 'clear'].includes(src)) { o.src = src; return o }
  if (src) throw aiErr(`${where}.source must be value, today, now, clear, this_page, created, copy or formula.`)
  let v = x.value
  if (typeof v === 'string' && ['today', 'now', 'clear'].includes(v) && (t.type === 'date' || v === 'clear')) { o.src = v; return o }
  if (multi) {
    const names = (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).map((n) => String(n))
    if (t.type === 'relation') {
      const rows = S.doc.pages.filter((q) => q.parent === t.db && !q.tpl)
      o.value = names.map((n) => { const r = rows.find((q) => q.id === n) || rows.find((q) => (q.title || '') === n); if (!r) throw aiErr(`${where}: no page "${n}" in the related database.`); return r.id })
    } else if (t.type === 'person') o.value = names.map((n) => { const q = personById(n) || personByName(n); if (!q) throw aiErr(`${where}: no person "${n}" (${aiOptNames(t)}).`); return q.id })
    else o.value = names.map((n) => { const q = (t.options || []).find((z) => z.name === n || z.id === n); if (!q) throw aiErr(`${where}: "${n}" is not an option of "${t.name}" (${aiOptNames(t)}).`); return q.id })
    if (!Array.isArray(v) && !o.mode && t.type === 'multi_select') o.mode = 'add' // 예전 모양: 옵션 하나는 추가
    return o
  }
  v = v == null ? '' : typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v)
  if (OPTION_TYPES.has(t.type) && v) { const q = (t.options || []).find((z) => z.name === v || z.id === v); if (!q) throw aiErr(`${where}: "${v}" is not an option of "${t.name}" (${aiOptNames(t)}).`); v = q.id }
  if (t.type === 'checkbox' && !['true', 'false', 'toggle'].includes(v)) throw aiErr('A checkbox button value is true, false or toggle.')
  if (t.type === 'date' && v) { const d = parseDateLoose(v); if (!d) throw aiErr('A date button value is today, now, clear or a date.'); v = d }
  if (t.type === 'number' && v && !/^([+-]|=-)?\d+(\.\d+)?$/.test(v)) throw aiErr('A number button value is a number, +N, -N or =-N.')
  o.value = v
  return o
}
/** 식들이 지금 속성 이름으로 읽히는지(행 없이 확인) */
function aiCheckFormulas(props, list) {
  for (const p of list) {
    if (p.type !== 'formula' || !p.expr) continue
    const r = formulaCheck({ id: '\u0000ai-check', db: { props } }, p.expr)
    if (r.error) throw aiErr(`Formula "${p.name}" is invalid: ${r.error}. Refer to properties as prop("Name").`)
  }
}
const aiTypeLabel = (t) => (DB_TYPES[t] || {}).label || t
function aiPropLine(p, extra = '') {
  const opts = p.options && p.options.length ? `: ${p.options.map((o) => o.name).join(', ')}` : ''
  const fx = p.type === 'formula' ? `: \`${p.expr}\`` : ''
  return `${p.name} (${aiTypeLabel(p.type)}${opts}${fx})${extra}`
}
/** 보기 정의 확인 → 보기에 넣을 필드. base가 있으면 그 보기를 고친다. props: 속성 목록(새 DB면 초안) */
function aiViewSpec(dbp, s, base) {
  if (!isObj(s)) throw aiErr('Each view must be an object.')
  const out = {}
  const prop = (k, what) => { const p = aiFindProp(dbp.db.props, k); if (!p) throw aiErr(`${what}: no property ${JSON.stringify(str(k))} (${dbp.db.props.map((x) => x.name).join(', ')}).`); return p }
  if (s.type != null) { if (!AI_VIEW_TYPES.includes(s.type)) throw aiErr(`View type must be one of ${AI_VIEW_TYPES.join(', ')}.`); out.type = s.type }
  if ((out.type || (base && base.type)) === 'plugin' && (out.type || s.plugin || s.kind || s.bind !== undefined)) { // 커스텀 보기(plugins-ai.js)
    const plugin = str(s.plugin || (base && base.plugin)), kind = str(s.kind || (base && base.kind)), r = plgAiNode(plugin, kind, s.bind, 'view', true)
    out.plg = { plugin, kind, name: r.def.name, bind: s.bind === undefined && base && base.kind === kind ? base.bind || null : r.bind }
  }
  if (s.name != null) { const n = str(s.name).trim().slice(0, 100); if (n) out.name = n }
  if (s.filters != null) out.filters = aiFilters(dbp, s.filters, 1)
  if (s.filter_operator != null) { if (!['and', 'or'].includes(s.filter_operator)) throw aiErr('filter_operator must be and or or.'); out.filterOp = s.filter_operator }
  if (s.sorts != null) {
    if (!Array.isArray(s.sorts)) throw aiErr('sorts must be a list of {"property", "direction"}.')
    out.sorts = s.sorts.map((x) => { if (!isObj(x)) throw aiErr('sorts must be a list of {"property", "direction"}.'); const p = prop(x.property, 'sorts'); return { prop: p.id, desc: x.direction === 'desc' } })
  }
  const type = out.type || (base && base.type) || 'table'
  if (s.group_by !== undefined) {
    if (s.group_by === null || s.group_by === '') out.group = null
    else {
      const p = prop(s.group_by, 'group_by')
      if (type === 'board' && !groupableProp(p)) throw aiErr(`A board groups by a select or status property; "${p.name}" is ${p.type}.`)
      if (p.type === 'button') throw aiErr('Cannot group by a button.')
      out.group = p.id
    }
  }
  if (s.date_property != null) { const p = prop(s.date_property, 'date_property'); if (p.type !== 'date') throw aiErr(`date_property must be a date property; "${p.name}" is ${p.type}.`); out.date = p.id }
  if (s.hidden_properties != null) {
    if (!Array.isArray(s.hidden_properties)) throw aiErr('hidden_properties must be a list of property names.')
    out.hidden = s.hidden_properties.map((k) => prop(k, 'hidden_properties')).filter((p) => p.type !== 'title').map((p) => p.id)
  }
  if (s.settings != null) {
    if (!isObj(s.settings)) throw aiErr('settings must be an object.')
    const bad = Object.keys(s.settings).filter((k) => !AI_VIEW_SETTINGS.includes(k))
    if (bad.length) throw aiErr(`Unknown view settings ${bad.join(', ')}. Settings: ${AI_VIEW_SETTINGS.join(', ')}.`)
    out.settings = aiMapViewProps(s.settings, (k) => prop(k, 'settings').id)
  }
  return out
}
function aiFilters(dbp, list, depth) {
  if (!Array.isArray(list)) throw aiErr('filters must be a list.')
  return list.map((f) => {
    if (!isObj(f)) throw aiErr('Each filter must be {"property", "operator", "value"} or {"group": "and"|"or", "filters": [...]}.')
    if (Array.isArray(f.filters)) {
      if (depth >= FILTER_DEPTH) throw aiErr(`Filter groups can be nested at most ${FILTER_DEPTH - 1} levels.`)
      return { group: f.group === 'or' ? 'or' : 'and', items: aiFilters(dbp, f.filters, depth + 1) }
    }
    const p = aiProp(dbp, f.property)
    if (p.type === 'button') throw aiErr('Cannot filter by a button.')
    const kind = opKind(p), ops = FILTER_OPS[kind].map((x) => x[0]), op = str(f.operator)
    if (!ops.includes(op)) throw aiErr(`Filter on "${p.name}" (${p.type}): operator must be one of ${ops.join(', ')}.`)
    let value = ''
    if (!NO_VALUE_OPS.has(op)) {
      const raw = f.value
      if (raw == null || raw === '') throw aiErr(`Filter on "${p.name}" with ${op} needs a value.`)
      if (kind === 'number') { const n = typeof raw === 'number' ? raw : parseNumPlain(raw); if (n == null) throw aiErr(`Filter on "${p.name}" needs a number.`); value = n }
      else if (kind === 'option' || kind === 'multi') {
        const n = String(raw).trim()
        if (PERSON_TYPES.has(p.type) && n.toLowerCase() === 'me') value = ME // 이 브라우저의 나(people-me.js)
        else if (PERSON_TYPES.has(p.type)) { const u = personByName(n); if (!u) throw aiErr(`"${n}" is not a person in this document (${aiOptNames(p)}).`); value = u.id }
        else if (p.type === 'status' && STATUS_GROUPS[n] && !optionByName(p, n, false)) value = 'g:' + n // 상태 그룹으로 거르기
        else { const o = optionByName(p, n, false); if (!o) throw aiErr(`"${n}" is not an option of "${p.name}" (${aiOptNames(p)}).`); value = o.id }
      } else if (kind === 'date') { const d = String(raw).trim(); value = d === 'today' ? 'today' : parseDateLoose(d); if (!value) throw aiErr(`Filter on "${p.name}" needs a date (YYYY-MM-DD or "today").`) }
      else value = String(raw)
    }
    return { prop: p.id, op, value, ...aiDatePart(p, op, f) }
  })
}
/** commit 안에서: 보기 필드를 넣고 보기에 필요한 속성을 맞춘다 */
function aiApplyView(dbp, v, s) {
  if (s.type && s.type !== v.type) { if (!s.name && v.name === VIEW_TYPES[v.type].label) v.name = VIEW_TYPES[s.type].label; v.type = s.type }
  if (s.plg) { v.plugin = s.plg.plugin; v.kind = s.plg.kind; if (s.plg.bind) v.bind = s.plg.bind; else delete v.bind; if (!s.name && v.name === VIEW_TYPES.plugin.label) v.name = s.plg.name }
  else if (v.type !== 'plugin') { delete v.plugin; delete v.kind; delete v.bind }
  if (s.name) v.name = s.name
  if (s.filters) v.filters = s.filters
  if (s.filterOp) { if (s.filterOp === 'or') v.filterOp = 'or'; else delete v.filterOp }
  if (s.sorts) v.sorts = s.sorts
  if (s.group !== undefined) { if (s.group) v.group = s.group; else delete v.group; delete v.groupCfg }
  if (s.date) v.date = s.date
  if (s.hidden) v.hidden = s.hidden
  if (s.settings) {
    const was = { groupCfg: v.groupCfg, subGroupCfg: v.subGroupCfg, chart: v.chart }
    for (const [k, x] of Object.entries(s.settings)) { if (x === null) delete v[k]; else v[k] = x }
    for (const k of ['groupCfg', 'subGroupCfg', 'chart']) { // "주"로 묶는데 시작 요일을 안 주면: 이미 주로 묶여 있던 값, 아니면 이 브라우저 설정(사람이 고를 때와 같다)
      const x = s.settings[k], unit = k === 'chart' ? 'xUnit' : 'by', old = was[k]
      if (!isObj(x) || x[unit] !== 'week' || x.weekStart !== undefined) continue
      const ws = isObj(old) && old[unit] === 'week' ? (old.weekStart === 1 ? 1 : 0) : UI_WEEK_START
      if (ws === 1) v[k].weekStart = 1
    }
    const nv = ((normalizeDb({ props: dbp.db.props, views: [cloneJson(v)] }) || {}).views || [])[0]
    if (nv) { for (const k of Object.keys(v)) delete v[k]; Object.assign(v, nv) }
  }
  ensureViewDeps(dbp.db, v)
}
/** 보기 한 줄 설명: 이름 — 종류 · 필터 · 정렬 · 그룹 … (v: 고치는 보기, 없으면 새 보기) */
function aiViewLine(dbp, v, s) {
  const bits = []
  const pn = (id) => (aiFindProp(dbp.db.props, id) || {}).name || id
  if (v && s.name && s.name !== v.name) bits.push(tt('이름 → {name}', { name: s.name }))
  if (s.type && (!v || s.type !== v.type)) bits.push(v ? tt('종류 → {type}', { type: VIEW_TYPES[s.type].label }) : VIEW_TYPES[s.type].label)
  if (s.filters) bits.push(s.filters.length ? tt('필터 {n}개', { n: s.filters.length }) + (s.filterOp === 'or' ? tt('(또는)') : '') : tt('필터 없음'))
  if (s.sorts) bits.push(s.sorts.length ? tt('정렬: {list}', { list: s.sorts.map((x) => pn(x.prop) + (x.desc ? ' ↓' : ' ↑')).join(', ') }) : tt('정렬 없음'))
  if (s.group !== undefined) bits.push(s.group ? tt('그룹: {prop}', { prop: pn(s.group) }) : tt('그룹 없음'))
  if (s.date) bits.push(tt('날짜: {prop}', { prop: pn(s.date) }))
  if (s.hidden) bits.push(s.hidden.length ? tt('숨김: {list}', { list: s.hidden.map(pn).join(', ') }) : tt('숨긴 속성 없음'))
  if (s.settings) bits.push(tt('설정: {list}', { list: Object.keys(s.settings).join(', ') }))
  const name = v ? v.name : s.name || VIEW_TYPES[s.type || 'table'].label
  return `${name}${bits.length ? ' — ' + bits.join(' · ') : ''}`
}
const aiCountRows = (dbp, test) => dbRows(dbp).filter(test).length

// ---- 도구 ----
const AI_ROW_ITEM = { type: 'object', properties: {
  title: { type: 'string' },
  values: { type: 'object', description: 'Property name → value. select/status: option name; multi_select: list of names; person: list of people names (the document\'s members); date: "YYYY-MM-DD", "YYYY-MM-DDTHH:mm" or "start/end", or an inexact date when no exact day is known: "YYYY-Www" (ISO week, e.g. 2027-W33), "YYYY-MM" (month), "YYYY-Qn" (quarter), "YYYY" (year); checkbox: true/false; number: number; relation: list of row ids or titles; files: list of links. null clears a value.' } } }
const AI_VIEW_ITEM = { type: 'object', properties: {
  name: { type: 'string' }, type: { type: 'string', enum: AI_VIEW_TYPES },
  plugin: { type: 'string', description: 'For type "plugin" (a custom view, see custom_block_guide): the plugin id.' }, kind: { type: 'string', description: 'For type "plugin": the view kind.' }, bind: { type: 'object', description: 'For type "plugin": data connections, as for plugin blocks.' },
  filters: { type: 'array', description: 'Each {"property", "operator", "value"} or {"group": "and"|"or", "filters": [...]}. Operators — text: contains, not_contains, is, is_not, starts, empty, not_empty; number: eq, ne, gt, lt, ge, le, empty, not_empty; select/status: is, is_not, empty, not_empty (value = option name; status also todo/doing/done); multi_select: has, has_not, empty, not_empty; person / created_by / last_edited_by: has, has_not, empty, not_empty (value = person name, or "me" = whoever views the document in this browser); date: is, before, after, on_before, on_after, empty, not_empty (value YYYY-MM-DD or "today"; optional "part": "start"|"end" compares that end of a date range — without it, is = the day falls within the range, before/on_before use the start, after/on_after use the end); checkbox: checked, unchecked.', items: { type: 'object' } },
  filter_operator: { type: 'string', enum: ['and', 'or'] },
  sorts: { type: 'array', items: { type: 'object', properties: { property: { type: 'string' }, direction: { type: 'string', enum: ['asc', 'desc'] } } } },
  group_by: { type: 'string', description: 'Property to group by (a board needs select or status); an empty string removes grouping.' },
  date_property: { type: 'string', description: 'Date property for calendar and timeline views.' },
  hidden_properties: { type: 'array', items: { type: 'string' } },
  settings: { type: 'object', description: 'Other view settings, in the shape read_page shows (properties by name; null removes one): '
    + 'widths {Property: px}; order [Property…] (column order; in a list view also the position of the title); calc {Property: count_all|count_values|unique|empty|not_empty|percent_empty|percent_not_empty|sum|average|median|min|max|range|earliest|latest|date_range|checked|unchecked|percent_checked|percent_unchecked} (footer); '
    + 'groupCfg {by: relative|day|week|month|year|group|alpha, weekStart: 0|1 (by week: week starts Sunday|Monday; omit to keep the current one or use the user\'s setting), step, sort: asc|desc, hideEmpty, collapsed, hidden}; subGroup Property; subGroupCfg; open center|full (how rows open); card small|large and cover none|FilesProperty (gallery); feed {body: false}; '
    + 'chart {kind: bar|hbar|line|donut, x: Property, xUnit: day|week|month|year, weekStart: 0|1 (like groupCfg), y: count|NumberProperty, agg: sum|avg|min|max, group: Property, sort: default|value_desc|value_asc|name_asc|name_desc, omitEmpty, legend, values, grid, height: small|medium|large}; '
    + 'form {title, desc, fields: [{property, label?, desc?, required?}]}; timeline {unit: day|week|month|quarter|year, end: DateProperty, table: bool, cols: [Property…], deps: false}; sub parents|flat (sub-items display); '
    + 'limit 10|25|50|100 (load limit of a database placed in a page — table, board, list, gallery, feed, timeline: rows drawn before a "Load more" button, per group or board column; '
    + 'unset means 50, board 25, feed 10; a database opened as a full page always shows every row).' } } }

aiAddTools([
  {
    name: 'create_database', label: tt('데이터베이스 만들기'), icon: 'database', write: true,
    description: 'Create a database (a table of rows with typed properties), as its own page or inline on a page, optionally with its first rows and views.',
    parameters: { type: 'object', required: ['title'], properties: {
      title: { type: 'string' },
      parent_id: { type: 'string', description: 'Put it under this page (default: top level).' },
      inline: { type: 'boolean', description: 'Show it as a block at the end of the parent page (needs parent_id).' },
      icon: { type: 'string', description: 'Optional single emoji.' },
      title_property: { type: 'string', description: `Name of the title column (default ${JSON.stringify(tt('이름'))}).` },
      properties: { type: 'array', description: 'Columns besides the title.', items: { type: 'object', required: ['name', 'type'], properties: AI_PROP_PARAMS } },
      views: { type: 'array', description: 'Views to create (default: one table), each like an update_database_views add item.', items: { type: 'object', properties: { name: { type: 'string' }, type: { type: 'string', enum: AI_VIEW_TYPES } } } },
      rows: { type: 'array', items: AI_ROW_ITEM } } },
    prep(a, ctx) {
      const title = str(a.title).trim().slice(0, 300)
      const parent = str(a.parent_id) && str(a.parent_id) !== 'root' ? aiLivePage(a.parent_id) : null
      if (parent && (parent.db || parent.tpl)) throw aiErr('parent_id must be a normal page (not a database or template).')
      if (a.inline && !parent) throw aiErr('inline needs parent_id.')
      if (a.inline && pageLocked(parent)) throw aiErr(`Page "${titleOf(parent)}" is locked.`)
      if (a.properties != null && !Array.isArray(a.properties)) throw aiErr('properties must be a list.')
      // 초안 DB: 문서에 넣지 않고 만들어 확인한다(apply가 이 객체를 넣는다)
      const page = newPage(title, parent ? parent.id : null)
      page.blocks = []
      const icon = aiIcon(a.icon)
      if (icon) page.icon = icon
      const tname = str(a.title_property).trim().slice(0, 100) || tt('이름')
      const props = [{ id: 'title', name: tname, type: 'title' }]
      const c = { dbId: page.id, props, names: new Set([tname]) }
      const pairs = []
      for (const s of a.properties || []) { const p = aiNewProp(s, c); props.push(p); if (p.type === 'relation' && s.two_way) pairs.push(p) }
      aiCheckFormulas(props, props)
      page.db = normalizeDb({ props: cloneJson(props), views: [] })
      if (Array.isArray(a.views) && a.views.length) page.db.views = a.views.map((s) => { const sp = aiViewSpec(page, s, null), v = makeView(sp.type || 'table', page.db.props); aiApplyView(page, v, sp); return v })
      else if (a.views != null && !Array.isArray(a.views)) throw aiErr('views must be a list.')
      // 행 값은 초안 DB의 속성으로 확인한다(관계형은 이미 있는 DB의 행만)
      const rowSpecs = a.rows != null ? aiRowSpecs(page, a.rows, ctx, false) : []
      const lines = ['**' + tt('속성', null, 'props') + '**', '', ...page.db.props.map((p) => '- ' + (p.type === 'title' ? tt('{name} (제목)', { name: p.name }) : aiPropLine(p, pairs.some((q) => q.id === p.id) ? ' · ' + tt('양방향') : ''))), '', '**' + tt('보기', null, 'views') + '**: ' + page.db.views.map((v) => aiViewLine(page, null, { name: v.name, type: v.type })).join(', ')]
      if (rowSpecs.length) lines.push('', '**' + tt('행 {n}개', { n: rowSpecs.length }) + '**', '', aiRowsTable(page, rowSpecs))
      return {
        title: tt('데이터베이스 만들기'), target: `“${aiClip(title || tt('제목 없음'), 50)}” · ` + (parent ? (a.inline ? tt('{page} 안(인라인)', { page: aiQuote(parent) }) : tt('{page} 아래', { page: aiQuote(parent) })) : tt('맨 위', null, 'place')), blocks: aiPrev(lines.join('\n')),
        apply() {
          let rows = []
          aiCommit(() => {
            S.doc.pages.splice(aiPageSlot(parent && parent.id), 0, page)
            if (a.inline) parent.blocks.push(newBlock('database', { db: page.id }))
            if (parent) { S.expanded.add(parent.id); lsSet(expandKey(), [...S.expanded]) }
            dbCacheClear()
            for (const p of pairs) pairRelation(page, propById(page, p.id))
            if (rowSpecs.length) rows = aiInsertRows(page, rowSpecs, ctx)
            if (parent && a.inline) aiStamp(parent)
          })
          return { ok: true, database_id: page.id, title: page.title, properties: page.db.props.map((p) => ({ id: p.id, name: p.name, type: p.type })), views: page.db.views.map((v) => ({ id: v.id, name: v.name, type: v.type })), row_ids: rows }
        },
        done: (r) => tt('데이터베이스 만듦 · {title}', { title: `“${aiClip(r.title || tt('제목 없음'), 30)}”` }) + (r.row_ids.length ? ' · ' + tt('행 {n}개', { n: r.row_ids.length }) : ''),
        page: (r) => r.database_id,
      }
    },
  },
  {
    name: 'add_database_rows', label: tt('행 추가'), icon: 'rows-3', write: true,
    description: 'Add rows to a database (at the end, at the start or after a row). New rows get the default row template unless template says otherwise. Unknown select / multi_select options are created; status values must be existing statuses. Each row can also get a Markdown body.',
    parameters: { type: 'object', required: ['database_id', 'rows'], properties: {
      database_id: { type: 'string' },
      template: { type: 'string', description: 'Row template id or name to start each row from, or "none" for no template (default: the database\'s default template).' },
      after_row_id: { type: 'string', description: 'Insert after this row (default: at the end).' },
      position: { type: 'string', enum: ['start', 'end'] },
      rows: { type: 'array', items: { ...AI_ROW_ITEM, properties: { ...AI_ROW_ITEM.properties, markdown: { type: 'string', description: 'Optional page body of the row.' } } } } } },
    prep(a, ctx) {
      const dbp = aiDb(a.database_id), specs = aiRowSpecs(dbp, a.rows, ctx, false), tpl = aiRowTemplate(dbp, a.template)
      const afterRow = str(a.after_row_id) ? pageById(str(a.after_row_id)) : null
      if (str(a.after_row_id) && (!afterRow || afterRow.parent !== dbp.id || afterRow.tpl)) throw aiErr(`No row ${str(a.after_row_id)} in "${titleOf(dbp)}".`)
      return {
        title: tt('행 추가'), target: `${aiQuote(dbp)} · ` + tt('{n}개', { n: specs.length }, 'rows'), blocks: aiPrev(aiRowsTable(dbp, specs)),
        note: tpl && tpl !== 'none' ? tt('템플릿: {name}', { name: titleOf(pageById(tpl)) }) : undefined,
        apply() {
          let ids = []
          aiCommit(() => { ids = aiInsertRows(dbp, specs, ctx, { tpl, after: afterRow && afterRow.id, start: !afterRow && a.position === 'start' }) })
          return { ok: true, database_id: dbp.id, row_ids: ids }
        },
        done: (r) => tt('{db}에 행 {n}개 추가', { db: aiQuote(dbp), n: r.row_ids.length }),
        page: () => dbp.id,
      }
    },
  },
  {
    name: 'update_database_rows', label: tt('행 고치기'), icon: 'pencil', write: true,
    description: 'Change titles and property values of existing rows (row ids come from read_page). Only the given values change. To edit a row body, use the block tools on the row page.',
    parameters: { type: 'object', required: ['database_id', 'rows'], properties: {
      database_id: { type: 'string' },
      rows: { type: 'array', items: { ...AI_ROW_ITEM, required: ['row_id'], properties: { row_id: { type: 'string' }, ...AI_ROW_ITEM.properties } } } } },
    prep(a, ctx) {
      const dbp = aiDb(a.database_id), specs = aiRowSpecs(dbp, a.rows, ctx, true)
      const lines = specs.slice(0, 40).map((s) => `- **${aiCell(titleOf(s.row))}**: ` + Object.entries(s.values).map(([k, v]) => { const p = aiProp(dbp, k); return `${p.name} ${aiCell(valText(s.row, p) || tt('(비움)'))} → ${aiCell(aiShow(p, v))}` }).join(' · '))
      if (specs.length > 40) lines.push('- ' + tt('…외 {n}개 행', { n: specs.length - 40 }))
      return {
        title: tt('행 고치기'), target: `${aiQuote(dbp)} · ` + tt('{n}개', { n: specs.length }, 'rows'), blocks: aiPrev(lines.join('\n')),
        apply() {
          aiCommit(() => { for (const s of specs) aiSetValues(dbp, s.row, s.values, ctx, false); dbCacheClear() })
          return { ok: true, database_id: dbp.id, updated: specs.length }
        },
        done: (r) => tt('{db}의 행 {n}개 고침', { db: aiQuote(dbp), n: r.updated }),
        page: () => dbp.id,
      }
    },
  },
  {
    name: 'delete_database_rows', label: tt('행 삭제'), icon: 'eraser', write: true,
    description: 'Move rows of a database to the trash (the user can restore them).',
    parameters: { type: 'object', required: ['database_id', 'row_ids'], properties: { database_id: { type: 'string' }, row_ids: { type: 'array', items: { type: 'string' } } } },
    prep(a) {
      const dbp = aiDb(a.database_id), ids = [...new Set(aiStrs(a.row_ids))]
      if (!ids.length) throw aiErr('row_ids is empty.')
      const rows = ids.map((id) => { const r = pageById(id); if (!r || r.parent !== dbp.id || r.tpl) throw aiErr(`No row ${JSON.stringify(id)} in database "${titleOf(dbp)}".`); if (pageLocked(r)) throw aiErr(`Row "${titleOf(r)}" is locked.`); return r })
      return {
        title: tt('행 삭제'), target: `${aiQuote(dbp)} · ` + tt('{n}개', { n: rows.length }, 'rows'), old: aiPrev(rows.slice(0, 40).map((r) => '- ' + aiCell(titleOf(r))).join('\n') + (rows.length > 40 ? '\n- ' + tt('…외 {n}개', { n: rows.length - 40 }) : '')),
        apply() {
          const e = trashRows(rows.map((r) => r.id))
          return { ok: true, database_id: dbp.id, deleted: e.length }
        },
        done: (r) => tt('{db}에서 행 {n}개 삭제', { db: aiQuote(dbp), n: r.deleted }),
        page: () => dbp.id,
      }
    },
  },
  {
    name: 'update_database_properties', label: tt('속성 바꾸기'), icon: 'columns-3', write: true,
    description: 'Add, change or delete properties (columns) of a database. Changing a type converts the existing values like the app does. Deleting a property or an option deletes its values.',
    parameters: { type: 'object', required: ['database_id'], properties: {
      database_id: { type: 'string' },
      add: { type: 'array', description: 'New properties, each like a create_database properties item.', items: { type: 'object', required: ['name', 'type'], properties: { name: { type: 'string' }, type: { type: 'string', enum: AI_DB_PROP_TYPES } } } },
      update: { type: 'array', description: 'property (current name or id) plus the fields to change: name (new name), description, type (converts values), and the type fields of a create_database properties item (options = the complete new list, number_format, expression, relation_database_id, two_way, rollup_*, prefix, button_label, button_action).', items: { type: 'object', required: ['property'], properties: { property: { type: 'string' } } } },
      delete: { type: 'array', items: { type: 'string' }, description: 'Names or ids of properties to delete.' } } },
    prep(a) {
      const dbp = aiDb(a.database_id, { structure: true })
      for (const k of ['add', 'update', 'delete']) if (a[k] != null && !Array.isArray(a[k])) throw aiErr(`${k} must be a list.`)
      const adds = a.add || [], ups = a.update || [], dels = a.delete || []
      if (!adds.length && !ups.length && !dels.length) throw aiErr('Nothing to change: give add, update or delete.')
      // 바꾼 뒤의 모습을 사본에 만들어 확인한다(속성 이름 · 식 · 롤업이 서로를 가리킬 수 있다)
      const after = cloneJson(dbp.db.props)
      const c = { dbId: dbp.id, props: after, names: new Set(after.map((p) => p.name)) }
      const lines = [], ops = []
      const gone = dels.map((k) => { const p = aiProp(dbp, k); if (p.type === 'title') throw aiErr('The title property cannot be deleted.'); return p })
      const upd = ups.map((s) => {
        if (!isObj(s)) throw aiErr('Each update must be an object with "property".')
        const p = aiProp(dbp, s.property), x = after.find((q) => q.id === p.id)
        if (gone.includes(p)) throw aiErr(`"${p.name}" is both updated and deleted.`)
        const name = s.name != null ? str(s.name).trim().slice(0, 100) : null
        if (name != null) { if (!name) throw aiErr('name cannot be empty.'); if (name !== p.name && c.names.has(name)) throw aiErr(`There is already a property named "${name}".`); c.names.delete(p.name); c.names.add(name); x.name = name }
        if (s.type != null && s.type !== p.type) {
          if (p.type === 'title') throw aiErr('The title property keeps its type.')
          if (!AI_DB_PROP_TYPES.includes(s.type)) throw aiErr(`Unknown property type ${JSON.stringify(s.type)}. Use one of: ${AI_DB_PROP_TYPES.join(', ')}.`)
          x.type = s.type
          for (const k of ['format', 'options', ...PROP_EXTRA_KEYS]) delete x[k]
          if (OPTION_TYPES.has(s.type) && OPTION_TYPES.has(p.type)) x.options = cloneJson(p.options)
        }
        aiPropFields(x, s, c, s.type != null && s.type !== p.type && !(OPTION_TYPES.has(s.type) && OPTION_TYPES.has(p.type) && s.options == null))
        if (s.type != null && s.type !== p.type && OPTION_TYPES.has(s.type) && !x.options) x.options = s.type === 'status' ? statusDefault() : []
        return { p, s, x, name }
      })
      const added = adds.map((s) => { const p = aiNewProp(s, c); after.push(p); return { p, s } })
      for (const g of gone) { const i = after.findIndex((q) => q.id === g.id); after.splice(i, 1) }
      aiCheckFormulas(after, after.filter((p) => added.some((x) => x.p === p) || upd.some((u) => u.x === p)))
      for (const { p } of added) lines.push('- ' + tt('추가: {item}', { item: aiPropLine(p) }))
      for (const { p, s, x, name } of upd) {
        const bits = []
        if (name != null && name !== p.name) bits.push(tt('이름 → {name}', { name }))
        if (x.type !== p.type) bits.push(tt('유형 {from} → {to} (값 변환)', { from: aiTypeLabel(p.type), to: aiTypeLabel(x.type) }))
        if (s.options != null && p.options) {
          const lost = p.options.filter((o) => !x.options.some((n) => n.name === o.name))
          const fresh = x.options.filter((o) => !p.options.some((n) => n.name === o.name))
          if (fresh.length) bits.push(tt('옵션 추가: {list}', { list: fresh.map((o) => o.name).join(', ') }))
          if (lost.length) bits.push(tt('옵션 삭제: {list}', { list: lost.map((o) => tt('{name}(값 {n}개)', { name: o.name, n: aiCountRows(dbp, (r) => { const v = r.props && r.props[p.id]; return Array.isArray(v) ? v.includes(o.id) : v === o.id }) })).join(', ') }))
        } else if (s.options != null) bits.push(tt('옵션: {list}', { list: x.options.map((o) => o.name).join(', ') }))
        if (s.number_format != null) bits.push(tt('형식 → {format}', { format: NUM_FORMATS[x.format] }))
        if (s.expression != null) bits.push(tt('식 → {expr}', { expr: '`' + x.expr + '`' }))
        if (s.relation_database_id != null && x.db !== p.db) bits.push(tt('연결 대상 → {db} (지금 값 지워짐)', { db: aiQuote(dbPageOf(x.db) || { title: x.db }) }))
        if (s.two_way != null) bits.push(s.two_way ? tt('양방향') : tt('한쪽 방향(상대 속성 삭제)'))
        if (x.type === 'rollup' && (s.rollup_relation != null || s.rollup_property != null || s.rollup_calc != null)) bits.push(tt('롤업 → {calc}', { calc: ROLLUP_CALCS[x.calc] }))
        if (s.prefix != null) bits.push(tt('접두사 → {prefix}', { prefix: x.prefix || tt('(없음)') }))
        if (s.description != null && (x.desc || '') !== (p.desc || '')) bits.push(x.desc ? tt('설명 → {desc}', { desc: aiClip(x.desc.replace(/\s*\n\s*/g, ' '), 60) }) : tt('설명 지움'))
        lines.push('- ' + tt('고침: {item}', { item: p.name + (bits.length ? ' — ' + bits.join(' · ') : '') }))
      }
      for (const g of gone) lines.push('- ' + tt('삭제: {name} (값 {n}개 지워짐)', { name: g.name, n: aiCountRows(dbp, (r) => !isEmptyVal(r, g)) }))
      const pairs = added.filter(({ p, s }) => p.type === 'relation' && s.two_way).map(({ p }) => p)
      return {
        title: tt('속성 바꾸기'), target: aiQuote(dbp), blocks: aiPrev(lines.join('\n')),
        apply() {
          aiCommit(() => {
            for (const { p } of added) dbp.db.props.push(p)
            for (const p of pairs) pairRelation(dbp, p)
            for (const { p } of added) if (p.type === 'unique_id') assignUniqueIds(dbp, dbRows(dbp), p)
            for (const { p, s, x, name } of upd) {
              if (name != null && name !== p.name) renameProp(dbp, p, name)
              if (x.type !== p.type) { convertProp(dbp, p, x.type); viewsAfterConvert(dbp, p) }
              if (s.options != null) { // 이름으로 맞춘다(유형을 바꾸며 값에서 만든 옵션도 이어받게). 색 · 그룹은 준 것만 바꾼다
                const cur = p.options || [], want = new Map(s.options.map((o) => (isObj(o) ? [str(o.name).trim(), o] : [str(o).trim(), {}])))
                const next = x.options.map((o) => {
                  const m = cur.find((n) => n.name === o.name), w = want.get(o.name) || {}
                  return m ? { ...m, ...(w.color != null ? { color: w.color } : null), ...(w.group != null ? { group: w.group } : null) } : { ...o }
                })
                const lost = cur.filter((n) => !next.some((o) => o.id === n.id))
                p.options = next
                if (p.type === 'status') fixStatusGroups(p.options)
                for (const o of lost) deleteOption(dbp.id, p.id, o.id)
              }
              if (s.number_format != null) p.format = x.format
              if (s.expression != null) p.expr = x.expr
              if (s.relation_database_id != null && x.db !== p.db) setRelationTarget(dbp, p, x.db)
              if (s.two_way === true) pairRelation(dbp, p)
              if (s.two_way === false) unpairRelation(dbp, p, true)
              if (x.type === 'rollup') { p.rel = x.rel; p.target = x.target; p.calc = x.calc }
              if (s.prefix != null) p.prefix = x.prefix
              if (s.description != null) { if (x.desc) p.desc = x.desc; else delete p.desc }
              if (x.type === 'button' && (s.button_label != null || s.button_action != null)) { p.label = x.label; p.action = x.action }
            }
            for (const g of gone) deleteProp(dbp.id, g.id)
            dbCacheClear()
            for (const v of dbAllViews(dbp)) dbViewFix(dbp.db, v)
          })
          return { ok: true, database_id: dbp.id, properties: dbp.db.props.map((p) => aiPropInfo(p, dbp)) }
        },
        done: () => tt('{db}의 속성 바꿈', { db: aiQuote(dbp) }) + ' · ' + [added.length && tt('추가 {n}', { n: added.length }), upd.length && tt('고침 {n}', { n: upd.length }), gone.length && tt('삭제 {n}', { n: gone.length })].filter(Boolean).join(' · '),
        page: () => dbp.id,
      }
    },
  },
  {
    name: 'update_database_views', label: tt('보기 바꾸기'), icon: 'layout-template', write: true,
    description: `Add, change or delete views of a database (types: ${AI_VIEW_TYPES.join(', ')}). A view keeps its own filters, sorts, grouping and hidden properties. Fields you leave out stay as they are; filters and sorts given replace the old ones.`,
    parameters: { type: 'object', required: ['database_id'], properties: {
      database_id: { type: 'string' },
      add: { type: 'array', items: AI_VIEW_ITEM },
      update: { type: 'array', items: { type: 'object', required: ['view'], description: 'view (id or name) plus any fields of an add item to change.', properties: { view: { type: 'string', description: 'View id or name.' } } } },
      delete: { type: 'array', items: { type: 'string' }, description: 'View ids or names.' },
      duplicate: { type: 'array', items: { type: 'string' }, description: 'Views to copy (the copy goes right after the original).' },
      order: { type: 'array', items: { type: 'string' }, description: 'View names or ids in the new tab order (views left out keep their order after these).' } } },
    prep(a) {
      const dbp = aiDb(a.database_id, { structure: true }), views = dbp.db.views
      for (const k of ['add', 'update', 'delete', 'duplicate', 'order']) if (a[k] != null && !Array.isArray(a[k])) throw aiErr(`${k} must be a list.`)
      const adds = a.add || [], ups = a.update || [], dels = a.delete || [], dups = a.duplicate || [], ord = a.order || []
      if (!adds.length && !ups.length && !dels.length && !dups.length && !ord.length) throw aiErr('Nothing to change: give add, update, delete, duplicate or order.')
      const findView = (k) => { const s = str(k).trim(), v = views.find((x) => x.id === s) || views.find((x) => x.name === s); if (!v) throw aiErr(`No view ${JSON.stringify(s)} in "${titleOf(dbp)}". Views: ${views.map((x) => `${x.name} (${x.id})`).join(', ')}.`); return v }
      const gone = dels.map(findView)
      if (views.length - new Set(gone).size + adds.length < 1) throw aiErr('A database keeps at least one view.')
      const upd = ups.map((s) => { if (!isObj(s)) throw aiErr('Each update must be an object with "view".'); const v = findView(s.view); if (gone.includes(v)) throw aiErr(`View "${v.name}" is both updated and deleted.`); return { v, sp: aiViewSpec(dbp, s, v) } })
      const add = adds.map((s) => aiViewSpec(dbp, s, null))
      const dupl = dups.map(findView), order = ord.map(findView)
      const lines = [...dupl.map((v) => '- ' + tt('복제: {item}', { item: v.name })), ...(order.length ? ['- ' + tt('순서: {list}', { list: [...new Set(order)].map((v) => v.name).join(', ') }) + '…'] : []), ...add.map((sp) => '- ' + tt('추가: {item}', { item: aiViewLine(dbp, null, { type: 'table', ...sp }) })), ...upd.map(({ v, sp }) => '- ' + tt('고침: {item}', { item: aiViewLine(dbp, v, sp) })), ...gone.map((v) => '- ' + tt('삭제: {item}', { item: v.name }))]
      return {
        title: tt('보기 바꾸기'), target: aiQuote(dbp), blocks: aiPrev(lines.join('\n')),
        apply() {
          const made = []
          aiCommit(() => {
            for (const { v, sp } of upd) aiApplyView(dbp, v, sp)
            for (const v of dupl) { const nv = { ...cloneJson(v), id: uid('v'), name: tt('{name} (사본)', { name: v.name }) }; dbp.db.views.splice(dbp.db.views.indexOf(v) + 1, 0, nv); made.push(nv) }
            for (const sp of add) { const v = makeView(sp.type || 'table', dbp.db.props); aiApplyView(dbp, v, sp); dbp.db.views.push(v); made.push(v) }
            if (gone.length) dbp.db.views = dbp.db.views.filter((v) => !gone.includes(v))
            if (order.length) { const first = [...new Set(order)].filter((v) => dbp.db.views.includes(v)); dbp.db.views = [...first, ...dbp.db.views.filter((v) => !first.includes(v))] }
          })
          if (gone.length) for (const v of gone) if (DBUI.view.get(dbp.id) === v.id) DBUI.view.delete(dbp.id)
          return { ok: true, database_id: dbp.id, views: dbp.db.views.map((v) => aiViewInfo(dbp, v)), added_view_ids: made.map((v) => v.id) }
        },
        done: () => tt('{db}의 보기 바꿈', { db: aiQuote(dbp) }) + ' · ' + [add.length && tt('추가 {n}', { n: add.length }), dupl.length && tt('복제 {n}', { n: dupl.length }), upd.length && tt('고침 {n}', { n: upd.length }), gone.length && tt('삭제 {n}', { n: gone.length }), order.length && tt('순서', null, 'changed')].filter(Boolean).join(' · '),
        page: () => dbp.id,
      }
    },
  },
])

// ---- 자동화 · 하위 항목/종속성 · 행 다루기 · 행 템플릿 · CSV ----
/** 모델이 준 자동화 → 앱의 자동화(이름 → id). base가 있으면 그것을 고친다 */
function aiAutoSpec(dbp, s, base) {
  if (!isObj(s)) throw aiErr('Each automation must be an object.')
  const out = base ? cloneJson(base) : { id: uid('au'), name: '', trigger: { type: 'add' }, actions: [] }
  const opt = (p, n) => { const o = (p.options || []).find((x) => x.name === String(n) || x.id === n); if (!o) throw aiErr(`"${n}" is not an option of "${p.name}" (${aiOptNames(p)}).`); return o.id }
  if (s.name != null) out.name = str(s.name).slice(0, 120)
  if (s.enabled != null) { if (s.enabled) delete out.off; else out.off = true }
  if (s.trigger != null) {
    if (!isObj(s.trigger) || !['add', 'edit'].includes(s.trigger.type)) throw aiErr('trigger must be {"type": "add"} or {"type": "edit", "property", "to"?}.')
    if (s.trigger.type === 'add') out.trigger = { type: 'add' }
    else {
      const p = aiProp(dbp, s.trigger.property)
      if (READONLY_TYPES.has(p.type) || p.type === 'button') throw aiErr(`"${p.name}" cannot trigger an automation.`)
      out.trigger = { type: 'edit', prop: p.id }
      if (s.trigger.to != null) {
        if (p.type === 'select' || p.type === 'status') out.trigger.to = opt(p, s.trigger.to)
        else if (p.type === 'checkbox') out.trigger.to = s.trigger.to === true || s.trigger.to === 'true'
        else throw aiErr('trigger.to works only with select, status and checkbox properties.')
      }
    }
  }
  if (s.actions != null) {
    if (!Array.isArray(s.actions)) throw aiErr('actions must be a list.')
    out.actions = s.actions.map((x, i) => {
      if (!isObj(x)) throw aiErr(`actions[${i}] must be {"property", "value"} or {"property", "now": true} or {"property", "clear": true}.`)
      const p = aiProp(dbp, x.property)
      if (!autoTypeOk(p.type)) throw aiErr(`An automation cannot set "${p.name}" (${p.type}).`)
      if (x.clear) return { prop: p.id, clear: true }
      if (x.now) { if (p.type !== 'date') throw aiErr('now works only with date properties.'); return { prop: p.id, now: true } }
      const v = x.value
      if (p.type === 'select' || p.type === 'status') return { prop: p.id, value: opt(p, v) }
      if (p.type === 'multi_select') return { prop: p.id, value: (Array.isArray(v) ? v : [v]).map((n) => opt(p, n)) }
      if (p.type === 'checkbox') return { prop: p.id, value: v === true || v === 'true' }
      if (p.type === 'number') { const n = typeof v === 'number' ? v : parseNumPlain(v); if (n == null) throw aiErr(`actions[${i}]: "${p.name}" needs a number.`); return { prop: p.id, value: n } }
      if (p.type === 'date') { const d = parseDateLoose(str(v)); if (!d) throw aiErr(`actions[${i}]: "${p.name}" needs a date (or now: true).`); return { prop: p.id, value: d } }
      if (!str(v)) throw aiErr(`actions[${i}]: give a value (or clear: true).`)
      return { prop: p.id, value: str(v) }
    })
  }
  if (!out.actions.length) throw aiErr('An automation needs at least one action.')
  const t = normAutomations({ props: dbp.db.props, automations: [cloneJson(out)] }).automations
  if (!t || t[0].actions.length !== out.actions.length) throw aiErr('The automation is not valid.')
  return t[0]
}
const aiAutoLine = (dbp, a) => { const i = aiAutoInfo({ db: { ...dbp.db, automations: [a] } })[0]; return `${i.name || tt('이름 없음')} — ${i.trigger.type === 'add' ? tt('행 추가 시') : i.trigger.to != null ? tt('{prop} = {to} 바뀔 때', { prop: i.trigger.property, to: i.trigger.to }) : tt('{prop} 바뀔 때', { prop: i.trigger.property })} → ${i.actions.map((x) => `${x.property} ${x.clear ? tt('비우기') : x.now ? '= ' + tt('지금') : '= ' + aiShow(null, x.value)}`).join(', ')}${i.enabled ? '' : ' ' + tt('(꺼짐)')}` }

aiAddTools([
  {
    name: 'update_database_automations', label: tt('자동화 바꾸기'), icon: 'workflow', write: true,
    description: 'Add, change, turn on/off or delete automations of a database: when a row is added, or when a property changes (optionally to a given option / checkbox state), set other properties of that row.',
    parameters: { type: 'object', required: ['database_id'], properties: {
      database_id: { type: 'string' },
      add: { type: 'array', items: { type: 'object', properties: {
        name: { type: 'string' }, enabled: { type: 'boolean' },
        trigger: { type: 'object', description: '{"type": "add"} or {"type": "edit", "property": "Status", "to": "Done"} (to: option name for select/status, true/false for checkbox; leave out for any change).' },
        actions: { type: 'array', items: { type: 'object' }, description: '[{"property": "Done date", "now": true}, {"property": "Owner", "value": "Kim"}, {"property": "Note", "clear": true}]. Values: option names, true/false, numbers, dates, text.' } } } },
      update: { type: 'array', items: { type: 'object', description: 'Like add, plus "automation": its id or name. Fields left out stay.' } },
      delete: { type: 'array', items: { type: 'string' }, description: 'Automation ids or names.' } } },
    prep(a) {
      const dbp = aiDb(a.database_id, { structure: true }), list = dbp.db.automations || []
      const find = (k) => { const x = list.find((q) => q.id === str(k)) || list.find((q) => q.name === str(k)); if (!x) throw aiErr(`No automation ${JSON.stringify(str(k))}. read_page on the database lists them.`); return x }
      const adds = (a.add || []).map((s) => aiAutoSpec(dbp, s, null))
      const upd = (a.update || []).map((s) => { const base = find(s.automation); return { base, next: aiAutoSpec(dbp, s, base) } })
      const gone = (a.delete || []).map(find)
      if (!adds.length && !upd.length && !gone.length) throw aiErr('Nothing to change: give add, update or delete.')
      const lines = [...adds.map((x) => '- ' + tt('추가: {item}', { item: aiAutoLine(dbp, x) })), ...upd.map((x) => '- ' + tt('고침: {item}', { item: aiAutoLine(dbp, x.next) })), ...gone.map((x) => '- ' + tt('삭제: {item}', { item: x.name || tt('이름 없음') }))]
      return {
        title: tt('자동화 바꾸기'), target: aiQuote(dbp), blocks: aiPrev(lines.join('\n')),
        apply() {
          aiCommit(() => {
            let l = (dbp.db.automations || []).filter((x) => !gone.some((g) => g.id === x.id))
            l = l.map((x) => { const u = upd.find((y) => y.base.id === x.id); return u ? u.next : x })
            dbp.db.automations = [...l, ...adds]
            normAutomations(dbp.db)
          })
          return { ok: true, database_id: dbp.id, automations: aiAutoInfo(dbp) }
        },
        done: () => tt('{db}의 자동화 바꿈', { db: aiQuote(dbp) }),
        page: () => dbp.id,
      }
    },
  },
  {
    name: 'update_database_features', label: tt('하위 항목 · 종속성'), icon: 'route', write: true,
    description: 'Turn on or off sub-items (rows nested under a parent row) and dependencies (rows blocked by other rows, with automatic date shifting) for a database. Turning one on adds a pair of self-relation properties (or uses an existing one); afterwards set parents / blockers with update_database_rows on those properties.',
    parameters: { type: 'object', required: ['database_id'], properties: {
      database_id: { type: 'string' },
      subitems: { type: 'object', properties: { enabled: { type: 'boolean' }, relation_property: { type: 'string', description: 'Existing self-relation to use as "parent" (default: a new pair).' }, remove_properties: { type: 'boolean', description: 'When turning off, also delete the relation pair.' } } },
      dependencies: { type: 'object', properties: { enabled: { type: 'boolean' }, relation_property: { type: 'string', description: 'Existing self-relation to use as "blocked by".' }, shift: { type: 'string', enum: DEP_SHIFTS.map((x) => x[0]), description: 'When a row\'s dates move: shift blocked rows only if they overlap, keep the gap, or never.' }, weekends: { type: 'boolean', description: 'Count weekends when shifting.' }, date_property: { type: 'string' }, remove_properties: { type: 'boolean' } } } } },
    prep(a) {
      const dbp = aiDb(a.database_id, { structure: true }), bits = []
      const plan = []
      for (const [kind, key] of [['subitems', 'subitems'], ['deps', 'dependencies']]) {
        const s = a[key]
        if (s == null) continue
        if (!isObj(s)) throw aiErr(`${key} must be an object.`)
        const on = kind === 'subitems' ? !!subCfg(dbp) : !!depCfg(dbp), want = s.enabled == null ? on : !!s.enabled
        let pick = ''
        if (s.relation_property != null) {
          const p = aiProp(dbp, s.relation_property)
          if (!hierCandidates(dbp, kind).includes(p)) throw aiErr(`"${p.name}" cannot be used: it must be a relation of this database to itself, not already used by the other feature.`)
          pick = p.id
        }
        let date = null
        if (kind === 'deps' && s.date_property != null) { const p = aiProp(dbp, s.date_property); if (p.type !== 'date') throw aiErr('date_property must be a date property.'); date = p.id }
        if (kind === 'deps' && s.shift != null && !DEP_SHIFTS.some(([k]) => k === s.shift)) throw aiErr(`shift must be ${DEP_SHIFTS.map((x) => x[0]).join(', ')}.`)
        plan.push({ kind, on, want, pick, remove: !!s.remove_properties, shift: s.shift, weekends: s.weekends, date })
        bits.push(tt('{feature} {state}', { feature: kind === 'subitems' ? tt('하위 항목') : tt('종속성'), state: want ? (on ? tt('설정', null, 'feature') : tt('켜기')) : on ? tt('끄기') + (s.remove_properties ? tt('(속성 삭제)') : '') : tt('꺼져 있음') }))
      }
      if (!plan.length) throw aiErr('Give subitems or dependencies.')
      return {
        title: tt('하위 항목 · 종속성'), target: `${aiQuote(dbp)} · ${bits.join(' · ')}`,
        apply() {
          aiCommit(() => {
            for (const x of plan) {
              if (x.want && !x.on) hierEnable(dbp, x.kind, x.pick)
              if (!x.want && x.on) hierDisable(dbp, x.kind, x.remove)
              if (x.want && x.kind === 'deps' && dbp.db.deps) { if (x.shift) dbp.db.deps.shift = x.shift; if (x.weekends != null) dbp.db.deps.weekends = !!x.weekends; if (x.date) dbp.db.deps.date = x.date }
            }
            dbCacheClear()
          })
          return { ok: true, database_id: dbp.id, ...aiDbExtrasInfo(dbp), properties: dbp.db.props.map((p) => p.name) }
        },
        done: () => `${aiQuote(dbp)} · ${bits.join(' · ')}`,
        page: () => dbp.id,
      }
    },
  },
  {
    name: 'database_row_actions', label: tt('행 옮기기 · 복제'), icon: 'rows-3', write: true,
    description: 'Reorder rows (manual order, used by views without sorts), duplicate rows (with their sub-items), or apply a row template to existing rows (fills empty values and an empty body).',
    parameters: { type: 'object', required: ['database_id', 'action', 'row_ids'], properties: {
      database_id: { type: 'string' }, action: { type: 'string', enum: ['move', 'duplicate', 'apply_template'] },
      row_ids: { type: 'array', items: { type: 'string' } },
      after_row_id: { type: 'string', description: 'move: put the rows after this row.' },
      position: { type: 'string', enum: ['start', 'end'], description: 'move: to the start or end (when after_row_id is not given).' },
      template: { type: 'string', description: 'apply_template: template id or name.' } } },
    prep(a) {
      const dbp = aiDb(a.database_id), act = str(a.action)
      const rows = [...new Set(aiStrs(a.row_ids))].map((id) => { const r = pageById(id); if (!r || r.parent !== dbp.id || r.tpl) throw aiErr(`No row ${JSON.stringify(id)} in "${titleOf(dbp)}".`); return r })
      if (!rows.length) throw aiErr('row_ids is empty.')
      let after = null, tpl = null
      if (act === 'move') {
        if (str(a.after_row_id)) { after = pageById(str(a.after_row_id)); if (!after || after.parent !== dbp.id || after.tpl || rows.includes(after)) throw aiErr('after_row_id must be another row of this database.') }
        else if (!['start', 'end'].includes(a.position)) throw aiErr('move needs after_row_id or position (start | end).')
      } else if (act === 'apply_template') { tpl = aiRowTemplate(dbp, a.template); if (!tpl || tpl === 'none') throw aiErr('apply_template needs template.') }
      else if (act !== 'duplicate') throw aiErr('action must be move, duplicate or apply_template.')
      const label = { move: tt('행 옮기기'), duplicate: tt('행 복제'), apply_template: tt('템플릿 적용') }[act]
      return {
        title: label, target: `${aiQuote(dbp)} · ${rows.slice(0, 4).map(aiQuote).join(', ')}${rows.length > 4 ? ' ' + tt('외 {n}개', { n: rows.length - 4 }) : ''}` + (after ? ' → ' + tt('{block} 뒤', { block: aiQuote(after) }) : act === 'move' ? ' → ' + (a.position === 'start' ? tt('맨 앞', null, 'place') : tt('맨 끝', null, 'place')) : '') + (tpl ? ` · ${aiQuote(pageById(tpl))}` : ''),
        note: act === 'move' && dbp.db.views.some((v) => v.sorts.length) ? tt('정렬이 있는 보기에서는 순서가 정렬을 따릅니다') : undefined,
        apply() {
          let made = []
          aiCommit(() => {
            if (act === 'move') {
              let ref = after
              if (!ref) { const rest = dbRows(dbp).filter((r) => !rows.includes(r)); if (rest.length) { if (a.position === 'start') { moveRowPage(rows[0].id, rest[0].id, false); ref = rows[0] } else ref = rest[rest.length - 1] } }
              for (const r of rows) { if (ref && ref !== r) moveRowPage(r.id, ref.id, true); ref = r }
            } else if (act === 'duplicate') { for (const r of rows) { const id = dupRowTree(r.id); if (id) made.push(id) } }
            else for (const r of rows) applyTemplate(r, pageById(tpl))
            dbCacheClear()
          })
          return { ok: true, database_id: dbp.id, ...(made.length ? { new_row_ids: made } : null) }
        },
        done: () => tt('{db} · {action} {n}개', { db: aiQuote(dbp), action: label, n: rows.length }),
        page: () => dbp.id,
      }
    },
  },
  {
    name: 'manage_row_templates', label: tt('행 템플릿'), icon: 'layout-template', write: true,
    description: 'Create, duplicate or delete row templates of a database, or set / unset the default template (applied to every new row). A template holds preset property values and a body; change an existing template\'s values with update_database_rows (row_id = template id) and its body with the block tools (page_id = template id).',
    parameters: { type: 'object', required: ['database_id', 'action'], properties: {
      database_id: { type: 'string' }, action: { type: 'string', enum: ['create', 'duplicate', 'delete', 'set_default', 'unset_default'] },
      template: { type: 'string', description: 'Template id or name (not for create).' },
      title: { type: 'string' }, icon: { type: 'string' },
      values: { type: 'object', description: 'create: preset property values (same shapes as add_database_rows).' },
      default: { type: 'boolean', description: 'create: make it the default template.' },
      ...AI_CONTENT_REF } },
    prep(a, ctx) {
      const dbp = aiDb(a.database_id, { structure: true }), act = str(a.action)
      if (act === 'create') {
        const spec = aiRowSpecs(dbp, [{ title: str(a.title).trim() || tt('새 템플릿'), values: a.values }], ctx, false)[0], body = aiContent(a, ctx, { need: false })
        return {
          title: tt('행 템플릿 만들기'), target: `${aiQuote(dbp)} · “${aiClip(spec.values.title, 30)}”${a.default ? ' · ' + tt('기본') : ''}`, blocks: body.length ? body : aiPrev(aiRowsTable(dbp, [spec])),
          apply() {
            const t = newRowPage(dbp.id)
            t.tpl = true
            const icon = aiIcon(a.icon)
            if (icon) t.icon = icon
            if (body.length) t.blocks = cloneJson(body)
            aiCommit(() => { insertRowPage(dbp.id, t); aiSetValues(dbp, t, spec.values, ctx, true); if (a.default) dbp.db.defaultTemplate = t.id; dbCacheClear() })
            return { ok: true, database_id: dbp.id, template_id: t.id }
          },
          done: () => tt('{db}에 행 템플릿 만듦', { db: aiQuote(dbp) }),
          page: (r) => r.template_id,
        }
      }
      const id = aiRowTemplate(dbp, a.template)
      if (!id || id === 'none') throw aiErr('Give template (id or name).')
      const t = pageById(id)
      const label = { duplicate: tt('행 템플릿 복제'), delete: tt('행 템플릿 삭제'), set_default: tt('기본 템플릿으로'), unset_default: tt('기본 템플릿 해제') }[act]
      if (!label) throw aiErr('action must be create, duplicate, delete, set_default or unset_default.')
      return {
        title: label, target: `${aiQuote(dbp)} · ${aiQuote(t)}`, ...(act === 'delete' ? { old: t.blocks.slice(0, 50) } : null),
        apply() {
          let nid = null
          aiCommit(() => {
            if (act === 'duplicate') { const c = { ...cloneJson(t), id: uid('p'), title: tt('{name} (사본)', { name: t.title || tt('제목 없는 템플릿') }), created: nowIso(), updated: nowIso() }; c.blocks = cloneRowBlocks(c.blocks); insertRowPage(dbp.id, c, t.id); nid = c.id }
            else if (act === 'delete') { const doomed = new Set([t.id, ...pageDescendants(t.id).map((q) => q.id)]); purgeRelations(doomed); S.doc.pages = S.doc.pages.filter((q) => !doomed.has(q.id)); if (dbp.db.defaultTemplate === t.id) delete dbp.db.defaultTemplate }
            else if (act === 'set_default') dbp.db.defaultTemplate = t.id
            else delete dbp.db.defaultTemplate
            dbCacheClear()
          })
          return { ok: true, database_id: dbp.id, ...(nid ? { template_id: nid } : null) }
        },
        done: () => `${aiQuote(dbp)} · ${label}`,
        page: () => dbp.id,
      }
    },
  },
  {
    name: 'import_csv', label: tt('CSV 가져오기'), icon: 'upload', write: true,
    description: 'Add rows to a database from CSV text (first line = property names; the Name/이름/제목/Title column becomes the title). Missing properties are created with guessed types. To make a new database from CSV, create_database first (no rows) and import into it.', // i18n-ignore — 모델에 주는 설명(제목 열로 알아보는 열 이름들)
    parameters: { type: 'object', required: ['database_id', 'csv'], properties: { database_id: { type: 'string' }, csv: { type: 'string' } } },
    prep(a) {
      const dbp = aiDb(a.database_id, { structure: true }), table = parseCsv(str(a.csv))
      if (table.length < 2) throw aiErr('The CSV needs a header line and at least one row.')
      const md = [`| ${table[0].map(aiCell).join(' | ')} |`, `| ${table[0].map(() => '---').join(' | ')} |`, ...table.slice(1, 21).map((r) => `| ${table[0].map((_, i) => aiCell(str(r[i]))).join(' | ')} |`)].join('\n') + (table.length > 21 ? '\n\n' + tt('…외 {n}개 행', { n: table.length - 21 }) : '')
      const fresh = !dbRows(dbp).length
      return {
        title: tt('CSV 가져오기'), target: `${aiQuote(dbp)} · ` + tt('행 {n}개', { n: table.length - 1 }), blocks: aiPrev(md),
        apply() {
          const n = importCsv(dbp.id, str(a.csv), { fresh })
          if (!n) throw aiErr('No rows were imported.')
          return { ok: true, database_id: dbp.id, imported: n, properties: dbp.db.props.map((p) => ({ name: p.name, type: p.type })) }
        },
        done: (r) => tt('{db}에 CSV 행 {n}개 가져옴', { db: aiQuote(dbp), n: r.imported }),
        page: () => dbp.id,
      }
    },
  },
])
