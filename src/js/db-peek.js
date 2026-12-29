// ---- 행을 옆 창·가운데 창으로 열기 --------------------------------------------------------
// 창 안의 편집기는 본 편집기 그대로다. 창이 열려 있는 동안 지금 페이지(S.pageId)는 그 행이고,
// 편집 영역(ui.scroller)을 창 안으로 옮겨 놓는다 — 블록 편집·슬래시 메뉴·실행 취소가 전체 페이지와 똑같이 동작한다.
// 뒤에 남는 원래 페이지(host)는 따로 그린 화면이다: 데이터베이스는 그대로 조작할 수 있고, 글은 창을 닫아야 편집된다.
// 주소(#p/…)는 원래 페이지에 머문다. 창 상태는 문서에 넣지 않는다(보기의 open 설정만 저장).
let PEEK = null // { rowId, hostId, dbId, viewId, mode: 'side' | 'center', split, el, hostSc, hostPage, bar }
const PEEK_SEEN = new Map() // 행 id → 창으로 열었던 맥락. 실행 취소가 그 행으로 돌아갈 때 전체 페이지 대신 창으로 다시 연다.
const PEEK_W = 'offidia:peek-width'
/** 행 열기. src: 누른 엘리먼트(속한 보기를 찾는다) 또는 { dbId, viewId, focusTitle }. 보기의 "페이지 열기" 설정을 따른다. */
function openRow(rowId, src) {
  const row = pageById(rowId)
  if (!row) return
  let dbId = row.parent, viewId = '', focusTitle = false
  if (src instanceof Element) { const r = src.closest('.db'); if (r) { dbId = r.dataset.db; viewId = r.dataset.view || '' } }
  else if (src) { dbId = src.dbId || dbId; viewId = src.viewId || ''; focusTitle = !!src.focusTitle }
  const view = viewId ? viewOf(dbId, viewId) : null
  const ask = src && !(src instanceof Element) && ['side', 'center', 'full'].includes(src.mode) ? src.mode : '' // 버튼이 정한 열기 방식
  const mode = innerWidth < 760 ? 'full' : ask || (view && view.open) || 'side'
  if (PEEK && PEEK.hostId === rowId) { closePeek(); return }
  if (mode === 'full' || (!PEEK && S.pageId === rowId)) { dropPeek(); go(rowId, { focusTitle }); return }
  endRun(); closeMenu(); closePop(); hideFmt()
  BS.ids = []
  if (!PEEK) PEEK = { hostId: S.pageId }
  Object.assign(PEEK, { rowId, dbId, viewId, mode })
  S.pageId = rowId
  renderAll()
  ui.scroller.scrollTop = 0
  if (focusTitle) focusEditable('title', 'end')
}
/** 창을 화면에서 걷어 낸다(다시 그리지는 않는다). 반환: 뒤 페이지의 스크롤 위치 */
function dropPeek() {
  const p = PEEK
  PEEK = null
  if (!p || !p.split) return 0
  const top = p.hostSc.scrollTop
  moPeekOut(p.el) // 움직임: 창이 그 자리에서 사라진다
  if (p.mode === 'side') moDrawerSpace(p.el, ui.scroller, false)
  moveNode(p.split.parentNode, ui.scroller, p.split) // 편집 영역 안의 틀(동영상 · 플러그인)이 다시 뜨지 않게 옮긴다
  p.split.remove()
  return top
}
function closePeek() {
  if (!PEEK) return
  endRun(); closeMenu(); closePop(); hideFmt()
  BS.ids = []
  const host = PEEK.hostId, top = dropPeek()
  S.pageId = pageById(host) ? host : S.doc.home
  renderAll()
  ui.scroller.scrollTop = top
}
/** renderAll 맨 앞에서: 창 상태를 지금 페이지와 맞춘다(행이 지워졌거나 다른 곳으로 갔으면 닫는다). */
function syncPeek() {
  if (!PEEK) return
  const host = pageById(PEEK.hostId)
  let row = pageById(PEEK.rowId)
  if (!row || !host) { // 행(또는 뒤 페이지)이 사라졌다 → 뒤 페이지로
    if (S.pageId === PEEK.rowId || !pageById(S.pageId)) S.pageId = host ? host.id : S.doc.home
    row = null
  } else if (S.pageId !== PEEK.rowId) {
    const q = pageById(S.pageId)
    if (q && q.id !== host.id && q.parent === row.parent) { PEEK.rowId = q.id; row = q } // 같은 DB의 다른 행(실행 취소 등) → 창 안에서 바꾼다
    else row = null
  }
  if (!row) {
    const back = S.pageId === PEEK.hostId, top = dropPeek()
    if (back) queueMicrotask(() => { ui.scroller.scrollTop = top })
    return
  }
  PEEK_SEEN.set(row.id, { hostId: PEEK.hostId, dbId: PEEK.dbId, viewId: PEEK.viewId, mode: PEEK.mode })
  setHash(PEEK.hostId, true)
  if (!PEEK.split) mountPeek()
  PEEK.el.className = 'peek ' + PEEK.mode
  renderPeekHost()
  renderPeekBar()
}
/** restore 맨 앞에서: 창으로 편집했던 행으로 되돌아가는 실행 취소면 창을 다시 연다. */
function peekBeforeRestore(snap) {
  if (PEEK || snap.pageId === S.pageId) return
  const c = PEEK_SEEN.get(snap.pageId)
  if (c && c.hostId === S.pageId) PEEK = { ...c, rowId: snap.pageId }
}
function mountPeek() {
  const P = PEEK
  P.hostPage = h('article', { class: 'page' })
  P.hostSc = h('div', { class: 'scroller peek-host' }, P.hostPage)
  P.bar = h('div', { class: 'peek-bar' })
  const rz = h('div', { class: 'peek-rz', title: tt('끌어서 너비 조절') })
  const box = h('div', { class: 'peek-box' }, P.bar)
  P.el = h('aside', { class: 'peek ' + P.mode, 'aria-label': tt('행 페이지') }, rz, box)
  P.split = h('div', { class: 'peek-split' }, P.hostSc, P.el)
  const w = Number(lsGet(PEEK_W, 0))
  if (w) P.el.style.setProperty('--peek-w', w + 'px')
  const top = ui.scroller.scrollTop
  ui.scroller.before(P.split)
  moveNode(box, ui.scroller) // 편집 영역 안의 틀(동영상 · 플러그인)이 다시 뜨지 않게 옮긴다
  if (P.mode === 'side') moDrawerSpace(P.el, ui.scroller, true)
  P.hostSc.scrollTop = top
  P.hostTop = top
  // 뒤 페이지: DB 밖을 누르면 창을 닫는다(글은 창을 닫아야 편집할 수 있다)
  P.hostPage.addEventListener('mousedown', (e) => { if (e.button === 0 && !e.target.closest('.db')) closePeek() })
  P.hostSc.addEventListener('scroll', () => { if (keepFloatOnScroll()) repositionOpenFloats(); else closePop() }, { passive: true })
  P.el.addEventListener('mousedown', (e) => { if (e.target === P.el && P.mode === 'center') closePeek() })
  rz.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    const x0 = e.clientX, w0 = P.el.offsetWidth, max = Math.max(360, P.split.offsetWidth - 200)
    let nw = w0
    const move = (ev) => { nw = Math.max(360, Math.min(max, w0 - uiDx(ev.clientX - x0))); P.el.style.setProperty('--peek-w', nw + 'px') } // 오른쪽에서 왼쪽 화면은 미리 보기가 왼쪽
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); document.body.classList.remove('db-resizing'); lsSet(PEEK_W, Math.round(nw)) }
    document.body.classList.add('db-resizing')
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  })
}
/** 뒤 페이지를 그린다: 잠깐 지금 페이지를 host로 바꿔 renderPage를 그대로 쓴다. */
function renderPeekHost() {
  initPageLook()
  const P = PEEK, keep = [ui.page, ui.blocks, S.pageId, ui.cover]
  const top = P.hostPage.firstChild ? P.hostSc.scrollTop : P.hostTop
  // 커버는 편집 영역(ui.scroller)에 하나뿐이다: 뒤 페이지에는 따로 둔 자리에 그린다
  if (!P.hostCover) { P.hostCover = h('figure', { class: 'page-cover', hidden: true }); P.hostPage.before(P.hostCover) }
  ui.page = P.hostPage
  ui.cover = P.hostCover
  S.pageId = P.hostId
  try { renderPage() } finally { [ui.page, ui.blocks, S.pageId, ui.cover] = keep }
  P.hostCover.onpointerdown = null
  for (const el of P.hostCover.querySelectorAll('button')) el.remove() // 커버 바꾸기·위치 조정은 창을 닫고
  for (const el of P.hostPage.querySelectorAll('[contenteditable]')) el.removeAttribute('contenteditable')
  P.hostSc.scrollTop = top
}
/** 창에서 이전/다음으로 갈 행 목록: 열었던 보기의 필터·정렬 그대로 */
function peekRows() {
  const dbp = PEEK && dbPageOf(PEEK.dbId)
  if (!dbp) return []
  const view = viewOf(PEEK.dbId, PEEK.viewId) || dbp.db.views[0]
  return viewRows(dbp, view, DBUI.query.get(dbp.id) || '')
}
function peekMove(d) {
  if (!PEEK) return
  const rows = peekRows(), i = rows.findIndex((r) => r.id === PEEK.rowId), next = i < 0 ? null : rows[i + d]
  if (!next) return
  endRun(); closeMenu(); closePop(); hideFmt()
  BS.ids = []
  PEEK.rowId = next.id
  S.pageId = next.id
  renderAll()
  ui.scroller.scrollTop = 0
}
function renderPeekBar() {
  const rows = peekRows(), i = rows.findIndex((r) => r.id === PEEK.rowId)
  const btn = (label, title, onclick, off) => h('button', { type: 'button', title, disabled: !!off, onmousedown: (e) => e.preventDefault(), onclick },
    typeof label === 'string' && [...label].length === 1 && iconName(label) ? svgIcon(iconName(label)) : ico(label))
  PEEK.bar.replaceChildren(
    btn('»', tt('닫기 (Esc)'), closePeek),
    btn(tt('⤢ 전체 페이지로 열기'), tt('전체 페이지로 열기'), () => { const id = PEEK.rowId; dropPeek(); go(id) }),
    h('span', { class: 'sep' }),
    btn('↑', tt('이전 행 (Ctrl+Shift+K)'), () => peekMove(-1), i <= 0),
    btn('↓', tt('다음 행 (Ctrl+Shift+J)'), () => peekMove(1), i < 0 || i >= rows.length - 1),
    h('span', { class: 'pos' }, i >= 0 ? `${i + 1} / ${rows.length}` : ''),
    h('span', { class: 'grow' }),
    btn(PEEK.mode === 'side' ? withIcon('square', tt('가운데 창')) : withIcon('panel-right', tt('옆 창')), tt('창 모양 바꾸기'), () => { PEEK.mode = PEEK.mode === 'side' ? 'center' : 'side'; PEEK.el.className = 'peek ' + PEEK.mode; renderPeekBar() }))
}
// 창에서 제목을 입력하는 동안(타이핑 런은 화면을 다시 그리지 않는다) 뒤 화면의 보기에 제목이 바로 따라오게 한다.
// 다른 변경은 commit → renderAll이 뒤 화면까지 다시 그린다.
let peekLiveTimer = 0
changeHooks.push(() => {
  if (!PEEK || S.run !== 'title' || S.pageId !== PEEK.rowId) return
  clearTimeout(peekLiveTimer)
  peekLiveTimer = setTimeout(() => {
    const row = PEEK && pageById(PEEK.rowId), host = PEEK && PEEK.hostPage
    if (!row || !host || !row.parent || !host.querySelector(`.db[data-db="${CSS.escape(row.parent)}"]`)) return
    if (host.querySelector('.db-cell-input') || pop) return // 뒤 화면에서 칸을 고치는 중이면 건드리지 않는다
    for (const el of host.querySelectorAll(`.db[data-db="${CSS.escape(row.parent)}"]`)) {
      const d = dbPageOf(row.parent), b = el.querySelector(':scope > .db-body')
      if (!d || !b) continue
      const keep = Array.from(b.querySelectorAll('.db-table, .tl-scroll, .db-board')).concat(b).map((x) => x.scrollLeft)
      const nb = renderDbBody(d, activeView(d, (el._opts || {}).lk), S.mode === 'edit', el._opts)
      b.replaceWith(nb)
      Array.from(nb.querySelectorAll('.db-table, .tl-scroll, .db-board')).concat(nb).forEach((x, i) => { if (keep[i]) x.scrollLeft = keep[i] })
    }
  }, 120)
})
/** 보기 설정의 "페이지 열기" 줄 */
function openModeRow(dbId, viewId) {
  const view = viewOf(dbId, viewId)
  return h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('열기 방식')),
    popSel([['side', tt('옆 창')], ['center', tt('가운데 창')], ['full', tt('전체 페이지')]], (view && view.open) || 'side',
      (m) => popCommit(() => { const v = viewOf(dbId, viewId); if (!v) return; if (m === 'side') delete v.open; else v.open = m })))
}

