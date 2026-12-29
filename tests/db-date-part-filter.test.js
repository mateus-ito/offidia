// 날짜 필터의 시작일 · 종료일 고르기(이슈 #51). 기대값은 노션에서 같은 표로 확인한 결과다(2026-12-26)
const H = require('./lib/harness'), { chromium, ok } = H
const fs = require('fs'), path = require('path')
const COPY = path.resolve(H.dir, 'copy-date-part.html')
fs.copyFileSync(H.TARGET, COPY)
const cond = (op, part, value = '2026-12-10') => ({ prop: 'd', op, value, ...(part ? { part } : null) })
const doc = {
  format: 'offidia/notes', version: 1, docId: 'dp', title: 'T', home: 'home',
  pages: [
    { id: 'home', title: 'Home', parent: null, blocks: [{ id: 'b1', type: 'p', html: 'hi' }] },
    { id: 'db1', title: 'DB', parent: 'home', blocks: [], db: {
      props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'd', name: 'Do', type: 'date' }, { id: 'c', name: 'Made', type: 'created_time' }, { id: 't', name: 'Memo', type: 'text' },
        { id: 'go', name: 'Go', type: 'button', label: 'Go', action: { steps: [{ id: 's1', type: 'edit', target: 'db', db: 'db1', where: [cond('on_before', 'end')], sets: [{ prop: 't', value: 'hit' }] }] } }],
      views: [{ id: 'v1', name: 'Table', type: 'table', sorts: [], filters: [cond('on_before')], hidden: [], widths: {} }] } },
    ...[['A', '2026-12-01/2026-12-05'], ['B', '2026-12-08/2026-12-15'], ['C', '2026-12-20/2026-12-25'], ['D', '2026-12-10'], ['E', '']]
      .map(([id, d]) => ({ id: 'r' + id, title: id, parent: 'db1', blocks: [], props: d ? { d } : {}, created: '2026-12-01T00:00:00.000Z' })),
  ], assets: {},
}
;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1300, height: 900 } })
  const errs = []
  page.on('pageerror', (e) => errs.push(e.message))
  await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; try { delete Window.prototype.showOpenFilePicker; delete Window.prototype.showSaveFilePicker } catch {} })
  await page.goto('file:///' + COPY.replace(/\\/g, '/'))
  await page.waitForFunction(() => window.offidia)
  const load = async (filters) => { const d = JSON.parse(JSON.stringify(doc)); if (filters) d.pages[1].db.views[0].filters = filters; ok(await page.evaluate((x) => window.offidia.loadDoc(x), d), 'loadDoc'); await page.evaluate(() => { location.hash = '#p/db1' }); await page.waitForSelector('.db-table') }
  const D = () => page.evaluate(() => window.offidia.doc())
  const filters = async () => (await D()).pages.find((p) => p.id === 'db1').db.views[0].filters
  const rows = () => page.evaluate(() => [...document.querySelectorAll('.db-tr[data-row]')].map((r) => r.dataset.row.slice(1)).join(''))
  const is = (got, want, name) => ok(JSON.stringify(got) === JSON.stringify(want), name, got)

  // --- 1. 판정: part 없음 = 예전 그대로, start · end = 그 날짜만(끝이 없으면 시작일)
  const want = {
    '': { is: 'BD', before: 'AB', after: 'BC', on_before: 'ABD', on_after: 'BCD' },
    start: { is: 'D', before: 'AB', after: 'C', on_before: 'ABD', on_after: 'CD' },
    end: { is: 'D', before: 'A', after: 'BC', on_before: 'AD', on_after: 'BCD' },
  }
  for (const [part, ops] of Object.entries(want)) for (const [op, w] of Object.entries(ops)) { await load([cond(op, part)]); is(await rows(), w, `${part || 'whole'} ${op}`) }
  await load([{ group: 'or', items: [cond('is', 'end', '2026-12-05'), cond('is', 'start', '2026-12-20')] }])
  is(await rows(), 'AC', 'inside a group')
  is((await filters())[0].items.map((f) => f.part), ['end', 'start'], 'group keeps part')
  await load([cond('empty', 'end', '')]); is(await rows(), 'E', 'empty ignores part')
  await load([{ ...cond('on_before'), part: 'junk' }]); is(await filters(), [cond('on_before')], 'unknown part dropped')

  // --- 2. 화면
  await load(); await page.evaluate(() => window.offidia.setMode('edit'))
  await page.waitForSelector('.db-filter-add'); await page.click('.db-filter-rules .db-chip')
  const part = page.locator('.dbpop .fpart')
  is(await part.inputValue(), '', 'old filter shows the entire range')
  is(await part.locator('option').evaluateAll((l) => l.map((o) => o.value)), ['start', 'end', ''], 'three choices')
  await part.selectOption('end')
  is([await rows(), await filters()], ['AD', [cond('on_before', 'end')]], 'pick end')
  const chip = await page.locator('.db-filter-rules .db-chip').first().textContent()
  ok(/^Do \(.+\):/.test(chip), 'chip names the end date', chip)
  await part.selectOption('')
  is(await filters(), [cond('on_before')], 'back to the entire range')
  await page.waitForTimeout(400)
  const ys = await page.locator('.dbpop .fcond > *').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().top)))
  ok(Math.max(...ys) - Math.min(...ys) < 15, 'controls stay on one line', ys)
  await page.screenshot({ path: path.join(H.dir, 'filter.png') })
  const sel = page.locator('.dbpop .fcond select')
  await sel.nth(2).selectOption('empty'); is(await part.count(), 0, 'hidden for empty')
  await sel.first().selectOption('c'); is(await part.count(), 0, 'hidden for created time')
  await sel.first().selectOption('t'); is(await part.count(), 0, 'hidden for text')
  await sel.first().selectOption('d')
  is([await part.inputValue(), (await filters())[0]], ['start', { prop: 'd', op: 'is', value: '', part: 'start' }], 'new date condition starts at the start date')
  // 속성 검색(이슈 #52)으로 골라도 같다 · 시작일/종료일 칸에는 검색 칸이 없다
  await sel.first().selectOption('t')
  await sel.first().click(); await page.waitForSelector('.menu-sel .lay-q'); await page.keyboard.type('do'); await page.keyboard.press('Enter')
  await part.waitFor()
  is((await filters())[0], { prop: 'd', op: 'is', value: '', part: 'start' }, 'picked by searching: starts at the start date too')
  await part.click(); await page.waitForSelector('.menu-sel')
  is([await page.locator('.menu-sel .item').count(), await page.locator('.menu-sel .lay-q').count()], [3, 0], 'start/end picker has no search box')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  // --- 3. 버튼의 페이지 조건
  await load([]); await page.locator('.db-tr[data-row="rE"] .db-btn').click()
  await page.waitForFunction(() => window.offidia.doc().pages.some((p) => p.props && p.props.t === 'hit'))
  is((await D()).pages.filter((p) => p.props && p.props.t === 'hit').map((p) => p.title).join(''), 'AD', 'button condition uses the end date')
  is(errs, [], 'no page errors')
  await browser.close()

  // --- 4. AI 도구: 쓰기 · 읽기 · 버튼 조건
  const T = await H.open({ kind: 'empty+hook', edit: true })
  is(await T.page.evaluate((d) => window.offidia.loadDoc(d), doc), true, 'ai: loadDoc')
  const ev = (x) => T.page.evaluate((x) => window.__ev(x), x)
  const f = (o) => `aiFilters(dbPageOf('db1'), [${JSON.stringify({ property: 'Do', operator: 'before', value: '2026-12-10', ...o })}], 1)`
  is(await ev(f({ part: 'end' })), [cond('before', 'end')], 'ai: part is written')
  is(await ev(f({})), [cond('before')], 'ai: omitted = entire range')
  is(await ev(`aiFilterInfo(dbPageOf('db1'), ${f({ part: 'end' })})`), [{ property: 'Do', operator: 'before', part: 'end', value: '2026-12-10' }], 'ai: part is read back')
  is(await ev(`aiButtonWhere({ property: 'Do', op: 'is', value: '2026-12-10', part: 'start' }, dbPageOf('db1').db.props, 'where')`), cond('is', 'start'), 'ai: button condition')
  ok(/part must be/.test(await ev(`(() => { try { ${f({ part: 'mid' })}; return '' } catch (e) { return e.message } })()`)), 'ai: wrong part is refused')
  await T.browser.close()
})().catch((e) => { ok(false, 'crash', e.stack); process.exit(1) })
