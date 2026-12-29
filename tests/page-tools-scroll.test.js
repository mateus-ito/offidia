// 제목 위 단추 줄 · 데이터베이스 도구 줄 · 엿보기 막대: 단추가 많아도 그 줄만 가로로 밀리고 페이지는 가로로 밀리지 않는다.
const H = require('./lib/harness'), { ok } = H
;(async () => {
  const { browser, page, errs } = await H.open({ edit: true, viewport: { width: 390, height: 844 } })
  await page.evaluate(() => document.body.classList.add('side-hidden'))
  const go = async (id) => { await page.evaluate((i) => { location.hash = '#p/' + i }, id); await page.waitForTimeout(200) }
  const metrics = () => page.evaluate(() => {
    const sc = document.querySelector('.scroller')
    const tools = document.querySelector('.page .page-tools')
    const bar = document.querySelector('.page .db-bar')
    const dbTools = document.querySelector('.page .db-tools')
    const peekBar = document.querySelector('.peek-bar')
    const peekSc = document.querySelector('.peek .scroller')
    const peekTools = document.querySelector('.peek .page-tools')
    const box = (el) => el && { over: el.scrollWidth - el.clientWidth, ox: getComputedStyle(el).overflowX, cw: el.clientWidth }
    return {
      docOver: document.documentElement.scrollWidth - innerWidth,
      scrollerOver: sc ? sc.scrollWidth - sc.clientWidth : 0,
      tools: box(tools),
      bar: box(bar),
      dbTools: box(dbTools),
      peekBar: box(peekBar),
      peekScrollerOver: peekSc ? peekSc.scrollWidth - peekSc.clientWidth : null,
      peekTools: box(peekTools),
    }
  })

  await go('p-help-page')
  await page.hover('.page-title')
  let m = await metrics()
  ok(m.tools && m.tools.ox === 'auto', 'page: tools bar can scroll horizontally', m.tools)
  ok(m.tools && m.tools.over > 8, 'page: tools bar overflows on a narrow screen', m.tools)
  ok(m.scrollerOver <= 1 && m.docOver <= 1, 'page: document and scroller do not scroll horizontally', m)

  await go('p-dm-tasks')
  await page.hover('.page-title')
  await page.click('.db-sbox')
  await page.waitForTimeout(200)
  m = await metrics()
  ok(m.tools && m.tools.ox === 'auto' && m.tools.over > 8, 'database: page tools bar scrolls on a narrow screen', m.tools)
  ok(m.dbTools && m.dbTools.ox === 'auto', 'database: tool buttons can scroll horizontally', m.dbTools)
  ok(m.bar && m.bar.over <= 1, 'database: view bar stays within the page', m.bar)
  ok(m.scrollerOver <= 1 && m.docOver <= 1, 'database: document and scroller do not scroll horizontally', m)

  await go('p-dm-t2')
  await page.hover('.page-title')
  m = await metrics()
  ok(m.tools && m.tools.ox === 'auto' && m.tools.over > 8, 'database item: tools bar scrolls on a narrow screen', m.tools)
  ok(m.scrollerOver <= 1 && m.docOver <= 1, 'database item: document and scroller do not scroll horizontally', m)

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.evaluate(() => document.body.classList.remove('side-hidden'))
  await go('p-dm-tasks')
  await page.evaluate(() => document.querySelector('.db-open')?.click())
  await page.waitForSelector('.peek')
  await page.evaluate(() => { const el = document.querySelector('.peek'); if (el) el.style.setProperty('--peek-w', '360px') })
  await page.waitForTimeout(150)
  await page.hover('.peek .page-title')
  m = await metrics()
  ok(m.peekTools && m.peekTools.ox === 'auto' && m.peekTools.over > 8, 'peek: item tools bar scrolls when the pane is narrow', m.peekTools)
  ok(m.peekBar && m.peekBar.ox === 'auto', 'peek: top action bar can scroll horizontally', m.peekBar)
  const peekHead = await page.evaluate(() => {
    const head = document.querySelector('.peek .page-head')
    const tools = document.querySelector('.peek .page-tools')
    const bar = document.querySelector('.peek-bar')
    const box = document.querySelector('.peek-box')
    return {
      headOver: head ? head.scrollWidth - head.clientWidth : null,
      toolsFit: tools && box ? tools.getBoundingClientRect().width <= box.clientWidth + 1 : false,
      barFit: bar && box ? bar.getBoundingClientRect().width <= box.clientWidth + 1 : false,
    }
  })
  ok(peekHead.headOver <= 1 && peekHead.toolsFit && peekHead.barFit, 'peek: action bars stay inside the pane', peekHead)
  ok(m.docOver <= 1, 'peek: document does not scroll horizontally', m)
  const scrolled = await page.evaluate(() => {
    const tools = document.querySelector('.peek .page-tools')
    tools.scrollLeft = 80
    return tools.scrollLeft
  })
  ok(scrolled > 0, 'peek: tools bar accepts horizontal scroll', scrolled)

  // 가로로 미는 줄은 넘치는 것을 자르므로 단추의 포커스 테두리가 줄 안에 다 들어가야 한다(맨 앞 · 맨 뒤 단추가 잘리기 쉽다)
  const focusCut = (sel) => page.evaluate((q) => {
    // 줄 밖에 떠 있는(absolute) 단추는 이 줄이 자르지 않는다
    const bar = document.querySelector(q), cut = [], list = [...bar.querySelectorAll('button:not(:disabled),a')].filter((b) => getComputedStyle(b).position !== 'absolute')
    for (const b of list) {
      b.focus({ focusVisible: true }); b.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const s = getComputedStyle(b), out = parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset)
      const o = bar.getBoundingClientRect(), r = b.getBoundingClientRect()
      const room = Math.min(r.left - o.left, o.right - r.right, r.top - o.top, o.bottom - r.bottom)
      if (s.outlineStyle === 'none' || out > room + 0.1) cut.push([b.className || b.textContent, s.outlineStyle, out, room])
    }
    document.activeElement.blur()
    return { n: list.length, cut }
  }, sel)
  for (const sel of ['.peek-host .db-tools', '.peek .page-tools', '.peek-bar']) {
    const f = await focusCut(sel)
    ok(f.n > 0 && !f.cut.length, 'focus ring is not cut off: ' + sel, f)
  }

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.evaluate(() => { const el = document.querySelector('.peek'); if (el) el.style.removeProperty('--peek-w') })
  await go('p-help-page')
  m = await metrics()
  ok(m.tools && m.tools.over <= 1, 'desktop page: tools bar still fits on one line', m.tools)
  ok(m.scrollerOver <= 1 && m.docOver <= 1, 'desktop page: no horizontal page scroll', m)

  ok(!errs.length, 'no console errors', errs.slice(0, 8))
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
