// ---- 플러그인 요청(call) 처리: 권한을 보고 문서를 읽고 바꾼다 -------------------------------------------
// 오류 글은 플러그인을 만드는 사람에게 보이는 것이라 영어로 쓴다. 문서를 바꾸는 일은 편집 모드에서만, commit 한 번(실행 취소 한 번)으로 한다.
// 권한: doc:read(읽기) · doc:write(바꾸기) · ai(이 브라우저에 설정한 AI 프로바이더로 요청 — 플러그인은 키를 보지 못한다).
// 블록 · 보기 · 패널 틀은 자기 것(자기 블록의 데이터, 보기에 놓인 데이터베이스의 행)은 권한 없이 쓴다.
const PLG_LOCKED_TYPES = new Set(['database', 'synced', 'column', 'columns']) // 플러그인이 만들거나 바꾸거나 지우지 못하는 블록
/** 플러그인이 넣는 블록 · 아이콘의 주소: 앱이 그 주소를 부르므로(이미지 · 임베드 · 북마크) 'net:' 권한의 주소만 받는다.
 *  그러지 않으면 net 권한 없이 문서 내용을 바깥 주소에 실어 보낼 수 있다. data: · asset:(이 문서의 자산)은 늘 된다 */
function plgUrlOk(rec, v) {
  v = str(v).trim()
  if (!v || /^(data:|asset:)/i.test(v)) return true
  let u
  try { u = new URL(v) } catch { return false }
  for (const p of rec.manifest.permissions || []) {
    if (!p.startsWith('net:')) continue
    const n = new URL(p.slice(4).replace('://*.', '://'))
    if (u.protocol !== n.protocol || (n.port || '') !== (u.port || '')) continue
    if (p.includes('://*.') ? u.hostname.endsWith('.' + n.hostname) : u.hostname === n.hostname) return true
  }
  return false
}
function plgCheckUrls(rec, b) {
  for (const k of ['src', 'url', 'thumb']) {
    if (typeof b[k] === 'string' && b[k] && !plgUrlOk(rec, b[k])) throw new Error(`${b.type} block: ${JSON.stringify(b[k].slice(0, 200))} is not allowed — add "net:<origin>" to permissions in manifest.json, or use a data: URL`)
  }
  return b
}
/** 플러그인에 보이는 페이지 모양 */
function plgPageOut(p, full) {
  const o = { id: p.id, title: p.title || '', icon: p.icon || '', parent: p.parent || null, database: !!p.db }
  if (p.props) o.props = p.props
  if (p.tags) o.tags = p.tags
  if (full) { o.blocks = p.blocks; if (p.db) o.db = p.db; o.created = p.created || null; o.updated = p.updated || null }
  return o
}
/** 데이터베이스 → 플러그인에 보이는 속성 목록 */
const plgPropsOut = (dbp) => dbp.db.props.filter((p) => p.type !== 'button').map((p) => {
  const o = { id: p.id, name: p.name, type: p.type }
  if (OPTION_TYPES.has(p.type)) o.options = propOpts(p).map((x) => ({ name: x.name, color: x.color || 'default' }))
  return o
})
/** 행 → { id, title, values: { 속성 이름: 값 } }(AI 에이전트와 같은 모양 — ai-agent-db.js) */
const plgRowOut = (dbp, r) => aiRowInfo(dbp, r)
/** 지금 고른 것: 고른 블록들(없으면 글자 커서가 있는 블록)과 고른 글자 */
function plgSelection() {
  const sel = getSelection(), inPage = sel && sel.rangeCount && ui.page.contains(sel.anchorNode)
  let ids = BS.ids.slice()
  if (!ids.length && inPage) { const el = (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement)?.closest('.blk'); if (el && el.dataset.id) ids = [el.dataset.id] }
  return { pageId: S.pageId, blockIds: ids, text: inPage ? sel.toString().slice(0, 20000) : '' }
}
async function plgOp(src, op, args) {
  const rec = src.rec, perms = rec.manifest.permissions || []
  const need = (p) => { if (!perms.includes(p)) throw new Error(`add "${p}" to permissions in manifest.json`) }
  const editing = () => { if (S.mode !== 'edit') throw new Error('offidia is in view mode: documents change only in edit mode') }
  const pageOf = (id) => { const p = pageById(str(id)); if (!p) throw new Error('no page ' + JSON.stringify(id)); return p }
  const open = (p) => { if (pageLocked(p)) throw new Error('the page is locked'); return p }
  const dbOf = (id) => { const p = dbPageOf(str(id)); if (!p) throw new Error('no database ' + JSON.stringify(id)); return p }
  const own = (b) => !(PLG_LOCKED_TYPES.has(b.type) || (b.type === 'plugin' && str(b.plugin) !== rec.id))
  const cleanBlocks = (list) => {
    if (!Array.isArray(list)) throw new Error('blocks must be an array')
    return list.slice(0, 500).map((b) => {
      if (!isObj(b)) throw new Error('each block must be an object')
      const type = str(b.type) || 'p'
      if (!KNOWN_TYPES.has(type) || PLG_LOCKED_TYPES.has(type)) throw new Error('unsupported block type ' + JSON.stringify(type))
      if (type === 'plugin' && str(b.plugin) !== rec.id) throw new Error('a plugin can only add its own plugin blocks')
      return plgCheckUrls(rec, normalizeBlock({ ...b, type, bind: undefined }, uid('b'))) // 데이터 연결은 사용자만 정한다
    })
  }
  /** 넣을 자리: o.after(그 블록과 하위 블록 뒤) · o.before(그 블록 앞) · 없으면 끝 */
  const insert = (p, made, o) => {
    const after = isObj(o) ? str(o.after) : '', before = isObj(o) ? str(o.before) : ''
    commit(() => {
      const i = after ? p.blocks.findIndex((b) => b.id === after) : -1, j = before ? p.blocks.findIndex((b) => b.id === before) : -1
      if (i >= 0) p.blocks.splice(subtreeEnd(p.blocks, i), 0, ...made)
      else if (j >= 0) { for (const b of made) setIndent(b, indentOf(p.blocks[j])); p.blocks.splice(j, 0, ...made) }
      else p.blocks.push(...made)
    }, { page: p })
    return made.map((b) => b.id)
  }
  /** 태그 목록: 이미 쓰는 모양으로 맞춘다. 목록이 아니면 조용히 버리지 않고 알린다 */
  const tagsOf = (v, keep) => { if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new Error('tags must be an array of strings'); return tagCanon(v, keep) }
  const plgIconValue = (v) => { if (/^[a-z][\w+.-]*:\/\//i.test(v.trim()) || /^(asset|blob):/i.test(v.trim())) throw new Error('page icon: use an emoji, "icon:<lucide name>" or a data: URL'); return v.trim().slice(0, 200) }
  // 플러그인 페이지 · 블록이 아닌 남의 것을 aiErr(ai-agent.js)로 거절한 글은 그대로 넘긴다
  const ai = (f) => { try { return f() } catch (e) { if (e && e.aiTool) throw new Error(e.message); throw e } }
  switch (op) {
    // -- 읽기 --
    case 'doc.current': return { pageId: S.pageId, mode: S.mode }
    case 'doc.pages': need('doc:read'); return livePages().map((p) => plgPageOut(p, false))
    case 'doc.page': { need('doc:read'); const p = pageById(str(args[0])); return p ? plgPageOut(p, true) : null }
    case 'doc.children': need('doc:read'); return childPages(str(args[0])).map((p) => plgPageOut(p, false))
    case 'doc.markdown': need('doc:read'); return pageToMarkdown(pageOf(args[0]))
    case 'doc.selection': need('doc:read'); return plgSelection()
    case 'doc.query': {
      need('doc:read')
      const dbp = dbOf(args[0])
      return { id: dbp.id, title: dbp.title || '', properties: plgPropsOut(dbp), rows: dbRows(dbp).slice(0, 5000).map((r) => plgRowOut(dbp, r)) }
    }
    // -- 바꾸기 --
    case 'doc.appendBlocks': {
      need('doc:write'); editing()
      const p = open(pageOf(args[0]))
      return insert(p, cleanBlocks(args[1]), args[2])
    }
    case 'doc.appendMarkdown': {
      need('doc:write'); editing()
      const p = open(pageOf(args[0])), md = str(args[1]).slice(0, 500000)
      return insert(p, cleanBlocks(mdToBlocks(md, { join: true })), args[2])
    }
    case 'doc.createPage': {
      need('doc:write'); editing()
      const o = isObj(args[0]) ? args[0] : {}, parent = o.parent ? pageOf(o.parent).id : null
      if (parent && pageById(parent).db) throw new Error('to add a row to a database, use doc.addRow')
      const np = newPage(str(o.title).slice(0, 500), parent)
      if (typeof o.icon === 'string') np.icon = plgIconValue(o.icon)
      if (o.tags !== undefined) setPageTags(np, tagsOf(o.tags))
      if (o.blocks) np.blocks = cleanBlocks(o.blocks)
      else if (typeof o.markdown === 'string') np.blocks = cleanBlocks(mdToBlocks(o.markdown.slice(0, 500000), { join: true }))
      if (!np.blocks.length) np.blocks.push(newBlock('p'))
      commit(() => { S.doc.pages.push(np) }, { page: np })
      return np.id
    }
    case 'doc.updatePage': {
      need('doc:write'); editing()
      const p = open(pageOf(args[0])), o = isObj(args[1]) ? args[1] : {}
      const tags = o.tags === undefined ? null : tagsOf(o.tags, pageTags(p))
      commit(() => {
        if (tags) setPageTags(p, tags)
        if (typeof o.title === 'string') { p.title = o.title.replace(/\n/g, ' ').slice(0, 500); delete p.titleHtml }
        if (typeof o.icon === 'string') p.icon = plgIconValue(o.icon)
      }, { page: p })
      return true
    }
    case 'doc.deletePage': {
      need('doc:write'); editing()
      const p = open(pageOf(args[0]))
      if (isTrashed(p.id)) return false
      trashPage(p.id) // 휴지통으로(알림의 되돌리기 · 휴지통에서 복원)
      return true
    }
    case 'doc.updateBlock': {
      need('doc:write'); editing()
      const p = open(pageOf(args[0])), id = str(args[1]), patch = isObj(args[2]) ? args[2] : {}
      const i = p.blocks.findIndex((b) => b.id === id)
      if (i < 0) throw new Error('no block ' + JSON.stringify(id) + ' on that page')
      if (!own(p.blocks[i])) throw new Error('this block cannot be changed by a plugin')
      const next = { ...p.blocks[i], ...patch, id, bind: p.blocks[i].bind } // 데이터 연결은 사용자만 정한다
      const type = str(next.type) || 'p'
      if (!KNOWN_TYPES.has(type) || !own({ ...next, type })) throw new Error('unsupported block type ' + JSON.stringify(type))
      const nb = plgCheckUrls(rec, normalizeBlock({ ...next, type }, id))
      commit(() => { p.blocks[i] = nb }, { page: p })
      return true
    }
    case 'doc.deleteBlocks': {
      need('doc:write'); editing()
      const p = open(pageOf(args[0])), ids = new Set((Array.isArray(args[1]) ? args[1] : [args[1]]).map(str))
      for (const b of p.blocks) if (ids.has(b.id) && !own(b)) throw new Error('block ' + JSON.stringify(b.id) + ' cannot be deleted by a plugin')
      let n = 0
      commit(() => {
        for (let i = p.blocks.length - 1; i >= 0; i--) {
          if (!ids.has(p.blocks[i].id)) continue
          const end = subtreeEnd(p.blocks, i)
          n += end - i
          p.blocks.splice(i, end - i)
        }
        if (!p.blocks.length && !p.db) p.blocks.push(newBlock('p'))
      }, { page: p })
      return n
    }
    case 'doc.updateRow': {
      need('doc:write'); editing()
      const row = pageOf(args[0]), dbp = dbPageOf(row.parent)
      if (!dbp) throw new Error('that page is not a database row')
      const values = isObj(args[1]) ? args[1] : {}
      ai(() => { for (const [k, v] of Object.entries(values)) aiValue(aiProp(dbp, k), v, {}, true) }) // 먼저 맞춰 본다: 틀린 값이면 아무것도 바꾸지 않는다
      commit(() => ai(() => aiSetValues(dbp, row, values, {}, false)), { page: row })
      dbCacheClear()
      return true
    }
    case 'doc.addRow': {
      need('doc:write'); editing()
      const dbp = dbOf(args[0]), o = isObj(args[1]) ? args[1] : {}
      const values = { ...(isObj(o.values) ? o.values : {}) }
      if (typeof o.title === 'string') values[(dbp.db.props.find((p) => p.type === 'title') || { name: 'title' }).name] = o.title
      ai(() => { for (const [k, v] of Object.entries(values)) aiValue(aiProp(dbp, k), v, {}, true) })
      let ids = []
      commit(() => { ids = ai(() => aiInsertRows(dbp, [{ values, markdown: str(o.markdown).slice(0, 500000) }], {})) })
      return ids[0] || null
    }
    // -- 보기 틀: 그 보기의 행 열기 --
    case 'view.openRow': {
      if (src.type !== 'view' || !src.payload) throw new Error('view.openRow works only inside a database view')
      const row = pageById(str(args[0]))
      if (!row || row.parent !== src.payload.dbId) throw new Error('no row ' + JSON.stringify(args[0]) + ' in this database')
      openRow(row.id, { dbId: src.payload.dbId, viewId: src.payload.viewId })
      return true
    }
    // -- 블록 틀: 자기 블록의 데이터와 마지막 모습 --
    case 'block.update': {
      if (src.type !== 'block' || !(src.blockId || src.mod)) throw new Error('block.update works only inside a plugin block')
      editing()
      const p = pageById(src.pageId), b = plgNodeAt(plgRefOf(src))
      if (!p || !b) throw new Error('the block is gone')
      open(p)
      const data = plgJsonValue(args[0], 'data'), snap = args[1] === undefined ? undefined : plgSnap(args[1])
      commit(() => {
        b.data = data
        if (snap) b.snap = snap; else if (snap === null) delete b.snap
      }, { render: false, page: p })
      src.sig = JSON.stringify(plgBlockMsg(src)) // 보낸 쪽에 같은 데이터를 다시 보내지 않는다
      return true
    }
    // -- 화면 --
    case 'ui.toast': plgToast(rec.id, str(args[0]).slice(0, 300)); return true
    case 'ui.progress': plgProgress(rec.id, str(args[0]).slice(0, 200)); return true
    case 'ui.openPage': { const p = pageOf(args[0]); go(p.id); return true }
    case 'ui.openPanel': plgOpenPanel(rec.id, str(args[0])); return true
    case 'ui.closePanel': plgClosePanel(rec.id); return true
    // -- 문서에 함께 저장되는 값(설정 아닌 것) --
    case 'storage.get': { const d = plgDataOf(rec.id); return d && 'storage' in d ? cloneJson(d.storage) : null }
    case 'storage.set': {
      editing()
      const v = plgJsonValue(args[0], 'value')
      plgSetData(rec.id, 'storage', v)
      return true
    }
    case 'settings.get': return plgSettingsValues(rec, (PLR.hosts.get(rec.id) || {}).settings || [])
    case 'secrets.get': case 'secrets.set': {
      // 비밀(API 키 등)은 이 브라우저에만: 문서 · HTML 파일 · 사본에 들어가지 않는다. 플러그인마다 따로 둔다
      const key = str(args[0])
      if (!key || key.length > 100) throw new Error('secret key must be 1-100 characters')
      if (op === 'secrets.get') return plgSecretGet(rec.id, key)
      const v = args[1]
      if (v != null && !(typeof v === 'string' && v.length <= 10000)) throw new Error('secret value must be a string (10000 characters max)')
      plgSecretSet(rec.id, key, v == null ? null : v)
      return true
    }
    // -- AI --
    case 'ai.complete': {
      need('ai')
      return plgAiComplete(src, isObj(args[0]) ? args[0] : {})
    }
  }
  return plgDataOp(src, op, args) // 연결한 데이터 · 바깥 링크(plugins-data.js)
}
// ---- 문서의 플러그인 값(pluginData: { 플러그인 id → { storage?, settings? } }) · 이 브라우저의 비밀 ----
const plgDataOf = (id) => (isObj(S.doc.pluginData) && isObj(S.doc.pluginData[id]) ? S.doc.pluginData[id] : null)
function plgSetData(id, field, v) {
  const all = { ...(isObj(S.doc.pluginData) ? S.doc.pluginData : {}) }, d = { ...(all[id] || {}) }
  if (v == null || (isObj(v) && field === 'settings' && !Object.keys(v).length)) delete d[field]; else d[field] = v
  if (Object.keys(d).length) all[id] = d; else delete all[id]
  if (Object.keys(all).length) S.doc.pluginData = all; else delete S.doc.pluginData
  quietTouch()
}
const plgSecretKey = (id) => 'offidia:plugin-secrets:' + id
const plgSecretGet = (id, key) => { const box = lsGet(plgSecretKey(id), {}); return isObj(box) && typeof box[key] === 'string' ? box[key] : null }
function plgSecretSet(id, key, v) {
  const all = lsGet(plgSecretKey(id), {}), box = isObj(all) ? { ...all } : {}
  if (v == null || v === '') delete box[key]; else box[key] = v
  lsSet(plgSecretKey(id), Object.keys(box).length ? box : null)
}
/** 설정 값: 기본값 ← 문서에 저장한 값 ← 이 브라우저의 비밀 값(secret 칸) */
function plgSettingsValues(rec, fields) {
  const saved = (plgDataOf(rec.id) || {}).settings, out = {}
  for (const f of fields) {
    if (f.type === 'secret') { out[f.key] = plgSecretGet(rec.id, f.key) || ''; continue }
    out[f.key] = isObj(saved) && f.key in saved ? saved[f.key] : f.default !== undefined ? f.default : f.type === 'toggle' ? false : f.type === 'number' ? null : ''
  }
  return out
}

// ---- AI: 이 브라우저에 설정한 프로바이더로(키는 앱 안에만 있다) ----
const PLG_AI_MAX = 400000 // 한 번에 보내는 글자 수
async function plgAiComplete(src, o) {
  const p = aiProvider()
  if (!p) throw new Error('no AI provider is set up: the user can add one in Settings › AI')
  const list = Array.isArray(o.messages) ? o.messages : typeof o.prompt === 'string' ? [{ role: 'user', content: o.prompt }] : null
  if (!list || !list.length) throw new Error('give messages: [{ role, content }] or prompt')
  const msgs = []
  if (typeof o.system === 'string' && o.system.trim()) msgs.push({ role: 'system', content: o.system.slice(0, PLG_AI_MAX) })
  let total = 0
  for (const m of list.slice(0, 100)) {
    if (!isObj(m) || !['user', 'assistant', 'system'].includes(m.role) || typeof m.content !== 'string') throw new Error('each message needs role (user, assistant or system) and content (a string)')
    total += m.content.length
    msgs.push({ role: m.role, content: m.content })
  }
  if (total > PLG_AI_MAX) throw new Error('the messages are too long (400000 characters max)')
  const host = PLR.hosts.get(src.rec.id) || src
  if ((host.aiBusy || 0) >= 2) throw new Error('two AI requests are already running for this plugin')
  host.aiBusy = (host.aiBusy || 0) + 1
  try {
    const r = await aiChatStream(p, p.model, msgs, { onDelta: () => {} })
    return { text: str(r.text), model: p.name + ' · ' + p.model }
  } finally { host.aiBusy-- }
}
