// 휴지통(삭제 · 복원 · 영구 삭제) · 페이지 템플릿 · 버전 기록
const H = require('./lib/harness'), { chromium, ok } = H
H.prep({'empty.html':'empty','copy.html':'full'})
const fs = require('fs'), path = require('path'), os = require('os')
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const DOC = { format: 'offidia/notes', version: 1, docId: 'test-w06', title: 'T', home: 'pA', pages: [
  { id: 'pA', title: 'Alpha', icon: '', parent: null, blocks: [
    { id: 'a1', type: 'p', html: 'alpha text <a href="#p/pC" data-page="pC">Charlie</a>' },
    { id: 'a2', type: 'page', page: 'pC' },
    { id: 'a3', type: 'database', db: 'db1' },
    { id: 'a4', type: 'p', html: 'tail' },
  ] },
  { id: 'pC', title: 'Charlie', icon: '🍀', parent: 'pA', comments: [{ id: 'cm1', block: 'c1', items: [{ id: 'ci1', text: 'note', created: '2026-01-01T00:00:00.000Z' }] }], blocks: [
    { id: 'c1', type: 'p', html: 'charlie body zebraword' },
    { id: 'c2', type: 'image', src: 'asset:imgC', caption: '' },
    { id: 'c3', type: 'page', page: 'pD' },
    { id: 'c4', type: 'p', html: 'see <a href="#p/pD" data-page="pD">Delta</a>' },
  ] },
  { id: 'pD', title: 'Delta', icon: '', parent: 'pC', blocks: [{ id: 'd1', type: 'p', html: 'delta body' }] },
  { id: 'db1', title: 'Tasks', icon: '', parent: 'pA', blocks: [], db: { props: [{ id: 'title', name: '이름', type: 'title' }, { id: 'n', name: 'N', type: 'number' }], views: [{ id: 'v1', name: '표', type: 'table', calc: { n: 'sum' } }] } },
  { id: 'r1', title: 'row1', icon: '', parent: 'db1', props: { n: 1 }, blocks: [] },
  { id: 'r2', title: 'row2', icon: '', parent: 'db1', props: { n: 2 }, blocks: [] },
  { id: 'r3', title: 'row3', icon: '', parent: 'db1', props: { n: 4 }, blocks: [] },
  { id: 'pB', title: 'Beta', icon: '', parent: null, fav: 1, blocks: [
    { id: 'b1', type: 'p', html: 'beta one' }, { id: 'b2', type: 'p', html: 'beta two' }, { id: 'b3', type: 'p', html: 'mention <a href="#p/pC" data-page="pC">Charlie</a>' },
  ] },
], assets: { imgC: PNG } }
;(async () => {
  const br = await chromium.launch()
  try {
    const ctx = await br.newContext({ viewport: { width: 1400, height: 950 } })
    await ctx.addInitScript(() => { delete window.showOpenFilePicker; try { delete Window.prototype.showOpenFilePicker } catch {} })
    const page = await ctx.newPage(); page.setDefaultTimeout(5000)
    const errs = []
    page.on('pageerror', (e) => errs.push('pageerror: ' + e.message))
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|favicon|CORS/i.test(m.text())) errs.push('console: ' + m.text()) })
    const URL = 'file:///' + path.join(H.dir, 'empty.html').replace(/\\/g, '/')
    const ev = (f, a) => page.evaluate(f, a)
    const w = (ms = 200) => page.waitForTimeout(ms)
    const doc = () => ev(() => offidia.doc())
    const ids = async () => (await doc()).pages.map((p) => p.id)
    const hash = () => ev(() => decodeURIComponent(location.hash))
    const goto = async (id) => { await ev((i) => { location.hash = '#p/' + i }, id); await w(250) }
    const shot = (n) => page.screenshot({ path: path.join(H.dir, n + '.png') })
    const parseSerialized = async () => ev(() => { const html = offidia.serialize(); const i = html.indexOf('id="offidia-doc">') + 17, j = html.indexOf('</scr' + 'ipt>', i); return JSON.parse(html.slice(i, j)) })
    await page.goto(URL)
    ok(await ev((d) => offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
    await ev(() => offidia.setMode('view'))
    await goto('r1')
    const more = page.locator('.topbar .tb-btn[title="더 보기"]')
    const moveToTrash = page.locator('.more-menu .item', { hasText: '휴지통으로' })
    await more.click()
    ok(await moveToTrash.count() === 0, 'view mode hides move to trash')
    await page.keyboard.press('Escape')
    await ev(() => offidia.setMode('edit')); await w()
    await more.click()
    await moveToTrash.click()
    ok(await hash() === '#p/db1' && await ev(() => offidia.isTrashed('r1') && !offidia.isTrashed('r2')), 'page menu trashes the current row and returns to its database')
    await page.click('.toast .toast-act')
    ok((await doc()).pages.some((p) => p.id === 'r1' && p.parent === 'db1'), 'undo restores the row to its database')
    await goto('pA')

    // ---------- 휴지통: 사이드바 메뉴로 삭제 ----------
    if (!(await page.$('.tree .tnode[data-id="pC"]'))) { await page.click('.tree .tnode[data-id="pA"] .tw'); await w() }
    await page.hover('.tree .tnode[data-id="pC"]'); await page.click('.tree .tnode[data-id="pC"] .ta button[title="페이지 메뉴"]'); await w()
    ok(await page.$$eval('.menu .mi, .menu [role=menuitem], .menu div', (els) => els.some((e) => e.textContent.trim().startsWith('🧩') || e.textContent.includes('페이지 템플릿으로 저장'))), 'page menu has 템플릿으로 저장')
    await page.getByText('삭제', { exact: true }).last().click(); await w(300)
    let d = await doc()
    ok(!d.pages.some((p) => p.id === 'pC' || p.id === 'pD') && d.trash && d.trash.length === 1 && d.trash[0].pages.length === 2 && d.trash[0].from === 'pA' && !!d.trash[0].at, 'page+subpage moved to trash (no modal)', d.trash)
    ok(!(await page.$('.modal-back')), 'no confirm modal')
    ok(await ev(() => { const t = document.querySelector('.toast'); return !!t && !t.hidden && !!t.querySelector('.toast-act') }), 'toast with 되돌리기')
    ok(await ev(() => offidia.isTrashed('pC') && offidia.isTrashed('pD') && !offidia.isTrashed('pA') && !offidia.livePages().includes('pC')), 'isTrashed / livePages')
    ok(!(await page.$('.tree .tnode[data-id="pC"]')), 'tree hides trashed')
    ok(await ev(() => { const a = document.querySelector('[data-edit="a1"] a[data-page]'); return !!a && a.classList.contains('missing') }), 'mention marked missing')
    ok(await ev(() => document.querySelector('.blk[data-id="a2"]').textContent.includes('삭제된 페이지')), 'page block shows 삭제된 페이지', await ev(() => document.querySelector('.blk[data-id="a2"]').textContent))
    await page.keyboard.press('Control+p'); await page.keyboard.type('zebraword'); await w(150)
    ok(await ev(() => [...document.querySelectorAll('.search .res')].every((e) => !e.textContent.includes('Charlie'))), 'search excludes trashed')
    await page.keyboard.press('Escape'); await w(100)
    // mention candidates
    await page.click('[data-edit="a4"]'); await page.keyboard.press('End'); await page.keyboard.type(' @Char'); await w(200)
    ok(await ev(() => { const m = document.querySelector('.menu'); return !m || !/Charlie/.test([...m.querySelectorAll('.mi,[data-i],div')].filter((e) => !e.textContent.includes('새 페이지')).map((e) => e.textContent).join('|').replace(/“Char” 새 페이지/g, '')) }), 'mention candidates exclude trashed')
    for (let i = 0; i < 6; i++) await page.keyboard.press('Backspace'); await w(1200)
    ok((await doc()).pages.find((p) => p.id === 'pA').blocks.map((b) => b.id + (b.html || '')).join().endsWith('a4tail'), 'a4 intact', (await doc()).pages.find((p) => p.id === 'pA').blocks.map((b) => b.id + ':' + b.html))
    // serialize round trip
    let sd = await parseSerialized()
    ok(sd.trash && sd.trash[0].pages[0].id === 'pC' && sd.assets && sd.assets.imgC, 'serialized: trash + asset kept', Object.keys(sd))
    ok(Object.keys(sd).indexOf('trash') > Object.keys(sd).indexOf('pages'), 'trash written after pages')
    ok(await ev(() => { const a = offidia.docText(); const html = offidia.serialize(); return html.includes(a) }), 'serialize contains docText')
    // direct address → banner, read-only
    await goto('pC')
    ok((await hash()) === '#p/pC' && !!(await page.$('.page .x-banner')), 'trash view banner', await hash())
    ok(await ev(() => !document.querySelector('.page [contenteditable="true"], .page [contenteditable="plaintext-only"]') && document.querySelector('.page .x-ro').textContent.includes('zebraword')), 'trash view read-only with content')
    await shot('s-trashview')
    // ⋯ menu in trash view
    await page.click('.topbar .tb-btn[title="더 보기"]'); await w(150)
    ok(await ev(() => document.querySelector('.menu').textContent.includes('휴지통에 있는 페이지') && document.querySelector('.menu').textContent.includes('복원')), 'trash view more menu')
    await page.keyboard.press('Escape'); await w(100)
    // typing does nothing
    const before = await ev(() => offidia.docText())
    await page.keyboard.type('zzz'); await w(200)
    ok(before === (await ev(() => offidia.docText())), 'typing in trash view changes nothing')
    // restore from banner
    await page.click('.x-banner button.primary'); await w(300)
    d = await doc()
    const order = d.pages.map((p) => p.id)
    ok(!d.trash && order.includes('pC') && order.includes('pD') && d.pages.find((p) => p.id === 'pC').parent === 'pA' && order.indexOf('pC') === order.indexOf('pA') + 1, 'restored to original place', order)
    ok(d.pages.find((p) => p.id === 'pC').comments && d.pages.find((p) => p.id === 'pC').comments.length === 1, 'comments survive trash round trip')
    ok(!(await page.$('.page .x-banner')) && (await hash()) === '#p/pC', 'restored page shown live')
    // undo restore → back in trash; redo
    await page.keyboard.press('Control+z'); await w(300)
    d = await doc(); ok(d.trash && d.trash.length === 1 && !d.pages.some((p) => p.id === 'pC'), 'undo of restore puts it back in trash')
    await page.keyboard.press('Control+Shift+z'); await w(300)
    d = await doc(); ok(!d.trash && d.pages.some((p) => p.id === 'pC'), 'redo restore')

    // ---------- 되돌리기 토스트 ----------
    await goto('pA')
    await ev(() => offidia.trash.add('pC')); await w(200)
    await page.click('.toast .toast-act'); await w(300)
    d = await doc(); ok(!d.trash && d.pages.some((p) => p.id === 'pD'), 'toast 되돌리기 restores')
    // ---------- 부모가 없으면 최상위 ----------
    await ev(() => offidia.trash.add('pD')); await ev(() => offidia.trash.add('pC')); await w(200)
    d = await doc(); const eD = d.trash.find((t) => t.root === 'pD')
    await ev((id) => offidia.trash.restore(id), eD.id); await w(200)
    d = await doc(); ok(d.pages.find((p) => p.id === 'pD').parent === null, 'orphan restore goes to top level')
    // trash panel UI
    await page.click('.ws-name'); await page.click('.doc-menu .item:has-text("휴지통…")'); await w(200)
    ok(await ev(() => document.querySelectorAll('.modal.xp .xp-row').length === 1 && document.querySelector('.modal.xp .xp-row').textContent.includes('Charlie') && document.querySelector('.modal.xp .xp-row').textContent.includes('원래 위치: Alpha')), 'trash panel lists entry with origin', await ev(() => document.querySelector('.modal.xp').textContent))
    await shot('s-trash')
    await page.fill('.modal.xp input[type=search]', 'nomatch'); await w(100)
    ok(await ev(() => document.querySelectorAll('.modal.xp .xp-row').length === 0), 'trash search filters')
    await page.fill('.modal.xp input[type=search]', 'zebraword'); await w(100)
    ok(await ev(() => document.querySelectorAll('.modal.xp .xp-row').length === 1), 'trash search by content')
    // permanent delete: add a version first so we can see history cleanup
    await page.click('.modal.xp .xp-row .xb.danger'); await w(200)
    await page.click('.modal-back:last-of-type .modal .acts button.danger'); await w(300)
    d = await doc(); sd = await parseSerialized()
    ok(!d.trash && !sd.trash && !(sd.assets && sd.assets.imgC), 'purge: gone, asset dropped from file', Object.keys(sd))
    await page.keyboard.press('Escape'); await w(100)
    // undo purge + undo... bring back for later
    await page.keyboard.press('Control+z'); await w(200)
    d = await doc(); ok(d.trash && d.trash.length === 1, 'undo purge')
    await ev((id) => offidia.trash.restore(id), d.trash[0].id); await w(200)
    await ev(() => offidia.trash.add('pD')); await w(100)
    d = await doc(); await ev((id) => offidia.trash.restore(id), d.trash[0].id); await w(200)

    // ---------- DB 행 ----------
    await goto('pA')
    const sum = () => ev(() => { const el = document.querySelector('.db[data-db="db1"]'); return el ? el.textContent : '' })
    ok(/7/.test(await sum()), 'calc sum 7 before', (await sum()).slice(-80))
    for (const r of ['r1', 'r2']) { await page.hover(`.db[data-db="db1"] .db-tr[data-row="${r}"]`); await page.click(`.db[data-db="db1"] .db-tr[data-row="${r}"] .db-ck input`, { force: true }).catch((e) => console.log('ck fail', e.message.slice(0, 80))) }
    await w(150)
    const selN = await ev(() => document.querySelector('.db-selbar') ? document.querySelector('.db-selbar').textContent : '')
    if (/2개/.test(selN)) { await page.click('.db-selbar button.danger'); await w(300) } else { H.bump(); console.log('FAIL row select via checkbox (' + selN + ')') }
    d = await doc()
    ok(d.trash && d.trash.length === 2 && d.pages.filter((p) => p.parent === 'db1').length === 1, 'rows to trash (one entry each)', d.trash && d.trash.map((t) => t.root))
    ok(!/7/.test((await sum()).slice(-40)) , 'calc excludes trashed rows', (await sum()).slice(-80))
    ok(await ev(() => document.querySelector('.toast').textContent.includes('2개 행')), 'bulk toast')
    await page.click('.toast .toast-act'); await w(300)
    d = await doc()
    ok(!d.trash && d.pages.filter((p) => p.parent === 'db1').map((p) => p.id).join() === 'r1,r2,r3', 'rows restored in order', d.pages.filter((p) => p.parent === 'db1').map((p) => p.id))
    // delete the DB's host page → rows included
    await ev(() => offidia.trash.add('db1')); await w(200)
    d = await doc(); ok(d.trash[0].pages.length === 4, 'db + rows in one entry')
    ok(await ev(() => document.querySelector('.blk[data-id="a3"]').textContent.includes('삭제된 데이터베이스')), 'db block shows 삭제된 데이터베이스')
    await goto('db1'); ok(await ev(() => !!document.querySelector('.x-banner') && document.querySelector('.page').textContent.includes('row2')), 'trashed db view lists rows')
    await ev((id) => offidia.trash.restore(id), d.trash[0].id); await w(200)

    // ---------- 템플릿 ----------
    await goto('pA')
    const tplId = await ev(() => offidia.templates.saveFrom('pA')); await w(200)
    d = await doc()
    const T = d.templates[0]
    ok(d.templates.length === 1 && T.name === 'Alpha' && T.pages.length === 6, 'saved template with subtree', T && T.pages.length)
    const liveIds = new Set(d.pages.flatMap((p) => [p.id, ...p.blocks.map((b) => b.id)]))
    ok(T.pages.every((p) => !liveIds.has(p.id) && p.blocks.every((b) => !liveIds.has(b.id))), 'template ids are fresh')
    ok(T.pages.every((p) => !p.comments && !p.fav), 'template has no comments/fav')
    const n0 = d.pages.length
    const newId = await ev((id) => offidia.templates.create(id), tplId); await w(300)
    d = await doc()
    const np = d.pages.find((p) => p.id === newId), kids = d.pages.filter((p) => p.parent === newId)
    const ndb = kids.find((p) => p.db), nC = kids.find((p) => p.title === 'Charlie')
    ok(d.pages.length === n0 + 6 && np && np.parent === null && ndb && nC, 'instantiated subtree', [d.pages.length, n0])
    ok(np.blocks.find((b) => b.type === 'database').db === ndb.id && np.blocks.find((b) => b.type === 'page').page === nC.id && np.blocks[0].html.includes(`#p/${nC.id}"`), 'internal links remapped', np.blocks)
    ok(d.pages.filter((p) => p.parent === ndb.id).length === 3, 'db rows cloned')
    ok(nC.blocks.find((b) => b.type === 'image').src === 'asset:imgC' && !nC.comments, 'asset ref kept, comments stripped')
    ok((await hash()) === '#p/' + newId, 'opened new page')
    const again = await ev((id) => offidia.templates.create(id), tplId); await w(200)
    d = await doc(); ok(new Set(d.pages.map((p) => p.id)).size === d.pages.length && new Set(d.pages.flatMap((p) => p.blocks.map((b) => b.id))).size === d.pages.flatMap((p) => p.blocks).length, 'all ids unique after 2nd instantiate')
    await ev((id) => offidia.trash.add(id), again); await w(100)
    // builtin + UI panel
    await page.click('.ws-name'); await page.click('.doc-menu .item:has-text("페이지 템플릿…")'); await w(200)
    ok(await ev(() => { const t = document.querySelector('.modal.xp').textContent; return ['회의록', '할 일 목록', '일기', '프로젝트 계획', '읽기 목록'].every((x) => t.includes(x)) && !!document.querySelector('.modal.xp .xp-name') }), 'template panel: mine + builtins')
    await shot('s-templates')
    await page.click('.modal.xp .xp-row[data-tpl="builtin:project"] .xb.primary'); await w(400)
    d = await doc()

    const curId = (await hash()).slice(3), pj = d.pages.find((p) => p.id === curId)
    ok(pj && pj.title === '프로젝트 계획' && d.pages.some((p) => p.parent === curId && p.db) && d.pages.some((p) => p.parent === curId && p.title === '회의 메모'), 'builtin project template creates db + subpage', pj && pj.title)
    ok(await ev(() => !!document.querySelector('.page .db')), 'project page renders db')
    // blank page hint
    await page.click('.side-new'); await page.click('.side-new-menu .item:has-text("새 페이지")'); await w(300)
    ok(!!(await page.$('.page .tpl-hint')), 'blank page shows template hint')
    await shot('s-hint')
    await page.click('.tpl-hint .tpl-chips button:has-text("회의록")'); await w(300)
    d = await doc(); const h2 = await hash(); const cur2 = d.pages.find((p) => p.id === location_hash(h2))
    ok(cur2 && cur2.title === '회의록' && cur2.blocks.length > 5 && !(await page.$('.page .tpl-hint')), 'hint chip fills page', cur2 && cur2.blocks.length)
    // hint disappears on typing
    await page.click('.side-new'); await page.click('.side-new-menu .item:has-text("새 페이지")'); await w(300)
    await page.keyboard.press('Enter'); await page.keyboard.type('hello'); await w(200)
    ok(!(await page.$('.page .tpl-hint')), 'hint goes away when typing')
    // slash /템플릿
    await page.keyboard.press('Enter'); await page.keyboard.type('/템플릿'); await w(300)
    await page.keyboard.press('Enter'); await w(300)
    ok(await ev(() => !!document.querySelector('.modal.xp') && document.querySelector('.modal.xp').textContent.includes('여기에 넣기')), 'slash 템플릿 opens picker')
    await page.click('.modal.xp .xp-row[data-tpl="builtin:todo"] .xb.primary'); await w(300)
    d = await doc(); const h3 = await hash(); const cur3 = d.pages.find((p) => p.id === location_hash(h3))
    ok(cur3 && cur3.blocks[0].html === 'hello' && cur3.blocks.some((b) => b.type === 'todo') && cur3.blocks.some((b) => b.html === '오늘'), 'slash inserts template blocks', cur3 && cur3.blocks.map((b) => b.type + ':' + (b.html || '')).slice(0, 5))
    // rename / edit / delete
    ok(await ev((id) => offidia.templates.rename(id, 'Alpha tpl'), tplId), 'rename template')
    await page.click('.ws-name'); await page.click('.doc-menu .item:has-text("페이지 템플릿…")'); await w(200)
    ok(await ev(() => document.querySelector('.modal.xp .xp-name').value === 'Alpha tpl'), 'renamed shown')
    await page.click(`.modal.xp .xp-row[data-tpl="${tplId}"] .xb:has-text("편집")`); await w(400)
    ok(!!(await page.$('.page .x-banner.tpl')), 'template edit banner')
    const workId = location_hash(await hash())
    await page.click('.page [data-edit="title"]'); await page.keyboard.press('End'); await page.keyboard.type(' v2'); await w(1200)
    await shot('s-tpledit')
    await page.click('.x-banner.tpl button.primary'); await w(400)
    d = await doc()
    ok(!d.pages.some((p) => p.id === workId || p.tplEdit) && d.templates[0].id === tplId && d.templates[0].pages[0].title === 'Alpha v2' && d.templates[0].name === 'Alpha tpl' && !d.trash.some((t) => t.root === workId), 'template edit saved, working page gone', [d.templates[0].pages[0].title])
    ok(await ev((id) => offidia.templates.remove(id), tplId) && !(await doc()).templates, 'remove template')
    await page.keyboard.press('Control+z'); await w(200)
    ok(((await doc()).templates || []).length === 1, 'undo template removal')

    // ---------- 버전 기록 ----------
    await goto('pB')
    const s1 = await ev(() => offidia.history.save('pB')); await w(100)
    ok(!!s1 && (await ev(() => offidia.history.list('pB').length)) === 1, 'manual snapshot')
    ok((await ev(() => offidia.history.save('pB'))) === s1 && (await ev(() => offidia.history.list('pB').length)) === 1, 'no duplicate snapshot when unchanged')
    await page.click('[data-edit="b1"]'); await page.keyboard.press('End'); await page.keyboard.type(' CHANGED'); await w(1200)
    await page.click('[data-edit="b2"]'); await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace'); await w(300)
    await page.click('[data-edit="b3"]'); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('brand new'); await w(1200)
    d = await doc(); const pb = d.pages.find((p) => p.id === 'pB')
    console.log('   pB blocks now:', pb.blocks.map((b) => b.id + ':' + b.html).join(' | '))
    await page.keyboard.press('Control+Alt+h'); await w(400)
    ok(!!(await page.$('.modal.xp.wide .hist')), 'history panel opens (Ctrl+Alt+H)')
    const items = await ev(() => [...document.querySelectorAll('.hist-item')].map((e) => e.textContent))
    ok(items.length >= 3, 'history list: 현재 + manual + auto(flush on open)', items)
    await page.click(`.hist-item[data-snap="${s1}"]`); await w(200)
    const marks = await ev(() => ({ chg: document.querySelectorAll('.hist-prev .blk.d-chg').length, add: document.querySelectorAll('.hist-prev .blk.d-add').length, del: document.querySelectorAll('.hist-prev .blk.d-del').length, text: document.querySelector('.hist-prev').textContent }))
    ok(marks.chg >= 1 && marks.del >= 1 && marks.text.includes('beta one') && !marks.text.includes('beta one CHANGED'), 'diff marks (chg/del) on old version preview', marks)
    const diffStyles = await page.locator('.hist-prev .blk:is(.d-add,.d-del,.d-chg)').evaluateAll((blocks) => blocks.map((block) => {
      const { backgroundColor, boxShadow } = getComputedStyle(block)
      return { backgroundColor, boxShadow }
    }))
    ok(diffStyles.length > 0 && diffStyles.every(({ backgroundColor, boxShadow }) => backgroundColor !== 'rgba(0, 0, 0, 0)' && boxShadow === 'none'), 'history highlights have a background and no left shadow', diffStyles)
    ok(await ev(() => !document.querySelector('.hist-prev [contenteditable="true"]')), 'preview read-only')
    ok(/KB|B/.test(await ev(() => document.querySelector('.hist-foot').textContent)), 'size shown', await ev(() => document.querySelector('.hist-foot').textContent))
    await shot('s-history')
    const nBefore = await ev(() => offidia.history.list('pB').length)
    await page.click('.hist-view .xb.primary'); await w(400)
    d = await doc(); const pb2 = d.pages.find((p) => p.id === 'pB')
    ok(pb2.blocks.map((b) => b.html).join('|') === 'beta one|beta two|mention <a href="#p/pC" data-page="pC">Charlie</a>', 'restored version content', pb2.blocks.map((b) => b.html))
    const hl = await ev(() => offidia.history.list('pB'))
    ok(hl.length >= nBefore && hl.some((s) => s.kind === 'restore' || s.blocks.some((b) => b.html === 'brand new')), 'pre-restore state kept as a version', hl.map((s) => s.kind))
    await page.keyboard.press('Control+z'); await w(300)
    ok((await doc()).pages.find((p) => p.id === 'pB').blocks.some((b) => b.html === 'brand new') && (await ev(() => offidia.history.list('pB').length)) === hl.length, 'undo of restore; history untouched')
    // auto snapshot on leaving
    await goto('pA')
    const hA0 = await ev(() => offidia.history.list('pA').length)
    await page.click('[data-edit="a4"]'); await page.keyboard.press('End'); await page.keyboard.type(' edited'); await w(1200)
    const hA1 = await ev(() => offidia.history.list('pA'))
    ok(hA1.length >= 1 && hA1[hA1.length - 1].blocks.find((b) => b.id === 'a4').html === 'tail', 'before-state is in history', hA1.length)
    await goto('pB'); await w(300)
    const hA2 = await ev(() => offidia.history.list('pA'))
    ok(hA2.length === hA1.length + 1 && hA2[hA2.length - 1].blocks.find((b) => b.id === 'a4').html === 'tail edited' && hA2[hA2.length - 1].kind === 'auto', 'leaving the page records an auto snapshot', hA2.map((s) => s.kind))
    await goto('pA'); await goto('pB'); await w(200)
    ok((await ev(() => offidia.history.list('pA').length)) === hA2.length, 'no snapshot when nothing changed')
    // 한 번도 고친 적 없는 페이지: 처음 고칠 때 고치기 전 모습이 남는다
    await goto('pD'); ok((await ev(() => offidia.history.list('pD').length)) === 0, 'pD has no history yet')
    await page.click('[data-edit="d1"]'); await page.keyboard.press('End'); await page.keyboard.type('!'); await w(1200)
    const hD = await ev(() => offidia.history.list('pD'))
    ok(hD.length === 1 && hD[0].blocks[0].html === 'delta body', 'first edit records the before-state', hD)
    await goto('pB'); await w(300)
    ok((await ev(() => offidia.history.list('pD').length)) === 2, 'then the after-state on leave')
    // serialization round trip with everything
    const t1 = await ev(() => offidia.docText())
    sd = JSON.parse(t1)
    ok(Array.isArray(sd.history) && sd.history.length >= 4 && Array.isArray(sd.templates), 'docText has history + templates', Object.keys(sd))
    const rt = await ev((t) => { const st = (x) => x.replace(/"modified": "[^"]+"/, '').replace(/"updated":"[^"]+"/g, ''); const before = st(offidia.docText()); const ok = offidia.loadDoc(t); const a = st(offidia.docText()); let k = 0; while (k < a.length && a[k] === before[k]) k++; return [ok, a === before, a === before ? '' : before.slice(Math.max(0, k - 150), k + 150) + ' ---- ' + a.slice(Math.max(0, k - 150), k + 150)] }, t1)
    ok(rt[0] && rt[1], 'loadDoc(docText) round trip is stable', rt)
    // history of purged page dropped from file
    await ev(() => { offidia.history.save('pD') }); await w(100)
    ok(JSON.parse(await ev(() => offidia.docText())).history.some((s) => s.page === 'pD'), 'pD has a version')
    ok((await ev(() => offidia.history.bytes())) > 100, 'history bytes')
    await ev(() => { const id = offidia.trash.add('pD'); offidia.trash.purge(id) }); await w(200)
    ok(!JSON.parse(await ev(() => offidia.docText())).history.some((s) => s.page === 'pD'), 'purged page history not saved')
    // clear all
    await page.keyboard.press('Control+Alt+h'); await w(300)
    await page.click('.hist-foot .xb.danger'); await w(200); await page.click('.modal-back:last-of-type .modal .acts button.danger'); await w(300)
    ok(!(await doc()).history, 'clear all history')
    await page.keyboard.press('Escape'); await w(100)
    // ⋯ menu items
    await page.click('.topbar .tb-btn[title="더 보기"]'); await w(200)
    const mt = await ev(() => document.querySelector('.menu').textContent)
    ok(['버전 기록', '지금 버전 저장', '페이지 템플릿으로 저장'].every((x) => mt.includes(x)), 'page menu items', mt)
    await shot('s-more')
    await page.click('.ws-name')
    const dt = await page.textContent('.doc-menu')
    ok(dt.includes('페이지 템플릿…') && dt.includes('휴지통…'), 'document menu items', dt)
    await page.keyboard.press('Escape')
    // locked page delete asks
    await ev(() => { const d = offidia.doc(); d.pages.find((p) => p.id === 'pB').locked = true; offidia.loadDoc(d) }); await w(200)
    await page.hover('.tree .tnode[data-id="pB"]'); await page.click('.tree .tnode[data-id="pB"] .ta button[title="페이지 메뉴"]'); await w()
    await page.getByText('삭제', { exact: true }).last().click(); await w(300)
    ok(await ev(() => !!document.querySelector('.modal-back') && document.querySelector('.modal').textContent.includes('잠긴')), 'locked page delete asks first')
    await page.click('.modal .acts button.danger'); await w(300)
    d = await doc(); ok(d.trash.some((t) => t.root === 'pB') && d.trash.find((t) => t.root === 'pB').pages[0].locked, 'locked page trashed keeping lock')
    // view mode: trash view has no action buttons except 휴지통
    await ev(() => offidia.setMode('view')); await w(200)
    await goto('pB')
    ok(await ev(() => !!document.querySelector('.x-banner') && !document.querySelector('.x-banner button.primary')), 'view mode trash banner without restore')
    await shot('s-end')
    console.log('errors:', JSON.stringify(errs))
    if (errs.length) H.bump()
  } catch (e) { H.bump(); console.log('EXCEPTION', e && e.stack || e); try { const pg = br.contexts()[0].pages()[0]; await pg.screenshot({ path: path.join(H.dir, 's-exc.png') }); console.log(await pg.evaluate(() => location.hash + ' :: ' + document.querySelector('.page').innerText.slice(0, 400) + ' :: modal=' + !!document.querySelector('.modal-back'))) } catch (x) { console.log('shot fail', x.message) } } finally { await br.close() }
  console.log(H.fails() ? `FAILS ${H.fails()}` : 'ALL OK')
  process.exit(H.fails() ? 1 : 0)
})()
function location_hash(h) { return decodeURIComponent(h.replace(/^#p\//, '')) }
