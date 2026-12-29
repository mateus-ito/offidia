// 주 시작 요일(이슈 #31). 노션 실측(2026-12-19)대로 둘로 나뉜다:
//  - 사람(이 브라우저)의 설정 — 설정 창 › 일반 › 주 시작 요일(자동 · 일요일 · 월요일): 캘린더 보기 · 날짜 고르기 · 날짜 멘션의 달력,
//    타임라인의 주 눈금. 자동은 날짜 형식 지역의 주 정보(ko-KR 일요일, en-GB 월요일).
//  - 보기의 설정 — 주로 묶은 그룹 · 차트 X축의 "한 주를 시작할 요일"(groupCfg.weekStart · chart.weekStart). 사람 설정을 바꿔도 그대로이고,
//    새로 "주"를 고를 때만 사람 설정을 기본값으로 적는다.
const H = require('./lib/harness'), { chromium, ok, eq } = H
H.prep({ 'w.html': 'empty+hook' })

const row = (id, title, d) => ({ id, title, parent: 'T', blocks: [], props: { d } })
const DOC = { format: 'offidia/notes', version: 1, title: 'W', home: 'h', pages: [
  { id: 'h', title: 'Home', icon: '', parent: null, blocks: [
    { id: 'b1', type: 'p', html: 'Meet <time data-date="2026-12-13">x</time>' },
    { id: 'b2', type: 'database', db: 'T' },
  ] },
  { id: 'T', title: 'Tasks', parent: 'h', blocks: [], db: { props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'd', name: 'Due', type: 'date' }], views: [
    { id: 'v1', name: 'Weeks', type: 'table', group: 'd', groupCfg: { by: 'week', collapsed: ['2026-12-13'] } },
    { id: 'v2', name: 'Cal', type: 'calendar', date: 'd' },
    { id: 'v3', name: 'Chart', type: 'chart', chart: { x: 'd', xUnit: 'week' } },
    { id: 'v4', name: 'Plain', type: 'table' },
  ] } },
  row('r1', 'Sun13', '2026-12-13'), row('r2', 'Mon14', '2026-12-14'), row('r3', 'Sat19', '2026-12-19'), row('r4', 'Sun20', '2026-12-20'),
] }

;(async () => {
  const br = await chromium.launch()
  const open = async (locale) => {
    const ctx = await br.newContext({ locale, viewport: { width: 1300, height: 900 } })
    await ctx.addInitScript(H.noPicker)
    const page = await ctx.newPage(); page.setDefaultTimeout(6000)
    const errs = H.watchErrors(page)
    await page.goto(H.url('w.html'))
    await page.waitForFunction(() => !!window.offidia)
    const ev = (f, a) => page.evaluate(f, a), x = (s) => ev((s) => window.__ev(s), s), w = (ms = 80) => page.waitForTimeout(ms)
    return { ctx, page, errs, ev, x, w }
  }
  try {
    // ---- 자동: 날짜 형식 지역을 따른다 ----
    for (const [loc, want] of [['en-US', 0], ['en-GB', 1], ['en-AU', 1], ['ja-JP', 0]]) {
      const T = await open(loc)
      eq(`자동: ${loc} → ${want ? '월요일' : '일요일'}`, await T.x('[UI_WEEK_AUTO, UI_WEEK_START]'), [want, want])
      await T.ctx.close()
    }

    const T = await open('ko-KR'), { page, ev, x, w } = T
    ok(await ev((d) => window.offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
    await ev(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
    await ev(() => { location.hash = '#p/h' }); await page.waitForSelector('.db-tab[data-view="v1"]')
    const V = async (id) => (await ev(() => window.offidia.doc())).pages.find((p) => p.id === 'T').db.views.find((v) => v.id === id)
    const tab = async (id) => { await page.click(`.db-tab[data-view="${id}"]`); await w() }
    const groups = () => ev(() => [...document.querySelectorAll('.db-grp[data-g]')].map((e) => e.dataset.g))
    const cal = () => ev(() => ({ dow: [...document.querySelectorAll('.db-cal .dow')].map((e) => e.textContent), first: document.querySelector('.db-cal .day').dataset.date, n: document.querySelectorAll('.db-cal .day').length }))
    const buckets = () => x("chartData(dbPageOf('T'), dbRows(dbPageOf('T')), chartCfg(dbPageOf('T'), viewOf('T', 'v3'))).cats.map((c) => c.k + ':' + c.rows.length)")
    eq('ko-KR: 자동은 일요일', await x('[UI_WEEK_AUTO, UI_WEEK_START, uiWeekSaved()]'), [0, 0, null])

    // ---- 설정 창의 줄 ----
    await x('void openSettings("general")'); await w(200)
    const sel = '.st-row[data-key="week"] select'
    eq('설정 창 › 일반 › 주 시작 요일: 자동(일요일) · 일요일 · 월요일', await ev((s) => { const e = document.querySelector(s); return e && [e.closest('.st-row').querySelector('.st-name').textContent === '주 시작 요일', [...e.options].map((o) => [o.value, o.textContent]), e.value] }, sel),
      [true, [['', '자동 (일요일)'], ['sun', '일요일'], ['mon', '월요일']], ''])
    await page.keyboard.press('Escape'); await w(150)

    // ---- 일요일(자동): 지금까지와 같다 ----
    eq('주 그룹(보기에 시작 요일 없음 = 일요일)', await groups(), ['2026-12-13', '2026-12-20'])
    await x("DBUI.month.set('T:v2', [2026, 11])")
    await tab('v2')
    eq('캘린더 보기: 일요일 시작(2026년 12월)', await cal(), { dow: ['일', '월', '화', '수', '목', '금', '토'], first: '2026-11-29', n: 35 })

    // ---- 월요일로 바꾸기: 달력은 바로 바뀌고, 이미 주로 묶은 보기는 그대로 ----
    await x('void openSettings("general")'); await w(200)
    await page.selectOption(sel, 'mon'); await w(150)
    eq('고른 값 저장 · 바로 반영(창을 다시 열지 않음)', [await ev(() => localStorage.getItem('offidia:week-start')), await x('UI_WEEK_START'), await ev((s) => document.querySelector(s).value, sel)], ['"mon"', 1, 'mon'])
    await page.keyboard.press('Escape'); await w(150)
    eq('캘린더 보기: 월요일 시작', await cal(), { dow: ['월', '화', '수', '목', '금', '토', '일'], first: '2026-11-30', n: 35 })
    await x("DBUI.month.set('T:v2', [2026, 1])"); await x("refreshDb('T', true)"); await w()
    eq('캘린더 보기: 2026년 2월(1일이 일요일) → 월요일 시작이면 앞 칸 6개', await cal(), { dow: ['월', '화', '수', '목', '금', '토', '일'], first: '2026-01-26', n: 35 })
    await tab('v1')
    eq('주 그룹은 보기의 값(일요일) 그대로', await groups(), ['2026-12-13', '2026-12-20'])
    eq('차트 주 묶음도 보기의 값(일요일) 그대로', await buckets(), ['2026-12-13:3', '2026-12-20:1'])
    eq('타임라인 주 눈금은 이 브라우저 설정(월요일)', await x("[dayStr(tlFloor(dayNum('2026-12-16'), 'week')), dayStr(tlFloor(dayNum('2026-12-13'), 'week'))]"), ['2026-12-14', '2026-12-07'])

    // ---- 그룹 설정: 한 주를 시작할 요일 ----
    const gsel = (label) => `.dbpop .gpop label.row:has(.lb:text-is("${label}")) select`
    const openGroup = async () => { await page.click('.db-more'); await w(); await page.click('.dbpop [data-setting="group"]'); await page.waitForSelector('.dbpop .gpop') }
    await openGroup()
    eq('주로 묶으면 "시작 요일"(일요일 · 월요일)', await page.locator(gsel('시작 요일')).evaluate((e) => [[...e.options].map((o) => o.textContent), e.value]), [['일요일', '월요일'], '0'])
    await page.selectOption(gsel('시작 요일'), '1'); await w()
    let v = await V('v1')
    eq('월요일로: 보기에 저장 · 접은 주는 가장 많이 겹치는 주로 옮김', [v.groupCfg.weekStart, v.groupCfg.collapsed], [1, ['2026-12-14']])
    eq('월요일 주 그룹(일 13일은 앞 주)', await groups(), ['2026-12-07', '2026-12-14'])
    await page.selectOption(gsel('단위'), 'month'); await w()
    v = await V('v1')
    ok(v.groupCfg.by === 'month' && !('weekStart' in v.groupCfg), '주가 아니면 시작 요일을 지운다', v.groupCfg)
    ok(!(await page.locator(gsel('시작 요일')).count()), '주가 아니면 줄이 없다')
    await page.selectOption(gsel('단위'), 'week'); await w()
    eq('새로 "주"를 고르면 이 브라우저 설정(월요일)이 기본', (await V('v1')).groupCfg, { by: 'week', weekStart: 1 })
    await page.selectOption(gsel('시작 요일'), '0'); await w()
    eq('일요일로 되돌리면 적지 않는다', (await V('v1')).groupCfg, { by: 'week' })
    await page.selectOption(gsel('시작 요일'), '1'); await w()
    await page.keyboard.press('Escape'); await w()

    // ---- 보드처럼 끌어 넣기: 월요일 주로 옮길 때 요일 자리를 지킨다 ----
    eq('주 그룹으로 옮길 값: 월요일 주에서 같은 요일 자리', await x("[dateForGroup('2026-12-13', 'week', '2026-12-21', 1), dateForGroup('2026-12-15T09:00', 'week', '2026-12-21', 1), dateForGroup('2026-12-13', 'week', '2026-12-20', 0)]"),
      ['2026-12-27', '2026-12-22T09:00', '2026-12-20'])

    // ---- 차트: X축 날짜 단위가 주일 때 ----
    await tab('v3')
    await page.click('.ch-set'); await page.waitForSelector('.dbpop')
    const csel = (label) => `.dbpop label.row:has(.lb:text-is("${label}")) select`
    eq('차트: 시작 요일(보기 값 일요일)', await page.locator(csel('시작 요일')).evaluate((e) => e.value), '0')
    await page.selectOption(csel('시작 요일'), '1'); await w()
    eq('차트: 월요일로 → 보기에 저장 · 주 묶음', [(await V('v3')).chart.weekStart, await buckets()], [1, ['2026-12-07:1', '2026-12-14:3']])
    await page.selectOption(csel('날짜 단위'), 'month'); await w()
    ok(!('weekStart' in (await V('v3')).chart), '차트: 주가 아니면 시작 요일을 지운다', (await V('v3')).chart)
    await page.selectOption(csel('날짜 단위'), 'week'); await w()
    eq('차트: 새로 "주"를 고르면 이 브라우저 설정(월요일)', (await V('v3')).chart.weekStart, 1)
    await page.selectOption(csel('시작 요일'), '0'); await w()
    ok(!('weekStart' in (await V('v3')).chart), '차트: 일요일은 적지 않는다', (await V('v3')).chart)
    await page.keyboard.press('Escape'); await w()

    // ---- 날짜 칸의 달력 ----
    await tab('v4')
    await page.click('.db-tr[data-row="r1"] .db-td[data-prop="d"]'); await page.waitForSelector('.dbpop .dq')
    await page.focus('.dbpop .dq'); await page.keyboard.press('Alt+ArrowDown'); await page.waitForSelector('.menu.menu-cal')
    const pick = () => ev(() => ({ dow: [...document.querySelectorAll('.menu-cal .dc-w')].map((e) => e.textContent).join(''), first: document.querySelector('.menu-cal .dc-day').dataset.day, kb: document.querySelector('.menu-cal .dc-day.kb').dataset.day }))
    eq('날짜 고르기: 월요일 시작', await pick(), { dow: '월화수목금토일', first: '2026-11-30', kb: '2026-12-13' })
    await page.keyboard.press('Home'); await w(50)
    eq('Home: 그 주의 월요일', (await pick()).kb, '2026-12-07')
    await page.keyboard.press('End'); await w(50)
    eq('End: 그 주의 일요일', (await pick()).kb, '2026-12-13')
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await w()

    // ---- 날짜 멘션 ----
    await page.click('.page time[data-date]'); await page.waitForSelector('.dpop .dc-grid')
    eq('날짜 멘션 달력: 월요일 시작', await ev(() => [[...document.querySelectorAll('.dpop .dc-w')].map((e) => e.textContent).join(''), document.querySelector('.dpop .dc-day').textContent]), ['월화수목금토일', '30'])
    await page.keyboard.press('Escape'); await w()

    // ---- AI가 보기를 "주"로 묶을 때 ----
    eq('AI: 시작 요일을 안 주면 새 주 그룹은 이 브라우저 설정, 이미 주로 묶인 보기는 그 값', await x(`(() => {
      const dbp = dbPageOf('T'), a = { id: 'x1', name: 'A', type: 'table', group: 'd' }, b = { id: 'x2', name: 'B', type: 'table', group: 'd', groupCfg: { by: 'week' } }, c = { id: 'x3', name: 'C', type: 'chart' }
      aiApplyView(dbp, a, { settings: { groupCfg: { by: 'week' } } })
      aiApplyView(dbp, b, { settings: { groupCfg: { by: 'week', hideEmpty: true } } })
      aiApplyView(dbp, c, { settings: { chart: { x: 'd', xUnit: 'week' } } })
      return [a.groupCfg, b.groupCfg, c.chart.weekStart]
    })()`), [{ by: 'week', weekStart: 1 }, { by: 'week', hideEmpty: true }, 1])
    eq('정리: 주가 아닌 그룹 · 일요일 차트의 시작 요일은 지운다', await x("[normGroupCfg({ by: 'month', weekStart: 1 }), normGroupCfg({ by: 'week', weekStart: 1 }), normGroupCfg({ by: 'week', weekStart: 0 })]"),
      [{ by: 'month' }, { by: 'week', weekStart: 1 }, { by: 'week' }])

    // ---- 일요일 · 자동으로 되돌리기 ----
    await x('void openSettings("general")'); await w(200)
    await page.selectOption(sel, 'sun'); await w(150)
    eq('일요일', [await ev(() => localStorage.getItem('offidia:week-start')), await x('UI_WEEK_START')], ['"sun"', 0])
    await page.selectOption(sel, ''); await w(150)
    eq('자동으로 되돌리면 저장값을 지운다', [await ev(() => localStorage.getItem('offidia:week-start')), await x('UI_WEEK_START')], [null, 0])
    await page.keyboard.press('Escape'); await w(150)

    // ---- 다시 열어도 남는다 ----
    await ev(() => localStorage.setItem('offidia:week-start', '"mon"')); await page.reload(); await page.waitForFunction(() => !!window.offidia)
    eq('다시 열면 고른 값(월요일)', await x('[UI_WEEK_START, uiWeekSaved()]'), [1, 'mon'])

    ok(!T.errs.length, 'no console errors', T.errs.slice(0, 5))
    await T.ctx.close()

    // ---- 다른 언어: 요일 이름은 그 언어로 ----
    {
      const E = await open('en-GB')
      await E.x('void openSettings("general")'); await E.w(200)
      eq('en-GB: First day of the week — Auto (Monday)', await E.ev((s) => { const e = document.querySelector(s); return e && [/First day of the week/.test(e.closest('.st-row').textContent), [...e.options].map((o) => o.textContent)] }, sel),
        [true, ['Auto (Monday)', 'Sunday', 'Monday']])
      ok(!E.errs.length, 'en-GB: no console errors', E.errs.slice(0, 5))
      await E.ctx.close()
    }
  } finally { await br.close() }
})().catch((e) => { console.error(e); process.exit(1) })
