// Dropdowns that focus a text field must stay open and inside the visual viewport
// when the on-screen keyboard shrinks the visible area (resize / visualViewport).
const H = require('./lib/harness'), { ok } = H

;(async () => {
  const { browser, page, errs } = await H.open({ hash: '#p/p-help-tasks', edit: true, viewport: { width: 390, height: 844 } })
  const sleep = (ms) => page.waitForTimeout(ms)
  const hideSide = () => page.evaluate(() => document.body.classList.add('side-hidden'))
  await hideSide()
  await sleep(200)

  const state = (sel) => page.evaluate((s) => {
    const el = document.querySelector(s)
    const vv = window.visualViewport
    const top = vv ? vv.offsetTop : 0
    const left = vv ? vv.offsetLeft : 0
    const bottom = top + (vv ? vv.height : innerHeight)
    const right = left + (vv ? vv.width : innerWidth)
    const r = el && el.getBoundingClientRect()
    const active = document.activeElement
    return {
      open: !!el,
      focused: !!(active && el && (el.contains(active) || active.classList.contains('menu-filter'))),
      field: active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') ? (active.className || active.tagName) : (active && active.className) || '',
      top: r ? r.top : null, bottom: r ? r.bottom : null, left: r ? r.left : null, right: r ? r.right : null,
      visTop: top, visBottom: bottom, visLeft: left, visRight: right,
      inView: !!(r && r.top >= top - 1 && r.bottom <= bottom + 1 && r.left >= left - 1 && r.right <= right + 1),
      height: r ? r.height : 0,
    }
  }, sel)

  const closeAll = async () => {
    for (let i = 0; i < 5; i++) { await page.keyboard.press('Escape'); await sleep(40) }
    await hideSide()
    await sleep(80)
  }

  const shrinkKeyboard = async (height) => {
    await page.setViewportSize({ width: 390, height })
    await page.evaluate(() => {
      window.dispatchEvent(new Event('resize'))
      if (window.visualViewport) {
        visualViewport.dispatchEvent(new Event('resize'))
        visualViewport.dispatchEvent(new Event('scroll'))
      }
    })
    await sleep(80)
  }

  const restore = async () => {
    await page.setViewportSize({ width: 390, height: 844 })
    await sleep(80)
  }

  const keepOpen = async (name, sel, open, fieldSel) => {
    await restore()
    await closeAll()
    await open()
    await sleep(120)
    const before = await state(sel)
    ok(before.open, `${name}: opens`, before)
    const field = await page.evaluate(({ s, f }) => {
      const input = (f && document.querySelector(f)) || (() => {
        const root = document.querySelector(s)
        return root && (root.matches('input, textarea') ? root : root.querySelector('input:not([type=checkbox]):not([type=radio]), textarea'))
      })()
      if (input) { input.focus(); return true }
      return false
    }, { s: sel, f: fieldSel || null })
    ok(field || before.focused, `${name}: has a focused text field`, { field, before })
    await shrinkKeyboard(420)
    const after = await state(sel)
    ok(after.open, `${name}: stays open when the keyboard shrinks the viewport`, after)
    ok(after.focused, `${name}: text field stays focused`, after)
    ok(after.inView, `${name}: stays inside the visible viewport`, after)
    ok(after.height > 24, `${name}: remains usable (not collapsed)`, after)
  }

  await keepOpen('emoji picker', '.menu.epick', async () => {
    await page.click('.page-icon')
    await page.waitForSelector('.menu.epick input')
  })

  await keepOpen('view settings property search', '.dbpop', async () => {
    await page.click('.db-more')
    await page.click('.dbpop [data-setting="visibility"]')
    await page.waitForSelector('.dbpop .lay-q')
  })

  await keepOpen('database filter', '.dbpop', async () => {
    await page.click('.db-filter')
    await page.waitForSelector('.dbpop')
    const has = await page.$('.dbpop input, .dbpop textarea, .dbpop select')
    if (!has) {
      const add = await page.$('.dbpop .pb, .dbpop button')
      if (add) await add.click()
    }
    await sleep(80)
  })

  await keepOpen('date popover field', '.dbpop', async () => {
    await page.click('.db-tr[data-row="p-help-r1"] .db-td[data-prop="c-help-date"]')
    await page.waitForSelector('.dbpop .dq')
  })

  await keepOpen('inline math editor', '.texpop', async () => {
    await page.evaluate(() => { location.hash = '#p/p-demo' })
    await sleep(250)
    await page.click('.imath')
    await page.waitForSelector('.texpop textarea')
  })

  await keepOpen('block command filter', '.menu', async () => {
    await page.evaluate(() => { location.hash = '#p/p-demo' })
    await sleep(200)
    await page.click('.blk[data-type="p"]')
    await page.keyboard.press('Control+/')
    await page.waitForSelector('.menu-filter')
  }, '.menu-filter')

  // visualViewport-only shrink (iOS-style: layout viewport stays tall)
  await restore()
  await closeAll()
  await page.evaluate(() => { location.hash = '#p/p-help-tasks' })
  await sleep(250)
  await page.click('.page-icon')
  await page.waitForSelector('.menu.epick input')
  await page.focus('.menu.epick input')
  const mocked = await page.evaluate(() => {
    const vv = window.visualViewport
    if (!vv) return { ok: false, reason: 'no visualViewport' }
    const proto = Object.getPrototypeOf(vv)
    const orig = { height: vv.height, width: vv.width, offsetTop: vv.offsetTop, offsetLeft: vv.offsetLeft }
    try {
      Object.defineProperty(vv, 'height', { configurable: true, get: () => 400 })
      Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => 40 })
    } catch (e) {
      return { ok: false, reason: String(e), proto: !!proto }
    }
    vv.dispatchEvent(new Event('resize'))
    vv.dispatchEvent(new Event('scroll'))
    window.dispatchEvent(new Event('resize'))
    return { ok: true, orig, height: vv.height, offsetTop: vv.offsetTop }
  })
  await sleep(80)
  if (mocked.ok) {
    const after = await state('.menu.epick')
    ok(after.open && after.focused, 'emoji picker: stays open on visualViewport-only shrink', after)
    ok(after.inView, 'emoji picker: clamped to mocked visualViewport (offsetTop + height)', after)
  } else {
    ok(true, 'emoji picker: visualViewport mock skipped (' + mocked.reason + ')')
  }

  // Menus without a focused text field still close on a real window resize (desktop layout change).
  await restore()
  await closeAll()
  await page.click('button[title="더 보기"], button[title="More"]')
  await sleep(80)
  const moreOpen = await page.evaluate(() => !!document.querySelector('body > .menu'))
  await page.setViewportSize({ width: 400, height: 800 })
  await sleep(80)
  const moreClosed = await page.evaluate(() => !document.querySelector('body > .menu'))
  ok(moreOpen && moreClosed, 'plain menu without a text field still closes on window resize', { moreOpen, moreClosed })

  ok(!errs.length, 'no page errors', errs)

  // ---- 자리: 앱 함수를 직접 부를 수 있는 사본으로, 움직임을 켠 채 본다(축소된 등장 장면의 크기로 자리를 잡으면 어긋난다) ----
  const file = H.copy('place.html', 'full+hook')
  const start = async (hash, opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, reducedMotion: 'no-preference', ...opts })
    await ctx.addInitScript(H.noPicker)
    const p = await ctx.newPage(); p.setDefaultTimeout(8000)
    const pe = H.watchErrors(p)
    await p.goto(H.url(file) + hash)
    await p.waitForFunction(() => !!window.offidia)
    await p.evaluate((narrow) => { window.offidia.setMode('edit'); if (narrow) document.body.classList.add('side-hidden') }, (opts.viewport || {}).width < 600)
    await p.waitForTimeout(500)
    return { p, end: async (name) => { ok(!pe.length, name + ': no page errors', pe); await ctx.close() } }
  }
  const box = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } }, sel)
  const near = (a, b, d = 2) => Math.abs(a - b) <= d
  const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }

  { // 데스크톱: 움직임이 켜져 있어도 창이 제자리에
    const { p, end } = await start('#p/p-help-tasks')
    await p.click('.db-filter'); await p.waitForTimeout(700)
    const f = await box(p, '.dbpop')
    ok(f && f.right <= 1300 - 7, 'desktop, motion on: the filter popover stays inside the window', f)
    await p.evaluate(() => __ev('closePop()'))
    await p.click('button[title="더 보기"]'); await p.waitForTimeout(700)
    const m = await box(p, 'body > .menu')
    ok(m && near(m.right, 1300 - 8), 'desktop, motion on: the more menu sits 8px from the edge', m)
    await end('desktop placement')
  }
  { // 데스크톱: 서식 도구는 고른 글을 따라가고, 스크롤하면 창은 닫힌다
    const { p, end } = await start('#p/p-demo')
    await p.evaluate(() => {
      const e = [...document.querySelectorAll('.blk[data-type=p] [data-edit]')].find((x) => x.textContent.length > 20 && x.getBoundingClientRect().top > 250)
      e.focus(); getSelection().selectAllChildren(e); window.__sel = e
    })
    await p.waitForSelector('.fmtbar'); await p.waitForTimeout(500)
    await p.evaluate(() => { __ev('ui.scroller').scrollTop += 700 }); await p.waitForTimeout(200)
    const bar = await box(p, '.fmtbar'), top = await p.evaluate(() => __sel.getBoundingClientRect().top)
    ok(top < 0 && (!bar || bar.bottom < 0), 'format toolbar leaves the screen with its selection', { bar, top })
    await p.evaluate(() => { getSelection().removeAllRanges(); __ev('ui.scroller').scrollTop = 0 }); await p.waitForTimeout(200)
    await p.click('.page-icon'); await p.waitForSelector('.menu.epick input'); await p.focus('.menu.epick input')
    await p.evaluate(() => { __ev('ui.scroller').scrollTop += 300 }); await p.waitForTimeout(200)
    ok(!(await p.$('body > .menu.epick')), 'desktop: scrolling the page closes the emoji picker')
    await end('desktop scroll')
  }
  { // 휴대폰: 값을 바꿔 화면이 다시 그려진 뒤 키보드가 떠도 창이 왼쪽 위로 튀지 않는다
    const { p, end } = await start('#p/p-help-tasks', phone)
    await p.click('.db-tr[data-row="p-help-r1"] .db-td[data-prop="c-help-date"]'); await p.waitForSelector('.dbpop .dq'); await p.waitForTimeout(600)
    const before = await box(p, '.dbpop')
    await p.evaluate(() => __ev('popCommit(() => { curPage().title += "x" })'))
    const gone = await p.evaluate(() => __ev('pop.anchor.isConnected') === false)
    await p.focus('.dbpop input'); await p.setViewportSize({ width: 390, height: 640 }); await p.waitForTimeout(300)
    const after = await box(p, '.dbpop')
    ok(gone && after && near(after.left, before.left) && near(after.top, before.top), 'popover keeps its place when a re-render replaced its anchor', { gone, before, after })
    await end('replaced anchor')
  }
  { // 휴대폰: 스크롤하면 아이콘 고르기가 아이콘을 따라가고, 다시 누르면 닫힌다
    const { p, end } = await start('#p/p-demo', phone)
    await p.click('.page-icon'); await p.waitForSelector('.menu.epick input'); await p.focus('.menu.epick input'); await p.waitForTimeout(600)
    const gap = async () => (await box(p, '.menu.epick')).top - (await box(p, '.page-icon')).bottom
    const g0 = await gap(), t0 = (await box(p, '.page-icon')).top
    await p.evaluate(() => { __ev('ui.scroller').scrollTop += 40 }); await p.waitForTimeout(200)
    const open = !!(await p.$('body > .menu.epick')), g1 = open ? await gap() : null, t1 = (await box(p, '.page-icon')).top
    ok(open && t1 < t0 - 20 && near(g0, g1), 'touch: the emoji picker follows its icon on scroll', { g0, g1, t0, t1 })
    await p.click('.page-icon'); await p.waitForTimeout(200)
    ok(!(await p.$('body > .menu.epick')), 'touch: pressing the opener after a reposition only closes the picker')
    await end('touch scroll')
  }
  { // 휴대폰: 링크 편집 창도 키보드 위로
    const { p, end } = await start('#p/p-demo', phone)
    await p.evaluate(() => {
      const e = [...document.querySelectorAll('.blk[data-type=p] [data-edit]')].find((x) => x.textContent.length > 10)
      const a = document.createElement('a'); a.href = 'https://example.com'; a.textContent = 'LINK'; e.append(a); window.__a = a
      a.scrollIntoView({ block: 'end' })
    })
    await p.waitForTimeout(300)
    await p.evaluate(() => __ev('openLinkEdit(window.__a)')); await p.waitForSelector('.lnk-edit')
    await p.setViewportSize({ width: 390, height: 420 }); await p.waitForTimeout(300)
    const b = await box(p, '.lnk-edit')
    ok(b && b.top >= 7 && b.bottom <= 420 - 7, 'link editor moves above the keyboard', b)
    await end('link editor')
  }
  await browser.close()
  process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.log('FAIL exception: ' + (e && e.stack || e)); process.exit(1) })
