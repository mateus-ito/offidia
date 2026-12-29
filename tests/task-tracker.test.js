// 이슈 #35: 새 데이터베이스 창의 '작업 트래커' 템플릿(노션 실측 12-21) · 상태를 체크박스로(보기마다) · 사람 필터의 "나".
const H = require('./lib/harness'), { chromium, ok, eq } = H
H.prep({ 't.html': 'empty+hook' })

const DOC = { format: 'offidia/notes', version: 1, title: 'T', home: 'h', docId: 'doc-tt', people: [{ id: 'u1', name: 'Ann' }, { id: 'u2', name: 'Bo' }], pages: [
  { id: 'h', title: 'Home', icon: '', parent: null, blocks: [{ id: 'b1', type: 'p', html: 'hi' }] },
  { id: 'S', title: 'Src', parent: 'h', blocks: [], db: { props: [{ id: 'title', name: 'Name', type: 'title' }], views: [{ id: 'sv', name: 'T', type: 'table' }] } },
] }

;(async () => {
  const br = await chromium.launch()
  const ctx = await br.newContext({ locale: 'ko-KR', viewport: { width: 1400, height: 950 } })
  await ctx.addInitScript(H.noPicker)
  const page = await ctx.newPage(); page.setDefaultTimeout(6000)
  const errs = H.watchErrors(page)
  await page.goto(H.url('t.html'))
  await page.waitForFunction(() => !!window.offidia)
  const ev = (f, a) => page.evaluate(f, a), x = (s) => ev((s) => window.__ev(s), s), w = (ms = 80) => page.waitForTimeout(ms)
  const doc = () => ev(() => window.offidia.doc())
  try {
    ok(await ev((d) => window.offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
    await ev(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')

    // ---- 새 데이터베이스 창 ----
    await page.click('.side-new'); await page.getByRole('menuitem', { name: '새 데이터베이스' }).click(); await page.waitForSelector('.ndb')
    eq('창: 빈 데이터베이스 · 기존 데이터 소스 · 템플릿(작업 트래커)', await ev(() => ({ starts: [...document.querySelectorAll('.ndb-start b')].map((e) => e.textContent), tpls: [...document.querySelectorAll('.ndb-tpl')].map((e) => e.querySelector('b').textContent + ' / ' + e.querySelector('.faint').textContent) })),
      { starts: ['빈 데이터베이스', '기존 데이터 소스'], tpls: ['작업 트래커 / 나만의 방식으로 작업을 체계적으로 관리하세요.'] })
    // 기존 데이터 소스
    await page.click('.ndb-start.source'); await page.waitForSelector('.menu .item')
    await page.click('.menu .item:has-text("Src")'); await w(200)
    const linked = await ev(() => window.offidia.doc().pages.find((p) => location.hash === '#p/' + p.id))
    ok(linked && !linked.db && !linked.parent && linked.blocks.length === 1 && linked.blocks[0].type === 'database' && linked.blocks[0].db === 'S' && linked.blocks[0].views.length === 1, '기존 데이터 소스: 그 DB를 링크된 보기로 둔 새 페이지', linked)
    ok(await ev(() => !document.querySelector('.ndb')), '창이 닫힌다')

    // 작업 트래커: 1단계
    await page.click('.side-new'); await page.getByRole('menuitem', { name: '새 데이터베이스' }).click(); await page.waitForSelector('.ndb')
    await page.click('.ndb-tpl[data-tpl="tasks"]'); await page.waitForSelector('.ndb-cust')
    const tg = () => ev(() => [...document.querySelectorAll('.ndb-tg')].map((e) => [e.querySelector('.nm').textContent, e.querySelector('.st-sw').getAttribute('aria-checked') === 'true']))
    eq('1단계: 작업 트래커 사용자 지정 · 켜거나 끌 기능', [await ev(() => [document.querySelector('.ndb h2').textContent, document.querySelector('.ndb-lead').textContent]), await tg()],
      [['작업 트래커 사용자 지정', '켜거나 끌 기능을 선택하세요.'], [['우선순위', true], ['작업 유형', true], ['노력 수준', true], ['설명', true], ['업데이트 시간', false], ['기한 경과', false], ['파일 첨부', false]]])
    const cols = () => ev(() => [...document.querySelectorAll('.ndb-pv-table th')].map((e) => e.textContent.trim()))
    eq('미리 보기 열(모든 작업 순서)', await cols(), ['작업 이름', '상태', '담당자', '마감일', '우선순위', '작업 유형', '설명', '노력 수준'])
    await page.click('.ndb-tg[data-k="overdue"] .st-sw'); await page.click('.ndb-tg[data-k="desc"] .st-sw'); await w()
    eq('기한 경과 켜고 설명 끄면 미리 보기도', await cols(), ['작업 이름', '상태', '담당자', '마감일', '우선순위', '작업 유형', '기한 경과', '노력 수준'])
    ok(await ev(() => [...document.querySelectorAll('.ndb-pv-table tr')].slice(1).map((r) => r.children[6].textContent)).then((a) => a[0] === '⏰ 기한 지남' && a[1] === '' && a[2] === ''), '미리 보기: 지난 마감일에 ⏰ 기한 지남')
    // 2단계
    await page.click('.ndb-next'); await w()
    eq('2단계: 표시 방법', [await ev(() => document.querySelector('.ndb-lead').textContent), await tg()], ['원하는 작업 트래커 표시 방법을 선택하세요.', [['모든 작업', true], ['상태별', true], ['내 작업', true], ['체크리스트', false]]])
    await page.click('.ndb-tg[data-k="check"] .st-sw'); await w()
    eq('켠 보기를 미리 보기로(체크리스트: 상태가 체크박스)', await ev(() => ({ tabs: [...document.querySelectorAll('.ndb-pv-tab')].map((e) => [e.textContent.trim(), e.classList.contains('on')]), list: [...document.querySelectorAll('.ndb-pv-list .li input')].map((c) => (c.checked ? 'x' : c.indeterminate ? '-' : ' ')) })),
      { tabs: [['모든 작업', false], ['상태별', false], ['내 작업', false], ['체크리스트', true]], list: ['x', '-', ' '] })
    await page.click('.ndb-back'); await w()
    eq('뒤로: 1단계의 고른 값 그대로', (await tg()).filter((t) => t[1]).map((t) => t[0]), ['우선순위', '작업 유형', '노력 수준', '기한 경과'])
    await page.click('.ndb-next'); await w()
    await page.click('.ndb-next'); await w(250) // 완료
    const D = await doc(), dbp = await ev(() => window.offidia.doc().pages.find((p) => location.hash === '#p/' + p.id))
    ok(dbp && dbp.db && dbp.title === '작업 트래커' && dbp.icon === 'icon:circle-check:green', '완료: 작업 트래커 DB를 만들고 연다', dbp && dbp.title)
    const props = dbp.db.props, pid = (n) => props.find((p) => p.name === n).id
    eq('속성', props.map((p) => [p.name, p.type]), [['작업 이름', 'title'], ['상태', 'status'], ['담당자', 'person'], ['마감일', 'date'], ['우선순위', 'select'], ['작업 유형', 'multi_select'], ['기한 경과', 'formula'], ['노력 수준', 'select']])
    eq('옵션과 색', [props[1].options.map((o) => [o.name, o.color, o.group]), props[4].options.map((o) => [o.name, o.color]), props[5].options.map((o) => [o.name, o.color]), props[7].options.map((o) => [o.name, o.color]), props[1].defaultOption === props[1].options[0].id],
      [[['시작 전', 'default', 'todo'], ['진행 중', 'blue', 'doing'], ['완료', 'green', 'done']], [['높음', 'red'], ['보통', 'yellow'], ['낮음', 'green']], [['🐞 버그', 'orange'], ['💬 기능 요청', 'green'], ['💅 다듬기', 'pink']], [['작게', 'green'], ['보통', 'yellow'], ['크게', 'red']], true])
    const V = dbp.db.views
    eq('보기', V.map((v) => [v.name, v.type]), [['모든 작업', 'table'], ['상태별', 'board'], ['내 작업', 'table'], ['체크리스트', 'list']])
    eq('상태별: 상태로 묶고 담당자 · 우선순위 · 작업 유형만', [V[1].group === pid('상태'), props.filter((p) => p.type !== 'title' && !V[1].hidden.includes(p.id)).map((p) => p.name)], [true, ['담당자', '우선순위', '작업 유형']])
    eq('내 작업: 담당자 ∋ 나, 담당자 · 마감일 · 기한 경과 · 상태', [V[2].filters, (V[2].order || []).map((id) => props.find((p) => p.id === id).name), props.filter((p) => p.type !== 'title' && !V[2].hidden.includes(p.id)).map((p) => p.name)],
      [[{ prop: pid('담당자'), op: 'has', value: 'me' }], ['작업 이름', '담당자', '마감일', '기한 경과', '상태'], ['상태', '담당자', '마감일', '기한 경과']])
    eq('체크리스트: 상태를 체크박스로', [V[3].statusCheck, props.filter((p) => p.type !== 'title' && !V[3].hidden.includes(p.id)).map((p) => p.name)], [[pid('상태')], ['상태']])
    const rows = D.pages.filter((p) => p.parent === dbp.id && !p.tpl), tpl = D.pages.find((p) => p.parent === dbp.id && p.tpl)
    eq('기본 템플릿 신규 작업', [tpl.title, dbp.db.defaultTemplate === tpl.id, tpl.blocks.map((b) => b.type + (b.html ? ':' + b.html : '')).join(' | ')],
      ['신규 작업', true, 'h2:작업 설명 | p:작업에 대한 개요와 관련 상세정보를 제공하세요. | p | h2:하위 작업 | todo | todo | todo | p | h2:지원 파일 | pdf | embed | embed'])
    eq('샘플 행 3', rows.map((r) => [r.title, props[1].options.find((o) => o.id === r.props[pid('상태')]).name]), [['웹사이트 카피 개선', '완료'], ['도움말 센터 및 자주 묻는 질문 업데이트', '진행 중'], ['릴리스 노트 게시', '시작 전']])
    eq('기한 경과 수식', await x(`dbRows(dbPageOf('${dbp.id}')).map((r) => valText(r, dbPageOf('${dbp.id}').db.props.find((p) => p.type === 'formula')))`), ['⏰ 기한 지남', '', ''])
    eq('실행 취소 한 번에 사라진다', await x(`(() => { undo(); const n = !!pageById('${dbp.id}'); redo(); return [n, !!pageById('${dbp.id}')] })()`), [false, true])
    await w(200)

    // ---- 시작하기 띠 ----
    await page.waitForSelector('.db-sample-bar')
    eq('띠: 시작하기 · 샘플 페이지 삭제하기', await ev(() => document.querySelector('.db-sample-bar').textContent), '시작하기샘플 페이지 삭제하기')

    // ---- 상태를 체크박스로(체크리스트 보기) ----
    await page.click(`.db-tab[data-view="${V[3].id}"]`); await w(150)
    const checks = () => ev(() => [...document.querySelectorAll('.db-li .li-ck .st-check')].map((c) => (c.checked ? 'x' : c.indeterminate ? '-' : ' ')))
    eq('체크리스트: 제목 앞 체크박스(완료 ✓ · 진행 중 − · 시작 전 빈 칸)', await checks(), ['x', '-', ' '])
    await page.click('.db-li >> nth=1 >> .st-check'); await w(150)
    eq('− 를 누르면 완료', await checks(), ['x', 'x', ' '])
    await page.click('.db-li >> nth=0 >> .st-check'); await w(150)
    eq('✓ 를 누르면 기본 옵션(시작 전)', [await checks(), await ev((id) => window.offidia.doc().pages.find((p) => p.id === id).props, rows[0].id).then((pr) => props[1].options.find((o) => o.id === pr[pid('상태')]).name)], [[' ', 'x', ' '], '시작 전'])
    ok(await ev(() => !document.querySelector('.db-peek, .peek')), '누르기만 하고 행은 열리지 않는다')
    await x('undo()'); await w(150)
    eq('실행 취소 한 번 = 한 칸', await checks(), ['x', 'x', ' '])
    // 표 보기의 열 메뉴: 다음과 같이 표시
    await page.click(`.db-tab[data-view="${V[0].id}"]`); await w(150)
    await x(`openPropMenu('${dbp.id}', '${pid('상태')}', document.querySelector('.db-th[data-prop="${pid('상태')}"]') || document.querySelector('.db-th'), '${V[0].id}')`); await page.waitForSelector('.dbpop .st-show')
    eq('열 메뉴: 다음과 같이 표시 — 선택 | 체크박스', await ev(() => { const s = document.querySelector('.st-show select'); return [document.querySelector('.st-show .lb').textContent, [...s.options].map((o) => o.textContent), s.value] }), ['다음과 같이 표시', ['선택', '체크박스'], 'select'])
    await page.selectOption('.st-show select', 'checkbox'); await w(150)
    ok(await ev((pid) => document.querySelectorAll(`.db-td[data-prop="${pid}"] .st-check`).length === 3, pid('상태')), '표: 상태 칸이 체크박스로')
    await page.keyboard.press('Escape'); await w()
    await page.click(`.db-td[data-prop="${pid('상태')}"] >> nth=2 >> .st-check`); await w(150)
    ok(await ev(() => !document.querySelector('.dbpop')) && await ev((a) => window.offidia.doc().pages.find((p) => p.id === a[0]).props[a[1]] === a[2], [rows[2].id, pid('상태'), props[1].options[2].id]), '표의 체크박스: 옵션 창 없이 완료로')
    eq('보기마다: 상태별(보드)은 그대로 알약', await x(`statusAsCheck(viewOf('${dbp.id}', '${V[1].id}'), propById(dbPageOf('${dbp.id}'), '${pid('상태')}'))`), false)
    eq('정리: 상태가 아닌 속성은 버린다', await x(`(() => { const v = { statusCheck: ['${pid('상태')}', '${pid('우선순위')}', 'zz'] }; dbViewFix(dbPageOf('${dbp.id}').db, v); return v.statusCheck })()`), [pid('상태')])

    // ---- 나 ----
    await page.click(`.db-tab[data-view="${V[2].id}"]`); await w(150)
    await x(`commit(() => { const d = dbPageOf('${dbp.id}'); const rs = dbRows(d); rs[0].props['${pid('담당자')}'] = ['u1']; rs[1].props['${pid('담당자')}'] = ['u2']; rs[2].props['${pid('담당자')}'] = ['u1', 'u2'] })`); await w(150)
    const shown = () => ev(() => [...document.querySelectorAll('.db-tr[data-row]')].map((e) => e.querySelector('.db-td.title .tv').textContent.trim()))
    eq('나를 정하지 않음: 행 없음 + 안내', [await shown(), await ev(() => { const e = document.querySelector('.db-me-hint'); return e && e.textContent })], [[], '이 보기는 “나”로 거릅니다. 이 브라우저에서 내가 어느 구성원인지 정하세요.나 정하기…'])
    await page.click('.db-me-hint button'); await page.waitForSelector('.st-row[data-key="me"] select')
    eq('설정 › 이 문서 › 일반 › 구성원 › 나', await ev(() => { const s = document.querySelector('.st-row[data-key="me"] select'); return [[...s.options].map((o) => o.textContent), s.value] }), [['정하지 않음', 'Ann', 'Bo'], ''])
    await page.selectOption('.st-row[data-key="me"] select', 'u2'); await w(150)
    eq('브라우저에 문서별로 적는다(문서에는 없음)', [await ev(() => localStorage.getItem('offidia:me:doc-tt')), 'me' in (await doc())], ['"u2"', false])
    await page.keyboard.press('Escape'); await w(200)
    eq('나 = Bo: Bo가 담당자인 행', await shown(), ['도움말 센터 및 자주 묻는 질문 업데이트', '릴리스 노트 게시'])
    ok(await ev(() => !document.querySelector('.db-me-hint')), '안내가 사라진다')
    ok(/담당자.*나/.test(await ev(() => document.querySelector('.db-chips, .db-filter-rules') ? document.querySelector('.db-chips, .db-filter-rules').textContent : '')), '필터 칩: 담당자 … 나')
    await x(`addRow('${dbp.id}', '${V[2].id}')`); await w(150)
    eq('내 작업 보기에서 만든 행: 담당자 = 나', await ev((a) => window.offidia.doc().pages.filter((p) => p.parent === a[0] && !p.tpl).pop().props[a[1]], [dbp.id, pid('담당자')]), ['u2'])
    await x(`(() => { setMe('u1') })()`); await w(150)
    eq('나를 바꾸면 바로', (await shown()).filter((t) => t !== ''), ['웹사이트 카피 개선', '릴리스 노트 게시'])

    // ---- 시작하기 띠: 샘플 페이지 삭제하기 ----
    await page.click(`.db-tab[data-view="${V[0].id}"]`); await w(150)
    await page.click('.db-sample-bar .xb'); await w(200)
    eq('샘플 행만 휴지통으로(새로 만든 행은 남는다), 띠 사라짐', [await x(`dbRows(dbPageOf('${dbp.id}')).length`), await ev(() => !!document.querySelector('.db-sample-bar')), (await doc()).pages.find((p) => p.id === dbp.id).db.sampleRows || null], [1, false, null])
    await x('undo()'); await w(150)
    eq('실행 취소 한 번에 되돌아온다', [await x(`dbRows(dbPageOf('${dbp.id}')).length`), await ev(() => !!document.querySelector('.db-sample-bar'))], [4, true])
    ok(!errs.length, 'no console errors', errs.slice(0, 5))
  } finally { await br.close() }
})().catch((e) => { console.error(e); process.exit(1) })
