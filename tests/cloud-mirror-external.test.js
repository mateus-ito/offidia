// 클라우드와 이 HTML 파일에 함께 저장하는 동안(cloud-mirror.js) 다른 프로그램(편집기, AI 에이전트)이 이 파일을 직접 고치는 상황.
// 확인하는 것:
// - 화면에 변경이 없으면 바로 불러오고 클라우드에도 올린다(고친 파일은 다시 쓰지 않는다) · 실행 취소
// - JSON을 다시 정렬하기만 한 것은 아무 일도 아니다 · 깨진 JSON은 기다렸다가 바로잡히면 불러온다 · 플러그인 블록
// - 양쪽 다 바뀌었으면 묻는다(띠 · 연결 메뉴) → 파일 내용 불러오기
// - 같은 파일을 연 다른 창이 함께 저장한 것은 외부 수정으로 보지 않는다
// - 앱을 닫아 둔 동안 고친 것: 클라우드가 그대로면 묻지 않고 올리고, 클라우드도 바뀌었으면 묻는다. 고치지 않았으면 예전처럼 클라우드의 내용을 불러온다
// - 닫아 둔 동안 고쳤는데 임시본도 남아 있으면, 복구하면 고친 내용이 빠진다고 밝힌다(browser-draft.js)
// - 암호로 잠근 문서(doc-crypt.js): 같은 내용의 평문은 잠가서 다시 쓴다 · 모르는 암호로 잠기면 깨진 파일로 보지 않고 암호를 묻는다(창은 하나)
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('fs')
const { sleep, until, docBlock, fakeDropbox, FAKE_PICKER } = require('./lib/mirror-fakes')
const IGNORE = /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|status of (400|401|404|409|503)/
const PACE = 'Object.assign(CLOUD_PACE, { write: 120, max: 500, again: 120, retry: 300, poll: 250 })'

;(async () => {
  const file = H.copy('mirror-ext.html', 'empty+hook')
  let mtime = 1000, writes = 0
  const local = () => fs.readFileSync(file, 'utf8')
  const externalWrite = (text) => { fs.writeFileSync(file, text); mtime += 1000 }
  /** 에이전트처럼: 문서 블록의 JSON을 고쳐 다시 쓴다(줄 모양은 앱과 다르다) */
  const withDoc = (html, fn, indent = 1) => {
    const old = docBlock(html), doc = JSON.parse(old)
    fn(doc, doc.pages.find((p) => p.id === doc.home))
    return html.replace(old, () => JSON.stringify(doc, null, indent).replace(/</g, '\\u003c'))
  }
  const para = (t) => (doc, home) => home.blocks.push({ id: 'x-' + t.toLowerCase(), type: 'p', html: t })
  const D = fakeDropbox()
  const br = await H.chromium.launch()
  const ctx = await br.newContext({ viewport: { width: 1300, height: 900 } })
  await ctx.exposeBinding('__localRead', () => ({ text: local(), mtime }))
  await ctx.exposeBinding('__localWrite', (src, text) => { fs.writeFileSync(file, text); mtime += 1000; writes++ })
  await ctx.addInitScript(FAKE_PICKER)
  await ctx.route(/^https:\/\/(api|content)\.dropboxapi\.com\//, D.handle)
  const errs = []
  /** 창 하나와 그 조작 */
  async function open() {
    const page = await ctx.newPage(); page.setDefaultTimeout(8000)
    errs.push(H.watchErrors(page, { ignore: IGNORE }))
    await page.goto(H.url(file)); await page.waitForFunction(() => !!window.offidia)
    const w = { page,
      ev: (s) => page.evaluate((x) => window.__ev(x), s),
      status: () => page.evaluate(() => window.offidia.status()),
      docStr: () => page.evaluate(() => JSON.stringify(window.offidia.doc())),
      toast: () => page.evaluate(() => (document.querySelector('.toast:not([hidden])') || {}).textContent || ''),
      banner: () => page.evaluate(() => { const b = document.querySelector('.banner'); return b && !b.hidden ? b.dataset.kind : '' }),
      add: (t) => page.evaluate((x) => { const d = window.offidia.doc(); d.pages.find((q) => q.id === d.home).blocks.unshift({ id: 'm-' + x.toLowerCase(), type: 'p', html: x }); return window.offidia.loadDoc(d) }, t),
      settled: () => until(async () => { const s = await w.status(); return !s.dirty && s.mirror.on && s.mirror.rev === s.rev }),
      /** 이 파일을 골라 함께 저장을 켠다(가짜 핸들은 브라우저에 남지 않아 열 때마다 고른다) */
      pickFile: async () => {
        await page.waitForSelector('.modal h2:text-is("이 HTML 파일에도 저장")')
        await page.evaluate(() => { window.__pickOK = true })
        await page.click('.modal .acts button.primary')
        ok(await w.settled(), 'saving to this file is on')
      },
      reload: async () => { await w.ev('S.reloading = true'); await page.goto('about:blank') },
      back: async () => { await page.goto(H.url(file)); await page.waitForFunction(() => !!window.offidia); await w.ev(PACE); await page.waitForSelector('.banner[data-kind="cloud-ask"]') },
    }
    await w.ev(PACE)
    return w
  }
  const A = await open(), page = A.page
  await page.evaluate(() => {
    localStorage.setItem('offidia:cloud-apps', JSON.stringify({ dropbox: { appKey: 'dbx-app-key-mirror' } }))
    localStorage.setItem('offidia:cloud-auth:dropbox', JSON.stringify({ refresh: 'dbx-ref-0', access: 'dbx-acc-0', exp: Date.now() + 36e5, account: 'me@example.com' }))
  })
  void A.ev('void cloudConnectFlow(null, null, true)')
  await page.waitForSelector('.modal.cl-modal')
  await page.click('.modal .cl-mirror input')
  await page.click('.modal .acts button.primary')
  await page.waitForSelector('.modal .cl-files')
  await page.click('.modal .acts button.primary')
  await A.pickFile()
  const f = [...D.files.values()][0]
  await page.evaluate(() => window.offidia.setMode('edit')) // 상태 표시는 편집 모드에서만 보인다

  // ---- 화면에 변경이 없을 때: 바로 불러오고 클라우드에도 ----
  await A.add('BASE'); await A.settled()
  let w0 = writes
  const edited = withDoc(local(), para('AGENT-ONE'))
  externalWrite(edited)
  ok(await until(async () => (await A.docStr()).includes('AGENT-ONE')), 'live: the edited file is loaded on screen')
  ok(/파일에서 바뀐 내용을 불러왔습니다/.test(await A.toast()), 'live: toast says so', await A.toast())
  ok(await until(() => f.content.includes('AGENT-ONE')), 'live: the edit goes on to the cloud')
  ok(await A.settled(), 'live: everything settles')
  await sleep(1300)
  eq('live: the edited file is left as written', [writes, local() === edited], [w0, true])
  eq('live: no question asked', [await A.banner(), (await A.status()).conflict], ['', null])
  await A.ev('undo()')
  ok(await until(() => !local().includes('AGENT-ONE') && !f.content.includes('AGENT-ONE') && local().includes('BASE')), 'live: undo takes it back in both places')
  await A.settled()

  // ---- 줄 모양만 바뀜 ----
  const rev = (await A.status()).rev
  externalWrite(withDoc(local(), () => {}, 3))
  await sleep(1500)
  eq('reformatted JSON: nothing changes', [(await A.status()).rev, await A.banner()], [rev, ''])
  await A.add('AFTER-FORMAT')
  ok(await until(() => local().includes('AFTER-FORMAT') && f.content.includes('AFTER-FORMAT')), 'reformatted JSON: later edits still saved to both')
  await A.settled()

  // ---- 깨진 JSON: 기다린다 → 바로잡히면 불러온다 ----
  const good = withDoc(local(), para('AGENT-TWO'))
  externalWrite(good.replace(docBlock(good), (b) => b.slice(0, -1)))
  ok(await until(async () => (await A.status()).mirror.stop === 'invalid'), 'broken JSON: saving to this file waits')
  eq('broken JSON: banner', await A.banner(), 'mirror')
  w0 = writes
  await sleep(700)
  eq('broken JSON: not overwritten', writes, w0)
  externalWrite(good)
  ok(await until(async () => (await A.docStr()).includes('AGENT-TWO') && f.content.includes('AGENT-TWO')), 'broken JSON: loaded once it is fixed')
  eq('broken JSON: banner gone', await A.banner(), '')
  await A.settled()

  // ---- 양쪽 다 바뀜: 클라우드에는 계속 저장하고, 이 파일은 어느 쪽을 남길지 묻는다 ----
  await A.ev('clearInterval(MIRROR.poll)')
  externalWrite(withDoc(local(), para('AGENT-THREE')))
  await A.add('SCREEN-THREE')
  ok(await until(async () => (await A.status()).mirror.stop === 'changed'), 'both changed: stops')
  ok(await until(() => f.content.includes('SCREEN-THREE')), 'both changed: the cloud still gets the screen')
  ok(!local().includes('SCREEN-THREE'), 'both changed: file not overwritten')
  await page.screenshot({ path: H.tmp('shot-mirror-external.png') })
  await page.click('.status')
  await page.click('.menu.conn-menu .item:has-text("이 HTML 파일에 다시 저장 시작")')
  await page.waitForSelector('.modal .sc-sides')
  await page.click('.modal .sc-choose[data-pick="load"]')
  ok(await until(async () => { const s = await A.docStr(); return s.includes('AGENT-THREE') && !s.includes('SCREEN-THREE') }), 'both changed: menu dialog, keeping the file loads it')
  ok(await until(() => f.content.includes('AGENT-THREE') && !f.content.includes('SCREEN-THREE')), 'both changed: the cloud follows')
  eq('both changed: banner gone, on again', [await A.banner(), (await A.status()).mirror.stop], ['', null])
  await A.ev('MIRROR.poll = setInterval(mirrorPoll, 1000)')
  await A.settled()

  // ---- 플러그인 블록: 받아들여 클라우드에도 ----
  const plug = '\n<script type="application/offidia+plugin" data-id="ext-test" data-version="1.0.0" data-off>' + JSON.stringify({ manifest: { id: 'ext-test', name: 'Ext', version: '1.0.0', api: 1 }, main: '1' }) + '</script>'
  { const h = local(), at = h.indexOf('</script>', h.indexOf('id="offidia-doc">')) + 9; externalWrite(h.slice(0, at) + plug + h.slice(at)) }
  ok(await until(() => f.content.includes('data-id="ext-test"') && local().includes('data-id="ext-test"')), 'plugin block added to the file: kept and sent to the cloud')
  await A.settled()

  // ---- 같은 파일을 연 다른 창 ----
  const B = await open()
  await B.page.waitForSelector('.banner[data-kind="cloud-ask"]')
  await B.page.click('.banner button.primary')
  await B.pickFile()
  await B.page.bringToFront()
  for (let i = 0; i < 6; i++) { await B.add('WINDOW-B' + i); await sleep(250) }
  ok(await until(async () => (await A.docStr()).includes('WINDOW-B5')), 'two windows: the other window gets it')
  await sleep(1500)
  eq('two windows: no question in either', [await A.banner(), await B.banner(), (await A.status()).conflict, (await B.status()).conflict], ['', '', null, null])
  await A.add('WINDOW-A')
  ok(await until(async () => (await B.docStr()).includes('WINDOW-A') && local().includes('WINDOW-A') && f.content.includes('WINDOW-A')), 'two windows: and back')
  await sleep(1300)
  eq('two windows: still quiet', [await A.banner(), await B.banner()], ['', ''])
  await B.ev('S.reloading = true'); await B.page.close()
  await A.settled()

  // ---- 닫아 둔 동안 고침, 클라우드는 그대로: 묻지 않고 올린다 ----
  await A.reload()
  externalWrite(withDoc(local(), para('CLOSED-ONE')))
  await A.back()
  await page.click('.banner button.primary')
  await A.pickFile()
  ok((await A.docStr()).includes('CLOSED-ONE') && local().includes('CLOSED-ONE'), 'closed: the edit survives reconnecting')
  ok(await until(() => f.content.includes('CLOSED-ONE')), 'closed: and goes to the cloud')

  // ---- 라이브로 불러온 뒤 바로 닫고 또 고침(파일의 글과 클라우드의 글이 모양이 다르다) ----
  externalWrite(withDoc(local(), para('LIVE-THEN')))
  ok(await until(() => f.content.includes('LIVE-THEN')), 'live then closed: first edit in the cloud')
  await A.settled()
  await A.reload()
  externalWrite(withDoc(local(), para('THEN-CLOSED')))
  await A.back()
  await page.click('.banner button.primary')
  await A.pickFile()
  ok(await until(() => f.content.includes('THEN-CLOSED')), 'live then closed: second edit uploaded without asking')

  // ---- 닫아 둔 동안 양쪽 다: 묻는다 ----
  await A.reload()
  externalWrite(withDoc(local(), para('CLOSED-TWO')))
  f.content = withDoc(f.content, para('DEVICE-TWO')); f.rev = 'r-dev-2'; f.mtime = Date.now()
  await A.back()
  await page.click('.banner button.primary')
  await page.waitForSelector('.modal .sc-sides')
  ok(local().includes('CLOSED-TWO') && f.content.includes('DEVICE-TWO'), 'closed, both changed: asks before touching either')
  await page.click('.modal .sc-choose[data-pick="overwrite"]')
  await A.pickFile()
  ok(await until(() => f.content.includes('CLOSED-TWO') && !f.content.includes('DEVICE-TWO')), 'closed, both changed: keeping the screen (this file) uploads it')

  // ---- 닫아 둔 동안 클라우드만 바뀜: 예전처럼 불러온다 ----
  await A.settled()
  await A.reload()
  f.content = withDoc(f.content, para('DEVICE-THREE')); f.rev = 'r-dev-3'; f.mtime = Date.now()
  await A.back()
  await page.click('.banner button.primary')
  await A.pickFile()
  ok((await A.docStr()).includes('DEVICE-THREE') && await until(() => local().includes('DEVICE-THREE')), 'closed, only the cloud changed: loaded without asking and written to this file')

  // ---- 닫아 둔 동안 고쳤는데 임시본도 남아 있다: 복구하면 고친 내용이 빠진다고 밝힌다 ----
  await A.settled(); await A.add('BEFORE-DRAFT') // 클라우드도 앱이 쓴 모양이 되게
  ok(await until(() => f.content.includes('BEFORE-DRAFT')), 'closed with a draft: starts in sync'); await A.settled()
  await A.ev(`(() => { const d = JSON.parse(docText(S.doc)); d.pages.find((p) => p.id === d.home).blocks.push({ id: 'x-draft', type: 'p', html: 'DRAFT-ONLY' }); lsSet(draftBaseKey(S.doc.docId), { at: Date.now(), body: JSON.stringify(d) }) })()`)
  await A.reload()
  externalWrite(withDoc(local(), para('CLOSED-DRAFT')))
  await page.goto(H.url(file)); await page.waitForFunction(() => !!window.offidia); await A.ev(PACE)
  await page.waitForSelector('.banner[data-kind="draft"]')
  ok(/다른 곳에서 바뀌었습니다/.test(await page.textContent('.banner')), 'closed with a draft: warns that this file was edited', await page.textContent('.banner'))
  await page.click('.banner button:text-is("파일 내용 남기기")')
  await page.waitForSelector('.banner[data-kind="cloud-ask"]')
  await page.click('.banner button.primary')
  await A.pickFile()
  ok(await until(() => f.content.includes('CLOSED-DRAFT') && !f.content.includes('DRAFT-ONLY')), 'closed with a draft: keeping the file uploads the edit')

  // ---- 암호로 잠근 문서 ----
  const key = (pass, use) => `(async () => { const salt = crypto.getRandomValues(new Uint8Array(16)), key = await encDerive(${JSON.stringify(pass)}, salt, 1000); ${use} })()`
  await A.settled()
  await A.ev(key('mirror pass one', "await encUse(key, salt, 1000); touched(null)"))
  const sealed = (t) => docBlock(t).includes('offidia/encrypted')
  ok(await until(() => sealed(local()) && sealed(f.content)), 'locked: both places are encrypted')
  await A.settled()
  const plain = await A.ev('docOutText(docOut(MIRROR.shell, S.doc))')
  externalWrite(plain)
  ok(await until(() => sealed(local())), 'locked: the same document put back in plain text in this file is encrypted again')
  await A.settled()
  await A.ev('touched(null)'); f.content = await A.ev('clearTimeout(F.timer), docOutText(docOut(F.shell, S.doc))'); f.rev = 'r-plain'; f.mtime = Date.now()
  ok(await until(() => sealed(f.content)), 'locked: the same plain document in the cloud is encrypted again, without asking')
  eq('locked: no question asked', [await A.banner(), (await A.status()).conflict], ['', null])
  await A.settled()
  // 이 파일과 클라우드가 이 창이 모르는 암호로 함께 바뀌었다
  const other = await A.ev(key('mirror pass two', `const d = JSON.parse(docText(S.doc)); d.pages.find((p) => p.id === d.home).blocks.push({ id: 'x-relock', type: 'p', html: 'RELOCKED' }); d.modified = nowIso(); return docOutData(docOut(MIRROR.shell, d, PLG.list, { key, salt, iter: 1000, kid: encKid(salt, 1000) }))`))
  w0 = writes
  externalWrite(other); f.content = other; f.rev = 'r-relock'; f.mtime = Date.now()
  await page.waitForSelector('.enc-modal')
  await sleep(1500)
  eq('relocked: one password dialog for both places', await page.evaluate(() => document.querySelectorAll('.enc-modal').length), 1)
  await page.keyboard.press('Escape')
  ok(await until(async () => { if (await page.$('.enc-modal')) await page.keyboard.press('Escape'); const x = await A.status(); return x.mirror.stop === 'locked' && x.conflict === 'locked' }), 'relocked: both wait for the password', await A.status())
  eq('relocked: no overwrite offered', await page.evaluate(() => [...document.querySelectorAll('.banner button')].map((b) => b.textContent)), ['암호 넣기'])
  await sleep(1300)
  eq('relocked: not asked again, nothing written', [await page.$('.enc-modal'), writes, local() === other], [null, w0, true])
  await page.click('.banner button.primary')
  await page.fill('.enc-modal .enc-in', 'mirror pass two')
  await page.click('.enc-modal button[type=submit]')
  ok(await until(async () => (await A.docStr()).includes('RELOCKED')), 'relocked: the password loads the change')
  // 남은 한쪽도 같은 암호로 풀린다
  ok(await until(async () => { if (await A.banner()) await page.click('.banner button.primary').catch(() => {}); const x = await A.status(); return !(await A.banner()) && !x.conflict && !x.mirror.stop }), 'relocked: the other place opens without asking again')
  eq('relocked: no second dialog', await page.$('.enc-modal'), null)
  await A.add('AFTER-RELOCK')
  ok(await A.settled(), 'relocked: saving resumes in both places', [await A.status(), await A.banner()])
  ok(sealed(local()) && sealed(f.content), 'relocked: still encrypted')

  const all = errs.flat()
  ok(!all.length, 'no console errors', all.slice(0, 6))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
