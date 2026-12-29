// ---- 양식 보기 ------------------------------------------------------------------------
// 구성(편집) 모드: 질문으로 쓸 속성·순서·문구·설명·필수. 작성 모드: 값을 넣고 제출하면 행이 하나 추가된다.
function formCfg(dbp, view) {
  const f = isObj(view.form) ? view.form : {}
  const ok = (p) => p && editableProp(p)
  const fields = Array.isArray(f.fields) ? f.fields.filter((q) => ok(propById(dbp, q.prop))).map((q) => ({ ...q }))
    : dbp.db.props.filter(ok).map((p) => ({ prop: p.id, ...(p.type === 'title' ? { required: true } : {}) }))
  return { ...f, title: str(f.title), desc: str(f.desc), fields }
}
function formState(dbId, viewId) {
  const k = dbId + ':' + viewId
  if (!VX.form.has(k)) VX.form.set(k, { mode: 'build', vals: {}, errs: {}, done: false, last: null })
  return VX.form.get(k)
}
function formEdit(dbId, viewId, fn, opts) {
  if (viewLocked(dbId, viewId)) return
  commit(() => { const d = dbPageOf(dbId), v = viewOf(dbId, viewId); if (!d || !v) return; const f = formCfg(d, v); fn(f, d); v.form = f }, opts)
}
/** 글자 입력: 바뀌면 바로 모델에 넣되 화면은 다시 그리지 않는다(다음 칸을 누르던 포커스가 사라지지 않게) */
function formText(input, dbId, viewId, cur, apply) {
  const run = () => { if (input.value !== cur()) formEdit(dbId, viewId, (f) => apply(f, input.value), { render: false }) }
  input.addEventListener('change', run)
  input.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); run(); input.blur() } })
  return input
}
const formDraftEmpty = (v) => v == null || v === false || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)
/** 속성 하나의 입력 위젯. vals[속성 id]에 초안 값을 둔다(옵션 id · 불 · 날짜 글자 · 그 밖은 입력한 글자). */
function formWidget(p, vals, { disabled = false, onEnter = null } = {}) {
  const id = p.id
  const put = (v) => { if (formDraftEmpty(v)) delete vals[id]; else vals[id] = v }
  if (hasOptions(p)) {
    const multi = p.type === 'multi_select'
    const box = h('div', { class: 'fm-opts', role: 'group' })
    const paintAll = () => { for (const b of box.children) { const on = multi ? (vals[id] || []).includes(b.dataset.opt) : vals[id] === b.dataset.opt; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false') } }
    for (const o of p.options) {
      box.append(h('button', { class: 'fm-opt', type: 'button', disabled, dataset: { opt: o.id }, onclick: () => {
        if (multi) { const cur = Array.isArray(vals[id]) ? vals[id] : []; put(cur.includes(o.id) ? cur.filter((x) => x !== o.id) : [...cur, o.id]) }
        else put(vals[id] === o.id ? null : o.id)
        paintAll()
      } }, h('span', { class: 'fm-mk' + (multi ? ' sq' : '') }), pill(o, p.type === 'status')))
    }
    if (!p.options.length) box.append(h('span', { class: 'faint' }, tt('옵션이 없습니다. 속성에서 옵션을 추가하세요.')))
    paintAll()
    return box
  }
  if (p.type === 'checkbox') {
    const ck = h('input', { type: 'checkbox', disabled })
    ck.checked = !!vals[id]
    ck.addEventListener('change', () => put(ck.checked))
    return h('label', { class: 'fm-ck' }, ck, ' ' + tt('예'))
  }
  if (p.type === 'relation') { // 관계형: 대상 데이터베이스의 행을 여럿 고른다(초안 = 행 id 배열)
    const t = dbPageOf(p.db), rows = t ? dbRows(t).slice(0, 300) : []
    const box = h('div', { class: 'fm-opts fm-rel', role: 'group' })
    const paintAll = () => { for (const b of box.children) { const on = (Array.isArray(vals[id]) ? vals[id] : []).includes(b.dataset.opt); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false') } }
    for (const r of rows) {
      box.append(h('button', { class: 'fm-opt', type: 'button', disabled, dataset: { opt: r.id }, onclick: () => {
        const cur = Array.isArray(vals[id]) ? vals[id] : []
        put(cur.includes(r.id) ? cur.filter((x) => x !== r.id) : [...cur, r.id])
        paintAll()
      } }, h('span', { class: 'fm-mk sq' }), h('span', { class: 'db-rel' }, pageIcon(r), ' ', r.title || tt('제목 없음'))))
    }
    if (!rows.length) box.append(h('span', { class: 'faint' }, t ? tt('연결할 행이 없습니다.') : tt('연결할 데이터베이스가 없습니다. 속성에서 대상을 고르세요.')))
    paintAll()
    return box
  }
  if (p.type === 'files') { // 파일: 올리거나(이 HTML 파일에 담는다) 링크로 추가(초안 = 파일 목록)
    const box = h('div', { class: 'fm-files' })
    const paint = () => {
      const cur = normFiles(vals[id])
      const link = h('input', { class: 'fm-in', type: 'text', disabled, placeholder: tt('https://… 주소를 넣고 Enter (링크로 추가)'), spellcheck: 'false' })
      link.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229 || e.key !== 'Enter') return
        e.preventDefault()
        const src = safeFileSrc(link.value)
        if (!src) { if (link.value.trim()) toast(tt('쓸 수 없는 주소입니다')); else if (onEnter) onEnter(); return }
        put([...normFiles(vals[id]), { name: fileNameOf(src), src }]); paint()
      })
      box.replaceChildren(
        h('div', { class: 'db-files' }, cur.map((f, i) => h('span', { class: 'db-file' }, svgIcon('paperclip'), ' ', f.name, disabled ? null : h('b', { class: 'x', title: tt('빼기'), role: 'button', onclick: () => { put(normFiles(vals[id]).filter((_, k) => k !== i)); paint() } }, ' ×')))),
        h('button', { class: 'fm-btn fm-upload', type: 'button', disabled, onclick: () => pickAnyFiles(async (fl) => { const add = await readFileEntries(fl); if (add.length) { put([...normFiles(vals[id]), ...add]); paint() } }) }, ico(tt('⤒ 파일 올리기'))),
        link)
    }
    paint()
    return box
  }
  if (p.type === 'date') { // 날짜: 시작, 그리고 (＋ 끝 날짜를 누르면) 끝 — 끝을 넣으면 기간 '시작/끝'
    const r = dateRange(vals[id]) || { start: '', end: '' }
    const a = h('input', { class: 'fm-in', type: 'date', disabled, value: datePart(r.start), 'aria-label': tt('날짜') })
    const b = h('input', { class: 'fm-in fm-end', type: 'date', disabled, value: datePart(r.end), 'aria-label': tt('끝 날짜') })
    const sync = () => put(a.value ? a.value + (b.value && b.value > a.value ? '/' + b.value : '') : '')
    const more = h('button', { class: 'fm-btn fm-add-end', type: 'button', disabled, onclick: () => { more.replaceWith(h('span', { class: 'faint' }, svgIcon('arrow-right')), b); b.focus() } }, ico(tt('＋ 끝 날짜')))
    for (const x of [a, b]) {
      x.addEventListener('input', sync)
      x.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter() } })
    }
    return h('div', { class: 'fm-range' }, a, ...(r.end ? [h('span', { class: 'faint' }, svgIcon('arrow-right')), b] : [more]))
  }
  const kind = opKind(p)
  const type = kind === 'date' ? 'date' : { url: 'url', email: 'email', phone: 'tel' }[p.type] || 'text'
  const input = h('input', { class: 'fm-in', type, disabled, value: str(vals[id]), spellcheck: 'false', inputmode: kind === 'number' ? 'decimal' : null,
    placeholder: kind === 'number' ? tt('숫자') : p.type === 'url' ? 'https://' : p.type === 'email' ? 'name@example.com' : kind === 'date' ? null : tt('답변 입력') })
  input.addEventListener('input', () => put(input.value))
  input.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter() } })
  return input
}
/** 초안 값 → 속성 값. 반환 { v } 또는 { err } */
function formValue(p, draft) {
  if (formDraftEmpty(draft)) return { v: null }
  if (hasOptions(p) || p.type === 'checkbox') return { v: draft }
  if (p.type === 'relation' && Array.isArray(draft)) return { v: draft }
  if (p.type === 'files' && Array.isArray(draft)) return { v: normFiles(draft) }
  if (p.type === 'date' && dateRange(draft) && dateRange(draft).end) return { v: normDateVal(draft) }
  const raw = String(draft).trim(), kind = opKind(p)
  if (kind === 'number') { const n = /^[-+]?[\d,.\s₩$%]+$/.test(raw) ? parseNum(raw, p.format) : null; return n == null ? { err: tt('숫자를 입력하세요') } : { v: n } }
  if (kind === 'date') { const d = parseDateLoose(raw); return d ? { v: d } : { err: tt('날짜를 입력하세요') } }
  if (p.type === 'email' && !/^[^@\s]+@[^@\s]+$/.test(raw)) return { err: tt('이메일 주소를 확인하세요') }
  if (p.type === 'title') return { v: raw }
  const v = fromText(p, raw)
  return { v: v == null ? raw : v }
}
function submitForm(dbId, viewId) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
  if (!dbp || !view || S.mode !== 'edit') return
  const st = formState(dbId, viewId), f = formCfg(dbp, view), errs = {}, out = []
  for (const q of f.fields) {
    const p = propById(dbp, q.prop), r = formValue(p, st.vals[p.id])
    if (r.err) errs[p.id] = r.err
    else if (r.v == null && q.required) errs[p.id] = p.type === 'checkbox' ? tt('체크해야 제출할 수 있습니다') : tt('필수 질문입니다')
    else if (r.v != null) out.push([p.id, r.v])
  }
  st.errs = errs
  if (Object.keys(errs).length) { refreshForm(dbId); const bad = document.querySelector('.fm-full .fm-field.err, ' + dbRootSel(dbId, viewId) + ' .fm-field.err'); if (bad) { bad.scrollIntoView({ block: 'center' }); const i = bad.querySelector('input,button'); if (i) i.focus({ preventScroll: true }) } return }
  const row = newRowPage(dbId)
  st.vals = {}; st.done = true; st.last = row.id
  commit(() => { const d = dbPageOf(dbId); for (const [pid, v] of out) setPropVal(row, propById(d, pid), v); templateForNewRow(d, row, null); insertRowPage(dbId, row); autoOnAdd(dbId, row) }) // 기본 템플릿: 답하지 않은 속성과 본문만 채운다
  refreshForm(dbId, true)
  toast(tt('제출했습니다 — 행이 추가되었습니다'))
}
/** 전체 화면 작성 창이 열려 있으면 그것도 다시 그린다. pageDone: 페이지 쪽은 이미 다시 그려졌다 */
function refreshForm(dbId, pageDone = false) {
  if (!pageDone) refreshDb(dbId, true)
  if (VX.full && VX.full.dbId === dbId) renderFormFull()
}
function focusForm(root) { const i = root && root.querySelector('.fm-field input:not([disabled]), .fm-field button:not([disabled])'); if (i) i.focus({ preventScroll: true }) }
/** 작성 화면(페이지 안 · 전체 화면 공용) */
function formFill(dbp, view, { full = false } = {}) {
  const dbId = dbp.id, viewId = view.id, st = formState(dbId, viewId), f = formCfg(dbp, view), can = S.mode === 'edit'
  const card = h('div', { class: 'fm-card fill' })
  card.append(h('h2', { class: 'fm-title' }, f.title || dbp.title || tt('제목 없는 양식')))
  if (f.desc) card.append(h('p', { class: 'fm-desc' }, f.desc))
  if (st.done) {
    card.append(h('div', { class: 'fm-done', role: 'status' }, h('div', { class: 'ok' }, svgIcon('check')), h('b', null, tt('제출되었습니다')), h('p', { class: 'faint' }, tt('응답이 데이터베이스에 새 행으로 추가되었습니다.')),
      h('div', { class: 'fm-acts' },
        h('button', { class: 'fm-btn primary fm-again', type: 'button', onclick: () => { st.done = false; st.errs = {}; refreshForm(dbId); focusForm(full ? VX.full && VX.full.el : document.querySelector(dbRootSel(dbId, viewId))) } }, tt('하나 더 작성')),
        st.last && pageById(st.last) ? h('button', { class: 'fm-btn', type: 'button', dataset: { row: st.last }, onclick: () => { closeFormFull(); openRow(st.last, { dbId, viewId }) } }, tt('추가된 행 열기')) : null)))
    return card
  }
  if (!f.fields.length) card.append(h('div', { class: 'db-empty' }, tt('질문이 없습니다. 구성 모드에서 질문을 추가하세요.')))
  const submit = () => submitForm(dbId, viewId)
  for (const q of f.fields) {
    const p = propById(dbp, q.prop), err = st.errs[p.id]
    card.append(h('div', { class: 'fm-field' + (err ? ' err' : ''), dataset: { prop: p.id } },
      h('div', { class: 'fm-label' }, q.label || p.name, q.required ? h('span', { class: 'req', title: tt('필수') }, ' *') : null),
      q.desc || p.desc ? h('div', { class: 'fm-help' }, q.desc || p.desc) : null, // 질문 설명이 없으면 속성 설명(이슈 #29)
      formWidget(p, st.vals, { onEnter: can ? submit : null }),
      err ? h('div', { class: 'fm-err', role: 'alert' }, err) : null))
  }
  if (f.fields.length) {
    card.append(h('div', { class: 'fm-acts' },
      h('button', { class: 'fm-btn primary fm-submit', type: 'button', disabled: !can, onclick: submit }, tt('제출')),
      h('button', { class: 'fm-btn', type: 'button', onclick: () => { st.vals = {}; st.errs = {}; refreshForm(dbId) } }, tt('지우기'))))
    if (!can) card.append(h('div', { class: 'fm-note' }, tt('보기 모드에서는 제출할 수 없습니다. '), h('button', { class: 'fm-link', type: 'button', onclick: () => { closeFormFull(); enterEdit() } }, tt('편집 모드로 전환'))))
  }
  return card
}
function formBuild(dbp, view) {
  const dbId = dbp.id, viewId = view.id, f = formCfg(dbp, view)
  const F = () => { const d = dbPageOf(dbId), v = viewOf(dbId, viewId); return d && v ? formCfg(d, v) : { fields: [] } }
  const Q = (pid) => F().fields.find((q) => q.prop === pid) || {}
  const card = h('div', { class: 'fm-card build' })
  card.append(
    formText(h('input', { class: 'fm-title', type: 'text', value: f.title, placeholder: dbp.title || tt('양식 제목'), 'aria-label': tt('양식 제목'), spellcheck: 'false' }), dbId, viewId, () => F().title, (x, v) => { x.title = v }),
    formText(h('input', { class: 'fm-desc', type: 'text', value: f.desc, placeholder: tt('양식 설명 (선택)'), 'aria-label': tt('양식 설명') }), dbId, viewId, () => F().desc, (x, v) => { x.desc = v }))
  const list = h('div', { class: 'fm-qs' })
  f.fields.forEach((q, i) => {
    const p = propById(dbp, q.prop)
    const req = h('input', { type: 'checkbox' })
    req.checked = !!q.required
    req.addEventListener('change', () => formEdit(dbId, viewId, (x) => { const t = x.fields.find((y) => y.prop === p.id); if (t) { if (req.checked) t.required = true; else delete t.required } }, { render: false }))
    const el = h('div', { class: 'fm-q', dataset: { prop: p.id } },
      h('div', { class: 'fm-qh' },
        h('div', { class: 'fm-grip', title: tt('끌어서 순서 바꾸기'), onpointerdown: (e) => onFormGrip(e, dbId, viewId, p.id, el) }, '⋮⋮'),
        h('button', { class: 'fm-qp', type: 'button', title: tt('속성 편집'), onclick: (e) => openPropMenu(dbId, p.id, e.currentTarget, null) }, h('span', { class: 'pi' }, typeIcon(p.type)), p.name),
        h('span', { class: 'sp' }),
        h('label', { class: 'fm-req' }, req, ' ' + tt('필수')),
        i > 0 && h('button', { class: 'fm-x', type: 'button', title: tt('위로'), onclick: () => formEdit(dbId, viewId, (x) => { const k = x.fields.findIndex((y) => y.prop === p.id); if (k > 0) x.fields.splice(k - 1, 0, x.fields.splice(k, 1)[0]) }) }, svgIcon('arrow-up')),
        i < f.fields.length - 1 && h('button', { class: 'fm-x', type: 'button', title: tt('아래로'), onclick: () => formEdit(dbId, viewId, (x) => { const k = x.fields.findIndex((y) => y.prop === p.id); if (k >= 0 && k < x.fields.length - 1) x.fields.splice(k + 1, 0, x.fields.splice(k, 1)[0]) }) }, svgIcon('arrow-down')),
        h('button', { class: 'fm-x', type: 'button', title: tt('질문 빼기 (속성은 남습니다)'), onclick: () => formEdit(dbId, viewId, (x) => { x.fields = x.fields.filter((y) => y.prop !== p.id) }) }, svgIcon('x'))),
      formText(h('input', { class: 'fm-ql', type: 'text', value: str(q.label), placeholder: p.name, 'aria-label': tt('질문 문구') }), dbId, viewId, () => str(Q(p.id).label), (x, v) => { const t = x.fields.find((y) => y.prop === p.id); if (t) { if (v.trim()) t.label = v.trim(); else delete t.label } }),
      // 질문 설명을 비워 두면 속성 설명이 도움말로 보인다(이슈 #29): 자리 표시 글로 알린다
      formText(h('input', { class: 'fm-qd', type: 'text', value: str(q.desc), placeholder: p.desc ? p.desc.replace(/\s*\n\s*/g, ' ') : tt('설명 (선택)'), 'aria-label': tt('질문 설명') }), dbId, viewId, () => str(Q(p.id).desc), (x, v) => { const t = x.fields.find((y) => y.prop === p.id); if (t) { if (v.trim()) t.desc = v.trim(); else delete t.desc } }),
      h('div', { class: 'fm-prev', 'aria-hidden': 'true' }, formWidget(p, {}, { disabled: true })))
    list.append(el)
  })
  if (!f.fields.length) list.append(h('div', { class: 'db-empty' }, tt('질문이 없습니다. 아래에서 질문으로 쓸 속성을 고르세요.')))
  card.append(list, h('button', { class: 'fm-add', type: 'button', onclick: (e) => openFormAdd(dbId, viewId, e.currentTarget) }, ico(tt('+ 질문 추가'))))
  return card
}
function openFormAdd(dbId, viewId, anchor) {
  if (viewLockGuard(dbId, viewId)) return
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
  if (!dbp || !view) return
  const used = new Set(formCfg(dbp, view).fields.map((q) => q.prop))
  const rest = dbp.db.props.filter((p) => editableProp(p) && !used.has(p.id))
  openMenu(anchor.getBoundingClientRect(), [
    { section: tt('질문으로 쓸 속성') },
    ...rest.map((p) => ({ label: p.name, icon: (DB_TYPES[p.type] || {}).icon || '·', action: () => formEdit(dbId, viewId, (x) => { x.fields.push({ prop: p.id }) }) })),
    { label: tt('새 속성으로 질문 만들기'), icon: '+', action: () => {
      const np = { id: uid('c'), name: tt('새 질문'), type: 'text' }
      formEdit(dbId, viewId, (x, d) => { d.db.props.push(np); x.fields.push({ prop: np.id }) })
      const a = document.querySelector(`${dbRootSel(dbId, viewId)} .fm-q[data-prop="${CSS.escape(np.id)}"] .fm-qp`)
      if (a) { a.scrollIntoView({ block: 'nearest' }); openPropMenu(dbId, np.id, a, null); const n = pop && pop.el.querySelector('.pname'); if (n) n.select() }
    } },
  ], { keyboard: true })
}
function onFormGrip(e, dbId, viewId, propId, el) {
  const list = el.parentElement
  dbDrag(e, {
    ghost: () => { const d = dbPageOf(dbId), p = d && propById(d, propId); return p ? p.name : '' },
    locate: (x, y, line) => {
      const qs = Array.from(list.querySelectorAll('.fm-q'))
      let ref = qs[qs.length - 1], after = true
      for (const q of qs) { const b = q.getBoundingClientRect(); if (y < b.top + b.height / 2) { ref = q; after = false; break } }
      const b = ref.getBoundingClientRect()
      showLine(line, b, after ? b.bottom + 5 : b.top - 5)
      return { ref: ref.dataset.prop, after }
    },
    drop: (t) => { if (t.ref !== propId) formEdit(dbId, viewId, (x) => {
      const i = x.fields.findIndex((q) => q.prop === propId)
      if (i < 0) return
      const [q] = x.fields.splice(i, 1)
      const j = x.fields.findIndex((y) => y.prop === t.ref)
      x.fields.splice(j < 0 ? x.fields.length : t.after ? j + 1 : j, 0, q)
    }) },
  })
}
function formView(dbp, view, rows, edit) {
  const body = h('div', { class: 'db-body db-form' })
  if (viewLocked(dbp.id, view.id)) edit = false // 잠김: 양식 구성은 막고 작성만
  const st = formState(dbp.id, view.id), mode = edit ? st.mode : 'fill'
  const setMode = (m) => { st.mode = m; st.done = false; st.errs = {}; refreshDb(dbp.id, true) }
  body.append(h('div', { class: 'fm-bar' },
    edit && h('div', { class: 'seg', role: 'tablist' },
      h('button', { class: 'fm-mode' + (mode === 'build' ? ' on' : ''), type: 'button', dataset: { mode: 'build' }, onclick: () => setMode('build') }, tt('구성')),
      h('button', { class: 'fm-mode' + (mode === 'fill' ? ' on' : ''), type: 'button', dataset: { mode: 'fill' }, onclick: () => setMode('fill') }, tt('작성'))),
    h('span', { class: 'faint' }, tt('응답 {n}개', { n: dbRows(dbp).length })),
    h('span', { class: 'sp' }),
    h('button', { class: 'fm-fullbtn', type: 'button', title: tt('양식만 크게 띄워 작성합니다'), onclick: () => openFormFull(dbp.id, view.id) }, ico(tt('⛶ 전체 화면으로 작성')))))
  body.append(mode === 'build' ? formBuild(dbp, view) : formFill(dbp, view))
  return body
}
function openFormFull(dbId, viewId) {
  closeFormFull(); closePop(); closeMenu()
  const st = formState(dbId, viewId)
  st.done = false
  const el = h('div', { class: 'fm-full', role: 'dialog', 'aria-modal': 'true', 'aria-label': tt('양식 작성'), tabindex: '-1' })
  // 포커스가 창 밖(본문)에 있어도 Esc로 닫히게 문서에서 먼저 받는다
  const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !pop && !menu && !$('.modal-back')) { e.preventDefault(); e.stopPropagation(); closeFormFull() } }
  document.addEventListener('keydown', onKey, true)
  VX.full = { dbId, viewId, el, onKey }
  document.body.append(el)
  renderFormFull()
  el.focus({ preventScroll: true })
  focusForm(el)
}
function renderFormFull() {
  const x = VX.full
  if (!x) return
  const dbp = dbPageOf(x.dbId), view = viewOf(x.dbId, x.viewId)
  if (!dbp || !view) return closeFormFull()
  x.el.replaceChildren(h('button', { class: 'fm-close', type: 'button', title: tt('닫기 (Esc)'), onclick: closeFormFull }, ico(tt('✕ 닫기'))), formFill(dbp, view, { full: true }))
  if (!x.el.contains(document.activeElement)) (x.el.querySelector('.fm-again') || x.el).focus({ preventScroll: true })
}
function closeFormFull() {
  const x = VX.full
  if (!x) return
  VX.full = null
  document.removeEventListener('keydown', x.onKey, true)
  x.el.remove()
  if (dbPageOf(x.dbId)) refreshDb(x.dbId, true)
}

