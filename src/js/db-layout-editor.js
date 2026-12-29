// ---- 레이아웃 편집기(노션의 "레이아웃 사용자 지정") ----------------------------------------------------
// 데이터베이스 레이아웃(db.layout — db-row-layout.js)을 전체 화면에서 고친다. 고친 것은 임시본(LAY.draft)에만 있다가
// "모든 페이지에 적용"에서 한 번에 들어간다(실행 취소 한 번). 취소는 바뀐 것이 있으면 확인한다.
// 가운데 캔버스: 제목 모듈 · (탭 줄) · 본문 쪽 모듈(속성 그룹 · 속성 하나짜리) · 페이지 토론 · 콘텐츠, 그 오른쪽 열은 세부 정보 패널.
// 맨 오른쪽은 페이지 설정(구조 · 옵션). 모듈을 누르면 그 오른쪽에 설정 팝오버가 뜬다. 모듈 미리 보기는 누를 수 없다(설정만).

/** 편집기 열기. 미리 볼 행: 지금 보고 있는 그 DB의 행, 아니면 첫 행 */
function openRowLayout(dbId) {
  const dbp = dbPageOf(dbId)
  if (!dbp || S.mode !== 'edit' || dbLockGuard(dbId)) return
  closePop(); closeMenu()
  if (LAY) layClose(false)
  const cur = curPage()
  const rowId = cur && cur.parent === dbId && isRowPage(cur) && !cur.tpl ? cur.id : (dbRows(dbp)[0] || {}).id || ''
  const base = rowLayoutNormL(dbp.db.layout, dbp.db.props) || {}
  LAY = { dbId, rowId, draft: cloneJson(base), base: JSON.stringify(base), sel: '', tab: '', secEdit: '', dragAt: 0 }
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur()
  document.body.classList.add('lay-open')
  document.addEventListener('keydown', layKey, true)
  layRender()
}
/** 닫기(임시본은 버린다). render=false면 페이지를 다시 그리지 않는다(부른 쪽이 그린다) */
function layClose(render = true) {
  if (!LAY) return
  LAY = null
  closePop(); closeMenu()
  const el = document.getElementById('lay-ed')
  if (el) el.remove()
  document.body.classList.remove('lay-open')
  document.removeEventListener('keydown', layKey, true)
  if (render) renderAll()
}
const layDirty = () => !!LAY && JSON.stringify(LAY.draft) !== LAY.base
async function layCancel() {
  if (!LAY) return
  if (layDirty()) {
    const ok = await modal({ title: tt('모든 레이아웃 변경 사항을 삭제하시겠습니까?'), body: tt('적용하지 않은 변경은 모든 페이지에 들어가지 않고 사라집니다.'),
      actions: [{ label: tt('취소'), value: false }, { label: tt('삭제'), value: true, danger: true }] })
    if (!ok) return
  }
  layClose()
}
/** 모든 페이지에 적용: 임시본을 문서에 넣는다(새 관계형을 고른 탭은 원본 DB에 이 DB를 가리키는 양방향 관계형을 만든다) */
function layApply() {
  if (!LAY) return
  if (!layDirty()) { layClose(); return }
  const dbId = LAY.dbId, draft = cloneJson(LAY.draft), hadSide = !!(JSON.parse(LAY.base).side || []).length
  layClose(false)
  dbCommit(() => {
    const d = dbPageOf(dbId)
    if (!d) return
    for (const t of draft.tabs || []) {
      if (!t.relNew) continue
      delete t.relNew
      const src = dbPageOf(t.db)
      if (!src) continue
      const names = new Set(src.db.props.map((x) => x.name)), base = d.title || tt('관계형')
      let name = base
      for (let n = 2; names.has(name); n++) name = `${base} ${n}`
      const p = { id: uid('c'), name, type: 'relation', db: d.id }
      src.db.props.push(p)
      pairRelation(src, p)
      t.rel = p.id
    }
    d.db.layout = draft
    rowLayoutNorm(d.db)
  })
  if (!hadSide && (draft.side || []).length) lsSet(ROW_PANEL_KEY, false) // 새로 만든 패널은 보이게
  toast(tt('모든 페이지에 레이아웃을 적용했습니다'))
}
/** 원래 페이지 레이아웃으로 되돌리기(바로 적용 — 속성은 지우지 않는다) */
function layResetAll() {
  if (!LAY) return
  const dbId = LAY.dbId
  layClose(false)
  dbCommit(() => { const d = dbPageOf(dbId); if (d) delete d.db.layout })
  toast(tt('원래 페이지 레이아웃으로 되돌렸습니다'))
}
function layKey(e) {
  if (!LAY || e.isComposing) return
  if (e.key !== 'Escape') {
    // 편집기가 떠 있는 동안 아래 페이지의 단축키(고른 행 지우기 · 블록 고르기 등)가 돌지 않게. 편집기 · 팝오버 안의 키는 layKeyIn이 막는다
    if (e.ctrlKey || e.metaKey || e.altKey || menu || $('.modal-back')) return
    if (!(e.target && e.target.closest && e.target.closest('#lay-ed, .dbpop, .menu'))) e.stopPropagation()
    return
  }
  if (pop || menu || $('.modal-back')) return // 떠 있는 창이 먼저 닫힌다
  e.preventDefault(); e.stopPropagation()
  if (LAY.sel) { LAY.sel = ''; layRender(); return }
  layCancel()
}
/** 편집기 안에서 난 키가 문서 단축키로 올라가지 않게(조합 키 · Esc · 떠 있는 메뉴의 키 이동은 그대로) */
function layKeyIn(e) { if (e.key !== 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !menu) e.stopPropagation() }
/** 임시본 고치기: fn(L, dbp) 뒤 정규화하고 다시 그린다 */
function layDo(fn) {
  if (!LAY) return
  const dbp = dbPageOf(LAY.dbId)
  if (!dbp) { layClose(); return }
  fn(LAY.draft, dbp)
  LAY.draft = rowLayoutNormL(LAY.draft, dbp.db.props) || {}
  layRender()
  rebuildPop()
}
/** 편집기에서 새 속성: 유형을 고르면 바로 만든다(문서에 — 속성은 레이아웃과 따로 저장된다). 반환: 새 속성 id */
function layNewProp(type) {
  const dbId = LAY.dbId, np = { id: uid('c'), name: DB_TYPES[type].label, type: 'text' }
  dbCommit(() => { const d = dbPageOf(dbId); if (!d) return; d.db.props.push(np); if (type !== 'text') { convertProp(d, np, type); viewsAfterConvert(d, np) } })
  return np.id
}
/** 새 속성 유형 목록(메뉴 항목) */
const layTypeItems = (then) => Object.entries(DB_TYPES).filter(([t]) => t !== 'title').map(([t, def]) => ({ label: def.label, icon: def.icon, action: () => then(layNewProp(t)) }))
/** 새 속성을 만든 뒤: 그 속성의 설정 창(이름 · 유형 설정)을 연다 */
function layAfterNew(id) {
  if (!LAY) return
  const el = document.querySelector(`#lay-ed [data-mod="${CSS.escape(id)}"] .k, #lay-ed [data-pid="${CSS.escape(id)}"] .k, #lay-ed [data-mod="${CSS.escape(id)}"]`)
  if (!el) return
  openPropMenu(LAY.dbId, id, el, null)
  const n = pop && pop.el.querySelector('.pname')
  if (n) n.select()
}
const layRow = (dbp) => { const r = LAY.rowId && pageById(LAY.rowId); return r && r.parent === dbp.id ? r : { id: '', parent: dbp.id, title: '', props: {}, blocks: [] } }
/** 미리 보기 칸이 실패해도 편집기는 그린다(빈 미리 보기 행 등) */
function laySafe(fn) { try { return fn() } catch (err) { console.warn('layout preview', err); return null } }

// ---- 그리기 ------------------------------------------------------------------------------------
function layRender() {
  if (!LAY) return
  const dbp = dbPageOf(LAY.dbId)
  if (!dbp || !dbp.db) { layClose(); return }
  LAY.draft = rowLayoutNormL(LAY.draft, dbp.db.props) || {} // 실행 취소 · 속성 삭제 뒤에도 맞게
  if (LAY.tab && !(LAY.draft.tabbed && (LAY.draft.tabs || []).some((t) => t.id === LAY.tab))) LAY.tab = ''
  let root = document.getElementById('lay-ed')
  const cv = root && root.querySelector('.lay-canvas'), keep = cv ? cv.scrollTop : 0
  if (!root) { root = h('div', { id: 'lay-ed', class: 'lay-ed', role: 'dialog', 'aria-modal': 'true', 'aria-label': tt('레이아웃 사용자 지정'), onkeydown: layKeyIn }); document.body.append(root) }
  root.replaceChildren(layTop(dbp), h('div', { class: 'lay-body' }, layCanvas(dbp), laySettings(dbp)))
  const ncv = root.querySelector('.lay-canvas')
  if (ncv) ncv.scrollTop = keep
}
function layTop(dbp) {
  const row = LAY.rowId && pageById(LAY.rowId)
  return h('div', { class: 'lay-top' },
    h('div', { class: 'lay-top-side' }),
    h('div', { class: 'lay-title' },
      h('div', { class: 'lay-db' }, h('span', { class: 'lay-db-ic' }, pageIcon(dbp)), h('b', null, titleOf(dbp))),
      h('button', { type: 'button', class: 'lay-preview', onclick: (e) => layPickPreview(e.currentTarget) },
        h('span', null, tt('미리 보기:')), h('b', null, row ? titleOf(row) : tt('빈 페이지')), svgIcon('chevron-down'))),
    h('div', { class: 'lay-top-side lay-acts' },
      h('button', { type: 'button', class: 'lay-cancel', onclick: () => layCancel() }, svgIcon('x'), h('span', null, tt('취소'))),
      h('span', { class: 'lay-apply-wrap' },
        h('button', { type: 'button', class: 'lay-apply', onclick: () => layApply() }, svgIcon('check'), h('span', null, tt('모든 페이지에 적용'))),
        h('button', { type: 'button', class: 'lay-apply-more', title: tt('적용 옵션'), 'aria-label': tt('적용 옵션'),
          onclick: (e) => openMenu(e.currentTarget.getBoundingClientRect(), [{ label: tt('원래 페이지 레이아웃으로 되돌리기'), icon: 'undo-2', hint: tt('속성은 삭제되지 않습니다'), action: layResetAll }], { minWidth: 260 }) },
        svgIcon('chevron-down')))))
}
/** 미리 볼 페이지 고르기 */
function layPickPreview(anchor) {
  const dbId = LAY.dbId
  openPickPop(anchor, {
    placeholder: tt('페이지 검색…'),
    model: () => {
      const d = LAY && dbPageOf(dbId)
      if (!d) return null
      return { multi: false, hint: tt('미리 볼 페이지'), cur: [], empty: tt('결과 없음'),
        items: (q) => dbRows(d).filter((r) => !q || titleOf(r).toLowerCase().includes(q.toLowerCase())).slice(0, 60)
          .map((r) => ({ item: r.id, row: [h('span', { class: 'oi-ic' }, pageIcon(r)), h('span', null, titleOf(r)), r.id === LAY.rowId ? svgIcon('check') : null] })) }
    },
    pick: (id) => { if (LAY) { LAY.rowId = id; layRender() } return false },
  })
}

// ---- 캔버스 ------------------------------------------------------------------------------------
/** 모듈 상자: 머리줄(끌기 손잡이 · 이름 · ⋯) + 누를 수 없는 미리 보기 */
function layMod(key, label, body, { zone = '', drag = true, cls = '' } = {}) {
  const box = h('div', { class: 'lay-mod' + (LAY.sel === key ? ' sel' : '') + (cls ? ' ' + cls : ''), dataset: { mod: key, zone }, tabindex: '0', role: 'button', 'aria-label': label,
    onclick: (e) => { if (Date.now() - LAY.dragAt < 300 || e.target.closest('.lay-grip')) return; laySelect(key, box) },
    onkeydown: (e) => { if (e.target === box && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); laySelect(key, box) } } },
  h('div', { class: 'lay-mod-hd' },
    drag ? h('span', { class: 'lay-grip', title: tt('끌어서 옮기기'), onpointerdown: (e) => layModDrag(e, key, zone, box) }, svgIcon('grip-vertical')) : null,
    h('span', { class: 'lay-mod-name' }, label),
    h('button', { type: 'button', class: 'lay-mod-more', title: tt('설정'), 'aria-label': tt('설정'), onclick: (e) => { e.stopPropagation(); laySelect(key, box) } }, svgIcon('ellipsis'))),
  h('div', { class: 'lay-prev', inert: '' }, body))
  return box
}
function layCanvas(dbp) {
  const L = LAY.draft, row = layRow(dbp), tab = rowTabActive(dbp)
  const page = h('div', { class: 'lay-page' })
  page.append(layMod('head', tt('제목'), layHeadPrev(dbp, row), { drag: false, cls: 'lay-head' }))
  if (L.tabbed) page.append(layTabsBar(dbp, tab))
  if (tab) page.append(h('div', { class: 'lay-tabview' }, laySafe(() => renderRowTabView(row, tab))))
  else {
    const items = L.page || [LAY_GROUP]
    items.forEach((it, i) => { page.append(layInsert('page', i)); const m = layItemMod(dbp, row, it, 'page'); if (m) page.append(m) })
    page.append(layInsert('page', items.length, true))
    for (const k of L.bottom === 'content' ? ['content', 'discuss'] : ['discuss', 'content']) {
      if (k === 'discuss' && L.discuss !== false) page.append(layMod('discuss', tt('페이지 토론'), layDiscussPrev(), { zone: 'bottom' }))
      if (k === 'content') page.append(layMod('content', tabNameContent(L), layContentPrev(row), { zone: 'bottom' }))
    }
  }
  const sideItems = L.side || []
  const side = h('div', { class: 'lay-side' + (sideItems.length ? '' : ' empty'), dataset: { zone: 'side' } },
    h('div', { class: 'lay-side-hd' }, svgIcon('chevrons-right'), h('span', null, tt('세부 정보 패널'))))
  sideItems.forEach((it, i) => { side.append(layInsert('side', i)); const m = layItemMod(dbp, row, it, 'side'); if (m) side.append(m) })
  if (sideItems.length) side.append(layInsert('side', sideItems.length, true))
  else side.append(h('button', { type: 'button', class: 'lay-side-add', onclick: (e) => layAddPop(e.currentTarget, 'side', 0) }, svgIcon('plus'), h('span', null, tt('패널에 추가'))))
  return h('div', { class: 'lay-canvas' }, h('div', { class: 'lay-sheet' + (sideItems.length ? ' has-side' : '') }, page, side))
}
const tabNameContent = (L) => L.contentName || tt('콘텐츠')
/** 모듈 사이의 "+": 그 자리에 속성 추가 */
function layInsert(zone, index, last = false) {
  return h('div', { class: 'lay-ins' + (last ? ' last' : '') },
    h('button', { type: 'button', class: 'lay-ins-btn', title: zone === 'side' ? tt('패널에 추가') : tt('페이지에 추가'), 'aria-label': zone === 'side' ? tt('패널에 추가') : tt('페이지에 추가'),
      onclick: (e) => layAddPop(e.currentTarget, zone, index) }, svgIcon('plus')))
}
function layItemMod(dbp, row, it, zone) {
  if (it === LAY_GROUP) return layMod(LAY_GROUP, tt('속성 그룹'), laySafe(() => layGroupPrev(dbp, row)), { zone })
  if (layIsPlg(it)) { const m = (LAY.draft.mods || {})[it]; return m ? layMod(it, plgModName(m).name, plgModPreview(m), { zone }) : null }
  const p = propById(dbp, it)
  return p ? layMod(it, p.name || tt('제목 없음'), laySafe(() => renderRowMod(row, dbp, p, false)), { zone }) : null
}
function layHeadPrev(dbp, row) {
  const L = LAY.draft, n = row.id ? backlinksOf(row.id).length : 0
  return h('div', { class: 'lay-head-prev' },
    h('div', { class: 'lay-bl faint' }, svgIcon('arrow-down-left'), n ? tt('백링크 {n}개', { n }) : tt('백링크 없음')),
    h('div', { class: 'lay-h1' }, row.id ? titleOf(row) : tt('제목 없음')),
    (L.side || []).length ? h('div', { class: 'lay-details faint' }, tt('세부 정보 숨기기')) : null,
    laySafe(() => renderRowPins(row, dbp, false)))
}
/** 속성 그룹 미리 보기: 편집기 안에서는 숨긴 속성도 펼쳐 보이고(흐리게), 빈 섹션은 "비어 있음" */
function layGroupPrev(dbp, row) {
  const L = LAY.draft, hide = L.hide || {}
  const box = h('div', { class: 'db-props row-group' + (L.icons === false ? ' no-icons' : '') })
  const line = (p) => { const el = rowPropLine(row, dbp, p, false); if (hide[p.id] === 'always' || (hide[p.id] === 'empty' && isEmptyVal(row, p))) el.classList.add('lay-hidden'); return el }
  let hidden = 0
  const count = (p) => { if (hide[p.id] === 'always' || (hide[p.id] === 'empty' && isEmptyVal(row, p))) hidden++ }
  for (const p of rowLayoutOrder(dbp)) { count(p); box.append(line(p)) }
  for (const s of L.sections || []) {
    const ps = s.props.map((id) => propById(dbp, id)).filter(Boolean)
    box.append(h('div', { class: 'db-sec' }, h('div', { class: 'db-sec-hd' }, h('span', null, s.name || tt('새 섹션')), svgIcon('chevron-down')),
      ps.length ? ps.map((p) => { count(p); return line(p) }) : h('div', { class: 'lay-empty faint' }, tt('비어 있음'))))
  }
  if (!box.children.length) box.append(h('div', { class: 'lay-empty faint' }, tt('속성 없음')))
  if (hidden) box.append(h('div', { class: 'db-more-props' }, svgIcon('chevron-down'), tt('속성 {n}개 숨기기', { n: hidden })))
  return box
}
function layDiscussPrev() {
  return h('div', { class: 'lay-discuss' }, h('span', { class: 'lay-avatar' }), h('span', { class: 'faint' }, tt('댓글 추가…')))
}
function layContentPrev(row) {
  const texts = (row.blocks || []).map((b) => str(b.text || b.html || '').replace(/<[^>]*>/g, '').trim()).filter(Boolean).slice(0, 4)
  return h('div', { class: 'lay-content' }, texts.length ? texts.map((t) => h('div', { class: 'lay-cline' }, t.slice(0, 120)))
    : [h('div', { class: 'lay-bar' }), h('div', { class: 'lay-bar short' }), h('div', { class: 'lay-bar' })])
}
/** 탭 줄(편집기): 콘텐츠 · 탭들 · + */
function layTabsBar(dbp, active) {
  const L = LAY.draft
  const pill = (id, icon, name, on, onclick) => h('button', { type: 'button', class: 'row-tab' + (on ? ' on' : ''), dataset: { tab: id }, onclick }, svgIcon(icon), h('span', null, name))
  return h('div', { class: 'row-tabs lay-tabs' },
    pill('', 'file-text', tabNameContent(L), !active, (e) => { const a = e.currentTarget; if (LAY.tab) { LAY.tab = ''; layRender() } layTabPop(layFind(`[data-tab=""]`) || a, '') }),
    (L.tabs || []).map((t) => pill(t.id, 'table', rowTabName(t), active === t, (e) => { const a = e.currentTarget; if (LAY.tab !== t.id) { LAY.tab = t.id; layRender() } layTabPop(layFind(`[data-tab="${CSS.escape(t.id)}"]`) || a, t.id) })),
    (L.tabs || []).length < LAYOUT_TAB_MAX ? h('button', { type: 'button', class: 'row-tab lay-tab-add', title: tt('데이터 소스 연결'), 'aria-label': tt('데이터 소스 연결'), onclick: (e) => layAddTabPop(e.currentTarget) }, svgIcon('plus')) : null)
}
const layFind = (sel) => document.querySelector('#lay-ed ' + sel)

// ---- 페이지 설정(오른쪽) -----------------------------------------------------------------------------
function laySettings(dbp) {
  const L = LAY.draft
  const card = (tabbed, label, art) => h('button', { type: 'button', class: 'lay-card' + (!!L.tabbed === tabbed ? ' on' : ''), 'aria-pressed': String(!!L.tabbed === tabbed),
    onclick: () => layDo((x) => { if (tabbed) x.tabbed = true; else delete x.tabbed }) }, h('span', { class: 'lay-art' }, art), h('span', null, label))
  const bar = (cls = '') => h('i', { class: cls })
  const info = (text) => h('span', { class: 'lay-info', title: text, 'aria-label': text, tabindex: '0', role: 'img' }, 'ⓘ')
  const opt = (label, on, flip, tip = '') => h('div', { class: 'lay-opt' }, h('span', null, label), tip ? info(tip) : null, h('span', { style: 'flex:1' }), stSwitch(on, flip, { label }))
  return h('div', { class: 'lay-settings' },
    h('div', { class: 'lay-set-hd' }, tt('페이지 설정')),
    h('div', { class: 'lay-set-sec' }, tt('구조')),
    h('div', { class: 'lay-cards' },
      card(false, tt('간결한 구조'), [bar('t'), bar(), bar(), bar('s')]),
      card(true, tt('탭 구조'), [bar('t'), h('i', { class: 'tabs' }, h('b'), h('b'), h('b')), bar(), bar('s')])),
    h('div', { class: 'lay-set-sec' }, tt('옵션')),
    opt(tt('페이지 토론'), L.discuss !== false, (on) => layDo((x) => { if (on) delete x.discuss; else x.discuss = false })),
    opt(tt('속성 아이콘'), L.icons !== false, (on) => layDo((x) => { if (on) delete x.icons; else x.icons = false })),
    opt(tt('전체 너비'), !!L.fullWidth, (on) => layDo((x) => { if (on) x.fullWidth = true; else delete x.fullWidth }), tt('페이지 너비는 개별 페이지에서 덮어쓸 수 있습니다.')),
    opt(tt('데이터베이스 템플릿'), L.tpl !== false, (on) => layDo((x) => { if (on) delete x.tpl; else x.tpl = false }), tt('이 기능을 켜면 빈 페이지에 템플릿 선택기가 보입니다.')))
}

// ---- 모듈 고르기 · 설정 팝오버 ---------------------------------------------------------------------
/** 모듈 오른쪽에 붙는 기준 자리(오른쪽 공간이 모자라면 placePop이 화면 안으로 민다) */
const layBeside = (el) => ({ getBoundingClientRect: () => { const r = el.getBoundingClientRect(); return { left: r.right + 10, right: r.right + 11, top: r.top - 6, bottom: r.top - 6, width: 1, height: 0 } } })
function laySelect(key, box) {
  LAY.sel = key
  for (const m of document.querySelectorAll('#lay-ed .lay-mod')) m.classList.toggle('sel', m === box)
  // 닫히면 고른 표시를 지운다(같은 모듈을 다시 눌러 새로 여는 중이면 그대로 — 열기가 끝난 뒤에 본다)
  const at = layBeside(box), onClose = () => setTimeout(() => { if (LAY && LAY.sel === key && !pop && !menu) { LAY.sel = ''; const b = layFind(`.lay-mod[data-mod="${CSS.escape(key)}"]`); if (b) b.classList.remove('sel') } })
  if (key === 'head') return openPop(at, layHeadPop, { focus: '.lay-q', cls: 'lay-pop', onClose })
  if (key === LAY_GROUP) return openPop(at, layGroupPop, { focus: LAY.secEdit ? '.lay-sec-name' : '.lay-q', cls: 'lay-pop', onClose })
  if (key === 'discuss' || key === 'content') { closePop(); return openMenu(at.getBoundingClientRect(), layBottomItems(key), { onClose, minWidth: 220 }) }
  return openPop(at, () => (layIsPlg(key) ? layPlgPop(key) : layPropPop(key)), { cls: 'lay-pop', onClose })
}
/** 검색 칸(목록만 다시 그린다 — 한글 조합이 끊기지 않게) */
function laySearch(paint, placeholder = tt('속성 검색…')) {
  const q = h('input', { type: 'text', class: 'lay-q', placeholder, 'aria-label': placeholder, autocomplete: 'off', spellcheck: 'false' })
  q.addEventListener('input', () => paint(q.value.trim().toLowerCase()))
  return q
}
const layMatch = (p, q) => !q || str(p.name).toLowerCase().includes(q)
const layIcBtn = (icon, title, onclick, cls = '') => h('button', { type: 'button', class: 'lay-ic ' + cls, title, 'aria-label': title, onmousedown: (e) => e.preventDefault(), onclick }, svgIcon(icon))
/** 속성 한 줄(팝오버): 끌기 손잡이 · 아이콘 · 이름 · 오른쪽 단추들 */
const layPropRow = (p, grip, ...tail) => h('div', { class: 'lay-row', dataset: { pid: p.id } }, grip || h('span', { class: 'lay-grip-sp' }), h('span', { class: 'pi' }, typeIcon(p.type)), h('span', { class: 'pn', title: p.name }, p.name || tt('제목 없음')), ...tail)

/** 제목 모듈: 고정된 속성(끌어서 순서) · 고정 해제된 속성 · 속성 라벨 */
function layHeadPop() {
  const dbp = LAY && dbPageOf(LAY.dbId)
  if (!dbp) return null
  const box = h('div', { class: 'lay-popbox' }), list = h('div', { class: 'lay-lists' })
  const paint = (q = '') => {
    const L = LAY.draft, pins = (L.pin || []).map((id) => propById(dbp, id)).filter(Boolean)
    const others = dbp.db.props.filter((p) => p.type !== 'title' && !(L.pin || []).includes(p.id))
    const pinBox = h('div', { class: 'lay-list', dataset: { list: 'pin' } },
      pins.filter((p) => layMatch(p, q)).map((p) => layPropRow(p,
        q ? null : h('span', { class: 'lay-grip', title: tt('끌어서 옮기기'), onpointerdown: (e) => layListDrag(e, p.id, () => [pinBox], (id, _list, before) => layDo((x) => { const a = (x.pin || []).filter((y) => y !== id); const i = before ? a.indexOf(before) : -1; a.splice(i < 0 ? a.length : i, 0, id); x.pin = a })) }, svgIcon('grip-vertical')),
        layIcBtn('pin', tt('고정 해제'), () => layDo((x) => layPin(x, p.id, false)), 'on'))))
    if (!pins.length) pinBox.append(h('div', { class: 'lay-empty faint' }, tt('고정한 속성은 제목 바로 아래에 보입니다')))
    list.replaceChildren(
      h('div', { class: 'lay-sec' }, tt('고정된 속성'), h('span', { class: 'faint' }, ` ${pins.length}/${LAYOUT_PIN_MAX}`)), pinBox,
      pins.length < LAYOUT_PIN_MAX ? popBtn(tt('+ 속성 추가'), (e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r, layTypeItems((id) => { layDo((x) => layPin(x, id, true)); layAfterNew(id) })) }, 'lay-add') : null,
      h('div', { class: 'lay-sec' }, tt('고정 해제된 속성')),
      h('div', { class: 'lay-list' }, others.filter((p) => layMatch(p, q)).map((p) => layPropRow(p, null, layIcBtn('pin', tt('제목 아래 고정'), () => layDo((x) => layPin(x, p.id, true))))),
        others.length ? null : h('div', { class: 'lay-empty faint' }, tt('속성 없음'))),
      h('div', { class: 'lay-sec' }, tt('옵션')),
      h('div', { class: 'lay-opt' }, h('span', null, tt('속성 라벨')), h('span', { style: 'flex:1' }), stSwitch(L.pinLabels !== false, (on) => layDo((x) => { if (on) delete x.pinLabels; else x.pinLabels = false }), { label: tt('속성 라벨') })))
  }
  const q = laySearch((v) => paint(v))
  paint()
  box.append(h('div', { class: 'lay-pop-hd' }, h('b', null, tt('제목'))), q, list)
  return box
}
/** 속성 그룹: 섹션 추가 · 검색 · 속성마다 표시(눈) · 끌어서 순서와 섹션 · 패널로 옮기기 */
function layGroupPop() {
  const dbp = LAY && dbPageOf(LAY.dbId)
  if (!dbp) return null
  const box = h('div', { class: 'lay-popbox' }), lists = h('div', { class: 'lay-lists' })
  const visIcon = (id) => { const v = (LAY.draft.hide || {})[id] || ''; return (ROW_VIS.find((x) => x[0] === v) || ROW_VIS[0])[2] }
  const eye = (p) => layIcBtn(visIcon(p.id), tt('페이지에서 표시'), (e) => {
    const cur = (LAY.draft.hide || {})[p.id] || ''
    openMenu(e.currentTarget.getBoundingClientRect(), ROW_VIS.map(([v, label, icon]) => ({ label, icon, checked: v === cur, action: () => layDo((x) => layVis(x, p.id, v)) })))
  }, 'lay-eye' + ((LAY.draft.hide || {})[p.id] ? ' on' : ''))
  const allBoxes = () => Array.from(lists.querySelectorAll('.lay-list[data-sec]'))
  const row = (p, q) => layPropRow(p, q ? null : h('span', { class: 'lay-grip', title: tt('끌어서 옮기기'),
    onpointerdown: (e) => layListDrag(e, p.id, allBoxes, (id, list, before) => layDo((x, d) => layGroupMove(x, d.db.props, id, list.dataset.sec, before))) }, svgIcon('grip-vertical')), eye(p))
  const paint = (q = '') => {
    const L = LAY.draft, secs = L.sections || []
    const main = rowLayoutOrderL(L, dbp.db.props)
    const out = []
    if (main.length || !secs.length) {
      const mb = h('div', { class: 'lay-list', dataset: { sec: '' } }, main.filter((p) => layMatch(p, q)).map((p) => row(p, q)))
      if (!main.length) mb.append(h('div', { class: 'lay-empty faint' }, tt('속성 없음')))
      out.push(mb)
    }
    secs.forEach((s, k) => {
      const hd = LAY.secEdit === s.id ? laySecNameInput(s) : h('button', { type: 'button', class: 'lay-sec lay-sec-btn', onclick: (e) => laySecMenu(e.currentTarget, s.id, k, secs.length) },
        h('span', null, s.name || tt('새 섹션')), svgIcon('chevron-down'))
      const ps = s.props.map((id) => propById(dbp, id)).filter(Boolean)
      const sb = h('div', { class: 'lay-list', dataset: { sec: s.id } }, ps.filter((p) => layMatch(p, q)).map((p) => row(p, q)))
      if (!ps.length) sb.append(h('div', { class: 'lay-empty faint' }, tt('비어 있음')))
      out.push(h('div', { class: 'lay-secbox' }, hd, sb))
    })
    const inSide = (L.side || []).includes(LAY_GROUP)
    lists.replaceChildren(...out,
      popBtn(tt('+ 속성 추가'), (e) => openMenu(e.currentTarget.getBoundingClientRect(), layTypeItems((id) => {
        layDo((x) => { const last = (x.sections || [])[(x.sections || []).length - 1]; if (last) last.props.push(id) })
        layAfterNew(id)
      })), 'lay-add'),
      h('div', { class: 'lay-sep' }),
      layAct(inSide ? tt('← 페이지로 옮기기') : tt('→ 패널로 옮기기'), () => layDo((x) => layModMove(x, LAY_GROUP, inSide ? 'page' : 'side', Infinity)), false, 'lay-move'))
  }
  const q = laySearch((v) => paint(v))
  paint()
  box.append(h('div', { class: 'lay-pop-hd' }, h('b', null, tt('속성 그룹')), h('span', { style: 'flex:1' }),
    popBtn(tt('+ 섹션 추가'), () => { let id = ''; layDo((x, d) => { id = laySecAdd(x, d.db.props) }); LAY.secEdit = id; rebuildPop(); const i = pop && pop.el.querySelector('.lay-sec-name'); if (i) { i.focus(); i.select() } }, 'lay-sec-add')), q, lists)
  return box
}
/** 섹션 이름 칸(새로 만들었거나 "이름 바꾸기") */
function laySecNameInput(s) {
  const inp = h('input', { type: 'text', class: 'lay-sec-name', value: s.name, placeholder: tt('섹션 이름'), 'aria-label': tt('섹션 이름') })
  const done = () => { const v = inp.value.trim(); LAY.secEdit = ''; layDo((x) => { const t = (x.sections || []).find((y) => y.id === s.id); if (t) t.name = v || tt('새 섹션') }) }
  inp.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); done() } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); LAY.secEdit = ''; rebuildPop() } })
  return h('div', { class: 'lay-sec-edit' }, inp, h('button', { type: 'button', class: 'lay-done', onmousedown: (e) => e.preventDefault(), onclick: done }, tt('완료')))
}
function laySecMenu(anchor, id, k, n) {
  openMenu(anchor.getBoundingClientRect(), [
    { label: tt('이름 바꾸기'), icon: 'pencil', action: () => { LAY.secEdit = id; rebuildPop(); const i = pop && pop.el.querySelector('.lay-sec-name'); if (i) { i.focus(); i.select() } } },
    { label: tt('위로 이동'), icon: 'arrow-up', off: k === 0, action: () => layDo((x) => { const a = x.sections; [a[k - 1], a[k]] = [a[k], a[k - 1]] }) },
    { label: tt('아래로 이동'), icon: 'arrow-down', off: k === n - 1, action: () => layDo((x) => { const a = x.sections; [a[k + 1], a[k]] = [a[k], a[k + 1]] }) },
    { label: tt('삭제'), icon: 'trash-2', hint: tt('속성은 삭제되지 않습니다'), danger: true, action: () => layDo((x) => {
      const a = x.sections, i = a.findIndex((s) => s.id === id)
      if (i < 0) return
      const [s] = a.splice(i, 1), to = a[i - 1] || a[i] // 속성은 바로 위(없으면 아래) 섹션으로, 섹션이 다 없어지면 그룹에 그대로
      if (to) to.props.push(...s.props)
    }) },
  ])
}
/** 팝오버 안 동작 단추(off면 누를 수 없다) */
const layAct = (label, fn, off = false, cls = '') => { const b = popBtn(label, fn, 'lay-act' + (cls ? ' ' + cls : '')); b.disabled = !!off; return b }
/** 속성 하나짜리 모듈: 이름 · 속성 편집 · 위/아래 · 패널/페이지 · 속성 그룹에 추가 · 레이아웃에서 제거 */
function layPropPop(id) {
  const dbp = LAY && dbPageOf(LAY.dbId), p = dbp && propById(dbp, id)
  if (!p || !layModProps(LAY.draft).has(id)) return null
  const L = LAY.draft, inSide = (L.side || []).includes(id), list = inSide ? L.side : (L.page || [LAY_GROUP]), i = list.indexOf(id)
  const name = h('input', { type: 'text', class: 'pname', value: p.name, 'aria-label': tt('속성 이름'), spellcheck: 'false' })
  bindTextCommit(name, () => { const d = dbPageOf(LAY.dbId), x = d && propById(d, id); return x ? x.name : '' }, (v) => { const d = dbPageOf(LAY.dbId), x = d && propById(d, id); if (x && v.trim()) x.name = v.trim() })
  const secs = L.sections || []
  return h('div', { class: 'lay-popbox' },
    h('div', { class: 'lay-pname' }, h('span', { class: 'pi' }, typeIcon(p.type)), name),
    layAct(tt('⚙ 속성 편집…'), (e) => openPropMenu(LAY.dbId, id, layFind(`.lay-mod[data-mod="${CSS.escape(id)}"]`) || e.currentTarget, null)),
    h('div', { class: 'lay-sep' }),
    layAct(tt('↑ 위로 이동'), () => layDo((x) => layModShift(x, id, -1)), i <= 0),
    layAct(tt('↓ 아래로 이동'), () => layDo((x) => layModShift(x, id, 1)), i >= list.length - 1),
    layAct(inSide ? tt('← 페이지로 옮기기') : tt('→ 패널로 옮기기'), () => layDo((x) => layModMove(x, id, inSide ? 'page' : 'side', Infinity))),
    layAct(tt('▤ 속성 그룹에 추가'), (e) => {
      if (!secs.length) { layDo((x) => layModRemove(x, id)); closePop(); return }
      openMenu(e.currentTarget.getBoundingClientRect(), secs.map((s) => ({ label: s.name || tt('새 섹션'), icon: 'folder', action: () => { layDo((x) => layModRemove(x, id, s.id)); closePop() } })))
    }),
    layAct(tt('🗑 레이아웃에서 제거'), () => { layDo((x) => layModRemove(x, id, ((x.sections || [])[0] || {}).id || '')); closePop() }, false, 'danger'))
}
/** 커스텀 블록 모듈: 데이터 연결 · 위/아래 · 패널/페이지 · 제거 */
function layPlgPop(key) {
  const L = LAY && LAY.draft, m = L && (L.mods || {})[key]
  if (!m) return null
  const inSide = (L.side || []).includes(key), list = inSide ? L.side : L.page || [LAY_GROUP], i = list.indexOf(key), n = plgModName(m)
  return h('div', { class: 'lay-popbox' },
    h('div', { class: 'lay-pop-hd' }, uiIcon(n.icon), h('b', null, n.name)),
    plgDeclAt(m, false) ? layAct(tt('데이터 연결…'), () => { const dbId = LAY.dbId; closePop(); void plgOpenLink({ mod: { dbId, key } }) }) : null,
    h('div', { class: 'lay-sep' }),
    layAct(tt('↑ 위로 이동'), () => layDo((x) => layModShift(x, key, -1)), i <= 0),
    layAct(tt('↓ 아래로 이동'), () => layDo((x) => layModShift(x, key, 1)), i >= list.length - 1),
    layAct(inSide ? tt('← 페이지로 옮기기') : tt('→ 패널로 옮기기'), () => layDo((x) => layModMove(x, key, inSide ? 'page' : 'side', Infinity))),
    layAct(tt('🗑 레이아웃에서 제거'), () => { layDo((x) => layModRemove(x, key)); closePop() }, false, 'danger'))
}
/** 페이지 토론 · 콘텐츠 모듈의 메뉴: 둘 사이에서만 순서를 바꾼다 */
function layBottomItems(key) {
  const first = (LAY.draft.bottom === 'content' ? 'content' : 'discuss') === key, both = LAY.draft.discuss !== false
  return [
    both && !first && { label: tt('위로 이동'), icon: 'arrow-up', action: () => layDo((x) => layModMove(x, key, 'bottom', 0)) },
    both && first && { label: tt('아래로 이동'), icon: 'arrow-down', action: () => layDo((x) => layModMove(x, key, 'bottom', 2)) },
    key === 'discuss' && { label: tt('페이지 토론 숨기기'), icon: 'eye-off', action: () => layDo((x) => { x.discuss = false }) },
    key === 'content' && !both && { label: tt('페이지 토론 보이기'), icon: 'eye', action: () => layDo((x) => { delete x.discuss }) },
  ].filter(Boolean)
}
/** "+": 이 자리(zone · index)에 속성 모듈 추가 — 기존 속성 사용(고정 · 그룹 속성도) · 새 속성 생성 */
function layAddPop(anchor, zone, index) {
  openPop(anchor, () => {
    const dbp = LAY && dbPageOf(LAY.dbId)
    if (!dbp) return null
    const box = h('div', { class: 'lay-popbox' }), lists = h('div', { class: 'lay-lists' })
    const add = (id) => { layDo((x) => layModAdd(x, id, zone, index)); closePop() }
    const paint = (q = '') => {
      const mods = layModProps(LAY.draft)
      const props = dbp.db.props.filter((p) => p.type !== 'title' && !mods.has(p.id) && layMatch(p, q))
      const types = Object.entries(DB_TYPES).filter(([t, def]) => t !== 'title' && (!q || def.label.toLowerCase().includes(q))), plgs = plgModChoices(q)
      lists.replaceChildren(
        h('div', { class: 'lay-sec' }, tt('기존 속성 사용')),
        h('div', { class: 'lay-list' }, props.map((p) => h('button', { type: 'button', class: 'lay-row lay-pick', dataset: { pid: p.id }, onmousedown: (e) => e.preventDefault(), onclick: () => add(p.id) },
          h('span', { class: 'pi' }, typeIcon(p.type)), h('span', { class: 'pn' }, p.name || tt('제목 없음')))),
        props.length ? null : h('div', { class: 'lay-empty faint' }, tt('결과 없음'))),
        h('div', { class: 'lay-sec' }, tt('새 속성 생성')),
        h('div', { class: 'lay-types' }, types.map(([t, def]) => h('button', { type: 'button', class: 'lay-type', dataset: { type: t }, onmousedown: (e) => e.preventDefault(),
          onclick: () => { closePop(); const id = layNewProp(t); layDo((x) => layModAdd(x, id, zone, index)); layAfterNew(id) } }, typeIcon(t), h('span', null, def.label)))),
        ...(plgs.length ? [h('div', { class: 'lay-sec' }, tt('커스텀 블록')), h('div', { class: 'lay-list' }, plgs.map((c) => h('button', { type: 'button', class: 'lay-row lay-pick', dataset: { plg: c.plugin + ':' + c.kind }, onmousedown: (e) => e.preventDefault(),
          onclick: () => { closePop(); layDo((x) => plgModAdd(x, c, zone, index)) } }, h('span', { class: 'pi' }, uiIcon(c.icon)), h('span', { class: 'pn' }, c.name))))] : []))
    }
    const q = laySearch((v) => paint(v), tt('속성 검색 또는 유형…'))
    paint()
    box.append(h('div', { class: 'lay-pop-hd' }, h('b', null, zone === 'side' ? tt('패널에 추가') : tt('페이지에 추가'))), q, lists)
    return box
  }, { focus: '.lay-q', cls: 'lay-pop' })
}

// ---- 탭 ----------------------------------------------------------------------------------------
/** 탭 설정: 콘텐츠면 이름만, 데이터 소스 탭은 이름 · 관계형으로 걸러 보기 · 삭제 */
function layTabPop(anchor, tabId) {
  openPop(anchor, () => {
    const dbp = LAY && dbPageOf(LAY.dbId)
    if (!dbp) return null
    const L = LAY.draft, t = tabId ? (L.tabs || []).find((x) => x.id === tabId) : null
    if (tabId && !t) return null
    const box = h('div', { class: 'lay-popbox' })
    const name = h('input', { type: 'text', class: 'pname', value: t ? t.name : L.contentName || '', placeholder: t ? rowTabName({ ...t, name: '' }) : tt('콘텐츠'), 'aria-label': tt('탭 이름'), spellcheck: 'false' })
    const setName = () => layDo((x) => { const v = name.value.trim(); if (t) { const y = (x.tabs || []).find((z) => z.id === t.id); if (y) y.name = v } else x.contentName = v })
    name.addEventListener('change', setName)
    name.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); setName() } })
    box.append(h('div', { class: 'lay-pop-hd' }, h('b', null, t ? tt('탭 설정') : tt('설정 보기'))), h('div', { class: 'lay-field' }, h('label', null, tt('이름')), name))
    if (!t) return box
    const src = dbPageOf(t.db)
    box.append(h('div', { class: 'lay-field' }, h('label', null, tt('데이터 소스')), h('div', { class: 'lay-src' }, src ? [h('span', { class: 'lay-db-ic' }, pageIcon(src)), titleOf(src)] : tt('찾을 수 없는 데이터베이스'))))
    if (src) box.append(h('div', { class: 'lay-field' }, h('label', null, tt('이 페이지와 이어진 행만')), layRelSel(src, dbp, t.relNew ? '@new' : t.rel || '', (v) => layDo((x) => { const y = (x.tabs || []).find((z) => z.id === t.id); if (!y) return; delete y.rel; delete y.relNew; if (v === '@new') y.relNew = true; else if (v) y.rel = v }))))
    box.append(h('div', { class: 'faint lay-note' }, tt('레이아웃 · 필터 · 정렬은 탭 안의 보기 막대에서 바꿉니다.')),
      h('div', { class: 'lay-sep' }),
      layAct(tt('🗑 탭 삭제'), () => { closePop(); layDo((x) => { x.tabs = (x.tabs || []).filter((z) => z.id !== t.id) }); LAY.tab = ''; layRender() }, false, 'danger'))
    return box
  }, { focus: '.pname', cls: 'lay-pop' })
}
/** 관계형 고르기: 걸러 보지 않음 · 원본 DB에서 이 DB를 가리키는 관계형 · 새 관계형 추가 */
function layRelSel(src, dbp, value, onchange) {
  const rels = src.db.props.filter((p) => p.type === 'relation' && p.db === dbp.id)
  return popSel([['', tt('걸러 보지 않음 — 모든 행')], ...rels.map((p) => [p.id, p.name, 'arrow-up-right']), ['@new', tt('새 관계형 추가'), 'plus']], value, onchange)
}
/** "+": 기존 데이터 소스 연결 → 이름 · 관계형 → 보기 추가 */
function layAddTabPop(anchor) {
  const at = { getBoundingClientRect: () => anchor.isConnected ? anchor.getBoundingClientRect() : (layFind('.lay-tab-add') || document.body).getBoundingClientRect() }
  openPickPop(at, {
    placeholder: tt('데이터 소스 검색…'),
    model: () => {
      if (!LAY) return null
      return { multi: false, hint: tt('기존 데이터 소스 연결하기'), cur: [], empty: tt('결과 없음'),
        items: (q) => S.doc.pages.filter((p) => p.db && !p.tpl && (!q || titleOf(p).toLowerCase().includes(q.toLowerCase()))).slice(0, 80)
          .map((p) => ({ item: p.id, row: [h('span', { class: 'oi-ic' }, pageIcon(p)), h('span', null, titleOf(p))] })) }
    },
    pick: (id) => { setTimeout(() => layTabForm(at, id), 0); return false },
  })
}
function layTabForm(at, srcId) {
  let name = '', rel = null
  openPop(at, () => {
    const dbp = LAY && dbPageOf(LAY.dbId), src = dbPageOf(srcId)
    if (!dbp || !src) return null
    if (rel === null) rel = (src.db.props.find((p) => p.type === 'relation' && p.db === dbp.id) || {}).id || ''
    const inp = h('input', { type: 'text', class: 'pname', value: name, placeholder: titleOf(src), 'aria-label': tt('탭 이름'), spellcheck: 'false' })
    inp.addEventListener('input', () => { name = inp.value })
    const go = () => {
      const tab = { id: uid('lt'), name: name.trim(), db: src.id, views: [makeView('table', src.db.props)] }
      if (rel === '@new') tab.relNew = true; else if (rel) tab.rel = rel
      closePop()
      layDo((x) => { x.tabbed = true; x.tabs = [...(x.tabs || []), tab] })
      LAY.tab = tab.id
      layRender()
    }
    inp.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); go() } })
    return h('div', { class: 'lay-popbox' },
      h('div', { class: 'lay-pop-hd' }, h('b', null, tt('데이터 소스 연결'))),
      h('div', { class: 'lay-field' }, h('label', null, tt('이름')), inp),
      h('div', { class: 'lay-field' }, h('label', null, tt('보기 옵션')), h('button', { type: 'button', class: 'lay-src lay-src-btn', onclick: () => layAddTabPop(at) }, h('span', { class: 'lay-db-ic' }, pageIcon(src)), titleOf(src), svgIcon('chevron-right'))),
      h('div', { class: 'lay-field' }, h('label', null, tt('이 페이지와 이어진 행만')), layRelSel(src, dbp, rel, (v) => { rel = v })),
      h('button', { type: 'button', class: 'lay-go', onclick: go }, tt('보기 추가')))
  }, { focus: '.pname', cls: 'lay-pop' })
}

// ---- 끌어서 옮기기 --------------------------------------------------------------------------------
/** 손잡이를 누르고 움직이면 slots()의 자리 중 가장 가까운 곳에 선을 보이고, 놓으면 drop(그 자리의 v) */
function layDrag(e, src, slots, drop) {
  if (e.button !== 0) return
  e.preventDefault(); e.stopPropagation()
  const x0 = e.clientX, y0 = e.clientY
  let on = false, line = null, cur = null, list = []
  const move = (ev) => {
    if (!on) {
      if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 4) return
      on = true; list = slots(); src.classList.add('lay-dragging'); line = h('div', { class: 'lay-drop' }); document.body.append(line)
    }
    cur = null
    let best = Infinity
    for (const s of list) {
      const dx = ev.clientX < s.x ? s.x - ev.clientX : ev.clientX > s.x + s.w ? ev.clientX - s.x - s.w : 0
      const d = Math.abs(ev.clientY - s.y) + dx * 2
      if (d < best) { best = d; cur = s }
    }
    if (cur) Object.assign(line.style, { left: cur.x + 'px', top: cur.y - 1 + 'px', width: cur.w + 'px' })
  }
  const up = () => {
    removeEventListener('pointermove', move, true); removeEventListener('pointerup', up, true)
    if (!on) return
    if (LAY) LAY.dragAt = Date.now()
    src.classList.remove('lay-dragging'); line.remove()
    if (cur) drop(cur.v)
  }
  addEventListener('pointermove', move, true); addEventListener('pointerup', up, true)
}
/** 목록 상자 box 안 칸들(els) 사이의 자리: 각 칸 위 + 마지막 칸 아래, 빈 목록이면 가운데 하나. v(i) → 그 자리 값 */
function laySlotsOf(box, els, v) {
  const r = box.getBoundingClientRect()
  if (!els.length) return [{ x: r.left, y: r.top + r.height / 2, w: r.width, v: v(0) }]
  const out = els.map((el, i) => ({ x: r.left, y: el.getBoundingClientRect().top, w: r.width, v: v(i) }))
  out.push({ x: r.left, y: els[els.length - 1].getBoundingClientRect().bottom, w: r.width, v: v(els.length) })
  return out
}
/** 팝오버 목록의 속성 줄 끌기: boxes()의 .lay-list 안에서. drop(id, 목록 상자, 그 앞 속성 id | '') */
function layListDrag(e, id, boxes, drop) {
  const src = e.currentTarget.closest('.lay-row')
  layDrag(e, src, () => boxes().flatMap((box) => {
    const els = Array.from(box.querySelectorAll(':scope > .lay-row'))
    return laySlotsOf(box, els, (i) => ({ box, before: els[i] ? els[i].dataset.pid : '' }))
  }), (v) => { if (v.before !== id) drop(id, v.box, v.before) })
}
/** 캔버스 모듈 끌기: 속성 그룹 · 속성 모듈은 본문 쪽과 패널 사이, 토론 · 콘텐츠는 둘 사이에서만 */
function layModDrag(e, key, zone, box) {
  closePop(); closeMenu()
  const zones = zone === 'bottom' ? ['bottom'] : ['page', 'side']
  layDrag(e, box, () => zones.flatMap((z) => {
    const els = Array.from(document.querySelectorAll(`#lay-ed .lay-mod[data-zone="${z}"]`))
    const holder = z === 'side' ? layFind('.lay-side') : layFind('.lay-page')
    if (!holder) return []
    if (z === 'side' && !els.length) { const r = holder.getBoundingClientRect(); return [{ x: r.left, y: r.top + 60, w: r.width, v: { zone: z, index: 0 } }] }
    const r = holder.getBoundingClientRect()
    return laySlotsOf(holder, els, (i) => ({ zone: z, index: i })).map((s) => ({ ...s, x: r.left + 8, w: r.width - 16 }))
  }), (v) => layDo((x) => layModMove(x, key, v.zone, v.index)))
}
