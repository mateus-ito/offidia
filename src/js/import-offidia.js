// ---- offidia 문서에서 가져오기: 다른 offidia HTML 파일(또는 문서 JSON)의 페이지 나무를 보고, 고른 페이지만 이 문서에 합친다 ----
// 가져오기 대화상자의 "offidia에서…" · "파일 선택…" · 창에 끌어다 놓기로 들어온 offidia 문서는 모두 고르기 창을 거친다(offidiaRouteFiles).
// 고르지 않고 통째로 합치는 것은 스크립트 API importFiles(import.js)뿐이다. 여기서는 고른 페이지와 그 하위만 넣는다.
// 고르지 않은 페이지를 가리키던 것은 정리한다: 멘션 · 링크 → 글자, 하위 페이지 블록 → 뺀다, 링크된 보기 → 고른 원본의 탭만(없으면 뺀다),
// 관계형(대상 데이터베이스를 고르지 않음) → 이어진 행의 제목을 적은 텍스트 속성(그 관계형에 기댄 롤업은 뺀다), 버튼의 페이지 · 데이터베이스 → 비운다.
// 데이터베이스를 고르면 행 · 행 템플릿 · 행 안의 하위 페이지까지 함께 온다. 페이지 템플릿 · 사용자 이모지는 고르면 함께 합친다.
// 실행은 다른 가져오기와 같은 틀(import-run.js): 진행 창 · 접기 · 미리 보기 · 넣기 전 확인 · 실행 취소 한 번(사용자 이모지는 설정이라 실행 취소와 무관).
const OFFIDIA_IMPORT_KEY = 'offidia:import-offidia' // { templates, emojis } — 고르기 화면의 선택
const OFFIDIA_ACCEPT = '.html,.htm,.json'

/** 파일 → 문서. offidia HTML이면 그 안의 문서 블록(큰 문서는 + 자산 블록 — core-fileformat.js), .json이면 문서 JSON. 아니면 오류.
 *  src: File · Blob(큰 파일은 조각으로 읽는다 — readDocFile) 또는 글 */
async function offidiaParse(name, src) {
  let body, assets = null
  if (extOf(name) === 'json') body = typeof src === 'string' ? src : decodeText(new Uint8Array(await src.arrayBuffer()))
  else {
    const r = await readDocFile(src, { name }) // 잠긴 문서면 암호를 묻는다(doc-crypt.js)
    if (r.body === null) throw new Error(tt('offidia 문서가 아닙니다'))
    if (r.locked) throw new Error(tt('암호로 잠긴 문서입니다. 암호를 넣어야 가져올 수 있습니다'))
    if (!r.body) throw new Error(tt('문서 블록이 비었습니다'))
    body = r.body; assets = r.assets
  }
  const doc = parseDocText(body, assets)
  if (!doc) throw new Error(tt('문서를 읽을 수 없습니다'))
  return doc
}
/** 고르기 화면의 나무. 데이터베이스 안(행 · 행 템플릿 · 행의 하위 페이지)은 데이터베이스와 함께 오므로 항목으로 내지 않는다(inner에 담는다) */
function offidiaTree(doc) {
  const byId = new Map(doc.pages.map((p) => [p.id, p])), kids = new Map()
  for (const p of doc.pages) { const k = p.parent && byId.has(p.parent) ? p.parent : ''; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(p) }
  const below = (id) => { const out = []; const walk = (x) => { for (const c of kids.get(x) || []) { out.push(c.id); walk(c.id) } }; walk(id); return out }
  const nodes = []
  const walk = (pid, depth, up) => {
    for (const p of kids.get(pid) || []) {
      const n = { p, depth, up, kids: [], inner: p.db ? below(p.id) : [], rows: p.db ? (kids.get(p.id) || []).filter((r) => !r.tpl).length : 0 }
      nodes.push(n)
      if (up) up.kids.push(n)
      if (!p.db) walk(p.id, depth + 1, n)
    }
  }
  walk('', 0, null)
  return nodes
}
/** 고른 항목 → 가져올 페이지 id(데이터베이스는 그 안의 것까지) */
function offidiaIds(nodes) {
  const ids = new Set()
  for (const n of nodes) { ids.add(n.p.id); for (const id of n.inner) ids.add(id) }
  return ids
}

/** 고른 페이지(ids)만 남긴 문서. 고르지 않은 페이지를 가리키던 것은 정리하고 R.skipped에 적는다.
 *  opt: { templates: 페이지 템플릿도, emojis: 사용자 이모지도, away(id): 고르지 않은 페이지가 있는 다른 파일의 주소('파일.html#p/id') | null }.
 *  away를 주면(문서 나누기 — doc-split.js) 그 페이지를 가리키던 링크 · 하위 페이지 줄은 글자로 남기지 않고 그 파일로 가는 링크가 된다.
 *  돌려주는 문서는 다시 정규화한 것(자산은 쓰는 것만) */
function offidiaSubset(doc, ids, opt, R) {
  const byId = new Map(doc.pages.map((p) => [p.id, p]))
  const name = (id) => { const p = byId.get(id); return p ? p.title || tt('제목 없음') : '' }
  const tpls = opt.templates ? templatesOf(doc) : []
  const known = new Set(ids) // 링크가 남아도 되는 페이지: 고른 것과 함께 오는 템플릿의 페이지
  for (const t of tpls) for (const p of t.pages) known.add(p.id)
  const pageOf = (a) => a.getAttribute('data-page') || (str(a.getAttribute('href')).match(/^#p\/([^/]+)/) || ['', ''])[1]
  const unlink = (html) => {
    if (!str(html).includes('#p/') && !str(html).includes('data-page')) return html
    const d = INERT.createElement('div')
    d.innerHTML = html
    let hit = false
    for (const a of d.querySelectorAll('a[data-page], a[href^="#p/"]')) {
      const id = pageOf(a)
      if (!id || known.has(id)) continue
      const to = opt.away && opt.away(id), blk = a.getAttribute('data-block')
      if (to) { a.setAttribute('href', blk ? `${to}/b/${blk}` : to); a.removeAttribute('data-page'); a.removeAttribute('data-block') } else a.replaceWith(...a.childNodes)
      hit = true
    }
    return hit ? d.innerHTML : html
  }
  // 관계형: 대상 데이터베이스를 고르지 않았으면 이어진 행의 제목을 적은 텍스트 속성(새 id — 보기의 필터 · 정렬 · 묶기는 정규화가 걷는다)
  const conv = new Map() // 데이터베이스 id → Map(속성 id → 새 텍스트 속성 | null(뺀다))
  for (const p of doc.pages) {
    if (!ids.has(p.id) || !p.db) continue
    const m = new Map(), taken = new Set(p.db.props.map((x) => x.id))
    for (const x of p.db.props) {
      if (x.type !== 'relation' || ids.has(x.db)) continue
      let id = x.id + '-t'
      while (taken.has(id)) id += '~'
      taken.add(id)
      m.set(x.id, { id, name: x.name, type: 'text' })
      R.skipped.push(tt('“{db}”의 “{prop}” — 이어진 데이터베이스 “{target}”를 고르지 않아 행 제목을 적은 텍스트로 바꿨습니다', { db: p.title || tt('제목 없음'), prop: x.name, target: name(x.db) || tt('데이터베이스') }))
    }
    for (const x of p.db.props) {
      if (x.type !== 'rollup' || !m.has(x.rel)) continue
      m.set(x.id, null)
      R.skipped.push(tt('“{db}”의 롤업 “{prop}” — 관계형을 텍스트로 바꿔 뺐습니다', { db: p.title || tt('제목 없음'), prop: x.name }))
    }
    if (m.size) conv.set(p.id, m)
  }
  // 다른 파일에 있는 페이지를 가리키던 하위 페이지 줄 · 데이터베이스 블록 → 그 파일로 가는 링크 한 줄
  const awayLine = (b, id) => {
    const to = opt.away && opt.away(id)
    return to ? normalizeBlock({ type: 'p', html: `<a href="${escapeHtml(to)}">${escapeHtml(name(id) || tt('제목 없음'))} ↗</a>`, ...(b.indent ? { indent: b.indent } : {}) }, b.id) : null
  }
  const block = (b, page) => {
    if (b.type === 'page') return known.has(b.page) ? b : awayLine(b, b.page) // 고르지 않은 하위 페이지
    if (b.type === REF_TYPE && !known.has(b.page)) { // 고르지 않은 페이지를 끼워 넣은 자리: 그 파일로 가는 링크 한 줄, 없으면 제목 글자
      return awayLine(b, b.page) || normalizeBlock({ type: 'p', html: escapeHtml(`↗ ${name(b.page) || tt('끼워 넣은 페이지')}`), ...(b.indent ? { indent: b.indent } : {}) }, b.id)
    }
    if (b.type === 'database') {
      const src = (v) => (isObj(v) && v.db ? v.db : b.db)
      const views = Array.isArray(b.views) ? b.views.filter((v) => known.has(src(v))) : null
      if (!known.has(b.db) && !(views && views.length)) {
        const line = awayLine(b, b.db)
        if (line) return line
        const d = byId.get(b.db)
        if (d && d.parent !== page.id) R.skipped.push(tt('“{page}”의 링크된 보기 — 원본 데이터베이스 “{db}”를 고르지 않아 뺐습니다', { page: page.title || tt('제목 없음'), db: name(b.db) }))
        return null
      }
      if (views) { b.views = views; if (!known.has(b.db)) b.db = views[0].db }
    }
    if (b.type === 'button' && Array.isArray(b.actions)) b.actions = btnRemapSteps(b.actions, (id) => (byId.has(id) && !known.has(id) ? '' : id), (t) => mapBlockHtml({ ...t }, unlink)) // 고르지 않은 페이지 · DB는 비운다
    return mapBlockHtml(plgNodeMapped(b, (id) => (byId.has(id) && !known.has(id) ? '' : id)), unlink) // 커스텀 블록이 연결한 것도 고르지 않았으면 뺀다
  }
  const prune = (p, keepParent) => {
    const q = cloneJson(p)
    if (!keepParent(q.parent)) q.parent = null
    const rel = conv.get(p.parent)
    if (rel && isObj(q.props)) for (const [pid, to] of rel) {
      const v = q.props[pid]
      delete q.props[pid]
      const text = to && Array.isArray(v) ? v.map(name).filter(Boolean).join(', ') : ''
      if (text) q.props[to.id] = text
    }
    const own = q.db && conv.get(p.id)
    if (own) q.db.props = q.db.props.map((x) => (own.has(x.id) ? own.get(x.id) : x)).filter(Boolean)
    if (q.db && q.db.defaultTemplate && !known.has(q.db.defaultTemplate)) delete q.db.defaultTemplate
    if (q.db) q.db.props = btnRemapProps(q.db.props, (id) => (byId.has(id) && !known.has(id) ? '' : id)) // 버튼 단계: 고르지 않은 DB · 페이지는 비운다
    if (q.db && Array.isArray(q.db.views)) q.db.views = q.db.views.map((v) => plgNodeMapped(v, (id) => (byId.has(id) && !known.has(id) ? '' : id)))
    if (q.db && isObj(q.db.layout)) q.db.layout = rowLayoutRemapped(q.db.layout, (id) => (byId.has(id) && !known.has(id) ? '' : id)) // 레이아웃 탭: 고르지 않은 DB의 탭은 뺀다
    q.blocks = (q.blocks || []).map((b) => block(b, q)).filter(Boolean)
    mapTitleHtml(q, unlink) // 제목 안 멘션(page-title.js)
    return q
  }
  const raw = { ...doc, pages: doc.pages.filter((p) => ids.has(p.id)).map((p) => prune(p, (id) => ids.has(id))) }
  for (const k of ['trash', 'trashDays', 'history', 'templates', 'emojis']) delete raw[k]
  if (tpls.length) raw.templates = tpls.map((t) => { const own = new Set(t.pages.map((p) => p.id)); return { ...t, pages: t.pages.map((p) => prune(p, (id) => own.has(id))) } })
  if (opt.emojis && doc.emojis) raw.emojis = doc.emojis
  if (doc.people) raw.people = peopleUsed(peopleOf(doc), [raw.pages, raw.templates || []]) // 고른 페이지 · 템플릿이 가리키는 구성원만
  const sub = normalizeDoc(raw)
  const used = usedAssets({ ...sub, icon: '' })
  sub.assets = Object.fromEntries(Object.entries(sub.assets).filter(([k]) => used.has(k)))
  const roots = sub.pages.filter((p) => !p.parent)
  if (!sub.pages.some((p) => p.id === sub.home) || sub.pages.find((p) => p.id === sub.home).parent) sub.home = roots.length ? roots[0].id : sub.pages[0].id
  return sub
}

/** 정리한 문서를 이 문서에 넣는다 — 실행 취소 한 번. 고른 것의 맨 위 페이지는 o.parent 아래(넣을 곳이 페이지면 그 끝에 페이지 링크) */
function offidiaApply(sub, o, R) {
  endRun()
  checkpoint()
  const tpls = templatesOf(sub), tplPages = tpls.flatMap((t) => t.pages)
  // 페이지와 템플릿의 페이지를 한 번에 옮긴다: 템플릿 안의 링크도 새 id를 따라간다
  const list = importMergeDoc({ ...sub, pages: [...sub.pages, ...tplPages] }, o.parent)
  const pages = list.slice(0, sub.pages.length)
  let at = S.doc.pages.length
  if (o.parent) { const desc = pageDescendants(o.parent); at = S.doc.pages.indexOf(desc.length ? desc[desc.length - 1] : pageById(o.parent)) + 1 }
  S.doc.pages.splice(at, 0, ...pages)
  const roots = pages.filter((p) => p.parent === o.parent)
  if (o.parent) for (const p of roots) pageById(o.parent).blocks.push(newBlock('page', { page: p.id }))
  const home = list[sub.pages.findIndex((p) => p.id === sub.home)]
  R.first = (home && home.parent === o.parent ? home : roots[0] || pages[0]).id
  const dbs = new Set(pages.filter((p) => p.db).map((p) => p.id))
  for (const p of pages) { if (p.db) R.dbs++; else if (dbs.has(p.parent)) { if (!p.tpl) R.rows++ } else R.pages++ }
  if (tpls.length) {
    let k = sub.pages.length
    setExtra('templates', [...templatesOf(), ...tpls.map((t) => {
      const ps = list.slice(k, (k += t.pages.length))
      ps[0].parent = null // 템플릿의 맨 위(importMergeDoc은 맨 위를 넣을 곳 아래에 둔다)
      return { ...t, id: uid('tpl'), root: ps[0].id, pages: ps }
    })])
    R.templates = tpls.length
  }
  // 사용자 이모지: 이름이 겹치지 않는 것만(겹치면 이 문서의 것을 둔다). 그림은 같은 데이터면 이 문서의 자산을 함께 쓴다
  const mine = new Set(customEmojis().map((e) => e.name)), add = []
  for (const e of sub.emojis || []) {
    if (mine.has(e.name)) { R.skipped.push(tt('사용자 이모지 :{name}: — 같은 이름이 이미 있어 이 문서의 것을 두었습니다', { name: e.name })); continue }
    let src = e.src
    if (src.startsWith('asset:')) {
      const data = sub.assets[src.slice(6)]
      let key = Object.keys(S.doc.assets).find((x) => S.doc.assets[x] === data)
      if (!key) { key = 'img-' + cyrb53(data).toString(36); while (S.doc.assets[key] && S.doc.assets[key] !== data) key += '-2'; S.doc.assets[key] = data }
      src = 'asset:' + key
    }
    mine.add(e.name)
    add.push({ name: e.name, src })
  }
  if (add.length) { S.doc.emojis = [...customEmojis(), ...add]; R.emojis = add.length }
  touched() // 그리기 · 첫 페이지로 가기는 importFinish가
}

/** 고른 것을 가져온다. pick: { ids, parent, templates, emojis } → 요약 또는 null(취소 · 실패) */
async function offidiaRun(doc, pick) {
  const target = pageById(pick.parent)
  // live · docs · extra · assetOf: 미리 보기(filesPreviewSource)가 읽는다 — 정리한 문서 하나를 offidia 문서로 보인다
  const o = { parent: target && !target.db ? target.id : null, stop: false, live: null, docs: [], extra: {}, assetOf: new Map() }
  const R = { pages: 0, dbs: 0, rows: 0, templates: 0, emojis: 0, skipped: [], first: null }
  const run = importStart(tt('offidia 문서에서 가져오는 중'), { onCancel: () => { o.stop = true }, source: () => filesPreviewSource(o) })
  try {
    await run.prog.set(tt('고른 페이지를 정리하는 중…'), 0.2)
    const sub = offidiaSubset(doc, pick.ids, pick, R)
    o.docs.push(sub)
    Object.assign(o.extra, sub.assets)
    importHalt(o)
    await run.prog.set(tt('문서에 넣는 중…'), 0.9)
    o.parent = await importReady(run, o.parent)
    offidiaApply(sub, o, R)
  } catch (err) {
    importStop(run)
    if (err && err.name === 'AbortError') { toast(tt('가져오기를 취소했습니다. 문서는 바뀌지 않았습니다'), 5000); return null }
    if (!(err && err.quiet)) console.error(err)
    toast(tt('가져오지 못했습니다: {error}', { error: err && err.message ? err.message : err }), 6000)
    return null
  }
  const got = [R.pages ? tt('페이지 {n}개', { n: R.pages }) : '', R.dbs ? tt('데이터베이스 {n}개({rows})', { n: R.dbs, rows: tt('행 {n}개', { n: R.rows }) }) : '',
    R.templates ? tt('페이지 템플릿 {n}개', { n: R.templates }) : ''].filter(Boolean)
  const title = got.length ? tt('가져오기 완료') : tt('가져온 것이 없습니다')
  const summary = (folded) => importSummary(title, h('div', null,
    h('p', null, got.length ? tt('가져왔습니다: {items}. 실행 취소(Ctrl+Z) 한 번으로 되돌릴 수 있습니다.', { items: got.join(' · ') }) : tt('가져올 수 있는 페이지를 찾지 못했습니다.')),
    R.emojis ? h('p', { class: 'x-msg' }, tt('사용자 이모지 {n}개를 더했습니다.', { n: R.emojis })) : null,
    R.skipped.length ? h('details', { class: 'x-skip', open: R.skipped.length <= 8 }, h('summary', null, tt('건너뛴 항목 {n}개', { n: R.skipped.length })),
      h('ul', null, R.skipped.slice(0, 300).map((s) => h('li', null, s)))) : null), R.first, folded)
  await importFinish(run, { title, first: R.first, parent: o.parent, summary })
  return { pages: R.pages, databases: R.dbs, rows: R.rows, templates: R.templates, emojis: R.emojis, skipped: R.skipped }
}

/** 가져오기 대화상자의 "offidia 문서에서…": 파일을 고르게 한다(클릭 · 사용자 제스처 안에서 부른다). opt: { parent } */
function offidiaPickFile(opt = {}) {
  const input = h('input', { type: 'file', style: 'display:none', accept: OFFIDIA_ACCEPT })
  input.addEventListener('change', () => { const f = (input.files || [])[0]; input.remove(); if (f) void offidiaImportFile(f, opt) })
  document.body.append(input)
  input.click()
}
/** 파일 하나 → 고르기 → 가져오기 */
async function offidiaImportFile(file, opt = {}) {
  if (importBusy()) return null
  let doc
  try { doc = await offidiaParse(file.name, file) } catch (err) {
    toast(tt('{name}을 열지 못했습니다: {error}', { name: file.name, error: err && err.message ? err.message : err }), 6000)
    return null
  }
  return offidiaPickRun(doc, file.name, opt)
}
/** 읽은 문서 → 고르기 → 가져오기. 취소하면 null */
async function offidiaPickRun(doc, fileName, opt = {}) {
  if (importBusy()) return null
  if (S.mode !== 'edit') { await enterEdit(); if (S.mode !== 'edit') { toast(tt('가져오려면 편집 모드로 바꾸세요')); return null } }
  const pick = await offidiaPickDialog(doc, fileName, opt)
  return pick ? offidiaRun(doc, pick) : null
}
/** "파일 선택…" · 끌어다 놓기로 들어온 파일들: offidia 문서(.html · .json)는 하나씩 고르기 창으로, 나머지는 그 뒤에 importFiles로.
 *  offidia 문서인지는 열어 봐야 안다 — 아니면(보통 HTML · 노션 HTML · 다른 JSON · 블록이 빈 문서) 나머지와 함께 importFiles가 읽고 알린다.
 *  폴더에서 고른 파일(경로가 있는 것)은 폴더 나무의 페이지라 열어 보지 않는다 */
async function offidiaRouteFiles(files, opt = {}) {
  files = Array.from(files || [])
  if (!files.length || importBusy()) return
  const docs = [], rest = []
  for (const f of files) {
    let doc = null
    if (/^(html?|json)$/.test(extOf(f.name)) && !(f.relPath || f.webkitRelativePath)) {
      try { doc = await offidiaParse(f.name, f) } catch { /* offidia 문서가 아니다 */ }
    }
    if (doc) docs.push([f.name, doc]); else rest.push(f)
  }
  for (const [name, doc] of docs) await offidiaPickRun(doc, name, opt) // 취소해도 다음 것은 묻는다
  if (rest.length) await importFiles(rest, opt)
}
/** 스크립트 API: offidia.importOffidia(원본, { parent?, only?, templates?, emojis? }) — 대화상자 없이(진행 창 · 요약은 띄운다).
 *  원본: File · offidia HTML 글 · 문서 JSON 글 · 문서 객체. only: 가져올 페이지 id 목록(그 하위까지 · 없으면 전부) */
async function offidiaImportApi(src, opt = {}) {
  if (importBusy()) return null
  if (S.mode !== 'edit') { await enterEdit(); if (S.mode !== 'edit') { toast(tt('가져오려면 편집 모드로 바꾸세요')); return null } }
  let doc
  if (src && typeof src.arrayBuffer === 'function') doc = await offidiaParse(str(src.name), src)
  else if (typeof src === 'string') doc = await offidiaParse(/^\s*[{[]/.test(src) ? 'doc.json' : 'doc.html', src)
  else { doc = normalizeDoc(cloneJson(src)); if (!doc) throw new Error(tt('문서를 읽을 수 없습니다')) }
  const nodes = offidiaTree(doc)
  let picked = nodes
  if (isObj(opt) && Array.isArray(opt.only)) {
    const want = new Set(opt.only.map(str)), inside = (n) => { for (let x = n; x; x = x.up) if (want.has(x.p.id)) return true; return false }
    picked = nodes.filter(inside)
  }
  if (!picked.length) { toast(tt('가져올 페이지를 찾지 못했습니다')); return null }
  return offidiaRun(doc, { ids: offidiaIds(picked), parent: (opt && opt.parent) || null, templates: !!(opt && opt.templates), emojis: !!(opt && opt.emojis) })
}

// ---- 고르기 화면: 페이지 나무(접고 펼친다) · 넣을 곳 · 템플릿 · 이모지 ----
function offidiaPickDialog(doc, fileName, opt) {
  const nodes = offidiaTree(doc)
  if (!nodes.length) return modal({ title: tt('가져올 페이지가 없습니다'), body: tt('이 문서에는 페이지가 없습니다.') }).then(() => null)
  const saved = lsGet(OFFIDIA_IMPORT_KEY, {}), cur = curPage()
  const on = new Set(nodes)
  const open = new Set(nodes.length <= 40 ? nodes.filter((n) => n.kids.length) : []) // 작으면 다 펼쳐 둔다
  const below = (n) => { const out = []; const walk = (x) => { for (const c of x.kids) { out.push(c); walk(c) } }; walk(n); return out }
  const all = h('input', { type: 'checkbox', 'aria-label': tt('모두 선택') }), count = h('span', null)
  const list = h('div', { class: 'ni-list oi-list', role: 'tree' })
  let goBtn = null // 가져오기 단추(고른 것이 없으면 끈다)
  const boxes = new Map() // 항목 → 상자(다시 그린 뒤 누른 상자에 초점을 돌려준다)
  const paint = (focus) => {
    const top = list.scrollTop
    list.textContent = ''
    boxes.clear()
    const walk = (n) => {
      const box = h('input', { type: 'checkbox' })
      boxes.set(n, box)
      box.checked = on.has(n)
      box.indeterminate = below(n).some((c) => on.has(c) !== box.checked)
      box.addEventListener('change', () => { for (const c of [n, ...below(n)]) { if (box.checked) on.add(c); else on.delete(c) } paint(n) })
      const shut = !open.has(n)
      const tw = n.kids.length ? h('button', { type: 'button', class: 'oi-tw', 'aria-label': shut ? tt('펼치기') : tt('접기'),
        onclick: (e) => { e.preventDefault(); e.stopPropagation(); if (shut) open.add(n); else open.delete(n); paint(); const b = boxes.get(n); if (b) b.previousSibling.focus() } }, svgIcon(shut ? 'chevron-right' : 'chevron-down')) : h('span', { class: 'oi-tw' })
      list.append(h('label', { class: 'ni-item', role: 'treeitem', style: `--d:${n.depth}`, 'aria-expanded': n.kids.length ? String(!shut) : null }, tw, box,
        h('span', { class: 'ni-ic' }, iconNode(n.p.icon || defaultPageIcon(n.p))),
        h('span', { class: 'ni-name' }, n.p.title || tt('제목 없음')),
        h('span', { class: 'ni-kind' }, n.p.db ? tt('행 {n}개', { n: n.rows }) : n.kids.length ? tt('하위 {n}개', { n: below(n).length }) : '')))
      if (!shut) for (const c of n.kids) walk(c)
    }
    for (const n of nodes) if (!n.up) walk(n)
    list.scrollTop = top
    if (focus && boxes.has(focus)) boxes.get(focus).focus()
    const k = on.size
    count.textContent = tt('{n} / {total}개 고름', { n: k, total: nodes.length })
    all.checked = k === nodes.length
    all.indeterminate = k > 0 && k < nodes.length
    if (goBtn) goBtn.disabled = !k
  }
  all.addEventListener('change', () => { if (all.checked) for (const n of nodes) on.add(n); else on.clear(); paint() })
  const where = h('select', null, h('option', { value: '' }, tt('최상위 페이지로')), cur && !cur.db ? h('option', { value: cur.id }, tt('“{title}”의 하위 페이지로', { title: cur.title || tt('제목 없음') })) : null)
  where.value = opt.parent && cur && opt.parent === cur.id && !cur.db ? cur.id : ''
  const nTpl = templatesOf(doc).length, nEmoji = (doc.emojis || []).length
  const tpl = h('input', { type: 'checkbox', class: 'oi-tpl' }), emo = h('input', { type: 'checkbox', class: 'oi-emoji' })
  tpl.checked = !!saved.templates
  emo.checked = !!saved.emojis
  const same = doc.docId === S.doc.docId
  const body = h('div', { class: 'x-form cl-form ni-form' },
    h('p', { class: 'x-note' }, tt('{file} · “{title}”의 페이지 {n}개입니다. 고른 페이지와 그 하위(데이터베이스는 행까지)를 이 문서에 합칩니다.', { file: fileName, title: doc.title || tt('제목 없음'), n: nodes.length })),
    same ? h('p', { class: 'x-note oi-same' }, tt('지금 열려 있는 문서와 같은 문서입니다. 고른 페이지를 복제해 넣습니다.')) : null,
    h('label', { class: 'x-row ni-all' }, count, all),
    list,
    h('label', { class: 'x-row' }, h('span', null, tt('넣을 곳')), where),
    nTpl ? h('label', { class: 'x-row' }, h('span', null, tt('페이지 템플릿 {n}개도 가져오기', { n: nTpl })), tpl) : null,
    nEmoji ? h('label', { class: 'x-row' }, h('span', null, tt('사용자 이모지 {n}개도 가져오기', { n: nEmoji })), emo) : null,
    h('p', { class: 'x-note' }, tt('고르지 않은 페이지를 가리키던 링크는 글자로 남고, 하위 페이지 줄과 링크된 보기는 빠집니다.')))
  paint()
  return modal({ title: tt('offidia 문서에서 가져올 페이지'), body, actions: [{ label: tt('취소') }, { label: tt('가져오기'), primary: true, run: () => {
    const picked = nodes.filter((n) => on.has(n))
    if (!picked.length) return null
    const r = { ids: offidiaIds(picked), parent: where.value || null, templates: !!nTpl && tpl.checked, emojis: !!nEmoji && emo.checked }
    lsSet(OFFIDIA_IMPORT_KEY, { templates: nTpl ? tpl.checked : !!saved.templates, emojis: nEmoji ? emo.checked : !!saved.emojis })
    return r
  } }], onOpen: ({ el }) => { const m = $('.modal', el); if (m) m.classList.add('cl-modal', 'ni-modal', 'oi-modal'); goBtn = $('.acts .primary', el); if (goBtn) goBtn.disabled = !on.size } })
}
