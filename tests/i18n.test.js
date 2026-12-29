// 다국어: 언어 정하기(브라우저 언어 · 저장한 설정), tt()의 자리 표시·복수형, 영어 화면에 한글이 남지 않는지, 언어 바꾸기
const H = require('./lib/harness'), { chromium, ok, eq } = H
H.prep({ 'i18n.html': 'empty+hook' })
const HANGUL = /[가-힣]/
// 한글이 든 줄만 모아 실패 때 보인다
// 일본어 화면에서 기대하는 글(i18n-ja.js · demo-ja.js의 번역)
const JA_START = 'はじめに'
const JA_COLOR_HINTS = ['文字色', '背景色', '背景色', '文字色 · 背景色をクリア']
const hangulLines = (text) => String(text).split('\n').map((l) => l.trim()).filter((l) => HANGUL.test(l))
// 설정 창의 분류마다 보이는 글(고르기 칸은 고른 값만 — 언어 목록의 “한국어”처럼 늘 그 언어로 적는 이름은 빼고 본다)
const settingsTexts = async (T) => {
  await T.ev(() => window.__ev('void openSettings()')); await T.w(200)
  const out = {}
  for (const id of ['general', 'appearance', 'ai', 'stt', 'mcp', 'keys', 'doc', 'about']) {
    await T.page.click(`.st-item[data-page="${id}"]`); await T.w(80)
    out[id] = await T.ev(() => {
      const m = document.querySelector('.modal.st'), sels = [...m.querySelectorAll('select')]
      sels.forEach((x) => { x.style.display = 'none' })
      const t = m.innerText + '\n' + sels.map((x) => (x.selectedOptions[0] || {}).textContent || '').join('\n')
      sels.forEach((x) => { x.style.display = '' })
      return t
    })
  }
  await T.page.keyboard.press('Escape'); await T.w(150)
  return out
}
const settingsHangul = (texts) => Object.entries(texts).flatMap(([id, t]) => hangulLines(t).map((l) => id + ': ' + l))
const regionRow = "stGeneral(() => {}).flatMap((s) => s.rows).find((r) => r.key === 'region')"

// docId를 주지 않는다: loadDoc이 시작 문서의 docId를 이어받아, 다시 열었을 때 임시본이 같은 문서로 찾아진다
const DOC = { format: 'offidia/notes', version: 1, title: 'Workspace', home: 'h', pages: [
  { id: 'h', title: 'Home', icon: '', parent: null, blocks: [
    { id: 'b1', type: 'p', html: 'Plain text' },
    { id: 'b2', type: 'todo', html: 'Task', checked: false },
    { id: 'b3', type: 'database', db: 'T' },
  ] },
  { id: 'T', title: 'Tasks', parent: 'h', blocks: [], db: { props: [
    { id: 'title', name: 'Name', type: 'title' },
    { id: 'st', name: 'Status', type: 'status', options: [{ id: 'o1', name: 'Todo', color: 'default', group: 'todo' }, { id: 'o2', name: 'Doing', color: 'blue', group: 'doing' }, { id: 'o3', name: 'Done', color: 'green', group: 'done' }] },
    { id: 'd', name: 'Due', type: 'date' },
    { id: 'n', name: 'Points', type: 'number' },
  ], views: [
    { id: 'v1', name: 'Table', type: 'table' },
    { id: 'v2', name: 'Board', type: 'board', group: 'st' },
    { id: 'v3', name: 'Calendar', type: 'calendar', date: 'd' },
  ] } },
  { id: 'r1', title: 'Alpha', parent: 'T', blocks: [], props: { st: 'o1', d: '2026-12-25', n: 3 } },
  { id: 'r2', title: 'Beta', parent: 'T', blocks: [], props: { st: 'o3', d: '2026-12-03', n: 5 } },
] }

;(async () => {
  const br = await chromium.launch()
  const open = async (locale, init) => {
    const ctx = await br.newContext({ locale, viewport: { width: 1300, height: 900 } })
    await ctx.addInitScript(H.noPicker)
    if (init) await ctx.addInitScript(init)
    const page = await ctx.newPage(); page.setDefaultTimeout(6000)
    const errs = H.watchErrors(page)
    await page.goto(H.url('i18n.html'))
    await page.waitForFunction(() => !!window.offidia)
    return { ctx, page, errs, ev: (f, a) => page.evaluate(f, a), w: (ms) => page.waitForTimeout(ms) }
  }
  try {
    // ---- 언어 정하기 ----
    {
      const T = await open('ko-KR')
      eq('ko-KR → ko', await T.ev(() => [document.documentElement.lang, window.__ev('UI_LANG'), window.__ev('UI_LOCALE')]), ['ko', 'ko', 'ko-KR'])
      eq('ko: 시작 문서는 한국어', await T.ev(() => window.offidia.doc().pages[0].title), '시작하기')
      eq('ko: 날짜 표기는 예전 그대로', await T.ev(() => window.__ev("[fmtYM(2026, 12), fmtMD(12, 25), fmtYMD(2027, 1, 3), fmtHM(15, 5), fmtHM(0, 0), fmtDow(0), fmtDow(1, 'long')]")),
        ['2026년 12월', '12월 25일', '2027년 1월 3일', '오후 3:05', '오전 12:00', '일', '월요일'])
      ok(!T.errs.length, 'ko: no console errors', T.errs)
      await T.ctx.close()
    }
    {
      const T = await open('it-IT')
      eq('지원하지 않는 언어(이탈리아어) → en', await T.ev(() => window.__ev('UI_LANG')), 'en')
      await T.ctx.close()
    }
    // ---- 지역 형식: 브라우저 지역(en-AU · en-GB)을 따르고, 고른 값이 앞선다 ----
    {
      const T = await open('en-AU')
      eq('en-AU → 날짜 지역 en-AU, 숫자는 en-US', await T.ev(() => [window.__ev('UI_LANG'), window.__ev('UI_DATE_LOCALE'), window.__ev('UI_LOCALE')]), ['en', 'en-AU', 'en-US'])
      eq('en-AU: 날짜는 일/월/연', await T.ev(() => window.__ev('[new Date(2026, 11, 15).toLocaleDateString(UI_DATE_LOCALE), fmtYMD(2026, 12, 15)]')), ['15/12/2026', '15 Dec 2026'])
      ok(await T.ev((src) => window.__ev(`(${src} || {}).name === 'Date format'`), regionRow), 'en: 설정 창에 Date format')
      await T.ctx.close()
    }
    {
      const T = await open('en-GB')
      eq('en-GB: 24시간제', await T.ev(() => window.__ev('[fmtHM(15, 5), fmtHM(0, 0)]')), ['15:05', '00:00'])
      await T.ctx.close()
    }
    {
      const T = await open('en-US')
      await T.ev(() => localStorage.setItem('offidia:region', '"en-GB"')); await T.page.reload(); await T.page.waitForFunction(() => !!window.offidia)
      eq('고른 지역 형식이 브라우저 지역보다 앞선다', await T.ev(() => window.__ev('UI_DATE_LOCALE')), 'en-GB')
      await T.ev(() => window.__ev('void openSettings("general")')); await T.w(200)
      const sel = '.st-row[data-key="region"] select'
      const row = await T.ev(() => document.querySelector('.st-row[data-key="region"]').innerText)
      const opts = await T.ev((s) => [...document.querySelector(s).options].map((o) => o.textContent), sel)
      const checked = await T.ev((s) => document.querySelector(s).selectedOptions[0].textContent, sel)
      ok(/Date format/.test(row) && /^Use browser setting/.test(opts[0]) && /^United Kingdom/.test(checked) && opts.some((o) => /^Australia/.test(o)) && opts.some((o) => /12\/15\/2026/.test(o)), 'date format select', [row, opts, checked])
      await Promise.all([T.page.waitForNavigation(), T.page.selectOption(sel, 'en-AU')])
      await T.page.waitForFunction(() => !!window.offidia)
      eq('picked Australia', await T.ev(() => [localStorage.getItem('offidia:region'), window.__ev('UI_DATE_LOCALE')]), ['"en-AU"', 'en-AU'])
      await T.ctx.close()
    }
    {
      const T = await open('ko-KR', () => localStorage.setItem('offidia:region', '"en-GB"'))
      eq('다른 언어용으로 고른 지역은 쓰지 않는다', await T.ev(() => window.__ev('UI_DATE_LOCALE')), 'ko-KR')
      eq('ko: 고를 지역이 하나뿐이면 설정 창에 날짜 형식이 없다', await T.ev((src) => window.__ev(`[uiRegionChoices().length, !!${src}]`), regionRow), [1, false])
      await T.ctx.close()
    }
    // ---- 숫자는 지역을 따르지 않는다: 소수점이 쉼표인 지역에서도 보인 숫자를 다시 읽으면 같은 값(칸 복사 → 붙여넣기, CSV, 차트) ----
    for (const loc of ['en-ZA', 'en-CH']) {
      const T = await open(loc)
      eq(loc + ': 날짜만 지역, 숫자는 en-US', await T.ev(() => window.__ev('[UI_DATE_LOCALE, UI_LOCALE, fmtNumber(1234.5, "comma")]')), [loc, 'en-US', '1,234.5'])
      eq(loc + ': 숫자 · 날짜를 보인 글자에서 다시 읽기', await T.ev(() => window.__ev('[fromText({ type: "number" }, fmtNumber(1234.5, "comma")), fromText({ type: "date" }, fmtDateRange("2026-03-04/2026-03-09"))]')), [1234.5, '2026-03-04/2026-03-09'])
      await T.ctx.close()
    }
    {
      const T = await open('zh-TW')
      eq('zh-TW: 날짜는 지역, 정렬은 간체(병음) 그대로', await T.ev(() => window.__ev('[UI_DATE_LOCALE, UI_LOCALE, ["张", "李", "王"].sort(cmpText).join("")]')), ['zh-TW', 'zh-CN', '李王张'])
      await T.ctx.close()
    }
    {
      const T = await open('ko-KR', () => localStorage.setItem('offidia:lang', '"en"'))
      eq('저장한 설정이 브라우저 언어보다 앞선다', await T.ev(() => window.__ev('UI_LANG')), 'en')
      await T.ctx.close()
    }

    // ---- tt(): 자리 표시 · 복수형 · 맥락 · 없는 번역 ----
    const T = await open('en-US')
    const { page, ev, w } = T
    eq('tt mechanics', await ev(() => window.__ev(`
      I18N.en['__file'] = { one: '{n} file', other: '{n} files' }
      I18N.en['__hi'] = 'Hi {name}, {name}!'
      I18N.en['menu::__ctx'] = 'Menu'
      I18N.en['__ctx'] = 'Plain'
      ;[tt('__file', { n: 1 }), tt('__file', { n: 3 }), tt('__hi', { name: 'Kim' }), tt('__ctx', null, 'menu'), tt('__ctx'), tt('__ctx', null, 'other'),
        tt('번역 없는 원문 {x}', { x: 1 }), tt('{a} 그대로', {})]
    `)), ['1 file', '3 files', 'Hi Kim, Kim!', 'Menu', 'Plain', 'Plain', '번역 없는 원문 1', '{a} 그대로'])
    eq('en: 날짜 표기', await ev(() => window.__ev("[fmtYM(2026, 12), fmtMD(12, 25), fmtYMD(2027, 1, 3), fmtHM(15, 5), fmtHM(0, 0), fmtDow(0), fmtDow(1, 'long'), fmtMonth(3), fmtYear(2026)]")),
      ['December 2026', 'Dec 25', 'Jan 3, 2027', '3:05 PM', '12:00 AM', 'Sun', 'Monday', 'Mar', '2026'])

    // ---- 영어 화면: 시작 문서와 앱 껍데기에 한글이 없다 ----
    eq('en: html lang', await ev(() => document.documentElement.lang), 'en')
    let text = await ev(() => document.body.innerText)
    ok(!hangulLines(text).length, 'en: starter doc + shell has no Hangul', hangulLines(text).slice(0, 12))

    // 편집 모드, 슬래시 메뉴
    ok(await ev((d) => window.offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
    await ev(() => window.offidia.setMode('edit')); await w(300)
    text = await ev(() => document.querySelector('#app').innerText)
    ok(!hangulLines(text).length, 'en: page with database (table) has no Hangul', hangulLines(text).slice(0, 12))
    await page.click('[data-edit="b1"]'); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('/'); await w(300)
    text = await ev(() => (document.querySelector('.slash, .menu') || {}).innerText || '')
    ok(text.length > 20 && !hangulLines(text).length, 'en: slash menu has no Hangul', hangulLines(text).slice(0, 12))
    await page.keyboard.type('table'); await w(200)
    text = await ev(() => (document.querySelector('.slash, .menu') || {}).innerText || '')
    ok(/Table/i.test(text), 'en: slash menu finds "table"', text.slice(0, 200))
    await page.keyboard.press('Escape'); await w(150)

    // 문서 메뉴 · 설정 창
    await page.click('.ws-name'); await w(300)
    text = await ev(() => [...document.querySelectorAll('.menu')].map((m) => m.innerText).join('\n'))
    ok(/Settings/.test(text) && !hangulLines(text).length, 'en: document menu has no Hangul', hangulLines(text).slice(0, 12))
    await page.keyboard.press('Escape'); await w(150)
    const stEn = await settingsTexts(T)
    ok(/Language/.test(stEn.general) && /Keyboard shortcuts/.test(stEn.keys) && !settingsHangul(stEn).length, 'en: settings window has no Hangul', settingsHangul(stEn).slice(0, 12))

    // 데이터베이스 보기: 보드 · 캘린더
    for (const v of ['Board', 'Calendar']) {
      await ev((name) => { const t = [...document.querySelectorAll('.db .db-tab')].find((e) => e.textContent.trim() === name); t.click() }, v); await w(400)
      text = await ev(() => (document.querySelector('.db') || {}).innerText || '')
      ok(!hangulLines(text).length, `en: ${v} view has no Hangul`, hangulLines(text).slice(0, 12))
    }

    // 블록 메뉴(손잡이)
    await page.hover('[data-edit="b2"]'); await w(200)
    await ev(() => { const g = document.querySelector('.g-handle'); g && g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 1, clientY: 1 })); g && g.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 1, clientY: 1 })); g && g.click() }); await w(300)
    text = await ev(() => [...document.querySelectorAll('.menu')].map((m) => m.innerText).join('\n'))
    if (text) ok(!hangulLines(text).length, 'en: block menu has no Hangul', hangulLines(text).slice(0, 12))
    await page.keyboard.press('Escape'); await w(150)

    // 날짜 멘션: 영어로 친 날짜를 알아듣고 영어로 보인다
    await page.click('[data-edit="b1"]'); await page.keyboard.press('End'); await page.keyboard.type(' @tomorrow'); await w(250)
    await page.keyboard.press('Enter'); await w(250)
    const chip = await ev(() => { const t = document.querySelector('[data-edit="b1"] time'); return t ? t.textContent : null })
    eq('en: @tomorrow → Tomorrow chip', chip, 'Tomorrow')

    // ---- 언어 바꾸기: 설정 창 › General › Language → 한국어 → 다시 열림 ----
    await ev(() => window.__ev('void openSettings("general")')); await w(200)
    await page.click('.st-row[data-key="lang"] select'); await w(200)
    text = await ev(() => [...document.querySelectorAll('.menu')].map((m) => m.innerText).join('\n'))
    ok(/Use browser setting/.test(text) && /한국어/.test(text) && /English/.test(text), 'language menu items', text)
    await Promise.all([page.waitForNavigation(), ev(() => { const it = [...document.querySelectorAll('.menu *')].find((e) => e.children.length === 0 && e.textContent.trim() === '한국어'); it.closest('.item').click() })])
    await page.waitForFunction(() => !!window.offidia)
    eq('switched to ko (saved)', await ev(() => [document.documentElement.lang, localStorage.getItem('offidia:lang'), document.querySelector('.mode-btn').textContent]), ['ko', '"ko"', '✏️ 편집'])
    // 파일에 연결하지 않은 편집은 임시본으로 남고, 다시 열면 복구를 묻는다
    ok(await ev(() => !document.querySelector('.banner').hidden), 'draft banner after reload')
    await ev(() => document.querySelector('.banner button.primary').click()); await w(300)
    eq('document restored from draft', await ev(() => window.offidia.doc().pages.some((p) => p.id === 'r1')), true)
    // 브라우저 설정 따르기 → 저장한 값을 지우고 브라우저 언어(en)로
    await ev(() => window.__ev('void openSettings("general")')); await w(200)
    eq('ko: 설정 창의 언어 줄', await ev(() => document.querySelector('.st-row[data-key="lang"] .st-name').textContent), '언어 · Language')
    await Promise.all([page.waitForNavigation(), page.selectOption('.st-row[data-key="lang"] select', '')])
    await page.waitForFunction(() => !!window.offidia)
    eq('back to browser language', await ev(() => [document.documentElement.lang, localStorage.getItem('offidia:lang')]), ['en', null])
    ok(!T.errs.length, 'en: no console errors', T.errs)
    await T.ctx.close()

    // ---- 중국어(간체): 브라우저 언어 · 날짜 표기 · 화면에 한글이 없다 · 중국어로 친 날짜 ----
    {
      const Z = await open('zh-CN')
      eq('zh-CN → zh', await Z.ev(() => [document.documentElement.lang, window.__ev('UI_LANG'), window.__ev('UI_LOCALE')]), ['zh', 'zh', 'zh-CN'])
      eq('zh: 날짜 표기', await Z.ev(() => window.__ev("[fmtYM(2026, 12), fmtMD(12, 25), fmtYMD(2027, 1, 3), fmtHM(15, 5), fmtHM(0, 0), fmtDow(0), fmtDow(1, 'long'), fmtMonth(3), fmtYear(2026)]")),
        ['2026年12月', '12月25日', '2027年1月3日', '下午3:05', '上午12:00', '周日', '星期一', '3月', '2026年'])
      eq('zh: 시작 문서는 중국어', await Z.ev(() => window.offidia.doc().pages[0].title), '快速上手')
      let t = await Z.ev(() => document.body.innerText)
      ok(!hangulLines(t).length, 'zh: starter doc + shell has no Hangul', hangulLines(t).slice(0, 12))
      eq('zh: 편집 단추', await Z.ev(() => document.querySelector('.mode-btn').textContent), '✏️ 编辑')
      ok(await Z.ev((d) => window.offidia.loadDoc(JSON.stringify(d)), DOC), 'zh: loadDoc')
      await Z.ev(() => window.offidia.setMode('edit')); await Z.w(300)
      t = await Z.ev(() => document.querySelector('#app').innerText)
      ok(!hangulLines(t).length, 'zh: page with database (table) has no Hangul', hangulLines(t).slice(0, 12))
      await Z.page.click('[data-edit="b1"]'); await Z.page.keyboard.press('End'); await Z.page.keyboard.press('Enter'); await Z.page.keyboard.type('/'); await Z.w(300)
      t = await Z.ev(() => (document.querySelector('.slash, .menu') || {}).innerText || '')
      ok(t.length > 20 && !hangulLines(t).length, 'zh: slash menu has no Hangul', hangulLines(t).slice(0, 12))
      await Z.page.keyboard.insertText('表格'); await Z.w(200)
      t = await Z.ev(() => (document.querySelector('.slash, .menu') || {}).innerText || '')
      ok(/表格/.test(t), 'zh: slash menu finds “表格”', t.slice(0, 200))
      await Z.page.keyboard.press('Escape'); await Z.w(150)
      eq('zh: 색 명령을 중국어 이름으로 찾는다', await Z.ev(() => window.__ev(`['红色', '蓝色背景', '默认'].map((q) => (withColorSlash(q, {}, [])[0] || {}).hint || '')`)), ['文字颜色', '背景颜色', '清除文字颜色和背景颜色'])
      await Z.page.click('.ws-name'); await Z.w(300)
      t = await Z.ev(() => [...document.querySelectorAll('.menu')].map((m) => m.innerText).join('\n'))
      ok(/Settings/.test(t) && /设置/.test(t) && !hangulLines(t).length, 'zh: document menu has no Hangul', hangulLines(t).slice(0, 12))
      await Z.page.keyboard.press('Escape'); await Z.w(150)
      const stZh = await settingsTexts(Z)
      ok(/Language/.test(stZh.general) && /语言/.test(stZh.general) && !settingsHangul(stZh).length, 'zh: settings window has no Hangul', settingsHangul(stZh).slice(0, 12))
      for (const v of ['Board', 'Calendar']) {
        await Z.ev((name) => { const e = [...document.querySelectorAll('.db .db-tab')].find((x) => x.textContent.trim() === name); e.click() }, v); await Z.w(400)
        t = await Z.ev(() => (document.querySelector('.db') || {}).innerText || '')
        ok(!hangulLines(t).length, `zh: ${v} view has no Hangul`, hangulLines(t).slice(0, 12))
      }
      // 날짜 멘션: 중국어로 친 날짜(明天 · 12月25日)를 알아듣는다
      eq('zh: 중국어 날짜 낱말 · 형식', await Z.ev(() => window.__ev(`(() => { const now = new Date(2026, 11, 14)
        return [parseMentionDate('明天', now), parseMentionDate('前天', now), parseMentionDate('12月25日', now), parseMentionDate('2027年1月3日 15:00', now), parseMentionDate('12月25号', now)] })()`)),
      ['2026-12-15', '2026-12-12', '2026-12-25', '2027-01-03T15:00', '2026-12-25'])
      await Z.page.click('[data-edit="b1"]'); await Z.page.keyboard.press('End'); await Z.page.keyboard.type(' @'); await Z.w(150); await Z.page.keyboard.insertText('明天'); await Z.w(250) // 입력기가 낱말을 한 번에 넣는다
      await Z.page.keyboard.press('Enter'); await Z.w(250)
      eq('zh: @明天 → 明天 chip', await Z.ev(() => { const e = document.querySelector('[data-edit="b1"] time'); return e ? e.textContent : null }), '明天')
      ok(!Z.errs.length, 'zh: no console errors', Z.errs)
      await Z.ctx.close()
    }
    {
      const Z = await open('zh-TW')
      eq('zh-TW → zh (간체)', await Z.ev(() => window.__ev('UI_LANG')), 'zh')
      await Z.ctx.close()
    }

    // ---- 일본어: 브라우저 언어 · 날짜 표기 · 화면에 한글이 없다 · 일본어로 친 날짜 · 색 명령 ----
    {
      const J = await open('ja-JP')
      eq('ja-JP → ja', await J.ev(() => [document.documentElement.lang, window.__ev('UI_LANG'), window.__ev('UI_LOCALE')]), ['ja', 'ja', 'ja-JP'])
      eq('ja: 날짜 표기', await J.ev(() => window.__ev("[fmtYM(2026, 12), fmtMD(12, 25), fmtYMD(2027, 1, 3), fmtHM(15, 5), fmtHM(0, 0), fmtDow(0), fmtDow(1, 'long'), fmtMonth(3), fmtYear(2026)]")),
        ['2026年12月', '12月25日', '2027年1月3日', '午後3:05', '午前12:00', '日', '月曜日', '3月', '2026年'])
      eq('ja: 시작 문서는 일본어', await J.ev(() => window.offidia.doc().pages[0].title), JA_START)
      let t = await J.ev(() => document.body.innerText)
      ok(!hangulLines(t).length, 'ja: starter doc + shell has no Hangul', hangulLines(t).slice(0, 12))
      eq('ja: 편집 단추', await J.ev(() => document.querySelector('.mode-btn').textContent), '✏️ 編集')
      ok(await J.ev((d) => window.offidia.loadDoc(JSON.stringify(d)), DOC), 'ja: loadDoc')
      await J.ev(() => window.offidia.setMode('edit')); await J.w(300)
      t = await J.ev(() => document.querySelector('#app').innerText)
      ok(!hangulLines(t).length, 'ja: page with database (table) has no Hangul', hangulLines(t).slice(0, 12))
      await J.page.click('[data-edit="b1"]'); await J.page.keyboard.press('End'); await J.page.keyboard.press('Enter'); await J.page.keyboard.type('/'); await J.w(300)
      t = await J.ev(() => (document.querySelector('.slash, .menu') || {}).innerText || '')
      ok(t.length > 20 && !hangulLines(t).length, 'ja: slash menu has no Hangul', hangulLines(t).slice(0, 12))
      await J.page.keyboard.insertText('テーブル'); await J.w(200)
      t = await J.ev(() => (document.querySelector('.slash, .menu') || {}).innerText || '')
      ok(/テーブル/.test(t), 'ja: slash menu finds “テーブル”', t.slice(0, 200))
      await J.page.keyboard.press('Escape'); await J.w(150)
      eq('ja: 색 명령을 일본어 이름으로 찾는다', await J.ev(() => window.__ev(`['赤', '青の背景', '緑の背景', 'デフォルト'].map((q) => (withColorSlash(q, {}, [])[0] || {}).hint || '')`)), JA_COLOR_HINTS)
      await J.page.click('.ws-name'); await J.w(300)
      t = await J.ev(() => [...document.querySelectorAll('.menu')].map((m) => m.innerText).join('\n'))
      ok(/Settings/.test(t) && /設定/.test(t) && !hangulLines(t).length, 'ja: document menu has no Hangul', hangulLines(t).slice(0, 12))
      // 글꼴: 노션처럼 가나를 전각으로 그리는 글꼴만(가나를 좁힌 UI용 Yu Gothic UI · Meiryo UI는 반각처럼 보인다).
      // 메뉴 · 단추 · 입력칸도 본문과 같은 글꼴 목록을 쓴다(브라우저 기본 단추 글꼴로 빠지지 않게)
      const font = await J.ev(() => {
        const base = getComputedStyle(document.body).fontFamily
        const els = [...document.querySelectorAll('.menu *, .mode-btn, .side-btn, .ws-name, .crumbs, input:not([type=checkbox]):not([type=radio]), textarea, select, button')].filter((e) => e.getClientRects().length)
        return { narrow: /Yu Gothic UI|Meiryo UI/.test(base), yu: /"Yu Gothic"/.test(base), checked: els.length,
          other: [...new Set(els.filter((e) => getComputedStyle(e).fontFamily !== base).map((e) => e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0]))] }
      })
      ok(!font.narrow && font.yu && font.checked > 10 && !font.other.length, 'ja: full-width Japanese font, menus/buttons/inputs use the body font', font)
      await J.page.keyboard.press('Escape'); await J.w(150)
      const stJa = await settingsTexts(J)
      ok(/言語/.test(stJa.general) && /外観/.test(stJa.appearance) && !settingsHangul(stJa).length, 'ja: settings window has no Hangul', settingsHangul(stJa).slice(0, 12))
      for (const v of ['Board', 'Calendar']) {
        await J.ev((name) => { const e = [...document.querySelectorAll('.db .db-tab')].find((x) => x.textContent.trim() === name); e.click() }, v); await J.w(400)
        t = await J.ev(() => (document.querySelector('.db') || {}).innerText || '')
        ok(!hangulLines(t).length, `ja: ${v} view has no Hangul`, hangulLines(t).slice(0, 12))
      }
      // 날짜 멘션: 일본어로 친 날짜(明日 · あさって · 12月25日)를 알아듣는다
      eq('ja: 일본어 날짜 낱말 · 형식', await J.ev(() => window.__ev(`(() => { const now = new Date(2026, 11, 14)
        return [parseMentionDate('明日', now), parseMentionDate('一昨日', now), parseMentionDate('あさって', now), parseMentionDate('12月25日', now), parseMentionDate('2027年1月3日 15:00', now), parseMentionDate('今日', now)] })()`)),
      ['2026-12-15', '2026-12-12', '2026-12-16', '2026-12-25', '2027-01-03T15:00', '2026-12-14'])
      eq('ja: 중국어 · 한국어 날짜 낱말도 그대로', await J.ev(() => window.__ev(`(() => { const now = new Date(2026, 11, 14); return [parseMentionDate('明天', now), parseMentionDate('내일', now), parseMentionDate('昨天', now)] })()`)),
        ['2026-12-15', '2026-12-15', '2026-12-13'])
      await J.page.click('[data-edit="b1"]'); await J.page.keyboard.press('End'); await J.page.keyboard.type(' @'); await J.w(150); await J.page.keyboard.insertText('明日'); await J.w(250) // 입력기가 낱말을 한 번에 넣는다
      await J.page.keyboard.press('Enter'); await J.w(250)
      eq('ja: @明日 → 明日 chip', await J.ev(() => { const e = document.querySelector('[data-edit="b1"] time'); return e ? e.textContent : null }), '明日')
      ok(!J.errs.length, 'ja: no console errors', J.errs)
      await J.ctx.close()
    }

    // ---- 아랍어 · 히브리어(이슈 #36): 화면 전체가 오른쪽에서 왼쪽 · 라틴 숫자 날짜 · 한글 없음 · 그 언어로 친 날짜 · 색 명령 · 손잡이와 메뉴 자리 ----
    {
      const A = await open('ar-EG')
      eq('ar-EG → ar, rtl', await A.ev(() => [document.documentElement.lang, document.documentElement.dir, window.__ev('UI_LANG'), window.__ev('UI_LOCALE'), window.__ev('UI_RTL')]), ['ar', 'rtl', 'ar', 'ar-u-nu-latn', true])
      const dates = await A.ev(() => window.__ev("[fmtYM(2026, 12), fmtMD(12, 25), fmtYMD(2027, 1, 3), fmtHM(15, 5), fmtHM(0, 0), fmtDow(0), fmtDow(1, 'long'), new Date(2026, 11, 25).toLocaleDateString(UI_DATE_LOCALE)]"))
      ok(dates.join(' ').includes('2026') && !/[\u0660-\u0669\u06f0-\u06f9]/.test(dates.join(' ')) && dates[3] === '3:05 م' && dates[4] === '12:00 ص' && /25/.test(dates[7]), 'ar: 날짜는 라틴 숫자 · 그레고리력(아랍-인도 숫자 · 히즈라력 아님)', dates)
      eq('ar: 시작 문서는 아랍어', await A.ev(() => window.offidia.doc().pages[0].title), 'البدء')
      let t = await A.ev(() => document.body.innerText)
      ok(!hangulLines(t).length, 'ar: starter doc + shell has no Hangul', hangulLines(t).slice(0, 12))
      const side = await A.ev(() => ({ side: document.querySelector('.sidebar').getBoundingClientRect().left, main: document.querySelector('.main').getBoundingClientRect().left }))
      ok(side.side > side.main, 'ar: sidebar on the right', side)
      ok(await A.ev((d) => window.offidia.loadDoc(JSON.stringify(d)), DOC), 'ar: loadDoc')
      await A.ev(() => window.offidia.setMode('edit')); await A.w(300)
      t = await A.ev(() => document.querySelector('#app').innerText)
      ok(!hangulLines(t).length, 'ar: page with database (table) has no Hangul', hangulLines(t).slice(0, 12))
      // 손잡이는 블록 오른쪽 바깥(화면 방향의 시작 쪽), 블록 메뉴는 손잡이 오른쪽 끝에 맞춰 열린다
      const bb = await A.ev(() => { const r = document.querySelector('.blk[data-id="b1"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 8, right: r.right } })
      await A.page.mouse.move(bb.x, bb.y); await A.w(150)
      const g = await A.ev(() => { const g = document.querySelector('.gutter'); const r = g.getBoundingClientRect(); return { hidden: g.hidden, left: r.left, right: r.right } })
      ok(!g.hidden && g.left >= bb.right - 2, 'ar: gutter on the right of the block', { g, bb })
      await A.page.click('.gutter .g-handle'); await A.w(250)
      const menu = await A.ev(() => { const m = document.querySelector('.menu'); const h = document.querySelector('.gutter .g-handle').getBoundingClientRect(); return m ? { right: m.getBoundingClientRect().right, handle: h.right, text: m.innerText } : null })
      ok(menu && Math.abs(menu.right - menu.handle) < 12, 'ar: block menu opens right-aligned to the handle', menu && { right: menu.right, handle: menu.handle })
      ok(menu && /اتجاه النص/.test(menu.text) && !hangulLines(menu.text).length, 'ar: block menu shows “اتجاه النص” and no Hangul', menu && hangulLines(menu.text))
      await A.page.keyboard.press('Escape'); await A.w(150)
      await A.page.click('[data-edit="b1"]'); await A.page.keyboard.press('End'); await A.page.keyboard.press('Enter'); await A.page.keyboard.type('/'); await A.w(300)
      t = await A.ev(() => (document.querySelector('.slash, .menu') || {}).innerText || '')
      ok(t.length > 20 && !hangulLines(t).length, 'ar: slash menu has no Hangul', hangulLines(t).slice(0, 12))
      await A.page.keyboard.insertText('جدول'); await A.w(200)
      t = await A.ev(() => (document.querySelector('.slash, .menu') || {}).innerText || '')
      ok(/جدول/.test(t), 'ar: slash menu finds “جدول”', t.slice(0, 200))
      await A.page.keyboard.press('Escape'); await A.w(150)
      const hints = await A.ev(() => window.__ev(`[['أحمر', 'خلفية زرقاء', 'افتراضي'].map((q) => (withColorSlash(q, {}, [])[0] || {}).hint || ''), [tt('글자 색'), tt('배경 색'), tt('글자 색 · 배경 색 지우기')]]`))
      eq('ar: 색 명령을 아랍어 이름으로 찾는다', hints[0], hints[1])
      await A.page.click('.ws-name'); await A.w(300)
      t = await A.ev(() => [...document.querySelectorAll('.menu')].map((m) => m.innerText).join('\n'))
      ok(/Settings/.test(t) && !hangulLines(t).length, 'ar: document menu has no Hangul', hangulLines(t).slice(0, 12))
      await A.page.keyboard.press('Escape'); await A.w(150)
      const stAr = await settingsTexts(A)
      ok(/اللغة/.test(stAr.general) && /الخطوط/.test(stAr.appearance) && !settingsHangul(stAr).length, 'ar: settings window has no Hangul', settingsHangul(stAr).slice(0, 12))
      for (const v of ['Board', 'Calendar']) {
        await A.ev((name) => { const e = [...document.querySelectorAll('.db .db-tab')].find((x) => x.textContent.trim() === name); e.click() }, v); await A.w(400)
        t = await A.ev(() => (document.querySelector('.db') || {}).innerText || '')
        ok(!hangulLines(t).length, `ar: ${v} view has no Hangul`, hangulLines(t).slice(0, 12))
      }
      await A.page.click('[data-edit="b1"]'); await A.page.keyboard.press('End'); await A.page.keyboard.type(' @'); await A.w(150); await A.page.keyboard.insertText('غدًا'); await A.w(250)
      await A.page.keyboard.press('Enter'); await A.w(250)
      const chip = await A.ev(() => [((document.querySelector('[data-edit="b1"] time') || {}).textContent) || null, window.__ev("tt('내일')")])
      eq('ar: @غدًا → tomorrow chip', chip[0], chip[1])
      ok(!A.errs.length, 'ar: no console errors', A.errs)
      await A.ctx.close()
    }
    {
      const W = await open('he-IL')
      eq('he-IL → he, rtl', await W.ev(() => [document.documentElement.lang, document.documentElement.dir, window.__ev('UI_LANG'), window.__ev('UI_LOCALE')]), ['he', 'rtl', 'he', 'he-IL'])
      eq('he: 24시간 표기', await W.ev(() => window.__ev('[fmtHM(15, 5), fmtHM(0, 0)]')), ['15:05', '00:00'])
      eq('he: 시작 문서는 히브리어', await W.ev(() => window.offidia.doc().pages[0].title), 'צעדים ראשונים')
      const t = await W.ev(() => document.body.innerText)
      ok(!hangulLines(t).length, 'he: starter doc + shell has no Hangul', hangulLines(t).slice(0, 12))
      const stHe = await settingsTexts(W)
      ok(/שפה/.test(stHe.general) && !settingsHangul(stHe).length, 'he: settings window has no Hangul', settingsHangul(stHe).slice(0, 12))
      ok(!W.errs.length, 'he: no console errors', W.errs)
      await W.ctx.close()
    }

    // ---- 독일어 · 포르투갈어(브라질) · 루마니아어: 한글 없음 · 24시간제 · 쉼표 소수점 숫자와 일/달 날짜를 다시 읽기 · 그 언어로 친 날짜 · 색 명령(악센트 없이도) ----
    for (const [locale, lang, C] of [
      ['de-DE', 'de', { dates: ['Dezember 2026', '25. Dez.', '3. Jan. 2027', '15:05', 'So', 'Montag', '25.12.2026'], word: 'morgen', words: ['Heute', 'übermorgen', 'vorgestern', '25.12.', '25. Dezember', '3. Jan. 2027 15:00', '25.12.2026', '3. März', '12/25'],
        loose: ['25. Dez. 2026', '3. März 2027 09:05', '25.12.2026', '31.2.2026'], slash: ['Überschrift', 'uberschrift'], colors: ['rot', 'blau hintergrund', 'blauer hintergrund', 'grün hintergrund', 'standard'], lang: /Sprache/ }],
      ['pt-BR', 'pt', { dates: ['dezembro de 2026', '25 de dez.', '3 de jan. de 2027', '15:05', 'Dom', 'Segunda-feira', '25/12/2026'], word: 'amanhã', words: ['Hoje', 'depois de amanhã', 'anteontem', '25/12', '25 de dezembro', '3 de jan. de 2027 15:00', '25/12/2026', '3 de março', '12/25'],
        loose: ['25 de dez. de 2026', '3 de mar. de 2027 09:05', '25/12/2026', '31/2/2026'], slash: ['Título', 'titulo'], colors: ['vermelho', 'fundo azul', 'azul fundo', 'fundo verde', 'padrão'], lang: /Idioma/ }],
      ['ro-RO', 'ro', { dates: ['decembrie 2026', '25 dec.', '3 ian. 2027', '15:05', 'Dum', 'Luni', '25.12.2026'], word: 'mâine', words: ['Azi', 'poimâine', 'alaltăieri', '25.12', '25 decembrie', '3 ian. 2027 15:00', '25.12.2026', '3 martie', '12/25'],
        loose: ['25 dec. 2026', '3 mar. 2027 09:05', '25.12.2026', '31.2.2026'], slash: ['Casetă', 'caseta'], colors: ['roșu', 'fundal albastru', 'albastru fundal', 'fundal verde', 'implicit'], lang: /Limbă|Limba/ }],
    ]) {
      const W = await open(locale)
      const E = (x) => W.ev((x) => window.__ev(x), x)
      eq(`${locale} → ${lang}`, await E('[document.documentElement.lang, UI_LANG, UI_LOCALE, UI_NUM_DEC]'), [lang, lang, locale, ','])
      eq(`${lang}: 날짜 표기`, await E("[fmtYM(2026, 12), fmtMD(12, 25), fmtYMD(2027, 1, 3), fmtHM(15, 5), fmtDow(0), fmtDow(1, 'long'), new Date(2026, 11, 25).toLocaleDateString(UI_DATE_LOCALE)]"), C.dates)
      let t = await W.ev(() => document.body.innerText)
      ok(!hangulLines(t).length, `${lang}: starter doc + shell has no Hangul`, hangulLines(t).slice(0, 12))
      // 화면에 보인 숫자를 다시 읽으면 같은 값이다(칸 복사 → 붙여넣기 · CSV)
      eq(`${lang}: 보인 숫자를 다시 읽는다`, await E("[['comma', 1234], ['comma', 1234567.5], ['comma', -12.5], ['percent', 1234], ['percent', 12.5], ['won', 5000], ['dollar', 1234.5], ['number', 1234.5], ['number', 1.234]].map(([f, n]) => parseNum(fmtNumber(n, f), f))"), [1234, 1234567.5, -12.5, 1234, 12.5, 5000, 1234.5, 1234.5, 1.234])
      eq(`${lang}: 친 숫자 · 수식 toNumber는 화면 언어를 따르지 않는다`, await E("[parseNum('1.234,56'), parseNum('12,5'), parseNum('1.234.567'), parseNumPlain('1,234'), inferType(['1.234,50', '12,5'])]"), [1234.56, 12.5, 1234567, 1234, 'number'])
      eq(`${lang}: 보인 날짜를 다시 읽는다`, await E(`${JSON.stringify(C.loose)}.map(parseDateLoose)`), ['2026-12-25', '2027-03-03T09:05', '2026-12-25', ''])
      eq(`${lang}: 친 날짜`, await E(`${JSON.stringify(C.words)}.map((w) => parseMentionDate(w, new Date(2026, 11, 14)))`), ['2026-12-14', '2026-12-16', '2026-12-12', '2026-12-25', '2026-12-25', '2027-01-03T15:00', '2026-12-25', '2026-03-03', '2026-12-25'])
      eq(`${lang}: 색 명령`, await E(`${JSON.stringify(C.colors)}.map((q) => (withColorSlash(q, {}, [])[0] || {}).hint || '')`), await E("[tt('글자 색'), tt('배경 색'), tt('배경 색'), tt('배경 색'), tt('글자 색 · 배경 색 지우기')]"))
      ok(await W.ev((d) => window.offidia.loadDoc(JSON.stringify(d)), DOC), `${lang}: loadDoc`)
      await W.ev(() => window.offidia.setMode('edit')); await W.w(300)
      for (const q of C.slash) ok(await E(`slashItems(${JSON.stringify(q)}, {}).some((it) => it.label && it.label.includes(${JSON.stringify(C.slash[0])}))`), `${lang}: slash menu finds “${q}”`)
      await W.page.click('[data-edit="b1"]'); await W.page.keyboard.press('End'); await W.page.keyboard.press('Enter'); await W.page.keyboard.type('/'); await W.w(300)
      t = await W.ev(() => (document.querySelector('.slash, .menu') || {}).innerText || '')
      ok(t.length > 20 && !hangulLines(t).length, `${lang}: slash menu has no Hangul`, hangulLines(t).slice(0, 12))
      await W.page.keyboard.press('Escape'); await W.w(150)
      await W.page.click('[data-edit="b1"]'); await W.page.keyboard.press('End'); await W.page.keyboard.type(' @' + C.word); await W.w(250)
      await W.page.keyboard.press('Enter'); await W.w(250)
      const chip = await W.ev(() => [((document.querySelector('[data-edit="b1"] time') || {}).textContent) || null, window.__ev("tt('내일')")])
      eq(`${lang}: @${C.word} → tomorrow chip`, chip[0], chip[1])
      if (lang === 'ro') {
        // 복수형 셋: 1 · 2~19(0 · 101~119) · 20부터는 de
        eq('ro: 복수형', await E("(() => { const k = Object.keys(I18N.ro).find((x) => x.includes('{n}') && I18N.ro[x] && I18N.ro[x].few && / de /.test(I18N.ro[x].other)), v = I18N.ro[k]; return [0, 1, 2, 19, 20, 101, 120].map((n) => { const s = tt(k, { n }); return ['one', 'few', 'other'].find((c) => v[c].replace(/\\{n\\}/g, n) === s) }) })()"), ['few', 'one', 'few', 'few', 'other', 'few', 'other'])
        eq('ro: formatDate', await E("['LL', 'LLLL', 'MMM', 'ddd', 'Do'].map((f) => FX.formatdate([new Date(2026, 11, 25, 15, 5), f]))"), ['25 decembrie 2026', 'vineri, 25 decembrie 2026 15:05', 'dec.', 'Vin', '25'])
      }
      const st = await settingsTexts(W)
      ok(C.lang.test(st.general) && !settingsHangul(st).length, `${lang}: settings window has no Hangul`, settingsHangul(st).slice(0, 12))
      for (const v of ['Board', 'Calendar']) {
        await W.ev((name) => { const e = [...document.querySelectorAll('.db .db-tab')].find((x) => x.textContent.trim() === name); e.click() }, v); await W.w(400)
        t = await W.ev(() => (document.querySelector('.db') || {}).innerText || '')
        ok(!hangulLines(t).length, `${lang}: ${v} view has no Hangul`, hangulLines(t).slice(0, 12))
      }
      ok(!W.errs.length, `${lang}: no console errors`, W.errs)
      await W.ctx.close()
    }
  } finally {
    await br.close()
  }
})()
