// ---- 가져오기: 노션 API ---------------------------------------------------------------------
// 노션 내보내기 zip 없이, 노션 통합(Integration)의 토큰으로 페이지 · 데이터베이스를 직접 읽어 온다. 서버는 쓰지 않는다.
// · api.notion.com과 노션의 첨부 파일 저장소(S3)는 CORS를 열어 두었다(Origin null 포함) → file:// 로 연 페이지에서도 브라우저가 직접 부른다.
// · 토큰: 내부 통합(Internal integration)의 시크릿(ntn_… · secret_…). 공개 통합의 OAuth는 토큰 교환에 client_secret이 필요해 서버 없이 쓸 수 없다.
//   통합은 사용자가 노션에서 연결(⋯ › 연결)해 준 페이지와 그 하위만 본다. "이 브라우저에 기억"을 켜면 localStorage NOTION_KEY에
//   { token }으로 둔다. 문서 · 저장 파일 · 내보내기에는 들어가지 않는다.
// · API 버전은 NOTION_VERSION으로 고정한다(데이터베이스 = 데이터 소스 묶음, archived 대신 in_trash).
//   2026-12-01부터는 검색 · 데이터 소스 조회가 filter_properties 없이는 제목 속성만 돌려주므로, 올릴 때는 그 처리를 함께 해야 한다.
// · 속도: 통합당 평균 초당 3회(요금제마다 다름). 요청 시작 사이를 NOTION_PACE.gap만큼 띄우고, 429 · 529 · 5xx는 Retry-After(없으면 점점 길게)만큼
//   쉬고 다시 보낸다. 요청은 차례로 하나씩 보낸다.
// · 노션에 올린 파일(그림 · 첨부 · 아이콘 · 커버 · 파일 속성)의 주소는 1시간 뒤 만료된다 → 만나는 즉시 내려받아 자산으로 담는다
//   (NOTION_FILE_MAX보다 크면 건너뛴다). 바깥 주소(external)는 링크 그대로 둔다. 그림은 고른 수준(C.o.img)으로 WebP로 다시 굽는다
//   (움직이는 GIF는 장면을 모두 살린 움직이는 WebP — import-image.js). 큰 파일은 읽는 동안 메모리에 두지 않고 IndexedDB에 둔다(notionAsset).
// · 다 읽은 것이 이 문서에 더 넣을 수 있는 크기(DOC_LIMIT)보다 크면, 넣기 전에 새 문서로 옮길 것을 고르게 해 폴더에 나눠 저장하고 남은 것만 넣는다(notionSplit · doc-split.js).
// 흐름: 토큰 → 검색(통합이 볼 수 있는 페이지 · 데이터 소스) → 맨 위 항목 고르기 → 읽기(네트워크는 여기까지. 문서는 그대로라 취소해도 남는 것이 없다)
//   → 넣기(실행 취소 한 번).
// 변환
//  - 블록: 중첩 → 들여쓰기(최대 8). 문단 · 제목 1~4(4는 3으로) · 토글 제목 · 목록 · 할 일 · 토글 · 인용 · 콜아웃 · 코드(캡션) · 수식 · 구분선 ·
//    목차 · 이동 경로 · 그림 · 동영상(YouTube · Vimeo 주소는 임베드) · 오디오 · PDF · 파일 · 북마크 · 링크 미리보기 · 임베드 · 표(머리글 행 · 열) ·
//    다단(2~5열, 너비 비율) · 동기화 블록 · 하위 페이지 · 데이터베이스(인라인 · 전체 페이지) · 페이지 링크.
//  - 서식 있는 글: 굵게 · 기울임 · 밑줄 · 취소선 · 코드 · 색 · 링크 · 인라인 수식 · 멘션(페이지 · 데이터베이스 → 페이지 멘션, 날짜 → 날짜 칩,
//    사람 → 사람 멘션). 노션 페이지를 가리키는 링크도 함께 가져온 페이지면 페이지 멘션이 된다(아니면 노션 주소 링크).
//  - 사람(구성원 — people.js): 노션 사용자를 문서의 구성원으로 잇는다(구성원의 notion = 노션 사용자 id: 다시 가져와도 같은 사람). 멘션 · 사람 속성 ·
//    페이지를 만든/고친 사람 · 댓글 쓴 사람이 모두 그 구성원을 id로 가리킨다. 이름 · 얼굴은 GET /users(통합에 사용자 정보 권한이 있을 때)와
//    값에 딸려 온 사용자 객체에서 얻는다. 권한이 없으면 이름 없는 구성원으로 잇고 건너뛴 항목에 적는다. 얼굴은 내려받아 자산으로(안 되면 주소).
//  - 댓글(o.comments): 페이지 · 행의 페이지 댓글과 블록마다의 댓글(노션은 블록마다 따로 물어야 준다). 풀리지 않은 것만 온다(API가 해결된 댓글을
//    주지 않는다). 토론(discussion_id) 하나 = 스레드 하나. 글 일부에 단 댓글은 그 블록의 댓글이 된다(어느 글자인지 API가 알려 주지 않는다).
//  - 데이터 소스 하나 = 데이터베이스 하나(한 DB에 소스가 여럿이면 "DB 이름 · 소스 이름"으로 하나씩). 행 = 행 페이지(본문은 o.bodies일 때).
//    속성: 제목 · 텍스트 · 숫자(형식) · 선택 · 다중 선택 · 상태(그룹) · 날짜(기간) · 체크박스 · URL · 이메일 · 전화번호 · 파일 · 생성/편집 일시 ·
//    ID(접두사) · 관계형(양방향 짝) · 롤업(계산 방식). 관계형 · 롤업은 대상 데이터베이스가 함께 들어올 때만 살아 있는 속성이고, 아니면 글자 · 값으로 남는다.
//    수식은 노션 식을 옮기지 않고 결과 값(숫자 · 글자 · 체크박스 · 날짜)으로, 사람 · 생성자 · 최종 편집자는 같은 유형(구성원)으로, 확인 · 장소는 글자로 담는다.
//  - 빠지는 것: 해결된 댓글 · 댓글 첨부 파일, 버튼 속성, 템플릿 버튼, 링크된 데이터베이스(원본을 읽을 수 없을 때).
const NOTION_API = 'https://api.notion.com/v1'
const NOTION_VERSION = '2026-03-11'
const NOTION_KEY = 'offidia:notion' // { token } — "이 브라우저에 기억"을 켰을 때만
const NOTION_OPT_KEY = 'offidia:notion-opt' // { bodies, comments, img } — 고르기 화면의 선택
const NOTION_HELP = 'https://www.notion.so/profile/integrations'
// par: 행을 함께 읽는 수(요청 간격은 그대로 지킨다). ahead: 곧 읽을 블록 목록 · 보기 · 댓글을 앞서 함께 요청하는 수 — 하나씩 기다려 읽으면 응답이 오는 동안
// (0.3~0.6초) 차례가 비어 노션 한도(초당 약 3번)를 다 쓰지 못한다. held: 앞서 받아 두고 아직 쓰지 않은 블록 목록의 최대 수(notionPump).
// files: 파일을 함께 받는 수(브라우저가 한 서버에 여는 연결은 6개). bake: 받은 그림을 함께 굽는(WebP) 수 — 받기와 따로 세어, 장면이 수천 개인 움직이는 그림을
// 굽는 동안에도 받기는 이어간다. bakeHold: 받아 두고 굽기를 기다리는 파일의 크기가 이만큼을 넘으면 받기가 잠깐 기다린다(메모리).
// 블록 읽기는 받을 차례를 기다리는 파일이 fileQueue개이거나, 그중 맨 앞 파일 주소의 남은 시간이 fileSlack보다 짧으면 잠깐 기다린다(노션 파일 주소는 약 1시간 뒤 만료된다)
const NOTION_PACE = { gap: 340, retries: 6, timeout: 30000, fileTimeout: 120000, par: 3, ahead: 6, held: 400, files: 4, bake: 2, bakeHold: 512 * 1024 * 1024, fileQueue: 2000, fileSlack: 15 * 60000 }
const NOTION_FILE_MAX = 20 * 1024 * 1024
const NOTION_MEM_MIN = 256 * 1024 // 이보다 큰 파일은 읽는 동안 메모리에 두지 않는다(notionAsset)
const NOTION_NUM = { number: 'number', number_with_commas: 'comma', percent: 'percent', won: 'won', dollar: 'dollar' }
const NOTION_ROLLUP = { show_original: 'show', show_unique: 'show_unique', count: 'count', count_all: 'count', count_values: 'count_values',
  unique: 'unique', count_unique_values: 'unique', empty: 'empty', count_empty: 'empty', not_empty: 'not_empty', count_not_empty: 'not_empty',
  percent_empty: 'percent_empty', percent_not_empty: 'percent_not_empty', sum: 'sum', average: 'avg', median: 'median', min: 'min', max: 'max',
  range: 'range', checked: 'checked', unchecked: 'unchecked', percent_checked: 'percent_checked', percent_unchecked: 'percent_unchecked',
  earliest_date: 'earliest', latest_date: 'latest', date_range: 'date_range' }
let notionNext = 0 // 다음 요청을 보내도 되는 시각(ms). 모든 가져오기가 함께 쓴다(같은 통합의 한도는 하나다)

// ---- 요청 ----
function notionError(status, code, message) { const e = new Error(message); e.name = 'NotionError'; e.status = status; e.code = code || ''; return e }
const notionAbort = () => { const e = new Error(tt('가져오기를 취소했습니다')); e.name = 'AbortError'; return e }
/** 404 · 403 · 400: 그 항목만 건너뛰고 나머지는 계속 읽는다(401 · 네트워크 오류는 전체를 멈춘다) */
const notionSkippable = (e) => !!e && e.name === 'NotionError' && (e.status === 404 || e.status === 403 || e.status === 400)
function notionSleep(ms, signal) {
  return new Promise((res, rej) => {
    if (signal.aborted) { rej(notionAbort()); return }
    const on = () => { clearTimeout(t); rej(notionAbort()) }
    const t = setTimeout(() => { signal.removeEventListener('abort', on); res() }, ms)
    signal.addEventListener('abort', on, { once: true })
  })
}
function notionErrText(status, d) {
  const why = d && typeof d.message === 'string' && d.message ? ` (${d.message})` : ''
  if (status === 401) return tt('시크릿이 올바르지 않거나 만료되었습니다. 노션 통합의 내부 통합 시크릿을 다시 복사해 넣으세요')
  if (status === 403) return tt('통합에 읽기 권한이 없습니다. 통합 설정의 기능에서 "콘텐츠 읽기"를 켜세요') + why
  if (status === 404) return tt('찾을 수 없습니다. 통합에 연결되지 않았거나 지워진 항목입니다')
  if (status === 429) return tt('노션 요청 한도를 넘었습니다. 잠시 뒤 다시 시도하세요')
  return tt('노션 오류 {status}', { status }) + why
}
/** 노션 API 요청 하나(간격 맞추기 · 다시 보내기 포함) → 응답 JSON. 이어서 가져오기면 쌓아 둔 응답을 먼저 쓴다 */
async function notionReq(C, method, path, body) {
  if (C.signal.aborted) throw notionAbort()
  // 시크릿 확인과 검색은 늘 노션에 묻는다(요청이 적고, 고르기 화면은 지금 모습이어야 한다)
  const ck = C.cache && path !== '/users/me' && path !== '/search' ? method + ' ' + path + (body ? ' ' + JSON.stringify(body) : '') : ''
  if (ck) {
    const hit = await notionCached(C, ck)
    if (C.signal.aborted) throw notionAbort()
    if (hit) { C.replayed++; if (hit.err) throw notionError(hit.err[0], hit.err[1], hit.err[2]); return hit.v }
  }
  for (let attempt = 0; ; attempt++) {
    const now = Date.now(), at = Math.max(now, notionNext)
    notionNext = at + NOTION_PACE.gap
    if (at > now) await notionSleep(at - now, C.signal)
    if (C.signal.aborted) throw notionAbort()
    const ctl = new AbortController(), stop = () => ctl.abort(), timer = setTimeout(stop, NOTION_PACE.timeout)
    C.signal.addEventListener('abort', stop, { once: true })
    let res, data = null
    try {
      const headers = { Authorization: 'Bearer ' + C.token, 'Notion-Version': NOTION_VERSION }
      if (body) headers['Content-Type'] = 'application/json'
      res = await fetch(NOTION_API + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal,
        credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
      data = await res.json().catch(() => null)
    } catch {
      if (C.signal.aborted) throw notionAbort()
      if (attempt < 2) { await notionSleep(1000 * (attempt + 1), C.signal); continue }
      throw notionError(0, 'network', tt('노션에 연결할 수 없습니다(네트워크를 확인하세요)'))
    } finally { clearTimeout(timer); C.signal.removeEventListener('abort', stop) }
    C.calls++
    // 읽기만 하므로(검색 · 조회도 POST지만 바꾸는 것이 없다) 한도 초과 · 서버 오류는 쉬었다가 다시 보낸다
    if ((res.status === 429 || res.status >= 500) && attempt < NOTION_PACE.retries) {
      const ra = Number(res.headers.get('Retry-After'))
      const ms = ra > 0 ? Math.min(60, ra) * 1000 : Math.min(30000, 1000 * 2 ** attempt)
      notionNext = Math.max(notionNext, Date.now() + ms)
      C.waits++
      continue
    }
    C.live = true
    if (!res.ok) {
      const e = notionError(res.status, data && data.code, notionErrText(res.status, data))
      if (ck && notionSkippable(e)) notionCachePut(C, ck, { err: [e.status, e.code, e.message] }) // 건너뛸 항목도 다시 묻지 않는다
      throw e
    }
    if (ck) notionCachePut(C, ck, { v: isObj(data) ? data : {} })
    return isObj(data) ? data : {}
  }
}

// ---- 이어서 가져오기 ----
// 읽은 응답(JSON)과 내려받은 파일을 이 브라우저의 IndexedDB('offidia-notion')에 쌓아 둔다. 중단 · 오류 뒤 다시 가져오면 쌓아 둔 응답은
// 기다리지 않고 바로 쓰고(노션 요청 없음) 그다음부터 노션에 묻는다. 다 가져오면 지운다. 열쇠는 시크릿의 해시(시크릿은 담지 않는다).
// 노션 첨부 파일 주소는 한 시간쯤 뒤 만료된다: 만료된 주소가 든 응답은 그 파일을 이미 받아 두었을 때만 다시 쓴다(아니면 새로 묻는다).
const NOTION_IDB = 'offidia-notion'
const NOTION_KEEP_DAYS = 14 // 이보다 오래 손대지 않은 것은 지운다
function notionIdbOpen() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('indexedDB')); return }
    const r = indexedDB.open(NOTION_IDB, 1)
    r.onupgradeneeded = () => { for (const st of ['res', 'file', 'run']) if (!r.result.objectStoreNames.contains(st)) r.result.createObjectStore(st) }
    r.onerror = () => reject(r.error)
    r.onblocked = () => reject(new Error('blocked'))
    r.onsuccess = () => resolve(r.result)
  })
}
/** op: get · put · del(열쇠 또는 범위) · keys(범위) · count(범위) */
function notionIdb(db, store, op, key, val) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, op === 'get' || op === 'keys' || op === 'count' ? 'readonly' : 'readwrite'), st = tx.objectStore(store)
    const r = op === 'get' ? st.get(key) : op === 'put' ? st.put(val, key) : op === 'keys' ? st.getAllKeys(key) : op === 'count' ? st.count(key) : st.delete(key)
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}
const notionScopeRange = (scope) => IDBKeyRange.bound(scope + '\u001f', scope + '\u001f\uffff')
/** 이 시크릿으로 쌓아 둔 것 열기 → C.cache = { db, scope, files: Set(받아 둔 파일), run, res: 응답 수 }. IndexedDB를 못 쓰면 null(이어서 가져오기만 안 된다) */
async function notionCacheOpen(C) {
  try {
    const db = await notionIdbOpen(), scope = 'n' + cyrb53(C.token).toString(36)
    for (const k of await notionIdb(db, 'run', 'keys')) {
      const r = await notionIdb(db, 'run', 'get', k)
      if (k !== scope && (!isObj(r) || !(Date.now() - Number(r.upd) < NOTION_KEEP_DAYS * 864e5))) await notionCacheDrop({ db, scope: k })
    }
    const run = await notionIdb(db, 'run', 'get', scope)
    const c = { db, scope, files: new Set(), run: isObj(run) ? run : null, res: 0 }
    if (c.run && !(Date.now() - Number(c.run.upd) < NOTION_KEEP_DAYS * 864e5)) await notionCacheDrop(c)
    for (const k of await notionIdb(db, 'file', 'keys', notionScopeRange(scope))) c.files.add(k.slice(scope.length + 1))
    c.res = await notionIdb(db, 'res', 'count', notionScopeRange(scope))
    C.cache = c
  } catch { C.cache = null }
}
/** 쌓아 둔 것을 모두 지운다 */
async function notionCacheDrop(c) {
  for (const st of ['res', 'file']) await notionIdb(c.db, st, 'del', notionScopeRange(c.scope))
  await notionIdb(c.db, 'run', 'del', c.scope)
  if (c.files) c.files.clear()
  c.run = null; c.res = 0
}
/** 응답 안의 노션 첨부 파일 주소({ url, expiry_time }) 중 곧 만료되는데 아직 받지 않은 것이 있는가 */
function notionStale(v, files, now = Date.now()) {
  const soon = now + 5 * 60e3
  const walk = (o, d) => {
    if (!o || typeof o !== 'object' || d > 60) return false
    if (typeof o.url === 'string' && typeof o.expiry_time === 'string' && Date.parse(o.expiry_time) < soon && !files.has(o.url.split('?')[0])) return true
    for (const x of Array.isArray(o) ? o : Object.values(o)) if (walk(x, d + 1)) return true
    return false
  }
  return walk(v, 0)
}
/** 쌓아 둔 응답({ v } 또는 { err }). 없거나 다시 물어야 하면 null */
async function notionCached(C, key) {
  const c = C.cache
  let hit
  try { hit = await notionIdb(c.db, 'res', 'get', c.scope + '\u001f' + key) } catch { return null }
  if (!isObj(hit) || !(isObj(hit.v) || Array.isArray(hit.err))) return null
  return hit.v && notionStale(hit.v, c.files) ? null : hit
}
function notionCachePut(C, key, val) {
  const c = C.cache
  if (c) notionIdb(c.db, 'res', 'put', c.scope + '\u001f' + key, { t: Date.now(), ...val }).catch(() => { /* 저장 공간이 모자라면 이어서 가져오기만 못 한다 */ })
}
/** 이번 가져오기의 고른 것 · 진행을 적어 둔다(다음에 고르기 화면이 되살린다) */
async function notionRunSave(C, pick) {
  const c = C.cache
  if (!c) return
  const rec = { at: c.run && c.run.at ? c.run.at : Date.now(), upd: Date.now(), roots: pick.roots.map(notionRootKey), parent: pick.parent || null, bodies: pick.bodies !== false, comments: pick.comments !== false, img: pick.img || 'small',
    n: Math.max(C.n, c.run && c.run.est === C.est ? Number(c.run.n) || 0 : 0), est: C.est } // 다시 쓰는 중에는 지난번 진행을 줄이지 않는다
  c.run = rec
  try { await notionIdb(c.db, 'run', 'put', c.scope, rec) } catch { /* 무시 */ }
}
const notionRootKey = (r) => r.kind + ':' + (r.nid || r.ds)
/** 가져오기를 시작하지 않고 그만뒀다: 중단한 가져오기가 없으면 찾는 동안 쌓은 것(블록 위치 확인)을 지운다 */
function notionCacheIdle(C) {
  const c = C.cache
  C.cache = null
  if (c) (c.run ? Promise.resolve() : notionCacheDrop(c)).catch(() => {}).finally(() => c.db.close())
}
/** 목록 응답을 끝까지(next_cursor) 모은다. GET은 주소에, POST는 본문에 커서를 싣는다 */
async function notionAll(C, method, path, body, onPage) {
  const out = []
  let cursor = null
  do {
    const r = method === 'GET'
      ? await notionReq(C, 'GET', path + (path.includes('?') ? '&' : '?') + 'page_size=100' + (cursor ? '&start_cursor=' + encodeURIComponent(cursor) : ''))
      : await notionReq(C, 'POST', path, { ...body, page_size: 100, ...(cursor ? { start_cursor: cursor } : null) })
    if (Array.isArray(r.results)) out.push(...r.results)
    if (onPage) await onPage(out.length)
    cursor = r.has_more && typeof r.next_cursor === 'string' && r.next_cursor ? r.next_cursor : null
  } while (cursor)
  return out
}

// ---- 값 도우미 ----
/** 노션 id(하이픈 있든 없든) → 하이픈 없는 소문자 32자. 아니면 '' */
const notionId = (s) => { const x = str(s).replace(/-/g, '').toLowerCase(); return /^[0-9a-f]{32}$/.test(x) ? x : '' }
const notionUrl = (nid) => 'https://www.notion.so/' + nid
const notionPlain = (arr) => (Array.isArray(arr) ? arr.map((r) => str(isObj(r) ? r.plain_text : '')).join('') : '')
const notionLive = (o) => isObj(o) && !o.in_trash && !o.archived
/** 페이지 · 데이터베이스 · 데이터 소스의 제목(서식 있는 글 배열) */
function notionTitleArr(o) {
  if (!isObj(o)) return []
  if (Array.isArray(o.title)) return o.title
  for (const v of Object.values(isObj(o.properties) ? o.properties : {})) if (isObj(v) && v.type === 'title') return Array.isArray(v.title) ? v.title : []
  return []
}
/** 페이지 · 데이터베이스 · 데이터 소스의 제목 */
function notionTitleOf(o) { return notionPlain(notionTitleArr(o)) }
/** 'red' · 'red_background' → 블록 · 글자 색 이름('red' · 'red_bg'). 'default'는 null */
const notionColor = (c) => { c = str(c); return !c || c === 'default' ? null : validColor(c.replace(/_background$/, '_bg')) }
const notionOptColor = (c) => (COLOR_NAMES.includes(c) ? c : 'default')
const notionDate = (s) => (/^\d{4}-\d{2}-\d{2}/.test(str(s)) ? normDatePart(s) : '') // 시차가 붙은 시각은 이 컴퓨터의 시각으로
function notionDateVal(d) { if (!isObj(d)) return ''; const a = notionDate(d.start), b = notionDate(d.end); return a ? (b ? `${a}/${b}` : a) : '' }
const notionChip = (iso) => `<time data-date="${iso}">${escapeHtml(fmtDate(iso))}</time>`
const notionUserName = (u) => str(isObj(u) ? u.name : '').trim()
/** 사용자 객체(id만 있는 부분 객체일 수도 있다)를 C.users에 기억한다 → 노션 사용자 id(하이픈 없음). 아니면 ''.
 *  name: 객체에 이름이 없을 때 쓸 이름. ref: 가져오는 내용이 가리키는 사람(얼굴을 내려받는다) */
function notionUser(C, u, name = '', ref = true) {
  const nid = notionId(isObj(u) ? u.id : '')
  if (!nid) return ''
  const had = C.users.get(nid) || {}, nm = notionUserName(u) || str(name).trim()
  C.users.set(nid, { name: had.name || nm, avatar: had.avatar || httpUrl(isObj(u) ? str(u.avatar_url) : ''),
    email: had.email || (isObj(u) && isObj(u.person) ? str(u.person.email) : '') })
  if (ref) C.seen.add(nid)
  return nid
}
function notionLang(l) {
  l = str(l).toLowerCase().trim()
  if (l in LANG_ALIAS) return LANG_ALIAS[l]
  return l === 'shell' ? 'bash' : l
}
/** 노션 페이지를 가리키는 주소면 그 id(https://www.notion.so/이름-id · /id · app.notion.com/p/id) */
function notionLinkId(href) {
  let u
  try { u = new URL(href, 'https://www.notion.so') } catch { return '' }
  if (!/(^|\.)notion\.(so|site|com)$/i.test(u.hostname)) return ''
  const m = u.pathname.match(/([0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i)
  return m ? notionId(m[1]) : ''
}
function notionLink(href, inner) {
  const nid = notionLinkId(href)
  if (nid) return `<a data-notion="${nid}">${inner}</a>` // 넣을 때 페이지 멘션(함께 가져온 페이지) 또는 노션 주소로
  if (href.startsWith('#')) return inner // 노션 페이지 안의 블록 앵커: offidia에서는 #p/… 경로와 겹치므로 글자만
  const safe = safeHref(href.startsWith('/') ? 'https://www.notion.so' + href : href)
  return safe ? `<a href="${escapeHtml(safe)}">${inner}</a>` : inner
}
function notionMention(r) {
  const m = isObj(r.mention) ? r.mention : {}, v = isObj(m[m.type]) ? m[m.type] : {}, txt = escapeHtml(str(r.plain_text))
  switch (m.type) {
    case 'page': case 'database': { const nid = notionId(v.id); return nid ? `<a data-notion="${nid}">${txt || tt('제목 없음')}</a>` : txt }
    case 'date': { const a = notionDate(v.start), b = notionDate(v.end); return a ? notionChip(a) + (b ? ' → ' + notionChip(b) : '') : txt }
    case 'link_preview': case 'link_mention': { const url = httpUrl(v.url || v.href || r.href); return url ? `<a href="${escapeHtml(url)}">${txt || escapeHtml(url)}</a>` : txt }
    case 'user': { const nid = notionId(v.id); return nid ? `<span data-nuser="${nid}">${txt}</span>` : txt } // 넣을 때 구성원 멘션으로(글자는 "@이름" — 권한이 없으면 "@Anonymous")
    default: return txt // 템플릿 멘션 · 사용자 지정 이모지(:이름:)
  }
}
/** 서식 있는 글 배열 → 인라인 HTML(정화는 넣을 때 normalizeBlock이 한다) */
function notionRich(arr) {
  let s = ''
  for (const r of Array.isArray(arr) ? arr : []) {
    if (!isObj(r)) continue
    const a = isObj(r.annotations) ? r.annotations : {}
    let inner = ''
    if (r.type === 'equation') { const tex = str(isObj(r.equation) ? r.equation.expression : '').trim(); if (tex) inner = `<span data-tex="${escapeHtml(tex)}">${escapeHtml(tex)}</span>` }
    else if (r.type === 'mention') inner = notionMention(r)
    else inner = escapeHtml(str(isObj(r.text) ? r.text.content : r.plain_text)).replace(/\n/g, '<br>')
    if (!inner) continue
    if (r.type !== 'equation') {
      if (a.code) inner = `<code>${inner}</code>`
      if (a.strikethrough) inner = `<s>${inner}</s>`
      if (a.underline) inner = `<u>${inner}</u>`
      if (a.italic) inner = `<i>${inner}</i>`
      if (a.bold) inner = `<b>${inner}</b>`
    }
    const col = notionColor(a.color)
    if (col) inner = `<span data-color="${col}">${inner}</span>`
    const href = r.type === 'text' && isObj(r.text) && isObj(r.text.link) ? str(r.text.link.url) : ''
    if (href) inner = notionLink(href, inner)
    s += inner
  }
  return s
}
/** 속성 값 하나 → 글자(관계형의 대상 DB가 없을 때 · 롤업 값 · 모르는 유형) */
function notionPropText(C, v) {
  if (!isObj(v)) return ''
  const x = v[v.type]
  switch (v.type) {
    case 'title': case 'rich_text': return notionPlain(x)
    case 'number': return typeof x === 'number' ? String(x) : ''
    case 'select': case 'status': return isObj(x) ? str(x.name) : ''
    case 'multi_select': return (Array.isArray(x) ? x : []).map((o) => str(o && o.name)).filter(Boolean).join(', ')
    case 'date': { const d = notionDateVal(x); return d ? fmtDateRange(d) : '' }
    case 'checkbox': return x ? '✓' : ''
    case 'url': case 'email': case 'phone_number': case 'created_time': case 'last_edited_time': return str(x)
    case 'people': return (Array.isArray(x) ? x : []).map(notionUserName).filter(Boolean).join(', ')
    case 'created_by': case 'last_edited_by': return notionUserName(x)
    case 'files': return (Array.isArray(x) ? x : []).map((f) => str(f && f.name)).filter(Boolean).join(', ')
    case 'formula': { const f = notionFormulaVal(x); return f === true ? '✓' : f === false || f === undefined ? '' : String(f) }
    case 'relation': return (Array.isArray(x) ? x : []).map((r) => notionTitleById(C, notionId(r && r.id))).filter(Boolean).join(', ')
    case 'rollup': { const r = notionRollupVal(C, x); return r === undefined ? '' : String(r) }
    case 'unique_id': return isObj(x) && Number.isInteger(x.number) ? (x.prefix ? x.prefix + '-' : '') + x.number : ''
    case 'verification': return isObj(x) ? ({ verified: tt('확인됨', null, 'verification'), expired: tt('만료됨', null, 'verification'), unverified: '' })[x.state] ?? str(x.state) : ''
    case 'place': return isObj(x) ? str(x.name) || str(x.address) : ''
    default: return ''
  }
}
// 수식이 날짜를 글자로 돌려줄 때(관계형 너머의 날짜 등) 노션이 쓰는 모양: '@September 18, 2026' · '@September 18, 2026 3:00 PM'
const NOTION_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const NOTION_TEXT_DATE = new RegExp(`^@?(${NOTION_MONTHS.join('|')}) (\\d{1,2}), (\\d{4})(?: (\\d{1,2}):(\\d{2}) ?(AM|PM))?$`)
function notionTextDate(s) {
  const m = NOTION_TEXT_DATE.exec(str(s).trim())
  if (!m) return ''
  let out = m[3] + '-' + pad2(NOTION_MONTHS.indexOf(m[1]) + 1) + '-' + pad2(+m[2])
  if (m[4]) out += 'T' + pad2((+m[4] % 12) + (m[6] === 'PM' ? 12 : 0)) + ':' + m[5]
  return out
}
function notionFormulaVal(f) {
  if (!isObj(f)) return undefined
  if (f.type === 'number') return typeof f.number === 'number' && Number.isFinite(f.number) ? f.number : undefined
  if (f.type === 'boolean') return f.boolean === true
  if (f.type === 'date') return notionDateVal(f.date) || undefined
  return str(f.string) || undefined
}
function notionRollupVal(C, r) {
  if (!isObj(r)) return undefined
  if (r.type === 'number') return typeof r.number === 'number' && Number.isFinite(r.number) ? r.number : undefined
  if (r.type === 'date') return notionDateVal(r.date) || undefined
  if (r.type === 'array') return (Array.isArray(r.array) ? r.array : []).map((v) => notionPropText(C, v)).filter(Boolean).join(', ') || undefined
  return undefined
}
/** 함께 읽은 페이지 · 검색에서 본 페이지의 제목 */
function notionTitleById(C, nid) {
  const nd = C.nodes.get(nid)
  if (nd) return nd.title || tt('제목 없음')
  const k = C.known.get(nid)
  return k ? notionTitleOf(k) || tt('제목 없음') : ''
}

// ---- 파일 ----
/** 노션에 올린 파일 하나를 내려받아 자산으로(같은 파일은 한 번만). 실패하면 건너뛴 항목에 적고 '' */
/** quiet: 못 받아도 건너뛴 항목에 적지 않고 파일로 세지 않는다(구성원 얼굴) */
async function notionFetchAsset(C, url, kind, label, quiet = false) {
  if (!/^https:\/\//i.test(url)) return ''
  const key0 = url.split('?')[0]
  if (!C.files.has(key0)) C.files.set(key0, notionFetchAsset1(C, url, key0, kind, label, quiet)) // 받는 중인 것도 함께 기다린다
  return C.files.get(key0)
}
/** 노션 파일 주소가 만료되는 시각(ms): S3 서명(X-Amz-Date + X-Amz-Expires). 서명이 없으면(만료되지 않는 주소) Infinity */
function notionDue(url) {
  const q = new URLSearchParams(String(url).split('?')[1] || ''), d = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(q.get('X-Amz-Date') || ''), sec = Number(q.get('X-Amz-Expires'))
  if (!d || !(sec > 0)) return /[?&]X-Amz-/i.test(url) ? Date.now() + 3600e3 : Infinity
  return Date.UTC(+d[1], d[2] - 1, +d[3], +d[4], +d[5], +d[6]) + sec * 1000
}
/** 차례(semaphore): t = { n: 쓰는 수, q: 기다리는 것 }. 차례가 오면 fn. 끝난 것이 다음에게 자리를 넘겨준다. w: 기다리는 동안 q에 둘 것(맨 앞을 볼 때) */
async function notionTurn(C, t, max, fn, w = {}) {
  if (t.n >= max) await new Promise((r) => { w.go = r; t.q.push(w) })
  else t.n++
  try { return await fn() } finally {
    const next = t.q.shift()
    if (next) next.go(); else t.n--
    notionWake(C)
  }
}
/** 블록 읽기가 기다려야 하는가: 받을 차례를 기다리는 파일이 많거나, 맨 앞 파일의 주소가 곧 만료된다 */
const notionFull = (C) => C.dl.q.length >= NOTION_PACE.fileQueue || (C.dl.q.length > 0 && C.dl.q[0].due - Date.now() < NOTION_PACE.fileSlack)
/** 기다리던 것을 깨운다: 블록 읽기(C.room — notionFileLater) · 굽기를 기다리는 크기가 줄기를 기다리던 받기(C.bakeWait) */
function notionWake(C) {
  while (C.room.length && !notionFull(C)) C.room.shift()()
  while (C.bakeWait.length && C.bakeBytes <= NOTION_PACE.bakeHold) C.bakeWait.shift()()
}
/** 깰 때까지 기다린다(list에 깨울 함수를 둔다). 타이머로 다시 보지 않고 파일이 끝날 때 깨운다: 숨은 탭에서 연달아 건 타이머는
 *  Chrome이 1분에 한 번으로 늦춰서(intensive throttling), 오래 걸리는 가져오기를 다른 탭에 두면 블록 읽기가 거의 멈춘다 */
function notionPark(C, list) {
  return new Promise((res, rej) => {
    if (C.signal.aborted) { rej(notionAbort()); return }
    const on = () => rej(notionAbort())
    C.signal.addEventListener('abort', on, { once: true })
    list.push(() => { C.signal.removeEventListener('abort', on); res() })
  })
}
// 블록을 읽다 만난 파일(그림 · 첨부 · 아이콘 · 커버 · 파일 속성)은 뒤에서 받는다: 파일 받기 · 그림 굽기는 노션 요청 한도와 상관없으니,
// 그동안 블록 읽기를 멈추지 않는다. 그 자리에는 자리 표시(NOTION_LATER + 주소)를 두고, 다 읽은 뒤 notionSettle이 결과로 바꾼다.
const NOTION_LATER = '\u0001nf:'
/** 파일 하나를 뒤에서 받게 맡긴다 → 자리 표시(주소가 아니면 ''). 받을 차례를 기다리는 파일이 많으면 줄어들 때까지 기다린다 */
async function notionFileLater(C, url, kind, label) {
  if (!/^https:\/\//i.test(url)) return ''
  const tok = NOTION_LATER + url.split('?')[0]
  if (C.later.has(tok)) return tok
  while (notionFull(C)) await notionPark(C, C.room)
  const p = notionFetchAsset(C, url, kind, label).then((v) => { C.got.set(tok, v); return v })
  p.catch((e) => { if (e && e.name !== 'AbortError' && !C.fileErr) { C.fileErr = e; C.ctl.abort() } }) // 담을 곳이 없다(NotionTooBig) 등: 읽기도 멈춘다
  C.later.set(tok, p)
  return tok
}
/** 자리 표시면 지금까지 받은 결과(아직이면 ''), 아니면 그대로 */
const notionNow = (C, s) => (typeof s === 'string' && s.startsWith(NOTION_LATER) ? C.got.get(s) || '' : s)
/** 다 읽은 뒤: 뒤에서 받던 파일을 모두 기다려 자리 표시를 결과로 바꾼다. 못 받은 그림 · 첨부 블록과 파일 속성 값은 뺀다(건너뛴 항목에 적혀 있다) */
async function notionSettle(C) {
  if (C.later.size) {
    C.settling = true
    let end = false
    const all = Promise.all(C.later.values()).finally(() => { end = true })
    all.catch(() => {})
    while (!end) {
      await C.prog.set(tt('파일을 받는 중… {n} / {total}', { n: C.got.size.toLocaleString(UI_LOCALE), total: C.later.size.toLocaleString(UI_LOCALE) }),
        0.95 + 0.02 * (C.got.size / C.later.size), C.frameNote) // 보조 줄: 굽는 중인 움직이는 그림
      await Promise.race([all, notionSleep(500, C.signal)]).catch(() => {})
      if (C.signal.aborted) break
    }
    C.settling = false
    if (C.fileErr) throw C.fileErr
    await all
  }
  for (const nd of C.order) {
    if (nd.icon) nd.icon = notionNow(C, nd.icon)
    if (nd.cover) nd.cover = notionNow(C, nd.cover)
    if (nd.blocks && nd.blocks.length) {
      const gone = new Set()
      const settle = (list) => list.filter((b) => {
        if (b.type === 'callout' && b.icon) b.icon = notionNow(C, b.icon) || '💡'
        if (typeof b.src === 'string' && b.src.startsWith(NOTION_LATER)) { b.src = notionNow(C, b.src); if (!b.src) { gone.add(b.id); return false } }
        if (b.type === 'button' && Array.isArray(b.actions)) for (const a of b.actions) if (Array.isArray(a.blocks)) a.blocks = settle(a.blocks) // 템플릿 버튼 안의 그림 · 파일
        return true
      })
      nd.blocks = settle(nd.blocks)
      if (gone.size && nd.cms) for (const t of nd.cms) if (gone.has(t.block)) t.block = '' // 그 블록의 댓글은 페이지 댓글로
    }
    if (nd.files) for (const k of Object.keys(nd.files)) nd.files[k] = nd.files[k].map((f) => ({ ...f, src: notionNow(C, f.src) })).filter((f) => f.src)
  }
}
async function notionFetchAsset1(C, url, key0, kind, label, quiet) {
  const c = C.cache, fk = c ? c.scope + '\u001f' + key0 : '', lv = IMPORT_WEBP[C.o.img] ? C.o.img : ''
  if (c && c.files.has(key0)) {
    let hit = null
    try { hit = await notionIdb(c.db, 'file', 'get', fk) } catch { /* 새로 받는다 */ }
    if (isObj(hit) && hit.msg) { if (!quiet) C.skipped.push(hit.msg); return '' }
    if (isObj(hit) && hit.key && validAssetData(hit.data)) {
      let { key, data } = hit
      // 줄이기 전에 받아 둔 그림인데 이번에는 줄이기를 골랐다: 지금 줄이고, 쌓아 둔 것도 바꿔 둔다(다음에 다시 줄이지 않게. lv = 줄인 수준)
      let stored = true // IndexedDB의 것이 지금 데이터와 같은가(같으면 메모리에서 내려놓고 넣을 때 다시 읽는다)
      if (kind === 'image' && lv && !hit.lv) {
        const sm = await notionTurn(C, C.bk, NOTION_PACE.bake, () => notionShrink(C, data, label))
        if (sm) { data = sm; key = 'img-' + cyrb53(data).toString(36) }
        stored = await notionIdb(c.db, 'file', 'put', fk, { key, data, lv }).then(() => true, () => !sm) // 못 썼으면 다음에 다시 줄인다
      }
      notionAsset(C, key, data, stored ? fk : '')
      if (!quiet) C.stats.files++
      C.replayed++
      return 'asset:' + key
    }
  }
  const keep = (rec) => (c ? notionIdb(c.db, 'file', 'put', fk, rec).then(() => { c.files.add(key0); return true }, () => false) : Promise.resolve(false))
  const failed = () => { if (C.signal.aborted) throw notionAbort(); if (!quiet) C.skipped.push(tt('{label} — 노션에 올린 파일을 내려받지 못했습니다', { label })); return '' }
  // 1) 받기(NOTION_PACE.files개씩): 주소가 만료되기 전에. 굽기를 기다리는 것이 너무 많으면 잠깐 기다린다
  let blob = null, msg = ''
  try {
    blob = await notionTurn(C, C.dl, NOTION_PACE.files, async () => {
      while (C.bakeBytes > NOTION_PACE.bakeHold) await notionPark(C, C.bakeWait)
      const ctl = new AbortController(), stop = () => ctl.abort(), timer = setTimeout(stop, NOTION_PACE.fileTimeout)
      C.signal.addEventListener('abort', stop, { once: true })
      try {
        const res = await fetch(url, { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
        if (!res.ok) throw new Error('HTTP ' + res.status)
        const len = Number(res.headers.get('Content-Length'))
        const b = len > NOTION_FILE_MAX ? null : await res.blob()
        C.live = true
        if (!b || b.size > NOTION_FILE_MAX) { msg = tt('{label} — {size}로 커서 담지 않았습니다({max}까지)', { label, size: fmtBytes(b ? b.size : len), max: fmtBytes(NOTION_FILE_MAX) }); return null }
        return b
      } finally {
        clearTimeout(timer); C.signal.removeEventListener('abort', stop)
        // 읽지 않은 본문(커서 건너뛴 파일 · 실패한 응답)을 끊는다: 그대로 두면 연결을 붙잡아, 브라우저가 한 서버에 여는 연결(6개)이 다 차면
        // 그 뒤의 파일 받기는 모두 줄만 서다가 시간 제한으로 실패한다. 다 읽은 뒤에 끊는 것은 아무 일도 하지 않는다
        ctl.abort()
      }
    }, { due: notionDue(url) })
  } catch { return failed() }
  if (msg) { if (!quiet) C.skipped.push(msg); keep({ msg }); return '' }
  // 2) 굽기(NOTION_PACE.bake개씩): 그림은 고른 수준으로 WebP로 다시 굽는다. 줄이지 않는 것(작은 그림 · 움직이는 PNG · '줄이지 않기')은 원본 그대로
  const type = IMG_EXT[extOf(nameOfUrl(url))]
  if (kind === 'image' && !/^image\//.test(blob.type) && type) blob = new Blob([blob], { type }) // 형식을 밝히지 않은 그림
  const size = blob.size
  C.bakeBytes += size
  let got = null
  try {
    got = await notionTurn(C, C.bk, NOTION_PACE.bake, async () => {
      const sm = kind === 'image' ? await notionShrink(C, blob, label) : ''
      const data = sm || await readAsDataURL(blob)
      if (!validAssetData(data) || (kind === 'image' && !/^data:image\//i.test(data))) throw new Error('형식') // i18n-ignore — 바로 아래 catch가 삼켜 화면에 나오지 않는다
      const key = (kind === 'image' ? 'img-' : 'file-') + cyrb53(data).toString(36)
      const stored = await keep({ key, data, ...(kind === 'image' && lv ? { lv } : null) })
      return [key, data, stored ? fk : '']
    })
  } catch { return failed() } finally { C.bakeBytes -= size; blob = null; notionWake(C) }
  notionAsset(C, got[0], got[1], got[2]) // 쌓아 둘 곳이 없으면 크기를 넘을 때 여기서 멈춘다
  if (!quiet) C.stats.files++
  return 'asset:' + got[0]
}
/** 자산 하나를 담는다(같은 키는 한 번). fk: 이 데이터가 IndexedDB(이어서 가져오기 저장소)에 그대로 있는 열쇠.
 *  큰 파일(NOTION_MEM_MIN 이상)은 메모리에 들고 있지 않는다: 노션 작업 공간의 파일은 수 GB까지 되어 탭의 메모리(약 3.5GB)를 넘기고 조용히 멈춘다.
 *  크기(C.alen)만 적어 두었다가 넣을 때 IndexedDB에서 읽는다(notionLoad). 작은 것은 미리 보기에 보이도록 메모리에 둔다.
 *  쌓아 둘 곳이 없으면(IndexedDB를 못 씀) 다 메모리에 들고 있어야 하므로, 문서 하나의 상한(C.budget)에서 멈춘다(NotionTooBig) */
function notionAsset(C, key, data, fk) {
  if (C.alen.has(key)) return
  if (!fk && C.size + data.length > C.budget) { const e = new Error('NotionTooBig'); e.name = 'NotionTooBig'; throw e }
  C.alen.set(key, data.length)
  C.size += data.length
  if (fk && data.length >= NOTION_MEM_MIN) C.afk.set(key, fk)
  else C.assets[key] = data
}
/** 넣을 자산(keys)을 모은다: 메모리의 것, IndexedDB에 내려놓은 것 → { 키: 데이터 } */
async function notionLoad(C, keys) {
  const out = {}
  for (const k of keys) {
    if (Object.hasOwn(C.assets, k)) { out[k] = C.assets[k]; continue }
    const fk = C.afk.get(k)
    const rec = fk && C.cache ? await notionIdb(C.cache.db, 'file', 'get', fk).catch(() => null) : null
    if (isObj(rec) && validAssetData(str(rec.data))) out[k] = rec.data
  }
  return out
}
/** 그림을 고른 수준(C.o.img)으로 줄인다(import-image.js) → data URL | ''(그대로 둔다). src: Blob 또는 data URL.
 *  움직이는 그림은 오래 걸릴 수 있어(장면이 수천 개) 장면을 구울 때마다 진행 창에 알린다 */
async function notionShrink(C, src, label) {
  if (!IMPORT_WEBP[C.o.img]) return ''
  try {
    const blob = typeof src === 'string' ? await (await fetch(src)).blob() : src
    if (!(await importCanWebp())) { // WebP로 굽지 못하는 브라우저(Safari): 예전처럼 큰 사진의 크기만 줄인다. 움직이는 그림은 한 장이 되므로 그대로
      if (await importAnimated(blob)) return ''
      const raw = typeof src === 'string' ? src : await readAsDataURL(blob), out = await shrink(raw, blob.type).catch(() => raw)
      return out !== raw && out.length < raw.length ? out : ''
    }
    const onFrame = (i, n) => { if (n >= 30 && (i % 15 === 0 || i === n)) C.frameNote = i === n ? '' : tt('{label} — 움직이는 그림을 WebP로 바꾸는 중 {i} / {n}', { label, i, n }) } // notionSettle이 보인다
    const out = await importImageBlob(blob, C.o.img, { signal: C.signal, onFrame })
    return out ? await readAsDataURL(out) : ''
  } catch {
    if (C.signal.aborted) throw notionAbort()
    return ''
  }
}
/** 파일 객체({ type: 'file' | 'external' | 'file_upload', … }) → src. 노션에 올린 것은 자산, 바깥 주소는 그대로 */
async function notionFileSrc(C, f, kind, label) {
  if (!isObj(f)) return ''
  if (f.type === 'external') return httpUrl(isObj(f.external) ? f.external.url : '')
  if (f.type === 'file') return notionFileLater(C, str(isObj(f.file) ? f.file.url : ''), kind, label) // 자리 표시(notionSettle)
  return ''
}
// 노션 기본 아이콘(노션 아이콘 고르기의 "아이콘" 탭)은 그림 파일이 아니라 이름 · 색이다({type:'icon', icon:{name, color}}, 예전에는
// https://www.notion.so/icons/이름_색.svg 주소). 그림은 노션의 것이라 담지 않고 offidia 선 아이콘(Lucide) 중 가장 가까운 것으로 바꾼다:
// 아래 표(뜻은 같은데 이름이 다른 것) → 같은 이름 · 예전 이름 → 이름 낱말로 검색(pageIconFor). 색은 같은 이름의 글자 색으로
// (노션 gray는 기본 색, lightgray는 회색).
// 표는 노션 아이콘 그림과 나란히 놓고 맞춰 본 것이다(노션은 이름 목록을 내놓지 않는다). 노션 이름이 다른 것을 뜻하는 것도 있다:
// check는 수표, mobile은 아기 침대 위 모빌, token은 동그라미 속 별.
const NOTION_ICON_MAP = {
  document: 'file-text', drafts: 'file-pen-line', compose: 'square-pen', chat: 'message-circle', comment: 'message-circle-plus',
  conversation: 'messages-square', thought: 'message-circle-more', people: 'users', graduate: 'graduation-cap', sync: 'refresh-cw',
  warning: 'triangle-alert', alert: 'circle-alert', 'exclamation-mark': 'circle-alert', fire: 'flame', attachment: 'paperclip', music: 'eighth-notes',
  mobile: 'baby', check: 'banknote', checkmark: 'circle-check', 'checkmark-square': 'square-check', token: 'circle-star', library: 'landmark',
  notification: 'bell-dot', tree: 'tree-deciduous', airplane: 'plane', train: 'train-front', close: 'x', add: 'circle-plus',
  translate: 'languages', flash: 'zap', emoji: 'face-slightly-smiling', robot: 'bot', location: 'navigation', gear: 'settings', redirect: 'arrow-big-right',
  'arrow-right': 'circle-arrow-right', 'arrow-left': 'circle-arrow-left', grid: 'layout-grid', timeline: 'chart-gantt', movie: 'clapperboard',
  'video-camera': 'video', 'playback-play': 'play', 'photo-landscape': 'image', delete: 'trash-2', 'question-mark': 'circle-help',
  'help-alternate': 'circle-help', 'star-of-life': 'asterisk', 'user-circle': 'circle-user', profile: 'circle-user-round', shop: 'store',
  bag: 'shopping-bag', print: 'printer', computer: 'monitor', cursor: 'mouse-pointer-2', verified: 'badge-check', 'book-closed': 'book',
  column: 'columns-2', row: 'rows-2', 'calendar-month': 'calendar-days', 'clock-alternate': 'clock', 'first-aid': 'briefcase-medical',
  'heart-outline': 'heart', 'bookmark-outline': 'bookmark', bullseye: 'target',
}
const NOTION_ICON_COLOR = { gray: '', lightgray: 'gray' } // 나머지(brown … red)는 같은 이름
const NOTION_ICON_URL = /^https:\/\/(?:www\.)?notion\.so\/icons\/([a-z0-9_-]+?)_(gray|lightgray|brown|yellow|orange|green|blue|purple|pink|red)\.svg(?:[?#].*)?$/i
/** 노션 기본 아이콘 이름 · 색 → 'icon:이름:색'(비슷한 것이 없으면 ''과 건너뛴 항목) */
async function notionNativeIcon(C, name, color, label) {
  await loadPageIcons()
  const key = str(name).toLowerCase().trim().replace(/[\s_]+/g, '-')
  const hit = (Object.hasOwn(NOTION_ICON_MAP, key) && pageIconName(NOTION_ICON_MAP[key])) || pageIconFor(key)
  if (!hit) { C.skipped.push(tt('{label}의 아이콘 — 노션 아이콘 “{name}”과 비슷한 아이콘을 찾지 못했습니다', { label, name: str(name) })); return '' }
  C.stats.icons++
  const c = str(color).toLowerCase()
  return pageIconValue(hit, Object.hasOwn(NOTION_ICON_COLOR, c) ? NOTION_ICON_COLOR[c] : c)
}
async function notionIcon(C, ic, label) {
  if (!isObj(ic)) return ''
  if (ic.type === 'emoji') return str(ic.emoji)
  if (ic.type === 'icon') return isObj(ic.icon) ? notionNativeIcon(C, ic.icon.name, ic.icon.color, label) : ''
  const nat = ic.type === 'external' && NOTION_ICON_URL.exec(str(isObj(ic.external) ? ic.external.url : ''))
  if (nat) return notionNativeIcon(C, nat[1], nat[2], label)
  if (ic.type === 'custom_emoji') return notionFileLater(C, str(isObj(ic.custom_emoji) ? ic.custom_emoji.url : ''), 'image', tt('{label}의 아이콘', { label }))
  return notionFileSrc(C, ic, 'image', tt('{label}의 아이콘', { label }))
}
/** 아이콘 · 커버 · 만든/고친 시각 · 만든/고친 사람 */
async function notionLook(C, nd, o) {
  const label = nd.title || tt('제목 없음')
  nd.icon = await notionIcon(C, o.icon, label)
  if (isObj(o.cover)) nd.cover = await notionFileSrc(C, o.cover, 'image', tt('{label}의 커버', { label }))
  if (str(o.created_time)) nd.created = o.created_time
  if (str(o.last_edited_time)) nd.updated = o.last_edited_time
  if (isObj(o.created_by)) nd.by = notionUser(C, o.created_by)
  if (isObj(o.last_edited_by)) nd.editor = notionUser(C, o.last_edited_by)
}

// ---- 읽기: 검색 → 맨 위 항목 ----
function notionCtx(token) {
  const ctl = new AbortController()
  return { token, ctl, signal: ctl.signal, calls: 0, waits: 0, salt: Math.random().toString(36).slice(2, 6), prog: null, o: { bodies: true, comments: true },
    users: new Map(), seen: new Set(), avatars: new Map(), noUsers: false, noComments: false, cmAttach: 0, // 구성원(노션 사용자 id → 이름 · 얼굴 · 이메일), 댓글
    known: new Map(), sources: new Map(), dbIds: new Set(), blockPage: new Map(), roots: [],
    nodes: new Map(), dbs: new Map(), order: [], assets: {}, alen: new Map(), afk: new Map(), files: new Map(), skipped: [], // 자산: notionAsset
    stats: { pages: 0, dbs: 0, rows: 0, files: 0, icons: 0, comments: 0 }, est: 1, n: 0, size: 0, budget: Infinity, // size: 담은 파일(data URL)의 글자 수
    up: new Map(), dsDb: new Map(), // 검색으로 안 부모(항목 → 부모 페이지 · 데이터 소스), 데이터 소스 → 데이터베이스: 남은 양 어림에 쓴다
    pre: new Map(), preQ: [], preN: 0, preHeld: 0, keyOf: new Map(), rootN: 0, reqPre: new Map(), // 미리 읽기(notionPump)
    later: new Map(), got: new Map(), dl: { n: 0, q: [] }, bk: { n: 0, q: [] }, bakeBytes: 0, bakeWait: [], room: [], fileErr: null, settling: false, frameNote: '', // 뒤에서 받는 파일(notionFileLater)
    cache: null, replayed: 0, live: false, lastTick: 0, // 이어서 가져오기, 남은 시간 재기:
    estK: { page: 1, row: 0 }, nK: { page: 0, row: 0 }, rate: { page: [0, 0], row: [0, 0] }, lastKind: 'page', eta: { end: 0, at: 0, shown: 0, text: '' } }
}
/** 통합이 볼 수 있는 페이지 · 데이터 소스를 모두 찾고, 그중 부모가 보이지 않는 것을 맨 위 항목(C.roots)으로 */
async function notionScan(C) {
  const all = await notionAll(C, 'POST', '/search', {}, (n) => C.prog.set(tt('노션에서 페이지를 찾는 중… {n}개', { n }), Math.min(0.8, 0.05 + n / 3000)))
  for (const o of all) {
    if (!notionLive(o)) continue
    const nid = notionId(o.id)
    if (!nid) continue
    if (o.object === 'page') C.known.set(nid, o)
    else if (o.object === 'data_source') { C.sources.set(nid, o); const db = notionId(isObj(o.parent) ? o.parent.database_id : ''); if (db) C.dbIds.add(db) }
  }
  const seen = (nid) => !!nid && (C.known.has(nid) || C.sources.has(nid) || C.dbIds.has(nid))
  // 다단 · 토글 안의 하위 페이지는 부모가 블록이다: 블록을 거슬러 올라가 그 블록이 든 페이지를 찾는다
  const pageOfBlock = async (bid, depth = 0) => {
    if (!bid || depth > 12) return ''
    if (C.blockPage.has(bid)) return C.blockPage.get(bid)
    let out = ''
    try { const b = await notionReq(C, 'GET', '/blocks/' + bid); out = await parentOf(b.parent, depth + 1) } catch (e) { if (!notionSkippable(e)) throw e }
    C.blockPage.set(bid, out)
    return out
  }
  const parentOf = async (par, depth = 0) => {
    if (!isObj(par)) return ''
    if (par.type === 'page_id') return notionId(par.page_id)
    if (par.type === 'data_source_id') return notionId(par.data_source_id)
    if (par.type === 'database_id') return notionId(par.database_id)
    if (par.type === 'block_id') { await C.prog.set(tt('페이지 위치를 확인하는 중…'), 0.85); return pageOfBlock(notionId(par.block_id), depth) }
    return ''
  }
  const roots = []
  for (const [nid, p] of C.known) {
    const par = await parentOf(p.parent)
    if (par) C.up.set(nid, par)
    if (seen(par)) continue
    roots.push({ kind: 'page', nid, title: notionTitleOf(p), icon: isObj(p.icon) && p.icon.type === 'emoji' ? str(p.icon.emoji) : '', obj: p })
  }
  const dbDone = new Set()
  for (const [nid, s] of C.sources) {
    const db = notionId(isObj(s.parent) ? s.parent.database_id : '')
    const par = await parentOf(s.database_parent)
    if (db) C.dsDb.set(nid, db)
    if (par) { C.up.set(nid, par); if (db) C.up.set(db, par) }
    if (db && dbDone.has(db)) continue
    if (db) dbDone.add(db)
    if (seen(par)) continue
    roots.push({ kind: 'db', nid: db, ds: nid, title: notionTitleOf(s), icon: isObj(s.icon) && s.icon.type === 'emoji' ? str(s.icon.emoji) : '' })
  }
  roots.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'ko', { numeric: true }))
  C.roots = roots
}

// ---- 읽기: 페이지 · 블록 · 데이터베이스 ----
/** 진행 표시. step: 읽은 항목 수(페이지 · 데이터 소스 · 행 하나가 1). 0이면 글만 바꾼다. kind: 'page'(데이터 소스 포함) | 'row' */
async function notionTick(C, what, step = 1, kind = 'page', head = '') { // head: 앞부분('… 읽는 중…') 대신 쓸 글
  if (step) {
    C.n += step
    C.nK[kind] += step
    const now = Date.now()
    // 남은 시간: 노션에 실제로 물은 구간(쌓아 둔 응답만 쓴 구간은 빼고)에서 앞 항목에 걸린 시간을 그 종류(페이지 · 행)의 누적에 더한다.
    // 본문이 긴 페이지와 행은 걸리는 시간이 열 배 넘게 달라, 종류를 나누지 않으면 지금 읽는 것에 따라 크게 흔들린다
    if (C.live && C.lastTick) { const r = C.rate[C.lastKind]; r[0] += now - C.lastTick; r[1]++ }
    C.live = false
    C.lastTick = now
    C.lastKind = kind
    if (C.pick && C.n % 50 === 0) notionRunSave(C, C.pick) // 창을 그냥 닫아도 어디까지 읽었는지 남게
  }
  const s = C.stats
  // 담은 파일의 크기: 이 문서에 더 넣을 수 있는 크기의 1/4을 넘으면 그것도 함께 보인다(넘으면 끝날 때 나눈다 — notionSplit)
  const files = !s.files ? '' : C.size > C.budget ? tt('파일 {files}개 · {size} — 이 문서보다 커서 넣을 때 나눠 저장합니다', { files: s.files, size: fmtBytes(C.size) })
    : C.size > C.budget / 4 ? tt('파일 {files}개 · {size} / {max}', { files: s.files, size: fmtBytes(C.size), max: fmtBytes(C.budget) })
      : tt('파일 {files}개 · {size}', { files: s.files, size: fmtBytes(C.size) })
  await C.prog.set((head || tt('{what} 읽는 중…', { what: what || tt('제목 없음') })) + ' · ' + tt('페이지 {pages} · 데이터베이스 {dbs} · 행 {rows}', { pages: s.pages, dbs: s.dbs, rows: s.rows }) + (files ? ' · ' + files : ''),
    Math.min(0.95, 0.03 + 0.92 * Math.min(1, C.n / C.est)), notionEta(C))
}
/** 진행 창의 보조 줄: '120 / 900개 · 남은 시간 약 6분 · 오후 3:42쯤 끝남'.
 *  남은 시간 = 남은 페이지 × 페이지 하나의 평균 + 남은 행 × 행 하나의 평균(처음부터 누적). 끝날 시각은 30초 시간 상수로 천천히 따라가고, 글은 3초마다만 바꾼다 */
function notionEta(C, now = Date.now()) {
  const num = (n) => n.toLocaleString(UI_LOCALE)
  const done = tt('{n} / {total}개', { n: num(C.n), total: num(Math.max(C.n, C.est)) })
  if (C.n >= C.est) return done + ' · ' + tt('거의 다 읽었습니다')
  const R = C.rate, cnt = R.page[1] + R.row[1]
  if (cnt < 8) return done + ' · ' + (C.replayed && !cnt ? tt('읽어 둔 응답 {n}개를 다시 쓰는 중(이어서 가져오기)', { n: num(C.replayed) }) : tt('남은 시간을 재는 중…'))
  const all = (R.page[0] + R.row[0]) / cnt, per = (k) => (R[k][1] >= 5 ? R[k][0] / R[k][1] : all)
  let left = Math.max(0, C.estK.page - C.nK.page) * per('page') + Math.max(0, C.estK.row - C.nK.row) * per('row')
  if (!left) left = (C.est - C.n) * all // 종류별 어림이 빗나갔을 때
  const e = C.eta, target = now + left
  e.end = e.at ? e.end + (target - e.end) * (1 - Math.exp(-Math.max(0, now - e.at) / 30000)) : target
  e.at = now
  if (!e.text || now - e.shown >= 3000) {
    e.shown = now
    e.text = tt('남은 시간 약 {left} · {at}쯤 끝남', { left: notionDur(e.end - now), at: new Date(e.end).toLocaleTimeString(UI_DATE_LOCALE, { hour: 'numeric', minute: '2-digit' }) })
  }
  return done + ' · ' + e.text
}
/** 남은 시간 글. 10분이 넘으면 5분, 1시간이 넘으면 10분 단위로 둥근다(자잘한 흔들림을 숨긴다) */
function notionDur(ms) {
  let m = Math.round(ms / 60000)
  if (m < 1) return tt('1분 안')
  m = m >= 60 ? Math.round(m / 10) * 10 : m >= 10 ? Math.round(m / 5) * 5 : m
  if (m < 60) return tt('{n}분', { n: m })
  return m % 60 ? tt('{h}시간 {m}분', { h: Math.floor(m / 60), m: m % 60 }) : tt('{h}시간', { h: m / 60 })
}
/** 고른 맨 위 항목 아래에 읽을 항목 수 { page(페이지 · 데이터 소스), row }. 검색 결과의 부모를 따라 센다. 행 본문 속 페이지는 본문을 읽을 때만 */
function notionEstimate(C, roots, bodies) {
  const want = new Set(roots.flatMap((r) => [r.nid, r.ds]).filter(Boolean)), memo = new Map()
  const where = (nid, depth = 0) => { // 0 밖 · 1 안 · 2 안이지만 행 본문 속
    if (want.has(nid) || want.has(C.dsDb.get(nid) || '')) return 1
    if (memo.has(nid)) return memo.get(nid)
    memo.set(nid, 0) // 순환 막기
    const up = C.up.get(nid)
    let w = up && depth < 80 ? where(up, depth + 1) : 0
    if (w === 1 && C.sources.has(C.up.get(up) || '')) w = 2 // 부모가 행
    memo.set(nid, w)
    return w
  }
  const out = { page: 0, row: 0 }
  for (const nid of [...C.known.keys(), ...C.sources.keys()]) {
    const w = where(nid)
    if (w === 1 || (w === 2 && bodies)) out[C.sources.has(C.up.get(nid) || '') ? 'row' : 'page']++ // 부모가 데이터 소스면 행
  }
  if (out.page + out.row < roots.length) out.page = roots.length - out.row
  return out
}
/** 일 여러 개를 n개씩 함께 한다(요청 간격은 notionReq가 맞춘다). 하나가 실패하면 나머지도 멈춘다 */
async function notionPool(C, items, n, fn) {
  let i = 0, bad = null
  const worker = async () => {
    while (!bad && i < items.length) {
      const x = items[i++]
      try { await fn(x) } catch (e) { if (!bad) { bad = e; if (e.name !== 'AbortError') C.ctl.abort() } throw e }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker))
}
function notionNode(C, kind, nid, parentNid, title) {
  const nd = { kind, nid, id: uid('p'), parentNid: parentNid || null, root: !parentNid, title: title || '', icon: '', blocks: [] }
  C.nodes.set(nid, nd)
  C.order.push(nd)
  return nd
}
/** 맨 위 항목으로 먼저 읽은 것을 나중에 다른 페이지 안에서 만났다: 그 페이지의 하위로 옮긴다 */
function notionAdopt(nd, parentNid) { if (nd.root && parentNid && parentNid !== nd.nid) { nd.root = false; nd.parentNid = parentNid } }
async function notionPage(C, nid, parentNid, title0 = '', obj = null) {
  nid = notionId(nid)
  if (!nid) return null
  const had = C.nodes.get(nid)
  if (had) { notionAdopt(had, parentNid); notionDrop(C, nid); return had }
  let p = isObj(obj) && obj.properties ? obj : C.known.get(nid)
  if (!p) {
    try { p = await notionReq(C, 'GET', '/pages/' + nid) } catch (e) { if (!notionSkippable(e)) throw e; notionDrop(C, nid); C.skipped.push(`${title0 || tt('페이지', null, 'kind')} — ${e.message}`); return null }
  }
  if (!notionLive(p)) { notionDrop(C, nid); return null }
  const nd = notionNode(C, 'page', nid, parentNid, notionTitleOf(p) || title0)
  nd.tarr = notionTitleArr(p) // 제목의 멘션 · 링크 · 서식(notionBuild가 titleHtml로)
  await notionTick(C, nd.title)
  await notionLook(C, nd, p)
  await notionBody(C, nd)
  await notionComments(C, nd)
  nd.done = true // 미리 보기: 다 읽었다
  C.stats.pages++
  return nd
}
/** 페이지(행)와 그 블록들의 댓글 → nd.cms: [{ block: offidia 블록 id | '', items: [{ text, created, by: 노션 사용자 id }] }].
 *  노션은 페이지 id로 물으면 페이지 댓글만 주므로 블록마다 한 번씩 묻는다. 통합에 댓글 읽기 권한이 없으면(403) 한 번 적고 그만 묻는다 */
async function notionComments(C, nd) {
  if (!C.o.comments || C.noComments) return
  const targets = [[nd.nid, ''], ...(nd.bmap || [])], disc = new Map(), lists = new Array(targets.length)
  if (targets.length > 1) await notionTick(C, tt('{title} — 댓글', { title: nd.title || tt('제목 없음') }), 0)
  await notionPool(C, targets.map((_, i) => i), NOTION_PACE.ahead, async (i) => {
    if (C.noComments) return
    try { lists[i] = await notionAll(C, 'GET', '/comments?block_id=' + targets[i][0]) } catch (e) {
      if (!notionSkippable(e)) throw e
      if (e.status === 403 && !C.noComments) { C.noComments = true; C.skipped.push(tt('댓글 — 통합에 댓글 읽기 권한이 없어 가져오지 않았습니다. 노션 통합 설정의 기능에서 “댓글 읽기”를 켜세요')) }
    }
  })
  if (C.noComments) return
  for (let i = 0; i < targets.length; i++) {
    const ob = targets[i][1], list = lists[i] || []
    for (const c of list) {
      if (!isObj(c) || c.object !== 'comment') continue
      const did = str(c.discussion_id) || str(c.id)
      if (!disc.has(did)) disc.set(did, { block: ob, items: [] })
      const att = Array.isArray(c.attachments) ? c.attachments.length : 0, text = notionPlain(c.rich_text).trim()
      C.cmAttach += att
      if (!text && !att) continue
      const by = notionUser(C, c.created_by, isObj(c.display_name) ? str(c.display_name.resolved_name) : '')
      disc.get(did).items.push({ text: text || tt('(첨부 파일)'), created: str(c.created_time), by })
    }
  }
  nd.cms = [...disc.values()].filter((t) => t.items.length).map((t) => ({ ...t, items: t.items.sort((a, b) => a.created.localeCompare(b.created)) }))
}
/** 작업 공간 구성원의 이름 · 얼굴(GET /users). 통합에 사용자 정보 권한이 없으면 403: 값에 딸려 오는 것만으로(대개 id뿐) */
async function notionUsers(C) {
  try { for (const u of await notionAll(C, 'GET', '/users')) notionUser(C, u, '', false) } catch (e) { if (!notionSkippable(e)) throw e; C.noUsers = true }
}
/** 가리킨 사용자의 얼굴을 내려받는다(안 되면 주소 그대로) */
async function notionAvatars(C) {
  for (const nd of C.order) for (const b of nd.blocks || []) for (const s of blockHtmls(b)) for (const m of s.matchAll(/data-nuser="([0-9a-f]{32})"/g)) C.seen.add(m[1])
  const list = [...C.seen].filter((nid) => (C.users.get(nid) || {}).avatar)
  await notionPool(C, list, NOTION_PACE.par, async (nid) => {
    const url = C.users.get(nid).avatar
    C.avatars.set(nid, (await notionFetchAsset(C, url, 'image', '', true)) || url)
  })
}
/** 페이지 · 행의 본문. 읽을 수 없으면(권한 · 지워짐) 거기까지 읽은 것만 두고 건너뛴 항목에 적는다 */
async function notionBody(C, nd) {
  try { await notionBlocks(C, nd.nid, 0, nd) } catch (e) { if (!notionSkippable(e)) throw e; C.skipped.push(tt('{title} — 본문을 다 읽지 못했습니다 ({error})', { title: nd.title || tt('제목 없음'), error: e.message })) }
}
async function notionBlocks(C, parentId, ind, nd) {
  const list = (await notionKids(C, parentId)).filter(notionLive)
  for (const b of list) await notionBlock(C, b, ind, nd)
}
// ---- 미리 읽기 ----
// 옮기는 쪽은 블록을 문서 순서(깊이 우선)대로 하나씩 읽는다. 그러면 응답이 오는 동안 차례가 비어 노션 한도를 다 쓰지 못한다.
// 그래서 목록을 받으면(옮기는 쪽이든 미리 읽기든) 그 안의 하위 목록(자식이 있는 블록 · 하위 페이지 · 행의 본문)을 차례에 올리고, 문서 순서가 이른 것부터
// NOTION_PACE.ahead개씩 앞서 요청한다. 문서 순서는 열쇠로 잰다: 목록의 열쇠 + '.' + 그 안의 자리(36진 4자리) — 글자 순서가 곧 깊이 우선 순서다.
// 옮기는 순서(C.order · 블록 순서)는 그대로다: 읽는 쪽은 notionKids로 가져갈 뿐이다. 받아 두고 아직 가져가지 않은 목록이 NOTION_PACE.held개면 쉰다(메모리).
// 요청 주소는 미리 읽지 않을 때와 같다(쌓아 둔 응답 — 이어서 가져오기 — 을 그대로 쓰게): 블록은 받은 id 그대로, 페이지 · 행의 본문은 하이픈 없는 id
const notionPos = (i) => i.toString(36).padStart(4, '0')
const notionNewKey = (C) => 'r' + notionPos(C.rootN++) // 맨 위 항목(그 뒤에 읽는 것일수록 뒤)
/** 블록 b를 옮길 때 읽을 하위 목록의 id. 없으면 '' */
function notionKidsOf(C, b) {
  const t = str(b.type)
  if (t === 'child_page') { const nid = notionId(b.id); return nid && !C.nodes.has(nid) ? nid : '' } // 본문(notionBody)
  if (!b.has_children || t === 'child_database') return ''
  if (t === 'synced_block') { const v = isObj(b.synced_block) ? b.synced_block : {}; return notionId(isObj(v.synced_from) ? v.synced_from.block_id : '') || str(b.id) }
  return str(b.id)
}
/** 목록 id의 하위 목록을 받았다: 그 안에서 읽을 하위 목록을 문서 순서 자리와 함께 차례에 올린다(데이터베이스는 조회를 앞서 건다) */
function notionSeen(C, id, list) {
  const k = C.keyOf.get(notionId(id) || id) || notionNewKey(C)
  let i = 0
  for (const b of list) {
    if (!notionLive(b)) continue
    const bk = k + '.' + notionPos(i++), kid = notionKidsOf(C, b)
    if (b.type === 'child_database') { const bid = notionId(b.id); if (bid) { C.keyOf.set(bid, bk); if (!C.dbs.has(bid)) notionReqAhead(C, '/databases/' + bid) } } // 행의 열쇠(notionSource)
    if (kid) { C.keyOf.set(notionId(kid) || kid, bk); notionQueue(C, kid, bk) }
  }
  notionPump(C)
}
/** 하위 목록 하나를 차례에 올린다(열쇠 순서대로 끼운다) */
function notionQueue(C, id, key) {
  if (C.pre.has(id)) return
  const e = { id, key, st: 'q', p: null } // st: q 차례를 기다림 · run 묻는 중 · done 받아 둠 · taken 가져감
  C.pre.set(id, e)
  let lo = 0, hi = C.preQ.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (C.preQ[mid].key < key) lo = mid + 1; else hi = mid }
  C.preQ.splice(lo, 0, e)
}
function notionPump(C) {
  while (C.preN < NOTION_PACE.ahead && C.preN + C.preHeld < NOTION_PACE.held && C.preQ.length && !C.signal.aborted) {
    const e = C.preQ.shift()
    if (e.st !== 'q') continue // 읽는 쪽이 먼저 가져갔다
    e.st = 'run'
    C.preN++
    const got = () => { if (e.st === 'run') { e.st = 'done'; C.preHeld++ } }
    e.p = notionAll(C, 'GET', `/blocks/${e.id}/children`)
    e.p.then((list) => { got(); notionSeen(C, e.id, list) }, got).finally(() => { C.preN--; notionPump(C) })
  }
}
/** 하위 목록: 앞서 요청한 것이 있으면 그것을(실패도 그대로 받는다), 없으면 지금 묻는다. 같은 목록을 다시 읽으면(동기화 블록 사본) 그때 묻는다 */
async function notionKids(C, id) {
  const e = C.pre.get(id)
  if (e && (e.st === 'run' || e.st === 'done')) {
    if (e.st === 'done') C.preHeld--
    const p = e.p
    e.st = 'taken'; e.p = null
    notionPump(C)
    return p
  }
  if (e) e.st = 'taken'
  else C.pre.set(id, { id, key: '', st: 'taken', p: null })
  const list = await notionAll(C, 'GET', `/blocks/${id}/children`)
  notionSeen(C, id, list)
  return list
}
/** 앞서 받은 목록을 쓰지 않게 됐다(이미 읽은 · 읽을 수 없는 페이지): 받아 둔 것을 내려놓는다 */
function notionDrop(C, id) {
  const e = C.pre.get(id)
  if (!e || e.st === 'taken') return
  if (e.st === 'done') C.preHeld--
  e.st = 'taken'; e.p = null
  notionPump(C)
}
/** 블록 목록이 아닌 조회(GET)를 앞서 건다 — 데이터베이스 · 데이터 소스. notionReqPre가 가져간다 */
function notionReqAhead(C, path) {
  if (C.reqPre.has(path)) return
  const p = notionReq(C, 'GET', path)
  p.catch(() => {})
  C.reqPre.set(path, p)
}
function notionReqPre(C, path) {
  const p = C.reqPre.get(path)
  if (p) { C.reqPre.delete(path); return p }
  return notionReq(C, 'GET', path)
}
/** 블록 하나(와 그 자식) → nd.blocks에 offidia 블록들 */
async function notionBlock(C, b, ind, nd) {
  const t = str(b.type), v = isObj(b[t]) ? b[t] : {}, out = nd.blocks, label = nd.title || tt('제목 없음')
  const add = (type, extra = {}) => {
    const nb = newBlock(type, extra)
    setIndent(nb, ind)
    const col = notionColor(v.color)
    if (col) nb.color = col
    out.push(nb)
    // 댓글을 물을 블록: 노션 블록 → 처음 만든 offidia 블록. 하위 페이지 · 데이터베이스는 그 페이지가, 동기화 사본의 내용은 원본이 묻는다
    if (t !== 'child_page' && t !== 'child_database' && !nd.inSync) { const m = nd.bmap || (nd.bmap = new Map()); if (!m.has(b.id)) m.set(b.id, nb.id) }
    return nb
  }
  const kids = (i = ind + 1) => (b.has_children ? notionBlocks(C, b.id, i, nd) : null)
  const rich = (k = 'rich_text') => notionRich(v[k])
  switch (t) {
    case 'paragraph': add('p', { html: rich() }); return kids()
    case 'heading_1': case 'heading_2': case 'heading_3': case 'heading_4': {
      const nb = add('h' + Math.min(3, +t.slice(-1)), { html: rich() })
      if (v.is_toggleable) nb.toggle = true
      return kids()
    }
    case 'bulleted_list_item': add('bullet', { html: rich() }); return kids()
    case 'numbered_list_item': add('number', { html: rich() }); return kids()
    case 'to_do': add('todo', { html: rich(), ...(v.checked ? { checked: true } : null) }); return kids()
    case 'toggle': add('toggle', { html: rich() }); return kids()
    case 'quote': add('quote', { html: rich() }); return kids()
    case 'callout': add('callout', { html: rich(), icon: (await notionIcon(C, v.icon, label)) || '💡' }); return kids()
    case 'code': { const cap = rich('caption'); add('code', { text: notionPlain(v.rich_text), lang: notionLang(v.language), ...(cap ? { caption: cap } : null) }); return }
    case 'equation': add('equation', { tex: str(v.expression).trim() }); return
    case 'divider': add('divider'); return
    case 'table_of_contents': add('toc'); return
    case 'breadcrumb': add('breadcrumb'); return
    case 'image': {
      const fname = nameOfUrl(v.type === 'file' && isObj(v.file) ? str(v.file.url) : '')
      const src = await notionFileSrc(C, v, 'image', tt('{label}의 그림', { label }) + (fname ? ` “${fname}”` : ''))
      if (src) add('image', { src, caption: rich('caption') })
      return
    }
    case 'video': case 'audio': case 'pdf': case 'file': {
      const ext = v.type === 'external' ? httpUrl(isObj(v.external) ? v.external.url : '') : ''
      const em = ext && t !== 'file' ? embedInfo(ext) : null
      if (em && em.kind !== 'link' && !mediaTypeOfUrl(ext)) { add('embed', { url: ext, caption: rich('caption') }); return } // YouTube · Vimeo 같은 주소
      const name = str(v.name) || nameOfUrl(ext || str(isObj(v.file) ? v.file.url : ''))
      const src = await notionFileSrc(C, v, 'file', tt('{label}의 {kind}', { label, kind: MEDIA_META[t].label }) + (name ? ` “${name}”` : ''))
      if (src) add(t, { src, name, caption: rich('caption') })
      return
    }
    case 'bookmark': case 'link_preview': { const url = httpUrl(v.url); if (url) add('bookmark', { url, caption: rich('caption') }); return }
    case 'embed': { const url = httpUrl(v.url); if (url) add('embed', { url, caption: rich('caption') }); return }
    case 'table': {
      const rows = (await notionKids(C, b.id)).filter((r) => isObj(r) && r.type === 'table_row')
        .map((r) => (isObj(r.table_row) && Array.isArray(r.table_row.cells) ? r.table_row.cells : []).map((c) => notionRich(c)))
      if (rows.length) add('table', { rows, ...(v.has_column_header ? { hrow: true } : null), ...(v.has_row_header ? { hcol: true } : null) })
      return
    }
    case 'column_list': return notionColumns(C, b, ind, nd)
    case 'column': return kids(ind) // 다단 밖에서 만난 열: 내용만
    case 'child_page': { const c = await notionPage(C, b.id, nd.nid, str(v.title)); if (c) add('page', { page: c.id }); return }
    case 'child_database': {
      for (const d of await notionDatabase(C, b.id, nd.nid, str(v.title))) {
        if (d.link) add('database', { nlink: d.link, nviews: d.views, nlabel: tt('{page} › 링크된 보기', { page: label }) })
        else if (d.full) add('page', { page: d.id })
        else add('database', { db: d.id })
      }
      return
    }
    case 'link_to_page': {
      const nid = notionId(v.page_id || v.database_id)
      if (nid) add('p', { html: `<a data-notion="${nid}">${escapeHtml(notionTitleById(C, nid) || tt('제목 없음'))}</a>` })
      return
    }
    case 'synced_block': {
      // 원본(synced_from 없음)과 사본은 같은 묶음 id를 갖는다. 사본도 원본의 내용을 읽어 둔다(원본을 읽을 수 없을 때를 위해) — 겹치면 syncEnforce가 맞춘다
      const from = notionId(isObj(v.synced_from) ? v.synced_from.block_id : '')
      const head = add('synced', { sync: `s-n${C.salt}-${from || notionId(b.id)}` })
      if (from) delete head.orig
      if (from) {
        nd.inSync = (nd.inSync || 0) + 1
        try { await notionBlocks(C, from, ind + 1, nd) } catch (e) { if (!notionSkippable(e)) throw e; await kids() } finally { nd.inSync-- }
      } else await kids()
      return
    }
    case 'tab': return kids(ind)
    case 'template': { // 노션의 예전 템플릿 버튼: 누르면 안의 블록을 버튼 아래에 넣는 버튼 블록으로(안의 블록이 템플릿)
      const nb = add('button', { label: notionPlain(v.rich_text).trim().slice(0, 200) })
      const at = out.length
      await kids()
      const inner = out.splice(at).filter((k) => !k.nlink || void C.skipped.push(tt('{label} — 옮길 수 없는 블록({type})', { label, type: 'template › linked view' }))) // 링크된 보기는 넣을 때 맞출 수 없다
      for (const k of inner) setIndent(k, indentOf(k) - ind - 1)
      if (nd.bmap) { const gone = new Set(inner.map((k) => k.id)); for (const [k, id] of nd.bmap) if (gone.has(id)) nd.bmap.set(k, nb.id) } // 템플릿 안의 댓글은 버튼에
      nb.actions = [{ id: 's1', type: 'insert', where: 'below', blocks: inner }]
      return
    }
    default:
      if (t === 'unsupported' && str(v.block_type) === 'button') { C.skipped.push(tt('{label} — 버튼 블록(노션 API가 버튼의 이름과 동작을 알려 주지 않습니다)', { label })); return kids(ind) }
      C.skipped.push(tt('{label} — 옮길 수 없는 블록({type})', { label, type: t === 'unsupported' ? str(v.block_type) || t : t || '?' }))
      return kids(ind) // 안에 든 내용은 살린다
  }
}
/** 다단: 열이 2~5개이고 너무 깊지 않을 때만 다단 블록으로(아니면 열의 내용을 차례로 편다). 너비 비율(합 1) → 열의 w(기본 1) */
async function notionColumns(C, b, ind, nd) {
  const cols = (await notionKids(C, b.id)).filter((c) => isObj(c) && c.type === 'column')
  if (cols.length < 2 || cols.length > 5 || ind > 4) { for (const c of cols) if (c.has_children) await notionBlocks(C, c.id, ind, nd); return }
  const at = (type, i, extra) => { const nb = newBlock(type, extra); setIndent(nb, i); nd.blocks.push(nb); return nb }
  at('columns', ind)
  for (const c of cols) {
    const cb = at('column', ind + 1), r = Number(isObj(c.column) ? c.column.width_ratio : 0)
    if (r > 0 && Math.abs(r * cols.length - 1) > 0.01) cb.w = Math.round(r * cols.length * 1000) / 1000
    const n0 = nd.blocks.length
    if (c.has_children) await notionBlocks(C, c.id, ind + 2, nd)
    if (nd.blocks.length === n0) at('p', ind + 2, { html: '' }) // 빈 열도 자리를 지킨다
  }
}
async function notionDatabase(C, dbId, parentNid, title0 = '') {
  dbId = notionId(dbId)
  if (!dbId) return []
  if (C.dbs.has(dbId)) { const list = C.dbs.get(dbId); for (const d of list) notionAdopt(d, parentNid); return list }
  const list = []
  C.dbs.set(dbId, list)
  let db
  try { db = await notionReqPre(C, '/databases/' + dbId) } catch (e) {
    if (!notionSkippable(e)) throw e
    C.skipped.push(tt('{title} — 읽지 못했습니다. 통합에 연결되지 않았거나 다른 데이터베이스를 비추는 링크된 보기입니다', { title: title0 || tt('데이터베이스') }))
    return list
  }
  if (!notionLive(db)) return list
  const srcs = (Array.isArray(db.data_sources) ? db.data_sources : []).filter((s) => isObj(s) && notionId(s.id))
  for (const s of srcs) if (!C.nodes.has(notionId(s.id))) notionReqAhead(C, '/data_sources/' + notionId(s.id)) // 보기를 읽는 동안 함께
  const views = await notionViewsOf(C, dbId) // null: 보기를 읽지 못했다(그때는 표 보기 하나)
  const mine = new Set(srcs.map((s) => notionId(s.id)))
  const own = (sid) => (views || []).filter((v) => notionId(v.data_source_id) === sid)
  const foreign = (views || []).filter((v) => { const sid = notionId(v.data_source_id); return sid && !mine.has(sid) })
  for (const s of srcs) {
    const sid = notionId(s.id)
    // 링크된 보기의 컨테이너는 보기가 하나도 없는 빈 데이터 소스("New database")를 갖는다: 그것은 옮기지 않는다
    if (foreign.length && !own(sid).length) continue
    const nd = await notionSource(C, s.id, parentNid, db, srcs.length > 1 ? str(s.name) : '')
    if (!nd) continue
    if (views) nd.nviews = own(sid)
    list.push(nd)
  }
  if (foreign.length && list.length) {
    // 원본 데이터베이스 안에 다른 데이터베이스를 보여 주는 보기: offidia의 데이터베이스는 제 행만 보여 준다
    const title = notionTitleOf(db) || title0 || tt('데이터베이스')
    for (const v of foreign) C.skipped.push(tt('{db} › 보기 “{view}” — 다른 데이터베이스를 보여 주는 보기는 옮기지 못했습니다', { db: title, view: str(v.name) || '?' }))
  } else if (foreign.length) {
    // 링크된 보기: 링크된 블록 하나. 탭(보기)마다 원본이 다를 수 있다(노션의 탭 순서대로, 보기의 db가 그 탭의 원본)
    list.push({ link: [...new Set(foreign.map((v) => notionId(v.data_source_id)))], views: foreign })
  }
  return list
}
/** 데이터베이스(컨테이너)의 보기들(GET /views → 하나씩 GET /views/{id}). 읽지 못하면 null */
async function notionViewsOf(C, dbId) {
  let items
  try { items = await notionAll(C, 'GET', '/views?database_id=' + dbId) } catch (e) { if (!notionSkippable(e)) throw e; return null }
  const ids = items.map((it) => notionId(isObj(it) ? it.id : '')).filter(Boolean), out = new Array(ids.length)
  await notionPool(C, ids.map((_, i) => i), NOTION_PACE.ahead, async (i) => { // 보기는 함께 묻는다(순서는 그대로)
    try { const v = await notionReq(C, 'GET', '/views/' + ids[i]); if (isObj(v) && v.object === 'view') out[i] = v } catch (e) { if (!notionSkippable(e)) throw e }
  })
  return out.filter(Boolean)
}
/** 링크된 보기가 가리키는 원본 중 아직 읽지 않은 것: 그 데이터베이스를 맨 위 항목으로 읽는다(원본을 통합에 연결해 두었을 때) */
async function notionLinkSources(C) {
  const tried = new Set()
  for (;;) {
    const want = []
    for (const nd of C.order) for (const b of nd.blocks) if (b.nlink) for (const sid of b.nlink) if (!C.nodes.has(sid) && !tried.has(sid)) { tried.add(sid); want.push([b, sid]) }
    if (!want.length) return
    for (const [b, sid] of want) {
      if (C.nodes.has(sid)) continue
      let db = notionId(C.sources.has(sid) && isObj(C.sources.get(sid).parent) ? C.sources.get(sid).parent.database_id : '')
      if (!db) try { const ds = await notionReq(C, 'GET', '/data_sources/' + sid); db = notionId(isObj(ds.parent) ? ds.parent.database_id : '') } catch (e) { if (!notionSkippable(e)) throw e }
      if (db) await notionDatabase(C, db, null)
      if (!C.nodes.has(sid)) C.skipped.push(tt('{label} — 원본 데이터베이스를 읽지 못했습니다. 원본 데이터베이스도 통합에 연결해 주세요', { label: b.nlabel || tt('링크된 보기') }))
    }
  }
}
/** 데이터 소스 하나 → 데이터베이스 노드와 행 노드들. 파일 속성 · 25개를 넘는 관계형은 지금 읽는다(파일 주소는 곧 만료된다) */
async function notionSource(C, dsId, parentNid, db, name) {
  dsId = notionId(dsId)
  const had = C.nodes.get(dsId)
  if (had) { notionAdopt(had, parentNid); return had }
  let ds
  try { ds = await notionReqPre(C, '/data_sources/' + dsId) } catch (e) { if (!notionSkippable(e)) throw e; C.skipped.push(`${name || notionTitleOf(db) || tt('데이터베이스')} — ${e.message}`); return null }
  const title = [notionTitleOf(db || ds), name].filter(Boolean).join(' · ') || tt('제목 없음')
  const nd = notionNode(C, 'db', dsId, parentNid, title)
  nd.full = !!db && db.is_inline === false // 전체 페이지 데이터베이스: 부모 페이지에는 링크만(인라인이면 표가 그 자리에 펼쳐진다)
  nd.schema = isObj(ds.properties) ? ds.properties : {}
  await notionTick(C, title)
  await notionLook(C, nd, db || ds)
  let rows = []
  try { rows = await notionAll(C, 'POST', `/data_sources/${dsId}/query`, {}, (n) => notionTick(C, tt('{title} (행 {n}개)', { title, n }), 0)) } catch (e) {
    if (!notionSkippable(e)) throw e
    C.skipped.push(tt('{title} — 행을 읽지 못했습니다 ({error})', { title, error: e.message }))
  }
  nd.rows = []
  for (const r of rows) {
    if (!notionLive(r) || r.object !== 'page') continue
    const rid = notionId(r.id)
    let rn = C.nodes.get(rid)
    if (rn) { if (!rn.root || rn.kind !== 'page') continue; rn.kind = 'row'; rn.root = false; rn.parentNid = dsId } // 맨 위 항목으로 먼저 읽은 행
    else { rn = notionNode(C, 'row', rid, dsId, notionTitleOf(r)); rn.fresh = true; rn.tarr = notionTitleArr(r) }
    rn.raw = r
    nd.rows.push(rn)
  }
  if (C.o.bodies) { // 행의 본문(notionBody)도 앞서: 데이터베이스 블록의 자리 다음, 행 순서대로
    const dk = C.keyOf.get(notionId(db ? db.id : dsId)) || notionNewKey(C)
    nd.rows.forEach((rn, i) => { if (rn.fresh) { C.keyOf.set(rn.nid, dk + '.' + notionPos(i)); notionQueue(C, rn.nid, dk + '.' + notionPos(i)) } })
    notionPump(C)
  }
  await notionPool(C, nd.rows, NOTION_PACE.par, async (rn) => {
    rn.files = {}; rn.rels = {}
    if (rn.fresh) { await notionTick(C, rn.title, 1, 'row'); await notionLook(C, rn, rn.raw) }
    for (const [pname, v] of Object.entries(isObj(rn.raw.properties) ? rn.raw.properties : {})) {
      if (!isObj(v)) continue
      if (v.type === 'files') {
        const list = []
        for (const f of Array.isArray(v.files) ? v.files : []) {
          const fname = str(f && f.name) || nameOfUrl(str(f && f.file && f.file.url) || str(f && f.external && f.external.url)) || tt('파일')
          const src = await notionFileSrc(C, f, 'file', `${title} › ${rn.title || tt('제목 없음')} › ${fname}`)
          if (src) list.push({ name: fname, src })
        }
        rn.files[pname] = list
      } else if (v.type === 'relation' && v.has_more && str(v.id)) {
        try {
          const items = await notionAll(C, 'GET', `/pages/${rn.nid}/properties/${encodeURIComponent(decodeURIComponentSafe(v.id))}`)
          rn.rels[pname] = items.map((x) => notionId(isObj(x) && isObj(x.relation) ? x.relation.id : '')).filter(Boolean)
        } catch (e) { if (!notionSkippable(e)) throw e }
      }
    }
    for (const v of Object.values(isObj(rn.raw.properties) ? rn.raw.properties : {})) if (isObj(v) && v.type === 'people') for (const u of Array.isArray(v.people) ? v.people : []) notionUser(C, u) // 이름 · 얼굴
    if (rn.fresh && C.o.bodies) { await notionBody(C, rn); await notionComments(C, rn) }
    rn.done = true
    C.stats.rows++
  })
  nd.done = true
  C.stats.dbs++
  return nd
}
const decodeURIComponentSafe = (s) => { try { return decodeURIComponent(s) } catch { return s } }

// ---- 넣기: 노드 → 페이지 ----
function notionOpts(list) { return (Array.isArray(list) ? list : []).filter(isObj).map((o) => ({ id: uid('o'), name: str(o.name), color: notionOptColor(o.color), nid: str(o.id) })) }
/** 상태 그룹(할 일 · 진행 중 · 완료) → 옵션의 group. 이름으로 알아보고, 모르면 자리로(첫째 할 일, 마지막 완료) */
function notionStatusOpts(cfg) {
  const opts = notionOpts(cfg.options), groups = (Array.isArray(cfg.groups) ? cfg.groups : []).filter(isObj)
  groups.forEach((g, gi) => {
    const nm = str(g.name).toLowerCase()
    const grp = /complete|done|완료/.test(nm) ? 'done' : /progress|doing|진행/.test(nm) ? 'doing' : /to.?do|not started|시작|할 ?일/.test(nm) ? 'todo'
      : gi === 0 ? 'todo' : gi === groups.length - 1 ? 'done' : 'doing'
    for (const oid of Array.isArray(g.option_ids) ? g.option_ids : []) { const o = opts.find((x) => x.nid === oid); if (o) o.group = grp }
  })
  return opts
}
/** 값의 옵션({ id, name, color }) → 속성 옵션 id. 없으면 덧붙인다 */
function notionOptId(p, o) {
  if (!isObj(o)) return ''
  const name = str(o.name)
  let hit = (o.id && p.options.find((x) => x.nid === o.id)) || p.options.find((x) => x.name === name)
  if (!hit) { if (!name) return ''; hit = { id: uid('o'), name, color: o.color ? notionOptColor(o.color) : nextOptColor(p) }; p.options.push(hit) }
  return hit.id
}
/** 첫째 바퀴: 스키마 → 속성(관계형 · 롤업은 아직 글자로 두고 둘째 바퀴에서 잇는다) */
function notionDbProps(C, nd) {
  const props = [], conv = new Map() // 노션 속성 이름 → { p, how, cfg, sid }
  const sample = (name, pick) => { for (const r of nd.rows || []) { const v = isObj(r.raw.properties) ? r.raw.properties[name] : null; const x = isObj(v) ? pick(v) : ''; if (x) return x } return '' }
  /** 글자 수식의 값이 모두(하나 이상) 노션의 날짜 글자인가 */
  const textDates = (name) => {
    let n = 0
    for (const r of nd.rows || []) {
      const v = isObj(r.raw.properties) ? r.raw.properties[name] : null, f = isObj(v) && isObj(v.formula) ? v.formula : null
      const x = f && f.type === 'string' ? str(f.string).trim() : ''
      if (!x) continue
      if (!notionTextDate(x)) return false
      n++
    }
    return n > 0
  }
  for (const [name, s] of Object.entries(nd.schema)) {
    if (!isObj(s)) continue
    const t = str(s.type), cfg = isObj(s[t]) ? s[t] : {}
    let how = t
    const p = { id: t === 'title' ? 'title' : uid('c'), name: str(s.name) || name, type: 'text' }
    const desc = cleanPropDesc(Array.isArray(s.description) ? notionPlain(s.description) : s.description) // 속성 설명(문자열 | null — 이슈 #29)
    if (desc) p.desc = desc
    switch (t) {
      case 'title': p.type = 'title'; break
      case 'number': p.type = 'number'; p.format = NOTION_NUM[cfg.format] || 'number'; break
      case 'select': case 'multi_select': p.type = t; p.options = notionOpts(cfg.options); break
      case 'status': p.type = 'status'; p.options = notionStatusOpts(cfg); break
      case 'date': case 'checkbox': case 'url': case 'email': case 'files': case 'created_time': case 'last_edited_time': p.type = t; break
      case 'phone_number': p.type = 'phone'; break
      case 'people': p.type = 'person'; break
      case 'created_by': case 'last_edited_by': p.type = t; break // 행 페이지의 by · editor를 읽는다
      case 'unique_id': p.type = 'unique_id'; p.prefix = cleanPrefix(cfg.prefix); p.next = 1; break
      case 'formula': {
        const ft = sample(name, (v) => (isObj(v.formula) ? str(v.formula.type) : ''))
        if (ft === 'string' && textDates(name)) { p.type = 'date'; how = 'formuladate' } else p.type = { number: 'number', boolean: 'checkbox', date: 'date' }[ft] || 'text'
        break
      }
      case 'rollup': p.type = { number: 'number', date: 'date' }[sample(name, (v) => (isObj(v.rollup) ? str(v.rollup.type) : ''))] || 'text'; break
      case 'button': // 노션 API는 버튼의 동작을 알려 주지 않는다(빈 객체): 열만 남겨 속성 메뉴에서 다시 정하게 한다
        p.type = 'button'; p.label = ''; p.action = { steps: [] }
        C.skipped.push(tt('{page} › {prop} — 노션 API가 버튼 동작을 알려 주지 않아 빈 버튼으로 두었습니다', { page: nd.title, prop: p.name }))
        break
      default: break // 텍스트 · 관계형(둘째 바퀴) · 확인 · 장소 · 모르는 유형
    }
    props.push(p)
    conv.set(name, { p, how, cfg, sid: str(s.id) })
  }
  nd.props = props
  nd.conv = conv
}
/** 스키마의 속성: id로(퍼센트 인코딩 차이는 무시), 없으면 이름으로 */
function notionConvBy(nd, sid, name) {
  const xs = [...nd.conv.values()], dec = decodeURIComponentSafe(sid)
  return (sid && xs.find((x) => x.sid === sid || decodeURIComponentSafe(x.sid) === dec)) || (name && xs.find((x) => x.p.name === name)) || null
}
/** 둘째 바퀴: 대상 데이터베이스도 들어오는 관계형 → 관계형(양방향이면 짝), 그 관계형을 거치는 롤업 → 롤업 */
function notionDbLinks(C, nds) {
  for (const nd of nds) for (const x of nd.conv.values()) {
    if (x.how !== 'relation') continue
    const target = C.nodes.get(notionId(x.cfg.data_source_id))
    if (!target || target.kind !== 'db') { x.how = 'reltext'; continue }
    x.target = target
    Object.assign(x.p, { type: 'relation', db: target.id })
    const dual = isObj(x.cfg.dual_property) ? x.cfg.dual_property : null
    const mate = dual && target.conv ? notionConvBy(target, str(dual.synced_property_id), str(dual.synced_property_name)) : null
    if (mate) x.p.pair = mate.p.id
  }
  for (const nd of nds) for (const x of nd.conv.values()) {
    if (x.how !== 'rollup') continue
    const rel = notionConvBy(nd, str(x.cfg.relation_property_id), str(x.cfg.relation_property_name))
    const tgt = rel && rel.how === 'relation' ? notionConvBy(rel.target, str(x.cfg.rollup_property_id), str(x.cfg.rollup_property_name)) : null
    const calc = NOTION_ROLLUP[str(x.cfg.function)]
    if (!tgt || !calc) { x.how = 'rollstatic'; continue } // 대상이 없거나 모르는 계산: 노션이 계산해 둔 값으로
    Object.assign(x.p, { type: 'rollup', rel: rel.p.id, target: tgt.p.id, calc, format: 'number' })
  }
}
/** 행 하나의 속성 값 */
function notionRowProps(C, nd, rn) {
  const out = {}, P = isObj(rn.raw.properties) ? rn.raw.properties : {}
  const rowIds = (name, v) => ((rn.rels && rn.rels[name]) || (Array.isArray(v.relation) ? v.relation : []).map((r) => notionId(r && r.id))).filter(Boolean)
  for (const [name, x] of nd.conv) {
    const v = P[name], p = x.p
    if (!isObj(v)) continue
    let val
    switch (x.how) {
      case 'title': case 'created_time': case 'last_edited_time': case 'created_by': case 'last_edited_by': case 'rollup': case 'button': continue // 제목 · 시각 · 만든/고친 사람은 페이지 필드, 롤업은 계산한다, 버튼은 값이 없다
      case 'rich_text': val = notionPlain(v.rich_text); break
      case 'number': val = typeof v.number === 'number' && Number.isFinite(v.number) ? v.number : undefined; break
      case 'select': case 'status': val = notionOptId(p, v[x.how]); break
      case 'multi_select': val = (Array.isArray(v.multi_select) ? v.multi_select : []).map((o) => notionOptId(p, o)).filter(Boolean); break
      case 'people': val = [...new Set((Array.isArray(v.people) ? v.people : []).map((u) => C.member(notionUser(C, u))).filter(Boolean))]; break
      case 'date': val = notionDateVal(v.date); break
      case 'checkbox': val = v.checkbox === true; break
      case 'url': case 'email': case 'phone_number': val = str(v[x.how]); break
      case 'files': val = rn.files ? rn.files[name] : undefined; break
      case 'unique_id': val = isObj(v.unique_id) && Number.isInteger(v.unique_id.number) && v.unique_id.number > 0 ? v.unique_id.number : undefined; break
      case 'relation': val = [...new Set(rowIds(name, v).map((i) => C.nodes.get(i)).filter((t) => t && t.kind === 'row' && t.parentNid === x.target.nid).map((t) => t.id))]; break
      case 'reltext': val = rowIds(name, v).map((i) => notionTitleById(C, i)).filter(Boolean).join(', '); break
      case 'formula': val = notionFormulaVal(v.formula); break
      case 'formuladate': val = notionTextDate(isObj(v.formula) ? v.formula.string : ''); break
      case 'rollstatic': val = notionRollupVal(C, v.rollup); break
      default: val = notionPropText(C, v)
    }
    // 수식 · 계산 값은 속성 유형에 맞을 때만(행마다 결과 유형이 다를 수 있다)
    if (p.type === 'number' && typeof val !== 'number') val = undefined
    else if (p.type === 'checkbox') val = val === true
    else if (p.type === 'date' && typeof val !== 'string') val = undefined
    else if (p.type === 'text' && val !== undefined && typeof val !== 'string') val = val === true ? '✓' : val === false ? '' : String(val)
    if (val === undefined || val === '' || val === false || (Array.isArray(val) && !val.length)) continue
    out[p.id] = val
  }
  return out
}
// ---- 보기: 노션 보기(GET /views/{id}) → offidia 보기 ----
const NOTION_VIEW_TYPE = { table: 'table', board: 'board', list: 'list', gallery: 'gallery', calendar: 'calendar', timeline: 'timeline', chart: 'chart', form: 'form' }
const NOTION_TL_UNIT = { hours: 'day', day: 'day', week: 'week', bi_week: 'week', month: 'month', quarter: 'quarter', year: 'year', '5_years': 'year' }
const NOTION_GROUP_BY = { relative: 'relative', day: 'day', week: 'week', month: 'month', year: 'year' }
const NOTION_TEXT_OPS = { contains: 'contains', does_not_contain: 'not_contains', equals: 'is', does_not_equal: 'is_not', starts_with: 'starts' }
const NOTION_NUM_OPS = { equals: 'eq', does_not_equal: 'ne', greater_than: 'gt', less_than: 'lt', greater_than_or_equal_to: 'ge', less_than_or_equal_to: 'le' }
const NOTION_DATE_OPS = { equals: 'is', before: 'before', after: 'after', on_or_before: 'on_before', on_or_after: 'on_after' }
// 값 없는 기간 연산 → [이날부터, 이날까지]
const NOTION_DATE_SPAN = { past_week: ['one_week_ago', 'today'], next_week: ['today', 'one_week_from_now'], past_month: ['one_month_ago', 'today'],
  next_month: ['today', 'one_month_from_now'], past_year: ['one_year_ago', 'today'], next_year: ['today', 'one_year_from_now'] }
/** 상태 그룹 이름 → offidia 상태 그룹 */
function notionStatusGroup(name) {
  const nm = str(name).toLowerCase()
  return /complete|done|완료/.test(nm) ? 'done' : /progress|doing|진행/.test(nm) ? 'doing' : /to.?do|not started|시작|할 ?일/.test(nm) ? 'todo' : ''
}
/** 조건 하나: 속성 p, 노션 필터의 유형 키(key)와 그 아래 { 연산: 값 } → offidia 조건(또는 묶음). 옮길 수 없으면 null */
function notionCond(C, p, key, c) {
  if (!isObj(c)) return null
  const [op, val] = Object.entries(c)[0] || []
  const one = (o, value = '') => ({ prop: p.id, op: o, value })
  if (op === 'is_empty') return one('empty')
  if (op === 'is_not_empty') return one('not_empty')
  const any = (vals, o) => { const xs = vals.map((x) => one(o, x)); return xs.length === 1 ? xs[0] : { group: /not/.test(o) ? 'and' : 'or', items: xs } }
  if (key === 'relation') { // 관계형은 이어진 행의 제목으로 거른다(관계형 · 글자로 옮긴 관계형 모두)
    const t = (op === 'contains' || op === 'does_not_contain') && notionTitleById(C, notionId(val))
    return t ? one(op === 'contains' ? 'contains' : 'not_contains', t) : null
  }
  if (key === 'people' || key === 'created_by' || key === 'last_edited_by') { // 사람: 노션 사용자 id → 구성원("나"(me)는 옮길 수 없다)
    const nid = (op === 'contains' || op === 'does_not_contain') && notionId(val)
    return nid ? one(op === 'contains' ? 'has' : 'has_not', C.member(nid)) : null
  }
  switch (opKind(p.type)) {
    case 'checkbox': return typeof val === 'boolean' && (op === 'equals' || op === 'does_not_equal') ? one(val === (op === 'equals') ? 'checked' : 'unchecked') : null
    case 'number': return NOTION_NUM_OPS[op] && typeof val === 'number' && Number.isFinite(val) ? one(NOTION_NUM_OPS[op], val) : null
    case 'option': case 'multi': {
      const multi = opKind(p.type) === 'multi'
      const o = multi ? { contains: 'has', does_not_contain: 'has_not' }[op] : { equals: 'is', does_not_equal: 'is_not', group_equals: 'is', group_does_not_equal: 'is_not' }[op]
      if (!o) return null
      const ids = (Array.isArray(val) ? val : [val]).map((nm) => {
        const hit = !/^group_/.test(op) && (p.options || []).find((x) => x.name === str(nm))
        if (hit) return hit.id
        const g = p.type === 'status' && notionStatusGroup(nm) // 2026-03-11은 상태 그룹 이름도 받는다
        return g ? 'g:' + g : ''
      })
      return ids.length && ids.every(Boolean) ? any(ids, o) : null
    }
    case 'date': {
      if (NOTION_DATE_SPAN[op]) { const [a, b] = NOTION_DATE_SPAN[op]; return { group: 'and', items: [one('on_after', a), one('on_before', b)] } }
      const d = isRelDate(val) ? val : notionDate(val)
      return NOTION_DATE_OPS[op] && d ? one(NOTION_DATE_OPS[op], d) : null
    }
    default: return NOTION_TEXT_OPS[op] && (typeof val === 'string' || typeof val === 'number') && String(val) ? one(NOTION_TEXT_OPS[op], String(val)) : null
  }
}
/** 노션 필터 → offidia 필터 노드. 옮길 수 없는 조건은 "그리고" 안에서는 빼고(결과가 넓어진다), "또는" 안에서는 묶음째 null(하나만 빼면 결과가 좁아진다) */
function notionFilterNode(C, nd, f, lost) {
  if (!isObj(f)) return null
  for (const join of ['and', 'or']) {
    if (!Array.isArray(f[join])) continue
    const items = []
    for (const x of f[join]) {
      const n = notionFilterNode(C, nd, x, lost)
      if (!n) { if (join === 'or') return null; lost.filter = true; continue }
      if (join === 'and' && n.group === 'and') items.push(...n.items); else items.push(n)
    }
    return { group: join, items }
  }
  if (f.timestamp) { const p = nd.props.find((q) => q.type === f.timestamp); return p ? notionCond(C, p, 'date', f[f.timestamp]) : null } // 만든 · 고친 시각
  const x = notionConvBy(nd, str(f.property), str(f.property)), p = x && nd.props.includes(x.p) ? x.p : null
  const key = Object.keys(f).find((k) => k !== 'property' && k !== 'type' && isObj(f[k])) || ''
  let c = f[key]
  if (key === 'formula' && isObj(c)) c = Object.values(c).find(isObj) || null
  if (key === 'rollup' && isObj(c)) {
    const k2 = ['any', 'every', 'number', 'date'].find((k) => isObj(c[k]))
    c = k2 ? c[k2] : null
    if (c && (k2 === 'any' || k2 === 'every')) c = Object.values(c).find(isObj) || null
  }
  return p ? notionCond(C, p, key, c) : null
}
/** 노션 보기 하나 → offidia 보기. 옮기지 못한 설정은 건너뛴 항목에 적는다 */
function notionViewOf(C, nd, nv) {
  if (!isObj(nv)) return null
  const cfg = isObj(nv.configuration) ? nv.configuration : {}, lost = {}, name = str(nv.name).trim()
  const P = (ref) => { if (!ref) return null; const x = notionConvBy(nd, str(ref), str(ref)); return x && nd.props.includes(x.p) ? x.p : null }
  let type = NOTION_VIEW_TYPE[str(nv.type)] || 'table'
  if (type !== str(nv.type)) lost.type = true
  const dateOf = (ref) => { const p = P(ref); return p && p.type === 'date' ? p : null }
  if ((type === 'calendar' || type === 'timeline') && !dateOf(cfg.date_property_id || cfg.date_property_name) && !nd.props.some((p) => p.type === 'date')) { type = 'table'; lost.type = true }
  const v = makeView(type, nd.props)
  v.name = name || VIEW_TYPES[type].label
  for (const s of Array.isArray(nv.sorts) ? nv.sorts : []) {
    const p = isObj(s) ? (s.property ? P(s.property) : nd.props.find((q) => q.type === s.timestamp)) : null
    if (p) v.sorts.push({ prop: p.id, desc: s.direction === 'descending' }); else lost.sort = true
  }
  if (isObj(nv.filter)) {
    const top = notionFilterNode(C, nd, nv.filter, lost)
    if (!top) lost.filter = true
    else if (top.group) { v.filters = top.items; if (top.group === 'or') v.filterOp = 'or' } else v.filters = [top]
  }
  // 보이는 속성 · 열 순서 · 너비. 표는 목록에서 끈 속성만 숨기고, 카드(보드 · 갤러리 · 목록 …)는 켠 속성만 보인다
  const list = (Array.isArray(cfg.properties) ? cfg.properties : []).filter(isObj)
  if (list.length) {
    const seen = new Set(), shown = new Set(), order = []
    for (const x of list) {
      const p = P(x.property_id || x.property_name)
      if (!p || seen.has(p.id)) continue
      seen.add(p.id); order.push(p.id)
      if (x.visible !== false) shown.add(p.id)
      if (type === 'table' && Number.isFinite(x.width)) v.widths[p.id] = Math.round(x.width)
    }
    v.hidden = nd.props.filter((p) => p.type !== 'title' && !shown.has(p.id) && (type !== 'table' || seen.has(p.id))).map((p) => p.id)
    if (type === 'list') order.sort((a, b) => (b === 'title') - (a === 'title')) // 노션 목록은 순서와 상관없이 제목이 맨 앞
    if (order.length > 1) v.order = order
  }
  const grp = (g) => {
    const p = isObj(g) && P(g.property_id || g.property_name)
    if (!p) return null
    const c = {}
    if (g.group_by === 'group' && p.type === 'status') c.by = 'group'
    else if (NOTION_GROUP_BY[g.group_by] && p.type === 'date') c.by = NOTION_GROUP_BY[g.group_by]
    if (c.by === 'week' && Number(g.start_day_of_week) === 1) c.weekStart = 1 // 0 일요일 · 1 월요일(노션 보기의 "한 주를 시작할 요일")
    if (Number(g.range_size) > 0) c.step = Number(g.range_size)
    const so = isObj(g.sort) ? g.sort.type : ''
    if (so === 'ascending') c.sort = 'asc'; else if (so === 'descending') c.sort = 'desc'
    if (g.hide_empty_groups === true) c.hideEmpty = true
    return { p, c }
  }
  const g = grp(cfg.group_by)
  if (g) { v.group = g.p.id; if (Object.keys(g.c).length) v.groupCfg = g.c }
  else { if (isObj(cfg.group_by)) lost.group = true; if (type !== 'board') delete v.group }
  const sg = type === 'board' && g ? grp(cfg.sub_group_by) : null
  if (sg && sg.p.id !== v.group) { v.subGroup = sg.p.id; if (Object.keys(sg.c).length) v.subGroupCfg = sg.c }
  if (type === 'board' && !v.group) { v.type = type = 'table'; v.name = name || VIEW_TYPES.table.label; lost.type = true }
  if (type === 'calendar' || type === 'timeline') { const d = dateOf(cfg.date_property_id || cfg.date_property_name); if (d) v.date = d.id }
  if (type === 'timeline') {
    const end = dateOf(cfg.end_date_property_id || cfg.end_date_property_name), zoom = isObj(cfg.preference) ? str(cfg.preference.zoom_level) : ''
    const cols = (Array.isArray(cfg.table_properties) ? cfg.table_properties : []).filter((x) => isObj(x) && x.visible !== false).map((x) => P(x.property_id || x.property_name)).filter((p) => p && p.type !== 'title').map((p) => p.id)
    v.timeline = { unit: NOTION_TL_UNIT[zoom] || 'month', cols: [...new Set(cols)], ...(end && end.id !== v.date ? { end: end.id } : null), ...(cfg.show_table === false ? { table: false } : null) }
  }
  if (type === 'gallery') {
    const cv = isObj(cfg.cover) ? cfg.cover : null, cp = cv && cv.type === 'property' ? P(cv.property_id) : null
    if (cp && cp.type === 'files') v.cover = cp.id
    if (cfg.cover_size === 'small' || cfg.cover_size === 'large') v.card = cfg.cover_size
  }
  const what = [lost.filter && tt('필터'), lost.sort && tt('정렬'), lost.group && tt('그룹')].filter(Boolean)
  const where = tt('{db} › 보기 “{view}”', { db: nd.title || tt('데이터베이스'), view: v.name })
  if (lost.type) C.skipped.push(tt('{where} — 노션의 {type} 보기는 {to} 보기로 옮겼습니다', { where, type: str(nv.type) || '?', to: VIEW_TYPES[type].label }))
  if (what.length) C.skipped.push(tt('{where} — 옮기지 못한 조건이 있습니다({what})', { where, what: what.join(' · ') }))
  return v
}
/** 읽어 둔 노드를 문서에 넣는다 — 실행 취소 한 번. 돌려주는 값: 처음 열 페이지 id */
/** 읽은 노드 → 페이지들(문서에는 아직 넣지 않는다). 맨 위 항목의 부모는 o.parent */
function notionBuild(C, o) {
  const nodes = C.order
  if (!nodes.length) return null
  const dbs = nodes.filter((nd) => nd.kind === 'db')
  // 구성원: 노션 사용자 → 이 문서의 구성원(예전에 가져온 같은 사람이면 그 구성원). 가리키는 사람만 더한다(아래 putPeople)
  const had = new Map(peopleOf().filter((x) => x.notion).map((x) => [x.notion, x.id])), mem = new Map()
  C.member = (nid) => { if (!nid) return ''; if (!mem.has(nid)) mem.set(nid, had.get(nid) || uid('u')); return mem.get(nid) }
  for (const nd of dbs) notionDbProps(C, nd)
  notionDbLinks(C, dbs)
  // 노션 링크 · 멘션 → 페이지 멘션(함께 들어온 페이지) 또는 노션 주소. 사람 멘션 → 구성원 멘션
  const target = (nid) => C.nodes.get(nid) || (C.dbs.get(nid) || []).map((d) => (d.link ? d.link.map((x) => C.nodes.get(x)).find(Boolean) : d)).find(Boolean) || null // 링크된 보기면 그 (첫) 원본
  const fix = (html) => {
    if (!str(html).includes('data-notion') && !str(html).includes('data-nuser')) return html
    const d = INERT.createElement('div')
    d.innerHTML = html
    for (const sp of d.querySelectorAll('span[data-nuser]')) {
      const nid = sp.getAttribute('data-nuser'), t = sp.textContent.replace(/^@/, '').trim()
      if (t && t !== 'Anonymous') notionUser(C, { id: nid }, t) // 권한이 없으면 노션이 "@Anonymous"라고 적는다
      sp.removeAttribute('data-nuser')
      sp.setAttribute('data-person', C.member(nid))
    }
    for (const a of d.querySelectorAll('a[data-notion]')) {
      const nid = a.getAttribute('data-notion'), t = target(nid)
      a.removeAttribute('data-notion')
      if (t) { a.setAttribute('href', '#p/' + t.id); a.setAttribute('data-page', t.id); a.textContent = t.title || tt('제목 없음') }
      else a.setAttribute('href', notionUrl(nid))
    }
    return d.innerHTML
  }
  const pages = nodes.map((nd) => {
    const page = { id: nd.id, title: nd.title, icon: nd.icon || '', parent: null, created: nd.created || nowIso(), blocks: [] }
    if (nd.updated) page.updated = nd.updated
    if (nd.cover) page.cover = nd.cover
    if (nd.by) page.by = C.member(nd.by)
    if (nd.editor) page.editor = { id: C.member(nd.editor), at: page.updated || page.created } // 이 앱에서 고치면 at이 맞지 않아 빠진다(pageEditor)
    if (nd.cms && nd.cms.length) {
      page.comments = nd.cms.map((t) => ({ id: uid('cm'), ...(t.block ? { block: t.block } : null),
        items: t.items.map((c) => ({ id: uid('ci'), text: c.text, created: c.created || nowIso(), ...(c.by ? { by: C.member(c.by) } : null) })) }))
      C.stats.comments += page.comments.reduce((n, t) => n + t.items.length, 0)
    }
    // 제목의 멘션 · 링크 · 서식(page-title.js). 멘션 글자는 함께 들어온 페이지의 제목이 된다(문서에 넣은 뒤 refreshRichTitles가 한 번 더 맞춘다)
    if (nd.kind !== 'db' && Array.isArray(nd.tarr) && nd.tarr.length) {
      const html = fix(notionRich(nd.tarr))
      if (titleHasMarkup(html.replace(/<br>/g, ''))) setTitleHtml(page, html) // 줄바꿈뿐이면 서식이 아니다
    }
    const fixBlock = (b) => { // 템플릿 버튼 안의 블록도
      if (b.type === 'button' && Array.isArray(b.actions)) for (const a of b.actions) if (Array.isArray(a.blocks)) a.blocks.forEach(fixBlock)
      return mapBlockHtml(b, fix)
    }
    page.blocks = nd.blocks.map((b) => normalizeBlock(fixBlock(b), b.id))
    tidyColumns(page.blocks)
    normalizePageLook(page)
    nd.page = page
    return page
  })
  for (const nd of nodes) {
    const par = nd.parentNid ? C.nodes.get(nd.parentNid) : null
    nd.page.parent = par ? par.id : o.parent
  }
  // 부모 순환 끊기(노션의 나무에서는 생기지 않지만 맨 위 항목을 옮기는 처리가 있으니 지켜 둔다)
  const byId = new Map(pages.map((p) => [p.id, p]))
  for (const p of pages) {
    const seen = new Set([p.id])
    for (let q = byId.get(p.parent); q; q = byId.get(q.parent)) { if (seen.has(q.id)) { p.parent = o.parent; break } seen.add(q.id) }
  }
  for (const nd of dbs) {
    for (const rn of nd.rows) { rn.page.props = notionRowProps(C, nd, rn); if (!rn.page.title) rn.page.title = notionTitleOf(rn.raw) }
    for (const p of nd.props) {
      if (p.options) for (const op of p.options) delete op.nid
      if (p.type === 'unique_id') p.next = Math.max(1, ...nd.rows.map((rn) => Number(rn.page.props[p.id]) || 0)) + 1
    }
    nd.page.blocks = []
    const views = (nd.nviews || []).map((nv) => notionViewOf(C, nd, nv)).filter(Boolean)
    nd.page.db = normalizeDb({ props: nd.props, views: views.length ? views : [makeView('table', nd.props)] })
  }
  // 링크된 보기: 첫 탭의 원본 데이터베이스 페이지를 가리키고, 보기 묶음은 블록이 갖는다(다른 원본을 보여 주는 탭은 보기의 db).
  // 원본을 읽지 못한 탭은 빼고, 남은 탭이 없으면 블록을 뺀다(건너뛴 항목에 적었다)
  const srcNode = (sid) => { const t = C.nodes.get(notionId(sid)); return t && t.kind === 'db' && t.page && t.page.db ? t : null }
  for (const nd of nodes) {
    if (!nd.page.blocks.some((b) => b.nlink)) continue
    nd.page.blocks = nd.page.blocks.filter((b) => {
      if (!b.nlink) return true
      const nviews = Array.isArray(b.nviews) ? b.nviews : [], first = b.nlink.map(srcNode).find(Boolean)
      delete b.nlink; delete b.nviews; delete b.nlabel
      if (!first) return false
      const views = []
      for (const nv of nviews) {
        const t = srcNode(nv.data_source_id), v = t && notionViewOf(C, t, nv)
        if (v) { v.db = t.page.id; views.push(v) }
      }
      b.db = views.length ? views[0].db : first.page.id
      b.views = normLinkedViews({ db: b.db, views }, (id) => (pages.find((p) => p.id === id) || { db: { props: [] } }).db.props)
      return true
    })
  }
  C.mem = mem // 이번에 가리킨 노션 사용자 → 구성원 id(notionPeople)
  return pages
}
/** 이번 가져오기가 가리킨 구성원들(notionBuild 뒤에): 이름 · 얼굴 · 이메일은 이번에 안 것으로(모르면 예전 값).
 *  이름을 모르는 사람은 이름 없는 구성원 — 권한을 켜고 다시 가져오면 채워진다 */
function notionPeople(C) {
  const people = [...C.mem].map(([nid, id]) => {
    const u = C.users.get(nid) || {}, old = personById(id) || {}, q = { ...old, id, notion: nid, name: u.name || old.name || '' }
    const av = C.avatars.get(nid) || old.avatar
    if (av) q.avatar = av
    if (u.email || old.email) q.email = u.email || old.email
    return q
  })
  C.stats.people = people.length
  C.stats.nameless = people.filter((q) => !q.name).length // 노션이 이름을 감춘 사람(손님 · 작업 공간을 나간 사람): 요약에서 구성원…으로 안내
  if (people.length && C.noUsers && people.some((q) => !q.name)) C.skipped.push(tt('구성원 — 통합에 사용자 정보 읽기 권한이 없어 이름을 모르는 사람이 있습니다. 노션 통합 설정의 기능에서 “사용자 정보 읽기”를 켜고 다시 가져오면 같은 구성원에 이름이 채워집니다'))
  if (C.cmAttach) C.skipped.push(tt('댓글 첨부 파일 {n}개는 가져오지 않았습니다', { n: C.cmAttach }))
  return people
}
/** 읽은 것을 이 문서의 o.parent 아래에 넣는다 — 실행 취소 한 번. 넣은 첫 페이지 id */
function notionApply(C, o) {
  const pages = notionBuild(C, o)
  if (!pages) return null
  const roots = C.order.filter((nd) => nd.page.parent === o.parent && nd.kind !== 'row')
  const people = notionPeople(C)
  endRun()
  checkpoint()
  putPeople(people)
  Object.assign(S.doc.assets, C.assets)
  let at = S.doc.pages.length
  if (o.parent) { const desc = pageDescendants(o.parent); at = S.doc.pages.indexOf(desc.length ? desc[desc.length - 1] : pageById(o.parent)) + 1 }
  S.doc.pages.splice(at, 0, ...pages)
  if (o.parent) for (const nd of roots) pageById(o.parent).blocks.push(nd.kind === 'db' && !nd.full ? newBlock('database', { db: nd.id }) : newBlock('page', { page: nd.id }))
  touched()
  return roots.length ? roots[0].id : pages[0].id
}

// ---- 실행 ----
/** 고른 맨 위 항목부터 읽고 넣는다. pick: { roots, parent, bodies } → 요약 또는 null(취소 · 실패) */
async function notionRun(C, pick) {
  const target = pageById(pick.parent)
  C.o = { parent: target && !target.db ? target.id : null, bodies: pick.bodies !== false, comments: pick.comments !== false, img: IMPORT_WEBP_LEVELS.includes(pick.img) ? pick.img : 'small' }
  C.budget = DOC_LIMIT.max - docSizeExact() // 이 문서에 더 넣을 수 있는 크기(doc-split.js)
  if (pick.fresh && C.cache) { try { await notionCacheDrop(C.cache) } catch { C.cache = null } } // 처음부터
  C.estK = notionEstimate(C, pick.roots, C.o.bodies)
  C.est = Math.max(1, C.estK.page + C.estK.row)
  C.pick = pick
  await notionRunSave(C, pick)
  const run = importStart(tt('노션에서 가져오는 중'), { onCancel: () => C.ctl.abort(), ...(C.cache ? { label: tt('중단'), stopping: tt('중단하는 중…') } : {}), source: () => notionPreviewSource(C) })
  const prog = run.prog
  C.prog = prog
  let first = null
  try {
    await notionUsers(C)
    for (const r of pick.roots) {
      if (r.kind === 'db') { if (r.nid) await notionDatabase(C, r.nid, null, r.title); else await notionSource(C, r.ds, null, null, '') }
      else await notionPage(C, r.nid, null, r.title, r.obj)
    }
    await notionLinkSources(C)
    await notionSettle(C) // 뒤에서 받던 파일
    await notionAvatars(C)
    const total = C.size + notionTextLen(C)
    if (total > C.budget) first = await notionSplit(C, run, total) // 이 문서에 다 담을 수 없다: 새 문서로 나눠 저장하고 남은 것을 넣는다
    else {
      await prog.set(tt('문서에 넣는 중…'), 0.97)
      Object.assign(C.assets, await notionLoad(C, [...C.afk.keys()]))
      C.o.parent = await importReady(run, C.o.parent)
      first = notionApply(C, C.o)
    }
  } catch (err) {
    if (C.fileErr && (!err || err.name === 'AbortError')) err = C.fileErr // 뒤에서 받던 파일 쪽의 실패가 읽기를 멈췄다
    if (!C.signal.aborted) C.ctl.abort() // 뒤에서 받던 파일도 멈춘다
    importStop(run)
    const kept = !!C.cache // 읽은 것은 남겨 둔다: 다시 가져오면 거기서부터
    if (kept) await notionRunSave(C, pick)
    if (err && err.name === 'AbortError') {
      toast(kept ? tt('노션 가져오기를 중단했습니다. 문서는 바뀌지 않았습니다. 다시 가져오면 중단한 곳부터 이어서 읽습니다') : tt('노션 가져오기를 취소했습니다. 문서는 바뀌지 않았습니다'), 6000)
      return null
    }
    if (err && err.name === 'NotionTooBig') {
      await modal({ title: tt('문서 하나에 담기에는 너무 큽니다'), body: h('div', null,
        h('p', null, tt('가져온 파일이 {size}에 이르러, 문서 하나에 담을 수 있는 크기(약 {max})를 넘기 전에 멈췄습니다. 문서는 바뀌지 않았습니다.', { size: fmtBytes(C.size), max: fmtBytes(C.budget) })),
        h('p', { class: 'x-note' }, tt('그림을 더 줄이도록 고르거나, 맨 위 항목을 나눠 새 문서로 가져오세요.') + (kept ? ' ' + tt('읽은 것은 이 브라우저에 남아 있어 다시 가져오면 이어서 읽습니다.') : ''))) })
      return null
    }
    if (!(err && err.quiet)) console.error(err)
    toast(tt('노션에서 가져오지 못했습니다: {error}', { error: err && err.message ? err.message : err }) + (kept ? ' · ' + tt('다시 가져오면 읽은 곳부터 이어서 합니다') : ''), 8000)
    return null
  }
  if (C.cache) { const c = C.cache; C.cache = null; notionCacheDrop(c).catch(() => { /* 다음에 열 때 오래된 것으로 지운다 */ }).finally(() => c.db.close()) }
  const kinds = (k) => C.order.filter((nd) => nd.kind === k).length
  const s = { pages: kinds('page'), dbs: kinds('db'), rows: kinds('row'), files: C.stats.files, people: C.stats.people || 0, comments: C.stats.comments }
  const got = [s.pages ? tt('페이지 {n}개', { n: s.pages }) : '', s.dbs ? tt('데이터베이스 {n}개({rows})', { n: s.dbs, rows: tt('행 {n}개', { n: s.rows }) }) : '', s.files ? tt('파일 {n}개', { n: s.files }) : '',
    s.people ? tt('구성원 {n}명', { n: s.people }) : '', s.comments ? tt('댓글 {n}개', { n: s.comments }) : ''].filter(Boolean)
  const out = { pages: s.pages, databases: s.dbs, rows: s.rows, files: s.files, people: s.people, comments: s.comments, icons: C.stats.icons, skipped: C.skipped.slice(), requests: C.calls, ...(C.split ? { split: C.split.files.slice() } : {}) }
  const title = got.length ? tt('노션 가져오기 완료') : tt('가져온 것이 없습니다')
  const summary = (folded) => importSummary(title, h('div', null,
    h('p', null, got.length ? tt('가져왔습니다: {items}. 실행 취소(Ctrl+Z) 한 번으로 되돌릴 수 있습니다.', { items: got.join(' · ') }) : tt('가져올 수 있는 페이지를 찾지 못했습니다.')),
    C.split && C.split.files.length ? h('div', { class: 'x-msg' }, h('p', null, (C.split.dir ? tt('문서 하나에 담기에는 커서 새 문서 {n}개로 나눠 ‘{dir}’ 폴더에 저장했습니다.', { n: C.split.files.length, dir: C.split.dir })
      : tt('문서 하나에 담기에는 커서 새 문서 {n}개로 나눠 내려받았습니다.', { n: C.split.files.length })) + ' ' + tt('이 문서에는 옮긴 항목 자리에 그 파일로 가는 링크를 남겼습니다.')),
      h('ul', null, C.split.files.map((x, i) => h('li', null, `${x} · ${fmtBytes(C.split.sizes[i])}`)))) : null,
    C.stats.icons ? h('p', { class: 'x-msg' }, tt('노션 기본 아이콘 {n}개는 비슷한 선 아이콘으로 바꿨습니다. 아이콘을 누르면 다른 아이콘으로 바꿀 수 있습니다.', { n: C.stats.icons })) : null,
    C.stats.nameless && !C.noUsers ? h('p', { class: 'x-msg' }, tt('구성원 {n}명은 노션이 이름을 알려 주지 않아 ‘이름 없는 사용자’로 들어왔습니다(게스트이거나 작업 공간을 나간 사람). 문서 메뉴 › 구성원…에서 이름을 채우면 노션에서 다시 가져와도 그대로 남습니다.', { n: C.stats.nameless })) : null,
    C.skipped.length ? h('details', { class: 'x-skip', open: C.skipped.length <= 8 }, h('summary', null, tt('건너뛴 항목 {n}개', { n: C.skipped.length })),
      h('ul', null, C.skipped.slice(0, 300).map((x) => h('li', null, x)))) : null), first, folded)
  await importFinish(run, { title, first, parent: C.o.parent, summary })
  return out
}

/** 넣을 글(블록 · 속성)의 크기 어림: 자산은 뺀다 */
function notionTextLen(C) {
  let n = 0
  for (const nd of C.order) n += 300 + JSON.stringify(nd.blocks || []).length + (nd.raw && isObj(nd.raw.properties) ? JSON.stringify(nd.raw.properties).length : 0)
  return n
}
/** 다 읽은 것이 이 문서에 다 들어가지 않는다: 새 문서로 옮길 것을 고르게 하고(doc-split.js), 폴더에 나눠 저장한 뒤 남은 것을 넣는다. 넣은 첫 페이지 id.
 *  고르지 않고 닫으면 중단과 같다(읽은 것은 남아 다시 가져오면 바로 여기로 온다) */
async function notionSplit(C, run, total) {
  await run.prog.set(tt('문서 하나에 담기에는 커서 나눌 곳을 고르는 중…'), 0.97)
  run.prog.unfold()
  const pages = notionBuild(C, { parent: null })
  const src = { pages, home: pages[0].id, people: notionPeople(C) } // 구성원: 나눈 문서마다 그 문서가 가리키는 사람만(offidiaSubset)
  const M = splitModel(src, (k) => C.alen.get(k) || 0)
  const plan = await splitPick(M, { mode: 'import', room: C.budget, fixed: 0, size: total, target: Math.max(0, C.budget - DOC_LIMIT.max * (1 - DOC_LIMIT.part)) })
  if (!plan) throw notionAbort()
  const out = await splitWrite(M, plan, { doc: src, from: splitHere(), prog: run.prog, asset: (keys) => notionLoad(C, keys) })
  if (!out) throw notionAbort()
  C.split = out
  await run.prog.set(tt('문서에 넣는 중…'), 0.97)
  const { keep, stubs, away } = splitRest(M, plan, out)
  const list = pages.filter((p) => keep.has(p.id)).map((p) => stubs.get(p.id) || p)
  const sub = splitSubset({ pages: list, home: list[0].id, people: src.people, assets: await notionLoad(C, splitKeys([list, src.people])) }, keep, away, { skipped: [] })
  C.o.parent = await importReady(run, C.o.parent)
  const R = { pages: 0, dbs: 0, rows: 0, templates: 0, emojis: 0, skipped: [], first: null }
  offidiaApply(sub, C.o, R)
  return R.first
}
/** 가져오는 중 미리 보기(importPreview)의 원본: 읽은 노드(C.order) — 하위 페이지 · 데이터베이스 블록은 그 노드로 가는 줄로 */
function notionPreviewSource(C) {
  return {
    assets: C.assets,
    list: () => C.order.map((nd) => ({ id: nd.nid, up: nd.parentNid && C.nodes.has(nd.parentNid) ? nd.parentNid : '', title: nd.title, icon: notionNow(C, nd.icon), kind: nd.kind,
      done: !!nd.done, n: nd.blocks ? nd.blocks.length : 0 })),
    view: (it) => {
      const nd = C.nodes.get(it.id)
      if (!nd || nd.kind === 'db') return []
      const byId = new Map(C.order.map((x) => [x.id, x]))
      return nd.blocks.map((b) => {
        if (b.type === 'page') { const t = byId.get(b.page); return ipvLine(b, (t && t.kind === 'db' ? '🗃️ ' : '📄 ') + (t ? t.title || tt('제목 없음') : tt('하위 페이지')), t && t.nid) }
        if (b.type === 'database') {
          const t = b.nlink ? b.nlink.map((x) => C.nodes.get(x)).find(Boolean) : byId.get(b.db)
          return ipvLine(b, '🗃️ ' + (t ? (t.title || tt('제목 없음')) + (b.nlink ? ' · ' + tt('링크된 보기') : '') : b.nlabel || tt('데이터베이스')), t && t.nid)
        }
        if (typeof b.src === 'string' && b.src.startsWith(NOTION_LATER)) return { ...b, src: notionNow(C, b.src) } // 뒤에서 받는 중인 파일(아직이면 빈 자리)
        if (b.type === 'callout' && b.icon && b.icon.startsWith(NOTION_LATER)) return { ...b, icon: notionNow(C, b.icon) || '💡' }
        return b
      })
    },
    jump: (it, el) => { const a = el.closest('a[data-notion]'); return a ? a.getAttribute('data-notion') : '' },
  }
}
/** 대화상자 흐름: 시크릿 → 고르기 → 가져오기. opt: { parent } */
async function notionImportFlow(opt = {}) {
  if (importBusy()) return null
  if (S.mode !== 'edit') { await enterEdit(); if (S.mode !== 'edit') { toast(tt('가져오려면 편집 모드로 바꾸세요')); return null } }
  let err = ''
  for (;;) {
    const got = await notionTokenDialog(err)
    if (!got) return null
    if (!got.token) { err = tt('내부 통합 시크릿을 넣으세요'); continue }
    const C = notionCtx(got.token)
    C.prog = importProgress(tt('노션에 연결하는 중'), () => C.ctl.abort())
    let me
    try {
      me = await notionReq(C, 'GET', '/users/me')
      lsSet(NOTION_KEY, got.remember ? { token: got.token } : null)
      await notionCacheOpen(C)
      await notionScan(C)
    } catch (e) {
      C.prog.close()
      notionCacheIdle(C)
      if (e && e.name === 'AbortError') return null
      if (e && (e.status === 401 || e.status === 403)) { err = e.message; continue }
      toast(tt('노션에 연결하지 못했습니다: {error}', { error: e && e.message ? e.message : e }), 6000)
      return null
    }
    C.prog.close()
    const pick = await notionPickDialog(C, me, opt)
    if (!pick) { notionCacheIdle(C); return null }
    return notionRun(C, pick)
  }
}
/** 스크립트 API: offidia.importNotion({ token, parent?, bodies?, comments?, images?, only?, resume? }) — 대화상자 없이(진행 창 · 요약은 띄운다).
 *  only: 가져올 노션 페이지 · 데이터베이스 id 목록(없으면 통합이 볼 수 있는 맨 위 항목 전부).
 *  images: 그림 줄이기 'small'(기본) | 'normal' | 'keep'(import-image.js).
 *  resume: false면 지난번에 중단하며 쌓아 둔 응답을 버리고 처음부터(기본은 이어서) */
async function notionImportApi(opt = {}) {
  if (!isObj(opt) || !str(opt.token).trim()) throw new Error(tt('importNotion: token이 필요합니다'))
  if (importBusy()) return null
  if (S.mode !== 'edit') { await enterEdit(); if (S.mode !== 'edit') { toast(tt('가져오려면 편집 모드로 바꾸세요')); return null } }
  const C = notionCtx(str(opt.token).trim())
  C.prog = importProgress(tt('노션에 연결하는 중'), () => C.ctl.abort())
  await notionCacheOpen(C)
  try { await notionScan(C) } catch (e) {
    C.prog.close()
    notionCacheIdle(C)
    if (!(e && e.name === 'AbortError')) toast(tt('노션에 연결하지 못했습니다: {error}', { error: e && e.message ? e.message : e }), 6000)
    return null
  }
  C.prog.close()
  let roots = C.roots
  if (Array.isArray(opt.only)) {
    roots = []
    for (const id of opt.only.map(notionId).filter(Boolean)) {
      const r = C.roots.find((x) => x.nid === id || x.ds === id)
      if (r) roots.push(r)
      else if (C.sources.has(id)) roots.push({ kind: 'db', nid: notionId(C.sources.get(id).parent && C.sources.get(id).parent.database_id), ds: id, title: notionTitleOf(C.sources.get(id)) })
      else if (C.dbIds.has(id)) roots.push({ kind: 'db', nid: id, title: '' })
      else roots.push({ kind: 'page', nid: id, title: notionTitleById(C, id), obj: C.known.get(id) })
    }
  }
  return notionRun(C, { roots, parent: opt.parent || null, bodies: opt.bodies !== false, comments: opt.comments !== false, img: IMPORT_WEBP_LEVELS.includes(opt.images) ? opt.images : 'small', fresh: opt.resume === false })
}

// ---- 대화상자 ----
function notionTokenDialog(err) {
  const saved = lsGet(NOTION_KEY, null), had = isObj(saved) ? str(saved.token) : ''
  const inp = h('input', { type: 'password', class: 'cl-key ni-token', value: had, placeholder: 'ntn_…', autocomplete: 'off', spellcheck: 'false',
    'aria-label': tt('내부 통합 시크릿'), 'data-lpignore': 'true', 'data-1p-ignore': 'true' })
  const keep = h('input', { type: 'checkbox', class: 'ni-keep' })
  keep.checked = !!had
  const body = h('div', { class: 'x-form cl-form ni-form' },
    h('p', { class: 'x-note' }, tt('노션 내보내기 파일 없이, 노션 API로 페이지 · 데이터베이스 · 그림을 바로 가져옵니다. 서버를 거치지 않고 이 브라우저가 노션에 직접 요청합니다.')),
    h('ol', { class: 'cl-steps' },
      h('li', null, h('a', { class: 'cl-link', href: NOTION_HELP, target: '_blank', rel: 'noopener noreferrer' }, tt('노션 통합 관리 열기') + ' ', svgIcon('arrow-up-right')),
        h('p', { class: 'x-note' }, ttParts('새 통합을 만듭니다. 유형은 {type}, 기능은 {cap}만 켜면 됩니다.', { type: h('b', null, tt('내부', null, 'notion')), cap: h('b', null, tt('콘텐츠 읽기')) }))),
      h('li', null, ttParts('가져올 노션 페이지에서 ⋯ › {connect} › 만든 통합을 추가합니다. 그 아래의 하위 페이지와 데이터베이스도 함께 열립니다.', { connect: h('b', null, tt('연결', null, 'notion')) })),
      h('li', null, ttParts('통합의 {secret}을 복사해 아래에 붙여 넣습니다.', { secret: h('b', null, tt('내부 통합 시크릿')) }))),
    err ? h('p', { class: 'cl-keyerr' }, err) : null,
    h('label', { class: 'cl-field' }, tt('내부 통합 시크릿'), inp),
    h('label', { class: 'x-row' }, h('span', null, tt('이 브라우저에 기억')), keep),
    h('p', { class: 'x-note' }, tt('시크릿은 노션 API를 부를 때만 쓰고 HTML 파일 · 내보내기에는 들어가지 않습니다. 기억하면 이 브라우저(localStorage)에만 남습니다.')))
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.target !== inp) return
    e.preventDefault()
    const btn = body.closest('.modal') && body.closest('.modal').querySelector('.acts .primary')
    if (btn) btn.click()
  })
  return modal({ title: tt('노션에서 가져오기'), body, actions: [{ label: tt('취소') }, { label: tt('다음'), primary: true, run: () => ({ token: inp.value.trim(), remember: keep.checked }) }],
    onOpen: ({ el }) => { const m = $('.modal', el); if (m) m.classList.add('cl-modal'); inp.focus(); inp.select() } })
}
function notionPickDialog(C, me, opt) {
  const ws = isObj(me) && isObj(me.bot) ? str(me.bot.workspace_name) : ''
  if (!C.roots.length) {
    return modal({ title: tt('가져올 페이지가 없습니다'), body: h('div', null,
      h('p', null, ws ? tt('통합({ws})이 볼 수 있는 페이지가 없습니다.', { ws }) : tt('통합이 볼 수 있는 페이지가 없습니다.')),
      h('p', { class: 'x-note' }, tt('가져올 노션 페이지에서 ⋯ › 연결 › 만든 통합을 추가한 뒤 다시 시도하세요.'))) }).then(() => null)
  }
  const saved = lsGet(NOTION_OPT_KEY, {}), cur = curPage(), run = C.cache && C.cache.run
  const was = run && Array.isArray(run.roots) ? new Set(run.roots) : null // 지난번에 중단한 가져오기의 고른 것
  const boxes = C.roots.map((r) => h('input', { type: 'checkbox', checked: was ? was.has(notionRootKey(r)) : true }))
  const all = h('input', { type: 'checkbox', checked: true, 'aria-label': tt('모두 선택') })
  const count = h('span', null)
  const paint = () => { const n = boxes.filter((b) => b.checked).length; count.textContent = tt('{n} / {total}개 고름', { n, total: boxes.length }); all.checked = n === boxes.length; all.indeterminate = n > 0 && n < boxes.length }
  all.addEventListener('change', () => { for (const b of boxes) b.checked = all.checked; paint() })
  for (const b of boxes) b.addEventListener('change', paint)
  paint()
  const list = h('div', { class: 'ni-list' }, C.roots.map((r, i) => h('label', { class: 'ni-item' }, boxes[i],
    h('span', { class: 'ni-ic' }, iconNode(r.icon || (r.kind === 'db' ? 'icon:table' : defaultPageIcon()))),
    h('span', { class: 'ni-name' }, r.title || tt('제목 없음')),
    h('span', { class: 'ni-kind' }, r.kind === 'db' ? tt('데이터베이스') : tt('페이지', null, 'kind')))))
  const where = h('select', null, h('option', { value: '' }, tt('최상위 페이지로')), cur && !cur.db ? h('option', { value: cur.id }, tt('“{title}”의 하위 페이지로', { title: cur.title || tt('제목 없음') })) : null)
  where.value = opt.parent && cur && opt.parent === cur.id && !cur.db ? cur.id : ''
  const bodies = h('input', { type: 'checkbox' }), comments = h('input', { type: 'checkbox' })
  bodies.checked = run ? run.bodies !== false : saved.bodies !== false
  comments.checked = run ? run.comments !== false : saved.comments !== false
  const img = h('select', { class: 'ni-img' }, h('option', { value: 'small' }, tt('WebP로 줄이기(권장)')), h('option', { value: 'normal' }, tt('WebP로 조금 줄이기')), h('option', { value: 'keep' }, tt('줄이지 않기')))
  img.value = run && IMPORT_WEBP_LEVELS.includes(run.img) ? run.img : IMPORT_WEBP_LEVELS.includes(saved.img) ? saved.img : 'small'
  const resume = h('input', { type: 'checkbox', class: 'ni-resume', checked: true })
  const when = run ? new Date(Number(run.upd)).toLocaleString(UI_DATE_LOCALE, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
  const body = h('div', { class: 'x-form cl-form ni-form' },
    h('p', { class: 'x-note' }, (ws ? `${ws} · ` : '') + tt('통합이 볼 수 있는 맨 위 항목 {n}개입니다. 고른 항목의 하위 페이지 · 데이터베이스 · 그림까지 함께 가져옵니다.', { n: C.roots.length })),
    run ? h('div', { class: 'ni-again' },
      h('p', null, tt('{when}에 중단한 가져오기가 있습니다.', { when }) + (run.n > 0 && run.est > 0 ? ' ' + tt('{n} / {total}개까지 읽었습니다.', { n: Math.min(run.n, run.est).toLocaleString(UI_LOCALE), total: run.est.toLocaleString(UI_LOCALE) }) : '')
        + ' ' + tt('읽어 둔 응답 {res}개 · 파일 {files}개를 다시 쓰고 중단한 곳부터 이어서 읽습니다.', { res: C.cache.res.toLocaleString(UI_LOCALE), files: C.cache.files.size.toLocaleString(UI_LOCALE) })),
      h('label', { class: 'x-row' }, h('span', null, tt('이어서 가져오기')), resume)) : null,
    h('label', { class: 'x-row ni-all' }, count, all),
    list,
    h('label', { class: 'x-row' }, h('span', null, tt('넣을 곳')), where),
    h('label', { class: 'x-row' }, h('span', null, tt('데이터베이스 행의 본문도 가져오기')), bodies),
    h('label', { class: 'x-row' }, h('span', null, tt('댓글도 가져오기'), h('small', { class: 'ni-sub' }, tt('노션은 블록마다 따로 물어야 댓글을 주므로 오래 걸립니다'))), comments),
    h('label', { class: 'x-row' }, h('span', null, tt('그림'), h('small', { class: 'ni-sub' }, tt('문서에 담기 전에 WebP로 다시 굽습니다. 움직이는 GIF도 모든 장면을 살립니다'))), img),
    h('p', { class: 'x-note' }, C.cache ? tt('노션은 통합마다 초당 요청 수를 제한합니다. 페이지가 많으면 오래 걸릴 수 있습니다. 중간에 중단해도 문서는 바뀌지 않고, 읽은 내용은 이 브라우저에 남아 다음에 이어서 가져올 수 있습니다.')
      : tt('노션은 통합마다 초당 요청 수를 제한합니다. 페이지가 많으면 몇 분 걸릴 수 있고, 중간에 취소하면 문서는 바뀌지 않습니다.')))
  return modal({ title: tt('노션에서 가져올 항목'), body, actions: [{ label: tt('취소') }, { label: tt('가져오기'), primary: true, run: () => {
    const roots = C.roots.filter((_, i) => boxes[i].checked)
    if (!roots.length) { toast(tt('가져올 항목을 고르세요')); return null }
    lsSet(NOTION_OPT_KEY, { bodies: bodies.checked, comments: comments.checked, img: img.value })
    return { roots, parent: where.value || null, bodies: bodies.checked, comments: comments.checked, img: img.value, fresh: !!run && !resume.checked }
  } }], onOpen: ({ el }) => { const m = $('.modal', el); if (m) m.classList.add('cl-modal', 'ni-modal') } })
}
