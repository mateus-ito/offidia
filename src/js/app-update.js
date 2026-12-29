// ===================================================================
// 앱 업데이트: GitHub 릴리즈에 새 버전이 있으면 상단 배지로 알리고, 눌러서 이 파일의 앱을 바꾼다
// ===================================================================
// 서버도 로그인도 쓰지 않는다. 세 단계다.
// · 확인: api.github.com 의 releases/latest(CORS 열림, 로그인 없이 IP마다 시간당 60번). 초안과 사전 릴리즈는 오지 않는다.
//   자동 확인은 부팅 몇 초 뒤, 12시간에 한 번. 결과는 localStorage(offidia:update:소유자/이름)에 두어 오프라인이어도 알던 새 버전은 배지로 보인다.
//   file:// 로 연 HTML들은 저장소를 함께 쓰므로(Chrome) 확인도 함께 한 번이고, 비교는 파일마다 자기 APP_VERSION 과 한다.
//   키에 UPDATE_REPO 를 넣는다: 같은 브라우저로 연 포크(다른 저장소에서 릴리즈하는 offidia)의 확인 결과를 이 앱의 것으로 읽지 않게.
//   옛 키 offidia:update 는 저장소를 가리지 않아, 포크가 쓴 "릴리즈 없음"이 진짜 새 버전 배지를 가리거나 받을 수 없는 새 버전을 띄웠다.
//   배지 · 설정 창에서 업데이트 대화상자를 열 때 저장된 확인이 몇 분 넘게 지났으면 먼저 다시 묻는다(updRefresh).
//   저장된 결과는 12시간까지 묵어 그 사이 나온 릴리즈를 모른다: 그대로 쓰면 알던 버전으로만 올라가 한 단계씩 올라가는 것처럼 보였다.
//   업데이트 대화상자 · 설정 창에서 자동 확인을 끌 수 있다(offidia:update-auto). 자동화 브라우저(navigator.webdriver: 테스트 · 에이전트)는
//   켜 두지 않은 한 자동 확인을 하지 않는다. 손으로 하는 확인(설정 창 › 정보 · 업데이트 › 업데이트 확인)은 언제나 된다.
// · 받기: 릴리즈 첨부 파일(release-assets.githubusercontent.com)은 CORS 헤더가 없어 페이지에서 읽을 수 없다.
//   그래서 Publish(tools/release.mjs)는 빌드한 offidia.html 을 넣은 릴리즈 커밋에 태그를 달고, 앱은 그 태그의 파일을
//   raw.githubusercontent.com(CORS 열림)에서 받는다. 받은 글이 offidia 앱인지, APP_VERSION 이 릴리즈 버전과 같은지 확인한다.
//   확인 · 받기 · 적용(쓰기) · 다시 열기의 진행은 알림이 아니라 상단 바의 상태 표시에 보인다(sync-progress.js의 busyJob — 보기 모드에서도).
//   받은 비율의 전체는 릴리즈에 첨부한 offidia.html 의 크기(info.size)다.
// · 바꾸기: 받은 새 앱(시작 문서가 든 배포본)의 문서 블록과 <title>만 지금 문서로 바꿔(docOut — 큰 문서는 자산 블록도) 파일 전체를 쓴다.
//   단추는 [취소] [새 버전 사본 다운로드] [적용]이다. [적용](기본 단추)은 이 문서의 파일을 그 자리에서 바꾼다(updApplyTarget).
//   - 로컬 파일에 연결돼 있으면 그 파일에 쓴다. 그 파일이 이 페이지면 다시 열어 새 앱으로 띄운다.
//   - 연결이 없고 이 페이지가 file:// 이며 파일에 쓸 수 있는 브라우저면 먼저 연결한다(기억한 핸들 → 파일 선택).
//   - 그 밖(클라우드에 연결, 새 문서, 웹 주소로 연 페이지)은 선택 창에서 고른 파일에 쓴다(updPickTarget). 클라우드에 연결된 채면 연결은 그대로 두고,
//     이 파일을 고르라고 알린다. 파일 선택 창이 없는 브라우저(Firefox · Safari)는 [적용]이 없다: 새 파일을 내려받아 지금 파일 대신 쓰라고 안내한다.
//   - 클라우드에 연결돼 있으면 클라우드 파일의 앱도 함께 바꾼다. 저장은 저장 대상에 있던 앱 코드(F.shell)를 그대로 두므로, 바꾸지 않으면 클라우드 파일은
//     처음 올린 버전에 머문다. 그때 못 바꿨거나 다른 길로 업데이트했으면, 새 앱으로 열어 클라우드 · WebDAV 주소에 이을 때 바꾼다(updRaiseRemote).
//   - 받지 못하면 릴리즈 페이지에서 내려받은 offidia.html 을 골라(새 버전 파일 직접 고르기…) 같은 방법으로 바꾼다.
//     새 버전이 있을 때는 이 길을 단추 줄이 아니라 아래 안내 줄의 링크로 둔다([적용]과 같은 일로 보이지 않게).
// · Android 앱(mobile/): 편집기가 APK 안에 들어 있어 바꿀 HTML 파일이 없다. 앱의 업데이트는 새 앱을 설치하는 일이다(아래 "Android 앱").
const UPDATE_REPO = 'cr545l/offidia' // GitHub 저장소(소유자/이름). Publish 도 이 줄을 읽어 릴리즈할 곳을 정한다
const UPDATE_KEY = 'offidia:update:' + UPDATE_REPO // 마지막 확인 { at, tag, version, name, notes, url, published, size, apk } · 릴리즈가 없으면 { at, none: true }
const UPDATE_AUTO_KEY = 'offidia:update-auto' // true | false. 없으면 켜짐(자동화 브라우저는 꺼짐)
const UPDATE_EVERY = 12 * 3600e3 // 자동 확인 간격
const UPDATE_RETRY = 30 * 60e3 // 확인이 네트워크에서 실패했을 때 다시 해 보기까지
const UPDATE_FRESH = 5 * 60e3 // 업데이트 대화상자를 열 때 이보다 오래된 확인이면 먼저 다시 묻는다
const UPDATE_API = 'https://api.github.com/repos/' + UPDATE_REPO + '/releases/latest'
const UPDATE_PAGE = 'https://github.com/' + UPDATE_REPO + '/releases'
const updateRawUrl = (tag) => 'https://raw.githubusercontent.com/' + UPDATE_REPO + '/' + encodeURIComponent(tag) + '/offidia.html'
const UPDATE_APK = 'offidia.apk' // Publish(tools/release.mjs)가 릴리즈에 함께 올리는 Android 앱
// app: Android 앱이면 { source: 'play' | 'apk', check, start }(updAppInit) · play: 마지막 Play 확인 { at, available, code }
const UPD = { info: null, checking: null, timer: 0, tried: 0, busy: false, refreshing: false, app: null, appReady: null, play: null }

// ---- 버전 ----
/** '1.2.3' · 'v1.2.3-beta.1' → { n: [1, 2, 3], pre: 'beta.1' }. 모르는 모양이면 null */
function verParse(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(str(v).trim())
  return m ? { n: [+m[1], +m[2], +m[3]], pre: m[4] || '' } : null
}
/** a가 b보다 새것이면 1, 같으면 0, 옛것이면 -1. 모르는 모양이 끼면 0 */
function verCmp(a, b) {
  const x = verParse(a), y = verParse(b)
  if (!x || !y) return 0
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] > y.n[i] ? 1 : -1
  if (x.pre === y.pre) return 0
  if (!x.pre || !y.pre) return x.pre ? -1 : 1 // 사전 릴리즈(1.5.0-beta)는 정식(1.5.0)보다 앞
  return x.pre > y.pre ? 1 : -1
}
/** 알고 있는 새 버전 정보(없으면 null). Play 스토어에서 설치한 Android 앱은 Play 가 새 버전이 있다고 할 때만(updPlayAvailable) */
const updAvailable = () => {
  if (updPlay()) return updPlayAvailable()
  if (!UPD.app && window.offidiaMobile && window.offidiaMobile.update) return null // Android 앱: 어디서 설치했는지 알기 전(updAppInit)
  const i = UPD.info; return isObj(i) && !i.none && verCmp(i.version, APP_VERSION) > 0 ? i : null
}
const updAutoOn = () => { const v = lsGet(UPDATE_AUTO_KEY, null); return v == null ? !navigator.webdriver : !!v }
function updError(name, message) { const e = new Error(message); e.name = name; return e }

// ---- 확인 ----
function updInit() {
  const saved = lsGet(UPDATE_KEY, null)
  UPD.info = isObj(saved) ? saved : null
  renderUpdateBadge()
  updSchedule()
  if (window.offidiaMobile && window.offidiaMobile.update) UPD.appReady = updAppInit(window.offidiaMobile.update)
  // 같은 저장소를 쓰는 다른 창(다른 offidia 파일)이 확인한 결과도 배지에 반영한다
  addEventListener('storage', (e) => {
    if (e.key !== UPDATE_KEY) return
    const v = lsGet(UPDATE_KEY, null)
    UPD.info = isObj(v) ? v : null
    renderUpdateBadge()
  })
}
function updSchedule() {
  clearTimeout(UPD.timer)
  if (!updAutoOn()) return
  const now = Date.now(), at = (UPD.info && +UPD.info.at) || 0
  const wait = Math.min(UPDATE_EVERY, Math.max(4000, at + UPDATE_EVERY - now, UPD.tried + UPDATE_RETRY - now))
  UPD.timer = setTimeout(() => {
    const last = (UPD.info && +UPD.info.at) || 0
    if (Date.now() - last < UPDATE_EVERY - 1000 || navigator.onLine === false) { UPD.tried = Date.now(); updSchedule(); return } // 다른 창이 이미 확인했거나 오프라인
    if (updPlay()) updPlayCheck().catch(() => { /* 조용히: 다음 차례에 다시 */ })
    updCheck().catch(() => { /* 자동 확인의 실패는 조용히: 다음 차례에 다시 */ }).finally(updSchedule)
  }, wait)
}
/** releases/latest 를 묻고 결과를 저장한다(UPD.info). 실패하면 던진다. manual: 사람이 누른 확인이라 HTTP 캐시를 거치지 않는다 */
function updCheck({ manual = false } = {}) {
  if (UPD.checking) return UPD.checking
  UPD.tried = Date.now()
  UPD.checking = (async () => {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000)
    let r, j = null
    try {
      r = await fetch(UPDATE_API, { headers: { Accept: 'application/vnd.github+json' }, cache: manual ? 'no-store' : 'default', signal: ctl.signal })
      if (r.ok) j = await r.json().catch(() => null)
    } catch {
      throw updError('NetworkError', ctl.signal.aborted ? tt('GitHub이 응답하지 않습니다') : tt('GitHub에 연결할 수 없습니다(오프라인?)'))
    } finally { clearTimeout(timer) }
    if (r.status === 403 || r.status === 429) { // 요청 한도: 알던 정보는 두고 시각만 남겨 한동안 묻지 않는다
      updSave({ ...(UPD.info || { none: true }), at: Date.now() })
      throw updError('RateLimit', tt('GitHub 요청 한도를 넘었습니다. 한 시간쯤 뒤에 다시 시도하세요.'))
    }
    if (!r.ok && r.status !== 404) throw updError('HttpError', tt('GitHub 응답 오류 ({status})', { status: r.status }))
    let info = { at: Date.now(), none: true } // 404: 아직 릴리즈가 없다
    const tag = isObj(j) ? str(j.tag_name).trim() : ''
    if (verParse(tag)) {
      // size: 첨부한 offidia.html 의 크기(태그의 파일과 같다). 받는 진행의 전체로 쓴다 — raw 응답은 압축돼 와서 Content-Length 가 작다
      const asset = Array.isArray(j.assets) ? j.assets.find((a) => isObj(a) && a.name === 'offidia.html') : null
      const apk = Array.isArray(j.assets) ? j.assets.find((a) => isObj(a) && a.name === UPDATE_APK) : null
      info = { at: Date.now(), tag, version: tag.replace(/^v/, ''), name: str(j.name), notes: str(j.body).slice(0, 20000),
        url: /^https:\/\/github\.com\//.test(str(j.html_url)) ? j.html_url : UPDATE_PAGE, published: str(j.published_at),
        size: asset && +asset.size > 0 ? +asset.size : 0,
        apk: apk && /^https:\/\/github\.com\//.test(str(apk.browser_download_url)) ? apk.browser_download_url : '' } // Android 앱이 받을 APK(없으면 '')
    }
    updSave(info)
    return info
  })().finally(() => { UPD.checking = null })
  return UPD.checking
}
function updSave(info) { UPD.info = info; lsSet(UPDATE_KEY, info); renderUpdateBadge() }
/** 사람이 누른 확인(updManualCheck · updRefresh): GitHub 에 묻고, Play 에서 설치한 Android 앱이면 Play 에도 묻는다. 실패하면 던진다 */
async function updAsk() {
  let err = null
  try { await updCheck({ manual: true }) } catch (e) { err = e }
  if (updPlay()) { // Play 에서 설치한 앱은 Play 의 답이 기준이다(GitHub 확인의 실패는 노트를 못 받을 뿐)
    err = null
    try { await updPlayCheck() } catch (e) { err = updError('PlayError', tt('Google Play에 묻지 못했습니다: {error}', { error: (e && e.message) || String(e) })) }
  }
  if (err) throw err
}
/** 설정 창 › 업데이트 확인 */
async function updManualCheck() {
  const job = busyJob(tt('새 버전을 확인하는 중…')) // 상단 바의 상태 표시(sync-progress.js)
  let err = null
  try { await updAsk() } catch (e) { err = e } finally { job.stop() }
  updSchedule()
  return openUpdateDialog(err)
}
/** 업데이트 대화상자를 열기 전: 저장된 확인이 UPDATE_FRESH 넘게 지났으면 다시 묻는다. 실패하면 조용히 알던 결과를 쓴다(오프라인 · 요청 한도).
 *  이미 묻는 중(대화상자를 여는 중)이면 false: 배지를 두 번 눌러도 대화상자는 하나다 */
async function updRefresh() {
  const last = updPlay() ? UPD.play : UPD.info, at = (last && +last.at) || 0 // Play 에서 설치한 앱은 Play 확인이 기준
  if (Date.now() - at < UPDATE_FRESH) return true
  if (UPD.refreshing) return false
  UPD.refreshing = true
  const job = busyJob(tt('새 버전을 확인하는 중…')) // 상단 바의 상태 표시(sync-progress.js)
  try { await updAsk() } catch { /* 알던 결과로 연다 */ } finally { UPD.refreshing = false; job.stop() }
  updSchedule()
  return true
}

// ---- 배지 · 메뉴 · 대화상자 ----
function renderUpdateBadge() {
  const i = updAvailable(), dotLabel = i ? tt('새 버전 {version}이 있습니다.', { version: i.version }) : ''
  for (const d of $$('.st-dot')) { d.hidden = !i; d.title = dotLabel; d.setAttribute('aria-label', dotLabel) } // 설정 창 › 정보 · 업데이트 옆 점
  const el = ui.updBadge
  if (!el) return
  el.hidden = !i
  if (!i) { el.textContent = ''; return }
  el.title = tt('새 버전 {version} — 눌러서 업데이트', { version: i.version })
  el.setAttribute('aria-label', el.title)
  el.replaceChildren(svgIcon('arrow-up'), h('span', null, tt('새 버전 {version}', { version: i.version })))
}
/** 새 앱을 어디에 쓰는가: 'file' 연결된 로컬 파일 · 서버(WebDAV)의 이 파일 · 'connect' 이 파일에 먼저 연결 · 'download' 새 파일 내려받기 */
function updMode() {
  if (F.handle && !F.handle.cloud) return 'file'
  // 새 문서는 이 파일의 문서가 아니다: 이 파일에 잇지 않고 내려받는다. 클라우드에 이어 둔 파일도 잇지 않는다(updCloudLinked)
  if (!F.handle && hasFsa && location.protocol === 'file:' && !S.detached && !cloudLink()) return 'connect'
  return 'download'
}
/** 클라우드에 이어 둔 이 파일: 연결돼 있거나, 이어 둔 클라우드 파일이 있는데 아직 잇지 않았다(열 때 묻는 띠 · 잇는 중 · 못 이음).
 *  아직 잇지 않았을 때 [적용]이 이 파일에 연결하면(adopt) 저장 대상이 로컬 파일로 바뀌며 클라우드 연결을 잊어(cloudForget), 업데이트 뒤
 *  클라우드 연결이 끊겼다. 그래서 둘 다 이 파일에 잇지 않고 고른 파일에만 쓴다(updPickTarget) */
const updCloudLinked = () => !!(F.handle && F.handle.cloud) || (!F.handle && !!cloudLink())
/** 클라우드에 이어 둔 채 file:// 로 연 이 파일: [적용]은 선택 창에서 이 파일을 골라 그 자리에서 바꾼다(연결은 그대로) */
const updSelfPick = () => updCloudLinked() && !S.detached && location.protocol === 'file:'
/** [적용]이 무엇을 하는지(대화상자의 안내 한 줄). 파일 선택 창이 없는 브라우저의 'download'는 내려받기만 할 수 있다 */
function updModeNote(mode) {
  if (mode === 'file') return tt('{name}의 앱 부분을 새 버전으로 바꿉니다. 문서 내용은 그대로 둡니다.', { name: F.handle.name })
  if (mode === 'connect') return tt('이 파일에 쓰기 권한을 주면 앱 부분을 새 버전으로 바꿉니다. 문서 내용은 그대로 둡니다.')
  if (hasFsa && updSelfPick()) return tt('“적용”을 누르고 지금 열려 있는 이 파일을 고르면 그 자리에서 새 버전으로 바꿉니다. 클라우드에 있는 파일의 앱도 함께 바꿉니다.')
  return (S.detached ? tt('지금 문서(새 문서)를 담은 새 버전 파일을 내려받습니다. 지금 열려 있는 파일은 바뀌지 않습니다.')
    : tt('지금 문서를 담은 새 버전 파일을 내려받습니다. 지금 파일 대신 그 파일을 여세요.'))
    + (hasFsa ? ' ' + tt('“적용”은 고른 offidia 파일을 바로 새 버전으로 바꿉니다.') : '')
}
/** 업데이트 단추들(취소 뒤에 둔다): [새 버전 사본 다운로드] [적용]. [적용]은 이 문서의 파일을 그 자리에서 새 버전으로 바꾸는 기본 단추다(updApplyTarget).
 *  파일 선택 창이 없는 브라우저의 'download'에는 [적용]이 없고 [새 버전 사본 다운로드]가 기본 단추다.
 *  ok: 기본 단추의 모양 — true 파랑(primary) · false 빨강(danger, 같거나 낮은 버전으로 바꿀 때) */
function updGoActions(mode, ok = true) {
  const apply = mode !== 'download' || hasFsa
  return [{ label: tt('새 버전 사본 다운로드'), value: 'download', primary: !apply && ok, danger: !apply && !ok },
    apply && { label: tt('적용'), value: 'apply', primary: ok, danger: !ok }].filter(Boolean)
}
/** 릴리즈 노트(Markdown)를 읽기 좋게: 제목 줄은 굵게, 목록 줄은 점, **굵게** · `코드` · [글](주소)는 글만 남긴다. 모두 글자로 넣는다(HTML로 읽지 않는다) */
function updNotesEl(md) {
  const plain = (s) => s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '$1')
  return h('div', { class: 'upd-notes' }, str(md).replace(/\r\n?/g, '\n').trim().split('\n').map((line) => {
    let m
    if ((m = /^#{1,6}\s+(.*)$/.exec(line))) return h('div', { class: 'upd-h' }, plain(m[1]))
    if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) return h('div', { class: 'upd-li' }, plain(m[1]))
    return line.trim() ? h('div', null, plain(line)) : h('div', { class: 'upd-gap' })
  }))
}
const updDate = (iso) => { const d = iso ? new Date(iso) : null; return d && !isNaN(d) ? d.toLocaleDateString(UI_DATE_LOCALE) : '' }
/** 업데이트 대화상자. 새 버전이 있으면 릴리즈 노트와 [새 버전 사본 다운로드] [적용], 없으면 지금 버전과 확인 결과. err: 방금 확인이 실패한 까닭.
 *  방금 확인한 것이 아니면(err 없음) 오래된 확인을 먼저 새로 한다(updRefresh) */
async function openUpdateDialog(err = null) {
  if (UPD.appReady) await UPD.appReady
  if (!err && !(await updRefresh())) return
  if (UPD.app) return updAppDialog(err)
  const i = updAvailable(), mode = updMode(), last = UPD.info
  const auto = h('input', { type: 'checkbox' })
  auto.checked = updAutoOn()
  auto.addEventListener('change', () => { lsSet(UPDATE_AUTO_KEY, auto.checked); updSchedule() })
  const parts = []
  if (i) {
    const date = updDate(i.published)
    parts.push(h('p', null, tt('지금 버전 {current} → 새 버전 {version}', { current: APP_VERSION, version: i.version }) + (date ? ' · ' + date : '')))
    if (i.notes.trim()) parts.push(updNotesEl(i.notes))
    parts.push(h('p', { class: 'x-note' }, updModeNote(mode)))
  } else {
    parts.push(h('p', null, err ? tt('업데이트를 확인하지 못했습니다: {error}', { error: err.message })
      : last && last.none ? tt('아직 올라온 릴리즈가 없습니다.') : tt('최신 버전을 쓰고 있습니다.')))
    parts.push(h('p', null, tt('지금 버전 {current}', { current: APP_VERSION })
      + (last && last.at ? ' · ' + tt('마지막 확인 {time}', { time: new Date(last.at).toLocaleString(UI_DATE_LOCALE) }) : '')))
  }
  parts.push(h('p', { class: 'x-note' }, h('a', { href: i ? i.url : UPDATE_PAGE, target: '_blank', rel: 'noopener' }, tt('GitHub에서 릴리즈 보기'))))
  // 새 버전이 있으면 [적용]이 GitHub에서 받아 바꾼다. 내려받아 둔 파일로 하는 길은 단추 줄에 두지 않는다:
  // 둘 다 HTML 파일을 고르는 창을 띄워(적용은 바꿀 파일, 이것은 새 버전 파일) 같은 일을 하는 단추로 보였다
  let close = null
  if (i) parts.push(h('p', { class: 'x-note upd-alt' }, tt('GitHub에서 받지 못할 때는 릴리즈 페이지에서 offidia.html을 내려받아 직접 고를 수 있습니다.'), ' ',
    h('button', { class: 'sc-link', onclick: () => close && close('file') }, tt('새 버전 파일 직접 고르기…'))))
  parts.push(h('label', { class: 'x-row upd-auto' }, h('span', null, tt('시작할 때 새 버전 확인')), auto))
  const v = await modal({ title: i ? tt('새 버전 {version}', { version: i.version }) : tt('업데이트'), body: h('div', { class: 'upd-body' }, parts),
    actions: i
      ? [{ label: tt('취소'), value: null }, ...updGoActions(mode)]
      : [{ label: tt('새 버전 파일 직접 고르기…'), value: 'file' }, { label: tt('다시 확인'), value: 'check' }, { label: tt('닫기'), value: null, primary: true }],
    onOpen: ({ close: c }) => { close = c } })
  // 아래는 모두 단추 클릭(사용자 제스처) 안에서 이어진다: 파일 고르기 창 · 쓰기 권한 요청이 막히지 않는다
  if (v === 'download' || v === 'apply') return updFromRelease(i, v)
  if (v === 'file') return updFromFile()
  if (v === 'check') return updManualCheck()
}

// ---- 받기 ----
/** 받은 글이 offidia 앱인지 확인하고 그 앱 버전을 돌려준다. want가 있으면 그 버전이어야 한다 */
function updCheckHtml(html, want) {
  if (!str(html).slice(0, 4000).includes('<meta name="generator" content="offidia">') || !locateDocBlock(html)) throw updError('InvalidFile', tt('offidia 파일이 아닙니다'))
  const m = /\nconst APP_VERSION = '([^'\n]+)'/.exec(html)
  const v = m ? m[1] : ''
  if (!verParse(v)) throw updError('InvalidFile', tt('이 파일의 앱 버전을 알 수 없습니다(업데이트 기능이 없던 옛 파일?)'))
  if (want && v !== want) throw updError('InvalidFile', tt('받은 파일의 버전({got})이 릴리즈({want})와 다릅니다', { got: v, want }))
  return v
}
/** 릴리즈의 offidia.html 을 받는다. job: 상단 바의 진행(busyJob) — 받은 비율 · 남은 시간. 전체는 첨부 파일 크기(info.size), 모르면 Content-Length.
 *  시간 제한(90초)은 마지막으로 받은 조각부터 잰다: 느린 연결에서도 받는 동안에는 끊지 않는다 */
async function updFetch(info, job = null) {
  const ctl = new AbortController()
  let timer = 0
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(), 90000) }
  const netErr = () => updError('NetworkError', ctl.signal.aborted ? tt('내려받기가 너무 오래 걸립니다') : tt('GitHub에 연결할 수 없습니다(오프라인?)'))
  arm()
  try {
    let r
    try { r = await fetch(updateRawUrl(info.tag), { cache: 'no-store', signal: ctl.signal }) } catch { throw netErr() }
    if (r.status === 404) throw updError('NotFoundError', tt('릴리즈 {tag}에 offidia.html이 없습니다. Publish 커맨드로 올린 릴리즈인지 확인하세요.', { tag: info.tag }))
    if (!r.ok) throw updError('HttpError', tt('새 버전을 받지 못했습니다 ({status})', { status: r.status }))
    let html
    try { html = await readBody(r, { total: +info.size || 0, progress: (got, total) => { if (job) job.progress(got, total) }, alive: arm }) } catch { throw netErr() }
    updCheckHtml(html, info.version)
    return html
  } finally { clearTimeout(timer) }
}
/** 쓰기 대상(이 페이지 파일)에 잇는다. 클릭 안에서 불러야 한다. 이었으면 true */
async function updConnect() {
  const re = await rememberedHandle()
  if (re && (await adopt(re, true, false, true))) return true // 이 페이지 자신의 파일일 때만(아니면 아래에서 고르게 한다)
  if (IS_WINDOWS_PATH) await copyQuiet(FILE_PATH)
  toast(IS_WINDOWS_PATH ? tt('선택 창에서 지금 열려 있는 이 파일을 고르세요. 파일 경로를 클립보드에 복사했습니다(Ctrl+V).')
    : tt('선택 창에서 지금 열려 있는 이 파일을 고르세요.'), 6000)
  return pickAndAdopt(null)
}
/** [적용]이 쓸 파일: 이 문서의 파일을 그 자리에서 바꾼다. 클릭 안에서 불러야 한다(쓰기 권한 요청 · 파일 선택 창).
 *  'file' 연결된 파일 · 'connect' 이 파일에 이은 뒤 그 파일 · 'download' 선택 창에서 고른 파일(updPickTarget).
 *  돌려주는 값: 쓸 핸들 · 취소면 null */
async function updApplyTarget() {
  const mode = updMode()
  if (mode === 'file') return F.handle
  if (mode === 'connect') return (await updConnect()) ? F.handle : null
  return updPickTarget()
}
/** 지금 파일에 바로 쓸 수 없을 때('download') 덮어쓸 offidia 파일을 고른다. 클라우드에 이어 둔 채 file:// 로 연 페이지면 이 파일을 고르라고 알린다.
 *  연결된 곳이 없으면 고른 파일에 잇는다(adopt — 파일과 화면의 내용이 다르면 묻는다). 클라우드에 이어 두었으면(아직 잇지 않았어도 — updCloudLinked)
 *  연결은 그대로 두고 그 파일에만 쓴다(다른 문서가 들어 있으면 덮어쓸지 묻는다). 돌려주는 값: 쓸 핸들 · 취소면 null */
async function updPickTarget() {
  if (updSelfPick()) {
    if (IS_WINDOWS_PATH) await copyQuiet(FILE_PATH)
    toast(IS_WINDOWS_PATH ? tt('선택 창에서 지금 열려 있는 이 파일을 고르세요. 파일 경로를 클립보드에 복사했습니다(Ctrl+V).')
      : tt('선택 창에서 지금 열려 있는 이 파일을 고르세요.'), 6000)
  }
  let handle
  try {
    [handle] = await window.showOpenFilePicker({ id: PICKER_ID, types: [{ description: tt('offidia 문서 (HTML)'), accept: { 'text/html': ['.html', '.htm'] } }] })
  } catch (err) { if (err.name !== 'AbortError') toast(tt('파일을 열 수 없습니다: {error}', { error: err.message })); return null }
  if (await pickedNotDoc(handle)) {
    await modal({ title: tt('offidia 문서가 아닙니다'), body: tt('{name}에는 문서 블록(#{id})이 없습니다. 지금 열려 있는 이 HTML 파일을 선택하세요.', { name: handle.name, id: DOC_BLOCK_ID }) })
    return null
  }
  if (!updCloudLinked()) return (await adopt(handle, true)) ? F.handle : null
  if (!(await ensureWrite(handle, true))) return null
  let disk = null
  try {
    const r = await readDocFile(await handle.getFile(), { assets: false, ask: false })
    disk = r.body ? parseDocText(r.body) : null
    if (!disk && r.locked) disk = { docId: r.locked.docId, title: tt('잠긴 문서') } // 모르는 암호로 잠긴 파일: 어느 문서인지는 봉투의 docId로(doc-crypt.js)
  } catch { /* 읽지 못하면 묻지 않고 쓴다 */ }
  if (disk && disk.docId !== S.doc.docId && !DOC_STARTER.has(disk) && !(await modal({ title: tt('다른 문서가 들어 있는 파일입니다'),
    body: tt('{name}에 들어 있던 문서(“{title}”) 대신 지금 문서가 들어갑니다. 그 파일의 내용은 되돌릴 수 없습니다.', { name: handle.name, title: disk.title || tt('제목 없음') }),
    actions: [{ label: tt('취소'), value: false }, { label: tt('적용'), value: true, danger: true }] }))) return null
  return handle
}
/** how: 'apply' 이 문서의 파일을 바꾼다(쓸 파일을 먼저 정한다 — updApplyTarget) · 'download' 새 버전 파일을 내려받는다 */
async function updFromRelease(info, how) {
  if (UPD.busy || !info) return
  const target = how === 'apply' ? await updApplyTarget() : 'download'
  if (!target || UPD.busy) return
  UPD.busy = true
  // 진행은 상단 바의 상태 표시에: 받은 비율 · 남은 시간 → 적용(쓰기) 비율 → 다시 엽니다(sync-progress.js의 busyJob)
  const job = busyJob(tt('새 버전 {version} 받는 중…', { version: info.version }))
  let html
  try { html = await updFetch(info, job) } catch (err) { UPD.busy = false; job.stop(); return updFailed(err) }
  return updInstall(html, info.version, target, job)
}
/** 릴리즈 페이지에서 내려받아 둔 offidia.html 을 골라 업데이트한다. 클릭 안에서 불러야 한다(파일 고르기 창) */
function updFromFile() {
  const input = h('input', { type: 'file', accept: '.html,.htm,text/html', hidden: true })
  input.addEventListener('cancel', () => input.remove())
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0]
    input.remove()
    if (!f || UPD.busy) return
    let html, version
    try { html = await f.text(); version = updCheckHtml(html) } catch (err) { toast(tt('{name}: {error}', { name: f.name, error: err.message }), 5000); return }
    const newer = verCmp(version, APP_VERSION) > 0, mode = updMode()
    const v = await modal({ title: newer ? tt('고른 파일로 업데이트') : tt('같거나 낮은 버전입니다'), body: h('div', null,
      h('p', null, tt('지금 버전 {current} → 고른 파일 {version}', { current: APP_VERSION, version })),
      h('p', { class: 'x-note' }, updModeNote(mode))),
    actions: [{ label: tt('취소'), value: null }, ...updGoActions(mode, newer)] })
    if ((v !== 'download' && v !== 'apply') || UPD.busy) return
    const target = v === 'apply' ? await updApplyTarget() : 'download'
    if (!target || UPD.busy) return
    UPD.busy = true
    return updInstall(html, version, target)
  })
  document.body.append(input)
  input.click()
}

// ---- 바꾸기 ----
/** 새 앱(html)에 지금 문서를 담아 target(updApplyTarget이 정한 핸들)에 쓰거나, target이 'download'면 내려받는다. UPD.busy 를 켠 채로 부르고, 여기서 끈다.
 *  target을 주지 않으면 예전과 같다: 연결된 파일(로컬 · WebDAV)이 있으면 거기에 쓰고, 없으면 내려받는다.
 *  job: 상단 바의 진행(busyJob — 받는 동안 쓰던 것). 없으면 새로 올린다. 끝나면 걷는다(다시 열 때는 열릴 때까지 둔다) */
async function updInstall(html, version, target = updMode() === 'file' ? F.handle : 'download', job = null) {
  if (!job) job = busyJob('')
  let reloading = false
  try {
    if (target === 'download') {
      job.say(tt('새 버전 사본을 만드는 중…'))
      downloadHtml(await docOutData(docOut(html, S.doc)))
      cloudLinkCarry() // 내려받은 사본을 열어도 같은 클라우드 파일에 잇는다(그 파일의 docId는 지금 문서의 것)
      job.stop()
      await modal({ title: tt('새 버전 사본을 내려받았습니다'), body: h('div', null,
        h('p', null, tt('내려받은 파일에 지금 문서와 새 버전({version}) 앱이 함께 들어 있습니다.', { version })),
        h('p', null, S.detached ? tt('내려받은 파일을 열어 새 문서를 이어서 쓰세요.') : tt('지금 열려 있는 파일을 내려받은 파일로 바꾼 뒤 그 파일을 여세요.'))) })
      return
    }
    const handle = target, onProgress = (sent, total) => job.progress(sent, total) // 쓰는 비율(큰 문서 — 작으면 한 번에 써서 모른다)
    job.say(tt('새 버전 {version} 적용 중…', { version }))
    if (handle === F.handle) await updWrite(html, onProgress)
    else {
      await updWriteTo(handle, html, onProgress) // 클라우드에 이어 둔 채로 고른 로컬 파일
      // 클라우드 파일의 앱도 바꾼다. 로컬은 이미 바꿨으니 실패해도(오프라인 …) 멈추지 않는다: 새 앱으로 다시 이을 때 바꾼다(updRaiseRemote)
      if (F.handle && F.handle.cloud) {
        job.count(0, 0) // 올리는 비율은 처음부터 다시 잰다
        try { await updWrite(html, onProgress) } catch (err) { console.warn('[offidia] 클라우드 파일의 앱을 바꾸지 못함', err && err.message) }
      }
    }
    cloudLinkCarry() // 다시 열면(그 파일을 열면) 지금 문서의 docId로 이어 둔 클라우드 파일을 찾는다
    // 이 페이지 자신의 파일에 썼으면 다시 열어 새 앱을 띄운다(서버의 파일은 언제나 이 페이지의 주소다). 새 문서가 쓰는 파일은 이 페이지의 파일이 아니다
    if (!S.detached && !handle.davTarget && (handle.dav || (handle.name === FILE_NAME && location.protocol === 'file:'))) {
      job.count(0, 0)
      job.say(tt('새 버전({version})으로 다시 엽니다…', { version }))
      reloading = true
      if (dirty()) await draftPut() // 쓰는 사이 들어온 변경 · 연결 없이 편집한 변경(updWriteTo): 다시 열면 복구를 묻는다
      cloudReopenMark() // 클라우드에 이어져 있었으면 다시 연 뒤 묻지 않고 잇는다
      S.reloading = true // 떠나기 확인(beforeunload)을 건너뛴다
      location.reload()
    } else {
      job.stop()
      await modal({ title: tt('새 버전으로 바꿨습니다'), body: tt('{name}을(를) 새 버전({version})으로 바꿨습니다. 그 파일을 다시 열면 새 버전이 실행됩니다.', { name: handle.name, version }) })
    }
  } catch (err) {
    job.stop()
    void updFailed(err)
  } finally {
    UPD.busy = false
    if (!reloading) job.stop()
  }
}
/** 연결된 저장 대상(로컬 파일 · 서버 · 클라우드의 파일) 전체를 새 앱 + 지금 문서로 쓴다. 저장 엔진(sync-file.js)과 같은 줄(diskTask)에 서서 같은 규칙을 따른다.
 *  onProgress(쓴 바이트, 전체): 쓰는 진행(sync-progress.js — 서버 · 클라우드는 올린 바이트, 로컬 파일은 큰 데이터를 나눠 쓰며 센다).
 *  없으면(updRaiseRemote) 보통 저장처럼 상태 표시에 올리는 진행을 보인다(F.prog) */
async function updWrite(html, onProgress = null) {
  endRun()
  if (dirty()) await flush()
  return diskTask(async () => {
    const handle = F.handle
    if (!handle) throw updError('NotConnected', tt('연결된 파일이 없습니다'))
    if (F.conflict) throw updError('Conflict', tt('파일과의 충돌을 먼저 해결하세요'))
    const changed = () => updError('Changed', tt('파일이 다른 곳에서 바뀌었습니다. 바뀐 내용을 불러온 뒤 다시 시도하세요.'))
    const rev = S.rev, o = docOut(html, S.doc), out = await docOutData(o) // 큰 문서는 Blob(core-fileformat.js)
    let after
    if (handle.save) { // 클라우드 · 서버: "마지막으로 본 버전일 때만" 쓴다(cloud-core.js · sync-dav.js)
      const prog = onProgress ? null : saveTracker(renderStatus)
      if (prog) F.prog = prog
      F.writing = true
      try { after = await handle.save(out, F.stamp, onProgress || ((sent, total) => prog.progress(sent, total))) } catch (err) { throw err && err.name === 'ConflictError' ? changed() : err } finally {
        F.writing = false
        if (prog) { prog.stop(); if (F.prog === prog) F.prog = null }
      }
    } else {
      if (!sameStamp(F.stamp, await handle.getFile())) throw changed()
      const w = await handle.createWritable()
      try { await writeChunked(w, out, onProgress) } catch (err) { try { await w.abort() } catch { /* 무시 */ } throw err }
      await w.close()
      after = await handle.getFile()
    }
    if (F.handle !== handle) return
    F.shell = o.shell
    F.stamp = F.seen = stampOf(after)
    F.lastBody = o.body
    F.lastAssets = o.lastAssets
    F.lastPlugins = o.pluginKey // 플러그인 블록도 새 앱으로 옮겨 담았다(docOut)
    F.size = o.size
    F.error = null
    F.savedAt = new Date()
    if (S.rev === rev) { S.savedRev = rev; F.firstPending = 0; clearDraft() }
    if (mirrorRemote(handle)) mirrorCloudSaved() // 이 HTML 파일이 앞서 있던 것을 걷는다(cloud-mirror.js)
  }).finally(renderStatus)
}
/** 클라우드 · WebDAV 주소에 이은 뒤(adopt): 그 파일의 앱이 지금 앱보다 옛것이면 지금 앱으로 바꾼다. 낮추지는 않는다.
 *  다른 저장소에서 릴리즈하는 앱(포크)은 버전을 견줄 수 없으니 건드리지 않는다 */
async function updRaiseRemote(handle) {
  if (!mirrorRemote(handle) || F.handle !== handle) return
  const at = (name) => (new RegExp('\\nconst ' + name + " = '([^'\\n]+)'").exec(str(F.shell)) || [])[1] || ''
  if (at('UPDATE_REPO') !== UPDATE_REPO || verCmp(APP_VERSION, at('APP_VERSION')) <= 0) return
  F.shell = pristineShell() // 아래에서 바로 쓰지 못해도(오프라인 …) 다음 저장이 새 앱을 담는다
  try { await updWrite(F.shell) } catch (err) { console.warn('[offidia] 연결된 파일의 앱을 바꾸지 못함', err && err.message) }
}
/** 연결되지 않은 파일(클라우드에 이어 둔 채 [적용]으로 고른 로컬 파일) 전체를 새 앱 + 지금 문서로 쓴다. 저장 대상은 바꾸지 않는다.
 *  밀린 변경은 먼저 클라우드에 올린다: 다시 열어 클라우드에 이을 때 클라우드 쪽이 이 파일보다 옛것이 되지 않게.
 *  클라우드에 아직 잇지 않았으면(띠에서 묻는 중 · 못 이음) 저장 안 된 변경은 연결 없이 편집한 임시본이다: 파일에 넣지 않고 그 파일에 있던 문서를
 *  그대로 둔다. 다시 열면 업데이트 전처럼 임시본 띠에서 고른 뒤 클라우드에 잇는다(임시본은 updInstall이 남긴다) */
async function updWriteTo(handle, html, onProgress) {
  endRun()
  if (dirty()) await flush()
  let doc = S.doc
  if (!F.handle && dirty()) {
    try {
      const r = await readDocFile(await handle.getFile(), { ask: false }), d = r.body ? parseDocText(r.body, r.assets) : null
      if (d && d.docId === S.doc.docId) doc = d // 다른 문서가 든 파일이면 지금 문서를 넣기로 했다(updPickTarget에서 물었다)
    } catch { /* 읽지 못하면 지금 문서를 쓴다 */ }
  }
  const o = docOut(html, doc), out = await docOutData(o)
  const w = await handle.createWritable()
  try { await writeChunked(w, out, onProgress) } catch (err) { try { await w.abort() } catch { /* 무시 */ } throw err }
  await w.close()
  if (location.protocol === 'file:' && handle.name === FILE_NAME) ownBody = o.body // 이 파일은 우리가 다시 썼다: 임시본을 견줄 때 "다른 곳에서 바뀜"으로 보지 않게
  if (handle.name === FILE_NAME && mirrorLink()?.fp) mirrorLinkSet({ fp: [mirrorHash(o.body)] }) // 다시 열 때 다른 프로그램이 고친 것으로 보지 않게(cloud-mirror.js)
}
async function updFailed(err) {
  console.warn('[offidia] 업데이트 실패', err)
  const v = await modal({ title: tt('업데이트하지 못했습니다'), body: h('div', null,
    h('p', null, (err && err.message) || String(err)),
    h('p', null, tt('릴리즈 페이지에서 offidia.html을 내려받은 뒤 “새 버전 파일 직접 고르기…”로 그 파일을 고르면 같은 방법으로 업데이트합니다.'))),
  actions: [{ label: tt('닫기'), value: null }, { label: tt('릴리즈 페이지 열기'), value: 'page' }, { label: tt('새 버전 파일 직접 고르기…'), value: 'file', primary: true }] })
  if (v === 'page') window.open((UPD.info && UPD.info.url) || UPDATE_PAGE, '_blank', 'noopener')
  if (v === 'file') updFromFile()
}

// ---- Android 앱 ----
// Android 앱(mobile/)은 편집기를 APK 안에 담는다. 받은 offidia.html 로 바꿀 파일이 없으므로 위의 [적용] · [새 버전 사본 다운로드] ·
// 새 버전 파일 직접 고르기는 쓰지 않는다. 업데이트는 새 앱을 설치하는 일이고, 어디서 설치한 앱인지에 따라 길이 다르다.
// mobile/viewer.js 가 window.offidiaMobile.update 로 네이티브 쪽(OffidiaUpdate.java)을 건넨다.
// · 'play'(Google Play 에서 설치): Play 의 앱 내 업데이트로 묻고(check) 바꾼다(start — 문서를 저장한 뒤 Play 가 받아 설치하고 앱을 다시 띄운다).
//   배지는 Play 에 새 버전이 있을 때만 뜬다: GitHub 릴리즈가 먼저 올라와도 Play 에 아직 없으면 받을 수 없다.
//   Play 정책상 Play 로 설치한 앱은 다른 곳의 APK 로 스스로를 바꾸게 하지 않는다(APK 단추를 두지 않는다).
// · 'apk'(GitHub 릴리즈의 APK · 개발 빌드): GitHub 확인은 데스크톱과 같고, [APK 내려받기]가 그 릴리즈의 offidia.apk 를 브라우저로 연다.
//   설치는 Android 가 묻는다. 서명이 다른 앱(예: Play 에서 설치한 앱) 위에는 설치되지 않는다.
// 버전: 앱의 versionCode 는 리비전 수, versionName 은 APP_VERSION 이다(mobile/android/app/build.gradle). Play 는 versionCode 만 알려 준다.
const updPlay = () => !!UPD.app && UPD.app.source === 'play'
async function updAppInit(app) {
  let source = 'apk'
  try { source = (await app.source()) === 'play' ? 'play' : 'apk' } catch { /* 모르면 GitHub 길로 */ }
  UPD.app = { source, check: app.check, start: app.start }
  renderUpdateBadge()
  if (source === 'play' && updAutoOn()) updPlayCheck().catch(() => { /* 조용히: 다음 차례에 다시 */ })
}
/** Play 에 새 버전이 있는지 묻는다(UPD.play). 실패하면 던진다 */
async function updPlayCheck() {
  const r = await UPD.app.check()
  UPD.play = { at: Date.now(), available: !!(r && (r.available || r.inProgress)), code: (r && +r.versionCode) || 0 }
  renderUpdateBadge()
  return UPD.play
}
/** Play 에 있는 새 버전. GitHub 에서 알던 릴리즈가 같은 versionCode(리비전 수)면 그 노트를 쓰고, 아니면 버전 번호만 맞춰 만든다 */
function updPlayAvailable() {
  const p = UPD.play, i = UPD.info
  if (!p || !p.available) return null
  const known = isObj(i) && !i.none && verParse(i.version)
  if (known && known.n[2] === p.code) return i
  const cur = verParse(APP_VERSION)
  return { version: cur && p.code > 0 ? cur.n[0] + '.' + cur.n[1] + '.' + p.code : '', notes: '', url: UPDATE_PAGE, published: '' }
}
/** Android 앱의 업데이트 대화상자. err: 방금 확인이 실패한 까닭 */
async function updAppDialog(err = null) {
  const play = updPlay(), i = updAvailable(), last = UPD.info
  const auto = h('input', { type: 'checkbox' })
  auto.checked = updAutoOn()
  auto.addEventListener('change', () => { lsSet(UPDATE_AUTO_KEY, auto.checked); updSchedule() })
  const parts = []
  if (i) {
    const date = updDate(i.published)
    if (i.version) parts.push(h('p', null, tt('지금 버전 {current} → 새 버전 {version}', { current: APP_VERSION, version: i.version }) + (date ? ' · ' + date : '')))
    if (str(i.notes).trim()) parts.push(updNotesEl(i.notes))
    parts.push(h('p', { class: 'x-note' }, play ? tt('Google Play에서 새 버전을 받아 앱을 바꿉니다. 기기에 저장된 문서는 그대로 남습니다.')
      : i.apk ? tt('새 버전 APK를 내려받습니다. 내려받은 파일을 열어 설치하면 앱이 바뀌고, 기기에 저장된 문서는 그대로 남습니다.')
        : tt('이 릴리즈에는 Android 앱(APK)이 없습니다. 릴리즈 페이지에서 확인하세요.')))
  } else {
    parts.push(h('p', null, err ? tt('업데이트를 확인하지 못했습니다: {error}', { error: err.message })
      : !play && last && last.none ? tt('아직 올라온 릴리즈가 없습니다.') : tt('최신 버전을 쓰고 있습니다.')))
    const gh = play && !err && isObj(last) && !last.none && verCmp(last.version, APP_VERSION) > 0 ? last : null // GitHub 에는 있고 Play 에는 아직 없는 버전
    if (gh) parts.push(h('p', { class: 'x-note' }, tt('GitHub에는 {version}이 올라왔지만 Google Play에는 아직 없습니다. Google Play에 올라오면 여기서 업데이트할 수 있습니다.', { version: gh.version })))
    const at = play ? UPD.play && UPD.play.at : last && last.at
    parts.push(h('p', null, tt('지금 버전 {current}', { current: APP_VERSION }) + (at ? ' · ' + tt('마지막 확인 {time}', { time: new Date(at).toLocaleString(UI_DATE_LOCALE) }) : '')))
  }
  parts.push(h('p', { class: 'x-note' }, h('a', { href: (i && i.url) || UPDATE_PAGE, target: '_blank', rel: 'noopener' }, tt('GitHub에서 릴리즈 보기'))))
  parts.push(h('label', { class: 'x-row upd-auto' }, h('span', null, tt('시작할 때 새 버전 확인')), auto))
  const go = !i ? null : play ? { label: tt('업데이트'), value: 'play', primary: true }
    : i.apk ? { label: tt('APK 내려받기'), value: 'apk', primary: true } : { label: tt('릴리즈 페이지 열기'), value: 'page', primary: true }
  const v = await modal({ title: i ? (i.version ? tt('새 버전 {version}', { version: i.version }) : tt('새 버전')) : tt('업데이트'), body: h('div', { class: 'upd-body' }, parts),
    actions: i ? [{ label: tt('취소'), value: null }, go] : [{ label: tt('다시 확인'), value: 'check' }, { label: tt('닫기'), value: null, primary: true }] })
  if (v === 'play') return updPlayStart()
  if (v === 'apk') return void window.open(i.apk, '_blank', 'noopener') // 앱 밖 주소는 Capacitor 가 브라우저로 연다: 브라우저가 내려받고, 설치는 Android 가 묻는다
  if (v === 'page') return void window.open(i.url || UPDATE_PAGE, '_blank', 'noopener')
  if (v === 'check') return updManualCheck()
}
/** Play 의 앱 내 업데이트를 시작한다. 끝나면 Play 가 앱을 다시 띄운다. 여기서 시작하지 못하면 네이티브 쪽이 Play 스토어의 앱 페이지를 연다 */
async function updPlayStart() {
  if (UPD.busy) return
  UPD.busy = true
  try {
    const r = await UPD.app.start()
    if (r === 'failed') toast(tt('업데이트하지 못했습니다. Google Play에서 다시 시도하세요.'), 5000)
  } catch (err) {
    toast(tt('업데이트하지 못했습니다: {error}', { error: (err && err.message) || String(err) }), 5000)
  } finally { UPD.busy = false }
}
