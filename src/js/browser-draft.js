// ---- 임시본: 파일에 쓸 수 없는 동안의 안전망 ------------------------------------------
// 클라우드 · 서버(WebDAV)에 연결된 동안에도 남긴다: 오프라인 · 로그인 만료로 올리지 못한 채 창을 닫아도 잃지 않게(올리면 지운다).
// · 자리: localStorage의 offidia:draft:<docId>. 이미 다른 임시본(지난번에 남겼는데 아직 복구 · 버리기를 고르지 않은 것, 다른 탭의 것)이 있으면
//   덮지 않고 offidia:draft:<docId>:<표>에 따로 남긴다. 열 때 새것부터 하나씩 묻는다(checkDraft).
// · 작은 문서는 localStorage에 바로 쓴다 { at, base, dl?, body | enc }: 동기라서 창을 닫는 순간의 변경도 남는다.
//   큰 문서(그림 · 파일 포함)나 localStorage가 찼을 때는 IndexedDB에 글과 자산을 한 트랜잭션으로 쓰고, 끝나면 localStorage에는
//   표시({ …, idb: 1 })만 남긴다. 자산은 바뀐 것만 다시 쓴다. 둘 다 안 되면 상태 표시와 알림으로 밝힌다.
// · base: 임시본을 남길 때 이 HTML 파일에 있던 문서의 지문. 다시 열 때 다르면 그 사이 파일이 바뀐 것이라 그렇게 밝히고 묻는다.
// · dl: 사본으로 내려받은 변경. 내려받기를 취소했는지는 알 수 없으므로 지우지 않고, 내려받은 파일을 열면(내용이 같으면) 저절로 지운다.
// · 잠근 문서(doc-crypt.js)는 글도 자산도 같은 키로 잠가 둔다. base는 해시만 남는다(문서에는 무작위 id와 시각이 있어 맞혀 볼 수 없다).
// · 묻지 않고 복구(설정 › 일반, 이슈 #48): 가장 새 임시본이 지금 이 파일의 내용에서 이어 쓴 것일 때만(draftAutoOk). 나머지는 그대로 묻는다.
const DRAFT_AUTO_KEY = 'offidia:draft-auto' // 이 브라우저의 설정: 열 때 묻지 않고 복구
const draftAutoOn = () => lsGet(DRAFT_AUTO_KEY, false) === true
const DRAFT_LS_MAX = 1e6 // 이보다 크면(글자 수) IndexedDB에: localStorage는 이 출처의 모든 문서가 합쳐 약 500만 자다
const DRAFT = {
  cur: new Map(), // docId → 이 탭이 쓰는 자리
  put: new Map(), // 자리 → 마지막으로 맡긴 비동기 쓰기의 번호: 줄에서 기다리는 동안 더 새것이 오면 옛것은 건너뛴다
  kill: new Map(), // 자리 → 지우거나 바로(동기로) 쓴 횟수: 바뀌었으면 앞서 시작한 비동기 쓰기를 무른다(늦게 끝나 덮거나 되살리지 않게)
  wrote: new Map(), // 자리 → { kid, m: 자산 키 → 내용 }: IndexedDB에 이미 쓴 자산
  chain: Promise.resolve(), idb: false, swept: false,
  due: false, state: '', // state: '' · 'text'(글만 남음) · 'fail'(남기지 못함)
  loading: null, // IndexedDB의 임시본을 읽는 중
  dlSig: '', // 마지막으로 내려받은 내용(draftSig)
  page: '', // 열 때 주소가 가리켰지만 파일에는 없던 페이지: 임시본에만 있는 새 페이지일 수 있다(boot.js)
  noBase: false, // 지금 문서가 이 HTML 파일에서 오지 않았다(클라우드 · 다른 파일에 이었다가 끊음): 파일과 견주지 않는다
}
let draftTimer = 0
const draftWanted = () => !F.handle || !!F.handle.save
const draftBaseKey = (docId) => 'offidia:draft:' + docId
/** 이 탭이 지금 문서의 임시본을 쓰는 자리. 처음 쓸 때 정한다: 남의(지난번 · 다른 탭) 임시본이 있는 자리는 쓰지 않는다 */
function draftKey() {
  const id = S.doc.docId
  let k = DRAFT.cur.get(id)
  if (!k) {
    k = draftBaseKey(id)
    if (lsGet(k, null) != null) k += ':' + uid('d')
    DRAFT.cur.set(id, k)
  }
  return k
}
const draftBump = (map, key) => { const n = (map.get(key) || 0) + 1; map.set(key, n); return n }
/** 앞서 시작한 임시본 쓰기를 무른다(지금 문서의 암호가 바뀌었다) */
function draftCancel() { const k = DRAFT.cur.get(S.doc.docId); if (k) draftBump(DRAFT.kill, k) }
function draftQueue(fn) { const t = DRAFT.chain.then(fn); DRAFT.chain = t.catch(() => {}); return t }
/** 견줄 내용: 자산 · 버전 기록 · 수정 시각은 뺀다. 버전 기록은 탭을 숨기거나 닫을 때도 저절로 쌓인다(version-history.js) */
const draftSig = (doc) => docText({ ...doc, history: undefined, modified: undefined }, true)
/** 이 HTML 파일에 지금 들어 있는 문서의 지문. 알 수 없으면 '' */
function draftBase() {
  const text = F.handle ? (F.own ? F.lastBody : null) : DRAFT.noBase || S.detached ? null : ownBody ?? encBootPlain ?? BOOT_BLOCK
  return text ? cyrb53(normBlock(text)).toString(36) : ''
}

// ---- IndexedDB: d(자리 → 글), a(자리 + 줄바꿈 + 자산 키 → 내용) ----
let draftDbP = null
function draftDb() {
  if (!draftDbP) {
    draftDbP = new Promise((resolve, reject) => {
      const r = indexedDB.open('offidia-drafts', 1)
      r.onupgradeneeded = () => { r.result.createObjectStore('d'); r.result.createObjectStore('a') }
      r.onerror = () => reject(r.error)
      r.onblocked = () => reject(new Error('blocked'))
      r.onsuccess = () => { const db = r.result; db.onversionchange = db.onclose = () => { db.close(); draftDbP = null }; resolve(db) }
    })
    draftDbP.catch(() => { draftDbP = null })
  }
  return draftDbP
}
async function draftTx(mode, fn) {
  const db = await draftDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['d', 'a'], mode)
    let out
    tx.oncomplete = () => resolve(out)
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('abort'))
    try { out = fn(tx.objectStore('d'), tx.objectStore('a')) } catch (e) { try { tx.abort() } catch { /* 이미 끝났다 */ } reject(e) }
  })
}
const draftRange = (key) => IDBKeyRange.bound(key + '\n', key + '\n\uffff')
async function draftIdbPut(key, v, assets, enc) {
  const kid = enc ? enc.kid : '', c = DRAFT.wrote.get(key), had = c && c.kid === kid ? c.m : null
  const puts = [], m = new Map(Object.entries(assets))
  for (const [k, val] of m) {
    if (had && had.get(k) === val) continue
    puts.push([k, enc ? await (await encAssetBlob(k, val, enc)).text() : val])
  }
  DRAFT.idb = true
  DRAFT.wrote.delete(key)
  await draftTx('readwrite', (d, a) => {
    if (!had) a.delete(draftRange(key))
    else for (const k of had.keys()) if (!m.has(k)) a.delete(key + '\n' + k)
    for (const [k, val] of puts) a.put(val, key + '\n' + k)
    d.put(v, key)
  })
  DRAFT.wrote.set(key, { kid, m })
  draftSweep()
}
async function draftIdbDel(key) { DRAFT.wrote.delete(key); await draftTx('readwrite', (d, a) => { d.delete(key); a.delete(draftRange(key)) }) }
/** 글과 자산을 읽는다. 잠긴 것은 이 탭이 아는 키로 푼다. 없으면 undefined, 풀 수 없으면 null */
async function draftIdbGet(key) {
  DRAFT.idb = true
  const q = await draftTx('readonly', (d, a) => ({ v: d.get(key), k: a.getAllKeys(draftRange(key)), a: a.getAll(draftRange(key)) }))
  const v = q.v.result, assets = {}
  if (!v) return undefined
  if (typeof v.enc !== 'string') { q.k.result.forEach((k, i) => { assets[k.slice(key.length + 1)] = q.a.result[i] }); return { body: v.body, assets } }
  const env = encEnvelope(v.enc), ck = env && ENC_KEYS.get(encKid(env.salt, env.iter))
  if (!ck) return null
  const body = await encOpenDoc(env, ck)
  for (const s of q.a.result) { const o = await encOpenAsset(s, ck); if (o) assets[o.k] = o.v }
  return { body, assets }
}
/** 표시 없이 남은 것(쓰고 표시를 남기기 전에 창이 닫혔다)을 치운다. 다른 탭이 막 쓰는 중일 수 있어 잠시 뒤 다시 보고 지운다 */
function draftSweep() {
  if (DRAFT.swept) return
  DRAFT.swept = true
  const lost = async () => (await draftTx('readonly', (d) => d.getAllKeys())).result.filter((k) => lsGet(k, null) == null)
  void lost().then((l) => { if (l.length) setTimeout(() => void lost().then((n) => { for (const k of n) if (l.includes(k)) void draftQueue(() => draftIdbDel(k)).catch(() => {}) }).catch(() => {}), 10000) }).catch(() => {})
}

// ---- 남기기 · 지우기 ----
/** 한 자리에 쓴다. assets: 따로 담을 자산(null이면 글에 들어 있다). live(): 아직 유효한 쓰기인가. 돌려주는 값: '' · 'text' · 'fail' · null(무름) */
async function draftStore(key, docId, meta, body, assets, enc, live) {
  const v = enc ? { ...meta, enc: await encSealDoc(body, docId, enc) } : { ...meta, body }
  if (!live()) return null
  if (!assets && (v.enc || body).length <= DRAFT_LS_MAX && lsSet(key, v)) { if (DRAFT.idb) await draftIdbDel(key).catch(() => {}); return '' }
  try {
    await draftIdbPut(key, v, assets || {}, enc)
    if (!live()) return null
    if (lsSet(key, { ...meta, idb: 1 })) return ''
  } catch (err) { console.warn('[offidia] 임시본을 IndexedDB에 남기지 못함', err && err.message) }
  if (!live()) return null
  return lsSet(key, v) ? (assets ? 'text' : '') : 'fail'
}
function draftState(st, quiet) {
  if (st === null || st === DRAFT.state) return
  DRAFT.state = st
  renderStatus()
  if (quiet || !st) return
  toast(st === 'text' ? tt('문서가 커서 그림 · 파일은 이 브라우저에 임시로 보관하지 못했습니다. 창을 닫기 전에 Ctrl+S로 저장하세요.')
    : tt('저장하지 않은 변경을 이 브라우저에 임시로 보관하지 못했습니다. 창을 닫으면 사라지니 Ctrl+S로 저장하세요.'), 8000)
}
/** 임시본을 남긴다. 창을 다시 열기 전에는 돌려주는 약속을 기다린다(큰 문서 · 잠근 문서는 비동기). dl: 사본으로 내려받은 변경이다 */
function draftPut(dl = false) {
  clearTimeout(draftTimer); DRAFT.due = false
  const key = draftKey()
  const doc = S.doc
  if (dl) DRAFT.dlSig = draftSig(doc)
  else if (DRAFT.dlSig) { dl = DRAFT.dlSig === draftSig(doc); if (!dl) DRAFT.dlSig = '' } // 내려받은 뒤 버전 기록만 쌓였으면 여전히 내려받은 변경이다
  const docId = doc.docId, enc = encOn() ? { ...ENC } : null, base = draftBase()
  const meta = { at: Date.now(), ...(base ? { base } : null), ...(dl ? { dl: 1 } : null) }
  const keys = docAssetKeys(doc)
  let n = 0
  for (const k of keys) n += doc.assets[k].length
  const small = n <= Math.min(DRAFT_LS_MAX, DOC_LIMIT.inline), body = docText(doc, !small)
  if (!enc && small && body.length <= DRAFT_LS_MAX && lsSet(key, { ...meta, body })) {
    draftBump(DRAFT.kill, key)
    if (DRAFT.idb) void draftQueue(() => draftIdbDel(key)).catch(() => {})
    draftState('')
    return Promise.resolve()
  }
  const assets = small ? null : Object.fromEntries(keys.map((k) => [k, doc.assets[k]]))
  // 쓰는 동안 더 새것이 와도 이것은 마저 쓴다: 쓰기가 오래 걸려도 계속 치는 동안 임시본이 남게
  const put = draftBump(DRAFT.put, key), kill = DRAFT.kill.get(key)
  const live = () => DRAFT.kill.get(key) === kill && (enc ? enc.kid : '') === ENC.kid
  return draftQueue(async () => { if (live() && DRAFT.put.get(key) === put) draftState(await draftStore(key, docId, meta, body, assets, enc, live), dl) })
    .catch((err) => { console.warn('[offidia] 임시본을 남기지 못함', err); if (live()) draftState('fail', dl) })
}
function scheduleDraft() {
  clearTimeout(draftTimer); DRAFT.due = true
  draftTimer = setTimeout(() => { DRAFT.due = false; if (draftWanted() && dirty()) void draftPut() }, 800)
}
/** 미뤄 둔 임시본을 지금 남긴다: 창을 닫거나 탭을 숨길 때(그 뒤로는 타이머가 돌지 않을 수 있다) */
function draftFlush() { if (DRAFT.due && !S.reloading) { DRAFT.due = false; clearTimeout(draftTimer); if (draftWanted() && dirty()) void draftPut() } }
function draftDrop(key) { draftBump(DRAFT.kill, key); lsSet(key, null); if (DRAFT.idb) void draftQueue(() => draftIdbDel(key)).catch(() => {}) }
/** 저장했다: 이 탭이 남긴 임시본을 지운다. 아직 고르지 않은 다른 임시본은 두었다가 다음에 다시 묻는다 */
function clearDraft() {
  clearTimeout(draftTimer); DRAFT.due = false
  const id = S.doc.docId, k = DRAFT.cur.get(id)
  if (k) { DRAFT.cur.delete(id); draftDrop(k) }
  DRAFT.state = ''; DRAFT.dlSig = ''
}

// ---- 다시 열 때 ----
/** 문서의 임시본들 [{ key, v }], 새것부터 */
function draftList(docId) {
  const base = draftBaseKey(docId), out = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key !== base && !key.startsWith(base + ':')) continue
      const v = lsGet(key, null)
      if (isObj(v)) out.push({ key, v })
    }
  } catch { /* 저장소를 못 쓰는 환경 */ }
  return out.sort((a, b) => (b.v.at || 0) - (a.v.at || 0))
}
/** 남은 임시본이 있으면 복구할지 묻는 띠를 띄운다. 띄웠으면 true(IndexedDB에서 읽어야 하면 그 약속) */
function checkDraft() {
  const r = draftNext(draftList(S.doc.docId), draftAutoOn())
  if (r instanceof Promise) { DRAFT.loading = r; const end = () => { if (DRAFT.loading === r) DRAFT.loading = null }; r.then(end, end) }
  return r
}
/** auto: 맨 앞(가장 새것)은 묻지 않고 복구해도 된다. 그 뒤의 것은 옛 내용이라 늘 묻는다 */
function draftNext(list, auto = false) {
  while (list.length) {
    const r = list.shift(), first = auto
    auto = false
    if (r.v.idb) {
      const docId = S.doc.docId
      return draftIdbGet(r.key).then((x) => { if (x === undefined) draftDrop(r.key); return x }, (err) => { console.warn('[offidia] 임시본을 읽지 못함', err); return null })
        .then((x) => S.doc.docId === docId && ((!!x && draftShow(r, x, list, first)) || draftNext(list)))
    }
    const body = encDraftBody(r)
    if (typeof body === 'string' && draftShow(r, { body }, list, first)) return true // 이 탭이 풀 수 없게 잠긴 임시본은 지우지 않고 둔다
  }
  return false
}
/**
 * 묻지 않고 복구해도 잃을 것이 없는가. 임시본을 남길 때와 지금의 파일 내용이 같고(지문이 없으면 양쪽 다 없어야 한다: 문서가 들어 있지 않은 새 파일),
 * 읽는 사이 고친 것이 없고, 이어 둔 클라우드도 없을 때. 클라우드에는 다른 기기의 더 새 내용이 있을 수 있다
 */
const draftAutoOk = (v) => !F.handle && !cloudLink() && !dirty() && (v.base || '') === draftBase()
/**
 * 묻지 않고 복구한다. 임시본의 자리를 이어받지 않고 새 자리에 옮겨 적은 뒤 옛 자리를 지운다: 다른 탭이 아직 그 자리에 쓰고 있을 수 있어
 * 같은 자리를 함께 쓰면 서로 덮는다. 그 탭은 다음에 고칠 때 제자리에 다시 남긴다
 */
function draftRestoreAuto(key, v, doc) {
  const docId = S.doc.docId
  doc.assets = { ...S.doc.assets, ...doc.assets }
  S.doc = doc
  if (DRAFT.page && S.pageId === doc.home && pageById(DRAFT.page)) { S.pageId = DRAFT.page; expandAncestors(S.pageId); setHash(S.pageId, true) }
  p2pDocLoaded()
  touched(null) // 연 것뿐이라 페이지의 고친 시각은 그대로 둔다
  renderAll()
  void draftPut().then(() => {
    const cur = DRAFT.cur.get(docId), old = lsGet(key, null)
    const kept = !dirty() || (cur && cur !== key && !DRAFT.state && lsGet(cur, null) != null) // 파일에 저장했거나 새 자리에 다 남겼다
    if (kept && old && old.at === v.at) draftDrop(key)
  })
  toast(tt('저장되지 않은 변경을 자동으로 복구했습니다'), 3500)
}
/** 물을 띠를 띄웠으면 true. 물을 것이 없거나(내용이 같다) 묻지 않고 복구했으면 false */
function draftShow({ key, v }, { body, assets }, rest, auto = false) {
  const doc = parseDocText(body, assets), docId = S.doc.docId
  const drop = () => { if (DRAFT.cur.get(docId) === key) clearDraft(); else draftDrop(key) }
  if (!doc || draftSig(doc) === draftSig(S.doc)) { drop(); return false } // 자산의 키는 글에 있다
  if (auto && draftAutoOk(v)) { draftRestoreAuto(key, v, doc); return false }
  const now = F.handle ? '' : draftBase(), moved = !!v.base && !!now ? v.base !== now : !F.handle && mirrorBootEdited() // 클라우드에 이어 쓰던 임시본에는 지문이 없다: 함께 저장하던 이 파일이 닫힌 동안 바뀌었는지로 본다(cloud-mirror.js)
  const time = new Date(v.at).toLocaleString(UI_DATE_LOCALE)
  // 고른 뒤: 남은 임시본이 더 있으면 그것을 묻고, 없으면 클라우드에 다시 잇기로 넘어간다
  const after = (restored) => {
    const n = draftNext(rest)
    if (n instanceof Promise) void n.then((x) => { if (!x) cloudAfterDraft(restored) })
    else if (!n) cloudAfterDraft(restored)
  }
  showBanner('draft', [h('span', null, svgIcon(moved ? 'triangle-alert' : 'save')),
    h('span', { class: 'grow' }, moved ? tt('이 브라우저에 저장되지 않은 변경({time})이 있는데, 그 뒤 이 HTML 파일이 다른 곳에서 바뀌었습니다. 복구하면 파일에서 바뀐 내용은 화면에서 빠집니다.', { time })
      : v.dl ? tt('사본으로 내려받은 변경이 이 브라우저에 남아 있습니다 ({time}). 내려받은 파일을 잘 저장했다면 버려도 됩니다.', { time })
        : tt('저장되지 않은 변경이 이 브라우저에 남아 있습니다 ({time}).', { time })),
    h('button', { onclick: () => { drop(); hideBanner(); after(false) } }, moved ? tt('파일 내용 남기기') : tt('버리기')),
    h('button', { class: moved ? '' : 'primary', onclick: () => {
      hideBanner(); endRun(); checkpoint()
      doc.assets = { ...S.doc.assets, ...doc.assets }
      S.doc = doc
      DRAFT.cur.set(docId, key) // 이제부터 이 자리에 이어 쓴다. 그 사이 여기서 고친 것이 있으면 그 임시본은 제자리에 남는다
      p2pDocLoaded() // touched보다 먼저: 옛 임시본이면 방에 다시 들어가 합친다(sync-p2p.js)
      touched(); renderAll()
      if (F.handle) toast(tt('임시본을 복구했습니다. 연결된 곳에 저장합니다.'), 4000)
      else toast(tt('임시본을 복구했습니다. 편집 모드에서 파일에 연결하거나 Ctrl+S로 저장하세요.'), 5000)
      after(true)
    } }, moved ? tt('임시본으로 복구') : tt('복구'))])
  return true
}

// ---- 암호를 걸거나 바꾸거나 풀 때(doc-crypt.js): 아직 고르지 않은 다른 임시본도 새 상태로 다시 쓴다 ----
/** 바꾸기 전에: 이 탭이 쓰는 자리 말고 남은 임시본들을 푼 채로 읽는다(풀 수 없는 것은 빠진다) */
async function draftReadOthers() {
  const id = S.doc.docId, out = []
  for (const r of draftList(id)) {
    if (r.key === DRAFT.cur.get(id)) continue
    const body = r.v.idb ? null : encDraftBody(r)
    const x = r.v.idb ? await draftIdbGet(r.key).catch(() => null) : typeof body === 'string' ? { body } : null
    if (x) out.push({ ...r, ...x })
  }
  return out
}
/** 바꾼 뒤에 다시 쓴다 */
function draftRewrite(list) {
  const id = S.doc.docId, enc = encOn() ? { ...ENC } : null
  return draftQueue(async () => {
    for (const { key, v, body, assets } of list) {
      if (lsGet(key, null) == null) continue // 그 사이 버렸다
      const { at, base, dl } = v, kill = DRAFT.kill.get(key)
      await draftStore(key, id, { at, ...(base ? { base } : null), ...(dl ? { dl } : null) }, body, assets && Object.keys(assets).length ? assets : null, enc, () => DRAFT.kill.get(key) === kill)
      ENC_DRAFTS.set(key, body)
    }
  }).catch((err) => console.warn('[offidia] 임시본을 다시 쓰지 못함', err))
}
