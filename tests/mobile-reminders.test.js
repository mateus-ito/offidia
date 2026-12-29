// Android 앱의 날짜 알림(이슈 #45): 앱 묶음(mobile/build.mjs)을 가짜 Capacitor로 띄워, 보관함의 모든 문서에서 알림 목록을 네이티브 쪽에 건네는지,
// 고친 것 · 확인한 것 · 지운 문서가 반영되는지, 알림을 누르면 그 문서의 블록으로 가는지, 권한 묻기와 설정 줄을 본다.
// 네이티브 쪽(ReminderReceiver.java)의 예약과 표시는 여기서 보지 못한다.
const { spawnSync } = require('child_process')
const path = require('path')
const H = require('./lib/harness'), { ok, eq } = H

const pad = (n) => String(n).padStart(2, '0')
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const chip = (iso, rm) => `<time data-date="${iso}" data-remind="${rm}">${iso}</time>`
const doc = (docId, title, html, more = []) => ({ format: 'offidia/notes', version: 1, docId, title, home: docId + '-home', pages: [
  { id: docId + '-home', title: title + ' 홈', icon: '', parent: null, blocks: [{ id: docId + '-b0', type: 'p', html: '첫 줄' }] },
  { id: docId + '-page', title: title + ' 일정', icon: '', parent: docId + '-home', blocks: [{ id: docId + '-b1', type: 'p', html }] }, ...more] })

;(async () => {
  const www = path.join(H.dir, 'www')
  const built = spawnSync(process.execPath, [path.join(H.ROOT, 'mobile', 'build.mjs'), www], { encoding: 'utf8' })
  ok(built.status === 0, '앱 묶음을 만든다', built.stderr)

  const A = doc('doc-a', '가', '회의 ' + chip(day(3) + 'T15:00', '30m'))
  const B = doc('doc-b', '나', '마감 ' + chip(day(5), '1d') + ' 지난 것 ' + chip(day(-40), '0'),
    [{ id: 'dbp', title: '표', icon: '', parent: null, blocks: [], db: { props: [], views: [] } }, { id: 'tpl', title: '틀', icon: '', parent: 'dbp', tpl: true, blocks: [{ id: 'tb', type: 'p', html: chip(day(2), '0') }] }])
  const library = { documents: [{ id: 'A', docId: 'doc-a', title: '가', snapshot: 'sa' }, { id: 'B', docId: 'doc-b', title: '나', snapshot: 'sb' }], active: 'A', settings: {}, auto: false }

  const browser = await H.chromium.launch()
  const context = await browser.newContext({ viewport: { width: 400, height: 800 }, locale: 'ko-KR' })
  const page = await context.newPage()
  const errs = H.watchErrors(page)
  await page.addInitScript(({ library, files }) => {
    const N = window.__native = { puts: [], calls: [], reads: [], listeners: {}, files, prefs: { 'offidia-library': JSON.stringify(library) },
      stamps: { gone: 'x' }, status: { on: true, allowed: false, canAsk: true, exact: false } }
    const status = async () => ({ ...N.status })
    window.Capacitor = { Plugins: {
      App: { addListener: async (n, f) => { N.listeners[n] = f } },
      Preferences: { get: async ({ key }) => ({ value: N.prefs[key] ?? null }), set: async ({ key, value }) => { N.prefs[key] = value } },
      Filesystem: {
        readFile: async ({ path }) => { N.reads.push(path); if (!(path in N.files)) throw new Error('missing ' + path); return { data: N.files[path] } },
        writeFile: async ({ path, data }) => { N.files[path] = data }, deleteFile: async ({ path }) => { delete N.files[path] } },
      CapacitorHttp: {}, OffidiaCredentials: {}, OffidiaUpdate: { source: async () => ({ source: 'apk' }), check: async () => ({}) },
      OffidiaReminders: {
        addListener: async (n, f) => { N.listeners[n] = f }, status, known: async () => ({ stamps: N.stamps }), setChannelName: async ({ name }) => { N.channel = name },
        put: async (x) => { N.puts.push(JSON.parse(JSON.stringify(x))) },
        request: async () => { N.calls.push('request'); N.status.allowed = N.grant !== false; N.status.canAsk = false; return status() },
        setOn: async ({ on }) => { N.calls.push('on:' + on); N.status.on = on; return status() },
        openSettings: async ({ page }) => { N.calls.push('settings:' + (page || '')) },
      },
    } }
  }, { library, files: { 'library/sa.json': JSON.stringify(A), 'library/sb.json': JSON.stringify(B) } })
  const w = (ms = 150) => page.waitForTimeout(ms)
  const ev = (f, a) => page.evaluate(f, a)
  const last = (id) => ev((id) => window.__native.puts.filter((x) => x.id === id).pop() || null, id)
  const url = 'file:///' + path.join(www, 'index.html').replace(/\\/g, '/')
  await page.goto(url); await page.waitForSelector('#app .page'); await w(900)

  // ---- 보관함의 모든 문서 ----
  const a = await last('A'), b = await last('B')
  eq('연 문서의 알림', a && a.items.map((x) => [x.page, x.block, x.when, x.before]), [['doc-a-page', 'doc-a-b1', day(3) + 'T15:00', 30]])
  ok(a && /^🔔 오늘 오후 3:00 · 가 일정$/.test(a.items[0].title) && a.items[0].text.startsWith('회의'), '제목: 울리는 날 기준의 날짜 이름 · 페이지, 본문: 블록 글', a && a.items)
  eq('열지 않은 문서의 알림(오전 9시 기준 · 템플릿과 오래 지난 것은 뺀다)', b && b.items.map((x) => [x.page, x.when, x.before]), [['doc-b-page', day(5) + 'T09:00', 1440]])
  ok(b && b.items[0].title.startsWith('🔔 내일 · '), '하루 전 알림은 “내일”', b && b.items[0].title)
  eq('보관함에 없는 문서의 알림은 잊는다', await last('gone'), { id: 'gone' })
  eq('알림 채널 이름', await ev(() => window.__native.channel), '날짜 알림')
  eq('시작할 때 권한을 묻지 않는다', await ev(() => window.__native.calls), [])

  // ---- 알림을 누르면: 다른 문서를 열고 그 블록으로 ----
  await ev(() => window.__native.listeners.open({ doc: 'B', page: 'doc-b-page', block: 'doc-b-b1' })); await w(700)
  ok(await ev(() => !!document.querySelector('[data-id="doc-b-b1"].blk-flash, .blk-flash')), '누르면 그 문서 · 페이지 · 블록으로')
  eq('연 문서가 바뀐다', await ev(() => JSON.parse(window.__native.prefs['offidia-library']).active), 'B')
  await ev(() => window.__native.listeners.open({ doc: 'none', page: 'x', block: 'y' })); await w()
  eq('없는 문서의 알림은 무시', await ev(() => JSON.parse(window.__native.prefs['offidia-library']).active), 'B')

  // ---- 날짜 칩에서 알림을 고르면 권한을 묻고, 고친 것이 다시 건네진다 ----
  await page.click('.mode-btn'); await page.waitForSelector('body.editing'); await w()
  await page.click('time[data-remind="1d"]'); await page.waitForSelector('.datepop')
  await page.selectOption('.datepop select', '2d'); await w(1200)
  eq('처음 알림을 걸 때 한 번 묻는다', await ev(() => window.__native.calls), ['request'])
  eq('고친 알림이 건네진다', (await last('B')).items.map((x) => x.before), [2880])
  await page.selectOption('.datepop select', '1w'); await w(1200)
  eq('다시 묻지 않는다', await ev(() => window.__native.calls), ['request'])
  // 일주일 전 = 이미 지난 시각: 배너에 뜨고, 확인하면 목록에서 빠진다
  eq('기한이 된 알림도 확인 전까지 목록에', (await last('B')).items.length, 1)
  await page.keyboard.press('Escape'); await w()
  await page.click('.banner button.primary:visible'); await w(300)
  eq('확인하면 목록에서 빠진다(알림도 거둔다)', (await last('B')).items, [])

  // ---- 설정 ----
  const row = (k) => ev((k) => { const r = document.querySelector(`.st-row[data-key="${k}"]`); return r ? r.innerText : null }, k)
  await page.keyboard.press('Control+,'); await page.waitForSelector('.st-full'); await page.click('.st-item[data-page="general"]'); await w()
  const sw = '.st-row[data-key="remind"] .st-sw'
  eq('설정: 켜져 있다', await page.getAttribute(sw, 'aria-checked'), 'true')
  ok(!!(await row('remind-exact')), '설정: 정확한 시각을 허용하는 줄')
  await page.click('.st-row[data-key="remind-exact"] button'); await page.click('.st-row[data-key="remind-system"] button'); await w()
  await page.click(sw); await w()
  eq('설정: 끄기', [await page.getAttribute(sw, 'aria-checked'), await row('remind-exact')], ['false', null])
  await ev(() => { const N = window.__native; N.status.allowed = false; N.grant = false })
  await page.click(sw); await w(300)
  eq('설정: 권한을 거절했으면 시스템 설정을 연다', await ev(() => window.__native.calls), ['request', 'settings:exact', 'settings:', 'on:false', 'on:true', 'request', 'settings:'])
  eq('설정: 막혀 있으면 꺼진 것으로 보인다', await page.getAttribute(sw, 'aria-checked'), 'false')
  await ev(() => { const N = window.__native; N.status.allowed = true; N.listeners.appStateChange({ isActive: true }) }); await w()
  eq('설정: 시스템 설정에서 허용하고 돌아오면 켜진다', await page.getAttribute(sw, 'aria-checked'), 'true')

  // ---- 다시 켤 때 바뀌지 않은 문서는 읽지 않는다 ----
  const keep = await ev(() => { const N = window.__native; return { prefs: N.prefs, files: N.files, stamps: Object.fromEntries(N.puts.filter((x) => x.items).map((x) => [x.id, x.stamp])) } })
  await page.addInitScript((k) => { Object.assign(window.__native, k) }, keep)
  await page.goto('about:blank'); await page.goto(url); await page.waitForSelector('#app .page'); await w(900)
  const snapA = JSON.parse(keep.prefs['offidia-library']).documents.find((x) => x.id === 'A').snapshot
  ok(!(await ev((s) => window.__native.reads.includes(`library/${s}.json`), snapA)), '바뀌지 않은 문서는 다시 읽지 않는다')

  ok(!errs.length, 'no console errors', errs.slice(0, 10))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
