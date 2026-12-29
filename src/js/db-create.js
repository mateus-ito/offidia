// ---- 칸 찾기 · DB 추가 이벤트 --------------------------------------------------------------
let lastDbRoot = null // 마지막으로 누른 DB 화면: { db, lk, inPage } — 같은 DB가 여러 군데 보일 때(링크된 보기, 옆 창 뒤) 그 자리의 칸을 고른다
/** startCellEdit에서: 방금 쓰던 자리의 칸. inProps면 지금 페이지의 속성 영역. 못 찾으면 null(기존 방식으로 찾는다). */
function findCell(dbId, rowId, propId, inProps) {
  const q = `[data-row="${CSS.escape(rowId)}"][data-prop="${CSS.escape(propId)}"]`
  if (inProps) return (S.pageId === rowId && ui.page.querySelector('.db-props ' + q)) || null
  const L = lastDbRoot
  if (!L || L.db !== dbId) return null
  for (const root of document.querySelectorAll(`.db[data-db="${CSS.escape(dbId)}"]`)) {
    if ((root.dataset.lk || '') !== L.lk || ui.page.contains(root) !== L.inPage) continue
    const cell = root.querySelector(q)
    if (cell) return cell
  }
  return null
}
function bindDbExtras() {
  document.addEventListener('contextmenu', onRowContextMenu) // 어느 보기든 행 오른쪽 클릭 → 행 메뉴
  document.addEventListener('pointerdown', (e) => {
    const r = e.target.closest && e.target.closest('.db')
    if (r) lastDbRoot = { db: r.dataset.db, lk: r.dataset.lk || '', inPage: ui.page.contains(r) }
  }, true)
  // 창이 열려 있을 때 Ctrl+Shift+J/K: 다음/이전 행 (편집기의 단축키보다 먼저)
  document.addEventListener('keydown', (e) => {
    if (!PEEK || !(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || $('.modal-back')) return
    const k = (e.key || '').toLowerCase()
    if (k !== 'j' && k !== 'k') return
    e.preventDefault(); e.stopPropagation()
    peekMove(k === 'j' ? 1 : -1)
  }, true)
  // 빈 행 페이지에 글을 쓰기 시작하면 템플릿 안내를 치운다
  ui.page.addEventListener('input', () => { const x = ui.page.querySelector('.db-tpl-hint'); if (x && ui.blocks && ui.blocks.textContent.trim()) x.remove() })
}

function addRootDatabase() {
  const pages = createDbPages(null, 'table', tt('새 데이터베이스'))
  commit(() => S.doc.pages.push(...pages), { render: false })
  go(pages[0].id, { focusTitle: 'select' })
}

// ---- 슬래시 메뉴에서 만들기 ----------------------------------------------------------------
/** kind: table|board|list|gallery|calendar (인라인) · page (전체 페이지 DB + 링크 블록) · csv (CSV에서 인라인 표) */
function createDbFromSlash(kind, b, el, empty) {
  if (kind === 'linked') { linkedFromSlash(b, el, empty); return }
  if (kind === 'csv') {
    commit(() => syncEditable(el), { render: false }) // 입력한 "/…"를 지운 상태를 모델에
    const blockId = b.id
    pickFile('.csv,.tsv,text/csv,text/plain', (text, f) => {
      const blk = blockById(blockId)
      if (!blk) return
      const [dbp] = createDbPages(S.pageId, 'table', f.name.replace(/\.(csv|tsv|txt)$/i, ''))
      dbp.db.props = dbp.db.props.filter((p) => p.type === 'title')
      commit(() => {
        const pages = S.doc.pages, desc = pageDescendants(S.pageId)
        pages.splice(pages.indexOf(desc.length ? desc[desc.length - 1] : curPage()) + 1, 0, dbp)
        if (isRich(blk.type) && !htmlToText(blk.html)) { convertBlock(blk, 'database'); blk.db = dbp.id }
        else insertAfter(blk.id, newBlock('database', { db: dbp.id }))
      })
      importCsv(dbp.id, text, { fresh: true })
    })
    return
  }
  const full = kind === 'page'
  const [dbp, ...rows] = createDbPages(S.pageId, full ? 'table' : kind, tt('새 데이터베이스'))
  const list = [dbp, ...rows]
  commit(() => {
    syncEditable(el)
    const pages = S.doc.pages, desc = pageDescendants(S.pageId)
    pages.splice(pages.indexOf(desc.length ? desc[desc.length - 1] : curPage()) + 1, 0, ...list)
    const type = full ? 'page' : 'database'
    if (empty) { convertBlock(b, type); if (full) b.page = dbp.id; else b.db = dbp.id }
    else insertAfter(b.id, newBlock(type, full ? { page: dbp.id } : { db: dbp.id }))
  }, { render: !full })
  if (full) { go(dbp.id, { focusTitle: 'select' }); return }
  const t = document.querySelector(`.db[data-db="${CSS.escape(dbp.id)}"] input.db-title`)
  if (t) { t.focus(); t.select() }
}

function bindDbEvents() {
  document.addEventListener('mousedown', (e) => { if (pop && !pop.el.contains(e.target) && !(menu && menu.el.contains(e.target))) closePop() }, true)
  ui.scroller.addEventListener('scroll', () => { if (keepFloatOnScroll()) repositionOpenFloats(); else closePop() }, { passive: true })
  window.addEventListener('resize', () => { if (onViewChange()) return; closePop() })
  bindDbExtras()
  bindCellSel()
}
