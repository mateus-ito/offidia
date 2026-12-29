// 이슈 #54: 목록 보기에서 제목 자리 바꾸기 — 속성 표시의 제목 줄을 끌면 목록에서도 제목 앞뒤의 속성이 갈린다
const { ok, boot, full } = require('./lib/db-full-env')
;(async () => {
  const t = await boot()
  const { page, E, J, w8 } = t
  await t.load(full(), '#p/D')
  await E(`commit(() => { const v = viewOf('D','v4'); v.hidden = dbPageOf('D').db.props.filter((p) => !['title','st','dt','num'].includes(p.id)).map((p) => p.id) }); DBUI.view.set('D','v4'); renderAll()`); await w8(200)
  // 행 안에서 화면 왼쪽부터 놓인 차례
  const layout = (id) => J(`(() => { const li = document.querySelector('.db-li[data-row="${id}"]'); return [...li.querySelectorAll('.lt, .lp > .cp')].map((e) => [e.getBoundingClientRect().left, e.matches('.lt') ? 'title' : e.className.replace(/.*t-/, '')]).sort((a, b) => a[0] - b[0]).map((x) => x[1]).join() })()`)
  const ptogs = () => page.$$eval('.dbpop .ptog', (els) => els.map((e) => e.dataset.prop))
  const drag = async (from, to, top) => {
    const a = await page.locator(`.dbpop .ptog[data-prop="${from}"] .grip`).boundingBox(), r = page.locator(`.dbpop .ptog[data-prop="${to}"]`), b = await r.boundingBox()
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down()
    await page.mouse.move(b.x + 40, b.y + b.height * (top ? 0.2 : 0.8), { steps: 5 }); await page.mouse.up(); await w8(200)
  }
  ok(await layout('r1') === 'title,status,date,number', 'default: title first', await layout('r1'))

  await E(`openViewSettings('D', 'v4', document.querySelector('.db-tab, .db-list'), 'visibility')`); await w8(200)
  ok((await ptogs())[0] === 'title', 'visibility panel lists the title', await ptogs())
  ok(await page.$eval('.dbpop .ptog[data-prop="title"] input', (e) => e.checked && e.disabled), 'title cannot be hidden')
  // 표시된/숨긴 속성으로 나뉜 목록(이슈 #53)에서도 제목은 숨지 않는다
  const hidden = () => J(`viewOf('D','v4').hidden`)
  const h0 = await hidden(), firstHid = await page.$eval('.dbpop .ptog[data-shown=""]', (e) => e.dataset.prop)
  await drag('title', firstHid, false)
  ok((await ptogs()).slice(0, 4).join() === 'st,dt,num,title' && (await hidden()).join() === h0.join(), 'title dropped on the hidden group stays shown, last of the shown ones', [await ptogs(), await hidden()])
  await E(`popCommit(() => { delete viewOf('D','v4').order })`); await w8(150)
  await page.click('.dbpop .pvis-all[data-all="hide"]'); await w8(150)
  ok(await layout('r1') === 'title' && !(await hidden()).includes('title'), 'hide all keeps the title', await hidden())
  ok(!(await page.$('.dbpop .pvis-all[data-all="hide"]')) && await page.$('.dbpop .ptog[data-prop="title"][data-shown="1"]'), 'only the title left: no hide-all button')
  await drag('num', 'title', true)
  ok(await layout('r1') === 'number,title', 'hidden property dropped above the title shows on its left', await layout('r1'))
  await E(`popCommit(() => { const v = viewOf('D','v4'); delete v.order; v.hidden = ${JSON.stringify(h0)} })`); await w8(150)
  await drag('title', 'dt', false)
  ok((await ptogs()).slice(0, 4).join() === 'st,dt,title,num', 'panel: title dragged after the date', await ptogs())
  ok(await layout('r1') === 'status,date,title,number', 'list: properties before the title are on its left', await layout('r1'))
  ok(await layout('r6') === 'title,number', 'list: row without those values', await layout('r6'))
  const w = await J(`(() => { const li = document.querySelector('.db-li[data-row="r1"]'); return [li.querySelector('.lt').offsetWidth / li.offsetWidth, li.scrollWidth <= li.clientWidth] })()`)
  ok(w[0] > 0.3 && w[1], 'title keeps room between the two sides', w)
  await drag('st', 'title', false)
  ok(await layout('r1') === 'date,title,status,number', 'a property can move past the title', await layout('r1'))
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await E(`closePop(); undo()`); await w8(150)
  ok(await layout('r1') === 'status,date,title,number', 'undo', await layout('r1'))

  // 저장·다시 읽기 뒤에도 그대로
  await t.load(await J(`JSON.parse(JSON.stringify(S.doc))`), '#p/D'); await E(`DBUI.view.set('D','v4'); renderAll()`); await w8(200)
  ok(await layout('r1') === 'status,date,title,number', 'kept after reload', await layout('r1'))

  // 제목이 없는 순서(제목 자리를 정한 적 없음)면 맨 앞, 상태 체크박스는 제목이 어디 있든 줄 맨 앞
  await E(`commit(() => { viewOf('D','v4').order = ['num','dt'] })`); await w8(150)
  ok(await layout('r1') === 'title,number,date,status', 'order without the title: title first', await layout('r1'))
  await E(`commit(() => { const v = viewOf('D','v4'); v.order = ['num','st','dt','title']; v.statusCheck = ['st'] })`); await w8(150)
  ok(await layout('r1') === 'number,date,title', 'title last', await layout('r1'))
  ok(await J(`document.querySelector('.db-li[data-row="r1"] .li-ck').getBoundingClientRect().left < document.querySelector('.db-li[data-row="r1"] .lp.pre').getBoundingClientRect().left`), 'status checkbox leads the row')

  // 다른 보기의 속성 표시에는 제목이 없다
  await E(`openViewSettings('D', 'v3', document.querySelector('.db-tab, .db-list'), 'visibility')`); await w8(200)
  const g = await ptogs()
  ok(g.length > 0 && !g.includes('title'), 'gallery panel: no title row', g)
  await t.done()
})().catch((e) => { console.error(e); process.exit(1) })
