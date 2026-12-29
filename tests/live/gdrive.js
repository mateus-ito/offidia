// 실제 Google Drive로 저장을 끝까지 시험한다(가짜 서버 없음).
// tests/cloud-sync.test.js는 가짜 서버로 돌아서 실제 Google의 CORS(브라우저가 읽을 수 있는 응답 머리글) · 이어 올리기 주소 ·
// headRevisionId 동작은 확인하지 못한다. 앱(offidia.html)이 5MB를 넘으면 저장할 때마다 이어 올리기(resumable)를 쓰므로,
// 그것이 실제로 되는지를 여기서 본다. 이름이 *.test.js가 아니라 tools/test.mjs는 돌리지 않는다(앱 키와 Google 계정이 있어야 한다).
//
// 준비(한 번):
//   1) Google Cloud 콘솔에서 Google Drive API를 켜고 OAuth 클라이언트를 "TV 및 입력 제한 기기" 유형으로 만든다(앱 연결 창의 안내와 같다).
//   2) OFFIDIA_GDRIVE_CLIENT_ID=… OFFIDIA_GDRIVE_CLIENT_SECRET=… node tests/live/gdrive.js --login
//      → 보이는 코드를 google.com/device에 넣고 허용하면 키와 갱신 토큰을 ~/.offidia-live/gdrive.json에 둔다(저장소 밖. 커밋하지 않는다).
// 돌리기:
//   NODE_PATH=<playwright가 있는 node_modules> OFFIDIA_HTML=<빌드한 offidia.html> node tests/live/gdrive.js
//   CI(.github/workflows/tests.yml의 gdrive-live)에서는 저장소 secrets의 OFFIDIA_GDRIVE_CLIENT_ID · OFFIDIA_GDRIVE_CLIENT_SECRET ·
//   OFFIDIA_GDRIVE_REFRESH를 환경 변수로 준다(파일보다 앞선다). 동의 화면이 "테스트" 상태면 갱신 토큰이 7일 뒤 만료되니 "프로덕션"으로 둔다.
// 보는 것(file://로 연 페이지와 http://127.0.0.1에서 연 페이지 각각 — 출처마다 CORS가 다르게 붙는다):
//   API — 5MB 아래 만들기(multipart) · 쓰기(media), 5MB 넘는 만들기 · 쓰기(이어 올리기), Blob으로 쓰기,
//         브라우저가 Location 머리글을 못 읽을 때(X-GUploader-UploadID로 주소를 만든다), 오래된 버전으로 쓰면 ConflictError,
//         내려받은 내용의 SHA-256이 올린 것과 같은지, 올린 바이트 진행이 끝까지 가는지
//   앱 — 연결 창에서 새 파일로 올리기 → 편집이 Drive에 저장됨 → 다시 열어 이어 받기 → 다른 곳의 수정이 들어옴 → 충돌이면 덮어쓰지 않음
// 만든 파일은 끝나면 지운다(이름이 offidia-live-로 시작).
'use strict'
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http')
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const OAUTH = 'https://oauth2.googleapis.com', API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3'
const KEYFILE = process.env.OFFIDIA_GDRIVE_FILE || path.join(os.homedir(), '.offidia-live', 'gdrive.json')
const MB5 = 5 * 1024 * 1024
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms, every = 500) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(every) } return false }
const form = (o) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o) })

function creds() {
  let f = {}
  try { f = JSON.parse(fs.readFileSync(KEYFILE, 'utf8')) } catch { /* 없으면 환경 변수만 */ }
  const env = process.env
  return { clientId: env.OFFIDIA_GDRIVE_CLIENT_ID || f.clientId || '', clientSecret: env.OFFIDIA_GDRIVE_CLIENT_SECRET || f.clientSecret || '', refresh: env.OFFIDIA_GDRIVE_REFRESH || f.refresh || '' }
}

// ---- --login: 기기 코드로 갱신 토큰을 받아 둔다 ----
async function login() {
  const c = creds()
  if (!c.clientId || !c.clientSecret) { console.error('OFFIDIA_GDRIVE_CLIENT_ID · OFFIDIA_GDRIVE_CLIENT_SECRET 환경 변수가 필요합니다'); process.exit(2) }
  const d = await (await fetch(OAUTH + '/device/code', form({ client_id: c.clientId, scope: SCOPE }))).json()
  if (!d.device_code) { console.error('기기 코드를 받지 못했습니다:', d.error || '', d.error_description || ''); process.exit(1) }
  console.log(`${d.verification_url || 'https://www.google.com/device'} 에서 코드 ${d.user_code} 를 넣고 허용하세요(${Math.round((d.expires_in || 1800) / 60)}분 안에).`)
  for (let wait = (d.interval || 5) * 1000; ;) {
    await sleep(wait)
    const j = await (await fetch(OAUTH + '/token', form({ client_id: c.clientId, client_secret: c.clientSecret, device_code: d.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }))).json()
    if (j.refresh_token) {
      fs.mkdirSync(path.dirname(KEYFILE), { recursive: true })
      fs.writeFileSync(KEYFILE, JSON.stringify({ clientId: c.clientId, clientSecret: c.clientSecret, refresh: j.refresh_token }, null, 2), { mode: 0o600 })
      console.log('저장했습니다: ' + KEYFILE)
      return
    }
    if (j.error === 'slow_down') wait += 5000
    else if (j.error !== 'authorization_pending') { console.error('로그인 실패:', j.error || '', j.error_description || ''); process.exit(1) }
  }
}

// ---- 페이지 안(앱 스코프)에 심는 도우미: window.__live.run(op, …) ----
// Location 머리글을 읽을 수 있었는지 적어 두고(loc), hide를 켜면 못 읽은 것처럼 null을 돌려준다(X-GUploader-UploadID 길을 실제 API로 본다)
const LIVE_SRC = `window.__live = (() => {
  const P = CLOUD.gdrive, texts = {}, loc = []
  let hide = false
  const enc = (s) => new TextEncoder().encode(s)
  const sha = async (x) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', typeof x === 'string' ? enc(x) : new Uint8Array(await x.arrayBuffer())))].map((v) => v.toString(16).padStart(2, '0')).join('')
  const get0 = Headers.prototype.get
  Headers.prototype.get = function (n) { const v = get0.call(this, n); if (String(n).toLowerCase() === 'location') { loc.push(v ? 'readable' : 'not readable'); if (hide) return null } return v }
  const ops = {
    account: () => P.account(),
    // kb 킬로바이트쯤 되는 HTML(한글 · 기호가 섞여 UTF-8 여러 바이트 글자가 있다)
    async make(key, kb, mark) {
      const unit = '<p>' + mark + ' 한글 ✓ 日本語 offidia live — ' + Math.random().toString(36).slice(2) + '</p>\\n'
      const chunk = unit.repeat(Math.ceil(65536 / unit.length)), cb = enc(chunk).length
      let s = '<!doctype html><meta charset="utf-8"><title>' + mark + '</title>\\n', n = enc(s).length
      while (n < kb * 1024) { s += chunk; n += cb }
      texts[key] = s
      return { bytes: n, sha: await sha(s) }
    },
    async create(name, key) { const prog = []; const m = await P.create(name, texts[key], (a, b) => prog.push([a, b])); return { ...m, prog: prog.pop() || null } },
    async write(id, key, rev, blob) {
      const prog = [], data = blob ? new Blob([texts[key]], { type: 'text/html' }) : texts[key]
      const m = await P.write({ id }, data, rev, (a, b) => prog.push([a, b]))
      return { ...m, prog: prog.pop() || null }
    },
    async read(id) { const r = await P.read({ id }, null); return { rev: r.rev, size: r.size, bytes: enc(r.text).length, sha: await sha(r.text) } },
    hide(on) { hide = !!on; return hide },
    loc() { return loc.splice(0) },
  }
  return { async run(op, ...a) { try { return await ops[op](...a) } catch (e) { return { error: (e && e.name) + ': ' + (e && e.message) } } } }
})()`

async function main() {
  const c = creds()
  if (!c.clientId || !c.clientSecret || !c.refresh) {
    console.log('Google 앱 키 · 갱신 토큰이 없습니다. 먼저: OFFIDIA_GDRIVE_CLIENT_ID=… OFFIDIA_GDRIVE_CLIENT_SECRET=… node tests/live/gdrive.js --login')
    process.exit(2)
  }
  if (!process.env.OFFIDIA_TEST_TIMEOUT_MS) process.env.OFFIDIA_TEST_TIMEOUT_MS = String(40 * 60000) // 실제 네트워크로 수십 MB를 오간다
  const H = require('../lib/harness'), { ok, eq } = H
  const IGNORE = /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND/

  // ---- Node 쪽 Drive 도우미(확인 · 다른 기기 흉내 · 정리) ----
  let tok = null
  async function access() {
    if (tok && tok.exp > Date.now() + 60000) return tok.access
    const j = await (await fetch(OAUTH + '/token', form({ client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refresh, grant_type: 'refresh_token' }))).json()
    if (!j.access_token) throw new Error('토큰 갱신 실패: ' + (j.error_description || j.error))
    tok = { access: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }
    return tok.access
  }
  const drive = async (url, opt = {}) => fetch(url, { ...opt, headers: { ...opt.headers, authorization: 'Bearer ' + (await access()) } })
  const meta = async (id) => (await drive(`${API}/files/${id}?fields=id,name,size,headRevisionId`)).json()
  async function download(id) { const r = await drive(`${API}/files/${id}?alt=media`); if (!r.ok) throw new Error('내려받기 HTTP ' + r.status); return r.text() }
  async function upload(id, text) { // 다른 기기의 저장 흉내: 이어 올리기(Node에는 CORS가 없어 Location을 그대로 읽는다)
    const s = await drive(`${UP}/files/${id}?uploadType=resumable`, { method: 'PATCH', headers: { 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': 'text/html' }, body: '{}' })
    if (!s.ok) throw new Error('이어 올리기 시작 HTTP ' + s.status)
    const r = await fetch(s.headers.get('location'), { method: 'PUT', headers: { 'content-type': 'text/html; charset=UTF-8' }, body: text })
    if (!r.ok) throw new Error('이어 올리기 HTTP ' + r.status)
  }
  // 앱이 저장을 마칠 때까지: 버전이 바뀌고 그 내용에 표시가 들어올 때까지 기다린다(5MB 넘는 파일을 자주 받지 않게 버전부터 본다)
  async function remoteHas(id, mark, ms = 180000) {
    let seen = null
    return until(async () => {
      const m = await meta(id)
      if (!m.headRevisionId || m.headRevisionId === seen) return false
      seen = m.headRevisionId
      return (await download(id)).includes(mark)
    }, ms, 3000)
  }
  const made = new Set()
  // 이번에 만든 것과, 앞선 실행이 멈춰 남긴 것(2시간 넘은 offidia-live-…)만 지운다. CI 실행 여럿이 같은 계정으로 동시에 돌 수 있다
  async function cleanup() {
    const q = new URLSearchParams({ q: "name contains 'offidia-live-' and trashed = false", fields: 'files(id,name,createdTime)', pageSize: '100' })
    try {
      const j = await (await drive(`${API}/files?${q}`)).json()
      for (const f of j.files || []) if (String(f.name).startsWith('offidia-live-') && Date.now() - Date.parse(f.createdTime) > 2 * 3600e3) made.add(f.id)
    } catch { /* 목록을 못 받아도 아는 것은 지운다 */ }
    let n = 0
    for (const id of made) {
      try { const r = await drive(`${API}/files/${id}`, { method: 'DELETE' }); if (r.ok || r.status === 404) n++; else console.log(`# 지우지 못함 ${id} HTTP ${r.status}`) } catch (e) { console.log(`# 지우지 못함 ${id} ${e.message}`) }
    }
    console.log(`# 시험 파일 ${n}/${made.size}개 지움`)
  }

  // ---- 두 출처: file://(Origin null)와 http://127.0.0.1(호스팅과 같은 모양) ----
  const hooked = H.copy('live.html', 'full+hook')
  const server = http.createServer((req, res) => {
    if (req.url.split('?')[0] !== '/live.html') { res.writeHead(404); res.end(); return }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    fs.createReadStream(hooked).pipe(res)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const ORIGINS = [['file', H.url(hooked)], ['http', `http://127.0.0.1:${server.address().port}/live.html`]]
  const tag = 'offidia-live-' + new Date().toISOString().replace(/\D/g, '').slice(0, 14) + '-' + Math.random().toString(36).slice(2, 6)
  const browser = await H.chromium.launch()

  async function runOrigin(O, url) {
    const P = O + ': '
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } })
    await ctx.addInitScript(H.noPicker)
    await ctx.addInitScript(([apps, auth]) => { // 연결 창에서 앱 키를 넣고 로그인한 것과 같은 상태
      if (!localStorage.getItem('offidia:cloud-apps')) localStorage.setItem('offidia:cloud-apps', apps)
      if (!localStorage.getItem('offidia:cloud-auth:gdrive')) localStorage.setItem('offidia:cloud-auth:gdrive', auth)
    }, [JSON.stringify({ gdrive: { clientId: c.clientId, clientSecret: c.clientSecret } }), JSON.stringify({ refresh: c.refresh, access: '', exp: 0, account: '' })])
    // kept: 앞 페이지를 닫기 전에 뜬 localStorage(keepStorage). 리눅스 headless Chromium은 file:// 페이지를 다시 열면 가끔(5~17%)
    // localStorage가 통째로 비어 보인다(앱 없는 빈 페이지로도 재현되고, 다시 열어도 돌아오지 않을 때가 있다. http://에서는 없었다).
    // 시험이 남긴 표시(KEEP)까지 사라졌을 때만 앱이 켜지기 전에 되돌린다. 앱이 연결 기억만 잃으면 표시는 남아 있으므로 그대로 실패한다
    const KEEP = 'offidia-live:keep'
    const keepStorage = (page) => page.evaluate((k) => { localStorage.setItem(k, '1'); return { ...localStorage } }, KEEP)
    const openPage = async (kept = null) => {
      const page = await ctx.newPage(); page.setDefaultTimeout(60000)
      if (kept) await page.addInitScript(([k, all]) => {
        if (localStorage.getItem(k)) return
        for (const n in all) localStorage.setItem(n, all[n])
        window.__storageLost = true
      }, [KEEP, kept])
      const errs = H.watchErrors(page, { ignore: IGNORE })
      await page.goto(url); await page.waitForFunction(() => !!window.offidia)
      if (await page.evaluate(() => !!window.__storageLost)) console.log(`# ${O}: 브라우저가 localStorage를 비운 채 열어 닫기 전 내용으로 되돌렸다`)
      await page.evaluate((s) => window.__ev(s), LIVE_SRC)
      return { page, errs, live: (op, ...a) => page.evaluate(([op, a]) => window.__live.run(op, ...a), [op, a]) }
    }
    const good = (r) => !!r && !r.error

    // ================= API =================
    let T = await openPage()
    const acct = await T.live('account')
    ok(typeof acct === 'string' && !!acct, P + 'Google 계정을 읽는다(토큰 갱신 · CORS)', acct)

    // 5MB 아래: 한 요청으로(만들기 multipart · 쓰기 media)
    const s1 = await T.live('make', 's1', 64, 'SMALL-1'), s2 = await T.live('make', 's2', 64, 'SMALL-2')
    const sm = await T.live('create', `${tag}-${O}-small.html`, 's1')
    ok(good(sm) && sm.id, P + '5MB 아래 새 파일 만들기(multipart)', sm)
    if (good(sm)) {
      made.add(sm.id)
      eq(P + '5MB 아래 만들기: 내려받은 내용이 같다', (await T.live('read', sm.id)).sha, s1.sha)
      const w = await T.live('write', sm.id, 's2', sm.rev)
      ok(good(w) && w.rev && w.rev !== sm.rev, P + '5MB 아래 쓰기(media), 버전이 바뀐다', w)
      eq(P + '5MB 아래 쓰기: 내려받은 내용이 같다', (await T.live('read', sm.id)).sha, s2.sha)
      // 그 사이 다른 곳에서 바뀌었으면(오래된 버전) 쓰지 않는다
      await T.live('make', 's3', 64, 'SMALL-3')
      const stale = await T.live('write', sm.id, 's3', sm.rev)
      ok(stale && /^ConflictError/.test(stale.error || ''), P + '오래된 버전으로 쓰면 ConflictError', stale)
      eq(P + '충돌이면 Drive의 내용은 그대로', (await T.live('read', sm.id)).sha, s2.sha)
    }

    // 5MB 넘음: 이어 올리기(시작 요청 → 받은 주소로 PUT)
    const b1 = await T.live('make', 'b1', 5600, 'BIG-1')
    ok(b1.bytes > MB5, P + '(큰 글 준비: 5MB 넘음)', b1.bytes)
    await T.live('loc')
    const bg = await T.live('create', `${tag}-${O}-big.html`, 'b1')
    const locCreate = await T.live('loc')
    ok(good(bg) && bg.id, P + '5MB 넘는 새 파일 만들기(이어 올리기)', bg)
    console.log(`# ${O}: 이어 올리기 시작 응답의 Location 머리글 — ${locCreate.join(', ') || '읽지 않음'}`)
    if (good(bg)) {
      made.add(bg.id)
      eq(P + '5MB 넘는 만들기: 올린 바이트 진행이 끝까지 간다', bg.prog, [b1.bytes, b1.bytes])
      eq(P + '5MB 넘는 만들기: 내려받은 내용이 같다', (await T.live('read', bg.id)).sha, b1.sha)
      const b2 = await T.live('make', 'b2', 5600, 'BIG-2')
      const w2 = await T.live('write', bg.id, 'b2', bg.rev)
      ok(good(w2) && w2.rev !== bg.rev, P + '5MB 넘는 쓰기(이어 올리기)', w2)
      eq(P + '5MB 넘는 쓰기: 내려받은 내용이 같다', (await T.live('read', bg.id)).sha, b2.sha)
      // 브라우저가 Location을 못 읽는 경우: X-GUploader-UploadID로 주소를 만들어도 실제 Google이 받는다
      const b3 = await T.live('make', 'b3', 5600, 'BIG-3')
      await T.live('hide', true)
      const w3 = await T.live('write', bg.id, 'b3', good(w2) ? w2.rev : bg.rev)
      await T.live('hide', false)
      ok(good(w3), P + 'Location 없이(X-GUploader-UploadID로 만든 주소) 5MB 넘는 쓰기', w3)
      eq(P + 'Location 없이 쓰기: 내려받은 내용이 같다', (await T.live('read', bg.id)).sha, b3.sha)
      // 큰 문서는 앱이 Blob으로 넘긴다(core-fileformat.js의 docOutData)
      const b4 = await T.live('make', 'b4', 5600, 'BIG-4')
      const w4 = await T.live('write', bg.id, 'b4', good(w3) ? w3.rev : null, true)
      ok(good(w4), P + 'Blob으로 5MB 넘는 쓰기', w4)
      eq(P + 'Blob으로 쓰기: 내려받은 내용이 같다', (await T.live('read', bg.id)).sha, b4.sha)
    }
    ok(!T.errs.length, P + 'API 시험 중 콘솔 오류 없음', T.errs.slice(0, 6))
    await T.page.close()

    // ================= 앱: 연결 창 → 새 파일로 올리기 → 편집 저장 → 다시 열기 → 다른 곳의 수정 → 충돌 =================
    T = await openPage()
    const page = T.page
    const mark = (pg, m) => pg.evaluate((x) => { const d = window.offidia.doc(); const p = d.pages.find((q) => q.id === d.home); p.blocks.unshift({ id: 'm-' + Math.random().toString(36).slice(2, 8), type: 'p', html: x }); return window.offidia.loadDoc(d) }, m)
    const docHas = (pg, m) => until(async () => (await pg.evaluate(() => JSON.stringify(window.offidia.doc()))).includes(m), 120000, 1000)
    await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
    await page.click('.ws-name'); await page.waitForSelector('.menu')
    await page.click('.menu .item:has-text("클라우드 / 파일 / WebDAV에 연결")')
    await page.waitForSelector('.modal')
    if (!(await page.$('.modal.cl-modal'))) await page.click('.modal .acts button:has-text("클라우드…")')
    await page.waitForSelector('.modal.cl-modal')
    await page.selectOption('.cl-provider', 'gdrive')
    await page.click('.modal .acts button.primary')
    await page.waitForSelector('.modal .cl-files')
    await page.fill('.modal .cl-newname', `${tag}-${O}-app`)
    await page.click('.modal .acts button.primary')
    ok(await until(() => page.evaluate(() => window.offidia.status().cloud === 'gdrive'), 240000, 1000), P + '앱: 새 파일로 올려 Google Drive에 연결', await page.evaluate(() => window.offidia.status()))
    const link = await page.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('offidia:cloud-link:')) return JSON.parse(localStorage.getItem(k)) } return null })
    ok(link && link.p === 'gdrive' && link.id, P + '앱: 이 HTML 파일에 Drive 파일을 기억한다', link)
    if (!link || !link.id) { await ctx.close(); return }
    made.add(link.id)
    const first = await download(link.id)
    ok(first.includes('id="offidia-doc"') && Buffer.byteLength(first) > MB5, P + '앱: 올린 것은 offidia HTML 전체(5MB 넘음 — 저장마다 이어 올리기)', Buffer.byteLength(first))

    await mark(page, 'MARK-LIVE-1')
    ok(await remoteHas(link.id, 'MARK-LIVE-1'), P + '앱: 편집이 Google Drive에 저장된다')
    ok(await until(() => page.evaluate(() => { const s = window.offidia.status(); return !s.dirty && !s.error }), 60000, 1000), P + '앱: 저장을 마치고 오류가 없다', await page.evaluate(() => window.offidia.status()))
    ok(!T.errs.length, P + '앱: 연결 · 저장 중 콘솔 오류 없음', T.errs.slice(0, 6))
    const kept = await keepStorage(page)
    await page.close()

    // 다시 열기: 먼저 묻고, 허락하면 Drive에서 내려받아 이어 붙는다
    const T2 = await openPage(kept), p2 = T2.page
    await p2.waitForSelector('.banner[data-kind="cloud-ask"]').catch(async (e) => {
      // 묻는 띠가 뜨지 않았다(CI에서 한 번 — 12-22, 로컬에서는 재현되지 않음): 그때 화면에 무엇이 있었는지 남긴다
      const seen = await p2.evaluate(() => ({
        banners: [...document.querySelectorAll('.banner')].map((b) => ({ kind: b.dataset.kind || '', hidden: b.hidden, text: b.textContent.slice(0, 160) })),
        modal: ((document.querySelector('.modal') || {}).textContent || '').slice(0, 160),
        toast: ((document.querySelector('.toast:not([hidden])') || {}).textContent || '').slice(0, 160),
        status: window.offidia.status(),
        draft: Object.keys(localStorage).filter((k) => k.startsWith('offidia:draft:')),
        link: Object.keys(localStorage).filter((k) => k.startsWith('offidia:cloud-link:')).map((k) => localStorage.getItem(k)),
      })).catch((x) => String(x))
      throw new Error(String(e.message).split('\n')[0] + ' — ' + JSON.stringify(seen))
    })
    await p2.click('.banner button.primary')
    ok(await until(() => p2.evaluate(() => window.offidia.status().cloud === 'gdrive'), 180000, 1000), P + '앱: 다시 열면 이어 붙는다', await p2.evaluate(() => window.offidia.status()))
    ok(await docHas(p2, 'MARK-LIVE-1'), P + '앱: 다시 열면 Drive의 내용을 내려받는다')

    // 다른 기기의 저장 → 감시로 들어온다
    await upload(link.id, (await download(link.id)).split('MARK-LIVE-1').join('MARK-LIVE-REMOTE'))
    ok(await docHas(p2, 'MARK-LIVE-REMOTE'), P + '앱: 다른 곳에서 고친 내용이 들어온다')

    // 충돌: 감시를 멈추고 다른 곳에서 바꾼 뒤 여기서 고친다 → 쓰기 직전 버전 확인에서 알아채고 덮어쓰지 않는다
    await p2.evaluate((s) => window.__ev(s), 'clearInterval(F.poll)')
    await upload(link.id, (await download(link.id)).split('MARK-LIVE-REMOTE').join('MARK-LIVE-OTHER'))
    await mark(p2, 'MARK-LIVE-MINE')
    ok(await until(async () => !!(await p2.$('.banner:not([hidden]) button:has-text("파일 내용 불러오기")')), 120000, 1000), P + '앱: 그 사이 Drive가 바뀌었으면 띠로 알린다')
    const after = await download(link.id)
    ok(after.includes('MARK-LIVE-OTHER') && !after.includes('MARK-LIVE-MINE'), P + '앱: 충돌이면 Drive의 내용을 덮어쓰지 않는다')
    ok(!T2.errs.length, P + '앱: 다시 열기 · 충돌 중 콘솔 오류 없음', T2.errs.slice(0, 6))
    await ctx.close()
  }

  try {
    for (const [O, url] of ORIGINS) {
      try { await runOrigin(O, url) } catch (e) { H.bump(`${O}: 시험이 중간에 멈춤 — ${(e && e.stack) || e}`.slice(0, 1500)) }
    }
  } finally {
    await cleanup()
    server.close()
    await H.closeAll()
  }
}

if (process.argv.includes('--login')) login().catch((e) => { console.error(e); process.exit(1) })
else main().catch((e) => { console.error(e); process.exit(1) })
