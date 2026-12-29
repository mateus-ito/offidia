// ===================================================================
// E2. 데이터베이스: 속성, 보기(표·보드·목록·갤러리·캘린더), 필터·정렬·검색, 행 페이지, CSV
// ===================================================================
// 모델
//  - DB = "db" 필드가 있는 페이지: { props: [{id, name, type, options?, format?, desc?}], views: [{id, name, type, sorts, filters, hidden, widths, group?, date?}] }
//  - 행 = parent가 DB 페이지인 페이지. 속성 값은 행의 props[속성 id]. 제목 속성(id "title")은 페이지 제목이다.
//  - 행 순서 = 문서 pages 배열에서의 순서(정렬이 없으면 이 순서로 보인다). 행 본문은 보통 페이지처럼 blocks.
//  - 인라인 DB = 블록 { type: 'database', db: DB 페이지 id }. 그 DB 페이지의 parent는 블록이 있는 페이지.
//  보기 상태(지금 보기, 검색어, 캘린더 달)는 문서에 넣지 않는다(바꿔도 파일이 바뀌지 않게).
const DB_TYPES = { // label: 화면 이름(지금 언어). 저장 값은 키(type)다(label은 새 속성의 기본 이름으로만 쓰인다).
  title: { label: tt('제목'), icon: 'type' }, text: { label: tt('텍스트'), icon: 'text' }, number: { label: tt('숫자'), icon: 'hash' },
  select: { label: tt('선택'), icon: 'circle-chevron-down' }, multi_select: { label: tt('다중 선택'), icon: 'list' }, status: { label: tt('상태'), icon: 'circle-dot-dashed' },
  date: { label: tt('날짜'), icon: 'calendar' }, checkbox: { label: tt('체크박스'), icon: 'square-check' }, url: { label: 'URL', icon: 'link' },
  email: { label: tt('이메일'), icon: 'at-sign' }, phone: { label: tt('전화번호'), icon: 'phone' }, person: { label: tt('사람'), icon: 'users' },
  created_time: { label: tt('생성 일시'), icon: 'clock' }, last_edited_time: { label: tt('최종 편집 일시'), icon: 'clock-arrow-up' },
  created_by: { label: tt('생성자'), icon: 'user' }, last_edited_by: { label: tt('최종 편집자'), icon: 'user-pen' },
  formula: { label: tt('수식'), icon: 'sigma' }, relation: { label: tt('관계형'), icon: 'arrow-up-right' }, rollup: { label: tt('롤업'), icon: 'search' },
  files: { label: tt('파일과 미디어'), icon: 'paperclip' }, button: { label: tt('버튼'), icon: 'mouse-pointer-click' }, unique_id: { label: 'ID', icon: 'fingerprint' },
}
const OPTION_TYPES = new Set(['select', 'multi_select', 'status'])
// 칸에서 직접 고칠 수 없는 유형. 수식·롤업·버튼은 저장된 값이 없고(계산), ID는 행을 만들 때 매긴다. 생성자·최종 편집자는 행 페이지의 by · editor를 읽는다(구성원 — people.js).
const READONLY_TYPES = new Set(['created_time', 'last_edited_time', 'created_by', 'last_edited_by', 'formula', 'rollup', 'button', 'unique_id'])
const STATUS_GROUPS = { todo: tt('할 일'), doing: tt('진행 중'), done: tt('완료') } // 키(todo·doing·done)가 저장 값, 값은 화면 이름
const statusGroup = (o) => (o && STATUS_GROUPS[o.group] ? o.group : 'todo')
const ROLLUP_CALCS = { show: tt('원본 표시'), show_unique: tt('고유한 값 표시'), count: tt('모두 세기'), count_values: tt('값 세기'), unique: tt('고유한 값 세기'),
  empty: tt('빈 값 세기'), not_empty: tt('비어 있지 않은 값 세기'), percent_empty: tt('빈 값 비율'), percent_not_empty: tt('비어 있지 않은 값 비율'),
  sum: tt('합계'), avg: tt('평균'), median: tt('중앙값'), min: tt('최소'), max: tt('최대'), range: tt('범위'),
  checked: tt('체크됨'), unchecked: tt('체크 안 됨'), percent_checked: tt('체크됨 비율'), percent_unchecked: tt('체크 안 됨 비율'),
  earliest: tt('가장 이른 날짜'), latest: tt('가장 늦은 날짜'), date_range: tt('날짜 범위(일)') }
/** 속성 종류 아이콘(SVG) */
const typeIcon = (t) => svgIcon((DB_TYPES[t] || {}).icon || 'text')
// 속성 설명(이슈 #29, 노션의 property description): p.desc = 줄바꿈이 든 글자. 노션처럼 280자까지, 비었으면 필드를 두지 않는다.
// 표 · 타임라인 표 머리와 행 페이지 속성 이름에 ⓘ와 마우스 올림 설명(propDescMark — db-popovers.js), 양식 질문 설명이 비었을 때 도움말.
const PROP_DESC_MAX = 280
const cleanPropDesc = (s) => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').trim().slice(0, PROP_DESC_MAX) : '')
const VIEW_TYPES = { table: { label: tt('표'), icon: 'table' }, board: { label: tt('보드'), icon: 'square-kanban' }, list: { label: tt('목록'), icon: 'list' },
  gallery: { label: tt('갤러리'), icon: 'layout-grid' }, calendar: { label: tt('캘린더'), icon: 'calendar-days' } }
// 처음 불러오기(노션의 Load limit): 페이지 안에 넣은 데이터베이스(인라인 · 링크된 보기)는 처음에 이만큼만 그리고 "더 불러오기"로 더 — db-render.js loadCut.
// 전체 페이지로 열면 모두 그린다(노션과 같다). view.limit = 10 | 25 | 50 | 100(고르면 레이아웃을 바꿔도 그대로), 없으면 레이아웃마다 노션의 기본값.
const LOAD_LIMITS = [10, 25, 50, 100]
const LOAD_DEFAULT = { table: 50, list: 50, gallery: 50, timeline: 50, board: 25, feed: 10 } // 보드는 열마다, 그룹은 그룹마다 센다
const NUM_FORMATS = { number: tt('숫자'), comma: tt('쉼표 숫자'), percent: tt('퍼센트'), won: tt('원 (₩)'), dollar: tt('달러 ($)') }
const OPT_COLORS = ['default', ...COLOR_NAMES]
const optColorLabel = (c) => (c === 'default' ? tt('기본') : COLOR_LABEL[c] || c)
// 새 속성·옵션의 기본 이름은 만들 때의 화면 언어로 짓는다. 코드는 속성·옵션을 이름이 아니라 id·type·group으로 찾는다.
const statusDefault = () => [{ id: uid('o'), name: tt('시작 전'), color: 'default', group: 'todo' }, { id: uid('o'), name: tt('진행 중'), color: 'blue', group: 'doing' }, { id: uid('o'), name: tt('완료'), color: 'green', group: 'done' }]
/** 상태 옵션에 그룹이 하나도 없으면(1.3.0 문서) 자리로 정한다: 첫째 = 할 일, 마지막 = 완료, 사이 = 진행 중. */
function fixStatusGroups(options) {
  const any = options.some((o) => STATUS_GROUPS[o.group])
  options.forEach((o, i) => { if (!STATUS_GROUPS[o.group]) o.group = any || i === 0 ? 'todo' : i === options.length - 1 ? 'done' : 'doing' })
}

/** 신뢰하지 않는 db 필드 → 정규화. 모르는 필드는 보존한다. 제목 속성은 하나, 맨 앞. */
function normalizeDb(raw) {
  if (!isObj(raw)) return null
  const seen = new Set()
  let hasTitle = false
  const props = (Array.isArray(raw.props) ? raw.props : []).filter(isObj).map((p, i) => {
    let type = DB_TYPES[p.type] ? p.type : 'text'
    if (type === 'title' && hasTitle) type = 'text'
    if (type === 'title') hasTitle = true
    let id = type === 'title' ? 'title' : str(p.id) || `c${i}`
    if (id === 'title' && type !== 'title') id = `c${i}`
    while (seen.has(id)) id += '~'
    seen.add(id)
    const out = { ...p, id, name: str(p.name) || DB_TYPES[type].label, type }
    const desc = cleanPropDesc(p.desc)
    if (desc) out.desc = desc; else delete out.desc
    if (OPTION_TYPES.has(type)) {
      const oseen = new Set()
      out.options = (Array.isArray(p.options) ? p.options : []).filter(isObj).map((o, k) => {
        let oid = str(o.id) || `${id}-o${k}`
        while (oseen.has(oid)) oid += '~'
        oseen.add(oid)
        return { ...o, id: oid, name: str(o.name), color: OPT_COLORS.includes(o.color) ? o.color : 'default' }
      })
      if (type === 'status') fixStatusGroups(out.options)
    } else delete out.options
    if (type !== 'status' || !out.options.some((o) => o.id === p.defaultOption)) delete out.defaultOption
    if (!out.defaultOption || p.defaultBackfilled !== out.defaultOption) delete out.defaultBackfilled
    if (type === 'number' || type === 'formula' || type === 'rollup') out.format = NUM_FORMATS[p.format] ? p.format : 'number'; else delete out.format
    normalizePropExtra(out, p)
    return out
  })
  if (!hasTitle) props.unshift({ id: 'title', name: tt('이름'), type: 'title' })
  else props.sort((a, b) => (a.type === 'title' ? -1 : b.type === 'title' ? 1 : 0))
  const ids = new Set(props.map((p) => p.id))
  const vseen = new Set()
  const views = (Array.isArray(raw.views) ? raw.views : []).filter(isObj).map((v, i) => {
    let id = str(v.id) || `v${i}`
    while (vseen.has(id)) id += '~'
    vseen.add(id)
    const type = VIEW_TYPES[v.type] ? v.type : 'table'
    const out = { ...v, id, type, name: str(v.name) || VIEW_TYPES[type].label }
    if (type === 'plugin') { out.plugin = PLG_ID_RE.test(str(v.plugin)) ? str(v.plugin) : ''; out.kind = /^[A-Za-z0-9_.-]{1,64}$/.test(str(v.kind)) ? str(v.kind) : ''; plgBindNorm(v, out) } // 플러그인 보기(plugins-ui.js)
    else { delete out.plugin; delete out.kind; delete out.bind }
    out.sorts = (Array.isArray(v.sorts) ? v.sorts : []).filter((s) => isObj(s) && ids.has(s.prop)).map((s) => ({ prop: s.prop, desc: !!s.desc }))
    out.filters = normFilterNodes(v.filters, ids); if (v.filterOp === 'or') out.filterOp = 'or'; else delete out.filterOp // 묶음(그리고/또는)까지 읽는다
    out.hidden = (Array.isArray(v.hidden) ? v.hidden : []).filter((x) => ids.has(x) && x !== 'title')
    out.widths = {}
    if (isObj(v.widths)) for (const [k, n] of Object.entries(v.widths)) if (ids.has(k) && Number.isFinite(n)) out.widths[k] = Math.max(60, Math.min(800, Math.round(n)))
    if (ids.has(v.group)) out.group = v.group; else delete out.group
    if (ids.has(v.date)) out.date = v.date; else delete out.date
    normalizeViewExtra(out, ids)
    normalizeViewExtras(out, ids) // order(열 순서), open(페이지 열기 방식)
    if (v.byGroup && out.group) out.groupCfg = { ...(isObj(v.groupCfg) ? v.groupCfg : {}), by: 'group' } // (예전 형식 byGroup) 상태 그룹 묶기는 groupCfg.by = 'group'
    delete out.byGroup
    if (v.cover === 'none' || ids.has(v.cover)) out.cover = v.cover; else delete out.cover // 갤러리: 카드 미리보기(없음 | 파일 속성. 기본은 페이지 커버·내용)
    if (v.card === 'small' || v.card === 'large') out.card = v.card; else delete out.card // 갤러리: 카드 크기(기본 보통)
    if (isObj(v.feed) && v.feed.body === false) out.feed = { body: false }; else delete out.feed // 피드: 본문 숨기기
    if (LOAD_LIMITS.includes(Number(v.limit))) out.limit = Number(v.limit); else delete out.limit // 처음 불러오기(없으면 레이아웃의 기본값)
    return out
  })
  for (const v of views) normViewGroupCalc(v, props)
  if (!views.length) views.push(makeView('table', props, 'v0'))
  return rowLayoutNorm(normAutomations(hierNormDb({ ...raw, props, views }))) // 하위 항목 · 종속성 설정, 자동화, 페이지 레이아웃
}
function makeView(type, props, id = uid('v')) {
  const v = { id, name: VIEW_TYPES[type].label, type, sorts: [], filters: [], hidden: [], widths: {} }
  if (type === 'board') { const g = props.find((p) => p.type === 'status') || props.find((p) => p.type === 'select'); if (g) v.group = g.id }
  if (type === 'calendar') { const d = props.find((p) => p.type === 'date'); if (d) v.date = d.id }
  initViewExtra(v, props)
  return v
}
/** 보드는 그룹 속성(없으면 선택·상태), 캘린더는 날짜 속성이 있어야 한다. 없으면 만든다(commit 안에서 부른다). */
function ensureViewDeps(db, v) {
  if (v.type === 'board' && !db.props.some((p) => p.id === v.group)) {
    let g = db.props.find((p) => p.type === 'status') || db.props.find((p) => p.type === 'select')
    if (!g) { g = { id: uid('c'), name: tt('상태'), type: 'status', options: statusDefault() }; db.props.push(g) }
    v.group = g.id
  }
  if (v.type === 'calendar' && !db.props.some((p) => p.id === v.date && p.type === 'date')) {
    let d = db.props.find((p) => p.type === 'date')
    if (!d) { d = { id: uid('c'), name: tt('날짜'), type: 'date' }; db.props.push(d) }
    v.date = d.id
  }
  ensureViewDepsExtra(db, v)
  dbViewFix(db, v)
}
/** 새 DB 페이지(+ 표라면 빈 행 3개). 반환: [DB 페이지, ...행] */
function createDbPages(parent, viewType = 'table', title = '') {
  const page = newPage(title, parent)
  page.blocks = []
  const props = [{ id: 'title', name: tt('이름'), type: 'title' }]
  if (viewType === 'board') props.push({ id: uid('c'), name: tt('상태'), type: 'status', options: statusDefault() })
  else if (viewType === 'calendar') props.push({ id: uid('c'), name: tt('날짜'), type: 'date' })
  else if (DB_SEED_PROPS[viewType]) props.push(...DB_SEED_PROPS[viewType]())
  else props.push({ id: uid('c'), name: tt('태그'), type: 'multi_select', options: [] })
  page.db = normalizeDb({ props, views: [makeView(viewType, props)] })
  const rows = viewType === 'table' || viewType === 'list' ? [0, 1, 2].map(() => newRowPage(page.id)) : []
  return [page, ...rows]
}
function newRowPage(dbId) { const r = newPage('', dbId); r.blocks = []; r.props = {}; return r }

const dbPageOf = (id) => { const p = id && pageById(id); return p && p.db ? p : null }
const isRowPage = (p) => !!(p && p.parent && dbPageOf(p.parent))
const dbRows = (dbp) => S.doc.pages.filter((q) => q.parent === dbp.id && !q.tpl)
const propById = (dbp, id) => dbp.db.props.find((p) => p.id === id)
const viewOf = (dbId, viewId) => { const d = dbPageOf(dbId); return d ? d.db.views.find((v) => v.id === viewId) || linkedView(dbId, viewId) : null }
const editableProp = (p) => !READONLY_TYPES.has(p.type)
const optOf = (p, id) => (PERSON_TYPES.has(p.type) ? personOpt(id) : (p.options || []).find((o) => o.id === id) || null) // 사람 속성은 구성원을 옵션처럼
const nextOptColor = (p) => COLOR_NAMES[(p.options || []).length % COLOR_NAMES.length]

