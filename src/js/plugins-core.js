// ---- 플러그인: 문서에 담겨 함께 다니는 확장 기능(이슈 #32) -------------------------------------------
// · 담는 곳: HTML 파일의 플러그인 블록(core-fileformat.js의 머리 주석). 코드까지 통째로 들어 있어 오프라인에서도 돌고, 파일이 옮겨 가는
//   모든 길(사본 · 업데이트 · 클라우드 · WebDAV · 내보내기)로 함께 간다. 문서 JSON(#offidia-doc)에는 들어가지 않으므로 문서를 고치는 길
//   (AI 에이전트 · 외부 편집 · 가져오기 · 붙여넣기)로는 코드가 들어오지 못한다.
// · 실행: 격리된 틀에서만(plugins-runtime.js). sandbox="allow-scripts" iframe은 출처가 없어 이 페이지의 DOM · localStorage(AI 키 · MCP ·
//   클라우드 토큰) · 파일 핸들에 닿지 못한다. 문서는 manifest가 밝힌 권한만큼만 메시지로 주고받는다. 네트워크는 그 틀의 CSP가 밝힌 주소로만 연다.
// · 허용: 이 브라우저가 코드의 sha256으로 기억한다(PLG_TRUST_KEY). 직접 설치하면 허용한 것이고, 다른 곳(받은 파일 · 클라우드 · 외부 편집)에서
//   처음 보는 코드는 설정 › 플러그인에서 권한을 보고 허용해야 돈다. 코드가 한 글자라도 바뀌면 다시 묻는다(업데이트로 몰래 바뀌지 않는다).
// · 안전 모드: 이 브라우저에서 플러그인을 모두 멈춘다(설정 › 플러그인의 스위치, 또는 주소 뒤에 ?plugins=off).
// · 설치할 꾸러미: { manifest, main, styles? } JSON 파일 하나, 또는 manifest.json + main.js (+ styles.css) — 파일로 고르거나 주소로 받는다.
//   manifest: { id, name, version, api?, minAppVersion?, author?, url?, description?, permissions? }
//   permissions: 'linked:read'(연결한 데이터베이스 · 페이지 읽기) · 'linked:write'(그것 바꾸기 — plugins-data.js) · 'doc:read'(문서 읽기) · 'doc:write'(문서 바꾸기) · 'ai'(이 브라우저에 설정한 AI 프로바이더로 요청 — 키는 보이지 않는다) ·
//   'net:https://호스트[:포트]'(그 주소로 요청 — 호스트 앞에 *. 를 붙이면 하위 도메인까지)
// · 받는 곳: 꾸러미 · manifest.json의 주소, 그 폴더, GitHub 저장소 · 폴더 주소(raw.githubusercontent.com으로 바꿔 받는다), 플러그인 목록(catalog.json).
//   설정 › 플러그인의 둘러보기는 목록을 열 때마다 새로 받는다(기억하지 않는다). 기본 목록은 PLG_CATALOG.
//   플러그인 API는 docs/plugins.md(영어)에 적는다.
const PLG_API = 1 // 지금 앱이 아는 플러그인 API 판. manifest.api가 더 크면 설치하지 않는다
const PLG_TRUST_KEY = 'offidia:plugins:trusted' // 이 브라우저가 허용한 플러그인 코드의 sha256 목록
const PLG_SAFE_KEY = 'offidia:plugins:off' // true면 이 브라우저에서 플러그인을 돌리지 않는다(안전 모드)
const PLG_LIMIT = { main: 2e6, styles: 5e5, data: 256e3, trust: 500 }
const PLG_ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/
const PLG_VER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const PLG_PERMS = ['linked:read', 'linked:write', 'doc:read', 'doc:write', 'ai']
const PLG_DOCS = 'https://github.com/' + UPDATE_REPO + '/blob/main/docs/plugins.md'
const PLG_CATALOG = 'https://github.com/cr545l/offidia-plugin-demo' // 둘러보기의 기본 플러그인 목록(그 저장소의 catalog.json)
const PLG_CATALOG_KEY = 'offidia:plugins:catalog' // 이 브라우저에서 바꾼 목록 주소
const plgCatalogUrl = () => str(lsGet(PLG_CATALOG_KEY, '')).trim() || PLG_CATALOG
/** Android 앱은 문서에 든 플러그인을 돌리기만 한다(설치 · 제거 · 끄기는 데스크톱에서 — 앱은 받은 파일의 플러그인 블록을 그대로 둔다) */
const plgReadOnlyApp = () => !!window.offidiaMobile
function plgAppBlocked() {
  if (!plgReadOnlyApp()) return false
  toast(tt('Android 앱에서는 플러그인을 설치 · 제거하거나 켜고 끌 수 없습니다. 데스크톱에서 바꾼 뒤 동기화하세요.'), 5000)
  return true
}

// ---- sha256 (동기: 부팅 때 바로 허용 여부를 알아야 하고, 보안 맥락이 아닌 http 주소에서도 같은 값이어야 한다) ----
const SHA256_K = Uint32Array.from([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2])
/** 글(UTF-8)의 sha256 → 16진수 64자 */
function sha256Hex(text) {
  const m = new TextEncoder().encode(text), len = m.length, blocks = ((len + 8) >> 6) + 1, W = new Uint32Array(blocks * 16)
  for (let i = 0; i < len; i++) W[i >> 2] |= m[i] << (24 - (i & 3) * 8)
  W[len >> 2] |= 0x80 << (24 - (len & 3) * 8)
  W[blocks * 16 - 1] = (len * 8) >>> 0
  W[blocks * 16 - 2] = Math.floor(len / 0x20000000)
  const H = Uint32Array.of(0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19), w = new Uint32Array(64)
  const ror = (x, n) => (x >>> n) | (x << (32 - n))
  for (let k = 0; k < blocks; k++) {
    for (let t = 0; t < 16; t++) w[t] = W[k * 16 + t]
    for (let t = 16; t < 64; t++) {
      const x = w[t - 15], y = w[t - 2]
      w[t] = w[t - 16] + (ror(x, 7) ^ ror(x, 18) ^ (x >>> 3)) + w[t - 7] + (ror(y, 17) ^ ror(y, 19) ^ (y >>> 10))
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], hh = H[7]
    for (let t = 0; t < 64; t++) {
      const t1 = (hh + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + SHA256_K[t] + w[t]) | 0
      const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += hh
  }
  return Array.from(H, (x) => x.toString(16).padStart(8, '0')).join('')
}

// ---- manifest · 꾸러미 → 플러그인 기록 ----
const plgErr = (message) => Object.assign(new Error(message), { name: 'PluginError' })
/** 'net:' 뒤의 주소: https://호스트[:포트](호스트 앞 *. 가능), 개발용으로 http://localhost · 127.0.0.1. CSP 원본 식으로 그대로 쓴다 */
const plgNetOk = (s) => /^https:\/\/(\*\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/.test(s) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(s)
/** 번역: { ko: { name, description }, 'ja-JP': {…} } → 화면 언어 코드(UI_LANGS)만, 아는 글자 칸만 남긴 정리본. 없으면 undefined */
function plgLocales(v, limits = { name: 80, description: 500 }) {
  if (!isObj(v)) return undefined
  const out = {}
  for (const [k, x] of Object.entries(v)) {
    const lang = str(k).trim().toLowerCase().split(/[-_]/)[0]
    if (!(lang in UI_LANGS) || !isObj(x) || out[lang]) continue
    const t = {}
    for (const [f, n] of Object.entries(limits)) { const s = str(x[f]).trim().slice(0, n); if (s) t[f] = s }
    if (Object.keys(t).length) out[lang] = t
  }
  return Object.keys(out).length ? out : undefined
}
/** 화면 언어로 보일 사본: locales[UI_LANG]의 칸이 기본 칸(name · description)을 덮는다 */
const plgLocalized = (m) => (m && m.locales && m.locales[UI_LANG] ? { ...m, ...m.locales[UI_LANG] } : m)
/** 믿지 않는 manifest → 아는 필드만 담은 정리본. 잘못되었으면 PluginError */
function plgManifest(m) {
  if (!isObj(m)) throw plgErr(tt('manifest가 없습니다'))
  const id = str(m.id).trim()
  if (!PLG_ID_RE.test(id)) throw plgErr(tt('플러그인 id가 올바르지 않습니다. 영어 소문자 · 숫자 · 붙임표(-)로 64자까지 씁니다: “{id}”', { id }))
  const name = str(m.name).trim().slice(0, 80)
  if (!name) throw plgErr(tt('플러그인 이름(name)이 없습니다'))
  const version = str(m.version).trim()
  if (!PLG_VER_RE.test(version)) throw plgErr(tt('버전(version)은 1.0.0 같은 모양이어야 합니다: “{version}”', { version }))
  const api = m.api == null ? 1 : Number(m.api)
  if (!Number.isInteger(api) || api < 1) throw plgErr(tt('api는 1 이상의 정수여야 합니다'))
  if (api > PLG_API) throw plgErr(tt('이 플러그인은 더 새 offidia가 필요합니다(플러그인 API {api}). offidia를 업데이트하세요.', { api }))
  const out = { id, name, version, api }
  if (m.minAppVersion != null) {
    const v = str(m.minAppVersion).trim()
    if (!PLG_VER_RE.test(v)) throw plgErr(tt('minAppVersion은 1.4.0 같은 모양이어야 합니다: “{version}”', { version: v }))
    out.minAppVersion = v
  }
  const author = str(m.author).trim().slice(0, 80)
  if (author) out.author = author
  const url = str(m.url || m.authorUrl).trim()
  if (/^https:\/\/\S+$/i.test(url) && url.length <= 300) out.url = url
  const desc = str(m.description).trim().slice(0, 500)
  if (desc) out.description = desc
  const perms = []
  for (const p of Array.isArray(m.permissions) ? m.permissions : []) {
    const s = str(p).trim()
    if (!(PLG_PERMS.includes(s) || (s.startsWith('net:') && plgNetOk(s.slice(4))))) throw plgErr(tt('모르는 권한입니다: “{perm}”', { perm: s }))
    if (!perms.includes(s)) perms.push(s)
  }
  if (perms.length > 20) throw plgErr(tt('권한이 너무 많습니다(20개까지)'))
  if (perms.length) out.permissions = perms
  const locales = plgLocales(m.locales)
  if (locales) out.locales = locales
  return out
}
/** 꾸러미 { manifest, main, styles? } → 플러그인 기록 { id, manifest, main, styles, text, sha, off }. 잘못되었으면 PluginError */
function plgRecord(b, off = false) {
  if (!isObj(b)) throw plgErr(tt('플러그인 꾸러미가 아닙니다'))
  const manifest = plgManifest(b.manifest)
  const main = typeof b.main === 'string' ? b.main : ''
  if (!main.trim()) throw plgErr(tt('플러그인 코드(main)가 없습니다'))
  if (main.length > PLG_LIMIT.main) throw plgErr(tt('플러그인 코드가 너무 큽니다(2MB까지)'))
  const styles = typeof b.styles === 'string' ? b.styles : ''
  if (styles.length > PLG_LIMIT.styles) throw plgErr(tt('플러그인 스타일이 너무 큽니다(500KB까지)'))
  // 정규 JSON: 필드 순서가 정해져 있고 "<"는 \u003c(블록이 스스로 닫히지 않게). 허용 · 표시하는 sha256은 이 글의 것이다
  const text = JSON.stringify({ manifest, main, styles }).replace(/</g, '\\u003c')
  // manifest는 화면에 보일 사본(이름 · 설명이 화면 언어). 저장 · sha는 위의 정규 글(text)로 한다
  return { id: manifest.id, manifest: plgLocalized(manifest), main, styles, text, sha: sha256Hex(text), off: !!off }
}
/** 파일에서 읽은 블록 { off, text } → 기록. 읽을 수 없는 블록도 버리지 않는다(저장할 때 그대로 다시 쓰고, 설정에서 제거할 수 있게) */
function plgFromBlock(blk) {
  try { return plgRecord(JSON.parse(blk.text), blk.off) } catch (err) {
    const sha = sha256Hex(blk.text)
    console.warn('[offidia] 플러그인 블록을 읽을 수 없습니다', err && err.message)
    return { id: 'unreadable-' + sha.slice(0, 12), manifest: { id: '', name: tt('읽을 수 없는 플러그인'), version: '0.0.0', api: 1 }, main: '', styles: '',
      text: blk.text, sha, off: blk.off, broken: (err && err.message) || String(err) }
  }
}
/** 블록들 → 기록 목록(같은 id는 처음 것만) */
function plgListOf(blocks) {
  const out = [], seen = new Set()
  for (const blk of blocks || []) {
    const r = plgFromBlock(blk)
    if (seen.has(r.id)) { console.warn('[offidia] 같은 id의 플러그인 블록이 또 있어 건너뜁니다:', r.id); continue }
    seen.add(r.id); out.push(r)
  }
  return out
}

// ---- 허용 · 안전 모드 ----
const plgTrustList = () => { const v = lsGet(PLG_TRUST_KEY, []); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [] }
const plgTrusted = (rec) => !!rec && !rec.broken && plgTrustList().includes(rec.sha)
function plgTrust(sha) {
  const list = plgTrustList().filter((x) => x !== sha)
  list.push(sha)
  lsSet(PLG_TRUST_KEY, list.slice(-PLG_LIMIT.trust))
}
const plgSafeUrl = (() => { try { return new URLSearchParams(location.search).get('plugins') === 'off' } catch { return false } })()
const plgSafe = () => plgSafeUrl || !!lsGet(PLG_SAFE_KEY, false)
const plgAppTooOld = (rec) => !!(rec.manifest.minAppVersion && verCmp(rec.manifest.minAppVersion, APP_VERSION) > 0)
/** 플러그인의 상태: broken 읽을 수 없음 · safe 안전 모드 · off 이 문서에서 끔 · untrusted 이 브라우저가 허용하지 않음 · old 앱이 옛것 ·
 *  stopped 실행 중 멈춤(PLR.errors) · run 돌린다 */
function plgState(rec) {
  if (rec.broken) return 'broken'
  if (plgSafe()) return 'safe'
  if (rec.off) return 'off'
  if (!plgTrusted(rec)) return 'untrusted'
  if (plgAppTooOld(rec)) return 'old'
  if (PLR.errors.has(rec.id)) return 'stopped'
  return 'run'
}
const plgById = (id) => PLG.list.find((p) => p.id === id) || null

// ---- 문서의 플러그인 값(문서 JSON의 pluginData: { 플러그인 id → { storage?: JSON(storage.set), settings?: { 칸 → 값 }(설정 창) } }) ----
// 비밀이 아닌 것만. 비밀(API 키 · secret 칸)은 이 브라우저의 localStorage(offidia:plugin-secrets:id)에만 둔다
function normalizePluginData(doc) {
  if (!('pluginData' in doc)) return
  if (!isObj(doc.pluginData)) { delete doc.pluginData; return }
  const out = {}
  for (const [k, v] of Object.entries(doc.pluginData)) {
    if (!PLG_ID_RE.test(k) || !isObj(v)) continue
    const d = {}
    if (v.storage !== undefined && v.storage !== null) d.storage = v.storage
    if (isObj(v.settings) && Object.keys(v.settings).length) d.settings = v.settings
    if (Object.keys(d).length) out[k] = d
  }
  if (Object.keys(out).length) doc.pluginData = out; else delete doc.pluginData
}

/** 문서(일부를 떼어 낸 것일 수 있다)가 쓰는 플러그인: 그 플러그인의 블록이나 설정이 있는 것. 페이지 내보내기 · 문서 나누기가 새 파일에 이것만 담는다
 *  (사본 다운로드 · 업데이트 · 저장은 이 문서의 플러그인을 모두 담는다) */
function plgUsedIn(doc) {
  const used = new Set(Object.keys(isObj(doc.pluginData) ? doc.pluginData : {}))
  const walk = (pages) => {
    for (const p of Array.isArray(pages) ? pages : []) {
      for (const b of (p && p.blocks) || []) if (b.type === 'plugin' && b.plugin) used.add(b.plugin)
      for (const m of Object.values((p && p.db && isObj(p.db.layout) && p.db.layout.mods) || {})) if (m && m.plugin) used.add(m.plugin) // 행 레이아웃의 모듈
      for (const v of (p && p.db && p.db.views) || []) if (v && v.type === 'plugin' && v.plugin) used.add(v.plugin) // 플러그인 데이터베이스 보기
    }
  }
  walk(doc.pages)
  for (const t of Array.isArray(doc.templates) ? doc.templates : []) walk(t && t.pages)
  return PLG.list.filter((p) => used.has(p.id))
}

// ---- 목록 바꾸기 ----
/** 부팅: 이 파일의 플러그인 블록을 읽는다(실행은 plgSync — 화면을 만든 뒤) */
function plgBoot(mobile) {
  PLG.list = plgListOf((mobile && mobile.plugins) || BOOT_PLUGINS)
  BOOT_PLUGINS.length = 0
}
/** 목록을 바꾸고 실행 상태를 맞춘다. mine: 이 화면에서 바꾼 것(저장할 변경) */
function plgSetList(list, mine = false) {
  PLG.list = list
  if (mine) quietTouch()
  plgSync()
  renderAll()
}
/**
 * 연결한 파일(로컬 · 클라우드 · 서버)에서 읽은 플러그인 블록을 받아들인다. 바뀌었으면 true.
 * 이 화면에서 바꾸고 아직 쓰지 않은 플러그인 변경이 있으면 force가 아닌 한 그대로 둔다(다음 쓰기가 이 화면의 것을 쓴다).
 * 처음 보는 코드는 허용하지 않은 상태로 들어온다: 설정 › 플러그인에서 허용해야 돈다.
 */
function plgFromDisk(blocks, force = false) {
  const disk = pluginKey(blocks), mine = pluginKey(PLG.list)
  const pending = F.lastPlugins != null && mine !== F.lastPlugins
  F.lastPlugins = disk
  if (disk === mine || (pending && !force)) return false
  plgSetList(plgListOf(blocks))
  plgNoticeUntrusted()
  return true
}
/** 허용하지 않은 플러그인이 있으면 알린다(설정 › 플러그인으로 가는 단추와 함께) */
function plgNoticeUntrusted() {
  if (plgSafe()) return
  const n = PLG.list.filter((p) => plgState(p) === 'untrusted').length
  if (n) toastAction(tt('이 문서에 아직 허용하지 않은 플러그인이 {n}개 있습니다', { n }), tt('검토'), () => openSettings('plugins'), 12000)
}

/** 주소의 ?plugin=<주소>: 그 플러그인(또는 목록)을 연다 — 데모 · 플러그인 저장소의 "offidia에서 열기" 링크. 설치는 늘 검토 창을 거친다 */
async function plgOpenFromLink() {
  let url = ''
  try { url = new URLSearchParams(location.search).get('plugin') || '' } catch { return }
  if (!url || plgReadOnlyApp()) return
  try { const u = new URL(location.href); u.searchParams.delete('plugin'); history.replaceState(history.state, '', u.href) } catch { /* 그대로 */ }
  if (plgSafe()) { toast(tt('안전 모드라 플러그인을 설치하지 않습니다')); return }
  if (S.mode !== 'edit') {
    const go = await modal({ title: tt('플러그인 설치'), body: h('div', null, h('p', null, tt('링크가 이 플러그인을 설치하려고 합니다. 설치는 편집 모드에서 합니다.')), h('p', { class: 'plg-sha' }, url)),
      actions: [{ label: tt('취소'), value: null }, { label: tt('편집 시작 후 계속'), value: true, primary: true }] })
    if (!go) return
    await enterEdit()
    if (S.mode !== 'edit') return
  }
  let r
  try { r = await plgResolve(url) } catch (err) { await modal({ title: tt('플러그인을 설치할 수 없습니다'), body: err.message }); return }
  if (r.catalog) await plgBrowse(r); else await plgInstall(r.bundle)
}

// ---- 설치 · 허용 · 끄기 · 제거 ----
/** 파일 고르기 창에서 고른 파일들 → 꾸러미. 꾸러미 JSON 하나, 또는 manifest.json + main.js (+ styles.css) */
async function plgReadFiles(files) {
  files = Array.from(files || [])
  const byName = new Map(files.map((f) => [f.name.toLowerCase(), f]))
  const parse = (t, name) => { try { return JSON.parse(t) } catch { throw plgErr(tt('{name}은(는) JSON이 아닙니다', { name })) } }
  if (files.length === 1 && /\.json$/i.test(files[0].name)) {
    const obj = parse(await files[0].text(), files[0].name)
    if (isObj(obj) && 'manifest' in obj) return obj
    if (isObj(obj) && 'id' in obj) throw plgErr(tt('manifest.json만 골랐습니다. main.js(와 styles.css)도 함께 고르세요.'))
  }
  const mf = byName.get('manifest.json'), main = byName.get('main.js'), css = byName.get('styles.css')
  if (!mf || !main) throw plgErr(tt('플러그인 파일을 찾지 못했습니다. 꾸러미(.json) 하나, 또는 manifest.json과 main.js를 함께 고르세요.'))
  return { manifest: parse(await mf.text(), mf.name), main: await main.text(), styles: css ? await css.text() : '' }
}
/** github.com의 저장소 · 폴더 · 파일 주소 → raw.githubusercontent.com 주소(폴더는 /로 끝난다). 다른 주소는 그대로 */
function plgRawUrl(u) {
  if (u.hostname !== 'github.com' && u.hostname !== 'www.github.com') return u
  const [o, r0, kind, ref, ...rest] = u.pathname.split('/').filter(Boolean)
  if (!o || !r0) return u
  const r = r0.replace(/\.git$/, ''), base = 'https://raw.githubusercontent.com/' + o + '/' + r + '/'
  if (!kind) return new URL(base + 'HEAD/')
  if ((kind === 'tree' || kind === 'blob') && ref) return new URL(base + ref + '/' + rest.join('/') + (kind === 'tree' && rest.length ? '/' : kind === 'tree' ? '' : ''))
  return u
}
async function plgGet(x) {
  let r
  try { r = await fetch(x, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }) } catch { throw plgErr(tt('받지 못했습니다: {url}', { url: x })) }
  if (!r.ok) throw Object.assign(plgErr(tt('받지 못했습니다({status}): {url}', { status: r.status, url: x })), { status: r.status })
  return r.text()
}
/** 플러그인 목록(catalog.json) → 정리본 { name, description, plugins: [{ id, name, version, author, description, permissions, icon, path }] } */
function plgCatalogOf(obj) {
  const list = (Array.isArray(obj.plugins) ? obj.plugins : []).filter(isObj).slice(0, 200).map((p) => plgLocalized({ id: str(p.id).slice(0, 64), name: str(p.name).slice(0, 80) || str(p.id),
    version: str(p.version).slice(0, 40), author: str(p.author).slice(0, 80), description: str(p.description).slice(0, 500), icon: str(p.icon).slice(0, 64),
    permissions: (Array.isArray(p.permissions) ? p.permissions : []).map(str).slice(0, 20), path: str(p.path || p.url).slice(0, 500), locales: plgLocales(p.locales) })).filter((p) => PLG_ID_RE.test(p.id) && p.path)
  return { ...plgLocalized({ name: str(obj.name).slice(0, 120), description: str(obj.description).slice(0, 500), locales: plgLocales(obj.locales, { name: 120, description: 500 }) }), plugins: list }
}
/** 주소 → { bundle } 또는 { catalog, base }. 꾸러미 JSON, manifest.json(같은 자리의 main.js · styles.css를 함께 받는다), 그 폴더(/로 끝남 —
 *  catalog.json이 있으면 목록, 없으면 manifest.json), 플러그인 목록 JSON. github.com 주소는 raw로 바꿔 받는다 */
async function plgResolve(url) {
  let u
  try { u = new URL(str(url).trim()) } catch { throw plgErr(tt('주소가 올바르지 않습니다')) }
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname)))) throw plgErr(tt('https 주소만 받을 수 있습니다'))
  u = plgRawUrl(u)
  if (!u.pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(u.pathname)) u = new URL(u.href + '/') // 폴더 주소에 / 가 빠졌다
  if (u.pathname.endsWith('/')) {
    const cat = new URL('catalog.json', u)
    try {
      const obj = JSON.parse(await plgGet(cat.href))
      if (isObj(obj) && Array.isArray(obj.plugins)) return { catalog: plgCatalogOf(obj), base: cat.href }
    } catch (err) { if (!(err && err.status === 404) && !(err instanceof SyntaxError)) throw err }
    u = new URL('manifest.json', u)
  }
  const text = await plgGet(u.href)
  let obj
  try { obj = JSON.parse(text) } catch { throw plgErr(tt('{name}은(는) JSON이 아닙니다', { name: u.href })) }
  if (isObj(obj) && Array.isArray(obj.plugins)) return { catalog: plgCatalogOf(obj), base: u.href }
  if (isObj(obj) && 'manifest' in obj) return { bundle: obj }
  if (!isObj(obj) || !('id' in obj)) throw plgErr(tt('플러그인 꾸러미나 manifest.json이 아닙니다'))
  const main = await plgGet(new URL('main.js', u).href)
  let styles = ''
  try { styles = await plgGet(new URL('styles.css', u).href) } catch { /* 스타일은 없어도 된다 */ }
  return { bundle: { manifest: obj, main, styles } }
}
/** 주소 → 꾸러미(목록이면 오류) */
async function plgFetch(url) {
  const r = await plgResolve(url)
  if (!r.bundle) throw plgErr(tt('플러그인 목록(catalog.json)입니다. 설정 › 플러그인의 둘러보기로 여세요.'))
  return r.bundle
}
/** 권한 하나를 사람이 읽을 글로 */
function plgPermText(p) {
  if (p === 'linked:read') return tt('블록 · 보기에 연결한 데이터베이스와 페이지, 블록이 놓인 페이지의 제목과 속성을 읽습니다')
  if (p === 'linked:write') return tt('편집 모드에서 연결한 데이터베이스의 행과 연결한 페이지, 블록이 놓인 페이지의 제목과 속성을 바꿉니다(실행 취소할 수 있습니다)')
  if (p === 'doc:read') return tt('문서의 모든 페이지와 내용을 읽습니다')
  if (p === 'doc:write') return tt('편집 모드에서 페이지 · 블록 · 데이터베이스 행을 더하고 바꾸고 지웁니다(실행 취소할 수 있습니다)')
  if (p === 'ai') return tt('이 브라우저에 설정한 AI 프로바이더로 요청을 보냅니다. 플러그인은 키를 보지 못하고, 요금은 그 프로바이더 계정에 듭니다.')
  if (p.startsWith('net:')) return tt('{host}에 요청을 보냅니다', { host: p.slice(4) })
  return p
}
/** 설치 · 허용 전에 보이는 내용: 이름 · 만든 사람 · 설명 · 권한(업데이트면 새로 생긴 권한 표시) · 코드 sha256 · 주의 */
function plgReviewBody(rec, old) {
  const m = rec.manifest, perms = m.permissions || [], had = new Set((old && old.manifest.permissions) || [])
  const net = perms.some((p) => p.startsWith('net:')), read = perms.includes('doc:read'), linked = perms.includes('linked:read')
  return h('div', { class: 'plg-review' },
    h('div', { class: 'plg-rv-head' }, svgIcon('puzzle'), h('b', null, m.name), h('span', { class: 'plg-ver' }, old && old.manifest.version !== m.version ? old.manifest.version + ' → ' + m.version : m.version),
      m.author && h('span', { class: 'plg-by' }, tt('만든 사람: {author}', { author: m.author }))),
    m.description && h('p', null, m.description),
    h('div', { class: 'plg-rv-sec' }, tt('이 플러그인이 할 수 있는 일')),
    h('ul', { class: 'plg-perms' },
      h('li', { class: 'plg-perm-base' }, svgIcon('lock'), tt('격리된 틀 안에서만 실행됩니다. 이 브라우저의 AI 키 · 토큰 · 다른 파일과 offidia 화면에는 닿을 수 없습니다.')),
      perms.length ? perms.map((p) => h('li', { class: old && !had.has(p) ? 'plg-perm-new' : null }, svgIcon(p.startsWith('net:') ? 'globe' : p === 'doc:read' || p === 'linked:read' ? 'eye' : p === 'ai' ? 'sparkles' : 'pencil'),
        plgPermText(p), old && !had.has(p) && h('span', { class: 'plg-new' }, tt('새 권한'))))
        : h('li', null, svgIcon('check'), tt('문서를 읽지 않습니다. 자기 블록의 데이터만 씁니다.'))),
    read && net && h('p', { class: 'plg-warn' }, svgIcon('triangle-alert'), tt('문서를 읽고 바깥 주소에 요청을 보낼 수 있으므로 문서 내용을 그 주소로 보낼 수 있습니다.')),
    !read && linked && net && h('p', { class: 'plg-warn' }, svgIcon('triangle-alert'), tt('연결한 데이터베이스와 페이지의 내용을 바깥 주소로 보낼 수 있습니다.')),
    h('p', { class: 'x-note' }, tt('믿을 수 있는 곳의 플러그인만 설치하세요. 설치하면 코드가 이 HTML 파일에 담겨 파일과 함께 다닙니다.')),
    h('p', { class: 'x-note plg-sha' }, tt('코드 sha256: {sha}', { sha: rec.sha })))
}
/** 꾸러미를 검토 창에 보이고, 고르면 설치(같은 id면 바꾼다). 설치하면 이 브라우저가 허용한 것이 된다 */
async function plgInstall(bundle) {
  if (plgAppBlocked() || !needEdit()) return false
  let rec
  try {
    rec = plgRecord(bundle)
    if (plgAppTooOld(rec)) throw plgErr(tt('이 플러그인은 offidia {version} 이상이 필요합니다. 지금 버전은 {current}입니다.', { version: rec.manifest.minAppVersion, current: APP_VERSION }))
  } catch (err) {
    await modal({ title: tt('플러그인을 설치할 수 없습니다'), body: err.message })
    return false
  }
  const old = plgById(rec.id)
  if (old && old.sha === rec.sha) { toast(tt('{name} {version}은(는) 이미 설치되어 있습니다', { name: rec.manifest.name, version: rec.manifest.version })); return false }
  const ok = await modal({ title: old ? tt('플러그인 업데이트') : tt('플러그인 설치'), body: plgReviewBody(rec, old),
    actions: [{ label: tt('취소'), value: false }, { label: old ? tt('업데이트') : tt('설치'), value: true, primary: true }] })
  if (!ok || !needEdit()) return false
  plgPut(rec)
  toast(old ? tt('{name}을(를) {version}(으)로 업데이트했습니다', { name: rec.manifest.name, version: rec.manifest.version }) : tt('{name}을(를) 설치했습니다', { name: rec.manifest.name }), 4000)
  return true
}
/** 사용자가 검토하고 받아들인 플러그인을 이 문서에 넣는다(같은 id면 바꾼다) */
function plgPut(rec) {
  const old = plgById(rec.id)
  plgTrust(rec.sha)
  PLR.errors.delete(rec.id)
  const list = PLG.list.filter((p) => p !== old)
  if (old) { rec.off = old.off; list.splice(PLG.list.indexOf(old), 0, rec) } else list.push(rec)
  plgSetList(list, true)
}
/** 허용하지 않은 플러그인을 검토하고 허용한다(이 브라우저에만 남는다 — 파일은 바뀌지 않는다) */
async function plgAllow(rec) {
  const ok = await modal({ title: tt('플러그인 허용'), body: plgReviewBody(rec, null),
    actions: [{ label: tt('취소'), value: false }, { label: tt('허용'), value: true, primary: true }] })
  if (!ok || !PLG.list.includes(rec)) return false
  plgTrust(rec.sha)
  PLR.errors.delete(rec.id)
  plgSync()
  renderAll()
  return true
}
function plgSetOff(rec, off) {
  if (plgAppBlocked() || !needEdit() || !PLG.list.includes(rec)) return
  rec.off = !!off
  PLR.errors.delete(rec.id)
  quietTouch()
  plgSync()
  renderAll()
}
async function plgRemove(rec) {
  if (plgAppBlocked() || !needEdit()) return false
  const ok = await modal({ title: tt('플러그인 제거'), body: tt('{name}을(를) 이 문서에서 제거합니다. 이 플러그인이 만든 블록은 마지막 모습으로 남습니다.', { name: rec.manifest.name }),
    actions: [{ label: tt('취소'), value: false }, { label: tt('제거'), value: true, danger: true }] })
  if (!ok || !needEdit()) return false
  plgSetList(PLG.list.filter((p) => p !== rec), true)
  PLR.errors.delete(rec.id)
  toast(tt('{name}을(를) 제거했습니다', { name: rec.manifest.name }))
  return true
}
function plgSetSafe(on) {
  lsSet(PLG_SAFE_KEY, on ? true : null)
  plgSync()
  renderAll()
}
/** 파일 고르기 창으로 설치 */
function plgInstallFromFiles() {
  if (!needEdit()) return
  const input = h('input', { type: 'file', multiple: true, accept: '.json,.js,.css,application/json,text/javascript,text/css', style: 'display:none' })
  input.addEventListener('change', async () => {
    const files = Array.from(input.files || [])
    input.remove()
    if (!files.length) return
    let bundle
    try { bundle = await plgReadFiles(files) } catch (err) { await modal({ title: tt('플러그인을 설치할 수 없습니다'), body: err.message }); return }
    await plgInstall(bundle)
  })
  document.body.append(input)
  input.click()
}
/** 주소로 설치(목록 주소면 둘러보기 창) */
async function plgInstallFromUrl() {
  if (plgAppBlocked() || !needEdit()) return
  const input = h('input', { type: 'url', class: 'plg-url', placeholder: 'https://github.com/…', spellcheck: 'false', 'aria-label': tt('플러그인 주소') })
  const url = await modal({ title: tt('주소로 플러그인 설치'),
    body: h('div', null, h('p', null, tt('플러그인 꾸러미(.json), manifest.json, 그 폴더, 또는 GitHub 저장소 · 폴더의 주소를 넣으세요. manifest.json이면 같은 자리의 main.js와 styles.css를 함께 받고, 플러그인 목록(catalog.json)이면 둘러보기 창을 엽니다.')), input),
    actions: [{ label: tt('취소'), value: null }, { label: tt('받기'), run: () => input.value.trim() || null, primary: true }],
    onOpen: ({ close }) => { input.focus(); input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); close(input.value.trim() || null) } }) } })
  if (!url) return
  let r
  try { r = await plgResolve(url) } catch (err) { await modal({ title: tt('플러그인을 설치할 수 없습니다'), body: err.message }); return }
  if (r.catalog) await plgBrowse(r)
  else await plgInstall(r.bundle)
}
/** 둘러보기: 플러그인 목록을 새로 받아 보인다(기억하지 않는다). 고르면 그 플러그인을 받아 설치 검토 창으로 */
async function plgOpenCatalog(url = plgCatalogUrl()) {
  let r
  try { r = await plgResolve(url) } catch (err) { await modal({ title: tt('플러그인 목록을 받지 못했습니다'), body: err.message }); return }
  if (!r.catalog) { await plgInstall(r.bundle); return }
  await plgBrowse(r)
}
async function plgBrowse({ catalog, base }) {
  const list = h('div', { class: 'plg-cat' })
  const paint = () => {
    list.textContent = ''
    if (!catalog.plugins.length) { list.append(h('p', { class: 'x-note' }, tt('이 목록에는 플러그인이 없습니다'))); return }
    for (const p of catalog.plugins) {
      const have = plgById(p.id), same = have && have.manifest.version === p.version
      const btn = h('button', { type: 'button', class: 'xb' + (same ? '' : ' primary'), disabled: !!same, onclick: async () => {
        btn.disabled = true
        try { await plgInstall(await plgFetch(new URL(p.path, base).href)) } catch (err) { await modal({ title: tt('플러그인을 설치할 수 없습니다'), body: err.message }) }
        paint()
      } }, same ? tt('설치됨') : have ? tt('업데이트') : tt('설치'))
      list.append(h('div', { class: 'plg-cat-row', dataset: { id: p.id } },
        h('span', { class: 'plg-cat-icon' }, uiIcon(plgIcon(p.icon))),
        h('div', { class: 'plg-cat-text' },
          h('div', { class: 'plg-cat-name' }, h('b', null, p.name), p.version && h('span', { class: 'plg-ver' }, p.version), p.author && h('span', { class: 'plg-by' }, p.author)),
          p.description && h('div', { class: 'plg-cat-desc' }, p.description),
          p.permissions.length > 0 && h('div', { class: 'plg-chips' }, p.permissions.map((x) => h('span', { class: 'plg-chip', title: plgPermText(x) }, x)))),
        btn))
    }
  }
  paint()
  await modal({ title: catalog.name || tt('플러그인 둘러보기'), onOpen: ({ el }) => el.querySelector('.modal').classList.add('plg-browse'),
    body: h('div', null, catalog.description && h('p', null, catalog.description), h('p', { class: 'x-note plg-cat-src' }, base), list,
      h('p', { class: 'x-note' }, tt('설치하기 전에 권한을 보여 줍니다. 목록은 열 때마다 새로 받습니다.'))),
    actions: [{ label: tt('닫기'), value: null }] })
}
