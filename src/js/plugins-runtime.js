// ---- 플러그인 실행: 격리된 틀(sandbox iframe)과 메시지 ------------------------------------------------
// 틀 하나 = sandbox="allow-scripts" iframe(srcdoc). allow-same-origin이 없어 출처가 없다: 이 페이지의 DOM · localStorage · IndexedDB ·
// 파일 핸들에 닿지 못하고, 팝업 · 폼 제출 · 위 창 이동도 막힌다. 틀 안의 CSP가 바깥 요청을 manifest의 'net:' 주소로만 연다.
// 앱과는 MessageChannel 하나로만 말한다(틀이 처음 뜰 때 앱이 포트를 건넨다). 틀이 다른 주소로 옮겨 가면(두 번째 load) 그 플러그인을 멈춘다:
// 옮겨 간 곳에 포트를 다시 건네지 않는다.
// 틀의 맥락(context):
// · main — 플러그인마다 보이지 않는 틀 하나(PLR.hosts). onload를 돌리고, 등록한 것(명령 · 슬래시 · 블록 · 보기 · 패널 · 수식 · AI 도구 · 설정)을
//   알린다(ready, 그 뒤로 바뀌면 reg). 명령 · 수식 · AI 도구는 이 틀에서 돈다.
// · block — 플러그인 블록마다(blocks.define · pages.define의 render). 높이는 내용을 따른다.
// · view — 데이터베이스의 플러그인 보기마다(views.define). 그 데이터베이스의 행을 받는다.
// · panel — 오른쪽 사이드바에서 연 패널(panels.add). 그 탭이 보이는 동안만 산다(plugins-ui.js · right-side.js).
// 블록 · 보기 틀은 목록을 다시 그려도 살아남는다(block-media.js의 keepNode — moveBefore로 옮긴다). 요청(call)은 plugins-api.js가 권한을 보고 처리한다.
// 플러그인 블록(문서 JSON): { type: 'plugin', plugin: 플러그인 id, kind: 블록 종류, data: JSON, snap?: { text, html }, full?: true(페이지 종류) }
//   bind?: 데이터 연결(plugins-data.js) · height?: 사용자가 끌어서 정한 높이(없으면 내용을 따른다)
//   snap은 플러그인이 ctx.update(data, snap)로 남긴 마지막 모습이다. 플러그인이 없거나 멈춘 곳(다른 브라우저 · 내보내기)은 이것을 보인다.
const PLR = {
  hosts: new Map(), // 플러그인 id → 주 틀 { rec, frame, port, ready, subs, cmds, slash, blocks, views, panels, status, formulas, tools, settings, waits }
  views: new Set(), // 보이는 틀 { key, type: 'block'|'view'|'panel', rec, frame, port, sig, subs, … }
  byKey: new Map(), // keepNode 열쇠 → 보이는 틀
  pending: new Map(), // keepNode 열쇠 → 마지막으로 그릴 때의 값(블록 id · 보기 데이터)
  errors: new Map(), // 플러그인 id → 멈춘 까닭(글)
  logs: new Map(), // 플러그인 id → 최근 실행 오류의 글(AI가 만든 블록을 고칠 때 읽는다 — plugins-ai.js)
  cssBad: new Map(), // 플러그인 id → 받아들이지 않은 스타일의 까닭
  box: null, // 주 틀을 두는 숨은 상자
  syncQueued: false,
  themeObs: null,
  seq: 0,
  runs: new Map(), // 실행 번호(또는 'p:'+플러그인 id = 명령 밖의 진행) → { id, cmd, label, btn(도는 상단 단추), anchor(결과 알림 자리), progress, shown }
  busy: null, // 상단 바에 올린 진행(sync-progress.js의 busyJob) — 돌고 있는 명령의 글
}
const PLG_FRAME_H = { min: 24, max: 10000, first: 44, view: 240 }

// ---- 틀 ----
/** 앱 화면의 색 · 글꼴 변수: 틀 안의 플러그인이 같은 모양으로 그리게 */
function plgTheme() {
  const cs = getComputedStyle(document.documentElement), vars = {}
  for (const v of ['--bg', '--fg', '--muted', '--faint', '--line', '--accent', '--hover', '--sel', '--callout', '--code-bg', '--danger', '--ok', '--warn', '--font', '--mono']) vars[v] = cs.getPropertyValue(v).trim()
  return { mode: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light', vars }
}
/** 틀 안의 CSP: 기본은 바깥으로 아무 요청도 못 한다. 'net:' 권한의 주소만 연다 */
function plgCsp(rec) {
  const net = (rec.manifest.permissions || []).filter((p) => p.startsWith('net:')).map((p) => ' ' + p.slice(4)).join('')
  return [`default-src 'none'`, `script-src 'unsafe-inline' 'unsafe-eval'`, `style-src 'unsafe-inline'`, `img-src data: blob:${net}`, `media-src data: blob:${net}`,
    `font-src data:${net}`, `connect-src${net || " 'none'"}`, `worker-src blob:`, `base-uri 'none'`, `form-action 'none'`].join('; ')
}
const plgJson = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
/** 틀의 HTML. 플러그인 코드는 글(JSON 문자열)로 넣고 SDK가 실행한다: 코드 안의 어떤 글자도 HTML로 읽히지 않는다 */
function plgSrcdoc(rec, ctx) {
  const t = plgTheme(), vars = Object.entries(t.vars).map(([k, v]) => `${k}:${v}`).join(';')
  const boot = { id: rec.id, manifest: rec.manifest, ctx, app: APP_VERSION, lang: UI_LANG, locale: UI_LOCALE, theme: t }
  const S0 = '<scr' + 'ipt>'
  const body = ctx === 'panel' ? 'html,body{height:100%}body{overflow:auto}' : 'body{overflow:hidden}'
  return '<!DOCTYPE html><html lang="' + escapeHtml(UI_LANG) + '"><head><meta charset="utf-8">'
    + '<meta http-equiv="Content-Security-Policy" content="' + escapeHtml(plgCsp(rec)) + '">'
    + '<style>:root{color-scheme:' + t.mode + ';' + vars + '}html,body{margin:0;padding:0;background:transparent}'
    + 'body{color:var(--fg);font:15px/1.5 var(--font);display:flow-root}' + body + '</style></head><body><div id="root"></div>'
    + S0 + 'window.__plg=' + plgJson(boot) + ';window.__plgMain=' + plgJson(rec.main) + SCRIPT_CLOSE
    + S0 + '(' + plgSdk.toString() + ')()' + SCRIPT_CLOSE + '</body></html>'
}
/** 격리된 틀 하나. onMsg(메시지, 포트) · onDead(까닭): 다른 주소로 옮겨 가면 */
function plgFrame(rec, ctx, onMsg, onDead) {
  const t = plgTheme()
  const f = h('iframe', { class: 'plg-frame', sandbox: 'allow-scripts', referrerpolicy: 'no-referrer', title: rec.manifest.name, 'data-norubber': '', scrolling: ctx === 'panel' ? 'auto' : 'no',
    style: 'color-scheme:' + t.mode, dataset: { plugin: rec.id, ctx } })
  f.srcdoc = plgSrcdoc(rec, ctx)
  let win = null
  f.addEventListener('load', () => {
    // 같은 창에서 다시 load = 틀 안의 코드가 다른 주소로 옮겨 갔다(바깥으로 내용을 실어 보낼 수 있다) → 멈춘다.
    // 창이 바뀌었으면 앱이 틀을 DOM에서 빼었다 다시 넣은 것(moveBefore가 없는 브라우저 등)이라 같은 srcdoc이 새로 떴다 → 다시 잇는다
    const w = f.contentWindow
    if (win && w === win) { onDead(tt('플러그인이 틀 밖의 주소로 옮겨 가려 해서 멈췄습니다')); return }
    win = w
    if (f.plgPort) { try { f.plgPort.close() } catch { /* 이미 닫힘 */ } }
    const ch = new MessageChannel()
    ch.port1.onmessage = (e) => { if (isObj(e.data)) onMsg(e.data, ch.port1) }
    f.plgPort = ch.port1
    f.contentWindow.postMessage({ offidia: 'port' }, '*', [ch.port2])
  })
  return f
}
const plgPost = (port, m) => { if (port) { try { port.postMessage(m) } catch (err) { console.warn('[offidia] 플러그인에 보내지 못함', err) } } }
function plgBox() {
  if (!PLR.box || !PLR.box.isConnected) { PLR.box = h('div', { class: 'plg-hosts', hidden: true, 'data-transient': '' }); document.body.append(PLR.box) }
  return PLR.box
}

// ---- 실행 상태 맞추기 ----
/** PLG.list와 상태(허용 · 끔 · 안전 모드)에 맞춰 주 틀을 띄우거나 거두고, 스타일 · 슬래시 · 단추 · 패널을 다시 단다 */
function plgSync() {
  for (const [id, host] of [...PLR.hosts]) {
    const rec = plgById(id)
    if (rec !== host.rec || plgState(rec) !== 'run') plgStopHost(id)
  }
  for (const rec of PLG.list) if (plgState(rec) === 'run' && !PLR.hosts.has(rec.id)) plgStartHost(rec)
  for (const v of [...PLR.views]) if (plgState(v.rec) !== 'run' || plgById(v.rec.id) !== v.rec) plgDropView(v, v.type === 'panel')
  plgApplyStyles()
  plgUiSync()
  if (!PLR.themeObs && typeof MutationObserver === 'function') {
    PLR.themeObs = new MutationObserver(plgThemeBroadcast)
    PLR.themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'lang'] })
  }
}
function plgStartHost(rec) {
  const host = { rec, frame: null, port: null, ready: false, subs: new Set(), cmds: [], slash: [], blocks: {}, views: {}, panels: [], status: [], formulas: [], tools: [], settings: [], waits: new Map() }
  host.frame = plgFrame(rec, 'main', (m, port) => { host.port = port; plgOnMain(host, m, port) }, (why) => plgStop(rec.id, why))
  PLR.hosts.set(rec.id, host)
  plgBox().append(host.frame)
}
function plgStopHost(id) {
  const host = PLR.hosts.get(id)
  if (!host) return
  PLR.hosts.delete(id)
  plgRunsEnd(id)
  plgPost(host.port, { t: 'unload' })
  if (host.port) host.port.close()
  host.frame.remove()
  for (const w of host.waits.values()) w.reject(new Error(tt('플러그인이 멈췄습니다')))
  host.waits.clear()
  plgFxForget(id)
  plgUiSync()
}
function plgDropView(v, removeFrame = false) {
  PLR.views.delete(v)
  if (PLR.byKey.get(v.key) === v) PLR.byKey.delete(v.key)
  if (v.port) v.port.close()
  v.port = null
  if (removeFrame && v.frame && v.frame.isConnected) v.frame.remove()
  if (v.type === 'panel') plgPanelGone(v)
}
/** 실행 중 멈춤(다른 주소로 옮겨 감 등): 그 플러그인의 틀을 모두 거두고 블록은 마지막 모습으로 */
function plgStop(id, why) {
  if (PLR.errors.has(id)) return
  PLR.errors.set(id, why)
  console.warn('[offidia] 플러그인을 멈췄습니다:', id, why)
  const rec = plgById(id)
  toast(tt('{name}: {why}', { name: rec ? rec.manifest.name : id, why }), 6000)
  plgSync()
  renderAll()
}
/** 지금 돌고 있는 모든 틀(주 틀 · 보이는 틀) */
function* plgFrames() { yield* PLR.hosts.values(); yield* PLR.views }
function plgThemeBroadcast() {
  const theme = plgTheme()
  for (const f of plgFrames()) { f.frame.style.colorScheme = theme.mode; plgPost(f.port, { t: 'theme', theme }) }
}
/** 사건 알림: 그 사건을 듣는(on) 틀에만. read: 문서 읽기 권한이 있는 플러그인에만 */
function plgEmit(name, detail, read = false) {
  for (const f of plgFrames()) {
    if (!f.port || !f.subs.has(name)) continue
    if (read && !(f.rec.manifest.permissions || []).includes('doc:read')) continue
    plgPost(f.port, { t: 'event', name, detail })
  }
}

// ---- 앱 화면의 스타일(manifest styles): 바깥 주소를 부르는 CSS는 받지 않는다 ----
/** CSS가 바깥 자원을 부르지 않는지 본다(url() · @import · image-set 등). 부르면 null. 이스케이프로 감춘 것(u\72l)도 풀어서 본다 */
function plgSafeCss(css) {
  const s = String(css).replace(/\/\*[\s\S]*?\*\//g, '')
  const plain = s.replace(/\\([0-9a-fA-F]{1,6})\s?/g, (m, x) => { const c = parseInt(x, 16); return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : '\ufffd' })
    .replace(/\\(.)/g, '$1').toLowerCase()
  if (/@import|image-set\s*\(|(?:^|[^a-z-])image\s*\(|cross-fade\s*\(|element\s*\(|expression\s*\(|-moz-binding|behavior\s*:|(?:^|[^a-z-])src\s*\(/.test(plain)) return null
  for (const m of plain.matchAll(/url\s*\(\s*(['"]?)\s*([^'")\s]*)/g)) if (!m[2].startsWith('data:')) return null
  return s
}
function plgApplyStyles() {
  for (const el of $$('style[data-plg]')) el.remove()
  PLR.cssBad.clear()
  let any = false
  for (const rec of PLG.list) {
    if (!rec.styles || plgState(rec) !== 'run') continue
    const css = plgSafeCss(rec.styles)
    if (css == null) { PLR.cssBad.set(rec.id, tt('바깥 주소를 부르는 스타일(url · @import)은 쓰지 않습니다')); continue }
    document.head.append(h('style', { 'data-plg': rec.id, 'data-transient': '' }, css))
    any = true
  }
  if (any) applyTheme() // 플러그인 스타일의 prefers-color-scheme 규칙도 앱 테마를 따르게
}

// ---- 등록(ready · reg): 믿지 않는 값이라 모양과 크기를 맞춘다 ----
const plgIdOk = (s) => typeof s === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(s)
const plgArr = (v, n) => (Array.isArray(v) ? v.filter(isObj).slice(0, n) : [])
/** 단축키 글: Mod · Ctrl · Alt · Shift · Meta와 키 하나. 조합 키가 없으면(글자 입력을 가로채므로) 받지 않는다 */
function plgHotkeyOf(s) {
  const parts = str(s).split('+').map((x) => x.trim()).filter(Boolean)
  if (parts.length < 2 || parts.length > 5) return ''
  const key = parts.pop(), mods = new Set(parts.map((x) => x.toLowerCase()))
  if ([...mods].some((m) => !['mod', 'ctrl', 'alt', 'shift', 'meta', 'cmd'].includes(m))) return ''
  if (!mods.has('mod') && !mods.has('ctrl') && !mods.has('alt') && !mods.has('meta') && !mods.has('cmd')) return ''
  if (!/^([A-Za-z0-9]|F([1-9]|1[0-2])|[[\];',./`\\=-])$/.test(key)) return ''
  return [...['mod', 'ctrl', 'alt', 'shift', 'meta', 'cmd'].filter((m) => mods.has(m)).map((m) => m[0].toUpperCase() + m.slice(1)), key.length === 1 ? key.toUpperCase() : key].join('+')
}
const PLG_SETTING_TYPES = ['text', 'textarea', 'number', 'toggle', 'select', 'secret']
function plgSettingsOf(list) {
  const seen = new Set()
  return plgArr(list, 40).filter((f) => plgIdOk(f.key) && !seen.has(f.key) && seen.add(f.key)).map((f) => {
    const type = PLG_SETTING_TYPES.includes(f.type) ? f.type : 'text'
    const o = { key: f.key, type, label: str(f.label).slice(0, 80) || f.key, description: str(f.description).slice(0, 300), placeholder: str(f.placeholder).slice(0, 120) }
    if (type === 'select') o.options = plgArr((Array.isArray(f.options) ? f.options : []).map((x) => (isObj(x) ? x : { value: x, label: x })), 50)
      .map((x) => ({ value: str(x.value).slice(0, 200), label: str(x.label != null ? x.label : x.value).slice(0, 80) }))
    if (type !== 'secret' && f.default !== undefined) { try { o.default = plgJsonValue(f.default, 'default') } catch { /* 버린다 */ } }
    return o
  })
}
/** 상태 표시줄 항목(statusBar.add): 글만 받는다. command는 누르면 실행할 이 플러그인의 명령 */
const plgStatusOf = (list) => plgArr(list, 5).filter((s) => plgIdOk(s.id)).map((s) => ({ id: s.id, text: str(s.text).replace(/\s+/g, ' ').trim().slice(0, 60),
  icon: str(s.icon).slice(0, 64), title: str(s.title).slice(0, 200), command: plgIdOk(s.command) ? s.command : '' })).filter((s) => s.text || s.icon)
function plgReg(host, m) {
  const first = !host.ready
  host.ready = true
  host.subs = new Set((Array.isArray(m.subs) ? m.subs : []).map(str).slice(0, 20))
  host.cmds = plgArr(m.cmds, 50).filter((c) => plgIdOk(c.id)).map((c) => ({ id: c.id, name: str(c.name).slice(0, 80) || c.id, hotkey: plgHotkeyOf(c.hotkey),
    toolbar: isObj(c.toolbar) ? { icon: str(c.toolbar.icon).slice(0, 64), title: str(c.toolbar.title).slice(0, 80) } : null }))
  host.slash = plgArr(m.slash, 50).filter((s) => plgIdOk(s.id))
  host.blocks = {}
  if (isObj(m.blocks)) for (const [k, d] of Object.entries(m.blocks).slice(0, 50)) if (plgIdOk(k) && isObj(d)) host.blocks[k] = { name: str(d.name).slice(0, 80) || k, icon: str(d.icon).slice(0, 64), data: d.data, page: !!d.page, decl: plgDecl(d) }
  host.views = {}
  if (isObj(m.views)) for (const [k, d] of Object.entries(m.views).slice(0, 20)) if (plgIdOk(k) && isObj(d)) host.views[k] = { name: str(d.name).slice(0, 80) || k, icon: str(d.icon).slice(0, 64), decl: plgDecl(d) }
  host.panels = plgArr(m.panels, 10).filter((p) => plgIdOk(p.id)).map((p) => ({ id: p.id, name: str(p.name).slice(0, 80) || p.id, icon: str(p.icon).slice(0, 64) }))
  host.status = plgStatusOf(m.status)
  const fx = plgArr(m.formulas, 50).filter((f) => /^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(str(f.name))).map((f) => ({ name: f.name, args: str(f.args).slice(0, 120),
    description: str(f.description).slice(0, 300), example: str(f.example).slice(0, 120) }))
  const fxChanged = JSON.stringify(fx) !== JSON.stringify(host.formulas)
  host.formulas = fx
  host.tools = plgArr(m.tools, 30).filter((t) => /^[A-Za-z0-9_-]{1,40}$/.test(str(t.name))).map((t) => ({ name: t.name, description: str(t.description).slice(0, 1000),
    parameters: isObj(t.parameters) ? t.parameters : { type: 'object', properties: {} } }))
  host.settings = plgSettingsOf(m.settings)
  if (fxChanged) { plgFxForget(host.rec.id); if (!first || fx.length) plgFxRefresh() }
  plgUiSync()
  for (const v of PLR.views) if (v.rec === host.rec && v.type !== 'panel') plgViewPush(v) // 선언(데이터 소스)은 주 틀이 알린다
  if (first) plgEmitTo(host, 'settings', plgSettingsValues(host.rec, host.settings))
}
const plgEmitTo = (f, name, detail) => { if (f.port && f.subs.has(name)) plgPost(f.port, { t: 'event', name, detail }) }

// ---- 주 틀의 메시지 ----
function plgOnMain(host, m, port) {
  if (m.t === 'ready' || m.t === 'reg') { plgReg(host, m); return }
  if (m.t === 'status') { host.status = plgStatusOf(m.items); plgStatusSync(); return } // 글이 자주 바뀌므로(타이머 등) 등록 전체를 다시 맞추지 않는다
  if (m.t === 'ran') { const run = PLR.runs.get(m.rid); if (run && run.id === host.rec.id) plgRunDone(m.rid, m); return }
  if (m.t === 'reply') { // 수식 · AI 도구의 답
    const w = host.waits.get(m.id)
    if (w) { host.waits.delete(m.id); if (m.ok) w.resolve(m.value); else w.reject(new Error(str(m.error).slice(0, 500) || 'error')) }
    return
  }
  plgCommon(host, m, port)
}
/** 주 틀에 일을 맡기고 답을 기다린다(수식 · AI 도구) */
function plgAsk(id, kind, name, args, ms = 30000) {
  const host = PLR.hosts.get(id)
  if (!host || !host.port) return Promise.reject(new Error(tt('플러그인이 아직 준비되지 않았습니다')))
  const rid = ++PLR.seq
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { host.waits.delete(rid); reject(new Error(tt('플러그인이 답하지 않습니다'))) }, ms)
    host.waits.set(rid, { resolve: (v) => { clearTimeout(timer); resolve(v) }, reject: (e) => { clearTimeout(timer); reject(e) } })
    plgPost(host.port, { t: kind, id: rid, name, args })
  })
}
/** 모든 틀: 요청과 오류 알림 */
function plgCommon(src, m, port) {
  if (m.t === 'call') { void plgCall(src, m, port); return }
  if (m.t === 'error') {
    const log = PLR.logs.get(src.rec.id) || []
    log.push(str(m.message).slice(0, 600))
    PLR.logs.set(src.rec.id, log.slice(-10))
    console.warn('[offidia] 플러그인 오류 · ' + src.rec.id + ':', str(m.message).slice(0, 2000))
  }
}
async function plgCall(src, m, port) {
  let res
  try { res = { t: 'res', id: m.id, ok: true, value: await plgOp(src, str(m.op), Array.isArray(m.args) ? m.args : []) } } catch (err) {
    res = { t: 'res', id: m.id, ok: false, error: String((err && err.message) || err).slice(0, 500) }
  }
  if (res.ok) { try { res.value = res.value === undefined ? null : JSON.parse(JSON.stringify(res.value)) } catch { res = { t: 'res', id: m.id, ok: false, error: 'result is not JSON' } } }
  plgPost(port, res)
}
/** 블록 데이터 · 설정 값: JSON으로 옮길 수 있고 크지 않아야 한다 */
function plgJsonValue(v, what) {
  let text
  try { text = JSON.stringify(v === undefined ? null : v) } catch { throw new Error(what + ' must be JSON') }
  if (text.length > PLG_LIMIT.data) throw new Error(what + ' is too large (256 KB max)')
  return JSON.parse(text)
}
/** 플러그인이 남긴 마지막 모습: 글 · 서식 있는 글(정화) */
function plgSnap(s) {
  if (!isObj(s)) return null
  const out = {}
  const text = str(s.text).slice(0, 20000), html = str(s.html).slice(0, 100000)
  if (text) out.text = text
  if (html) out.html = sanitizeInline(html)
  return out.text || out.html ? out : null
}

// ---- 명령 · 슬래시 ----
/** ⋯ 메뉴의 "플러그인" 묶음: 돌고 있는 플러그인의 명령. anchor: 메뉴를 연 단추(결과 알림을 그 밑에) */
function plgMenuItems(anchor = null) {
  const items = []
  for (const host of PLR.hosts.values()) for (const c of host.cmds) items.push({ label: c.name, icon: 'puzzle', hint: c.hotkey ? shortcutLabel(plgHotkeyLabel(c.hotkey)) : host.rec.manifest.name, action: () => plgRunCommand(host.rec.id, c.id, anchor) })
  return items.length ? [{ section: tt('플러그인') }, ...items] : []
}
/** 어디서 실행하든(단추 · ⋯ 메뉴 · 단축키) 그 명령의 상단 단추가 보이면 그것이 돌고 결과 알림도 그 밑에 뜬다.
 *  단추가 없으면 anchor(⋯ 메뉴로 실행했으면 ⋯ 단추) 밑에, 그것도 없으면(단축키) 화면 아래에 */
const plgCmdBtn = (id, cmd) => (ui.plgBar && [...ui.plgBar.children].find((b) => b.dataset.plugin === id && b.dataset.cmd === cmd && b.getClientRects().length)) || null
function plgRunCommand(id, cmd, anchor = null) {
  const host = PLR.hosts.get(id), c = host && host.cmds.find((x) => x.id === cmd), btn = plgCmdBtn(id, cmd)
  plgRunStart(id, { t: 'run', kind: 'command', id: cmd, ctx: { pageId: S.pageId, mode: S.mode } }, { cmd, label: c ? str(c.name) : cmd, btn, anchor: btn || anchor })
}

// ---- 실행 중 표시: 명령 · 슬래시가 끝날 때까지 ----
// 단추는 곧바로 돌고, 0.6초가 넘으면 끝날 때까지 상단 바의 상태 표시에 진행 글이 보인다(글은 ui.progress로 바꾼다 — 다른 진행과 같은 자리,
// sync-progress.js의 busyJob). 결과(ui.toast)와 던진 오류는 실행한 자리 밑의 알림으로 보인다.
const PLG_BUSY = { button: 120, show: 600, free: 120000, cap: 600000 }
const plgRunOf = (id) => { let run = null; for (const r of PLR.runs.values()) if (r.id === id && !r.free) run = r; return run }
const plgBusyBtn = (btn, on) => { if (!btn) return; btn.classList.toggle('busy', on); if (on) btn.setAttribute('aria-busy', 'true'); else btn.removeAttribute('aria-busy') }
function plgRunStart(id, msg, o) {
  const host = PLR.hosts.get(id)
  if (!host || !host.port) { toast(tt('플러그인이 아직 준비되지 않았습니다'), 2800, { anchor: o.anchor }); return }
  if (o.btn) for (const r of PLR.runs.values()) if (r.id === id && r.cmd === o.cmd && r.btn) return // 아직 도는 단추를 또 눌렀다
  const rid = ++PLR.seq, run = { id, cmd: o.cmd || '', label: o.label || '', btn: o.btn || null, anchor: o.anchor || null, progress: '', shown: false }
  PLR.runs.set(rid, run)
  setTimeout(() => { if (PLR.runs.get(rid) === run) plgBusyBtn(run.btn, true) }, PLG_BUSY.button)
  setTimeout(() => { if (PLR.runs.get(rid) === run) { run.shown = true; plgBusyRender() } }, PLG_BUSY.show)
  setTimeout(() => { if (PLR.runs.get(rid) === run) plgRunDone(rid) }, PLG_BUSY.cap) // 끝을 알리지 않는 명령: 10분 뒤에는 표시를 걷는다
  plgPost(host.port, { ...msg, rid })
}
function plgRunDone(rid, m) {
  const run = PLR.runs.get(rid)
  if (!run) return
  PLR.runs.delete(rid)
  plgBusyBtn(run.btn, false)
  plgBusyRender()
  if (m && m.ok === false && !run.free) {
    const rec = plgById(run.id)
    toast(tt('{name}: {why}', { name: rec ? rec.manifest.name : run.id, why: str(m.error).slice(0, 300) || run.label }), 6000, { anchor: run.anchor })
  }
}
function plgRunsEnd(id) { for (const [rid, r] of [...PLR.runs]) if (r.id === id) plgRunDone(rid) }
/** 가장 늦게 시작해 0.6초를 넘긴 실행의 진행 글을 상단 바에 올리거나, 남은 것이 없으면 걷는다 */
function plgBusyRender() {
  let run = null
  for (const r of PLR.runs.values()) if (r.shown) run = r
  if (!run) { if (PLR.busy) { PLR.busy.stop(); PLR.busy = null } return }
  const rec = plgById(run.id), msg = (rec ? rec.manifest.name : run.id) + ': ' + (run.progress || run.label + '…')
  if (PLR.busy) PLR.busy.say(msg)
  else PLR.busy = busyJob(msg)
}
/** ui.progress(글): 지금 도는 명령의 진행 글(빈 글이면 기본 글로). 명령 밖(블록 · 패널의 단추 등)에서는 ui.progress()로 걷거나 2분 뒤 걷힌다 */
function plgProgress(id, text) {
  const run = plgRunOf(id)
  if (run) { run.progress = text; run.shown = true; plgBusyRender(); return }
  const key = 'p:' + id, old = PLR.runs.get(key)
  if (old) clearTimeout(old.timer)
  if (!text) { if (old) plgRunDone(key); return }
  const free = { id, cmd: '', label: '', btn: null, anchor: null, progress: text, shown: true, free: true }
  free.timer = setTimeout(() => { if (PLR.runs.get(key) === free) plgRunDone(key) }, PLG_BUSY.free)
  PLR.runs.delete(key); PLR.runs.set(key, free)
  plgBusyRender()
}
/** ui.toast: 명령이 도는 중이면 그 명령을 실행한 자리(단추 · ⋯ 단추) 밑에 */
function plgToast(id, text) {
  const rec = plgById(id), run = plgRunOf(id)
  toast((rec ? rec.manifest.name : id) + ': ' + text, 4000, { anchor: run && run.anchor })
}
/** 아이콘: 앱 아이콘 이름이면 그대로, 아니면 페이지 아이콘 묶음의 Lucide 이름으로 */
const plgIcon = (v) => (typeof v === 'string' && /^[a-z0-9-]{1,64}$/.test(v) ? (Object.hasOwn(ICONS, v) ? v : 'icon:' + v) : 'puzzle')
/** 돌고 있는 플러그인의 슬래시 항목을 MORE_SLASH에 단다(plugin 필드가 있는 것은 슬래시 메뉴의 "플러그인" 구획에 보인다).
 *  페이지 종류(pages.define)는 저절로 "… 페이지" 항목이 생긴다: 하위 페이지를 만들고 그 자리에 링크를 둔다 */
function plgSlashSync() {
  for (let i = MORE_SLASH.length - 1; i >= 0; i--) if (MORE_SLASH[i].plugin) MORE_SLASH.splice(i, 1)
  for (const host of PLR.hosts.values()) {
    if (!host.ready) continue
    const rec = host.rec
    for (const it of host.slash) {
      const kind = str(it.block), def = kind && isObj(host.blocks[kind]) ? host.blocks[kind] : null
      if (kind && !def) continue
      const label = str(it.label).slice(0, 80) || str(it.id)
      const item = { t: 'plg:' + rec.id + ':' + str(it.id), plugin: rec.id, label, hint: str(it.hint).slice(0, 120) || (label === rec.manifest.name ? '' : rec.manifest.name),
        icon: plgIcon(it.icon || (def && def.icon)), kw: str(it.keywords) + ' ' + rec.manifest.name + ' plugin' + (kind ? ' custom block 커스텀 블록' : '') } // i18n-ignore
      if (def && def.page) item.run = (b, el) => { commit(() => syncEditable(el), { render: false }); plgNewPluginPage(rec.id, kind, { from: b, data: it.data }) }
      else if (kind) item.make = () => newBlock('plugin', { plugin: rec.id, kind, data: cloneJson(it.data != null ? it.data : def.data != null ? def.data : {}), snap: { text: str(def.name) || kind } })
      else item.run = (b, el) => {
        commit(() => syncEditable(el), { render: false })
        plgRunStart(rec.id, { t: 'run', kind: 'slash', id: str(it.id), ctx: { pageId: S.pageId, blockId: b.id, mode: S.mode } }, { label })
      }
      MORE_SLASH.push(item)
    }
    for (const [kind, def] of Object.entries(host.blocks)) {
      if (!def.page || host.slash.some((s) => str(s.block) === kind)) continue
      MORE_SLASH.push({ t: 'plg:' + rec.id + ':page:' + kind, plugin: rec.id, label: tt('{name} 페이지', { name: def.name }), hint: rec.manifest.name,
        icon: plgIcon(def.icon), kw: def.name + ' page ' + rec.manifest.name + ' plugin custom page 커스텀 페이지', // i18n-ignore
        run: (b, el) => { commit(() => syncEditable(el), { render: false }); plgNewPluginPage(rec.id, kind, { from: b }) } })
    }
  }
}
/** 플러그인 페이지 종류로 새 페이지: 본문은 그 플러그인의 전체 페이지 블록 하나. from(블록)이 있으면 지금 페이지의 하위 페이지로 만들고 그 블록 자리에 링크를 둔다 */
function plgNewPluginPage(id, kind, { from = null, data } = {}) {
  const host = PLR.hosts.get(id), def = host && host.blocks[kind]
  if (!def || !needEdit()) return null
  const parent = from ? curPage() : null
  const np = newPage(def.name, parent ? parent.id : null)
  if (def.icon) np.icon = 'icon:' + def.icon
  np.blocks = [newBlock('plugin', { plugin: id, kind, full: true, data: cloneJson(data != null ? data : def.data != null ? def.data : {}), snap: { text: def.name } })]
  commit(() => {
    S.doc.pages.push(np)
    if (from && parent) {
      const i = parent.blocks.findIndex((x) => x.id === from.id), blk = parent.blocks[i]
      if (blk && blk.type === 'p' && !htmlToText(blk.html || '').trim()) parent.blocks[i] = { ...newBlock('page', { page: np.id }), id: blk.id, ...(blk.indent ? { indent: blk.indent } : null) }
      else insertAfter(from.id, newBlock('page', { page: np.id }))
    }
  }, { render: false })
  go(np.id)
  return np.id
}

// ---- 보이는 틀(블록 · 보기 · 패널) ----
const plgViewEdit = (p) => S.mode === 'edit' && !!p && !pageLocked(p)
/** 블록 틀(레이아웃 모듈 포함)에 보낼 것. 블록이 없어졌으면 null */
function plgBlockMsg(v) {
  const p = pageById(v.pageId), b = plgNodeAt(plgRefOf(v))
  if (!p || !b) return null
  return { t: 'render', ctx: 'block', kind: b.kind, data: b.data === undefined ? null : b.data, edit: plgViewEdit(p), page: !!b.full, module: !!v.mod, fixed: Number(b.height) || 0, blockId: v.blockId, pageId: p.id, ...plgLinked(v) }
}
/** 블록이 든 페이지(지금 페이지가 아니라 미리 보기 창 등에 그려질 수도 있다) */
function plgPageOfBlock(id) {
  const cur = curPage()
  if (cur && cur.blocks.some((x) => x.id === id)) return cur
  return S.doc.pages.find((p) => p.blocks.some((x) => x.id === id)) || null
}
/** keepNode 자리 하나. 보관해 둔 틀이 있으면 그것을(상태를 지킨 채) 되돌리고, 없으면 새 틀을 만든다. fields: 이번에 그릴 값 */
function plgKeep(key, rec, type, fields) {
  PLR.pending.set(key, fields)
  if (!PLR.syncQueued) { PLR.syncQueued = true; queueMicrotask(() => queueMicrotask(plgViewsSync)) } // keepNode가 자리를 채운 뒤
  return keepNode(key, () => {
    const old = PLR.byKey.get(key)
    if (old) plgDropView(old, true)
    const v = { key, type, rec, frame: null, port: null, sig: '', subs: new Set() }
    v.frame = plgFrame(rec, type, (m, port) => plgOnView(v, m, port), (why) => plgStop(rec.id, why))
    v.frame.style.height = (type === 'view' ? PLG_FRAME_H.view : PLG_FRAME_H.first) + 'px'
    PLR.views.add(v)
    PLR.byKey.set(key, v)
    return v.frame
  })
}
function plgOnView(v, m, port) {
  if (m.t === 'ready' || m.t === 'reg') {
    v.subs = new Set((Array.isArray(m.subs) ? m.subs : []).map(str).slice(0, 20))
    if (m.t === 'ready') { v.port = port; v.sig = ''; plgViewPush(v) }
    return
  }
  if (m.t === 'height') {
    if (v.type === 'panel' || v.fixed) return
    const n = Math.max(PLG_FRAME_H.min, Math.min(PLG_FRAME_H.max, Math.ceil(Number(m.h) || 0)))
    if (n && v.frame.style.height !== n + 'px') v.frame.style.height = n + 'px'
    return
  }
  plgCommon(v, m, port)
}
/** 보이는 틀에 지금 값을 보낸다(달라졌을 때만) */
function plgViewPush(v) {
  Object.assign(v, PLR.pending.get(v.key) || {})
  if (!v.port) return
  let msg
  if (v.type === 'block') {
    msg = plgBlockMsg(v)
    if (!msg) return
    plgLinkBar(v)
    if (msg.fixed) v.frame.style.height = msg.fixed + 'px'
    v.fixed = msg.fixed // 풀리면 틀이 내용의 높이를 다시 알린다
    const sig = JSON.stringify(msg)
    if (sig === v.sig) return
    v.sig = sig
  } else if (v.type === 'view') {
    if (!v.payload) return
    plgLinkBar(v)
    msg = { t: 'render', ctx: 'view', ...v.payload, ...plgLinked(v) }
    const sig = JSON.stringify(msg)
    if (sig === v.sig) return
    v.sig = sig
  } else {
    msg = { t: 'render', ctx: 'panel', id: v.panelId, pageId: S.pageId, mode: S.mode }
    const sig = 'panel:' + v.panelId // 한 번만 그린다: 페이지 · 모드가 바뀌면 page · mode 사건으로 알린다
    if (sig === v.sig) return
    v.sig = sig
  }
  plgPost(v.port, msg)
}
/** 다시 그린 뒤: 살아 있는 틀에 값을 맞추고, 화면에서 사라진 틀은 거둔다 */
function plgViewsSync() {
  PLR.syncQueued = false
  for (const v of [...PLR.views]) {
    if (!v.frame.isConnected) { plgDropView(v); continue }
    plgViewPush(v)
  }
  for (const k of [...PLR.pending.keys()]) if (!PLR.byKey.has(k)) PLR.pending.delete(k)
}
const plgBlockLabel = (b, rec) => (rec ? rec.manifest.name : str(b.plugin) || tt('플러그인 블록'))
/** 돌지 않는 까닭(글) */
function plgWhy(state, rec) {
  return { missing: tt('이 문서에 설치되지 않은 플러그인입니다'), broken: tt('플러그인을 읽을 수 없습니다'), safe: tt('안전 모드라 플러그인을 돌리지 않습니다'),
    off: tt('이 문서에서 끈 플러그인입니다'), untrusted: tt('이 브라우저에서 아직 허용하지 않은 플러그인입니다'), old: tt('더 새 offidia가 필요한 플러그인입니다'),
    stopped: rec && PLR.errors.get(rec.id) }[state] || ''
}
/** 돌지 않는 플러그인 자리의 머리: 이름 · 까닭 · 설정으로 가는 단추 */
function plgFallbackHead(label, state, rec) {
  return h('div', { class: 'plg-fb-head' }, svgIcon('puzzle'), h('b', null, label), h('span', null, plgWhy(state, rec)),
    (state === 'untrusted' || state === 'off' || state === 'safe' || state === 'stopped' || state === 'missing') && h('button', { type: 'button', class: 'xb', onclick: () => openSettings('plugins') }, tt('플러그인 설정')))
}
/** 플러그인 블록 그리기: 돌 수 있으면 격리된 틀, 아니면 마지막 모습(snap)과 까닭 */
function plgRenderBlock(b, el) {
  const rec = plgById(str(b.plugin)), state = rec ? plgState(rec) : 'missing'
  const body = h('div', { class: 'body plg-blk' + (b.full ? ' plg-full' : ''), 'data-norubber': '' })
  el.append(body)
  if (state === 'run') {
    const pg = plgPageOfBlock(b.id)
    body.append(h('div', { class: 'plg-link-slot' }), plgKeep('plg:' + b.id + ':' + rec.sha, rec, 'block', { blockId: b.id, pageId: pg ? pg.id : S.pageId }))
    if (!b.full && plgViewEdit(pg) && pg.id === S.pageId) body.append(h('div', { class: 'md-resize', title: tt('끌어서 높이 조절'), onmousedown: (e) => { const f = body.querySelector(':scope > .plg-frame'); if (f) startMediaResize(e, b.id, f) } }))
    return
  }
  const snap = isObj(b.snap) ? b.snap : null, shot = h('div', { class: 'plg-snap' })
  if (snap && snap.html) shot.innerHTML = snap.html; else shot.textContent = (snap && snap.text) || ''
  body.classList.add('plg-fallback')
  body.append(plgFallbackHead(plgBlockLabel(b, rec), state, rec), shot.textContent || shot.children.length ? shot : null)
}

defineBlock('plugin', {
  fields: ['plugin', 'kind', 'data', 'snap', 'full', 'bind', 'height'],
  init(b) { b.plugin = ''; b.kind = ''; b.data = {} },
  normalize(b, out) {
    out.plugin = PLG_ID_RE.test(str(b.plugin)) ? str(b.plugin) : ''
    out.kind = /^[A-Za-z0-9_.-]{1,64}$/.test(str(b.kind)) ? str(b.kind) : ''
    let data = null
    try { const t = JSON.stringify(b.data === undefined ? null : b.data); data = t && t.length <= PLG_LIMIT.data ? JSON.parse(t) : null } catch { data = null }
    out.data = data
    const snap = plgSnap(b.snap)
    if (snap) out.snap = snap; else delete out.snap
    if (b.full) out.full = true; else delete out.full
    plgBindNorm(b, out)
    if (Number(b.height) > 0) out.height = clampHeight(Number(b.height)); else delete out.height
  },
  render(b, el) { plgRenderBlock(b, el) },
  menu: (b) => plgBlockMenu(b),
  plain: (b) => (isObj(b.snap) && (b.snap.text || htmlToText(b.snap.html || ''))) || '',
  md: (b) => (isObj(b.snap) && (b.snap.text || htmlToText(b.snap.html || ''))) || null,
  html: (b) => (isObj(b.snap) && (b.snap.html || (b.snap.text ? '<p>' + escapeHtml(b.snap.text) + '</p>' : ''))) || '',
})

// ---- 틀 안의 SDK(window.offidia) — 틀 안에서 그대로 실행되므로 이 함수는 앱의 이름을 하나도 쓰지 않는다 ----
function plgSdk() {
  'use strict'
  const B = window.__plg, MAIN = window.__plgMain
  delete window.__plg; delete window.__plgMain
  let port = null, seq = 0, cur = null, drawn = '', regTimer = 0, stTimer = 0, booted = false
  const waits = new Map(), outbox = [], loads = [], unloads = [], listeners = new Map()
  const regs = { cmds: new Map(), slash: new Map(), blocks: new Map(), views: new Map(), panels: new Map(), status: new Map(), formulas: new Map(), tools: new Map(), settings: [] }
  const send = (m) => { if (port) port.postMessage(m); else outbox.push(m) }
  const fail = (e) => send({ t: 'error', message: String((e && e.stack) || e).slice(0, 2000) })
  const json = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v))
  const call = (op, ...args) => new Promise((resolve, reject) => {
    let a
    try { a = json(args) } catch { reject(new TypeError(op + ': arguments must be JSON')); return }
    const id = ++seq
    waits.set(id, { resolve, reject })
    send({ t: 'call', id, op, args: a })
  })
  window.addEventListener('error', (e) => fail(e.error || e.message))
  window.addEventListener('unhandledrejection', (e) => fail(e.reason))
  const fn = (f, what) => { if (typeof f !== 'function') throw new TypeError(what + ' must be a function'); return f }
  const idOk = (s, what) => { if (typeof s !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(s)) throw new TypeError(what + ': use 1-64 letters, digits, "_", "-" or "."'); return s }
  const text = (v, n) => (v == null ? '' : String(v).slice(0, n))
  const emit = (name, detail) => { for (const f of listeners.get(name) || []) { try { f(detail) } catch (e) { fail(e) } } }
  const theme = { mode: 'light', vars: {} }
  const setTheme = (t) => {
    theme.mode = t.mode; theme.vars = t.vars
    const st = document.documentElement.style
    st.colorScheme = t.mode
    for (const k of Object.keys(t.vars)) st.setProperty(k, t.vars[k])
  }
  const root = document.getElementById('root')
  const statusOut = () => [...regs.status].map(([id, s]) => ({ id, ...s }))
  const payload = () => ({
    subs: [...listeners.keys()].filter((k) => listeners.get(k).length),
    cmds: [...regs.cmds].map(([id, c]) => ({ id, name: c.name, hotkey: c.hotkey, toolbar: c.toolbar })),
    slash: [...regs.slash].map(([id, s]) => ({ id, label: s.label, hint: s.hint, icon: s.icon, keywords: s.keywords, block: s.block, data: s.data })),
    blocks: Object.fromEntries([...regs.blocks].map(([k, d]) => [k, { name: d.name, icon: d.icon, data: d.data, page: d.page, dataSources: d.dataSources, pages: d.pages }])),
    views: Object.fromEntries([...regs.views].map(([k, d]) => [k, { name: d.name, icon: d.icon, dataSources: d.dataSources, pages: d.pages }])),
    status: statusOut(),
    panels: [...regs.panels].map(([id, p]) => ({ id, name: p.name, icon: p.icon })),
    formulas: [...regs.formulas].map(([name, f]) => ({ name, args: f.args, description: f.description, example: f.example })),
    tools: [...regs.tools].map(([name, t]) => ({ name, description: t.description, parameters: t.parameters })),
    settings: regs.settings,
  })
  // 처음 연결된 뒤에 등록 · 해제한 것도 앱에 알린다(조금 모았다가 한 번에)
  const changed = () => { if (!booted) return; clearTimeout(regTimer); regTimer = setTimeout(() => send({ t: 'reg', ...payload() }), 20) }
  const reg = (map, key, val) => { map.set(key, val); changed(); return () => { if (map.get(key) === val) { map.delete(key); changed() } } }
  const statusChanged = () => { if (!booted) return; clearTimeout(stTimer); stTimer = setTimeout(() => send({ t: 'status', items: statusOut() }), 20) }
  // 연결한 데이터(ctx.sources · ctx.pages · ctx.containingPage): 값에 그것을 바꾸고 여는 함수를 붙인다
  const each = (o, f) => Object.fromEntries(Object.entries(o || {}).map(([k, x]) => [k, f(k, x)]))
  const pageFns = (key, x) => ({ ...x, update: (o) => call('page.update', key, o || {}), open: () => call('page.open', key) })
  const linked = () => ({
    sources: each(cur.sources, (key, s) => ({ ...s, openRow: (id, mode) => call('source.openRow', key, id, mode), add: (values) => call('source.add', key, values || {}),
      update: (id, values) => call('source.update', key, id, values || {}), remove: (id) => call('source.remove', key, id) })),
    pages: each(cur.pages, pageFns), containingPage: cur.containingPage ? pageFns('', cur.containingPage) : null, connect: () => call('ui.connect'),
  })
  const linkDecl = (d) => ({ dataSources: d.dataSources ? json(d.dataSources) : null, pages: d.pages ? json(d.pages) : null })
  const ctxOf = () => {
    if (cur.ctx === 'view') return { kind: cur.kind, dbId: cur.dbId, viewId: cur.viewId, title: cur.title, edit: cur.edit, properties: cur.properties, rows: cur.rows, theme, ...linked(),
      openRow: (id) => call('view.openRow', id), updateRow: (id, values) => call('doc.updateRow', id, values), addRow: (o) => call('doc.addRow', cur.dbId, o || {}) }
    if (cur.ctx === 'panel') return { id: cur.id, pageId: cur.pageId, mode: cur.mode, theme, close: () => call('ui.closePanel') }
    return { kind: cur.kind, data: cur.data, edit: cur.edit, page: cur.page, module: cur.module, blockId: cur.blockId, pageId: cur.pageId, theme, ...linked(),
      update: (data, snapshot) => { cur.data = data; return call('block.update', data, snapshot) } }
  }
  const draw = () => {
    const what = cur.ctx === 'view' ? regs.views.get(cur.kind) : cur.ctx === 'panel' ? regs.panels.get(cur.id) : regs.blocks.get(cur.kind)
    const name = cur.ctx + ':' + (cur.ctx === 'panel' ? cur.id : cur.kind)
    try {
      if (!what) { root.textContent = 'This plugin does not define ' + (cur.ctx === 'panel' ? 'the panel "' + cur.id : 'the ' + cur.ctx + ' "' + cur.kind) + '".'; drawn = ''; return }
      if (drawn === name && what.update) what.update(root, ctxOf())
      else { root.textContent = ''; what.render(root, ctxOf()); drawn = name }
    } catch (e) { fail(e) }
  }
  // 사용자가 높이를 정한 블록: 틀 안에서 #root가 스크롤한다. 풀리면 내용의 높이를 다시 알린다
  let fixed = 0
  const height = () => send({ t: 'height', h: Math.ceil(document.body.getBoundingClientRect().height) })
  const fix = (n) => {
    if (!!n === !!fixed) return
    fixed = n || 0
    Object.assign(root.style, fixed ? { height: '100vh', overflow: 'auto', boxSizing: 'border-box' } : { height: '', overflow: '', boxSizing: '' })
    if (!fixed) setTimeout(height)
  }
  const fieldTypes = ['text', 'textarea', 'number', 'toggle', 'select', 'secret']
  const api = {
    api: 1, version: B.app, lang: B.lang, locale: B.locale, context: B.ctx, theme,
    plugin: Object.freeze({ id: B.id, manifest: B.manifest }),
    // 번역: offidia.i18n({ en: { hi: 'Hello {name}' }, ko: { hi: '안녕하세요 {name}' } }) → t('hi', { name }). 화면 언어 → en → 처음 언어 → 키 그대로
    i18n(dict) {
      const d = dict && typeof dict === 'object' ? dict : {}, first = Object.values(d).find((x) => x && typeof x === 'object') || {}
      const tables = [d[B.lang], d.en, first].filter((x) => x && typeof x === 'object')
      return (key, vars) => {
        const k = String(key), hit = tables.find((tb) => typeof tb[k] === 'string')
        const s = hit ? hit[k] : k
        return vars && typeof vars === 'object' ? s.replace(/\{(\w+)\}/g, (m, n) => (n in vars ? String(vars[n]) : m)) : s
      }
    },
    onload(f) { loads.push(fn(f, 'onload')) },
    onunload(f) { unloads.push(fn(f, 'onunload')) },
    on(name, f) {
      const n = text(name, 40)
      if (!listeners.has(n)) listeners.set(n, [])
      listeners.get(n).push(fn(f, 'on'))
      changed()
      return () => { const l = listeners.get(n) || []; const i = l.indexOf(f); if (i >= 0) { l.splice(i, 1); changed() } }
    },
    commands: Object.freeze({
      add(c) {
        const id = idOk(c && c.id, 'commands.add id')
        const tb = c.toolbar ? { icon: text((c.toolbar && c.toolbar.icon) || c.icon || 'puzzle', 64), title: text((c.toolbar && c.toolbar.title) || c.name || id, 80) } : null
        return reg(regs.cmds, id, { name: text(c.name || id, 80), hotkey: text(c.hotkey, 40), toolbar: tb, run: fn(c.run, 'commands.add run') })
      },
    }),
    slash: Object.freeze({
      add(s) {
        const id = idOk(s && s.id, 'slash.add id')
        if (!s.block && typeof s.run !== 'function') throw new TypeError('slash.add: give "block" (a block kind) or "run" (a function)')
        return reg(regs.slash, id, { label: text(s.label || id, 80), hint: text(s.hint, 120), icon: text(s.icon, 64), keywords: text(s.keywords, 200),
          block: s.block ? idOk(s.block, 'slash.add block') : '', data: s.data === undefined ? null : json(s.data), run: s.run || null })
      },
    }),
    blocks: Object.freeze({
      define(kind, d) {
        idOk(kind, 'blocks.define kind')
        if (!d || typeof d !== 'object') throw new TypeError('blocks.define: give an object with render(el, ctx)')
        return reg(regs.blocks, kind, { name: text(d.name || kind, 80), icon: text(d.icon, 64), data: d.data === undefined ? {} : json(d.data), page: !!d.page, ...linkDecl(d),
          render: fn(d.render, 'blocks.define render'), update: typeof d.update === 'function' ? d.update : null })
      },
    }),
    pages: Object.freeze({ define: (kind, d) => api.blocks.define(kind, { ...(d || {}), page: true }) }),
    views: Object.freeze({
      define(kind, d) {
        idOk(kind, 'views.define kind')
        if (!d || typeof d !== 'object') throw new TypeError('views.define: give an object with render(el, ctx)')
        return reg(regs.views, kind, { name: text(d.name || kind, 80), icon: text(d.icon, 64), ...linkDecl(d), render: fn(d.render, 'views.define render'), update: typeof d.update === 'function' ? d.update : null })
      },
    }),
    panels: Object.freeze({
      add(p) {
        const id = idOk(p && p.id, 'panels.add id')
        return reg(regs.panels, id, { name: text(p.name || id, 80), icon: text(p.icon, 64), render: fn(p.render, 'panels.add render'), update: typeof p.update === 'function' ? p.update : null })
      },
    }),
    statusBar: Object.freeze({
      add(s) { // 같은 id로 다시 부르면 그 항목의 글이 바뀐다
        const id = idOk(s && s.id, 'statusBar.add id')
        const val = { text: text(s.text, 60), icon: text(s.icon, 64), title: text(s.title, 200), command: s.command ? idOk(s.command, 'statusBar.add command') : '' }
        regs.status.set(id, val)
        statusChanged()
        return () => { if (regs.status.get(id) === val) { regs.status.delete(id); statusChanged() } }
      },
    }),
    formulas: Object.freeze({
      add(f) {
        const name = f && f.name
        if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(name)) throw new TypeError('formulas.add name: a letter or "_" then up to 39 letters, digits or "_"')
        return reg(regs.formulas, name.toLowerCase(), { args: text(f.args, 120), description: text(f.description, 300), example: text(f.example, 120), run: fn(f.run, 'formulas.add run') })
      },
    }),
    ai: Object.freeze({
      complete: (o) => call('ai.complete', o || {}),
      tool(t) {
        const name = t && t.name
        if (typeof name !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(name)) throw new TypeError('ai.tool name: 1-40 letters, digits, "_" or "-"')
        return reg(regs.tools, name, { description: text(t.description, 1000), parameters: t.parameters ? json(t.parameters) : { type: 'object', properties: {} }, run: fn(t.run, 'ai.tool run') })
      },
    }),
    settings: Object.freeze({
      define(fields) {
        if (!Array.isArray(fields)) throw new TypeError('settings.define: give an array of fields')
        regs.settings = fields.slice(0, 40).map((f) => {
          if (!f || typeof f !== 'object') throw new TypeError('settings.define: each field must be an object')
          idOk(f.key, 'settings field key')
          if (f.type && !fieldTypes.includes(f.type)) throw new TypeError('settings field type: one of ' + fieldTypes.join(', '))
          return json({ key: f.key, type: f.type || 'text', label: text(f.label, 80), description: text(f.description, 300), placeholder: text(f.placeholder, 120),
            default: f.type === 'secret' ? undefined : f.default, options: f.options })
        })
        changed()
      },
      get: () => call('settings.get'),
    }),
    doc: Object.freeze({
      current: () => call('doc.current'), pages: () => call('doc.pages'), page: (id) => call('doc.page', id), children: (id) => call('doc.children', id),
      markdown: (id) => call('doc.markdown', id), selection: () => call('doc.selection'), query: (dbId) => call('doc.query', dbId),
      appendBlocks: (pageId, blocks, o) => call('doc.appendBlocks', pageId, blocks, o || {}), appendMarkdown: (pageId, md, o) => call('doc.appendMarkdown', pageId, String(md), o || {}),
      createPage: (o) => call('doc.createPage', o || {}), updatePage: (id, o) => call('doc.updatePage', id, o || {}), deletePage: (id) => call('doc.deletePage', id),
      updateBlock: (pageId, blockId, patch) => call('doc.updateBlock', pageId, blockId, patch || {}), deleteBlocks: (pageId, ids) => call('doc.deleteBlocks', pageId, ids),
      updateRow: (rowId, values) => call('doc.updateRow', rowId, values || {}), addRow: (dbId, o) => call('doc.addRow', dbId, o || {}),
    }),
    ui: Object.freeze({ toast: (t) => call('ui.toast', String(t)), progress: (t) => call('ui.progress', t == null ? '' : String(t)), openPage: (id) => call('ui.openPage', id), openPanel: (id) => call('ui.openPanel', id), openUrl: (u) => call('ui.openUrl', String(u)) }),
    storage: Object.freeze({ get: () => call('storage.get'), set: (v) => call('storage.set', v) }),
    secrets: Object.freeze({ get: (k) => call('secrets.get', k), set: (k, v) => call('secrets.set', k, v) }),
  }
  Object.defineProperty(window, 'offidia', { value: Object.freeze(api), writable: false, configurable: false })
  setTheme(B.theme)
  try { (0, eval)(MAIN + '\n//# sourceURL=offidia-plugin/' + B.id + '.js') } catch (e) { fail(e) }
  const reply = async (m, f) => {
    let out
    try { out = { t: 'reply', id: m.id, ok: true, value: json(await f()) } } catch (err) { out = { t: 'reply', id: m.id, ok: false, error: String((err && err.message) || err).slice(0, 500) } }
    send(out)
  }
  const onMsg = async (e) => {
    const m = e.data || {}
    if (m.t === 'res') { const w = waits.get(m.id); if (w) { waits.delete(m.id); if (m.ok) w.resolve(m.value); else w.reject(new Error(m.error)) } return }
    if (m.t === 'theme') { setTheme(m.theme); emit('theme', theme); return }
    if (m.t === 'render') { cur = m; fix(m.fixed); draw(); return }
    if (m.t === 'event') { emit(m.name, m.detail); return }
    if (m.t === 'fx') { const f = regs.formulas.get(m.name); void reply(m, () => { if (!f) throw new Error('no formula ' + m.name); return f.run(...(m.args || [])) }); return }
    if (m.t === 'tool') { const t = regs.tools.get(m.name); void reply(m, () => { if (!t) throw new Error('no tool ' + m.name); return t.run(m.args || {}) }); return }
    if (m.t === 'run') { // 끝나면 알린다: 앱이 그때까지 실행 중 표시를 하고, 던진 오류를 보인다
      const r = m.kind === 'command' ? regs.cmds.get(m.id) : regs.slash.get(m.id)
      let error = null
      try { if (r && r.run) await r.run(m.ctx || {}) } catch (err) { error = String((err && err.message) || err).slice(0, 300) || 'error'; fail(err) }
      if (m.rid) send({ t: 'ran', rid: m.rid, ok: !error, error })
      return
    }
    if (m.t === 'unload') for (const f of unloads) { try { await f() } catch (err) { fail(err) } }
  }
  window.addEventListener('message', (e) => {
    if (port || e.source !== window.parent || !e.data || e.data.offidia !== 'port' || !e.ports || !e.ports[0]) return
    port = e.ports[0]
    port.onmessage = onMsg
    port.postMessage({ t: 'ready', ...payload() })
    booted = true
    for (const m of outbox.splice(0)) port.postMessage(m)
    if (B.ctx === 'main') for (const f of loads) { try { Promise.resolve(f()).catch(fail) } catch (err) { fail(err) } }
  })
  if ((B.ctx === 'block' || B.ctx === 'view') && typeof ResizeObserver === 'function') {
    new ResizeObserver(() => { if (!fixed) height() }).observe(document.body)
  }
}
