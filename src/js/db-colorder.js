// ---- 열 순서 (보기별) ----------------------------------------------------------------
/** 보기의 order(속성 id 배열) 순서로 늘어놓은 속성. order에 없는 속성(나중에 추가된 것)은 DB 순서대로 뒤에 붙는다. */
function orderedProps(dbp, view) {
  const all = dbp.db.props, o = view && Array.isArray(view.order) ? view.order : null
  if (!o || !o.length) return all
  const pos = new Map(o.map((id, i) => [id, i]))
  if (view.type === 'list' && !pos.has('title')) pos.set('title', -1) // 목록에서 제목 자리를 정한 적이 없으면 맨 앞
  return [...all.filter((p) => pos.has(p.id)).sort((a, b) => pos.get(a.id) - pos.get(b.id)), ...all.filter((p) => !pos.has(p.id))]
}
/** 이 보기에서 속성을 ref의 앞/뒤로 옮긴다(commit 안에서 부른다). */
function moveCol(dbId, viewId, propId, refId, after) {
  const d = dbPageOf(dbId), v = viewOf(dbId, viewId)
  if (!d || !v || propId === refId || viewLocked(dbId, viewId)) return
  const ids = orderedProps(d, v).map((p) => p.id).filter((id) => id !== propId)
  const i = ids.indexOf(refId)
  if (i < 0) return
  ids.splice(after ? i + 1 : i, 0, propId)
  v.order = ids
}
/** 순서를 따로 정한 보기에 속성을 끼워 넣었을 때: 기준 속성 옆에 오게 한다. */
function orderInsert(dbId, viewId, propId, refId, after) {
  const v = viewId && viewOf(dbId, viewId)
  if (v && Array.isArray(v.order) && v.order.length) moveCol(dbId, viewId, propId, refId, !!after)
}
function normalizeViewExtras(out, ids) {
  if (Array.isArray(out.wrapCols)) out.wrapCols = [...new Set(out.wrapCols.filter((id) => ids.has(id)))]
  if (!Array.isArray(out.wrapCols) || !out.wrapCols.length) delete out.wrapCols
  delete out.statusChecks // 예전 이름(95128ef에서 지움) — 지금은 statusCheck
  if (Array.isArray(out.statusCheck)) out.statusCheck = [...new Set(out.statusCheck.filter((id) => ids.has(id)))]
  if (!Array.isArray(out.statusCheck) || !out.statusCheck.length) delete out.statusCheck
  if (!ids.has(out.freezeCol)) delete out.freezeCol
  if (Array.isArray(out.order)) { const seen = new Set(); out.order = out.order.filter((x) => ids.has(x) && !seen.has(x) && seen.add(x)) }
  if (!Array.isArray(out.order) || !out.order.length) delete out.order
  if (out.open !== 'center' && out.open !== 'full') delete out.open // 기본은 옆 창
}
/** 표 머리글을 끌어 열 순서 바꾸기 */
function bindColDrag(th, dbId, viewId, propId) {
  th.addEventListener('pointerdown', (e) => {
    if (e.target.classList.contains('rz') || viewLocked(dbId, viewId)) return
    const table = th.closest('.db-table')
    dbDrag(e, {
      ghost: () => { const d = dbPageOf(dbId), p = d && propById(d, propId); return p ? p.name : '' },
      locate: (x, y, line) => {
        const ths = Array.from(table.querySelectorAll('.db-thead .db-th[data-prop]'))
        if (!ths.length) return null
        let ref = ths[ths.length - 1], after = true
        for (const t of ths) { const b = t.getBoundingClientRect(); if (x < b.left + b.width / 2) { ref = t; after = false; break } }
        const b = ref.getBoundingClientRect(), tb = table.getBoundingClientRect()
        line.hidden = false
        Object.assign(line.style, { left: Math.round((after ? b.right : b.left) - 2) + 'px', top: b.top + 'px', width: '3px', height: Math.max(b.height, Math.min(tb.bottom, innerHeight) - b.top) + 'px' })
        return { ref: ref.dataset.prop, after }
      },
      drop: (t) => { resizedAt = Date.now(); if (t.ref !== propId) dbCommit(() => moveCol(dbId, viewId, propId, t.ref, t.after)) },
    })
  })
}
/** 보기 설정의 "속성 표시" 줄: ⋮⋮ 손잡이를 끌어 순서 바꾸기(팝오버는 열린 채로). 표시된 속성 ↔ 숨긴 속성으로 넘겨 놓으면 표시 여부도 바뀐다 */
function propOrderRow(label, dbId, viewId, propId, shown) {
  label.dataset.prop = propId
  label.dataset.shown = shown ? '1' : ''
  const grip = h('span', { class: 'grip', title: tt('끌어서 순서 바꾸기') }, '⋮⋮')
  grip.addEventListener('click', (e) => e.preventDefault())
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    const box = label.parentNode
    let target = null
    const clear = () => { for (const r of box.querySelectorAll('.ptog')) r.classList.remove('drop-before', 'drop-after') }
    const move = (ev) => {
      clear(); target = null
      const rows = Array.from(box.querySelectorAll('.ptog')).filter((r) => propId !== 'title' || r.dataset.shown) // 제목은 숨길 수 없으니 표시된 속성 안에서만 옮긴다
      let ref = rows[rows.length - 1], after = true
      for (const [i, r] of rows.entries()) {
        const b = r.getBoundingClientRect(), next = rows[i + 1]
        if (ev.clientY < b.top + b.height / 2) { ref = r; after = false; break }
        // 묶음의 마지막 줄: 다음 묶음과의 가운데까지는 이 줄 뒤
        if (next && next.dataset.shown !== r.dataset.shown && ev.clientY < (b.bottom + next.getBoundingClientRect().top) / 2) { ref = r; break }
      }
      if (!ref || ref === label) return
      ref.classList.add(after ? 'drop-after' : 'drop-before')
      target = { ref: ref.dataset.prop, after, shown: !!ref.dataset.shown }
    }
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
      label.classList.remove('dragging'); clear()
      if (target) popCommit(() => {
        moveCol(dbId, viewId, propId, target.ref, target.after)
        const v = viewOf(dbId, viewId)
        if (v && target.shown !== shown) v.hidden = target.shown ? v.hidden.filter((x) => x !== propId) : [...v.hidden, propId]
      })
    }
    label.classList.add('dragging')
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  })
  label.prepend(grip)
  return label
}

