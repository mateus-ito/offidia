// ---- 페이지 템플릿 ----------------------------------------------------------------
// 페이지(와 하위 페이지·DB·행)를 통째로 찍어 내는 틀. DB의 "새 행 템플릿"과는 다른 기능이다.
// 내 템플릿은 doc.templates에 사본으로 들어 있고, 고칠 때는 편집용 페이지(page.tplEdit = 템플릿 id)를 문서에 꺼내
// 보통 페이지처럼 고친 뒤 "템플릿에 저장"으로 다시 넣는다(편집용 페이지는 그때 사라진다).
/**
 * 페이지 묶음을 깊이 복제한다: 페이지·블록·동기화 묶음 id를 새로 발급하고, 묶음 안을 가리키는 부모·하위 페이지 블록·
 * 데이터베이스 블록·글 안의 링크(멘션·블록 링크)·버튼 동작·기본 행 템플릿·속성 값을 새 id로 다시 잇는다.
 * 묶음 밖을 가리키는 링크와 자산 참조(asset:키)는 그대로 둔다. 댓글·즐겨찾기는 가져가지 않는다.
 * rootAs를 주면 루트는 그 id의 (이미 있는) 페이지를 뜻한다 — 루트의 블록만 가져다 쓸 때.
 * 반환: { root, pages: [root, ...나머지] }
 */
function clonePageTree(pages, rootId, rootAs = null) {
  const pmap = new Map(pages.map((p) => [p.id, p.id === rootId && rootAs ? rootAs : uid('p')]))
  const bmap = new Map(), smap = new Map()
  for (const p of pages) for (const b of p.blocks || []) bmap.set(b.id, uid('b'))
  const ref = (v) => (typeof v === 'string' && pmap.has(v) ? pmap.get(v) : v)
  const fix = (html) => {
    if (!str(html).includes('data-page')) return html
    const d = INERT.createElement('div')
    d.innerHTML = html
    for (const a of d.querySelectorAll('a[data-page]')) {
      const old = a.getAttribute('data-page'), id = pmap.get(old) || old, blk = a.getAttribute('data-block')
      if (blk != null) {
        const nb = bmap.get(blk) || blk
        if (id === old && nb === blk) continue
        a.setAttribute('href', `#p/${id}/b/${nb}`); a.setAttribute('data-page', id); a.setAttribute('data-block', nb)
      } else if (id !== old) { a.setAttribute('href', '#p/' + id); a.setAttribute('data-page', id) }
    }
    return d.innerHTML
  }
  const block = (b) => {
    const c = { ...b, id: bmap.get(b.id) || uid('b') }
    if (c.type === 'page') c.page = ref(c.page)
    if (c.type === REF_TYPE) { c.page = ref(c.page); if (c.block && bmap.has(c.block)) c.block = bmap.get(c.block) } // 끼워 넣기: 함께 복제한 페이지 · 블록을 따라간다
    if (c.type === 'database') { c.db = ref(c.db); if (Array.isArray(c.views)) for (const v of c.views) { if (isObj(v) && v.db) v.db = ref(v.db); if (isObj(v) && Array.isArray(v.subOpen)) v.subOpen = v.subOpen.map(ref) } } // 링크된 보기의 하위 항목 펼침 상태
    if (c.type === 'synced') { if (!smap.has(c.sync)) smap.set(c.sync, 's-' + uid('b')); c.sync = smap.get(c.sync) }
    if (c.type === 'button' && Array.isArray(c.actions)) c.actions = btnRemapSteps(c.actions, ref, (u) => mapBlockHtml(u, fix)) // 단계가 가리키는 페이지 · DB · 관계형 값 · 템플릿 블록
    if (c.type === 'plugin' && c.bind) Object.assign(c, plgNodeMapped(c, ref)) // 커스텀 블록의 데이터 연결
    return mapBlockHtml(c, fix) // 글 · 캡션 · 표의 칸(이미 깊은 사본이라 제자리에서 고친다)
  }
  const now = nowIso()
  const out = pages.map((p) => {
    const c = cloneJson(p)
    c.id = pmap.get(p.id)
    c.parent = pmap.get(p.parent) || null
    c.created = now
    for (const k of ['updated', 'fav', 'tplEdit', 'locked']) delete c[k] // 잠금은 가져가지 않는다: 템플릿으로 만든 페이지·편집용 페이지가 잠긴 채 생기지 않게
    if (isObj(c.db) && pmap.has(c.db.defaultTemplate)) c.db.defaultTemplate = pmap.get(c.db.defaultTemplate)
    if (isObj(c.db) && Array.isArray(c.db.views)) for (const v of c.db.views) if (isObj(v) && Array.isArray(v.subOpen)) v.subOpen = v.subOpen.map(ref) // 하위 항목의 펼침 상태도 사본의 행으로(subitems·deps 설정은 속성 id라 그대로 맞는다)
    // 관계형: 함께 복제된 DB끼리는 사본끼리 잇고, 묶음 밖의 DB와는 한쪽 방향으로 남긴다(밖의 짝 속성은 사본을 모른다)
    if (isObj(c.db) && Array.isArray(c.db.props)) for (const x of c.db.props) if (x.type === 'relation') { if (pmap.has(x.db)) x.db = pmap.get(x.db); else delete x.pair }
    if (isObj(c.db)) c.db.props = btnRemapProps(c.db.props, ref) // 버튼 단계: 함께 찍어 낸 DB · 페이지는 사본으로
    if (isObj(c.db) && Array.isArray(c.db.views)) c.db.views = c.db.views.map((v) => plgNodeMapped(v, ref)) // 커스텀 보기의 데이터 연결
    if (isObj(c.db) && isObj(c.db.layout)) c.db.layout = rowLayoutRemapped(c.db.layout, ref) // 레이아웃 탭: 함께 찍어 낸 DB는 사본으로
    if (isObj(c.props)) for (const [k, v] of Object.entries(c.props)) c.props[k] = Array.isArray(v) ? v.map(ref) : ref(v)
    c.blocks = (c.blocks || []).map(block)
    mapTitleHtml(c, fix) // 제목 안 멘션도 사본끼리(page-title.js)
    cmStripPage(c)
    return c
  })
  const root = out[Math.max(0, pages.findIndex((p) => p.id === rootId))]
  return { root, pages: [root, ...out.filter((p) => p !== root)] }
}
/** 페이지들을 parentId의 마지막 자손 뒤에(없으면 맨 끝에) 넣는다(commit 안에서). */
function addPagesUnder(parentId, list) {
  if (!list.length) return
  const all = S.doc.pages
  let at = all.length
  if (parentId && pageById(parentId)) { const d = pageDescendants(parentId); at = all.indexOf(d.length ? d[d.length - 1] : pageById(parentId)) + 1 }
  all.splice(at, 0, ...list)
}
/** 페이지들을 휴지통을 거치지 않고 없앤다(commit 안에서). 편집용 페이지를 거둘 때. */
function removePagesHard(ids) {
  S.doc.pages = S.doc.pages.filter((q) => !ids.has(q.id))
  if (!S.doc.pages.length) S.doc.pages.push(newPage(tt('새 페이지')))
  if (ids.has(S.doc.home)) S.doc.home = S.doc.pages[0].id
}

const tb = (type, html = '', extra) => Object.assign(newBlock(type), type === 'code' ? { text: html } : type === 'divider' ? {} : type === 'page' ? { page: html } : type === 'database' ? { db: html } : { html }, extra)
const tplDb = (id, parent, title, props, views, rows) => [
  { id, title, icon: '', parent, blocks: [], db: normalizeDb({ props, views: views.map((v) => makeView(v, props)) }) },
  ...rows.map(([rt, rp], i) => ({ id: `${id}-r${i}`, title: rt, icon: '', parent: id, blocks: [], props: rp })),
]
const tplToday = () => fmtDate(ymd(new Date()))
/** 기본 제공 템플릿. make()는 [루트, ...하위] 페이지 묶음을 새로 만든다(id는 쓸 때 다시 발급된다). */
const BUILTIN_TEMPLATES = [
  { id: 'builtin:meeting', name: tt('회의록'), icon: '📝', desc: tt('안건 · 논의 · 결정 사항 · 할 일'), make: () => [{ id: 'r', title: tt('회의록'), icon: '📝', parent: null, blocks: [
    tb('p', tt('<b>날짜</b> {date}', { date: tplToday() })), tb('p', tt('<b>참석자</b> ')), tb('p', tt('<b>장소</b> ')),
    tb('h2', tt('안건')), tb('number', tt('첫 번째 안건')), tb('number', tt('두 번째 안건')),
    tb('h2', tt('논의 내용')), tb('bullet', ''),
    tb('h2', tt('결정 사항')), tb('bullet', ''),
    tb('h2', tt('할 일')), tb('todo', tt('담당자 — 할 일 (기한)')), tb('todo', ''),
    tb('callout', tt('다음 회의: '), { icon: '🗓️' }),
  ] }] },
  { id: 'builtin:todo', name: tt('할 일 목록'), icon: '✅', desc: tt('오늘 · 이번 주 · 나중에'), make: () => [{ id: 'r', title: tt('할 일 목록'), icon: '✅', parent: null, blocks: [
    tb('h2', tt('오늘')), tb('todo', tt('가장 중요한 일 한 가지')), tb('todo', ''), tb('todo', ''),
    tb('h2', tt('이번 주')), tb('todo', ''), tb('todo', ''),
    tb('h2', tt('나중에')), tb('todo', ''),
    tb('divider'), tb('callout', tt('끝낸 일은 체크하고, 하루를 마칠 때 남은 일을 내일로 옮기세요.'), { icon: '💡' }),
  ] }] },
  { id: 'builtin:diary', name: tt('일기'), icon: '📔', desc: tt('오늘 있었던 일 · 좋았던 점 · 내일 할 일'), make: () => [{ id: 'r', title: tt('{date} 일기', { date: tplToday() }), icon: '📔', parent: null, blocks: [
    tb('quote', tt('오늘의 한 줄: ')),
    tb('h3', tt('오늘 있었던 일')), tb('p', ''),
    tb('h3', tt('좋았던 점')), tb('bullet', ''),
    tb('h3', tt('아쉬웠던 점')), tb('bullet', ''),
    tb('h3', tt('내일 할 일')), tb('todo', ''),
  ] }] },
  { id: 'builtin:project', name: tt('프로젝트 계획'), icon: '🚀', desc: tt('목표 · 일정 · 작업 보드 · 회의 메모(하위 페이지)'), make: () => [
    { id: 'r', title: tt('프로젝트 계획'), icon: '🚀', parent: null, blocks: [
      tb('callout', tt('<b>목표</b> 이 프로젝트가 끝나면 무엇이 달라지나요? 한 문장으로 적어 보세요.'), { icon: '🎯' }),
      tb('h2', tt('개요')), tb('bullet', tt('<b>배경</b> ')), tb('bullet', tt('<b>범위</b> ')), tb('bullet', tt('<b>함께하는 사람</b> ')),
      tb('h2', tt('일정')), tb('number', tt('준비 — ')), tb('number', tt('진행 — ')), tb('number', tt('마무리 — ')),
      tb('h2', tt('작업')), tb('database', 'tasks'),
      tb('h2', tt('관련 문서')), tb('page', 'notes'),
      tb('h2', tt('위험 요소')), tb('toggle', tt('일정이 밀리면?'), { open: true }), tb('p', tt('대응 방법을 적어 두세요.'), { indent: 1 }),
    ] },
    ...tplDb('tasks', 'r', tt('작업'), [
      { id: 'title', name: tt('작업', null, 'prop'), type: 'title' },
      { id: 'c-state', name: tt('상태'), type: 'status', options: [{ id: 'o-todo', name: tt('시작 전'), color: 'default' }, { id: 'o-doing', name: tt('진행 중'), color: 'blue' }, { id: 'o-done', name: tt('완료'), color: 'green' }] },
      { id: 'c-who', name: tt('담당'), type: 'text' }, { id: 'c-due', name: tt('마감'), type: 'date' },
    ], ['board', 'table'], [[tt('요구 사항 정리'), { 'c-state': 'o-doing' }], [tt('일정 잡기'), { 'c-state': 'o-todo' }], [tt('킥오프 회의'), { 'c-state': 'o-todo' }]]),
    { id: 'notes', title: tt('회의 메모'), icon: '🗒️', parent: 'r', blocks: [
      tb('p', tt('<a href="#p/r" data-page="r">프로젝트 계획</a>의 회의 내용을 날짜별로 적습니다.')),
      tb('h3', tplToday()), tb('bullet', ''),
    ] },
  ] },
  { id: 'builtin:reading', name: tt('읽기 목록'), icon: '📚', desc: tt('읽을 것을 표와 보드로 관리'), make: () => [
    { id: 'r', title: tt('읽기 목록'), icon: '📚', parent: null, blocks: [
      tb('p', tt('읽고 싶은 책·글·영상을 모아 두고 상태를 바꿔 가며 관리합니다. 행을 열면 메모를 남길 수 있어요.')),
      tb('database', 'list'),
    ] },
    ...tplDb('list', 'r', tt('읽기 목록'), [
      { id: 'title', name: tt('제목'), type: 'title' },
      { id: 'c-state', name: tt('상태'), type: 'status', options: [{ id: 'o-todo', name: tt('읽을 예정'), color: 'default' }, { id: 'o-doing', name: tt('읽는 중'), color: 'blue' }, { id: 'o-done', name: tt('다 읽음'), color: 'green' }] },
      { id: 'c-kind', name: tt('종류'), type: 'select', options: [{ id: 'o-book', name: tt('책'), color: 'brown' }, { id: 'o-article', name: tt('글'), color: 'purple' }, { id: 'o-video', name: tt('영상'), color: 'red' }] },
      { id: 'c-url', name: tt('링크'), type: 'url' }, { id: 'c-score', name: tt('평점'), type: 'number' }, { id: 'c-done', name: tt('다 읽은 날'), type: 'date' },
    ], ['table', 'board'], [[tt('첫 번째로 읽을 것'), { 'c-state': 'o-todo', 'c-kind': 'o-book' }], ['', { 'c-state': 'o-todo' }]]),
  ] },
  { id: 'builtin:weekly', name: tt('주간 계획'), icon: '🗓️', desc: tt('이번 주 목표와 요일별 할 일'), make: () => [{ id: 'r', title: tt('주간 계획'), icon: '🗓️', parent: null, blocks: [
    tb('callout', tt('<b>이번 주 목표</b> '), { icon: '🎯' }),
    ...[1, 2, 3, 4, 5].flatMap((i) => [tb('h3', fmtDow(i, 'long')), tb('todo', '')]),
    tb('h3', tt('주말')), tb('bullet', ''),
    tb('h2', tt('돌아보기')), tb('bullet', tt('잘된 일: ')), tb('bullet', tt('다음 주에 바꿀 것: ')),
  ] }] },
]
const allTemplates = () => [...templatesOf(), ...BUILTIN_TEMPLATES]
const tplById = (id) => templatesOf().find((t) => t.id === id) || null
function tplSource(t) {
  if (!t.make) return { pages: t.pages, root: t.root }
  const pages = t.make()
  for (const p of pages) p.blocks = p.blocks.map((b) => normalizeBlock(b, b.id))
  return { pages, root: pages[0].id }
}

/** 페이지(와 하위 페이지·DB·행)를 내 템플릿으로 저장한다. 원본은 그대로 둔다. 반환: 템플릿 */
function saveAsTemplate(id) {
  const p = pageById(id)
  if (!p || !needEdit()) return null
  endRun()
  const { root, pages } = clonePageTree([p, ...pageDescendants(id)], id)
  root.parent = null
  delete root.props // DB의 행이었다면 속성 값은 두고 온다
  delete root.tpl
  const tpl = { id: uid('tpl'), name: p.title || tt('제목 없는 템플릿'), icon: p.icon || '', created: nowIso(), root: root.id, pages }
  commit(() => setExtra('templates', [...templatesOf(), tpl]), { render: false })
  toastAction(tt('“{name}”을(를) 페이지 템플릿으로 저장했습니다', { name: tpl.name }), tt('템플릿 보기'), () => openTemplates(), 5000)
  return tpl
}
/** 템플릿으로 새 페이지(하위 페이지까지)를 만들고 연다. 반환: 새 루트 페이지 id */
function newPageFromTemplate(tpl, parentId = null) {
  if (!needEdit()) return null
  if (parentId && !pageById(parentId)) parentId = null
  const src = tplSource(tpl)
  const { root, pages } = clonePageTree(src.pages, src.root)
  root.parent = parentId
  const at = new Date()
  for (const q of pages) if (!q.tpl) resolveDynBlocks(q.blocks, at) // 템플릿의 오늘 → 만드는 날(template-dyn-dates.js). 안의 행 템플릿은 그대로
  commit(() => {
    addPagesUnder(parentId, pages)
    if (parentId) { S.expanded.add(parentId); lsSet(expandKey(), [...S.expanded]) }
  }, { render: false })
  go(root.id)
  return root.id
}
/** 템플릿의 본문을 지금 있는 페이지에 넣는다. blockId가 있으면 그 블록 자리에(빈 블록이면 바꿔 넣고), 없으면 본문 전체를 바꾼다. */
function fillFromTemplate(tpl, pageId, blockId = null) {
  const p = pageById(pageId)
  if (!p || p.db || !needEdit()) return false
  if (pageLocked(p)) { toast(tt('잠긴 페이지입니다. 잠금을 해제한 뒤 템플릿을 넣으세요.')); return false }
  const src = tplSource(tpl)
  const asDb = !!src.pages.find((q) => q.id === src.root).db // 루트가 데이터베이스인 템플릿은 인라인 데이터베이스로 넣는다
  const { root, pages } = clonePageTree(src.pages, src.root, asDb ? null : p.id)
  const at = new Date()
  for (const q of pages) if (!q.tpl) resolveDynBlocks(q.blocks, at) // 템플릿의 오늘 → 넣는 날(template-dyn-dates.js)
  commit(() => {
    let list = root.blocks
    if (asDb) { root.parent = p.id; list = [newBlock('database', { db: root.id })] }
    if (blockId) {
      const anchor = blockById(blockId, p), i = anchor ? p.blocks.indexOf(anchor) : p.blocks.length - 1
      if (anchor) for (const b of list) setIndent(b, indentOf(b) + indentOf(anchor))
      if (anchor && isRich(anchor.type) && !htmlToText(anchor.html)) p.blocks.splice(i, 1, ...list); else p.blocks.splice(i + 1, 0, ...list)
    } else {
      p.blocks = list
      // 새로 만든 페이지는 기본 제목('새 페이지' — addPage)을 달고 있다: 사람이 지은 제목이 아니므로 템플릿의 제목으로 바꾼다
      if (!p.title || p.title === tt('새 페이지')) { p.title = root.title; delete p.titleHtml; if (!asDb && richTitle(root)) p.titleHtml = richTitle(root) } // 서식 제목째(page-title.js)
      if (!p.icon) p.icon = root.icon
      if (!asDb) for (const k of ['cover', 'coverPos', 'font', 'smallText', 'fullWidth']) if (root[k] != null && p[k] == null) p[k] = root[k]
      if (!asDb && pageTags(root).length) setPageTags(p, [...pageTags(p), ...pageTags(root)]) // 템플릿의 태그는 더한다
    }
    if (!p.blocks.length) p.blocks.push(newBlock('p'))
    addPagesUnder(p.id, asDb ? pages : pages.slice(1))
  })
  return true
}
function renameTemplate(tplId, name) {
  const t = tplById(tplId)
  name = str(name).trim()
  if (!t || !name || name === t.name || !needEdit()) return false
  commit(() => setExtra('templates', templatesOf().map((x) => (x.id === tplId ? { ...x, name } : x))), { render: false })
  renderAll()
  return true
}
function removeTemplate(tplId) {
  if (!tplById(tplId) || !needEdit()) return false
  commit(() => setExtra('templates', templatesOf().filter((x) => x.id !== tplId)), { render: false })
  renderAll()
  return true
}
/** 템플릿 편집용 페이지(와 그 하위 페이지·행)의 id들. 문서에 잠깐 꺼내 둔 작업용 사본이라
 *  검색·알림·내보내기(전체)·사이드바·즐겨찾기·최근·백링크·멘션 후보에는 내놓지 않는다(템플릿 창의 "고치기"로 다시 연다). */
const NO_IDS = new Set()
/** 꺼내 둔 편집용 페이지들. 고치던 템플릿이 삭제된 것은 뺀다(돌아갈 길이 없으니 보통 페이지처럼 트리에 보인다). */
const tplEditRoots = () => S.doc.pages.filter((p) => p.tplEdit && tplById(p.tplEdit))
function tplEditIds() {
  const roots = tplEditRoots()
  if (!roots.length) return NO_IDS
  const ids = new Set()
  for (const r of roots) { ids.add(r.id); for (const d of pageDescendants(r.id)) ids.add(d.id) }
  return ids
}
/** 템플릿 고치기: 편집용 페이지를 문서에 꺼내 연다(이미 꺼내 둔 것이 있으면 그리로). */
const TPL_BACK = new Map() // 편집용 페이지 id → 돌아갈 페이지 id
function editTemplate(tplId) {
  const t = tplById(tplId)
  if (!t || !needEdit()) return null
  const open = S.doc.pages.find((p) => p.tplEdit === t.id)
  if (open) { go(open.id); return open.id }
  const { root, pages } = clonePageTree(t.pages, t.root)
  root.tplEdit = t.id
  TPL_BACK.set(root.id, S.pageId)
  commit(() => addPagesUnder(null, pages), { render: false })
  go(root.id)
  return root.id
}
/** 편집용 페이지를 거두고 돌아간다. save면 그 내용을 템플릿에 다시 넣는다(템플릿이 없어졌으면 새 템플릿으로). */
function closeTplEdit(pageId, save) {
  const p = pageById(pageId)
  if (!p || !p.tplEdit || !needEdit()) return false
  endRun()
  const t = tplById(p.tplEdit)
  const tree = [p, ...pageDescendants(p.id)], ids = new Set(tree.map((q) => q.id))
  const { root, pages } = clonePageTree(tree, p.id)
  root.parent = null
  const back = TPL_BACK.get(p.id)
  commit(() => {
    if (save && t) setExtra('templates', templatesOf().map((x) => (x.id === t.id ? { ...x, icon: p.icon || '', root: root.id, pages } : x)))
    else if (save) setExtra('templates', [...templatesOf(), { id: uid('tpl'), name: p.title || tt('제목 없는 템플릿'), icon: p.icon || '', created: nowIso(), root: root.id, pages }])
    removePagesHard(ids)
  }, { render: false })
  TPL_BACK.delete(p.id)
  go(back && pageById(back) ? back : S.doc.home, { replace: true })
  if (save) toastAction(tt('템플릿 “{name}”을(를) 저장했습니다', { name: t ? t.name : p.title || tt('제목 없는 템플릿') }), tt('템플릿 보기'), () => openTemplates(), 4000)
  return true
}
function tplEditBanner(p) {
  const t = tplById(p.tplEdit), edit = S.mode === 'edit'
  return h('div', { class: 'x-banner tpl' }, h('span', null, '🧩'),
    h('span', { class: 'grow' }, t ? tt('페이지 템플릿 “{name}”을(를) 고치는 중입니다. “템플릿에 저장”을 누르면 앞으로 이 템플릿으로 만드는 페이지에 쓰이고, 이 편집용 페이지는 사라집니다.', { name: t.name })
      : tt('이 페이지가 고치던 템플릿은 삭제되었습니다. 새 템플릿으로 저장하거나 보통 페이지로 남길 수 있습니다.')),
    edit && h('button', { class: 'primary', onclick: () => closeTplEdit(p.id, true) }, t ? tt('템플릿에 저장') : tt('새 템플릿으로 저장')),
    edit && h('button', { onclick: async () => {
      if (await modal({ title: tt('편집 취소'), body: tt('이 편집용 페이지에서 고친 내용을 버릴까요? 템플릿은 그대로 남습니다.'), actions: [{ label: tt('계속 편집') }, { label: tt('버리기'), value: true, danger: true }] })) closeTplEdit(p.id, false)
    } }, tt('변경 취소')),
    edit && h('button', { title: tt('템플릿과의 연결을 끊고 보통 페이지로 둡니다'), onclick: () => commit(() => { delete p.tplEdit }) }, tt('보통 페이지로 남기기')))
}
/** 템플릿 고르기 · 관리. mode: new(새 페이지) · apply(빈 페이지를 템플릿으로 시작) · insert(/템플릿: 블록 자리에 넣기) */
function openTemplates({ mode = 'new', pageId = null, blockId = null } = {}) {
  if (!needEdit()) return
  const P = openPanel(mode === 'new' ? tt('🧩 페이지 템플릿') : mode === 'apply' ? tt('🧩 템플릿으로 시작') : tt('🧩 템플릿 넣기'))
  const useLabel = mode === 'new' ? tt('새 페이지 만들기') : mode === 'apply' ? tt('이 페이지에 적용') : tt('여기에 넣기')
  const cur = pageById(S.pageId)
  const under = h('input', { type: 'checkbox' })
  const use = (t) => {
    P.close()
    if (mode === 'new') newPageFromTemplate(t, under.checked && cur ? cur.id : null)
    else fillFromTemplate(t, mode === 'apply' ? pageId : S.pageId, mode === 'insert' ? blockId : null)
  }
  const q = h('input', { type: 'search', class: 'xp-in grow', placeholder: tt('템플릿 검색'), spellcheck: 'false' })
  const list = h('div', { class: 'xp-list' })
  const row = (t) => {
    const mine = !t.make
    let name
    if (mine) {
      name = h('input', { class: 'xp-name', value: t.name, spellcheck: 'false', title: tt('템플릿 이름'), 'aria-label': tt('템플릿 이름') })
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) name.blur() })
      name.addEventListener('change', () => { if (!renameTemplate(t.id, name.value)) name.value = t.name; else paint() })
    }
    return h('div', { class: 'xp-row', dataset: { tpl: t.id } },
      h('span', { class: 'ic' }, iconNode(t.icon || defaultPageIcon())),
      h('div', { class: 'main' }, mine ? name : h('b', null, t.name),
        h('small', null, mine ? tt('페이지 {n}개 · 저장: {when}', { n: t.pages.length, when: fmtWhen(t.created) }) : t.desc)),
      h('button', { class: 'xb primary', onclick: () => use(t) }, useLabel),
      mine && h('button', { class: 'xb', title: tt('이름 바꾸기'), onclick: () => { name.focus(); name.select() } }, tt('이름 바꾸기')),
      mine && h('button', { class: 'xb', title: tt('템플릿의 내용 고치기'), onclick: () => { P.close(); editTemplate(t.id) } }, S.doc.pages.some((p) => p.tplEdit === t.id) ? tt('편집 중 — 열기') : tt('편집')),
      mine && h('button', { class: 'xb danger', onclick: async () => {
        const ok = await modal({ title: tt('템플릿 삭제'), body: tt('페이지 템플릿 “{name}”을(를) 삭제할까요? 이 템플릿으로 이미 만든 페이지는 그대로 남습니다.', { name: t.name }),
          actions: [{ label: tt('취소') }, { label: tt('삭제'), value: true, danger: true }] })
        if (ok) { removeTemplate(t.id); paint() }
      } }, tt('삭제')),
      !mine && h('button', { class: 'xb', title: tt('내 템플릿으로 복사해 고칩니다'), onclick: () => {
        const src = tplSource(t), c = clonePageTree(src.pages, src.root)
        const nt = { id: uid('tpl'), name: t.name, icon: t.icon || '', created: nowIso(), root: c.root.id, pages: c.pages }
        commit(() => setExtra('templates', [...templatesOf(), nt]), { render: false })
        P.close(); editTemplate(nt.id)
      } }, tt('복사해서 고치기')))
  }
  const paint = () => {
    const ql = q.value.trim().toLowerCase(), hit = (t) => !ql || (t.name + ' ' + (t.desc || '')).toLowerCase().includes(ql)
    const mine = templatesOf().filter(hit), built = BUILTIN_TEMPLATES.filter(hit)
    list.textContent = ''
    list.append(h('div', { class: 'xp-sec' }, tt('내 템플릿')),
      ...(mine.length ? mine.map(row) : [h('div', { class: 'xp-empty' }, ql ? tt('결과 없음') : tt('아직 없습니다. 페이지의 ⋯ 메뉴나 사이드바 페이지 메뉴에서 “페이지 템플릿으로 저장”을 누르면 여기에 모입니다.'))]),
      h('div', { class: 'xp-sec' }, tt('기본 템플릿')), ...(built.length ? built.map(row) : [h('div', { class: 'xp-empty' }, tt('결과 없음'))]))
  }
  q.addEventListener('input', paint)
  P.body.append(h('div', { class: 'xp-bar' }, q,
    mode === 'new' && cur && !cur.db && h('label', { class: 'hist-toggle', title: tt('끄면 최상위에 만듭니다') }, under, tt('“{title}” 아래에 만들기', { title: titleOf(cur) }))), list)
  paint()
  q.focus()
}
/** 새 빈 페이지의 안내: 그냥 쓰거나 템플릿으로 시작 */
let tplHintEl = null
const isBlankPage = (p) => !p.db && isLivePage(p) && !isRowPage(p) && !pageLocked(p) && p.blocks.length <= 1 && p.blocks.every((b) => b.type === 'p' && !b.html && !indentOf(b))
function renderTplHint(p, edit) {
  tplHintEl = null
  if (!edit || !isBlankPage(p)) return
  tplHintEl = h('div', { class: 'tpl-hint' }, tt('빈 페이지입니다. 바로 쓰기 시작하거나 템플릿으로 시작하세요.'),
    h('div', { class: 'tpl-chips' },
      allTemplates().slice(0, 5).map((t) => h('button', { title: t.desc || tt('내 템플릿'), onclick: () => fillFromTemplate(t, p.id) }, iconNode(t.icon || defaultPageIcon()), ' ' + t.name)),
      h('button', { onclick: () => openTemplates({ mode: 'apply', pageId: p.id }) }, tt('템플릿 더 보기…'))))
  ui.page.append(tplHintEl)
}

