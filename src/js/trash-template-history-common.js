// ---- 휴지통 · 페이지 템플릿 · 버전 기록: 공통 ---------------------------------------
// 셋 다 문서 JSON의 별도 최상위 필드에 담는다(pages·assets 뒤에 쓴다). 비어 있으면 필드 자체를 두지 않는다(이전 문서와 같게).
//  - doc.trash     = [{ id, at, root, from, pos, home?, pages: [루트, ...하위 페이지·DB·DB 행] }]  삭제한 페이지 묶음(새것이 앞)
//  - doc.trashDays = 휴지통 자동 정리 기한(일). 없으면 30, 0이면 끔.
//  - doc.templates = [{ id, name, icon, created, root, pages: [루트, ...하위] }]              내 페이지 템플릿
//  - doc.history   = [{ id, page, at, kind: auto|manual|restore, title, icon, blocks, props? }]  페이지 스냅샷(오래된 것이 앞)
// 휴지통과 템플릿의 페이지는 doc.pages에 없다. 그래서 트리·즐겨찾기·최근·검색·백링크·멘션 후보·옮기기 대상·DB 보기·내보내기에
// 따로 손대지 않아도 나오지 않고, 그 페이지를 가리키는 링크·하위 페이지 블록·링크된 보기는 "삭제된 페이지"로 보인다.
// 휴지통의 페이지는 pageById로 찾을 수 없고 curPage로만(읽기 전용) 열린다. 다른 기능이 쓸 공용 헬퍼: isTrashed(id), livePages().
// (DB의 "새 행 템플릿"(page.tpl, db.defaultTemplate)은 별개 기능이다. 여기의 템플릿은 페이지 전체를 찍어 내는 "페이지 템플릿".)
// 불변 규칙: trash·templates 배열과 그 항목은 고치지 않고 새로 만들어 바꿔 끼운다(실행 취소 스냅샷이 참조로 들고 있다).
const X_KEYS = ['trash', 'trashDays', 'templates', 'history']
const trashOf = (doc = S.doc) => (doc && doc.trash) || []
const templatesOf = (doc = S.doc) => (doc && doc.templates) || []
const historyOf = (doc = S.doc) => (doc && doc.history) || []
function setExtra(key, list) { if (list.length) S.doc[key] = list; else delete S.doc[key] }
let TIDX = { src: null, map: new Map() }
function trashIndex() {
  const t = (S.doc && S.doc.trash) || null
  if (TIDX.src !== t) {
    const map = new Map()
    for (const e of t || []) for (const p of e.pages) map.set(p.id, [p, e])
    TIDX = { src: t, map }
  }
  return TIDX.map
}
const trashedPage = (id) => { const x = trashIndex().get(id); return x ? x[0] : null }
const trashEntryOf = (id) => { const x = trashIndex().get(id); return x ? x[1] : null }
/** 공용 헬퍼: 이 id의 페이지가 휴지통에 있는가 */
const isTrashed = (pageId) => trashIndex().has(pageId)
/** 공용 헬퍼: 살아 있는(휴지통·템플릿이 아닌) 페이지들. 문서의 pages 그대로다. */
const livePages = () => S.doc.pages
const isLivePage = (p) => !!p && pageById(p.id) === p
/** 지금 열린 페이지가 휴지통에 있는가(읽기 전용 보기) */
const isTrashView = () => !!S.doc && !pageById(S.pageId) && isTrashed(S.pageId)
/** normalizeDoc에서: 휴지통에 있는 DB(링크된 보기의 원본)를 찾는다 */
const trashedIn = (doc, id) => { for (const e of trashOf(doc)) for (const p of e.pages) if (p.id === id) return p; return null }
function needEdit() {
  if (S.mode === 'edit') return true
  toast(tt('편집 모드에서만 할 수 있습니다'))
  return false
}
const fmtWhen = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(UI_DATE_LOCALE) }
const cloneJson = (v) => JSON.parse(JSON.stringify(v))
const titleOf = (p) => (p && p.title) || tt('제목 없음')

/** 저장할 버전 기록: 살아 있거나 휴지통에 있는 페이지의 것만(영구 삭제한 페이지의 기록은 저장할 때 빠진다) */
function histForSave(doc) {
  const all = historyOf(doc)
  if (!all.length) return all
  const known = new Set(doc.pages.map((p) => p.id))
  for (const e of trashOf(doc)) for (const p of e.pages) known.add(p.id)
  return all.every((s) => known.has(s.page)) ? all : all.filter((s) => known.has(s.page))
}
/** docText의 꼬리: pages·assets 뒤에 네 필드를 쓴다. 항목 하나가 한 줄. */
function docTextExtras(L, doc) {
  const parts = []
  if (trashOf(doc).length) parts.push(['trash', doc.trash])
  if (doc.trashDays != null) parts.push(['trashDays', doc.trashDays])
  if (templatesOf(doc).length) parts.push(['templates', doc.templates])
  const hist = histForSave(doc)
  if (hist.length) parts.push(['history', hist])
  for (const [k, v] of parts) {
    L[L.length - 1] += ','
    if (!Array.isArray(v)) { L.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)}`); continue }
    L.push(`  ${JSON.stringify(k)}: [`)
    v.forEach((e, i) => L.push('    ' + JSON.stringify(e) + (i < v.length - 1 ? ',' : '')))
    L.push('  ]')
  }
}
/** usedAssets: 휴지통·템플릿·버전 기록이 가리키는 자산도 쓰는 것으로 센다(자산은 다시 담지 않고 doc.assets를 함께 쓴다) */
function extraAssetText(doc) {
  return doc.trash || doc.templates || doc.history ? JSON.stringify([doc.trash, doc.templates, histForSave(doc)]) : ''
}
/** 실행 취소 스냅샷에 휴지통 · 템플릿 · 구성원을 함께 담는다(참조만 — 바꿀 때는 새 배열로). 버전 기록은 실행 취소와 무관하게 쌓인다. */
const extraSnap = () => ({ trash: S.doc.trash, templates: S.doc.templates, people: S.doc.people })
function extraRestore(x) {
  if (!x) return
  setExtra('trash', x.trash || [])
  setExtra('templates', x.templates || [])
  setExtra('people', x.people || []) // 구성원: 가져오기를 되돌리면 그때 더한 사람도 빠진다
}
/** 실행 취소에 남기지 않는 변경(버전 기록, 자동 정리, 설정): 저장만 예약한다. */
let extraBusy = false
function quietTouch() {
  S.rev++
  S.doc.modified = nowIso()
  extraBusy = true
  try { for (const fn of changeHooks) fn() } finally { extraBusy = false }
}

/** normalizeDoc의 일부: 신뢰하지 않는 trash · trashDays · templates · history를 정리한다. */
function normalizeExtras(doc, raw, fixId) {
  const isoOf = (v) => (Number.isNaN(Date.parse(str(v))) ? nowIso() : str(v))
  const normPages = (list, tag) => (Array.isArray(list) ? list : []).filter(isObj).map((p, i) => {
    const page = { ...p, id: fixId(p.id, `${tag}-p${i}`), title: str(p.title), icon: str(p.icon), parent: str(p.parent) || null }
    page.blocks = (Array.isArray(p.blocks) ? p.blocks : []).filter(isObj).map((b, j) => normalizeBlock(b, fixId(b.id, `${page.id}-b${j}`)))
    if ('db' in p) { const db = normalizeDb(p.db); if (db) page.db = db; else delete page.db }
    if ('props' in p) { if (isObj(p.props)) page.props = { ...p.props }; else delete page.props }
    if ('comments' in p) { const cm = normalizeComments(p.comments); if (cm) page.comments = cm; else delete page.comments }
    normalizePageLook(page)
    normalizePageTags(page)
    normalizeTitleHtml(page)
    return page
  })
  const trash = (Array.isArray(raw.trash) ? raw.trash : []).filter(isObj).map((t, i) => {
    const before = (Array.isArray(t.pages) ? t.pages : []).filter(isObj).map((p) => p.id)
    const pages = normPages(t.pages, `trash${i}`)
    if (!pages.length) return null
    const root = pages[Math.max(0, before.indexOf(t.root))]
    const out = { ...t, id: str(t.id) || `t${i}`, at: isoOf(t.at), root: root.id, from: str(t.from) || null,
      pos: Number.isInteger(t.pos) ? t.pos : -1, pages: [root, ...pages.filter((p) => p !== root)] }
    if (t.home) out.home = true; else delete out.home
    return out
  }).filter(Boolean)
  if (trash.length) doc.trash = trash; else delete doc.trash
  delete doc.trashDays
  if ('trashDays' in raw) {
    const n = Math.floor(Number(raw.trashDays))
    if (Number.isFinite(n) && n >= 0 && n !== TRASH_DAYS_DEFAULT) doc.trashDays = Math.min(3650, n)
  }
  const templates = (Array.isArray(raw.templates) ? raw.templates : []).filter(isObj).map((t, i) => {
    const before = (Array.isArray(t.pages) ? t.pages : []).filter(isObj).map((p) => p.id)
    const pages = normPages(t.pages, `tpl${i}`)
    if (!pages.length) return null
    const root = pages[Math.max(0, before.indexOf(t.root))]
    const ids = new Set(pages.map((p) => p.id))
    root.parent = null
    for (const p of pages) if (p !== root && (!ids.has(p.parent) || p.parent === p.id)) p.parent = root.id
    return { ...t, id: str(t.id) || `tpl${i}`, name: str(t.name) || root.title || tt('제목 없는 템플릿'), icon: str(t.icon),
      created: isoOf(t.created), root: root.id, pages: [root, ...pages.filter((p) => p !== root)] }
  }).filter(Boolean)
  if (templates.length) doc.templates = templates; else delete doc.templates
  // 버전 기록: 살아 있거나 휴지통에 있는 페이지의 것만. 블록 id는 원본과 같아야 하므로(차이 비교) 고치지 않는다.
  const known = new Set(doc.pages.map((p) => p.id))
  for (const t of trash) for (const p of t.pages) known.add(p.id)
  const history = (Array.isArray(raw.history) ? raw.history : []).filter((s) => isObj(s) && known.has(s.page)).map((s, i) => {
    const out = { ...s, id: str(s.id) || `h${i}`, page: s.page, at: isoOf(s.at), kind: HIST_KINDS[s.kind] ? s.kind : 'auto', title: str(s.title), icon: str(s.icon) }
    out.blocks = (Array.isArray(s.blocks) ? s.blocks : []).filter(isObj).map((b, j) => normalizeBlock(b, str(b.id) || `${out.id}-b${j}`))
    if (isObj(s.props)) out.props = { ...s.props }; else delete out.props
    normalizeTitleHtml(out) // 버전의 제목 서식(규칙은 페이지와 같다)
    return out
  })
  if (history.length) doc.history = history; else delete doc.history
}

/** 가운데 뜨는 넓은 창(휴지통·템플릿·버전 기록). Esc나 바깥 클릭으로 닫힌다. */
function openPanel(title, cls = '') {
  closeMenu(); closePop(); hideFmt()
  const body = h('div', { class: 'xp-body' })
  const P = { body, close: () => { back.remove(); document.removeEventListener('keydown', onKey, true) } }
  const back = h('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === back) P.close() } },
    h('div', { class: 'modal xp' + (cls ? ' ' + cls : ''), role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'xp-head' }, h('h2', null, ico(title)), h('button', { class: 'xp-x', title: tt('닫기 (Esc)'), onclick: () => P.close() }, svgIcon('x'))), body))
  const onKey = (e) => { // 위에 확인 창이 떠 있으면 그쪽이 먼저
    if (e.key !== 'Escape' || $$('.modal-back').pop() !== back) return
    e.preventDefault(); e.stopPropagation(); P.close()
  }
  document.body.append(back)
  document.addEventListener('keydown', onKey, true)
  return P
}
/** 읽기 전용 블록 목록(휴지통 보기, 버전 미리보기). 토글은 펼치고, 데이터베이스는 자리만 표시한다. 눌러도 아무 일도 일어나지 않는다. */
function roBlocks(blocks, mark) {
  const box = h('div', { class: 'blocks x-ro' })
  const dbRow = (b, ind) => {
    const d = dbPageOf(b.db) || trashedPage(b.db)
    return h('div', { class: 'blk', dataset: { id: b.id, type: 'database' }, style: `--indent:${ind}` },
      h('div', { class: 'body' }, h('div', { class: 'db-missing' }, ...withIcon('database', tt('데이터베이스') + (d ? ' — ' + titleOf(d) : '')))))
  }
  try {
    // 편집기와 같은 방식으로 그린다(다단의 열 · 토글 제목 · 표 · 수식 …). 토글은 모두 펼치고 데이터베이스는 자리만 남긴다.
    const src = new Map(blocks.map((b) => [b.id, b]))
    if (src.size !== blocks.length) throw new Error('dup')
    const list = blocks.map((b) => (b.type === 'database' ? { id: b.id, type: 'p', html: '', ...(b.indent ? { indent: b.indent } : {}) } : isToggle(b) && !b.open ? { ...b, open: true } : b))
    renderRange(box, list, 0, list.length, 0, false)
    for (const el of $$('.blk', box)) {
      const b = src.get(el.dataset.id)
      if (!b) continue
      let row = el
      if (b.type === 'database') { row = dbRow(b, el.style.getPropertyValue('--indent') || 0); el.replaceWith(row) }
      if (mark) mark(row, b)
    }
  } catch { // 섞인 목록(차이 보기)처럼 구조가 어긋나면 한 줄씩 그린다
    box.textContent = ''
    const counters = []
    for (const b of blocks) {
      const ind = indentOf(b)
      counters.length = ind + 1
      counters[ind] = b.type === 'number' ? (counters[ind] || 0) + 1 : 0
      let el
      try { el = b.type === 'database' ? dbRow(b, ind) : renderBlock(isToggle(b) ? { ...b, open: true } : b, counters[ind], false) }
      catch { el = h('div', { class: 'blk', style: `--indent:${ind}` }, h('div', { class: 'txt' }, blockPlain(b))) }
      if (mark) mark(el, b)
      box.append(el)
    }
  }
  box.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation() }, true)
  return box
}
/** 버튼이 달린 알림 */
function toastAction(msg, label, fn, ms = 7000) {
  toast(msg, ms)
  toastEl.append(h('button', { class: 'toast-act', onclick: () => { toastEl.hidden = true; fn() } }, label))
}

// 연결 줄에서 부르는 것들 -----------------------------------------------------------
/** ⋯ 메뉴 "페이지" 묶음 */
function moreMenuPageX() {
  const p = curPage(), edit = S.mode === 'edit', ok = isLivePage(p)
  return [
    ok && !p.db && { label: tt('버전 기록'), icon: '🕘', hint: tt('{n}개', { n: histOf(p.id).length }, 'version') + ' · Ctrl+Alt+H', action: () => openHistory(p.id) },
    ok && !p.db && edit && { label: tt('지금 버전 저장'), icon: '📌', hint: 'Ctrl+Alt+S', action: () => saveVersionNow(p.id) },
    ok && edit && { label: tt('페이지 템플릿으로 저장'), icon: '🧩', hint: tt('하위 페이지 포함'), action: () => saveAsTemplate(p.id) },
    ok && edit && { label: tt('휴지통으로'), icon: '🗑', danger: true, action: () => deletePage(p.id) },
  ].filter(Boolean)
}
/** 사이드바 문서 메뉴 */
function moreMenuDocX() {
  const n = trashOf().length
  const editing = S.mode === 'edit' ? tplEditRoots().length : 0
  return [
    S.mode === 'edit' && { label: tt('페이지 템플릿…'), icon: '🧩', hint: editing ? tt('편집 중 {n}', { n: editing }) : tt('템플릿으로 새 페이지 · 관리'), action: () => openTemplates() },
    { label: tt('휴지통…'), icon: '🗑', hint: n ? tt('{n}개', { n }) : tt('비어 있음'), action: openTrash },
  ].filter(Boolean)
}
/** 사이드바 페이지 메뉴 */
function pageMenuTplX(id) {
  return [{ label: tt('페이지 템플릿으로 저장'), icon: '🧩', action: () => saveAsTemplate(id) }]
}
/** 휴지통의 페이지를 보는 동안의 ⋯ 메뉴. 열었으면 true. */
function trashMoreMenu(anchor) {
  if (!isTrashView()) return false
  const entry = trashEntryOf(S.pageId), edit = S.mode === 'edit'
  openMenu(anchor.getBoundingClientRect(), [
    { section: tt('휴지통에 있는 페이지') },
    edit && { label: tt('복원'), icon: '↩', action: () => restoreTrash([entry.id]) },
    edit && { label: tt('영구 삭제'), icon: '🗑', danger: true, action: async () => { if (await confirmPurge([entry])) purgeTrash([entry.id]) } },
    { label: tt('휴지통…'), icon: '🗑', action: openTrash },
    { label: tt('페이지 검색'), icon: '🔍', hint: 'Ctrl+P', action: openSearch },
    hiddenDocumentMenuItem(anchor),
  ].filter(Boolean), { keyboard: true })
  return true
}
/** renderPage 머리: 휴지통의 페이지면 읽기 전용으로 그리고 true. 템플릿을 고치는 중인 페이지면 안내 띠를 붙인다. */
function pageHeadExtras(p) {
  histOnOpen(p)
  if (!pageById(p.id)) { renderTrashView(p); return true }
  if (p.tplEdit) ui.page.append(tplEditBanner(p))
  return false
}
const X_SHORTCUT = { KeyH: () => openHistory(), KeyS: () => saveVersionNow() } // Ctrl+Alt+H · Ctrl+Alt+S
changeHooks.push(() => {
  if (extraBusy || !S.doc) return
  if (S.mode === 'edit' && Date.now() - trashSweepAt > 6e5) { trashSweepAt = Date.now(); if (autoPurgeTrash()) setTimeout(quietTouch, 0) }
  histOnChange()
  if (tplHintEl && !(curPage() && isBlankPage(curPage()))) { tplHintEl.remove(); tplHintEl = null }
})
/** 스크립트 API(window.offidia)에 덧붙는 것 */
function xApi() {
  const tpl = (id) => allTemplates().find((t) => t.id === id) || null
  return {
    isTrashed: (id) => isTrashed(id),
    livePages: () => livePages().map((p) => p.id),
    trash: Object.freeze({
      list: () => cloneJson(trashOf()),
      /** 페이지(와 하위 페이지·행)를 휴지통으로. 반환: 휴지통 항목 id */
      add: (pageId) => { const e = trashPage(pageId); return e ? e.id : null },
      restore: (entryId) => restoreTrash([entryId]),
      purge: (entryIds) => purgeTrash([].concat(entryIds)),
      empty: () => purgeTrash(trashOf().map((t) => t.id)),
      days: (n) => (n === undefined ? trashDays() : setTrashDays(n)),
    }),
    templates: Object.freeze({
      list: () => allTemplates().map((t) => ({ id: t.id, name: t.name, icon: t.icon || '', builtin: !!t.make, pages: t.make ? null : t.pages.length })),
      saveFrom: (pageId) => { const t = saveAsTemplate(pageId); return t ? t.id : null },
      /** 템플릿으로 새 페이지(하위 포함)를 만든다. 반환: 새 루트 페이지 id */
      create: (tplId, parentId = null) => { const t = tpl(tplId); return t ? newPageFromTemplate(t, parentId) : null },
      apply: (tplId, pageId, blockId = null) => { const t = tpl(tplId); return !!t && fillFromTemplate(t, pageId, blockId) },
      rename: (tplId, name) => renameTemplate(tplId, name),
      remove: (tplId) => removeTemplate(tplId),
    }),
    history: Object.freeze({
      list: (pageId = S.pageId) => cloneJson(histOf(pageId)),
      save: (pageId = S.pageId) => { const s = saveVersionNow(pageId); return s ? s.id : null },
      restore: (snapId) => restoreVersion(snapId),
      remove: (snapId) => dropSnapshots((s) => s.id === snapId),
      clear: (pageId = null) => dropSnapshots(pageId ? (s) => s.page === pageId : () => true),
      bytes: () => histBytes(),
    }),
  }
}

