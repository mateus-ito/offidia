// 앱 업데이트(app-update.js): GitHub 릴리즈 확인 → 상단 배지 → 새 앱을 받아 지금 문서를 담아 파일에 쓰기 · 내려받기
// GitHub(api.github.com · raw.githubusercontent.com)은 라우트로 흉내 낸다. 실제 네트워크는 쓰지 않는다.
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('fs')

const API = 'https://api.github.com/repos/cr545l/offidia/releases/latest'
const RAW = /^https:\/\/raw\.githubusercontent\.com\/cr545l\/offidia\/([^/]+)\/offidia\.html$/
const CORS = { 'access-control-allow-origin': '*' }
const START = H.targetHtml()
const CUR = (/\nconst APP_VERSION = '([^']+)'/.exec(START) || [])[1]
const withVersion = (v) => START.replace(`\nconst APP_VERSION = '${CUR}'`, `\nconst APP_VERSION = '${v}'`)
const release = (tag, body = '- 새 기능\n- 버그 수정') => ({ tag_name: tag, name: 'offidia ' + tag, body, html_url: 'https://github.com/cr545l/offidia/releases/tag/' + tag, published_at: '2026-12-12T03:00:00Z' })
const docBlock = (html) => { const a = html.indexOf('id="offidia-doc">'); return html.slice(html.indexOf('>', a) + 1, html.indexOf('</script>', a)).trim() }

/** 브라우저 하나 + GitHub 흉내. srv.rel · srv.raw[tag] 로 응답을 바꾸고, srv.hits 로 요청 수를 본다. srv.apiDelay: 확인 응답을 늦춘다(ms) */
async function setup({ kind = 'full', auto = true, picker = false } = {}) {
  const file = H.copy('offidia.html', kind)
  const browser = await H.chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true })
  if (!picker) await ctx.addInitScript(H.noPicker)
  if (auto != null) await ctx.addInitScript((v) => { if (localStorage.getItem('offidia:update-auto') == null) localStorage.setItem('offidia:update-auto', v) }, JSON.stringify(auto))
  const srv = { rel: { status: 200, json: release('v9.9.9') }, raw: { 'v9.9.9': withVersion('9.9.9') }, hits: { api: 0, raw: 0 } }
  await ctx.route(API, async (r) => {
    srv.hits.api++
    if (srv.apiDelay) await new Promise((res) => setTimeout(res, srv.apiDelay))
    if (srv.wait) await srv.wait // 응답을 붙잡아 둔다(확인하는 사이의 동작을 볼 때)
    const x = srv.rel
    return r.fulfill({ status: x.status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(x.json || { message: 'Not Found' }) })
  })
  await ctx.route(RAW, (r) => {
    srv.hits.raw++
    const tag = decodeURIComponent(RAW.exec(r.request().url())[1]), body = srv.raw[tag]
    return r.fulfill(body == null ? { status: 404, headers: CORS, body: '404: Not Found' } : { status: 200, headers: { ...CORS, 'content-type': 'text/plain; charset=utf-8' }, body })
  })
  const page = await ctx.newPage(); page.setDefaultTimeout(10000)
  const errs = H.watchErrors(page)
  await page.goto(H.url(file))
  await page.waitForFunction(() => !!window.offidia)
  return { browser, ctx, page, errs, file, srv }
}
const badge = (page) => page.evaluate(() => { const b = document.querySelector('.topbar .upd-badge'); return b && { hidden: b.hidden, text: b.textContent, title: b.title } })
const modalText = (page) => page.locator('.modal').last().innerText() // 맨 위의 대화상자(설정 창에서 열면 그 위에 뜬다)
// 설정 창 › 정보 · 업데이트(이미 떠 있으면 그대로). 업데이트 대화상자는 설정 창 위에 뜨고, 닫아도 설정 창은 남는다
const openAbout = async (page) => {
  if (!(await page.$('.modal.st'))) { await page.click('.ws-actions .ws-settings'); await page.waitForSelector('.modal.st') }
  await page.click('.st-item[data-page="about"]')
}
const checkUpdate = async (page) => { await openAbout(page); await page.click('.st-row[data-key="version"] button:has-text("업데이트 확인")') }
const closeSettings = async (page) => { if (await page.$('.modal.st')) { await page.keyboard.press('Escape'); await page.waitForSelector('.modal.st', { state: 'detached' }) } }

;(async () => {
  ok(CUR && /^\d+\.\d+\.\d+/.test(CUR), '빌드에 APP_VERSION 줄이 있다', CUR)

  // ---- 버전 비교 ----
  {
    const T = await setup({ kind: 'full+hook', auto: false })
    const r = await T.page.evaluate(() => window.__ev(`[verCmp('1.10.0', '1.9.9'), verCmp('1.5.0-beta', '1.5.0'), verCmp('v2.0.0', '2.0.0'), verCmp('1.4.0', '1.4.1'),
      verCmp('nope', '1.0.0'), verParse('v1.2.3-rc.1').pre, !!verParse('1.2'), APP_VERSION === window.offidia.version]`))
    eq('verCmp · verParse', r, [1, -1, 0, -1, 0, 'rc.1', false, true])
    await T.browser.close()
  }

  // ---- 자동화 브라우저는 켜 두지 않으면 자동 확인을 하지 않는다 ----
  {
    const T = await setup({ auto: null })
    await T.page.waitForTimeout(5500)
    eq('자동화 브라우저 · 설정 없음 → GitHub에 묻지 않는다', T.srv.hits.api, 0)
    ok((await badge(T.page)).hidden, '배지는 숨어 있다')
    await T.page.click('.ws-actions .ws-settings'); await T.page.waitForSelector('.modal.st')
    ok(await T.page.evaluate(() => { const d = document.querySelector('.st-item[data-page="about"] .st-dot'); return !!d && d.hidden && getComputedStyle(d).display === 'none' }), '설정 창: 새 버전이 없으면 정보 · 업데이트 옆 점은 숨김')
    ok(!T.errs.length, '콘솔 오류 없음', T.errs)
    await T.browser.close()
  }

  // ---- 포크(다른 저장소에서 릴리즈하는 offidia)의 확인 결과는 읽지 않는다 ----
  // file:// 로 연 HTML들은 localStorage를 함께 쓴다. 옛 키 offidia:update 는 저장소를 가리지 않아 포크의 결과가 섞였다
  {
    const T = await setup({ auto: false })
    const { page } = T
    const rec = (repo) => ({ at: Date.now(), tag: 'v9.9.9', version: '9.9.9', name: 'fork', notes: '', url: `https://github.com/${repo}/releases/tag/v9.9.9`, published: '' })
    await page.evaluate((r) => {
      localStorage.setItem('offidia:update', JSON.stringify(r)) // 옛 키: 옛 빌드 · 키를 바꾸지 않은 포크가 쓴다
      localStorage.setItem('offidia:update:someone/fork', JSON.stringify(r))
    }, rec('someone/fork'))
    await page.reload(); await page.waitForFunction(() => !!window.offidia)
    ok((await badge(page)).hidden, '다시 열 때: 다른 저장소의 새 버전으로 배지를 띄우지 않는다')
    // 열려 있는 동안 다른 창이 쓰면(storage 이벤트): 다른 저장소의 키는 무시, 이 저장소의 키는 반영
    const p2 = await T.ctx.newPage()
    await p2.goto(H.url(T.file)); await p2.waitForFunction(() => !!window.offidia)
    await p2.evaluate((r) => { localStorage.setItem('offidia:update', JSON.stringify({ ...r, at: Date.now() + 1 })); localStorage.setItem('offidia:update:someone/fork', JSON.stringify({ ...r, at: Date.now() + 1 })) }, rec('someone/fork'))
    await page.waitForTimeout(500)
    ok((await badge(page)).hidden, '다른 창: 다른 저장소의 결과로는 배지가 뜨지 않는다')
    await page.click('.ws-actions .ws-settings'); await page.waitForSelector('.modal.st')
    ok(await page.evaluate(() => document.querySelector('.st-item[data-page="about"] .st-dot')?.hidden === true), '설정 창을 연 채: 다른 저장소의 결과로는 점이 숨겨져 있다')
    await p2.evaluate((r) => localStorage.setItem('offidia:update:cr545l/offidia', JSON.stringify(r)), rec('cr545l/offidia'))
    await page.waitForSelector('.topbar .upd-badge:not([hidden])', { timeout: 3000 })
    ok(true, '다른 창: 이 저장소의 결과는 배지로 반영된다')
    ok(await page.evaluate(() => { const d = document.querySelector('.st-item[data-page="about"] .st-dot'); return !!d && !d.hidden && d.title.includes('9.9.9') && d.getAttribute('aria-label').includes('9.9.9') && getComputedStyle(d).display !== 'none' }), '설정 창을 연 채: 이 저장소의 새 버전은 정보 · 업데이트 옆 점을 바로 켠다')
    eq('GitHub에는 묻지 않았다(자동 확인 꺼짐)', T.srv.hits.api, 0)
    ok(!T.errs.length, '콘솔 오류 없음', T.errs)
    await T.browser.close()
  }

  // ---- 자동 확인 → 배지 → 내려받기 (파일에 쓸 수 없는 브라우저) ----
  {
    const T = await setup()
    const { page, srv } = T
    await page.waitForSelector('.topbar .upd-badge:not([hidden])', { timeout: 9000 })
    let b = await badge(page)
    ok(b.text.includes('9.9.9') && b.title.includes('9.9.9'), '새 릴리즈가 있으면 상단에 배지', b)
    eq('확인 요청은 한 번', srv.hits.api, 1)
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('offidia:update:cr545l/offidia')))
    ok(saved.version === '9.9.9' && saved.tag === 'v9.9.9' && saved.notes.includes('버그 수정') && saved.at > 0, '확인 결과를 저장한다', saved)

    // 다시 열면: 12시간 안이라 묻지 않고 저장된 결과로 바로 배지
    await page.reload(); await page.waitForFunction(() => !!window.offidia)
    ok(!(await badge(page)).hidden, '다시 열어도 배지가 바로 보인다(저장된 결과)')
    await page.waitForTimeout(5000)
    eq('12시간 안에는 다시 묻지 않는다', srv.hits.api, 1)

    // 설정 창에도 보인다
    await openAbout(page)
    const row = await page.locator('.st-row[data-key="version"]').innerText()
    ok(row.includes('새 버전 9.9.9이 있습니다') && await page.locator('.st-row[data-key="version"] button.primary:has-text("업데이트…")').count() === 1, '설정 창: 새 버전과 업데이트… 단추', row)
    const dot = await page.evaluate(() => { const d = document.querySelector('.st-item[data-page="about"] .st-dot'), r = d && d.getBoundingClientRect(), ir = d && d.closest('.st-item').getBoundingClientRect(), c = d && getComputedStyle(d).backgroundColor, m = c && /rgb\((\d+), (\d+), (\d+)\)/.exec(c); return d && { hidden: d.hidden, display: getComputedStyle(d).display, title: d.title, label: d.getAttribute('aria-label'), gap: ir.right - r.right, blue: !!m && +m[3] > +m[1] && +m[3] > +m[2] } })
    ok(dot && !dot.hidden && dot.display !== 'none' && dot.title.includes('9.9.9') && dot.label.includes('9.9.9') && dot.gap >= 0 && dot.gap <= 20 && dot.blue, '설정 창: 정보 · 업데이트 옆 파란 알림 점', dot)
    await closeSettings(page)

    // 배지를 누르면 노트 · 안내 · 내려받기
    await page.evaluate(() => window.offidia.loadDoc({ ...window.offidia.doc(), title: '업데이트 시험 노트' }))
    await page.click('.topbar .upd-badge')
    await page.waitForSelector('.modal')
    let m = await modalText(page)
    ok(m.includes('새 버전 9.9.9') && m.includes(`지금 버전 ${CUR} → 새 버전 9.9.9`) && m.includes('새 기능') && m.includes('버그 수정') && !m.includes('- 새 기능') && m.includes('내려받습니다'), '대화상자: 버전 · 릴리즈 노트 · 내려받기 안내', m)
    eq('릴리즈 노트: 목록 줄은 점으로', await page.locator('.modal .upd-notes .upd-li').allInnerTexts(), ['새 기능', '버그 수정'])
    ok(await page.locator('.modal .upd-auto input').isChecked(), '자동 확인 켜짐이 보인다')
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary:has-text("새 버전 사본 다운로드")')])
    const out = fs.readFileSync(await dl.path(), 'utf8')
    eq('내려받은 파일 이름 = 이 파일 이름', dl.suggestedFilename(), 'offidia.html')
    ok(out.includes("\nconst APP_VERSION = '9.9.9'"), '내려받은 파일은 새 앱')
    eq('내려받은 파일의 문서 = 지금 문서', docBlock(out), await page.evaluate(() => window.offidia.docText()))
    ok(out.includes('<title>업데이트 시험 노트</title>'), '<title>도 지금 문서 제목')
    await page.waitForSelector('.modal h2:text-is("새 버전 사본을 내려받았습니다")')
    await page.click('.modal .acts button.primary')
    eq('raw 요청 한 번', srv.hits.raw, 1)

    // 새 버전 파일 직접 고르기(단추 줄이 아니라 아래 안내 줄의 링크): offidia가 아닌 파일 → 알림, 새 버전 파일 → 확인 → 내려받기
    const junk = H.tmp('junk.html'); fs.writeFileSync(junk, '<!DOCTYPE html><title>x</title>')
    const newer = H.tmp('new', 'offidia.html'); fs.mkdirSync(require('path').dirname(newer), { recursive: true }); fs.writeFileSync(newer, withVersion('9.9.9'))
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal')
    ok(/GitHub에서 받지 못할 때는/.test(await page.textContent('.modal .upd-alt')), '직접 고르기는 언제 쓰는지 한 줄로 알린다', await page.textContent('.modal .upd-alt'))
    let [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.modal .upd-alt .sc-link:has-text("새 버전 파일 직접 고르기")')])
    await fc.setFiles(junk)
    await page.waitForFunction(() => /offidia 파일이 아닙니다/.test((document.querySelector('.toast') || {}).textContent || ''))
    ok(true, '고른 파일이 offidia가 아니면 알린다')
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal')
    ;[fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.modal .upd-alt .sc-link')])
    await fc.setFiles(newer)
    await page.waitForSelector('.modal h2:text-is("고른 파일로 업데이트")')
    m = await modalText(page)
    ok(m.includes(`지금 버전 ${CUR} → 고른 파일 9.9.9`), '고른 파일의 버전을 보인다', m)
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary')])
    const out2 = fs.readFileSync(await dl2.path(), 'utf8')
    ok(out2.includes("\nconst APP_VERSION = '9.9.9'") && docBlock(out2) === await page.evaluate(() => window.offidia.docText()), '고른 파일 + 지금 문서로 내려받는다')
    await page.waitForSelector('.modal h2:text-is("새 버전 사본을 내려받았습니다")'); await page.click('.modal .acts button.primary')
    eq('직접 고른 파일로 할 때는 네트워크로 받지 않는다', srv.hits.raw, 1)

    // 자동 확인 끄기
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal')
    await page.click('.modal .upd-auto input')
    eq('자동 확인 끄기는 이 브라우저에 남는다', await page.evaluate(() => localStorage.getItem('offidia:update-auto')), 'false')
    await page.keyboard.press('Escape')
    ok(!T.errs.length, '콘솔 오류 없음', T.errs)
    await T.browser.close()
  }

  // ---- 진행은 상단 바의 상태 표시에(알림이 아니다): 확인하는 중 → 받은 비율 · 남은 시간 → 사본 만들기. 보기 모드에서도 보인다 ----
  {
    const T = await setup({ auto: false })
    const { page, srv } = T
    const size = Buffer.byteLength(srv.raw['v9.9.9'])
    srv.rel = { status: 200, json: { ...release('v9.9.9'), assets: [{ name: 'notes.txt', size: 1 }, { name: 'offidia.html', size }] } }
    srv.apiDelay = 900
    // 라우트는 본문을 한 번에 준다: 페이지의 fetch를 감싸 raw 본문을 20조각으로 천천히(150ms마다) 흘린다
    await page.evaluate(() => {
      const real = window.fetch
      window.fetch = async (u, o) => {
        const r = await real(u, o)
        if (!/^https:\/\/raw\.githubusercontent\.com\//.test(String(u))) return r
        const buf = new Uint8Array(await r.arrayBuffer()), step = Math.ceil(buf.length / 20)
        let i = 0
        const body = new ReadableStream({ async pull(c) {
          if (i >= buf.length) { c.close(); return }
          await new Promise((res) => setTimeout(res, 150)); c.enqueue(buf.subarray(i, i + step)); i += step
        } })
        return new Response(body, { status: r.status, headers: { 'content-type': 'text/plain; charset=utf-8' } }) // 압축된 응답처럼 Content-Length 없이
      }
      window.__st = []; window.__toasts = []
      const s = document.querySelector('.status')
      new MutationObserver(() => {
        const v = { text: s.textContent, bar: s.querySelector('.sbar')?.getAttribute('aria-valuenow') ?? null, working: s.classList.contains('working'), vis: getComputedStyle(s).display !== 'none' }
        const l = window.__st[window.__st.length - 1]
        if (!l || l.text !== v.text || l.vis !== v.vis || l.working !== v.working) window.__st.push(v)
      }).observe(s, { childList: true, subtree: true, characterData: true, attributes: true })
      new MutationObserver(() => { const t = document.querySelector('.toast'); if (t && !t.hidden) window.__toasts.push(t.textContent) }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] })
    })
    ok(!(await page.evaluate(() => document.body.classList.contains('editing'))), '보기 모드에서 시작한다')
    await checkUpdate(page)
    await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")')
    eq('확인 결과에 첨부 파일 크기(받는 진행의 전체)', await page.evaluate(() => JSON.parse(localStorage.getItem('offidia:update:cr545l/offidia')).size), size)
    await page.locator('.topbar').screenshot({ path: H.tmp('upd-checking.png') }).catch(() => {})
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary:has-text("새 버전 사본 다운로드")')])
    ok(fs.readFileSync(await dl.path(), 'utf8').includes("\nconst APP_VERSION = '9.9.9'"), '천천히 받아도 새 앱을 온전히 받는다')
    await page.waitForSelector('.modal h2:text-is("새 버전 사본을 내려받았습니다")')
    const st = await page.evaluate(() => window.__st)
    ok(st.some((x) => x.text === '새 버전을 확인하는 중…' && x.working && x.vis), '확인하는 동안: 상단 바에 "새 버전을 확인하는 중…"(보기 모드에서도)', st.slice(0, 4))
    const RX = /^새 버전 9\.9\.9 받는 중… (\d+)% · 약 \d+초 남음$/
    const got = st.filter((x) => RX.test(x.text))
    ok(got.length >= 2 && got.every((x) => x.working && x.vis && x.bar === RX.exec(x.text)[1]), '받는 동안: 상단 바에 받은 비율 · 남은 시간 · 막대(보기 모드에서도)', st.map((x) => x.text))
    const pcts = st.map((x) => /받는 중… (\d+)%/.exec(x.text)).filter(Boolean).map((m) => +m[1])
    ok(pcts.some((x) => x > 0 && x < 100) && pcts.every((x, i) => !i || x >= pcts[i - 1]), '받은 비율은 첨부 파일 크기에 대해 조금씩 오른다', pcts)
    const toasts = await page.evaluate(() => window.__toasts)
    ok(!toasts.some((t) => /중…/.test(t)), '진행은 알림으로 띄우지 않는다', toasts)
    await page.click('.modal .acts button.primary')
    await closeSettings(page)
    const end = await page.evaluate(() => { const s = document.querySelector('.status'); return { working: s.classList.contains('working'), vis: getComputedStyle(s).display !== 'none', jobs: window.__x ? window.__x('BUSY.jobs.length') : 0 } })
    eq('끝나면 상단 바의 진행을 걷는다(보기 모드라 상태 표시도 다시 숨는다)', end, { working: false, vis: false, jobs: 0 })
    ok(!T.errs.length, '콘솔 오류 없음', T.errs)
    await T.browser.close()
  }

  // ---- 대화상자를 열 때 저장된 확인이 오래됐으면 다시 묻는다 ----
  // 저장된 결과는 12시간까지 묵는다. 그대로 쓰면 그 사이 나온 릴리즈를 건너뛰고 알던 버전으로만 올라갔다(한 단계씩 올라가는 것처럼 보임)
  {
    const T = await setup({ auto: false })
    const { page, srv } = T
    const KEY = 'offidia:update:cr545l/offidia'
    const seed = async (ago) => {
      await page.evaluate(([k, at]) => localStorage.setItem(k, JSON.stringify({ at, tag: 'v9.9.8', version: '9.9.8', name: 'offidia v9.9.8', notes: '- 옛 노트', url: 'https://github.com/cr545l/offidia/releases/tag/v9.9.8', published: '' })), [KEY, Date.now() - ago])
      await page.reload(); await page.waitForFunction(() => !!window.offidia)
    }
    await seed(2 * 3600e3)
    ok((await badge(page)).text.includes('9.9.8'), '오래된 확인: 배지는 알던 9.9.8')
    await page.click('.topbar .upd-badge')
    await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")')
    eq('배지를 누르면 먼저 다시 묻는다', srv.hits.api, 1)
    ok((await modalText(page)).includes(`지금 버전 ${CUR} → 새 버전 9.9.9`), '대화상자는 방금 확인한 최신 릴리즈', await modalText(page))
    ok((await badge(page)).text.includes('9.9.9'), '배지도 최신 릴리즈로')
    await page.keyboard.press('Escape'); await page.waitForSelector('.modal', { state: 'detached' })
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")')
    eq('방금 확인했으면 다시 묻지 않는다', srv.hits.api, 1)
    await page.keyboard.press('Escape'); await page.waitForSelector('.modal', { state: 'detached' })

    // 확인에 실패하면 알던 결과로 연다(오류 창을 띄우지 않는다)
    await seed(2 * 3600e3)
    srv.rel = { status: 500, json: { message: 'oops' } }
    await page.click('.topbar .upd-badge')
    await page.waitForSelector('.modal h2:text-is("새 버전 9.9.8")')
    eq('실패: 물어는 봤다', srv.hits.api, 2)
    ok((await modalText(page)).includes('옛 노트'), '실패하면 알던 릴리즈(9.9.8)로 연다')
    await page.keyboard.press('Escape'); await page.waitForSelector('.modal', { state: 'detached' })

    // 묻는 사이 배지를 또 눌러도 대화상자는 하나
    await seed(2 * 3600e3)
    srv.rel = { status: 200, json: release('v9.9.9') }
    let open; srv.wait = new Promise((res) => { open = res })
    await page.click('.topbar .upd-badge')
    await page.waitForFunction(() => { const s = document.querySelector('.status'); return s.classList.contains('working') && s.textContent === '새 버전을 확인하는 중…' }) // 진행은 상단 바에
    ok(await page.evaluate(() => { const t = document.querySelector('.toast'); return !t || t.hidden || !/중…/.test(t.textContent) }), '확인하는 동안 알림은 띄우지 않는다')
    await page.click('.topbar .upd-badge')
    srv.wait = null; open()
    await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")')
    await page.waitForTimeout(600)
    eq('두 번 눌러도 대화상자 하나 · 확인 한 번', [await page.locator('.modal').count(), srv.hits.api], [1, 3])
    ok(await page.evaluate(() => !document.querySelector('.status').classList.contains('working')), '확인이 끝나면 상단 바의 진행을 걷는다')
    await page.keyboard.press('Escape'); await page.waitForSelector('.modal', { state: 'detached' })

    // 설정 창 › 업데이트… 도 같다
    await seed(2 * 3600e3)
    await openAbout(page)
    await page.click('.st-row[data-key="version"] button:has-text("업데이트…")')
    await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")')
    eq('설정 창 › 업데이트…: 먼저 다시 묻는다', srv.hits.api, 4)
    await page.keyboard.press('Escape')
    await closeSettings(page)
    const errs = T.errs.filter((e) => !/Failed to load resource: the server responded with a status of 500/.test(e)) // 일부러 돌려준 500
    ok(!errs.length, '콘솔 오류 없음', errs)
    await T.browser.close()
  }

  // ---- 손으로 확인: 최신 · 릴리즈 없음 · 실패 ----
  {
    const T = await setup({ auto: false })
    const { page, srv } = T
    srv.rel = { status: 200, json: release('v' + CUR) }
    await checkUpdate(page)
    await page.waitForSelector('.modal h2:text-is("업데이트")')
    let m = await modalText(page)
    ok(m.includes('최신 버전을 쓰고 있습니다') && m.includes(`지금 버전 ${CUR}`) && m.includes('마지막 확인'), '최신이면 그렇게 알린다', m)
    ok((await badge(page)).hidden, '같은 버전이면 배지가 없다')
    srv.rel = { status: 404 }
    await page.click('.modal .acts button:has-text("다시 확인")')
    await page.waitForFunction(() => /아직 올라온 릴리즈가 없습니다/.test(([...document.querySelectorAll('.modal')].pop() || {}).textContent || ''))
    ok(true, '릴리즈가 없으면(404) 그렇게 알린다')
    srv.rel = { status: 403, json: { message: 'API rate limit exceeded' } }
    await page.click('.modal .acts button:has-text("다시 확인")')
    await page.waitForFunction(() => /요청 한도/.test(([...document.querySelectorAll('.modal')].pop() || {}).textContent || ''))
    ok(true, '요청 한도(403)는 까닭을 알린다')
    eq('손으로 한 확인 수', srv.hits.api, 3)
    await page.keyboard.press('Escape')

    // 받은 파일의 버전이 릴리즈와 다르거나, 태그에 offidia.html이 없으면 쓰지 않고 알린다
    srv.rel = { status: 200, json: release('v9.9.9') }
    srv.raw['v9.9.9'] = withVersion('9.9.8')
    await checkUpdate(page)
    await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")')
    await page.click('.modal .acts button.primary')
    await page.waitForSelector('.modal h2:text-is("업데이트하지 못했습니다")')
    ok((await modalText(page)).includes('버전(9.9.8)이 릴리즈(9.9.9)와 다릅니다'), '버전이 다르면 멈춘다')
    await page.click('.modal .acts button:has-text("닫기")')
    delete srv.raw['v9.9.9']
    await closeSettings(page)
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal'); await page.click('.modal .acts button.primary')
    await page.waitForSelector('.modal h2:text-is("업데이트하지 못했습니다")')
    ok((await modalText(page)).includes('offidia.html이 없습니다'), '태그에 파일이 없으면(404) 알린다')
    await page.click('.modal .acts button:has-text("닫기")')
    const errs = T.errs.filter((e) => !/Failed to load resource: the server responded with a status of 40[34]/.test(e)) // 일부러 돌려준 404 · 403을 브라우저가 적은 줄
    ok(!errs.length, '콘솔 오류 없음', errs)
    await T.browser.close()
  }

  // ---- 연결된 파일: 새 앱 + 지금 문서로 쓰고 다시 연다 ----
  {
    const T = await setup({ kind: 'full+hook', auto: false })
    const { page, srv, file } = T
    await page.exposeFunction('__diskRead', () => fs.readFileSync(file, 'utf8'))
    await page.exposeFunction('__diskWrite', (text) => { fs.writeFileSync(file, text); return true })
    const attached = await page.evaluate(async () => {
      let text = await window.__diskRead(), mod = Date.now()
      const name = decodeURIComponent(location.pathname.split('/').pop())
      const handle = { kind: 'file', name, queryPermission: async () => 'granted', requestPermission: async () => 'granted',
        getFile: async () => new File([text], name, { lastModified: mod }),
        createWritable: async () => { let buf = ''; return { write: async (s) => { buf += s }, abort: async () => {}, close: async () => { text = buf; mod += 1000; await window.__diskWrite(buf) } } } }
      return window.offidia.attachHandle(handle)
    })
    ok(attached, '가짜 파일 핸들에 연결')
    await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
    // 저장 안 된 변경이 있는 채로 업데이트해도 그 변경까지 담긴다
    await page.evaluate(() => { const d = window.offidia.doc(); d.pages.push({ id: 'p-upd', title: '업데이트 뒤에도 남을 페이지', icon: '', parent: null, blocks: [{ id: 'b-upd', type: 'p', html: '내용' }] }); window.offidia.loadDoc(d) })
    await checkUpdate(page)
    await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")')
    ok((await modalText(page)).includes('앱 부분을 새 버전으로 바꿉니다'), '연결된 파일이면 그 파일을 바꾼다고 안내')
    eq('연결된 파일: 단추 순서 · 파란 단추는 적용', await page.$$eval('.modal .acts button', (bs) => bs.map((b) => b.textContent.trim() + (b.classList.contains('primary') ? ' (primary)' : ''))),
      ['취소', '새 버전 사본 다운로드', '적용 (primary)'])
    await Promise.all([page.waitForEvent('load'), page.click('.modal .acts button.primary:has-text("적용")')])
    await page.waitForFunction(() => !!window.offidia)
    eq('다시 열린 앱의 버전', await page.evaluate(() => window.offidia.version), '9.9.9')
    ok(await page.evaluate(() => window.offidia.doc().pages.some((p) => p.id === 'p-upd' && p.title === '업데이트 뒤에도 남을 페이지')), '문서(저장 전이던 변경 포함)가 그대로')
    ok((await badge(page)).hidden, '새 버전에서는 배지가 없다')
    const disk = fs.readFileSync(file, 'utf8')
    ok(disk.includes("\nconst APP_VERSION = '9.9.9'") && docBlock(disk) === await page.evaluate(() => window.offidia.docText()), '디스크의 파일 = 새 앱 + 지금 문서')
    eq('raw 요청 한 번', srv.hits.raw, 1)
    ok(!T.errs.length, '콘솔 오류 없음', T.errs)
    await T.browser.close()
  }

  // ---- 파일에 바로 쓸 수 없지만 파일 선택 창이 있을 때(새 문서): [취소] [새 버전 사본 다운로드] [적용] → 덮어쓸 파일을 골라 바로 바꾼다 ----
  {
    const T = await setup({ kind: 'full+hook', auto: false, picker: true })
    const { page, srv } = T
    const target = H.tmp('apply', 'other.html'); fs.mkdirSync(require('path').dirname(target), { recursive: true }); fs.writeFileSync(target, START)
    await page.exposeFunction('__tRead', () => fs.readFileSync(target, 'utf8'))
    await page.exposeFunction('__tWrite', (text) => { fs.writeFileSync(target, text); return true })
    await page.evaluate(() => { // 파일 선택 창 대신: 고른 파일은 늘 target
      let text = '', mod = Date.now()
      const handle = { kind: 'file', name: 'other.html', queryPermission: async () => 'granted', requestPermission: async () => 'granted',
        getFile: async () => new File([text], 'other.html', { lastModified: mod }),
        createWritable: async () => { let buf = ''; return { write: async (s) => { buf += typeof s === 'string' ? s : await s.text() }, abort: async () => {}, close: async () => { text = buf; mod += 1000; await window.__tWrite(buf) } } } }
      window.showOpenFilePicker = async () => { text = await window.__tRead(); return [handle] }
    })
    await page.evaluate(() => window.__ev('void startNewDocument()'))
    await page.click('.modal .acts button.primary:has-text("빈 문서에서 시작")')
    await page.waitForSelector('.modal', { state: 'detached' })
    await checkUpdate(page)
    await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")')
    const acts = () => page.$$eval('.modal .acts button', (bs) => bs.map((b) => b.textContent.trim() + (b.classList.contains('primary') ? ' (primary)' : '')))
    eq('단추 순서 · 파란 단추는 적용', await acts(), ['취소', '새 버전 사본 다운로드', '적용 (primary)'])
    ok((await modalText(page)).includes('“적용”은 고른 offidia 파일을 바로 새 버전으로 바꿉니다'), '적용 안내')
    // 새 버전 파일 직접 고르기 … 도 같은 순서
    const newer = H.tmp('new2', 'offidia.html'); fs.mkdirSync(require('path').dirname(newer), { recursive: true }); fs.writeFileSync(newer, withVersion('9.9.9'))
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.modal .upd-alt .sc-link')])
    await fc.setFiles(newer)
    await page.waitForSelector('.modal h2:text-is("고른 파일로 업데이트")')
    eq('고른 파일로: 단추 순서', await acts(), ['취소', '새 버전 사본 다운로드', '적용 (primary)'])
    await page.click('.modal .acts button:has-text("취소")')
    await closeSettings(page)
    // 적용: 고른 파일에 다른 문서가 들어 있으면 묻고, 덮어쓰면 새 앱 + 지금 문서로 쓴다
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")')
    await page.click('.modal .acts button.primary:has-text("적용")')
    await page.waitForSelector('.modal h2:text-is("다른 문서가 들어 있는 파일입니다")')
    await page.click('.modal .sc-side[data-side="screen"] .sc-choose')
    await page.waitForSelector('.modal h2:text-is("새 버전으로 바꿨습니다")')
    const disk = fs.readFileSync(target, 'utf8')
    ok(disk.includes("\nconst APP_VERSION = '9.9.9'") && docBlock(disk) === await page.evaluate(() => window.offidia.docText()), '고른 파일 = 새 앱 + 지금 문서')
    eq('새 문서는 고른 파일에 이어진다', await page.evaluate(() => window.__ev('F.handle && F.handle.name')), 'other.html')
    eq('raw 요청 한 번', srv.hits.raw, 1)
    await page.click('.modal .acts button.primary')
    ok(!T.errs.length, '콘솔 오류 없음', T.errs)
    await T.browser.close()
  }

  // ---- 클라우드에 연결된 채 연 이 파일: [적용] → 선택 창에서 이 파일을 고르면 그 자리에서 새 버전으로 바꾸고 다시 연다 ----
  {
    const T = await setup({ kind: 'full+hook', auto: false, picker: true })
    const { page, srv, file } = T
    await page.exposeFunction('__tRead', () => fs.readFileSync(file, 'utf8'))
    await page.exposeFunction('__tWrite', (text) => { fs.writeFileSync(file, text); return true })
    const cloud = []
    await page.exposeFunction('__tCloud', (data, rev) => { cloud.push({ data, rev }) })
    await page.evaluate(() => {
      const name = decodeURIComponent(location.pathname.split('/').pop())
      let text = '', mod = Date.now()
      const handle = { kind: 'file', name, queryPermission: async () => 'granted', requestPermission: async () => 'granted',
        getFile: async () => new File([text], name, { lastModified: mod }),
        createWritable: async () => { let buf = ''; return { write: async (s) => { buf += typeof s === 'string' ? s : await s.text() }, abort: async () => {}, close: async () => { text = buf; mod += 1000; await window.__tWrite(buf) } } } }
      window.showOpenFilePicker = async () => { window.__picked = (window.__picked || 0) + 1; text = await window.__tRead(); return [handle] }
      // 저장 대상은 클라우드(가짜): 업데이트는 그 연결을 건드리지 않고, 클라우드 파일의 앱도 함께 바꾼다
      window.__cloudSave = (data, stamp) => window.__tCloud(data, stamp.r)
      window.__ev("F.handle = { kind: 'file', cloud: 'dropbox', name: '클라우드.html', save: async (d, st) => { await window.__cloudSave(d, st); return { rev: 'r2', size: 1 } } }; F.stamp = F.seen = { r: 'r1', s: 1 }")
    })
    const before = await page.evaluate(() => window.offidia.docText())
    await checkUpdate(page)
    await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")')
    ok((await modalText(page)).includes('“적용”을 누르고 지금 열려 있는 이 파일을 고르면 그 자리에서 새 버전으로 바꿉니다'), '클라우드: 이 파일을 고르라고 안내')
    await Promise.all([page.waitForEvent('load'), page.click('.modal .acts button.primary:has-text("적용")')])
    await page.waitForFunction(() => !!window.offidia)
    eq('다시 열린 앱의 버전', await page.evaluate(() => window.offidia.version), '9.9.9')
    eq('문서는 그대로', await page.evaluate(() => window.offidia.docText()), before)
    const disk = fs.readFileSync(file, 'utf8')
    ok(disk.includes("\nconst APP_VERSION = '9.9.9'") && docBlock(disk) === before, '이 파일 = 새 앱 + 지금 문서')
    eq('클라우드에도 한 번, 마지막으로 본 버전일 때만 쓴다', cloud.map((c) => c.rev), ['r1'])
    ok(cloud[0].data.includes("\nconst APP_VERSION = '9.9.9'") && docBlock(cloud[0].data) === before, '클라우드 파일 = 새 앱 + 지금 문서')
    eq('raw 요청 한 번', srv.hits.raw, 1)
    ok(!T.errs.length, '콘솔 오류 없음', T.errs)
    await T.browser.close()
  }

  // ---- Android 앱: 편집기가 APK 안에 있어 HTML 을 바꾸는 길(적용 · 사본 다운로드 · 직접 고르기)은 없고, 새 앱을 설치한다 ----
  // window.offidiaMobile.update(mobile/viewer.js → OffidiaUpdate.java)를 흉내 낸다. auto: false 라 Play 확인은 손으로만 한다
  const fakeApp = (source) => (page) => page.evaluate((src) => {
    window.__fake = { source: src, checks: 0, result: { available: false, inProgress: false, versionCode: 0 }, starts: 0, startResult: 'ok', opened: [] }
    window.open = (u) => { window.__fake.opened.push(u); return null } // 앱 밖 주소: Capacitor 가 브라우저로 연다
    return window.__ev(`updAppInit({ source: async () => window.__fake.source,
      check: async () => { window.__fake.checks++; return window.__fake.result }, start: async () => { window.__fake.starts++; return window.__fake.startResult } })`)
  }, source)
  const acts = (page) => page.locator('.modal').last().locator('.acts button').allInnerTexts()
  const [MA, MI, PA] = CUR.split('.').map((n) => parseInt(n, 10))

  // 'apk'(GitHub 릴리즈의 APK · 개발 빌드): GitHub 확인은 같고, [APK 내려받기]가 릴리즈의 offidia.apk 를 브라우저로 연다
  {
    const T = await setup({ kind: 'full+hook', auto: false })
    const { page, srv } = T
    const APK = 'https://github.com/cr545l/offidia/releases/download/v9.9.9/offidia.apk'
    srv.rel = { status: 200, json: { ...release('v9.9.9'), assets: [{ name: 'offidia.html', browser_download_url: 'https://github.com/cr545l/offidia/releases/download/v9.9.9/offidia.html' }, { name: 'offidia.apk', browser_download_url: APK }] } }
    await fakeApp('apk')(page)
    await checkUpdate(page)
    await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")')
    let m = await modalText(page)
    ok(m.includes(`지금 버전 ${CUR} → 새 버전 9.9.9`) && m.includes('버그 수정') && m.includes('새 버전 APK를 내려받습니다'), 'APK: 버전 · 노트 · APK 안내', m)
    eq('APK: 단추는 [취소] [APK 내려받기]', await acts(page), ['취소', 'APK 내려받기'])
    eq('APK: HTML 파일 직접 고르기 링크는 없다', await page.locator('.modal .upd-alt').count(), 0)
    eq('확인 결과에 APK 주소를 남긴다', (await page.evaluate(() => JSON.parse(localStorage.getItem('offidia:update:cr545l/offidia')))).apk, APK)
    await page.click('.modal .acts button.primary:has-text("APK 내려받기")')
    await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")', { state: 'detached' })
    eq('[APK 내려받기] → 릴리즈의 offidia.apk 를 연다', await page.evaluate(() => window.__fake.opened), [APK])
    eq('APK 앱은 Play 에 묻지 않는다', await page.evaluate(() => window.__fake.checks), 0)
    ok(!(await badge(page)).hidden, 'APK 앱: GitHub 의 새 버전으로 배지')
    await closeSettings(page)

    // 배지로 열 때 GitHub 확인이 오래됐으면 데스크톱처럼 먼저 다시 묻는다
    const hits = srv.hits.api
    await page.evaluate(() => window.__ev('UPD.info.at -= 2 * 3600e3'))
    await page.click('.topbar .upd-badge')
    await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")')
    eq('APK: 오래된 확인이면 배지를 누를 때 GitHub 에 다시 묻는다', srv.hits.api, hits + 1)
    await page.keyboard.press('Escape'); await page.waitForSelector('.modal', { state: 'detached' })

    // APK 가 없는 릴리즈(예전 릴리즈 · --no-apk): 릴리즈 페이지로
    srv.rel = { status: 200, json: release('v9.9.9') }
    await page.evaluate(() => window.__ev('void updManualCheck()')) // 새 버전을 아는 동안 설정 창의 단추는 "업데이트…"다
    await page.waitForSelector('.modal h2:text-is("새 버전 9.9.9")')
    ok((await modalText(page)).includes('이 릴리즈에는 Android 앱(APK)이 없습니다'), 'APK 가 없는 릴리즈는 그렇다고 알린다')
    eq('단추는 [취소] [릴리즈 페이지 열기]', await acts(page), ['취소', '릴리즈 페이지 열기'])
    await page.click('.modal .acts button.primary')
    eq('[릴리즈 페이지 열기] → 그 릴리즈 페이지', (await page.evaluate(() => window.__fake.opened)).pop(), 'https://github.com/cr545l/offidia/releases/tag/v9.9.9')
    ok(!T.errs.length, '콘솔 오류 없음', T.errs)
    await T.browser.close()
  }

  // 'play'(Google Play 에서 설치): 배지 · 대화상자는 Play 의 답을 따르고, [업데이트]가 Play 의 앱 내 업데이트를 시작한다
  {
    const T = await setup({ kind: 'full+hook', auto: false })
    const { page, srv } = T
    const next = `${MA}.${MI}.${PA + 5}`
    srv.rel = { status: 200, json: { ...release('v' + next, '- Play 에도 올린 버전'), assets: [{ name: 'offidia.apk', browser_download_url: 'https://github.com/cr545l/offidia/releases/download/v' + next + '/offidia.apk' }] } }
    await fakeApp('play')(page)
    // GitHub 에는 새 버전이 있지만 Play 에는 아직 없다
    await checkUpdate(page)
    await page.waitForSelector('.modal h2:text-is("업데이트")')
    let m = await modalText(page)
    ok(m.includes('최신 버전을 쓰고 있습니다') && m.includes(`GitHub에는 ${next}이 올라왔지만 Google Play에는 아직 없습니다`), 'Play: GitHub 에만 있는 버전은 받을 수 없다고 알린다', m)
    eq('Play: 새 버전이 없을 때 단추', await acts(page), ['다시 확인', '닫기'])
    eq('Play 에 한 번 물었다', await page.evaluate(() => window.__fake.checks), 1)
    ok((await badge(page)).hidden, 'Play 에 없으면 GitHub 에 있어도 배지는 숨는다')
    await page.click('.modal .acts button.primary')
    ok((await page.locator('.st-row[data-key="auto"]').innerText()).includes('Google Play와 GitHub에서 새 버전을 확인합니다'), '설정 창: Play 앱의 자동 확인 설명')

    // Play 에 올라왔다(versionCode = 리비전 수): GitHub 의 같은 버전 노트를 쓴다
    await page.evaluate((c) => { window.__fake.result = { available: true, inProgress: false, versionCode: c } }, PA + 5)
    await checkUpdate(page)
    await page.waitForSelector(`.modal h2:text-is("새 버전 ${next}")`)
    m = await modalText(page)
    ok(m.includes(`지금 버전 ${CUR} → 새 버전 ${next}`) && m.includes('Play 에도 올린 버전') && m.includes('Google Play에서 새 버전을 받아 앱을 바꿉니다'), 'Play: 버전 · GitHub 노트 · Play 안내', m)
    eq('Play: 단추는 [취소] [업데이트](APK 는 없다)', await acts(page), ['취소', '업데이트'])
    ok(!m.includes('APK'), 'Play 앱에는 APK 를 권하지 않는다')
    await page.click('.modal .acts button.primary:has-text("업데이트")')
    await page.waitForFunction(() => window.__fake.starts === 1)
    ok(true, '[업데이트] → Play 의 앱 내 업데이트를 시작한다')
    eq('Play 앱은 브라우저로 아무것도 열지 않는다', await page.evaluate(() => window.__fake.opened), [])
    await closeSettings(page)
    ok((await badge(page)).text.includes(next), 'Play 에 새 버전이 있으면 배지', await badge(page))

    // GitHub 에서 아직 모르는 versionCode: 버전 번호만 맞추고 노트 없이. 시작하지 못하면 알린다
    await page.evaluate((c) => { window.__fake.result = { available: true, inProgress: false, versionCode: c }; window.__fake.startResult = 'failed' }, PA + 7)
    await page.evaluate(() => window.__ev('updPlayCheck()'))
    const later = `${MA}.${MI}.${PA + 7}`
    await page.click('.topbar .upd-badge')
    await page.waitForSelector(`.modal h2:text-is("새 버전 ${later}")`)
    eq('모르는 버전에는 노트가 없다', await page.locator('.modal .upd-notes').count(), 0)
    await page.click('.modal .acts button.primary')
    await page.waitForFunction(() => /Google Play에서 다시 시도하세요/.test((document.querySelector('.toast') || {}).textContent || ''))
    ok(true, 'Play 업데이트가 실패하면 알린다')

    // 배지로 열 때 Play 확인이 오래됐으면 먼저 다시 묻는다
    const checks = await page.evaluate((c) => { window.__fake.result = { available: true, inProgress: false, versionCode: c }; window.__ev('UPD.play.at -= 2 * 3600e3'); return window.__fake.checks }, PA + 8)
    await page.click('.topbar .upd-badge')
    await page.waitForSelector(`.modal h2:text-is("새 버전 ${MA}.${MI}.${PA + 8}")`)
    eq('Play: 오래된 확인이면 배지를 누를 때 Play 에 다시 묻는다', await page.evaluate(() => window.__fake.checks), checks + 1)
    await page.keyboard.press('Escape'); await page.waitForSelector('.modal', { state: 'detached' })

    // Play 에 묻지 못하면 그 까닭을 보인다
    await page.evaluate(() => { window.__fake.result = null; window.__ev('UPD.play = null; UPD.app.check = async () => { throw new Error("Install Error(-10)") }') })
    await checkUpdate(page)
    await page.waitForSelector('.modal h2:text-is("업데이트")')
    ok((await modalText(page)).includes('Google Play에 묻지 못했습니다: Install Error(-10)'), 'Play 확인 실패를 보인다', await modalText(page))
    await page.keyboard.press('Escape')
    await closeSettings(page)
    ok(!T.errs.length, '콘솔 오류 없음', T.errs)
    await T.browser.close()
  }

  // ---- 영어 화면 ----
  {
    const T = await setup({ auto: true })
    await T.page.evaluate(() => localStorage.setItem('offidia:lang', '"en"'))
    await T.page.reload(); await T.page.waitForFunction(() => !!window.offidia)
    await T.page.waitForSelector('.topbar .upd-badge:not([hidden])', { timeout: 9000 })
    eq('영어: 배지 글', (await badge(T.page)).text, 'New version 9.9.9')
    await T.browser.close()
  }

  await H.closeAll()
})()
