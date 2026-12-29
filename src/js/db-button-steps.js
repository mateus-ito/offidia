// ---- 데이터베이스 버튼: 여러 단계 ----------------------------------------------------------
// 노션의 버튼 속성처럼, 누르면 단계를 위에서부터 차례로 실행한다(문서를 바꾸는 단계는 확인 창 사이마다 실행 취소 한 번).
// 모델: 버튼 속성의 action = { steps: [단계…] }
//  단계 공통 { id, type }
//   edit    { target, from?, rel?, db?, where?, whereOp?, sets }   페이지의 속성 바꾸기
//   add     { db, sets }                                           db에 페이지를 추가하고 속성 값을 정한다
//   open    { target: 'this'|'made'|'page'|'url', from?, page?, url?, how?: 'side'|'center'|'full' }
//   confirm { text, ok, cancel }                                   확인 창. 취소하면 뒤 단계는 실행하지 않는다
//   icon    { target, from?, rel?, db?, where?, whereOp?, icon }   페이지 아이콘 바꾸기('' = 지우기)
//  대상(target): 'this' 누른 행 · 'made' 앞 단계(from)가 만든 페이지 · 'rel' 누른 행의 관계형 속성(rel)으로 이어진 행
//               'db' 데이터베이스(db)의 행 중 조건(where: [{ prop, op, value, part? }], whereOp 'and'|'or')에 맞는 것
//  값(sets 항목) { prop, mode?, src?, value?, from?, copy?, fx? }
//   mode(다중 선택·사람·관계형): 없음 = 새 값으로 · 'add' 추가 · 'remove' 제거 · 'toggle' 있으면 빼고 없으면 넣기
//   src: 없음 = 정한 값(value) · 'clear' 비우기 · 'today'·'now' 날짜 · 'this' 관계형에 누른 행 · 'made' 관계형에 from 단계가 만든 페이지
//        'copy' 누른 행의 속성(copy) 값을 옮김 · 'fx' 수식(fx)을 누른 행으로 계산한 값
//   value: 글자류 = 문자열({{속성 이름}}은 누른 행의 값) · 숫자 = "5" | "+1" | "-1" | "=-1" · 선택·상태 = 옵션 id
//          다중 선택·사람·관계형 = id 배열 · 체크박스 = 'true'|'false'|'toggle' · 날짜 = 'YYYY-MM-DD[THH:mm]'
//  예전 모양 { kind: 'set'|'open'|'url', sets, url }은 불러올 때 단계로 바꾼다(예전 다중 선택 값 "옵션 id"는 추가로 동작).
// 버튼 블록(block-button.js)도 같은 단계 · 실행기 · 설정 창을 쓴다. 그때 "이 페이지"(row)는 블록이 있는 페이지이고,
// dbp는 그 페이지가 행일 때만 그 DB다(아니면 null — 누른 행에 기대는 것: 관계형 대상 · 복사 · 수식 · {{속성 이름}}은 건너뛴다).
// 블록에만 있는 단계(insert · newpage)는 ctx.host로 btnBlockStep이 실행한다.
const BTN_SETTABLE = new Set(['title', 'text', 'number', 'select', 'status', 'multi_select', 'date', 'checkbox', 'url', 'email', 'phone', 'person', 'relation'])
const BTN_MULTI = new Set(['multi_select', 'person', 'relation'])
const BTN_STEP_LABEL = { edit: tt('속성 편집'), add: tt('페이지 추가'), open: tt('페이지 · URL 열기'), confirm: tt('확인 창 보이기'), icon: tt('페이지 아이콘 바꾸기') }
const BTN_CHECK = [['true', tt('체크')], ['false', tt('체크 해제')], ['toggle', tt('반대로')]]
const BTN_MODES = [['', tt('새 값으로')], ['add', tt('추가', null, 'button')], ['remove', tt('제거', null, 'button')], ['toggle', tt('토글', null, 'button')]]
const BTN_HOW = [['side', tt('옆 창')], ['center', tt('가운데 창')], ['full', tt('전체 페이지')]]

/** 정규화(문서 정규화에서도 부른다 — 함수 선언만 쓴다) */
function btnNormAction(a) {
  a = isObj(a) ? a : {}
  let steps
  if (Array.isArray(a.steps)) steps = a.steps
  else if (a.kind === 'open') steps = [{ type: 'open', target: 'this' }]
  else if (a.kind === 'url') steps = str(a.url).trim() ? [{ type: 'open', target: 'url', url: a.url }] : []
  else steps = Array.isArray(a.sets) && a.sets.length ? [{ type: 'edit', target: 'this', sets: a.sets }] : []
  const seen = new Set(), out = []
  steps.forEach((s, i) => { const n = btnNormStep(s, i, seen); if (n) out.push(n) })
  return { steps: out }
}
function btnNormStep(s, i, seen) {
  if (!isObj(s) || !['edit', 'add', 'open', 'confirm', 'icon'].includes(s.type)) return null
  let id = str(s.id).slice(0, 40) || 's' + (i + 1)
  while (seen.has(id)) id += '~'
  seen.add(id)
  const n = { id, type: s.type }
  const target = () => {
    n.target = ['this', 'made', 'rel', 'db'].includes(s.target) ? s.target : 'this'
    if (n.target === 'made') n.from = str(s.from)
    if (n.target === 'rel') n.rel = str(s.rel)
    if (n.target === 'db') {
      n.db = str(s.db)
      n.where = (Array.isArray(s.where) ? s.where : []).filter((f) => isObj(f) && str(f.prop) && str(f.op)).slice(0, 20)
        .map((f) => ({ prop: f.prop, op: f.op, value: typeof f.value === 'number' || typeof f.value === 'boolean' ? String(f.value) : str(f.value), ...datePartOf(f) }))
      if (s.whereOp === 'or') n.whereOp = 'or'
    }
  }
  if (s.type === 'edit') { target(); n.sets = btnNormSets(s.sets) }
  else if (s.type === 'add') { n.db = str(s.db); n.sets = btnNormSets(s.sets) }
  else if (s.type === 'open') {
    n.target = ['this', 'made', 'page', 'url'].includes(s.target) ? s.target : 'this'
    if (n.target === 'made') n.from = str(s.from)
    if (n.target === 'page') n.page = str(s.page)
    if (n.target === 'url') n.url = str(s.url).trim().slice(0, 2000)
    if (['side', 'center', 'full'].includes(s.how)) n.how = s.how
  } else if (s.type === 'confirm') { n.text = str(s.text).slice(0, 500); n.ok = str(s.ok).slice(0, 40); n.cancel = str(s.cancel).slice(0, 40) }
  else if (s.type === 'icon') { target(); n.icon = str(s.icon).slice(0, 300) }
  return n
}
function btnNormSets(list) {
  return (Array.isArray(list) ? list : []).filter((x) => isObj(x) && str(x.prop)).slice(0, 60).map((x) => {
    const o = { prop: x.prop }
    if (['add', 'remove', 'toggle'].includes(x.mode)) o.mode = x.mode
    const src = ['clear', 'now', 'today', 'this', 'made', 'copy', 'fx'].includes(x.src) ? x.src : ''
    if (src) o.src = src
    if (src === 'made') o.from = str(x.from)
    else if (src === 'copy') o.copy = str(x.copy)
    else if (src === 'fx') o.fx = str(x.fx).slice(0, 2000)
    else if (!src) o.value = Array.isArray(x.value) ? [...new Set(x.value.filter((v) => typeof v === 'string' && v))] : typeof x.value === 'number' || typeof x.value === 'boolean' ? String(x.value) : str(x.value)
    return o
  })
}
/** 문서를 바꾸는 단계인가(보기 모드·잠긴 페이지에서는 막는다) */
const btnStepChanges = (s) => s.type === 'edit' || s.type === 'add' || s.type === 'icon' || s.type === 'insert' || s.type === 'newpage'
/** edit·icon 단계가 바꿀 페이지가 속한 DB(설정 창에서 고를 속성 목록) */
function btnTargetDb(dbp, steps, s) {
  if (s.target === 'made') { const m = steps.find((x) => x.id === s.from && x.type === 'add'); return m ? dbPageOf(m.db) : null }
  if (s.target === 'rel') { const r = dbp && propById(dbp, s.rel); return r && r.type === 'relation' ? dbPageOf(r.db) : null }
  if (s.target === 'db') return dbPageOf(s.db)
  return dbp
}

// ---- 설명 글(셀의 풍선 도움말 · 속성 메뉴) --------------------------------------------------------
const btnStepNo = (steps, id) => steps.findIndex((x) => x.id === id) + 1
function btnTargetText(dbp, steps, s) {
  if (s.target === 'made') return tt('{n}단계에서 만든 페이지', { n: btnStepNo(steps, s.from) || '?' })
  if (s.target === 'rel') return tt('“{prop}”로 이어진 페이지', { prop: ((dbp && propById(dbp, s.rel)) || {}).name || '?' })
  if (s.target === 'db') { const d = dbPageOf(s.db); return tt('“{db}”의 페이지', { db: d ? titleOf(d) : '?' }) + (s.where && s.where.length ? ' ' + tt('(조건 {n}개)', { n: s.where.length }) : '') }
  if (s.target === 'page') { const q = pageById(s.page); return q ? `“${titleOf(q)}”` : '?' }
  if (s.target === 'url') return s.url || 'URL'
  return tt('이 페이지')
}
function btnValueText(dbp, steps, tdb, set) {
  const t = tdb && propById(tdb, set.prop)
  if (!t) return ''
  switch (set.src) {
    case 'clear': return tt('비우기')
    case 'now': return tt('지금')
    case 'today': return tt('오늘')
    case 'this': return tt('이 페이지')
    case 'made': return tt('{n}단계에서 만든 페이지', { n: btnStepNo(steps, set.from) || '?' })
    case 'copy': return tt('이 페이지의 “{prop}”', { prop: ((dbp && propById(dbp, set.copy)) || {}).name || '?' })
    case 'fx': return '∑ ' + set.fx
  }
  const v = set.value
  if (t.type === 'checkbox') return (BTN_CHECK.find(([k]) => k === v) || BTN_CHECK[0])[1]
  if (t.type === 'date') return v === 'today' ? tt('오늘') : v === 'now' ? tt('지금') : v === 'clear' || !v ? tt('비우기') : fmtDate(v)
  if (OPTION_TYPES.has(t.type) || t.type === 'person') return (Array.isArray(v) ? v : [v]).map((id) => (optOf(t, id) || {}).name).filter(Boolean).join(', ')
  if (t.type === 'relation') return (Array.isArray(v) ? v : [v]).map((id) => titleOf(pageById(id))).join(', ')
  return str(v)
}
function btnSetText(dbp, steps, tdb, set) {
  const t = tdb && propById(tdb, set.prop)
  if (!t) return ''
  const arrow = { add: '+', remove: '−', toggle: '⇄' }[set.mode] || '→'
  return `${t.name} ${arrow} ${btnValueText(dbp, steps, tdb, set)}`
}
function btnStepText(dbp, steps, s) {
  const sets = (tdb) => (s.sets || []).map((x) => btnSetText(dbp, steps, tdb, x)).filter(Boolean).join(', ')
  switch (s.type) {
    case 'edit': return `${btnTargetText(dbp, steps, s)}: ${sets(btnTargetDb(dbp, steps, s)) || tt('바꿀 속성 없음')}`
    case 'add': { const d = dbPageOf(s.db); return tt('“{db}”에 페이지 추가', { db: d ? titleOf(d) : '?' }) + (s.sets.length ? ': ' + sets(d) : '') }
    case 'open': return tt('열기: {target}', { target: btnTargetText(dbp, steps, s) })
    case 'confirm': return tt('확인: “{text}”', { text: s.text || tt('계속하시겠습니까?') })
    case 'icon': return tt('아이콘 {icon}: {target}', { icon: s.icon || tt('지우기'), target: btnTargetText(dbp, steps, s) })
    case 'insert': return tt('템플릿 블록 {n}개', { n: (s.blocks || []).length }) + ' · ' + (s.where === 'above' ? tt('버튼 위에') : tt('버튼 아래에'))
    case 'newpage': return tt('새 하위 페이지 만들기') + (s.title ? `: ${s.title}` : '')
  }
  return ''
}
/** 버튼 칸의 풍선 도움말 */
function buttonHint(p, dbp) {
  const steps = normAction(p.action).steps
  if (!dbp || !steps.length) return tt('동작이 없습니다 — 속성 메뉴에서 정하세요')
  return steps.map((s, i) => `${i + 1}. ${btnStepText(dbp, steps, s)}`).join('\n')
}

// ---- 실행 ---------------------------------------------------------------------------------
let BTN_BUSY = false
async function runDbButton(dbId, rowId, propId) {
  const dbp = dbPageOf(dbId), row = pageById(rowId), p = dbp && propById(dbp, propId)
  if (!row || !p || p.type !== 'button' || BTN_BUSY) return
  const steps = normAction(p.action).steps
  if (!steps.length) {
    if (S.mode === 'edit' && !dbLocked(dbId)) openDbButtonEditor(dbId, propId)
    else toast(tt('버튼 동작이 비어 있습니다. 속성 메뉴에서 정하세요.'))
    return
  }
  if (steps.some(btnStepChanges)) {
    if (S.mode !== 'edit') { toast(tt('값을 바꾸는 버튼은 편집 모드에서 쓸 수 있습니다')); return }
    if (rowId === S.pageId && pageLocked()) { toast(tt('잠긴 페이지입니다. 값을 바꾸려면 잠금을 해제하세요')); return }
  }
  BTN_BUSY = true
  try {
    const r = await btnRun(dbp, row, steps)
    for (const u of r.urls) window.open(u, '_blank', 'noopener')
    if (r.open) btnOpenPage(r.open.id, r.open.how)
    if (r.skipped) toast(tt('{n}개 단계는 대상이 없거나 비어 있어 건너뛰었습니다', { n: r.skipped }), 3500)
    else if (r.made.length && !r.open) toast(tt('페이지 {n}개를 추가했습니다', { n: r.made.length }))
  } finally { BTN_BUSY = false }
}
/** 단계 실행(누른 사람에게 확인 창을 묻는다). 확인 창 사이의 단계들이 실행 취소 한 번.
 *  host: 버튼 블록이면 { page, block, … }(btnBlockStep이 쓴다). dbp는 row가 행이 아니면 null.
 *  반환 { made: [새 행 id], open: { id, how } | null(마지막 열기), urls: [], skipped, stopped } */
async function btnRun(dbp, row, steps, host = null) {
  const ctx = { dbp, row, made: new Map(), skipped: 0, host }
  const out = { made: [], open: null, urls: [], skipped: 0, stopped: false }
  let seg = []
  const flush = () => {
    if (!seg.length) return
    const list = seg
    seg = []
    dbCommit(() => { for (const s of list) btnStep(ctx, s) })
  }
  for (const s of steps) {
    if (s.type === 'confirm') {
      flush()
      const ok = await modal({ title: tt('확인'), body: btnFill(btnSubst(ctx, s.text)) || tt('계속하시겠습니까?'),
        actions: [{ label: s.cancel || tt('취소'), value: false }, { label: s.ok || tt('계속'), value: true, primary: true }] })
      if (!ok) { out.stopped = true; break }
    } else if (s.type === 'open') {
      flush()
      const o = btnOpenTarget(ctx, s)
      if (!o) ctx.skipped++
      else if (o.url) out.urls.push(o.url)
      else out.open = o
    } else seg.push(s)
  }
  flush()
  out.made = [...ctx.made.values()].map((r) => r.id)
  out.skipped = ctx.skipped
  return out
}
/** AI 도구(press_button): 확인 창은 묻지 않고 넘어가고, 열기 단계는 실행하지 않고 알린다. 바꾸기는 commitFn 한 번으로. */
function btnRunQuiet(dbp, row, steps, commitFn, host = null) {
  const ctx = { dbp, row, made: new Map(), skipped: 0, host }, notRun = []
  commitFn(() => {
    for (const s of steps) {
      if (s.type === 'open') { const o = btnOpenTarget(ctx, s); if (o) notRun.push(o.url ? `open link ${o.url}` : `open page ${o.id}`); else ctx.skipped++ }
      else if (s.type !== 'confirm') btnStep(ctx, s)
    }
    dbCacheClear()
  })
  return { made: [...ctx.made.values()].map((r) => r.id), notRun, skipped: ctx.skipped }
}
/** 단계 하나(commit 안에서) */
function btnStep(ctx, s) {
  if (s.type === 'insert' || s.type === 'newpage') { btnBlockStep(ctx, s); return }
  if (s.type === 'add') {
    const tdb = dbPageOf(s.db)
    if (!tdb) { ctx.skipped++; return }
    const nr = newRowPage(tdb.id)
    for (const set of s.sets) btnApplySet(ctx, nr, tdb, set)
    insertRowPage(tdb.id, nr)
    autoOnAdd(tdb.id, nr)
    ctx.made.set(s.id, nr)
    S.expanded.add(tdb.id)
    return
  }
  const rows = s.type === 'edit' ? btnTargets(ctx, s).filter((t) => dbPageOf(t.parent)) : btnTargets(ctx, s) // 속성은 행에만 있다
  if (!rows.length) { ctx.skipped++; return }
  for (const t of rows) {
    if (t !== ctx.row && pageLocked(t)) continue
    if (s.type === 'icon') { t.icon = btnFill(s.icon); t.updated = nowIso(); continue }
    const tdb = dbPageOf(t.parent)
    if (tdb) for (const set of s.sets) btnApplySet(ctx, t, tdb, set)
  }
}
function btnTargets(ctx, s) {
  if (s.target === 'made') { const m = ctx.made.get(s.from); return m ? [m] : [] }
  if (s.target === 'rel') { const r = ctx.dbp && propById(ctx.dbp, s.rel); return r && r.type === 'relation' ? relRows(ctx.row, r).filter(Boolean) : [] }
  if (s.target === 'db') {
    const tdb = dbPageOf(s.db)
    if (!tdb) return []
    const conds = (s.where || []).map((f) => [propById(tdb, f.prop), f]).filter(([p, f]) => p && filterActive(f))
    if (!conds.length) return dbRows(tdb)
    const hit = (r) => (s.whereOp === 'or' ? conds.some(([p, f]) => matchFilter(r, p, f)) : conds.every(([p, f]) => matchFilter(r, p, f)))
    return dbRows(tdb).filter(hit)
  }
  return ctx.row ? [ctx.row] : []
}
function btnOpenTarget(ctx, s) {
  if (s.target === 'url') {
    const whole = /^\s*\{\{[^{}]+\}\}\s*$/.test(s.url)
    const url = safeHref(btnSubst(ctx, s.url, !whole))
    return url && !/[{}]/.test(url) ? { url } : null
  }
  const q = s.target === 'made' ? ctx.made.get(s.from) : s.target === 'page' ? pageById(s.page) : ctx.row
  return q && !isTrashed(q.id) ? { id: q.id, how: s.how || '' } : null
}
/** 페이지 열기: 행이면 옆 창·가운데 창·전체 페이지, 아니면 그 페이지로 */
function btnOpenPage(id, how) {
  const q = pageById(id)
  if (!q) return
  if (!isRowPage(q) || how === 'full') { go(id); return }
  if (S.pageId === id) return
  openRow(id, { dbId: q.parent, viewId: '', mode: how || '' })
}
/** {{속성 이름}} → 누른 행의 값. enc면 URL 안에 넣을 수 있게 부호화한다. */
function btnSubst(ctx, s, enc = false) {
  return str(s).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, name) => {
    const x = ctx.dbp && ctx.row && ctx.dbp.db.props.find((q) => q.name === name)
    if (!x) return m
    const v = valText(ctx.row, x)
    return enc ? encodeURIComponent(v) : v
  })
}
/** 값 하나를 행 t(데이터베이스 tdb)에 적는다 */
function btnApplySet(ctx, t, tdb, set) {
  const tp = propById(tdb, set.prop)
  if (!tp || !BTN_SETTABLE.has(tp.type)) return
  const multi = BTN_MULTI.has(tp.type)
  if (set.src === 'clear') { setPropVal(t, tp, multi ? [] : null); return }
  const r = btnResolve(ctx, t, tp, set)
  if (!r) return
  if (multi) {
    const cur = tp.type === 'relation' ? relIds(t, tp) : Array.isArray(t.props && t.props[tp.id]) ? t.props[tp.id] : []
    const list = (r.list || []).filter((id) => (tp.type === 'relation' ? (pageById(id) || {}).parent === tp.db : tp.type === 'person' ? !!personById(id) : !!optOf(tp, id)))
    const mode = set.mode || r.mode || ''
    const nv = mode === 'add' ? [...cur, ...list.filter((x) => !cur.includes(x))]
      : mode === 'remove' ? cur.filter((x) => !list.includes(x))
        : mode === 'toggle' ? [...cur.filter((x) => !list.includes(x)), ...list.filter((x) => !cur.includes(x))]
          : list
    setPropVal(t, tp, nv)
  } else setPropVal(t, tp, r.value)
}
/** 값의 출처를 풀어 { value } 또는 { list, mode? }로. 적을 수 없으면 null. */
function btnResolve(ctx, t, tp, set) {
  switch (set.src) {
    case 'now': return tp.type === 'date' ? { value: dateStr(new Date(), true) } : null
    case 'today': return tp.type === 'date' ? { value: ymd(new Date()) } : null
    case 'this': return tp.type === 'relation' && ctx.row && tp.db === ctx.row.parent ? { list: [ctx.row.id] } : null
    case 'made': { const m = ctx.made.get(set.from); return tp.type === 'relation' && m && m.parent === tp.db ? { list: [m.id] } : null }
    case 'copy': { const sp = ctx.dbp && propById(ctx.dbp, set.copy); return sp ? btnCopy(ctx.row, ctx.dbp, sp, tp) : null }
    case 'fx': {
      if (!ctx.dbp) return null
      let v
      try { dbCacheClear(); const f = fxCompile(set.fx); if (!f.ast) return null; v = fxEval(f.ast, { row: ctx.row, dbp: ctx.dbp }) } catch { return null }
      return btnFromFx(v, tp)
    }
  }
  const v = set.value
  switch (tp.type) {
    case 'checkbox': return { value: v === 'toggle' ? !propVal(t, tp) : v !== 'false' }
    case 'date': { const now = new Date(); return { value: v === 'clear' || !v ? null : v === 'now' ? dateStr(now, true) : v === 'today' ? ymd(now) : v } }
    case 'number': { // "5"는 그 값으로, "+1"·"-1"은 더하고 빼기, "=-1"은 음수로 정하기
      const s = str(v).trim(), m = /^([+-])\s*(.+)$/.exec(s), n = parseNum(m ? m[2] : s.replace(/^=/, ''))
      if (n == null) return s ? null : { value: null }
      return { value: m ? +((Number(propVal(t, tp)) || 0) + (m[1] === '-' ? -n : n)).toFixed(10) : s.startsWith('=-') ? -Math.abs(n) : n }
    }
    case 'select': case 'status': return { value: optOf(tp, v) ? v : null }
    case 'multi_select': case 'person': case 'relation': return Array.isArray(v) ? { list: v } : { list: v ? [v] : [], mode: 'add' } // 예전 값(옵션 하나)은 추가
    default: return { value: btnFill(btnSubst(ctx, v)) }
  }
}
/** 누른 행의 속성 sp 값을 속성 tp에 맞게 옮긴다 */
function btnCopy(row, dbp, sp, tp) {
  const raw = row.props ? row.props[sp.id] : undefined
  if (sp.type === tp.type) {
    if (tp.type === 'relation' && sp.db === tp.db) return { list: relIds(row, sp) }
    if (tp.type === 'person') return { list: Array.isArray(raw) ? raw.slice() : [] }
    if (tp.type === 'title') return { value: row.title || '' }
    if (['date', 'number', 'checkbox', 'text', 'url', 'email', 'phone'].includes(tp.type)) return { value: raw == null ? null : raw }
  }
  let v
  try { dbCacheClear(); v = fxProp({ row, dbp }, sp) } catch { return null }
  return btnFromFx(v, tp)
}
/** 수식 값(글자 · 수 · 참거짓 · 날짜 · 목록) → 속성 값 */
function btnFromFx(v, tp) {
  const one = (x) => (Array.isArray(x) ? x[0] : x), names = () => fxList(v).map((x) => fxStr(x).trim()).filter(Boolean)
  try {
    switch (tp.type) {
      case 'number': { const x = one(v); if (x == null || x === '') return { value: null }; const n = fxNum(x); return { value: Number.isFinite(n) ? n : null } }
      case 'checkbox': return { value: fxBool(v) }
      case 'date': return { value: fxOut(fxD(one(v))) }
      case 'select': case 'status': { const name = fxStr(one(v)).trim(); return { value: name ? btnOptId(tp, name, tp.type === 'select') : null } }
      case 'multi_select': return { list: names().map((n) => btnOptId(tp, n, true)).filter(Boolean) }
      case 'person': return { list: fxList(v).map((x) => (x instanceof FxPerson ? x.id : (personByName(fxStr(x).trim()) || {}).id)).filter(Boolean) }
      case 'relation': { // 수식의 페이지 값은 id로, 글자는 제목으로 찾는다
        const rows = S.doc.pages.filter((q) => q.parent === tp.db && !q.tpl)
        return { list: fxList(v).map((x) => (x instanceof FxPage ? (x.row.parent === tp.db ? x.row.id : null) : (rows.find((q) => (q.title || '') === fxStr(x).trim()) || {}).id)).filter(Boolean) }
      }
      default: return { value: fxStr(v) }
    }
  } catch { return null }
}
/** 이름으로 옵션 id. create면 없을 때 만든다(선택 · 다중 선택). */
function btnOptId(tp, name, create) {
  const o = (tp.options || []).find((x) => x.name === name)
  if (o) return o.id
  if (!create) return null
  if (!Array.isArray(tp.options)) tp.options = []
  const id = uid('o')
  tp.options.push({ id, name: name.slice(0, 100), color: nextOptColor(tp) })
  return id
}

// ---- 페이지 id 옮기기(가져오기 · 복제 · 템플릿) · 속성 이름 바꾸기 · 지우기를 따라가기 ---------------------------
/** 버튼 단계가 가리키는 DB · 페이지 · 값 목록(관계형 행 id)을 fn(id) → 새 id('' = 없앰)로 옮긴 사본. 예전 모양은 페이지를 가리키지 않는다. */
function btnRemapAction(a, fn) {
  if (!isObj(a) || !Array.isArray(a.steps)) return a
  return { ...a, steps: btnRemapSteps(a.steps, fn) }
}
/** 단계 목록의 사본(버튼 블록의 actions도 같은 모양). blk: 버튼 블록이 넣을 템플릿 블록 하나를 고친 사본을 돌려주는 함수(없으면 그대로) */
function btnRemapSteps(steps, fn, blk = null) {
  return steps.map((s) => {
    if (!isObj(s)) return s
    const n = { ...s }
    for (const k of ['db', 'page', 'parent']) if (typeof n[k] === 'string' && n[k]) n[k] = fn(n[k])
    if (Array.isArray(n.sets)) n.sets = n.sets.map((x) => (isObj(x) && Array.isArray(x.value) ? { ...x, value: x.value.map((v) => (typeof v === 'string' ? fn(v) : v)).filter(Boolean) } : x))
    if (blk && Array.isArray(n.blocks)) n.blocks = n.blocks.map((t) => (isObj(t) ? blk(t) : t))
    return n
  })
}
/** DB 속성 목록에서 버튼만 옮긴 사본(없으면 그대로) */
const btnRemapProps = (props, fn) => (Array.isArray(props) && props.some((x) => isObj(x) && x.type === 'button') ? props.map((x) => (isObj(x) && x.type === 'button' ? { ...x, action: btnRemapAction(x.action, fn) } : x)) : props)
/** renameProp에서: 같은 DB 버튼의 {{이름}} · prop("이름")이 새 이름을 따라간다(그 DB 행 페이지의 버튼 블록도) */
function btnRenameProp(dbp, old, name) {
  const re = (s) => str(s).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, n) => (n === old ? `{{${name}}}` : m))
  const fix = (steps) => {
    for (const s of steps) {
      if (!isObj(s)) continue
      if (s.type === 'open' && s.url) s.url = re(s.url)
      if (s.type === 'confirm' && s.text) s.text = re(s.text)
      for (const set of s.sets || []) {
        if (set.fx) set.fx = fxRenameProp(set.fx, old, name)
        if (typeof set.value === 'string' && set.value.includes('{{')) set.value = re(set.value)
      }
    }
  }
  for (const x of dbp.db.props) {
    if (x.type !== 'button' || !isObj(x.action)) continue
    x.action = normAction(x.action)
    fix(x.action.steps)
  }
  for (const q of S.doc.pages) if (q.parent === dbp.id) for (const b of btnBlocksOf(q)) fix(b.actions)
}
/** 페이지의 버튼 블록(단계가 있는 것) */
const btnBlocksOf = (q) => (Array.isArray(q.blocks) ? q.blocks.filter((b) => isObj(b) && b.type === 'button' && Array.isArray(b.actions)) : [])
/** deleteProp에서: 지운 속성을 쓰던 버튼 값 · 조건을 걷어 낸다(어느 DB의 버튼이든, 버튼 블록도) */
function btnDropProp(dbId, propId) {
  const clean = (d, steps) => { // d: "이 페이지"의 DB(버튼 블록이 행 밖에 있으면 null)
    for (const s of steps) {
      if (!isObj(s)) continue
      const tdb = s.type === 'add' ? dbPageOf(s.db) : s.type === 'edit' ? btnTargetDb(d, steps, s) : null
      if (tdb && tdb.id === dbId && s.sets) s.sets = s.sets.filter((set) => set.prop !== propId)
      if (d && d.id === dbId && s.sets) s.sets = s.sets.filter((set) => !(set.src === 'copy' && set.copy === propId))
      if (s.target === 'db' && s.db === dbId && s.where) s.where = s.where.filter((f) => f.prop !== propId)
      if (s.target === 'rel' && d && d.id === dbId && s.rel === propId) s.target = 'this'
    }
  }
  for (const d of S.doc.pages) {
    if (d.db) for (const x of d.db.props) {
      if (x.type !== 'button' || !isObj(x.action)) continue
      x.action = normAction(x.action)
      clean(d, x.action.steps)
    }
    for (const b of btnBlocksOf(d)) clean(dbPageOf(d.parent) || null, b.actions)
  }
}

// ---- 설정 창 ----------------------------------------------------------------------------------
const btnSel = (value, opts, on, cls) => {
  const s = h('select', { class: cls || null, onchange: () => on(s.value) }, opts.map(([v, t]) => h('option', { value: v }, t)))
  s.value = opts.some(([v]) => v === value) ? value : opts[0] ? opts[0][0] : ''
  return s
}
const btnInp = (value, ph, on, cls = '') => {
  const i = h('input', { type: 'text', class: cls || null, placeholder: ph, spellcheck: 'false', oninput: () => on(i.value) })
  i.value = value || ''
  return i
}
const btnBtn = (label, on, cls = 'mini', title = null) => h('button', { type: 'button', class: cls, title, onclick: on }, label)
const btnPathName = (p) => [...ancestors(p), p].map((q) => titleOf(q)).join(' / ')
const btnDbList = () => S.doc.pages.filter((q) => q.db && !isTrashed(q.id)).map((q) => [q.id, btnPathName(q)])
/** 버튼 속성 설정: 버튼 글자 · 단계(추가 · 순서 · 삭제 · 단계마다의 대상과 값) */
function openDbButtonEditor(dbId, propId) {
  const dbp0 = dbPageOf(dbId), p0 = dbp0 && propById(dbp0, propId)
  if (!p0 || p0.type !== 'button' || S.mode !== 'edit' || $('.modal-back')) return
  closeMenu(); closePop(); hideFmt()
  let label = str(p0.label)
  const labelIn = btnInp(label, p0.name, (v) => { label = v })
  btnStepsDialog({
    title: tt('버튼 설정 — {name}', { name: p0.name }),
    head: [h('div', { class: 'bcfg-row' }, h('span', { class: 'dbb-lb' }, tt('버튼 글자')), labelIn)],
    steps: normAction(p0.action).steps, dbId, kinds: ['edit', 'add', 'open', 'confirm', 'icon'], focus: labelIn,
    onSave: (steps) => {
      const d = dbPageOf(dbId), p = d && propById(d, propId)
      if (!p) return
      const action = btnNormAction({ steps })
      commit(() => { const x = propById(dbPageOf(dbId), propId); if (x) { x.label = label.trim(); x.action = action } })
      rebuildPop()
    },
  })
}
/** 단계 설정 창(버튼 속성 · 버튼 블록이 함께 쓴다).
 *  o.dbId: "이 페이지"가 속한 DB — 버튼 속성은 그 DB, 버튼 블록은 블록이 있는 페이지가 행일 때 그 DB('' = 행이 아닌 페이지)
 *  o.block: 버튼 블록(열기 단계에 "이 페이지"가 없고, 열기 방식의 기본은 전체 페이지)
 *  o.kinds: 추가 단추에 보일 단계(차례대로) · o.extra: 블록에만 있는 단계 { 유형: { label, make(), render(s, i, args, ui) } }
 *  o.head: 제목 아래 줄들 · o.focus: 처음 초점 · o.onSave(steps, arg): 창을 닫은 뒤 부른다(arg는 ui.save(arg)로 넘긴 값) */
function btnStepsDialog(o) {
  const dbId = o.dbId || '', block = !!o.block, extra = o.extra || {}
  const draft = { steps: JSON.parse(JSON.stringify(o.steps || [])) }
  const D = () => (dbId ? dbPageOf(dbId) : null)
  const sel = btnSel, inp = btnInp, btn = btnBtn
  const stepLabel = (t) => (extra[t] ? extra[t].label : BTN_STEP_LABEL[t])
  const newId = () => { let n = draft.steps.length + 1, id; do id = 's' + n++; while (draft.steps.some((x) => x.id === id)); return id }
  const firstDb = () => dbId || (btnDbList()[0] || [''])[0]
  const MAKE = {
    edit: () => (D() ? { type: 'edit', target: 'this', sets: [] } : { type: 'edit', target: 'db', db: firstDb(), where: [], sets: [] }),
    add: () => ({ type: 'add', db: firstDb(), sets: [] }),
    open: () => {
      const a = draft.steps.filter((x) => x.type === 'add').pop()
      return a ? { type: 'open', target: 'made', from: a.id } : block ? { type: 'open', target: 'page', page: '' } : { type: 'open', target: 'this' }
    },
    confirm: () => ({ type: 'confirm', text: '', ok: '', cancel: '' }),
    icon: () => ({ type: 'icon', target: 'this', icon: '' }),
  }
  const make = (t) => (extra[t] ? extra[t].make() : MAKE[t]())
  const list = h('div', { class: 'dbb-steps' })
  /** 앞 단계 중 페이지를 만드는 것(대상 · 값의 "만든 페이지") */
  const addsBefore = (i) => draft.steps.slice(0, i).filter((x) => x.type === 'add')
  const targetOpts = (i, type, kinds) => {
    const dbp = D(), out = []
    if (type === 'edit' ? dbp : type === 'icon' || !block) out.push(['this', tt('이 페이지')]) // 행이 아닌 페이지에는 속성이 없다
    for (const a of addsBefore(i)) out.push(['made:' + a.id, tt('{n}단계에서 만든 페이지', { n: draft.steps.indexOf(a) + 1 })])
    if (dbp && kinds.includes('rel')) for (const r of dbp.db.props.filter((x) => x.type === 'relation')) out.push(['rel:' + r.id, tt('“{prop}”로 이어진 페이지', { prop: r.name })])
    if (kinds.includes('db')) out.push(['db', tt('데이터베이스의 페이지…')])
    if (kinds.includes('page')) out.push(['page', tt('다른 페이지…')])
    if (kinds.includes('url')) out.push(['url', 'URL'])
    return out
  }
  const targetKey = (s) => (s.target === 'made' ? 'made:' + s.from : s.target === 'rel' ? 'rel:' + s.rel : s.target)
  const setTarget = (s, k) => {
    delete s.from; delete s.rel; delete s.db; delete s.where; delete s.whereOp; delete s.page; delete s.url
    if (k.startsWith('made:')) { s.target = 'made'; s.from = k.slice(5) }
    else if (k.startsWith('rel:')) { s.target = 'rel'; s.rel = k.slice(4) }
    else { s.target = k; if (k === 'db') { s.db = firstDb(); s.where = [] } }
  }
  /** 조건 목록(대상 = 데이터베이스의 페이지) */
  const whereEl = (s) => {
    const tdb = dbPageOf(s.db), box = h('div', { class: 'dbb-where' })
    if (!tdb) return box
    const props = tdb.db.props.filter((x) => x.type !== 'button' && FILTER_OPS[opKind(x)])
    s.where = s.where || []
    s.where.forEach((f, j) => {
      const p = propById(tdb, f.prop)
      const ops = p ? FILTER_OPS[opKind(p)] : []
      const row = h('div', { class: 'dbb-cond' }, h('span', { class: 'dbb-lb' }, j ? (s.whereOp === 'or' ? tt('또는') : tt('그리고')) : tt('조건')),
        sel(f.prop, props.map((x) => [x.id, x.name]), (v) => { s.where[j] = newFilterCond(propById(tdb, v)); paint() }),
        p && hasDatePart(p, f.op) && sel(f.part || '', DATE_PARTS, (v) => { if (v) f.part = v; else delete f.part }),
        sel(f.op, ops.map(([k, l]) => [k, l]), (v) => { f.op = v; paint() }))
      if (p && !NO_VALUE_OPS.has(f.op)) {
        const k = opKind(p)
        if (k === 'option' || k === 'multi') row.append(sel(f.value, [['', tt('— 옵션 —')], ...propOpts(p).map((o) => [o.id, o.name || ' '])], (v) => { f.value = v }))
        else if (k === 'date') { const di = h('input', { type: 'date', onchange: () => { f.value = di.value } }); di.value = datePart(f.value) || ''; row.append(di) }
        else row.append(inp(f.value, tt('값'), (v) => { f.value = v }, 'dbb-val'))
      }
      row.append(btn('×', () => { s.where.splice(j, 1); paint() }, 'mini', tt('조건 삭제')))
      box.append(row)
    })
    const acts = h('div', { class: 'dbb-cond' }, props.length ? btn(tt('+ 조건 추가'), () => { s.where.push(newFilterCond(props[0])); paint() }, 'mini add') : null)
    if (s.where.length > 1) acts.append(sel(s.whereOp || 'and', [['and', tt('모두 맞는 페이지')], ['or', tt('하나라도 맞는 페이지')]], (v) => { if (v === 'or') s.whereOp = 'or'; else delete s.whereOp; paint() }))
    if (!s.where.length) acts.append(h('span', { class: 'dbb-hint' }, tt('조건이 없으면 모든 페이지를 바꿉니다')))
    box.append(acts)
    return box
  }
  /** 값 고르기(속성 하나) */
  const setEl = (i, s, tdb, set, j) => {
    const dbp = D(), t = propById(tdb, set.prop)
    const settable = tdb.db.props.filter((x) => BTN_SETTABLE.has(x.type))
    const row = h('div', { class: 'dbb-set' })
    row.append(sel(t ? set.prop : '', [...(t ? [] : [['', tt('(없는 속성)')]]), ...settable.map((x) => [x.id, x.name])], (v) => { s.sets[j] = btnDefaultSet(propById(tdb, v)); paint() }, 'dbb-prop'))
    if (!t) { row.append(btn('×', () => { s.sets.splice(j, 1); paint() }, 'mini', tt('삭제'))); return row }
    if (BTN_MULTI.has(t.type) && set.src !== 'clear') row.append(sel(set.mode || '', BTN_MODES, (v) => { if (v) set.mode = v; else delete set.mode; paint() }, 'dbb-mode'))
    // 출처(누른 행에 기대는 것은 "이 페이지"가 행일 때만)
    const srcs = [['', tt('값', null, 'button')]]
    if (t.type === 'date') srcs.push(['today', tt('오늘(누른 날)')], ['now', tt('지금(시간 포함)')])
    if (t.type === 'relation') {
      if (dbp && t.db === dbId) srcs.push(['this', tt('이 페이지')])
      for (const a of addsBefore(i)) if (a.db === t.db) srcs.push(['made:' + a.id, tt('{n}단계에서 만든 페이지', { n: draft.steps.indexOf(a) + 1 })])
    }
    if (dbp) srcs.push(['copy', tt('이 페이지의 속성 값')], ['fx', tt('수식')])
    srcs.push(['clear', tt('비우기')])
    const srcKey = set.src === 'made' ? 'made:' + set.from : set.src || ''
    row.append(sel(srcKey, srcs, (v) => {
      for (const k of ['src', 'from', 'copy', 'fx', 'value']) delete set[k]
      if (v.startsWith('made:')) { set.src = 'made'; set.from = v.slice(5) }
      else if (v === 'copy') { set.src = 'copy'; set.copy = (dbp.db.props.find((x) => x.type === t.type && x.type !== 'button') || dbp.db.props.find((x) => x.type !== 'button') || {}).id || '' }
      else if (v === 'fx') { set.src = 'fx'; set.fx = '' }
      else if (v) set.src = v
      else Object.assign(set, btnDefaultSet(t), { prop: t.id, mode: set.mode })
      if (!set.mode) delete set.mode
      paint()
    }, 'dbb-src'))
    // 값
    if (set.src === 'copy' && dbp) row.append(sel(set.copy, dbp.db.props.filter((x) => x.type !== 'button').map((x) => [x.id, x.name]), (v) => { set.copy = v }, 'dbb-val'))
    else if (set.src === 'fx' && dbp) {
      const msg = h('span', { class: 'dbb-fxmsg' })
      const check = () => { const r = formulaCheck(dbp, set.fx); msg.className = 'dbb-fxmsg' + (r.error ? ' err' : ''); msg.textContent = set.fx.trim() ? (r.error ? '⚠ ' + r.error : r.sample ? '= ' + r.sample : '') : '' }
      row.append(inp(set.fx, tt('예: prop("이름")'), (v) => { set.fx = v; check() }, 'dbb-val dbb-fx'), msg)
      check()
    } else if (!set.src) row.append(btnValueInput(tdb, t, set, paint, inp, sel, btn, !!dbp))
    row.append(btn('×', () => { s.sets.splice(j, 1); paint() }, 'mini', tt('삭제')))
    return row
  }
  const setsEl = (i, s, tdb) => {
    const box = h('div', { class: 'dbb-sets' })
    if (!tdb) { box.append(h('span', { class: 'dbb-hint' }, tt('데이터베이스를 고르세요'))); return box }
    s.sets.forEach((set, j) => box.append(setEl(i, s, tdb, set, j)))
    const settable = tdb.db.props.filter((x) => BTN_SETTABLE.has(x.type))
    if (settable.length) box.append(btn(tt('+ 속성 추가'), () => {
      const used = new Set(s.sets.map((x) => x.prop))
      const x = settable.find((q) => !used.has(q.id) && (s.type === 'add' || q.type !== 'title')) || settable[0]
      s.sets.push(btnDefaultSet(x)); paint()
    }, 'mini add'))
    return box
  }
  const ui = { paint: () => paint(), save: (arg) => save(arg), sel, inp, btn }
  const stepEl = (s, i) => {
    const dbp = D(), args = h('div', { class: 'dbb-args' })
    if (extra[s.type]) extra[s.type].render(s, i, args, ui)
    else if (s.type === 'edit' || s.type === 'icon') {
      args.append(h('div', { class: 'dbb-line' }, h('span', { class: 'dbb-lb' }, tt('대상')), sel(targetKey(s), targetOpts(i, s.type, ['rel', 'db']), (v) => { setTarget(s, v); paint() })))
      if (s.target === 'db') args.append(h('div', { class: 'dbb-line' }, h('span', { class: 'dbb-lb' }, tt('데이터베이스')), sel(s.db, btnDbList(), (v) => { s.db = v; s.where = []; paint() })), whereEl(s))
      if (s.type === 'edit') args.append(setsEl(i, s, btnTargetDb(dbp, draft.steps, s)))
      else {
        const shown = h('span', { class: 'dbb-icon' }, s.icon ? iconNode(s.icon) : tt('(아이콘 지우기)'))
        args.append(h('div', { class: 'dbb-line' }, h('span', { class: 'dbb-lb' }, tt('아이콘')), shown,
          btn(tt('고르기…'), (e) => openEmojiPicker(e.currentTarget, (em) => { s.icon = em; paint() }, { onRemove: () => { s.icon = ''; paint() } }), 'mini lnk')))
      }
    } else if (s.type === 'add') {
      args.append(h('div', { class: 'dbb-line' }, h('span', { class: 'dbb-lb' }, tt('데이터베이스')), sel(s.db, [...(dbPageOf(s.db) ? [] : [['', tt('데이터베이스 선택…')]]), ...btnDbList()], (v) => { s.db = v; s.sets = []; paint() })),
        setsEl(i, s, dbPageOf(s.db)))
    } else if (s.type === 'open') {
      const line = h('div', { class: 'dbb-line' }, h('span', { class: 'dbb-lb' }, tt('열 페이지')), sel(targetKey(s), targetOpts(i, 'open', ['page', 'url']), (v) => { setTarget(s, v); if (v === 'page') s.page = ''; if (v === 'url') s.url = ''; paint() }))
      if (s.target === 'page') line.append(sel(s.page, [['', tt('페이지 선택…')], ...S.doc.pages.filter((q) => !q.tpl && !isTrashed(q.id)).map((q) => [q.id, btnPathName(q)])], (v) => { s.page = v }))
      if (s.target === 'url') line.append(inp(s.url, dbp ? tt('https://… 또는 {{속성 이름}}') : 'https://…', (v) => { s.url = v }, 'dbb-url'))
      else if (block) line.append(sel(s.how || 'full', BTN_HOW, (v) => { if (v === 'full') delete s.how; else s.how = v })) // 버튼 블록: 보기가 없으니 기본은 전체 페이지
      else line.append(sel(s.how || '', [['', tt('보기의 열기 방식')], ...BTN_HOW], (v) => { if (v) s.how = v; else delete s.how }))
      args.append(line)
      if (s.target === 'url' && dbp) args.append(h('div', { class: 'dbb-hint' }, tt('{{속성 이름}}은 누른 행의 값으로 바뀝니다. 예: https://example.com/search?q={{이름}}')))
    } else if (s.type === 'confirm') {
      const ta = h('textarea', { rows: '2', placeholder: tt('계속하시겠습니까?'), oninput: () => { s.text = ta.value } })
      ta.value = s.text || ''
      args.append(h('div', { class: 'dbb-line' }, h('span', { class: 'dbb-lb' }, tt('메시지')), ta),
        h('div', { class: 'dbb-line' }, h('span', { class: 'dbb-lb' }, tt('단추')), inp(s.ok, tt('계속'), (v) => { s.ok = v }), inp(s.cancel, tt('취소'), (v) => { s.cancel = v })),
        h('div', { class: 'dbb-hint' }, tt('취소를 누르면 뒤의 단계는 실행하지 않습니다')))
    }
    const move = (d) => { const j = i + d; if (j < 0 || j >= draft.steps.length) return; draft.steps.splice(j, 0, draft.steps.splice(i, 1)[0]); paint() }
    return h('div', { class: 'bcfg-step dbb-step', dataset: { step: s.id, type: s.type } },
      h('div', { class: 'hd' }, h('span', { class: 'no' }, String(i + 1)), h('b', null, stepLabel(s.type)),
        h('span', { style: 'flex:1' }),
        btn(svgIcon('arrow-up'), () => move(-1), 'mini', tt('위로')),
        btn(svgIcon('arrow-down'), () => move(1), 'mini', tt('아래로')),
        btn(svgIcon('copy'), () => { const c = JSON.parse(JSON.stringify(s)); c.id = newId(); draft.steps.splice(i + 1, 0, c); paint() }, 'mini', tt('복제')),
        btn(svgIcon('x'), () => { draft.steps.splice(i, 1); paint() }, 'mini', tt('단계 삭제'))),
      args)
  }
  const paint = () => {
    const keep = box.scrollTop
    list.replaceChildren(...draft.steps.map(stepEl))
    if (!draft.steps.length) list.append(h('p', { class: 'dbb-hint' }, tt('아직 동작이 없습니다. 아래에서 단계를 추가하세요. 단계는 위에서부터 차례로 실행됩니다.')))
    addRow.replaceChildren(...o.kinds.filter((k) => (k !== 'add' && k !== 'edit') || btnDbList().length).map((k) =>
      btn('＋ ' + stepLabel(k), () => { draft.steps.push({ id: newId(), ...make(k) }); paint(); list.lastChild && list.lastChild.scrollIntoView({ block: 'nearest' }) }, 'mini add')))
    box.scrollTop = keep
  }
  const close = () => back.remove()
  const save = (arg) => { close(); o.onSave(draft.steps, arg) }
  const addRow = h('div', { class: 'bcfg-row bcfg-adds' })
  const box = h('div', { class: 'modal bcfg dbb', role: 'dialog', 'aria-modal': 'true' },
    h('h2', null, o.title), ...(o.head || []),
    h('div', { class: 'bcfg-sec' }, tt('누르면 실행할 동작 — 위에서부터 차례로')),
    list, addRow,
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: close }, tt('취소')), h('button', { type: 'button', class: 'primary', onclick: () => save() }, tt('저장'))))
  const back = h('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === back) close() },
    onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() } } }, box)
  paint()
  document.body.append(back)
  if (o.focus) { o.focus.focus(); if (o.focus.select) o.focus.select() }
  return { close, draft }
}
/** 속성을 처음 고를 때의 값 */
function btnDefaultSet(t) {
  if (!t) return { prop: '', value: '' }
  if (OPTION_TYPES.has(t.type) && t.type !== 'multi_select') return { prop: t.id, value: (t.options[0] || {}).id || '' }
  if (BTN_MULTI.has(t.type)) return { prop: t.id, value: [] }
  if (t.type === 'checkbox') return { prop: t.id, value: 'true' }
  if (t.type === 'date') return { prop: t.id, src: 'today' }
  return { prop: t.id, value: '' }
}
/** 정한 값 입력: 유형마다 */
/** rowVars: {{속성 이름}}을 쓸 수 있다("이 페이지"가 행) */
function btnValueInput(tdb, t, set, paint, inp, sel, btn, rowVars = true) {
  if (t.type === 'checkbox') return sel(BTN_CHECK.some(([k]) => k === set.value) ? set.value : 'true', BTN_CHECK, (v) => { set.value = v }, 'dbb-val')
  if (t.type === 'select' || t.type === 'status') return sel(set.value, [['', tt('— 옵션 —')], ...(t.options || []).map((o) => [o.id, o.name || ' '])], (v) => { set.value = v }, 'dbb-val')
  if (t.type === 'date') {
    const di = h('input', { type: 'date', class: 'dbb-val', onchange: () => { set.value = di.value } })
    di.value = DATE_RE.test(str(set.value)) ? str(set.value).slice(0, 10) : ''
    return di
  }
  if (BTN_MULTI.has(t.type)) {
    if (!Array.isArray(set.value)) set.value = set.value ? [set.value] : []
    const all = t.type === 'relation' ? S.doc.pages.filter((q) => q.parent === t.db && !q.tpl && !isTrashed(q.id)).map((q) => ({ id: q.id, name: titleOf(q) })) : propOpts(t).map((o) => ({ id: o.id, name: o.name || ' ' }))
    const name = (id) => (all.find((x) => x.id === id) || {}).name || '?'
    const wrap = h('span', { class: 'dbb-chips' }, set.value.map((id, k) => h('span', { class: 'dbb-chip' }, name(id), btn('×', () => { set.value.splice(k, 1); paint() }, 'x'))))
    const rest = all.filter((x) => !set.value.includes(x.id))
    if (rest.length) wrap.append(sel('', [['', t.type === 'relation' ? tt('+ 페이지…') : t.type === 'person' ? tt('+ 사람…') : tt('+ 옵션…')], ...rest.map((x) => [x.id, x.name])], (v) => { if (v) { set.value.push(v); paint() } }, 'dbb-add'))
    else if (!set.value.length) wrap.append(h('span', { class: 'dbb-hint' }, tt('고를 것이 없습니다')))
    return wrap
  }
  return inp(set.value, t.type === 'number' ? tt('값 또는 +1') : rowVars ? tt('글자 · {{속성 이름}}') : tt('글자 ({tag} 사용 가능)', { tag: BTN_DATE_TAG }), (v) => { set.value = v }, 'dbb-val')
}
