// Android 앱(mobile/viewer.js)의 화면 글(이슈 #64): 앱 묶음(mobile/build.mjs)을 가짜 Capacitor로 언어마다 띄워,
// 문서 메뉴 · 연결 메뉴 · WebDAV 연결 창과 해제 창 · 동기화 알림과 오류에 한글이 남지 않는지 본다.
const { spawnSync } = require('child_process')
const path = require('path')
const H = require('./lib/harness'), { ok, eq } = H
const hangul = (text) => String(text).split('\n').map((l) => l.trim()).filter((l) => /[가-힣]/.test(l))
const LANGS = ['en-US', 'es-MX', 'fr-CA', 'de-DE', 'pt-BR', 'zh-CN', 'ja-JP', 'ar-EG', 'he-IL', 'ro-RO']

const doc = (docId, title) => ({ format: 'offidia/notes', version: 1, docId, title, home: docId + '-home', pages: [
  { id: docId + '-home', title, icon: '', parent: null, blocks: [{ id: docId + '-b', type: 'p', html: 'Text' }] }] })
const files = { 'library/sa.json': JSON.stringify(doc('doc-a', 'Alpha')), 'library/sb.json': JSON.stringify(doc('doc-b', 'Beta')) }
// A는 기기에만 있는 문서, B는 WebDAV에 이은 문서
const library = (active) => ({ documents: [{ id: 'A', docId: 'doc-a', title: 'Alpha', snapshot: 'sa' },
  { id: 'B', docId: 'doc-b', title: 'Beta', snapshot: 'sb', url: 'https://dav.example/b.json', etag: '"1"' }], active, settings: {}, auto: false })

;(async () => {
  const www = path.join(H.dir, 'www')
  const built = spawnSync(process.execPath, [path.join(H.ROOT, 'mobile', 'build.mjs'), www], { encoding: 'utf8' })
  ok(built.status === 0, '앱 묶음을 만든다', built.stderr)
  const url = 'file:///' + path.join(www, 'index.html').replace(/\\/g, '/')
  const browser = await H.chromium.launch()

  const open = async (locale, active) => {
    const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, locale })
    const page = await context.newPage(); page.setDefaultTimeout(8000)
    const errs = H.watchErrors(page)
    await page.addInitScript(({ library, files }) => {
      const N = window.__native = { http: 304, files, prefs: { 'offidia-library': JSON.stringify(library) } }
      const status = async () => ({ on: true, allowed: true, canAsk: false, exact: true })
      window.Capacitor = { Plugins: {
        App: { addListener: async () => {} },
        Preferences: { get: async ({ key }) => ({ value: N.prefs[key] ?? null }), set: async ({ key, value }) => { N.prefs[key] = value } },
        Filesystem: {
          readFile: async ({ path }) => { if (!(path in N.files)) throw new Error('missing ' + path); return { data: N.files[path] } },
          writeFile: async ({ path, data }) => { N.files[path] = data }, deleteFile: async ({ path }) => { delete N.files[path] } },
        CapacitorHttp: { request: async () => { if (!N.http) throw new Error('offline'); return { status: N.http, headers: {}, data: '' } } },
        OffidiaCredentials: {}, OffidiaUpdate: { source: async () => ({ source: 'apk' }), check: async () => ({}) },
        OffidiaReminders: { addListener: async () => {}, status, known: async () => ({ stamps: {} }), setChannelName: async () => {}, put: async () => {} },
      } }
    }, { library: library(active), files })
    await page.goto(url); await page.waitForSelector('#app .page')
    const T = { page, errs, context, ev: (f, a) => page.evaluate(f, a), w: (ms = 150) => page.waitForTimeout(ms) }
    T.menuText = () => T.ev(() => [...document.querySelectorAll('.menu')].map((m) => m.innerText).join('\n'))
    // 연결 메뉴의 항목을 고른다. 이름은 언어마다 달라서 앱이 준 차례(아이콘 · 자리)가 아니라 번역 함수를 거친 label로 찾는다
    T.connect = async (index) => {
      await page.click('.ws-title'); await page.waitForSelector('.menu.doc-menu')
      T.docMenu = await T.menuText()
      const at = await T.ev(() => [...document.querySelectorAll('.menu.doc-menu .item')].findIndex((e) => /WebDAV/.test(e.innerText)))
      await page.locator('.menu.doc-menu .item').nth(at).click(); await T.w()
      T.connMenu = await T.menuText()
      if (index != null) { await page.locator('.menu.doc-menu .item').nth(index).click(); await T.w(250) }
    }
    T.toast = () => T.ev(() => [...document.querySelectorAll('.toast')].map((e) => e.innerText).join('\n'))
    return T
  }
  const clean = (text, name, min = 1) => ok(String(text).trim().length >= min && !hangul(text).length, name, { text: String(text).slice(0, 300), hangul: hangul(text) })

  const run = async (locale) => {
    const lang = locale.split('-')[0]
    { // 기기에만 있는 문서: 클라우드 · 파일 열기 · WebDAV 문서 연결 · 이 문서를 WebDAV에 연결 · 지금 동기화 · 자동 동기화
      const T = await open(locale, 'A')
      await T.connect(2)
      clean(T.docMenu, lang + ': 문서 메뉴', 50)
      ok(T.docMenu.includes('Alpha') && T.docMenu.includes('Beta'), lang + ': 문서 메뉴에 기기 문서가 보인다', T.docMenu)
      clean(T.connMenu, lang + ': 연결 메뉴', 50)
      const dialog = await T.ev(() => document.querySelector('.modal').innerText)
      clean(dialog, lang + ': WebDAV 연결 창', 20)
      await T.page.fill('.modal input[type=url]', 'not a url')
      await T.page.click('.modal button.primary'); await T.w(250)
      const bad = await T.toast()
      clean(bad, lang + ': 잘못된 주소 알림', 10)
      ok(/HTTPS/.test(bad), lang + ': 잘못된 주소는 HTTPS 주소를 넣으라고 알린다', bad)
      ok(!T.errs.length, lang + ': no console errors (A)', T.errs.slice(0, 5))
      await T.context.close()
    }
    { // WebDAV에 이은 문서: 클라우드 · 파일 열기 · WebDAV 문서 연결 · 연결 해제 · 지금 동기화 · 자동 동기화
      const T = await open(locale, 'B')
      await T.connect(4)
      clean(T.connMenu, lang + ': 연결 메뉴(이은 문서)', 50)
      const synced = await T.toast()
      clean(synced, lang + ': 동기화 완료 알림', 2)
      const seen = [synced]
      for (const http of [500, 401, 0]) {
        await T.ev((n) => { window.__native.http = n }, http)
        await T.connect(4)
        const text = await T.toast()
        clean(text, `${lang}: 동기화 오류 알림(${http || '연결 안 됨'})`, 5)
        if (http === 500) ok(text.includes('500'), lang + ': 오류 알림에 HTTP 번호', text)
        ok(!seen.includes(text), `${lang}: 알림이 새로 바뀐다(${http || '연결 안 됨'})`, seen.concat(text))
        seen.push(text)
      }
      await T.connect(3)
      clean(await T.ev(() => document.querySelector('.modal').innerText), lang + ': WebDAV 연결 해제 창', 10)
      ok(!T.errs.length, lang + ': no console errors (B)', T.errs.slice(0, 5))
      if (lang === 'en') eq('en: 해제 창의 제목', await T.ev(() => /Disconnect WebDAV/.test(document.querySelector('.modal').innerText)), true)
      await T.context.close()
    }
  }
  // 언어끼리는 서로 기대지 않으므로 셋씩 함께 돈다
  const queue = [...LANGS]
  await Promise.all([0, 1, 2].map(async () => { while (queue.length) await run(queue.shift()) }))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(1) })
