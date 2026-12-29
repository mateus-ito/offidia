// ===================================================================
// 클라우드 저장: Dropbox · Google Drive에 이 문서를 실시간으로 저장한다 (서버 없음)
// ===================================================================
// 브라우저가 클라우드 API를 직접 부른다. 로컬 동기화 프로그램도, 따로 띄우는 서버도 쓰지 않는다.
// · file:// 로 연 페이지에서도 된다. 두 곳 모두 Origin null 요청에 CORS를 열어 두었고, 로그인도 등록된
//   주소(리다이렉트)가 필요 없는 방식을 쓴다: Dropbox는 PKCE + 코드 붙여넣기, Google은 기기 코드(google.com/device).
// · 저장 엔진(sync-file.js)은 그대로 쓴다. 클라우드 파일을 "파일 핸들처럼 생긴 것"(cloudHandle)으로 감싸 F.handle에 꽂는다.
//   다른 점은 셋이다. 스탬프가 서버의 버전(rev)이고, 쓰기가 "마지막으로 본 버전일 때만"이라 그 사이 다른 기기가
//   저장했으면 ConflictError → 기존 충돌 처리로 간다. 저장 · 감시 간격(CLOUD_PACE)이 로컬보다 느긋하다.
// · 클라우드에는 로컬과 같은 완전한 offidia HTML을 둔다(내려받아 바로 열 수 있다). 연결된 동안은 클라우드에만 쓴다.
//   "이 HTML 파일에도 저장"을 켜면 같은 내용을 지금 연 HTML 파일에도 쓴다(cloud-mirror.js). 저장 대상 · 충돌 판단은 그대로 클라우드다.
// · 앱 등록: 공급자마다 한 번 앱을 등록해 키를 얻는다. CLOUD_BUILTIN에 적어 두면 쓰는 사람은 로그인만 하면 되고,
//   비워 두면 연결 대화상자에서 넣는다(이 브라우저의 localStorage). Google의 클라이언트 보안 비밀은
//   "TV 및 입력 제한 기기" 유형의 값이라 원래 비밀로 지킬 수 없다는 전제다(Google 문서도 그렇게 본다).
// · 저장 자리(localStorage. 문서 · 저장 파일 · 내보내기에는 들어가지 않는다):
//     offidia:cloud-apps            { dropbox: { appKey }, gdrive: { clientId, clientSecret } } — 대화상자에서 넣은 앱 키
//     offidia:cloud-auth:<공급자>    { refresh, access, exp, account } — 로그인 토큰
//     offidia:cloud-link:<시작 docId> { p, id, name, auto?, mirror?, ahead?, fp? } — 이 HTML 파일로 열면 이어 붙을 클라우드 파일.
//       HTML 파일마다 따로 남긴다: 실제로 읽는 자리는 뒤에 이 파일 위치의 표가 붙은 것이 먼저다(linkRead).
//       시작 docId는 부팅 때 문서의 것(cloudHome)이다. 클라우드에서 다른 문서를 열어도 이 파일을 다시 열면 그 문서로 이어진다.
//       auto: 열 때 묻지 않고 잇는다(띠에서 "다음부터 묻지 않고 연결"을 골랐다). 없으면 열 때마다 먼저 묻는다.
//       mirror: 이 HTML 파일에도 함께 저장한다 · ahead: 이 HTML 파일에 클라우드에 아직 없는 내용이 있다 · fp: 이 HTML 파일에 마지막으로 쓴 문서의 지문(cloud-mirror.js).
//   file:// 로 연 HTML들은 저장소를 함께 쓴다(Chrome). 그래서 권한을 가장 좁게 받는다:
//   Dropbox는 App folder(앱 폴더만), Google은 drive.file(offidia가 만든 파일만).
const CLOUD_BUILTIN = { dropbox: { appKey: '' }, gdrive: { clientId: '', clientSecret: '' } }
const CLOUD = {} // 공급자: cloud-dropbox.js · cloud-gdrive.js가 채운다
// 저장 · 감시 간격(ms): 저장마다 파일 전체를 올리고, 감시도 요청 한 번이라 로컬(LOCAL_PACE)보다 느긋하게 둔다
const CLOUD_PACE = { write: 1500, max: 6000, again: 1500, retry: 5000, poll: 4000 }
const CLOUD_TIMEOUT = 20000, CLOUD_UPLOAD_TIMEOUT = 120000
const CLOUD_APPS_KEY = 'offidia:cloud-apps'
let cloudHome = '' // 부팅 때 문서의 docId (boot에서 정한다)
let cloudResuming = null
// 이어 둔 곳의 기록(cloud-link · dav-link)은 HTML 파일마다 따로 남긴다. 사본은 docId가 같고 file:// 로 연 파일들은 저장소를 함께 쓰므로,
// docId 자리 하나만 쓰면 나중에 이은 파일이 앞 파일의 기록을 덮어 다른 파일의 클라우드 파일을 보이고 거기에 이었다.
// · <열쇠>:<이 파일 위치의 표> — 이 파일의 기록. false면 이 파일에서 연결을 잊었다(같은 docId의 다른 파일 기록을 따라가지 않는다)
// · <열쇠> — 마지막으로 남긴 기록. 이 파일의 기록이 없을 때만 본다(옮기거나 이름을 바꾼 파일 · 내려받은 사본 · 예전 버전이 남긴 기록)
const LINK_AT = ':' + cyrb53(location.origin + location.pathname).toString(36)
/** 이 파일의 기록이 아직 없어 마지막 기록(다른 HTML 파일의 것일 수 있다)을 본다 */
const linkBorrowed = (k) => lsGet(k + LINK_AT, null) === null
function linkRead(k) { const own = lsGet(k + LINK_AT, null); return own !== null ? own : lsGet(k, null) }
const linkSame = (a, b) => isObj(a) && isObj(b) && a.p === b.p && a.id === b.id && a.url === b.url
/** 이 파일의 기록을 남긴다. l이 null이면 잊는다: 다른 파일이 다른 곳에 이어 남긴 기록은 건드리지 않는다 */
function linkWrite(k, l) {
  const old = linkRead(k)
  lsSet(k + LINK_AT, l || false)
  if (l || linkSame(old, lsGet(k, null))) lsSet(k, l)
}
const cloudLinkKey = () => 'offidia:cloud-link:' + (cloudHome || S.doc.docId)
const cloudAuthKey = (id) => 'offidia:cloud-auth:' + id

function cloudError(name, message) { const e = new Error(message); e.name = name; return e }
const cloudErrMsg = (e) => (e && e.message) || String(e)

// ---- 앱 키 ----
/** 공급자의 앱 설정: 코드에 적힌 값이 먼저, 없으면 이 브라우저에 넣은 값 */
function cloudApp(id) {
  const saved = lsGet(CLOUD_APPS_KEY, null), mine = isObj(saved) && isObj(saved[id]) ? saved[id] : {}, out = {}
  for (const f of CLOUD[id].fields) out[f.key] = str(CLOUD_BUILTIN[id] && CLOUD_BUILTIN[id][f.key]).trim() || str(mine[f.key]).trim()
  return out
}
const cloudBuiltin = (id) => CLOUD[id].fields.every((f) => !!str(CLOUD_BUILTIN[id] && CLOUD_BUILTIN[id][f.key]).trim())
const cloudReady = (id) => { const a = cloudApp(id); return CLOUD[id].fields.every((f) => !!a[f.key]) }
/** 대화상자에서 넣은 앱 키를 저장한다. 값이 바뀌면 그 앱으로 받은 로그인은 쓸 수 없으니 지운다 */
function cloudSaveApp(id, vals) {
  if (cloudBuiltin(id)) return
  const before = JSON.stringify(cloudApp(id))
  const raw = lsGet(CLOUD_APPS_KEY, null), all = isObj(raw) ? raw : {}, v = {}
  for (const f of CLOUD[id].fields) { const s = str(vals[f.key]).trim(); if (s) v[f.key] = s }
  if (Object.keys(v).length) all[id] = v; else delete all[id]
  lsSet(CLOUD_APPS_KEY, Object.keys(all).length ? all : null)
  if (JSON.stringify(cloudApp(id)) !== before) cloudSetAuth(id, null)
}

// ---- 로그인 토큰 ----
function cloudAuth(id) { const a = lsGet(cloudAuthKey(id), null); return isObj(a) && typeof a.refresh === 'string' && a.refresh ? a : null }
function cloudSetAuth(id, a) { lsSet(cloudAuthKey(id), a) }
const cloudRefreshing = {}
/** 쓸 수 있는 접근 토큰. 만료가 1분 안이거나 force면 갱신 토큰으로 새로 받는다(동시에 부르면 한 번만) */
async function cloudAccess(id, force = false) {
  const a = cloudAuth(id)
  if (!a) throw cloudError('NotAllowedError', tt('{service}에 로그인하지 않았습니다', { service: CLOUD[id].name }))
  if (!force && a.access && a.exp > Date.now() + 60000) return a.access
  if (!cloudRefreshing[id]) {
    const p = (async () => {
      try {
        const t = await CLOUD[id].refresh(cloudApp(id), a.refresh)
        const cur = cloudAuth(id) || a
        cloudSetAuth(id, { ...cur, access: t.access, exp: t.exp, ...(t.refresh ? { refresh: t.refresh } : null) })
        return t.access
      } catch (e) {
        if (e && e.name === 'NotAllowedError') cloudSetAuth(id, null) // 갱신 토큰이 취소 · 만료됐다: 다시 로그인해야 한다
        throw e
      }
    })()
    cloudRefreshing[id] = p
    const clear = () => { if (cloudRefreshing[id] === p) delete cloudRefreshing[id] }
    p.then(clear, clear)
  }
  return cloudRefreshing[id]
}
/** 토큰을 붙여 요청한다. 401이면 토큰을 한 번 새로 받아 다시 보낸다. req: (token) => cloudFetch(...) */
async function cloudCall(id, req) {
  let res = await req(await cloudAccess(id))
  if (res.status === 401 && !CLOUD[id].fatal401(res)) res = await req(await cloudAccess(id, true))
  if (res.status === 401) throw cloudError('NotAllowedError', tt('{service} 권한이 없습니다', { service: CLOUD[id].name }) + (CLOUD[id].errText(res) ? ` (${CLOUD[id].errText(res)})` : ''))
  return res
}
const cloudAborted = () => cloudError('AbortError', tt('클라우드 연결을 중단했습니다'))
/**
 * 시간 제한이 있는 fetch. 본문까지 읽어 { status, ok, headers, body, json() }를 돌려준다. 연결 실패는 NetworkError.
 * signal: 사용자가 [중단]을 누르면 끊는다(AbortError). 내려받는 중이어도 바로 멈춘다.
 * as: 'blob'이면 성공한 응답의 본문을 Blob으로(큰 문서 — 글 하나의 상한을 넘을 수 있다). 실패한 응답은 언제나 글이다.
 * progress: 올리기에서 보낸 바이트를 progress(loaded, total)로 알린다(저장 진행 — sync-progress.js). 이때는 XMLHttpRequest로 보내고,
 *   시간 제한은 마지막 진행부터 잰다. 내려받기(본문이 없는 요청)에서는 받은 바이트를 알린다(size: 미리 아는 크기 — readBody).
 */
async function cloudFetch(url, opt = {}) {
  const { timeout = CLOUD_TIMEOUT, signal, as, progress, size, ...rest } = opt
  if (signal && signal.aborted) throw cloudAborted()
  const done = (status, ok, headers, body) => ({ status, ok, headers, body, json() { try { return typeof body === 'string' ? JSON.parse(body) : null } catch { return null } } })
  const netErr = (timedOut) => cloudError('NetworkError', timedOut ? tt('클라우드가 응답하지 않습니다(시간 초과)') : tt('클라우드에 연결할 수 없습니다(네트워크를 확인하세요)'))
  // 올리기에 progress(loaded, total)가 있으면: 보낸 만큼을 알리고, 올라가는 동안에는 시간 제한을 늦춘다(sync-progress.js의 xhrSend)
  if (progress && rest.body != null) {
    let r
    try { r = await xhrSend(url, { ...rest, timeout, signal, progress }) } catch (e) { if (e && e.name === 'AbortError') throw cloudAborted(); throw netErr(e && e.name === 'TimeoutError') }
    return done(r.status, r.ok, r.headers, r.body)
  }
  // 내려받기에 progress가 있으면 본문을 조각으로 읽으며 받은 만큼을 알리고, 시간 제한은 마지막 조각부터 잰다(readBody). size: 미리 아는 크기
  const ctl = new AbortController(), stop = () => ctl.abort()
  let timer = 0
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(), timeout) }
  arm()
  if (signal) signal.addEventListener('abort', stop)
  try {
    const r = await fetch(url, { ...rest, signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
    return done(r.status, r.ok, r.headers, r.ok && progress ? await readBody(r, { as, total: size, progress, alive: arm })
      : as === 'blob' && r.ok ? await r.blob() : await r.text())
  } catch (e) {
    if (signal && signal.aborted) throw cloudAborted()
    throw netErr(e && e.name === 'AbortError')
  } finally { clearTimeout(timer); if (signal) signal.removeEventListener('abort', stop) }
}
// PKCE(RFC 7636): 브라우저 안에서 비밀키 없이 로그인 코드를 토큰으로 바꾼다
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
function pkceVerifier() { const a = new Uint8Array(32); crypto.getRandomValues(a); return b64url(a) }
async function pkceChallenge(v) { return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)))) }
const utf8Len = (s) => (typeof s === 'string' ? new TextEncoder().encode(s).length : s.size) // 글이면 UTF-8 바이트 수, Blob이면 크기

// ---- 클라우드 파일 = 파일 핸들처럼 생긴 것 ------------------------------------------------
// sync-file.js · sync-connect.js가 쓰는 모양: name, getFile() → { name, size, lastModified, rev, text(), blob() },
// queryPermission/requestPermission, 그리고 클라우드만의 save(data, stamp, onProgress) → 새 파일 정보. data는 글이나 Blob(큰 문서 — core-fileformat.js의 docOutData).
// onProgress(sent, total): 올린 바이트(저장 진행 — sync-progress.js).
// ref: { id, name, path? } — 공급자가 파일을 가리키는 값. 정보를 받을 때마다 이름 · 경로를 새로 고친다(다른 곳에서 바꿨을 수 있다).
// signal: 다시 잇는 동안의 [중단](cloudResume). 끊기면 읽기가 AbortError로 멈춘다. 이은 뒤에는 null로 둔다(저장 · 감시와는 상관없다).
// onStep('stat' | 'read', size, prog): 지금 하는 일(띠의 진행 표시). 내려받는 동안에는 prog(받은 비율 · 남은 시간 — sync-progress.js)도 준다
function cloudHandle(id, ref, signal = null) {
  const P = CLOUD[id]
  const live = () => { if (hd.signal && hd.signal.aborted) throw cloudAborted() }
  const hd = {
    kind: 'file', cloud: id, ref: { id: ref.id, name: ref.name || '', ...(ref.path ? { path: ref.path } : null) }, name: ref.name || '', pace: CLOUD_PACE,
    signal, onStep: null,
    note(m) { if (m && m.name) hd.name = hd.ref.name = m.name; if (m && m.path) hd.ref.path = m.path; return m },
    async queryPermission() { return cloudAuth(id) ? 'granted' : 'prompt' },
    async requestPermission() { return cloudAuth(id) ? 'granted' : 'denied' },
    async getFile() {
      live(); if (hd.onStep) hd.onStep('stat')
      const m = hd.note(await P.stat(hd.ref, hd.signal)); live()
      // 내려받은 내용의 버전으로 스탬프를 맞춘다(정보를 본 뒤 내려받기 전에 또 바뀌었을 수 있다). as: 'blob'이면 Blob으로(readDocFile이 큰 파일을 조각으로 읽는다)
      // 받는 동안 받은 비율 · 남은 시간을 보인다(띠 · 상태 표시 · 알림 — sync-progress.js의 loadTracker)
      const read = async (as) => {
        live(); if (hd.onStep) hd.onStep('read', m.size)
        const prog = loadTracker(hd, m.size)
        let r
        try { r = hd.note(await P.read(hd.ref, m, hd.signal, as, (sent, total) => prog.progress(sent, total))) } finally { prog.stop() }
        live()
        file.rev = r.rev; file.size = r.size; file.lastModified = r.modified; return r.text
      }
      const file = { name: hd.name, size: m.size, lastModified: m.modified, rev: m.rev, text: () => read(), blob: () => read('blob') }
      return file
    },
    async save(data, stamp, onProgress) {
      const m = hd.note(await P.write(hd.ref, data, stamp && stamp.r, onProgress))
      return { name: hd.name, size: m.size, lastModified: m.modified, rev: m.rev }
    },
  }
  return hd
}

// ---- 이 HTML 파일이 이어 붙을 클라우드 파일 ----
function cloudLink() { const l = linkRead(cloudLinkKey()); return isObj(l) && CLOUD[l.p] && typeof l.id === 'string' && l.id ? l : null }
/** 이 HTML 파일이 이어 붙을 파일로 기억한다. auto를 주지 않으면 같은 파일일 때 원래 값(열 때 묻지 않고 잇기)을 그대로 둔다.
 *  같은 파일이면 이 HTML 파일에도 함께 저장하기(mirror)와 이 파일이 앞서 있다는 표시(ahead) · 이 파일의 지문(fp)도 그대로 둔다(cloud-mirror.js) */
function cloudRemember(hd, auto) {
  const old = cloudLink(), same = !!(old && old.p === hd.cloud && old.id === hd.ref.id)
  const on = auto != null ? !!auto : !!(same && old.auto)
  linkWrite(cloudLinkKey(), { p: hd.cloud, id: hd.ref.id, name: hd.name, ...(hd.ref.path ? { path: hd.ref.path } : null), ...(on ? { auto: true } : null),
    ...(same && old.mirror ? { mirror: true } : null), ...(same && old.ahead ? { ahead: true } : null), ...(same && old.fp ? { fp: old.fp } : null) })
}
function cloudSetAuto(on) {
  const l = cloudLink()
  if (!l) return
  const { auto, ...rest } = l
  linkWrite(cloudLinkKey(), on ? { ...rest, auto: true } : rest)
}
function cloudForget() {
  linkWrite(cloudLinkKey(), null); mirrorForgetCarried()
  for (const k of cloudCarried) linkWrite(k, null)
  cloudCarried.clear()
}
// 지금 문서를 담아 새로 쓴 HTML 파일(업데이트 적용 · 새 버전 사본)을 열면 부팅 docId는 지금 문서의 것이다. 클라우드에서 이 파일과 다른 문서를
// 불러온 채면(다른 기기에서 만든 클라우드 파일에 처음 이었다) 그 docId 자리에는 이어 둔 파일이 없어, 업데이트한 파일을 다시 열면 클라우드 연결이 끊겼다.
// 그래서 이어 둔 클라우드 파일을 그 docId 자리에도 남긴다(함께 저장의 mirrorCarry와 같은 일). 이번에 남긴 자리는 연결을 잊을 때 함께 걷는다
const cloudCarried = new Set()
function cloudLinkCarry() {
  const l = cloudLink(), docId = S.doc.docId
  if (!l || !(F.handle && F.handle.cloud) || !docId) return
  const k = 'offidia:cloud-link:' + docId
  linkWrite(k, l) // docId가 그대로여도 다시 남긴다: 다른 자리에 내려받은 사본은 마지막 기록을 보는데, 그사이 다른 파일이 덮었을 수 있다
  if (docId !== cloudHome) cloudCarried.add(k)
}
// 앱이 스스로 이 탭을 다시 열 때(업데이트 적용 · 언어 바꾸기): 그때 클라우드에 이어져 있었으면 다시 연 뒤 묻지 않고 잇는다.
// 사용자가 파일을 새로 연 것이 아니다. 띠에서 다시 물으면 업데이트 뒤 연결이 끊긴 것으로 보였다. 이 탭(sessionStorage)에 한 번만 남긴다
const CLOUD_REOPEN_KEY = 'offidia:cloud-reopen'
let cloudReopen = (() => {
  try { const v = sessionStorage.getItem(CLOUD_REOPEN_KEY); sessionStorage.removeItem(CLOUD_REOPEN_KEY); return v ? JSON.parse(v) : null } catch { return null }
})()
/** 다시 열기 바로 전에 부른다: 지금 클라우드에 이어져 있으면 다시 연 뒤 같은 클라우드 파일에 묻지 않고 잇게 남긴다 */
function cloudReopenMark() {
  const hd = F.handle
  if (!hd || !hd.cloud) return
  try { sessionStorage.setItem(CLOUD_REOPEN_KEY, JSON.stringify({ p: hd.cloud, id: hd.ref.id })) } catch { /* 다시 열면 띠에서 묻는다 */ }
}

// ---- 다시 잇기: 묻기 · 진행 · 중단 ----------------------------------------------------------
// 이으면 화면이 클라우드의 내용으로 바뀐다. 그래서 열 때 말없이 잇지 않는다:
// · 처음에는 위쪽 띠에서 묻는다(cloudAskBar). "다음부터 묻지 않고 연결"을 고르고 이으면 link.auto를 남겨, 다음부터는 묻지 않는다.
//   앱이 스스로 다시 연 것(업데이트 적용 · 언어 바꾸기)이고 그 전에 이어져 있었으면 묻지 않고 잇는다(cloudReopenMark).
// · 잇는 동안에는 띠에 무엇을 하는지(파일 확인 · 내려받기)와 [중단]을 보인다(cloudBusyBar). 중단하면 받던 요청도 끊는다.
//   자동으로 잇던 것을 중단하면 auto를 지운다: 다음에 열 때는 다시 묻는다.
// · 묻지 않고 잇다가 못 이으면(로그인 만료 · 오프라인 …) 띠에 이유와 [다시 시도]를 남긴다(cloudFailBar).
let cloudDeclined = false // 이번에 "나중에" · [중단] · 닫기를 골랐다: 다시 온라인이 돼도 저절로 잇지 않는다
let cloudWantEdit = false // 열 때 편집 모드였다: 이으면 편집 모드로 돌아간다
/** 열 때(부팅 · 임시본을 고른 뒤): 이어 둔 클라우드 파일이 있으면 묻는다. 자동 연결을 허락했거나 앱이 다시 연 것이면 묻지 않고 잇는다 */
function cloudStartup(wantEdit = false, interactive = false) {
  const link = cloudLink()
  if (!link || F.handle || cloudDraftPending()) return
  cloudWantEdit = wantEdit
  const again = !!cloudReopen && cloudReopen.p === link.p && cloudReopen.id === link.id // 앱이 다시 열기 전에 이 파일에 이어져 있었다(cloudReopenMark)
  cloudReopen = null
  if (link.auto) void cloudResume(interactive, { auto: true })
  else if (again) void cloudResume(interactive) // 자동 연결을 허락한 것은 아니다: [중단]해도 설정은 그대로
  else cloudAskBar(link)
}

/**
 * 기억해 둔 클라우드 파일에 다시 잇는다. 띠에 진행 상황과 [중단]을 보인다.
 * interactive: 사용자가 고른 연결이라 로그인 · 충돌 대화상자를 띄워도 된다. 아니면 묻지 않고, 못 이으면 띠에 이유를 남긴다.
 * 이 파일에서 직접 이은 것이라 클라우드의 문서가 다른 문서여도(다른 기기에서 처음 연 경우) 저장 안 된 변경이 없으면 불러온다.
 * opt.auto: 묻지 않고 잇는 자동 연결이다(중단하면 다음부터 묻는다) · opt.setAuto: 이으면 자동 연결을 이 값으로 바꾼다.
 * 돌려주는 값: true 연결됨 · false 못 이음 · null 사용자가 중단함
 */
function cloudResume(interactive, opt = {}) {
  const link = cloudLink()
  if (!link || F.handle) return Promise.resolve(!!(F.handle && F.handle.cloud))
  if (cloudDraftPending()) return Promise.resolve(false) // 임시본을 어떻게 할지 먼저 고른다(이으면 클라우드 내용으로 바뀐다)
  if (cloudResuming) return cloudResuming.done
  const job = { link, interactive, auto: !!opt.auto, setAuto: opt.setAuto, ctl: new AbortController(), stop: null, done: null }
  // [중단]은 기다리지 않고 바로 끝낸다(토큰을 새로 받는 중이라도). 늦게 끝난 요청은 끊긴 신호를 보고 손대지 않는다
  job.done = Promise.race([cloudResumeRun(job), new Promise((r) => { job.stop = () => r(null) })])
  cloudResuming = job
  const clear = () => { if (cloudResuming === job) cloudResuming = null }
  job.done.then(clear, clear)
  return job.done
}
async function cloudResumeRun(job) {
  const { link, interactive } = job, P = CLOUD[link.p], sig = job.ctl.signal
  const fail = (msg, login = false) => { if (!sig.aborted) cloudFailBar(link, msg, login); return false }
  const quiet = (r) => { if (!sig.aborted) cloudBarHide(); return r }
  // 로그인부터 다시: 연결 대화상자로 넘긴다. 이으면 띠에서 고른 것(묻지 않기 · 편집 모드)을 마저 한다
  const relogin = async () => {
    quiet()
    const ok = await cloudConnectFlow(link, sig)
    if (ok) cloudResumed(job)
    return quiet(ok)
  }
  if (!cloudReady(link.p) || !cloudAuth(link.p)) {
    if (interactive) return relogin()
    return fail(tt('{service}에 다시 로그인해야 합니다', { service: P.name }), true)
  }
  const hd = cloudHandle(link.p, link, sig)
  hd.onStep = (step, size, prog) => cloudBusyBar(link, step, size, prog)
  cloudBusyBar(link, 'stat')
  try { await hd.getFile() } catch (e) {
    if (sig.aborted) return null
    if (e && e.name === 'NotAllowedError') {
      if (interactive) return relogin()
      return fail(tt('{service} 로그인이 만료되었습니다', { service: P.name }), true)
    }
    if (e && e.name === 'NotFoundError') { quiet(); cloudForget(); toast(tt('{service}에서 이어 둔 파일({name})을 찾을 수 없어 연결을 지웠습니다', { service: P.name, name: link.name }), 6000); return false }
    if (interactive) { quiet(); toast(cloudErrMsg(e), 5000); return false }
    return fail(cloudErrMsg(e))
  }
  if (sig.aborted) return null
  if (F.handle) return quiet(false) // 기다리는 동안 다른 연결이 생겼다
  const before = S.doc // 클라우드의 내용을 불러오면 문서가 바뀐다(adopt → applyDisk)
  const ok = await adopt(hd, interactive, true)
  hd.signal = null; hd.onStep = null // 여기부터는 저장 · 감시: [중단]과 상관없다
  if (!ok) {
    if (sig.aborted) return null
    if (interactive) return quiet(false) // adopt가 이유를 알렸다
    return fail(tt('확인할 것이 있어 바로 잇지 못했습니다'))
  }
  quiet() // 대개 adopt가 이미 걷었다(disconnect)
  cloudRemember(hd)
  const changed = S.doc !== before
  toast(changed ? tt('{target}의 최신 내용을 불러왔습니다', { target: handleLabel(hd) }) : tt('{target}에 연결했습니다', { target: handleLabel(hd) }), 3500)
  cloudResumed(job)
  void mirrorResume(interactive) // 이 HTML 파일에도 함께 저장하기로 해 두었으면 다시 켠다(cloud-mirror.js)
  if (S.doc.docId !== cloudHome && !bannerKind()) checkDraft() // 다른 문서를 불러왔다: 그 문서의 임시본도 살핀다
  return true
}
/** 다시 이은 뒤: 띠에서 고른 "다음부터 묻지 않고 연결"을 남기고, 열 때 편집 모드였으면 돌아간다 */
function cloudResumed(job) {
  if (job.setAuto != null) cloudSetAuto(job.setAuto)
  cloudDeclined = false
  if (cloudWantEdit) { cloudWantEdit = false; if (S.mode !== 'edit') setMode('edit') }
}
/** 띠의 [중단]: 잇던 것을 멈추고 지금 화면(이 파일의 내용)에 머문다 */
function cloudStop(announce = true) {
  const job = cloudResuming
  if (!job) return
  job.ctl.abort(); job.stop()
  cloudDeclined = true; cloudWantEdit = false
  cloudBarHide()
  if (job.auto) cloudSetAuto(false)
  if (announce) toast(job.auto ? tt('클라우드 연결을 중단했습니다. 다음에 열 때는 연결할지 먼저 묻습니다.') : tt('클라우드 연결을 중단했습니다'), job.auto ? 5000 : 3500)
}
/** 임시본 복구 띠가 떠 있다(아직 고르지 않았다) · 띄우려고 읽는 중이다 */
const cloudDraftPending = () => bannerKind() === 'draft' || !!DRAFT.loading
/** 임시본 안내(checkDraft)에서 고른 뒤: 열 때처럼 묻는다(자동 연결이면 잇는다). 복구했으면 저장 안 된 변경이 있으니 물어 가며 잇는다 */
function cloudAfterDraft(restored) {
  p2pAfterDraft() // 기억한 기기 간 동기화 방에도 이제 잇는다(sync-p2p.js)
  if (!F.handle && cloudLink()) cloudStartup(false, restored)
}
// 오프라인이라 자동 연결을 하지 못했으면, 다시 온라인이 될 때 잇는다(자동 연결일 때만 · 이번에 거절했으면 잇지 않음)
addEventListener('online', () => {
  const link = S.doc && ui.banner && !F.handle && !cloudDeclined && cloudLink()
  if (link && link.auto && (!bannerKind() || bannerKind() === 'cloud-fail')) void cloudResume(false, { auto: true })
})
