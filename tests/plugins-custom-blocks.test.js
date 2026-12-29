// 커스텀 블록(노션 Custom blocks): 데이터 소스 선언 · 데이터 연결 창 · 짝지은 속성만 읽고 쓰기 · 문서가 바뀌면 다시 그리기 · 권한 ·
// 놓인 페이지의 속성 · 보기의 데이터 소스 · 행 레이아웃 모듈 · 높이 고정 · 바깥 링크 · 복제할 때 연결 옮기기 · AI로 만들기
const H = require('./lib/harness'), { ok, eq } = H
const { routeOpenAI } = require('./lib/openai-route')

const MAIN = `
const SRC = { tasks: { name: 'Tasks', properties: { name: { name: 'Task name', type: 'title' }, done: { name: 'Finished', type: 'checkbox' }, state: { name: 'State', type: ['select', 'status'] }, note: { name: 'Memo', type: 'rich_text', optional: true } } } }
const show = (el, ctx) => {
  const s = ctx.sources.tasks, p = ctx.pages.brief
  el.dataset.n = String((+el.dataset.n || 0) + 1)
  el.querySelector('pre').textContent = JSON.stringify({ status: s.status, title: s.title, missing: s.missing, props: Object.fromEntries(Object.entries(s.properties).map(([k, x]) => [k, x && x.name])),
    rows: s.rows.map((r) => r.values), page: p && { status: p.status, title: p.title }, host: ctx.containingPage && { title: ctx.containingPage.title, values: ctx.containingPage.values }, module: ctx.module, edit: ctx.edit })
}
const render = (el, ctx) => {
  const out = document.createElement('div'), pre = document.createElement('pre')
  out.id = 'err'
  el.append(pre, out)
  window.CTX = ctx
  show(el, ctx)
  const T = (id, f) => { const b = document.createElement('button'); b.id = id; b.textContent = id; b.onclick = async () => { try { out.textContent = id + ':' + JSON.stringify(await f(window.CTX)) } catch (e) { out.textContent = id + ':ERR ' + e.message } }; el.append(b) }
  T('toggle', (c) => c.sources.tasks.update(c.sources.tasks.rows[0].id, { done: true }))
  T('add', (c) => c.sources.tasks.add({ name: 'From block', state: 'Doing' }))
  T('badkey', (c) => c.sources.tasks.update(c.sources.tasks.rows[0].id, { Secret: 'x' }))
  T('foreign', (c) => c.sources.tasks.update(c.pageId, { done: true }))
  T('query', () => offidia.doc.pages())
  T('host', (c) => c.containingPage.update({ values: { Points: 9 } }))
  T('ptitle', (c) => c.pages.brief.update({ title: 'Brief 2' }))
  T('steal', (c) => offidia.doc.updateBlock(c.pageId, c.blockId, { bind: { pages: { brief: c.pageId } } }))
  T('url', () => offidia.ui.openUrl('https://ok.example/a?b=1'))
  T('badurl', () => offidia.ui.openUrl('https://evil.example/'))
  T('data', (c) => c.update({ n: 1 }))
}
const update = (el, ctx) => { window.CTX = ctx; show(el, ctx) }
offidia.blocks.define('board', { name: 'Task board', icon: 'list', data: { n: 0 }, dataSources: SRC, pages: { brief: { name: 'Brief', optional: true } }, render, update })
offidia.views.define('cards', { name: 'Cards', dataSources: SRC, render(el, ctx) { const p = document.createElement('pre'); el.append(p); p.textContent = JSON.stringify([ctx.sources.tasks.status, ctx.sources.tasks.rows.map((r) => r.values.name)]) } })
offidia.slash.add({ id: 'board', label: 'Task board', block: 'board' })
`
const bundle = (o = {}) => ({ manifest: { id: 'cb', name: 'CB', version: '1.0.0', permissions: ['linked:read', 'linked:write', 'net:https://ok.example'], ...o }, main: MAIN, styles: '' })

;(async () => {
  let queue = []
  const T = await H.open({ kind: 'empty+hook', edit: true, ignore: /Content Security Policy|sandboxed/ })
  const { page } = T, ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const until = async (f, what, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await f()) return; await page.waitForTimeout(40) } throw new Error('timeout: ' + what) }
  await routeOpenAI(page, async (route) => {
    const body = JSON.parse(route.request().postData()), q = queue.shift(), a = typeof q === 'function' ? q(body) : q || { text: 'end' }
    const msg = { role: 'assistant', content: a.text || null, ...(a.calls ? { tool_calls: a.calls.map(([name, args], i) => ({ id: 'c' + i + Math.random(), type: 'function', function: { name, arguments: JSON.stringify(args) } })) } : null) }
    await route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify({ choices: [{ message: msg, finish_reason: a.calls ? 'tool_calls' : 'stop' }] }) })
  })
  await page.evaluate(() => localStorage.setItem('offidia:ai-providers', JSON.stringify({ openai: { key: 'sk-test' } })))
  // 데이터베이스 하나(이름이 다른 속성 · 비밀 속성) + 블록이 놓일 페이지
  await ev(`(() => { const [d] = createDbPages(null, 'table', 'Work'); d.id = 'dbwork'; d.db.props = [{ id: 'title', name: 'Name', type: 'title' }, { id: 'ck', name: 'Finished', type: 'checkbox' }, { id: 'st', name: 'Phase', type: 'select', options: [{ id: 'o1', name: 'Todo' }, { id: 'o2', name: 'Doing' }] }, { id: 'pts', name: 'Points', type: 'number' }, { id: 'sec', name: 'Secret', type: 'text' }]
    d.db = normalizeDb(d.db)
    const mk = (t, props) => { const r = newRowPage(d.id); r.title = t; r.props = props; return r }
    const brief = newPage('Brief', null); brief.id = 'brief'
    commit(() => { S.doc.pages.push(d, mk('One', { ck: false, st: 'o1', sec: 'TOPSECRET' }), mk('Two', { ck: true }), brief) }); dbCacheClear() })()`)
  const home = await ev('S.pageId')
  // ---- 1. 검토 창의 권한 글 · 설치 ----
  void ev(`plgInstall(${JSON.stringify(bundle())})`)
  await page.locator('.plg-review').waitFor()
  const rev = await page.locator('.plg-review').textContent()
  ok(rev.includes('연결한 데이터베이스와 페이지') && rev.includes('바깥 주소로 보낼 수 있습니다'), 'review: linked permissions in words, with a warning about sending them out', rev)
  await page.locator('.modal .acts button', { hasText: /^설치$/ }).click()
  await until(() => ev(`!!(PLR.hosts.get('cb') || {}).ready`), 'ready')
  ok(await ev(`MORE_SLASH.some((x) => x.plugin === 'cb' && /custom block/.test(x.kw))`), 'slash: /custom finds plugin blocks')

  // ---- 2. 연결 전 → 연결 창 ----
  await ev(`commit(() => curPage().blocks.push(newBlock('plugin', { id: 'cbx', plugin: 'cb', kind: 'board', data: { n: 0 } }))); renderAll()`)
  const bid = await ev(`curPage().blocks.at(-1).id`)
  const F = page.frameLocator('.blk .plg-blk iframe'), state = async (f = F) => JSON.parse(await f.locator('pre').first().textContent())
  const press = async (id, f = F) => { await f.locator('#' + id).click(); await until(async () => (await f.locator('#err').textContent()).startsWith(id + ':'), id); return (await f.locator('#err').textContent()).slice(id.length + 1) }
  await F.locator('pre').waitFor()
  eq('not connected: status and no rows', [(await state()).status, (await state()).rows], ['not_bound', []])
  await page.locator('.plg-link').waitFor()
  ok((await page.locator('.plg-link').textContent()).includes('Tasks'), 'not connected: a line above the block names what is missing')
  await page.locator('.plg-link button').click()
  await page.locator('.plg-linkbox').waitFor()
  await page.locator('[data-source="tasks"] > select').selectOption('dbwork')
  eq('dialog: columns are matched by name, then by type', await page.evaluate(() => [...document.querySelectorAll('.plg-map-row')].map((r) => [r.dataset.prop, r.querySelector('select').value])), [['name', 'title'], ['done', 'ck'], ['state', 'st'], ['note', '']])
  eq('dialog: only fitting columns are offered', await page.evaluate(() => [...document.querySelectorAll('[data-prop="done"] option')].map((o) => o.textContent)), ['없음', 'Finished', '+ 새 속성 만들기'])
  await page.locator('[data-page="brief"] select').selectOption('brief')
  await page.locator('.modal .acts button', { hasText: /^연결$/ }).click()
  await until(async () => (await state()).status === 'ok', 'connected')
  const s1 = await state()
  eq('connected: rows keyed by the declared keys', s1.rows, [{ name: 'One', done: false, state: 'Todo' }, { name: 'Two', done: true, state: null }])
  ok(!JSON.stringify(s1).includes('TOPSECRET') && !JSON.stringify(await ev(`[...PLR.views].find((v) => v.type === 'block').sig`)).includes('TOPSECRET'), 'connected: columns that are not mapped never reach the frame')
  eq('connected: the page and the containing page', [s1.page, s1.host.title], [{ status: 'ok', title: 'Brief' }, await ev('curPage().title')])
  eq('connected: saved on the block', await ev(`blockById(${JSON.stringify(bid)}).bind`), { sources: { tasks: { db: 'dbwork', props: { name: 'title', done: 'ck', state: 'st' } } }, pages: { brief: 'brief' } })
  eq('connected: no hint line', await page.locator('.plg-link').count(), 0)

  // ---- 3. 쓰기 · 권한의 끝 ----
  eq('update a row', await press('toggle'), 'true')
  await until(async () => (await state()).rows[0].done === true, 'live after own write')
  eq('undo is one step', await ev(`(() => { undo(); return pageById(dbRows(pageById('dbwork'))[0].id).props.ck || false })()`), false)
  await until(async () => (await state()).rows[0].done === false, 'live after undo')
  await press('add')
  eq('add a row', await ev(`dbRows(pageById('dbwork')).map((r) => [r.title, r.props.st || ''])`), [['One', 'o1'], ['Two', ''], ['From block', 'o2']])
  ok(/unknown property key/.test(await press('badkey')), 'a column outside the declaration is refused')
  ok(/no row/.test(await press('foreign')), 'a page outside the data source is refused')
  ok(/doc:read/.test(await press('query')), 'the rest of the document stays closed')
  ok(/doc:write/.test(await press('steal')) && (await ev(`blockById(${JSON.stringify(bid)}).bind.pages.brief`)) === 'brief', 'the block cannot change its own connection')
  eq('linked page: rename', [await press('ptitle'), await ev(`pageById('brief').title`)], ['true', 'Brief 2'])
  await ev(`(commit(() => { dbRows(pageById('dbwork'))[1].props.st = 'o1' }), dbCacheClear())`)
  await until(async () => (await state()).rows[1].state === 'Todo', 'live after an edit elsewhere')
  ok(true, 'rows are live')
  const n0 = await F.locator('body > *').first().getAttribute('data-n')
  await press('data')
  await page.waitForTimeout(250)
  eq('saving its own data does not redraw the block', await F.locator('body > *').first().getAttribute('data-n'), n0)
  // doc:write가 있어도 연결은 못 바꾼다
  eq('doc.updateBlock drops bind', await ev(`(async () => { const rec = { id: 'cb', manifest: { permissions: ['doc:read', 'doc:write'] } }
    await plgOp({ rec, type: 'main' }, 'doc.updateBlock', [S.pageId, ${JSON.stringify(bid)}, { bind: { pages: { brief: S.pageId } } }]); return blockById(${JSON.stringify(bid)}).bind.pages.brief })()`), 'brief')

  // ---- 4. 바깥 링크 ----
  ok(/not allowed/.test(await press('badurl')), 'openUrl: only declared origins')
  await page.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null } })
  await F.locator('#url').click()
  await page.locator('.modal h2', { hasText: '외부 링크 열기' }).waitFor()
  ok((await page.locator('.modal').textContent()).includes('https://ok.example/a?b=1'), 'openUrl: shows the whole address')
  await page.locator('.modal .acts button', { hasText: /^열기$/ }).click()
  eq('openUrl: opens after the answer', await page.evaluate(() => window.__opened), ['https://ok.example/a?b=1'])

  // ---- 5. 높이 ----
  const hOf = () => page.locator('.blk .plg-blk iframe').evaluate((f) => Math.round(f.getBoundingClientRect().height))
  await page.waitForTimeout(250) // 앞 단추의 답이 그려져 높이가 가라앉을 때까지
  const auto = await hOf()
  await page.locator('.blk .plg-blk').hover()
  const grip = await page.locator('.blk .plg-blk > .md-resize').boundingBox()
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 5); await page.mouse.down(); await page.mouse.move(grip.x + grip.width / 2, grip.y + 205, { steps: 4 }); await page.mouse.up()
  const saved = await ev(`blockById(${JSON.stringify(bid)}).height`)
  ok(Math.abs(saved - Math.max(120, auto + 200)) < 12, 'height: dragging the edge fixes it', [auto, saved])
  await page.waitForTimeout(200)
  eq('height: stays when the content reports its own', await hOf(), saved)
  ok(await ev(`(() => { const m = plgBlockMenu(blockById(${JSON.stringify(bid)})); const x = m.find((i) => i.label === '내용에 맞추기'); if (!x) return false; x.action(); return !('height' in blockById(${JSON.stringify(bid)})) })()`), 'height: the block menu goes back to fitting the content')
  await until(async () => Math.abs((await hOf()) - auto) < 40, 'height auto again')

  // ---- 6. 복제: 함께 복제한 데이터베이스로 옮긴다 ----
  eq('copy: connections follow copied databases and drop missing ones', await ev(`[plgNodeMapped({ type: 'plugin', bind: { sources: { a: { db: 'x', props: { k: 'p' } } }, pages: { b: 'y' } } }, (id) => ({ x: 'x2' })[id] || '').bind, plgBindOf({ sources: { __proto__: 1, a: { db: 5 } }, pages: [] })]`), [{ sources: { a: { db: 'x2', props: { k: 'p' } } } }, null])

  // ---- 7. 보기 ----
  await ev(`(() => { const d = pageById('dbwork'); commit(() => Object.assign(d.db.views[0], { type: 'plugin', plugin: 'cb', kind: 'cards' })); go('dbwork') })()`)
  const V = page.frameLocator('iframe[data-ctx="view"]')
  await V.locator('pre').waitFor()
  await until(async () => (await V.locator('pre').textContent()).includes('From block'), 'view source')
  eq('view: an unconnected source is the view database', JSON.parse(await V.locator('pre').textContent()), ['ok', ['One', 'Two', 'From block']])

  // ---- 8. 행 레이아웃 모듈 ----
  const row = await ev(`dbRows(pageById('dbwork'))[0].id`)
  await ev(`go(${JSON.stringify(row)})`)
  await ev(`void openRowLayout('dbwork')`)
  await until(() => ev('!!LAY'), 'layout editor')
  const key = await ev(`(() => { let k; layDo((L) => { k = plgModAdd(L, plgModChoices('task')[0], 'page', Infinity) }); return k })()`)
  ok(await page.locator('.plg-modprev').count() > 0, 'layout editor: the module shows as a card')
  await ev(`layApply()`)
  eq('layout: normalized with its content', await ev(`(() => { const L = pageById('dbwork').db.layout; return [L.page.includes(${JSON.stringify(key)}), L.mods[${JSON.stringify(key)}].kind] })()`), [true, 'board'])
  const M = page.frameLocator('.plg-mod iframe')
  await M.locator('pre').waitFor()
  await until(async () => (await state(M)).host, 'module host page')
  const ms = await state(M)
  eq('module: gets the row it is on', [ms.module, ms.host.title, ms.host.values.Phase], [true, 'One', 'Todo'])
  eq('module: writes a property of the row', [await press('host', M), await ev(`pageById(${JSON.stringify(row)}).props.pts`)], ['true', 9])
  ok(await ev(`plgUsedIn({ pages: [{ blocks: [], db: { layout: pageById('dbwork').db.layout, views: [] } }] }).some((p) => p.id === 'cb')`), 'module: counts as using the plugin')

  // ---- 9. AI로 만들기 ----
  await ev(`(() => { const d = pageById('dbwork'); commit(() => { delete d.db.layout }); go(${JSON.stringify(home)}) })()`)
  const results = [], last = (b) => { const m = b.messages.filter((x) => x.role === 'tool').pop(); const r = JSON.parse(m.content); results.push(r); return r }
  const made = { manifest: { id: 'ai-count', name: 'AI count', version: '1.0.0', permissions: ['linked:read'] }, main: `offidia.blocks.define('count', { name: 'Count', data: { a: 1 }, dataSources: { t: { name: 'T', properties: { done: { name: 'Finished', type: 'checkbox' } } } }, render(el, ctx) { el.textContent = 'rows ' + ctx.sources.t.rows.length; if (ctx.data.boom) throw new Error('Boom at render') } })` }
  queue = [
    { calls: [['custom_block_guide', {}]] },
    (b) => { last(b); return { calls: [['install_custom_block', { ...made, main: 'const x = ;' }]] } },
    (b) => { last(b); return { calls: [['install_custom_block', made]] } },
    (b) => { last(b); return { calls: [['read_custom_block', { plugin_id: 'ai-count', code: false }]] } },
    (b) => { last(b); return { calls: [['insert_blocks', { page_id: home, blocks: [{ type: 'plugin', plugin: 'ai-count', kind: 'count', data: { boom: 1 }, bind: { sources: { t: { database_id: 'dbwork', properties: { done: 'Finished' } } } } }] }]] } },
    (b) => { last(b); return { calls: [['read_custom_block', { plugin_id: 'ai-count' }]] } },
    (b) => { last(b); return { text: 'all done' } },
  ]
  await ev(`plgAiStart()`)
  await page.waitForSelector('.ai-panel')
  ok((await page.inputValue('.ai-input')).startsWith('커스텀 블록을'), 'ai: the entry point opens a chat with the request started')
  await ev(`AC.perm = 'auto'`)
  await page.fill('.ai-input', 'make a counter')
  await page.press('.ai-input', 'Enter')
  await page.waitForSelector('.ai-ask[data-tool="install_custom_block"]')
  const card = await page.locator('.ai-ask').textContent()
  ok(card.includes('AI count') && card.includes('연결한 데이터베이스') && card.includes('Boom at render'), 'ai: installing always asks, showing permissions and the code', card.slice(0, 400))
  await page.click('.ai-ask-b:has-text("허용")')
  for (let i = 0; i < 200 && !/all done/.test(await page.locator('.ai-panel').textContent()); i++) { const b = page.locator('.ai-ask-b.primary'); if (await b.count()) await b.click().catch(() => {}); await page.waitForTimeout(50) }
  ok(JSON.stringify(results[0]).includes('dataSources') && /syntax/.test(JSON.stringify(results[1])), 'ai: guide, and a syntax error is told before asking', JSON.stringify(results[1]))
  ok(JSON.stringify(results[3]).includes('"count"'), 'ai: read back the kinds', JSON.stringify(results[3]))
  eq('ai: the block is placed and connected', await ev(`(() => { const b = pageById(${JSON.stringify(home)}).blocks.find((x) => x.plugin === 'ai-count'); return b && [b.kind, b.bind] })()`), ['count', { sources: { t: { db: 'dbwork', props: { done: 'ck' } } } }])
  ok(JSON.stringify(results[5]).includes('Boom at render'), 'ai: runtime errors come back to fix', JSON.stringify(results[5]).slice(0, 500))

  ok(!T.errs.length, 'no console errors', T.errs.slice(0, 10))
  await T.browser.close()
})()
