// 저장 진행(sync-progress.js): 동기화 저장이 오래 걸리면 상태 표시에 보낸 비율 · 남은 시간 · 막대를 보인다.
// 내려받기(다시 잇기 · 다른 곳에서 바뀐 내용)도 같은 추적기로 받은 비율 · 남은 시간을 보인다.
// 1. 계산: 남은 시간 글(saveDur) · 진행 추적(saveTracker, 가짜 시계) · 로컬 파일 나눠 쓰기(writeChunked) · Dropbox 나눠 올리기의 전체 진행
//    · 응답 본문 조각 읽기(readBody) · 다시 잇는 띠(cloudBusyBar — 단계만, 진행은 상단 바) · 상단 바의 작업(busyJob)
// 2. 로컬 파일: 느린 가짜 파일 핸들에 큰 문서를 저장하며 상태 표시를 지켜본다
// 3. 서버(WebDAV): 실제 HTTP 서버(127.0.0.1)가 PUT 본문을 천천히 읽는다 — XMLHttpRequest의 업로드 진행으로 재는지,
//    다른 곳에서 바뀐 문서를 천천히 보내면 받는 진행을 보이는지, 시간 제한이 마지막 진행부터 재지는지(느리게라도 오면 끊지 않고, 멈추면 끊는다)
// 4. 동기화 중(가짜 클라우드가 같은 서버에서 천천히 받고 보낸다): 클라우드에 잇는 동안 · 연결이 끊겼다가 다시 저장하는 동안 오른쪽 위 상태 표시가
//    "동기화 중… 20% · 약 n초 남음"이다(보기 모드에서도). 끊겼다가 다시 저장하는 것이 길면 위쪽 띠에도 알리고, 연결 대화상자에서 잇는 것도 같은 띠에 [중단]과 함께.
//    진행(막대 · 비율 · 남은 시간)은 상단 바에만 있고 띠에는 없다(두 줄에 같은 막대가 겹치지 않게)
const http = require('node:http')
const H = require('./lib/harness'), { ok, eq } = H

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// 상태 표시가 바뀔 때마다 글 · 막대 · 툴팁 · 진행 상태를 모은다
const WATCH = `(() => {
  window.__seen = []
  const rec = () => { const s = ui.status, st = window.offidia.status(); window.__seen.push({ text: s.textContent, bar: !!s.querySelector('.sbar'), title: s.title, saving: st.saving, loading: st.loading }) }
  new MutationObserver(rec).observe(ui.status, { childList: true, subtree: true, characterData: true })
  return 'ok'
})()`
// 큰 자산 하나를 쓰는 파일 블록을 넣는다(문서가 그만큼 커진다)
const BIG = (bytes) => `(() => {
  checkpoint()
  S.doc.assets.big = 'data:application/octet-stream;base64,' + 'QUFB'.repeat(${Math.floor(bytes / 4)})
  pageById(S.doc.home).blocks.push(newBlock('file', { src: 'asset:big', name: 'big.bin', size: ${bytes} }))
  touched(); renderAll()
  return S.doc.assets.big.length
})()`
const ETA = /저장 중… \d+% · 약 \d+초 남음/

;(async () => {
  // ==== 1. 계산 ====
  const T = await H.open({ kind: 'empty+hook', edit: true })
  const { page } = T
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)

  eq('dur: short times round to 1 s, then 5 s, then 10 s; long ones fall back to minutes', await ev(`[3e3, 9.4e3, 23e3, 58e3, 95e3, 120e3, 15 * 60e3].map(saveDur)`),
    ['3초', '9초', '25초', '55초', '1분 40초', '2분', '15분'])

  const tr = await ev(`(() => {
    let c = 0
    const t = saveTracker(() => {}, () => c), out = {}
    out.early = t.text()
    c = 700; out.prep = t.text()
    t.progress(0, 1000); out.start = t.text()
    c = 1700; t.progress(250, 1000); out.mid = t.text(); out.frac = t.frac(); out.detail = t.detail()
    c = 1900; t.progress(300, 1000); out.cached = t.text()
    c = 2800; t.progress(600, 1000); out.next = t.text()
    t.progress(1000, 1000); out.end = t.text(); out.endFrac = t.frac()
    t.progress(0, 1000); out.retry = t.text()
    const u = saveTracker(() => {}, () => c); c += 700; u.progress(0, 0); out.unknown = [u.text(), u.frac(), u.detail()]
    t.stop(); u.stop()
    return out
  })()`)
  eq('tracker: hidden at first, then prepare → percent → percent with time left → finishing; a resend measures again', tr, {
    early: '', prep: '저장 준비 중…', start: '저장 중… 0%',
    mid: '저장 중… 25% · 약 3초 남음', frac: 0.25, detail: '250 B / 1000 B · 250 B/s',
    cached: '저장 중… 30% · 약 3초 남음', next: '저장 중… 60% · 약 1초 남음',
    end: '저장 마무리 중…', endFrac: 1, retry: '저장 중… 0%',
    unknown: ['저장 중…', -1, ''] })

  const wc = await ev(`(async () => {
    const run = async (data) => { const writes = [], prog = []; await writeChunked({ write: async (d) => { writes.push(typeof d === 'string' ? d : await d.text()) } }, data, (s, t) => prog.push([s, t])); return { writes, prog } }
    const keep = SAVE_PROG.chunk
    SAVE_PROG.chunk = 10
    try { return { blob: await run(new Blob(['abcdefghijKLMNOPQRSTuvwxy'])), text: await run('0123456789abcdefghijk'), small: await run('tiny') } } finally { SAVE_PROG.chunk = keep }
  })()`)
  eq('local: a big write goes in pieces and reports each; a big string too; a small one in one go (progress unknown)', wc, {
    blob: { writes: ['abcdefghij', 'KLMNOPQRST', 'uvwxy'], prog: [[0, 25], [10, 25], [20, 25], [25, 25]] },
    text: { writes: ['0123456789', 'abcdefghij', 'k'], prog: [[0, 21], [10, 21], [20, 21], [21, 21]] },
    small: { writes: ['tiny'], prog: [[0, 0]] } })

  // Dropbox 나눠 올리기: 조각마다가 아니라 파일 전체에서 올린 바이트로 알린다. 진행을 묻지 않으면 예전처럼(fetch) 보낸다
  const dbx = await ev(`(async () => {
    const realFetch = cloudFetch, realAccess = cloudAccess, prog = [], withProg = []
    cloudAccess = async () => 'tok'
    DBX_UP.chunk = 10
    cloudFetch = async (u, o) => {
      withProg.push(typeof o.progress === 'function')
      if (o.progress) { o.progress(4, o.body.size); o.progress(o.body.size, o.body.size) }
      const ep = u.split('/2/files/')[1]
      const j = ep === 'upload_session/start' ? { session_id: 'S1' } : { id: 'id:1', name: 'a.html', rev: 'r1', size: 25 }
      return { status: 200, ok: true, headers: new Headers(), body: JSON.stringify(j), json: () => j }
    }
    try {
      await dbxUpload({ path: '/a.html' }, new Blob(['abcdefghijKLMNOPQRSTuvwxy']), 'test', (s, t) => prog.push([s, t]))
      await dbxUpload({ path: '/b.html' }, 'tiny', 'test')
      return { prog, withProg }
    } finally { cloudFetch = realFetch; cloudAccess = realAccess; DBX_UP.chunk = 128 << 20 }
  })()`)
  eq('dropbox: progress counts the whole file across pieces; no progress asked → no progress option', dbx, {
    prog: [[4, 25], [10, 25], [14, 25], [20, 25], [24, 25], [25, 25]], withProg: [true, true, true, false] })

  // 내려받기: 본문을 조각으로 읽으며 받은 바이트를 알린다. 전체는 아는 크기(없으면 Content-Length), 넘치면 모름(0)
  const rb = await ev(`(async () => {
    const keep = SAVE_PROG.chunk
    SAVE_PROG.chunk = 4
    const mk = (parts, headers = {}) => new Response(new ReadableStream({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close() } }), { headers })
    try {
      const a = [], b = [], c = [], alive = { n: 0 }
      const text = await readBody(mk(['abc', 'defg', 'hi']), { total: 9, progress: (g, t) => a.push([g, t]), alive: () => alive.n++ })
      const blob = await readBody(mk(['abc', 'defg'], { 'content-length': '7', 'content-type': 'text/html' }), { as: 'blob', progress: (g, t) => b.push([g, t]) })
      const over = await readBody(mk(['abcdef', 'ghij']), { total: 8, progress: (g, t) => c.push([g, t]) })
      return { text, a, alive: alive.n, blob: [blob instanceof Blob, await blob.text(), blob.type], b, over, c }
    } finally { SAVE_PROG.chunk = keep }
  })()`)
  eq('download: reads the body in pieces, reports bytes against the known size (or Content-Length), unknown when it overflows', rb, {
    text: 'abcdefghi', a: [[0, 9], [3, 9], [7, 9], [9, 9]], alive: 3, blob: [true, 'abcdefg', 'text/html'], b: [[0, 7], [3, 7], [7, 7]],
    over: 'abcdefghij', c: [[0, 8], [6, 8], [10, 0]] })

  // 다시 잇는 띠: 무엇을 하는지(단계)와 [중단]만. 받은 비율 · 남은 시간 · 막대는 상단 바의 상태 표시("동기화 중…")에만 — 띠에는 막대가 없다
  const bn = await ev(`(() => {
    let c = 0
    const t = saveTracker(() => {}, () => c), link = { p: 'gdrive', id: 'x', name: 'notion-private.html' }
    const q = (s) => ui.banner.querySelector(s), st = () => [ui.status.textContent, ui.status.querySelector('.sbar')?.getAttribute('aria-valuenow') ?? null, ui.status.classList.contains('syncing')]
    cloudBusyBar(link, 'stat')
    const out = { stat: [q('.cl-bar-step').textContent, ui.banner.querySelectorAll('.sbar, .cl-bar-prog, .cl-bar-eta').length, ...st()] }
    cloudBusyBar(link, 'read', 60.6 * 1048576)
    c = 700; t.progress(0, 1000); c = 1700; t.progress(200, 1000)
    cloudBusyBar(link, 'read', 60.6 * 1048576, t)
    out.read = [q('.cl-bar-step').textContent, ui.banner.querySelectorAll('.sbar, .cl-bar-prog, .cl-bar-eta').length, !!q('.cl-bar-stop'), ...st(), ui.status.title.split('\\n')[1]]
    t.stop(); hideBanner()
    out.after = st()
    return out
  })()`)
  eq('banner: only the step and [중단] — the percent, time left and bar are in the status at the top, once', bn, {
    stat: ['파일 정보 확인', 0, '동기화 중…· Google Drive · notion-private.html', null, true],
    read: ['최신 내용 내려받기 · 60.6MB', 0, true, '동기화 중… 20% · 약 4초 남음· Google Drive · notion-private.html', '20', true, '200 B / 1000 B · 200 B/s'],
    after: [(await ev('ui.status.textContent')), null, false] })

  // 상단 바의 작업(busyJob): 알림 대신 상태 표시에 글 · 비율 · 막대. 보기 모드에서도 보이고, 맨 나중 것이 보이며, 끝나면 되돌아간다
  const bj = await ev(`(() => {
    const st = () => [ui.status.textContent, ui.status.querySelector('.sbar')?.getAttribute('aria-valuenow') ?? null, ui.status.classList.contains('working'), getComputedStyle(ui.status).display !== 'none']
    const before = ui.status.textContent, out = {}
    setMode('view')
    const a = busyJob('이미지 담는 중…'); out.plain = st()
    a.count(1, 4); out.count = [...st(), ui.status.title]
    const b = busyJob('새 버전 9.9.9 받는 중…', { where: 'GitHub' }); out.latest = st()
    b.stop(); out.back = st()
    a.say('이미지 담는 중… (2)'); a.count(4, 4); out.full = st()
    a.stop(); a.stop(); out.done = [ui.status.textContent === before, ...st().slice(1)]
    out.toast = !!(toastEl && !toastEl.hidden && /담는 중|받는 중/.test(toastEl.textContent)) // 진행 알림은 없다(모드를 바꿀 때의 안내 알림은 따로)
    setMode('edit')
    return out
  })()`)
  eq('busy job: shown in the status (also in view mode), the latest wins, count → percent and bar, gone when stopped — no toast', bj, {
    plain: ['이미지 담는 중…', null, true, true], count: ['이미지 담는 중… 25%', '25', true, true, '이미지 담는 중…\n1 / 4'],
    latest: ['새 버전 9.9.9 받는 중…· GitHub', null, true, true], back: ['이미지 담는 중… 25%', '25', true, true], full: ['이미지 담는 중… (2) 100%', '100', true, true],
    done: [true, null, false, false], toast: false })
  const bjp = await ev(`(async () => {
    const keep = SAVE_PROG.show; SAVE_PROG.show = 0
    try {
      const j = busyJob('파일을 이 파일에 담는 중…')
      j.progress(0, 4000); await new Promise((r) => setTimeout(r, 1300)); j.progress(1000, 4000)
      await new Promise((r) => setTimeout(r, SAVE_PROG.text + SAVE_PROG.tick * 2)) // 남은 시간은 SAVE_PROG.text마다만 다시 낸다
      const out = [ui.status.textContent, ui.status.querySelector('.sbar')?.getAttribute('aria-valuenow'), ui.status.title.split('\\n')[1]]
      j.stop()
      return out
    } finally { SAVE_PROG.show = keep }
  })()`)
  ok(/^파일을 이 파일에 담는 중… 25% · 약 \d+초 남음$/.test(bjp[0]) && bjp[1] === '25' && /^1000 B \/ [\d.]+ KB · [\d.]+ B\/s$/.test(bjp[2]), 'busy job: byte progress shows percent, time left, bar and the bytes in the tooltip', bjp)

  // ==== 2. 로컬 파일: 느린 핸들에 큰 문서 ====
  await ev(`(() => {
    window.__slow = (name, data, delay) => {
      const st = { data: new Blob([data]), mod: 1000, writes: [] }
      window.__slowSt = st
      return { kind: 'file', name, queryPermission: async () => 'granted', requestPermission: async () => 'granted',
        getFile: async () => new File([st.data], name, { lastModified: st.mod }),
        createWritable: async () => { const parts = []; return {
          write: async (d) => { await new Promise((r) => setTimeout(r, delay)); st.writes.push(typeof d === 'string' ? d.length : d.size); parts.push(d) },
          close: async () => { st.data = new Blob(parts); st.mod += 1000 }, abort: async () => {} } } }
    }
    return 'ok'
  })()`)
  eq('local: attached to a slow fake file', await ev(`adopt(__slow('slow.html', pristineShell(), 250), false)`), true)
  // 잇자마자 지금 문서를 한 번 쓴다(작아서 한 번에 — 진행을 모른다). 그것이 끝난 뒤부터 지켜본다
  await page.waitForFunction(() => !window.offidia.status().dirty && !window.__x('F.writing'), null, { timeout: 30000 })
  await ev(`SAVE_PROG.chunk = 1 << 20`)
  await ev(WATCH)
  const big = await ev(BIG(10e6))
  await page.waitForFunction(() => window.__x('!!F.prog'), null, { timeout: 8000 })
  await page.waitForFunction(() => !window.offidia.status().dirty && !window.__x('F.writing'), null, { timeout: 30000 })
  const seenL = await page.evaluate(() => window.__seen)
  const sending = seenL.filter((s) => s.saving && s.saving.phase === 'send')
  ok(seenL.some((s) => ETA.test(s.text)), 'local: status shows the percent and the time left', seenL.map((s) => s.text))
  ok(seenL.some((s) => s.bar && ETA.test(s.text)), 'local: a progress bar is shown with it')
  ok(seenL.some((s) => /\n[\d.]+ MB \/ [\d.]+ MB · [\d.]+ (KB|MB)\/s$/.test(s.title)), 'local: the tooltip shows bytes written / total and the speed', seenL.map((s) => s.title).slice(-3))
  ok(sending.length && sending.every((s) => s.saving.total > big), 'local: status().saving reports the bytes being written', sending.filter((s) => !(s.saving.total > big)).slice(0, 3))
  const st = await ev(`(async () => ({ writes: __slowSt.writes.length, has: (await __slowSt.data.text()).includes('QUFBQUFBQUFB'), size: __slowSt.data.size }))()`)
  ok(st.writes >= 10 && st.has && st.size > big, 'local: the file was written in 1 MB pieces and holds the whole document', st)
  ok(/저장됨/.test(await page.textContent('.status')) && !(await page.$('.status .sbar')), 'local: back to 저장됨 without the bar', await page.textContent('.status'))
  eq('local: nothing in progress afterwards', (await page.evaluate(() => window.offidia.status())).saving, null)
  ok(!T.errs.length, 'local: no console errors', T.errs)

  // ==== 3. 서버(WebDAV): 실제 HTTP 서버가 PUT 본문을 천천히 읽는다 ====
  const SHELL = H.targetHtml({ hook: true })
  const D = { content: SHELL, seq: 1, rate: 6e6, puts: [], stallSink: false }
  const srv = http.createServer((req, res) => {
    const p = req.url.split('?')[0]
    const slowRead = (rate, done) => {
      const chunks = [], t0 = Date.now(); let n = 0
      req.on('data', (c) => { chunks.push(c); n += c.length; const due = t0 + (n / rate) * 1000 - Date.now(); if (due > 0) { req.pause(); setTimeout(() => req.resume(), due) } })
      req.on('end', () => done(Buffer.concat(chunks)))
    }
    if (p === '/sink') { // xhrSend의 시간 제한 확인용: 느리게 읽거나(rate) 아예 읽지 않는다(stall)
      if (D.stallSink) { req.pause(); return }
      return slowRead(+new URL(req.url, 'http://x').searchParams.get('rate'), (b) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(String(b.length)) })
    }
    // 본문을 천천히 보낸다(rate 바이트/초)
    const slowWrite = (buf, rate) => {
      let sent = 0
      const tick = () => { const k = Math.min(64 * 1024, buf.length - sent); res.write(buf.subarray(sent, sent + k)); sent += k; if (sent >= buf.length) return res.end(); setTimeout(tick, (k / rate) * 1000) }
      tick()
    }
    if (p === '/slowdoc') { // 클라우드에 다시 잇기 확인용: 지금 문서를 천천히
      const buf = Buffer.from(D.content)
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': buf.length })
      return slowWrite(buf, 6e6)
    }
    if (p === '/slowget') {
      const q = new URL(req.url, 'http://x').searchParams, n = +q.get('n')
      res.writeHead(200, { 'content-type': 'text/plain', 'content-length': n })
      return slowWrite(Buffer.alloc(n, 97), +q.get('rate'))
    }
    if (p !== '/notes.html') { res.writeHead(404); return res.end() }
    const meta = { 'content-type': 'text/html; charset=utf-8', etag: `"t${D.seq}"`, 'last-modified': new Date(Date.UTC(2026, 11, 1) + D.seq * 1000).toUTCString() }
    if (req.method === 'OPTIONS') { res.writeHead(200, { dav: '1,2', allow: 'OPTIONS, GET, HEAD, PUT' }); return res.end() }
    if (req.method === 'HEAD') { res.writeHead(200, { ...meta, 'content-length': Buffer.byteLength(D.content) }); return res.end() }
    if (req.method === 'GET') {
      if (!D.slowGet) { res.writeHead(200, meta); return res.end(D.content) }
      const buf = Buffer.from(D.content)
      res.writeHead(200, { ...meta, 'content-length': buf.length })
      return slowWrite(buf, D.slowGet)
    }
    if (req.method === 'PUT') {
      const t0 = Date.now()
      return slowRead(D.rate, (b) => { D.content = b.toString('utf8'); D.seq++; D.puts.push({ bytes: b.length, ms: Date.now() - t0 }); res.writeHead(204, { etag: `"t${D.seq}"` }); res.end() })
    }
    res.writeHead(405); res.end()
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const ORIGIN = 'http://127.0.0.1:' + srv.address().port
  const browser = await H.chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } })
  await ctx.addInitScript(H.noPicker)
  const P = await ctx.newPage(); P.setDefaultTimeout(9000)
  const errs = H.watchErrors(P)
  const evP = (s) => P.evaluate((x) => window.__ev(x), s)
  await P.goto(ORIGIN + '/notes.html')
  await P.waitForFunction(() => !!window.offidia)
  await P.waitForFunction(() => window.offidia.status().dav)
  await P.evaluate(() => window.offidia.setMode('edit'))
  await P.waitForSelector('body.editing')
  await evP(WATCH)
  const bigD = await evP(BIG(24e6))
  await P.waitForFunction(() => window.__x('!!F.prog'), null, { timeout: 8000 })
  await P.waitForFunction(() => !window.offidia.status().dirty && !window.__x('F.writing'), null, { timeout: 60000 })
  const seenD = await P.evaluate(() => window.__seen)
  const put = D.puts[D.puts.length - 1] || {}
  ok(put.bytes > bigD && put.ms > 2000, 'dav: the PUT was big and slow (the server read it slowly)', put)
  ok(seenD.some((s) => ETA.test(s.text) && s.bar), 'dav: status shows the percent, the time left and the bar while uploading', seenD.map((s) => s.text))
  const pcts = seenD.map((s) => /(\d+)%/.exec(s.text)).filter(Boolean).map((m) => +m[1])
  ok(pcts.length >= 3 && pcts.some((x) => x > 0 && x < 100) && pcts.every((x, i) => !i || x >= pcts[i - 1]), 'dav: the percent rises step by step (upload progress events)', pcts)
  const tot = seenD.filter((s) => s.saving && s.saving.total).map((s) => s.saving.total)
  ok(tot.length && tot.every((x) => x === put.bytes), 'dav: the total is the size of the PUT body', [tot.slice(-1), put.bytes])
  ok(D.content.includes('QUFBQUFBQUFB') && D.content.startsWith('<!DOCTYPE html>'), 'dav: the server holds the whole saved document')
  ok(/저장됨/.test(await P.textContent('.status')), 'dav: back to 저장됨', await P.textContent('.status'))

  // 다른 곳에서 바꾼 큰 문서를 감시가 받는다: 서버가 GET 본문을 천천히 보낸다 → 상태 표시에 받은 비율 · 남은 시간
  await evP(`window.__seen.length = 0`)
  {
    const OPEN = 'id="offidia-doc">', i = D.content.indexOf(OPEN) + OPEN.length, j = D.content.indexOf('</script>', i)
    const d = JSON.parse(D.content.slice(i, j))
    d.title = 'REMOTE-TITLE'
    D.slowGet = 6e6
    D.content = D.content.slice(0, i) + '\n' + JSON.stringify(d).replace(/</g, '\\u003c') + '\n' + D.content.slice(j)
    D.seq++
  }
  const remoteBytes = Buffer.byteLength(D.content)
  await P.waitForFunction(() => window.offidia.doc().title === 'REMOTE-TITLE', null, { timeout: 40000 })
  D.slowGet = 0
  const seenR = await P.evaluate(() => window.__seen)
  const LOADING = /불러오는 중… \d+% · 약 \d+초 남음/
  ok(seenR.some((s) => LOADING.test(s.text) && s.bar), 'dav reload: status shows the percent, the time left and the bar while downloading', seenR.map((s) => s.text))
  ok(seenR.some((s) => /\n[\d.]+ MB \/ [\d.]+ MB · [\d.]+ (KB|MB)\/s$/.test(s.title)), 'dav reload: the tooltip shows bytes received / total and the speed', seenR.map((s) => s.title).slice(-2))
  const ltot = seenR.filter((s) => s.loading && s.loading.total).map((s) => s.loading.total)
  ok(ltot.length && ltot.every((x) => x === remoteBytes), 'dav reload: status().loading counts against the file size', [ltot.slice(-1), remoteBytes])
  await P.waitForFunction(() => !window.__x('F.load'))
  ok(/저장됨/.test(await P.textContent('.status')) && !(await P.$('.status .sbar')), 'dav reload: back to 저장됨 without the bar', await P.textContent('.status'))

  // 클라우드에 다시 잇기(cloudResume): 위쪽 띠에 받은 비율 · 남은 시간. 가짜 공급자의 내려받기가 이 서버에서 천천히 온다(/slowdoc)
  await evP(`(() => {
    disconnect(true)
    CLOUD.test = { name: 'TestCloud', fields: [], fatal401: () => false, errText: () => '',
      stat: async (ref) => ({ id: ref.id, name: 'remote.html', rev: 'r1', size: ${remoteBytes}, modified: 1 }),
      read: async (ref, known, signal, as, onProgress) => {
        const res = await cloudFetch('/slowdoc', { timeout: 20000, signal, as, progress: onProgress, size: known && known.size })
        return { text: res.body, id: ref.id, name: 'remote.html', rev: 'r1', size: ${remoteBytes}, modified: 1 }
      },
      write: async () => { throw new Error('no write in this test') } }
    lsSet(cloudAuthKey('test'), { refresh: 'x', access: 'y', exp: Date.now() + 3600e3 })
    linkWrite(cloudLinkKey(), { p: 'test', id: 'f1', name: 'remote.html', auto: true })
    window.__resume = cloudResume(false, { auto: true })
    return 1
  })()`)
  const SYNCING = /^동기화 중… \d+% · 약 \d+초 남음/
  await P.waitForFunction((re) => new RegExp(re).test(document.querySelector('.status').textContent), SYNCING.source, { timeout: 20000 })
  const bar = await P.evaluate(() => { const b = document.querySelector('.banner[data-kind="cloud-busy"]'); return { step: b.querySelector('.cl-bar-step').textContent, bars: b.querySelectorAll('.sbar, [role=progressbar]').length, pct: /\d+%/.test(b.textContent) } })
  const stR = await P.evaluate(() => { const s = document.querySelector('.status'); return { text: s.textContent, cls: s.className, bar: +(s.querySelector('.sbar')?.getAttribute('aria-valuenow') ?? -1), title: s.title } })
  await P.setViewportSize({ width: 980, height: 600 })
  await P.locator('.main').screenshot({ path: H.tmp('resume-top.png'), clip: { x: 0, y: 0, width: 980 - 260, height: 110 } }).catch(() => P.screenshot({ path: H.tmp('resume-top.png'), clip: { x: 0, y: 0, width: 980, height: 110 } }))
  eq('resume: the banner says what it does (downloading) but has no bar or percent', [/^최신 내용 내려받기 · [\d.]+MB$/.test(bar.step), bar.bars, bar.pct], [true, 0, false])
  ok(SYNCING.test(stR.text) && stR.text.endsWith('· TestCloud · remote.html') && stR.bar > 0 && stR.bar < 100 && /\bsyncing\b/.test(stR.cls) && /^TestCloud · remote\.html과\(와\) 동기화하는 중입니다\n/.test(stR.title),
    'resume: the status (top right) says 동기화 중… with the percent, the bar and where', stR)
  eq('resume: connects once the download is done', await P.evaluate(() => window.__ev('window.__resume')), true)
  eq('resume: the banner is gone and the cloud file is attached', await evP(`[bannerKind(), F.handle && F.handle.cloud]`), ['', 'test'])
  ok(!/동기화 중/.test(await P.textContent('.status')) && !(await P.$('.status.syncing')), 'resume: the status drops 동기화 중… once connected', await P.textContent('.status'))

  // 연결이 끊겼다가 다시 저장(“연결 끊김 · 다시 시도 중” → 다시 시도): 오래 걸리면 상태 표시는 "동기화 중… 42% · 약 n초 남음"과 막대,
  // 위쪽 띠에 "다시 연결해 동기화하는 중…"과 올리는 비율. 오프라인이라 바로 실패하는 다시 시도에는 둘 다 보이지 않는다(깜박이지 않게)
  await evP(`(() => {
    window.__rev = 'r1'; window.__n = 0
    CLOUD_PACE.retry = 700
    CLOUD.test.stat = async (ref) => { if (window.__down) throw cloudError('NetworkError', 'offline'); return { id: ref.id, name: 'remote.html', rev: window.__rev, size: ${remoteBytes}, modified: 1 } }
    CLOUD.test.read = async (ref, known, signal, as, onProgress) => {
      const res = await cloudFetch('/slowdoc', { timeout: 20000, signal, as, progress: onProgress, size: known && known.size })
      return { text: res.body, id: ref.id, name: 'remote.html', rev: window.__rev, size: ${remoteBytes}, modified: 1 }
    }
    CLOUD.test.write = async (ref, data, rev, onProgress) => {
      if (window.__down) throw cloudError('NetworkError', 'offline')
      const r = await cloudFetch('/sink?rate=6000000', { method: 'POST', body: data, timeout: 20000, progress: onProgress })
      window.__rev = 'w' + ++window.__n
      return { id: ref.id, name: 'remote.html', rev: window.__rev, size: +r.body, modified: Date.now() }
    }
    window.__seen2 = []
    const rec = () => {
      const s = ui.status, v = { text: s.textContent, cls: s.className, bar: !!s.querySelector('.sbar'), banner: bannerKind(), band: bannerKind() ? ui.banner.textContent : '' }
      const l = window.__seen2[window.__seen2.length - 1]
      if (!l || l.text !== v.text || l.band !== v.band || l.cls !== v.cls) window.__seen2.push(v)
    }
    new MutationObserver(rec).observe(ui.status, { childList: true, subtree: true, characterData: true, attributes: true })
    new MutationObserver(rec).observe(ui.banner, { childList: true, subtree: true, characterData: true, attributes: true })
    window.__down = true
    checkpoint(); S.doc.title = 'RETRY-TITLE'; touched()
    return 1
  })()`)
  await P.waitForFunction(() => /연결 끊김 · 다시 시도 중/.test(document.querySelector('.status').textContent))
  await sleep(2500) // 오프라인: 몇 번 더 다시 시도하고 바로 실패한다
  const down = await evP(`window.__seen2.slice()`)
  ok(down.every((s) => !/동기화 중/.test(s.text) && s.banner !== 'sync-retry' && !/\bsyncing\b/.test(s.cls)) && down.some((s) => /연결 끊김/.test(s.text)),
    'retry: while offline the quick failing retries keep 연결 끊김 without flashing 동기화 중… or the banner', down)
  await evP(`window.__down = false`)
  await P.waitForFunction((re) => !!document.querySelector('.banner[data-kind="sync-retry"]') && new RegExp(re).test(document.querySelector('.status').textContent), SYNCING.source, { timeout: 20000 })
  await P.locator('.banner[data-kind="sync-retry"]').screenshot({ path: H.tmp('retry-banner.png') })
  await P.locator('.topbar').screenshot({ path: H.tmp('retry-status.png') })
  await P.waitForFunction(() => !window.offidia.status().dirty && !window.__x('F.writing') && !window.__x('F.error'), null, { timeout: 40000 })
  const up = await evP(`window.__seen2.slice(${down.length})`)
  ok(up.some((s) => SYNCING.test(s.text) && s.text.endsWith('· TestCloud · remote.html') && s.bar && /\bsyncing\b/.test(s.cls)), 'retry: the status shows 동기화 중… with the percent, the time left and the bar instead of 연결 끊김', up.map((s) => s.text))
  ok(up.some((s) => s.banner === 'sync-retry' && /^TestCloud · remote\.html에 다시 연결해 동기화하는 중… 변경 내용 올리기 · [\d.]+MB$/.test(s.band)),
    'retry: the banner says it is reconnecting and syncing, with the upload size', up.filter((s) => s.banner).map((s) => s.band).slice(0, 4))
  ok(up.every((s) => !/%/.test(s.band)), 'retry: … but no percent in the banner (only in the status)', up.filter((s) => /%/.test(s.band)).slice(0, 2))
  const last = up[up.length - 1] || {}
  ok(/^저장됨/.test(last.text) && !last.banner && !/\bsyncing\b/.test(last.cls), 'retry: afterwards the banner is gone and the status is back to 저장됨', last)
  eq('retry: the upload went through', await evP(`[window.__n > 0, F.stamp && F.stamp.r === window.__rev]`), [true, true])

  // 보기 모드에서 클라우드에 다시 잇기: 상태 표시(보통은 편집 모드에서만 보인다)가 오른쪽 위에 "동기화 중…"과 받은 비율로 보인다
  await evP(`(() => { CLOUD_PACE.retry = 5000; disconnect(false); setMode('view'); window.__resume = cloudResume(false, { auto: true }); return 1 })()`)
  await P.waitForFunction((re) => new RegExp(re).test(document.querySelector('.status').textContent), SYNCING.source, { timeout: 20000 })
  const stV = await P.evaluate(() => { const s = document.querySelector('.status'); return { vis: getComputedStyle(s).display !== 'none', editing: document.body.classList.contains('editing'), text: s.textContent } })
  ok(stV.vis && !stV.editing && stV.text.endsWith('· TestCloud · remote.html'), 'view mode: the status shows up at the top right while syncing', stV)
  eq('view mode: connects', await P.evaluate(() => window.__ev('window.__resume')), true)
  eq('view mode: the status hides again once connected (edit-only)', await P.evaluate(() => getComputedStyle(document.querySelector('.status')).display), 'none')

  // 연결 대화상자에서 잇기(cloudConnectFlow — 이어 둔 파일 · 목록에서 고른 파일): 알림 대신 같은 띠에 진행과 [중단], 상태 표시는 "동기화 중…".
  // [중단]하면 받던 것을 끊고 잇지 않는다
  await evP(`(() => { disconnect(false); window.__flow = cloudConnectFlow(cloudLink()); return 1 })()`)
  await P.waitForFunction((re) => !!document.querySelector('.banner[data-kind="cloud-busy"]') && new RegExp(re).test(document.querySelector('.status').textContent), SYNCING.source, { timeout: 20000 })
  const own = await P.evaluate(() => ({ stop: !!document.querySelector('.banner .cl-bar-stop'), local: !!document.querySelector('.banner .cl-bar-local'), status: document.querySelector('.status').textContent,
    vis: getComputedStyle(document.querySelector('.status')).display !== 'none' }))
  ok(own.stop && !own.local && /^동기화 중…/.test(own.status) && own.vis, 'connect flow: the banner has [중단] only, and the status says 동기화 중… with the progress', own)
  await P.click('.banner .cl-bar-stop')
  eq('connect flow: [중단] stops it without connecting', await P.evaluate(() => window.__ev('window.__flow')), false)
  const stopped = await evP(`({ handle: !!F.handle, banner: bannerKind(), syncing: ui.status.classList.contains('syncing'), toast: toastEl && !toastEl.hidden ? toastEl.textContent : '' })`)
  eq('connect flow: after [중단] nothing is attached, the banner and 동기화 중… are gone', stopped, { handle: false, banner: '', syncing: false, toast: '클라우드 연결을 중단했습니다' })
  await evP(`(() => { disconnect(true); cloudForget(); return 1 })()`)

  // 내려받기의 시간 제한도 마지막 조각부터: 제한보다 오래 걸려도 조각이 계속 오면 끊지 않는다
  const dl = await evP(`(async () => { const prog = [], t0 = performance.now(); const r = await cloudFetch('/slowget?n=8000000&rate=3000000', { timeout: 1200, as: 'blob', size: 8e6, progress: (g, t) => prog.push([g, t]) }); return { ok: r.ok, size: r.body.size, n: prog.length, first: prog[0], last: prog[prog.length - 1], ms: performance.now() - t0 } })()`)
  ok(dl.ok && dl.size === 8e6 && dl.n > 5 && dl.first[0] === 0 && dl.last[0] === 8e6 && dl.last[1] === 8e6 && dl.ms > 1200, 'download: a slow download that keeps coming outlives the timeout and counts every byte', dl)

  // xhrSend의 시간 제한은 마지막 진행부터: 느리게(제한보다 오래) 올라가도 끊지 않고, 멈추면 끊는다
  const slow = await evP(`(async () => { const t0 = performance.now(); const r = await xhrSend('/sink?rate=4000000', { method: 'POST', body: new Blob([new Uint8Array(12e6)]), timeout: 1500, progress: () => {} }); return { status: r.status, body: r.body, ms: performance.now() - t0 } })()`)
  ok(slow.status === 200 && slow.body === '12000000' && slow.ms > 1500, 'xhr: a slow upload that keeps moving outlives the timeout', slow)
  D.stallSink = true
  const stall = await evP(`(async () => { const t0 = performance.now(); try { await xhrSend('/sink', { method: 'POST', body: new Blob([new Uint8Array(48e6)]), timeout: 1500, progress: () => {} }); return 'no error' } catch (e) { return { name: e.name, ms: performance.now() - t0 } } })()`)
  ok(stall.name === 'TimeoutError' && stall.ms < 20000, 'xhr: a stalled upload times out', stall)
  ok(!errs.filter((e) => !/net::ERR_ABORTED|ERR_EMPTY_RESPONSE|status of 404/.test(e)).length, 'dav: no console errors', errs)

  srv.closeAllConnections?.()
  srv.close()
  await H.closeAll()
  process.exit(H.fails() ? 1 : 0)
})().catch(async (e) => { console.log('FAIL exception: ' + (e && e.stack || e)); await H.closeAll(); process.exit(1) })
