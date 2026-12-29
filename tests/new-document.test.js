// 문서 메뉴 "새 문서…": 빈 문서에서, 파일 · 클라우드 연결이 모두 끊긴 독립된 문서로 시작한다. 저장은 새 파일로.
const H = require('./lib/harness'), { ok, eq } = H
;(async () => {
  const { browser, page, errs } = await H.open({ kind: 'full' })
  const st = () => page.evaluate(() => window.offidia.status())
  const doc = () => page.evaluate(() => window.offidia.doc())
  const modalTitle = () => page.evaluate(() => { const m = [...document.querySelectorAll('.modal > h2')].pop(); return m ? m.textContent : null }) // 맨 위의 대화상자
  const modalText = () => page.evaluate(() => { const m = document.querySelector('.modal'); return m ? m.textContent : '' })
  const openDocMenu = async () => { await page.click('.ws-title'); await page.waitForSelector('.menu.doc-menu') }
  const startNew = async () => {
    await openDocMenu()
    await page.click('.menu.doc-menu .item:has-text("새 문서…")')
    await page.waitForSelector('.modal')
    const text = await modalText()
    await page.click('.modal .acts button:has-text("빈 문서에서 시작")')
    await page.waitForFunction(() => !document.querySelector('.modal'))
    await page.waitForTimeout(80)
    return text
  }
  try {
    // 가짜 파일 두 개: 지금 연 파일(이 페이지의 파일)과, "새 파일로 저장"이 만들 파일. 파일 API가 있는 브라우저로 다시 연다(hasFsa)
    await page.addInitScript(() => {
      window.showOpenFilePicker = async () => { throw new DOMException('no picker in tests', 'AbortError') }
      const disks = window.__disks = {}
      window.__fakeHandle = (name, text) => {
        disks[name] = { text, mod: Date.now() }
        return { kind: 'file', name, queryPermission: async () => 'granted', requestPermission: async () => 'granted',
          getFile: async () => new File([disks[name].text], name, { lastModified: disks[name].mod }),
          createWritable: async () => { let buf = ''; return { write: async (s) => { buf += s }, abort: async () => {}, close: async () => { disks[name].text = buf; disks[name].mod += 1000 } } } }
      }
      window.showSaveFilePicker = async (o) => { window.__saveOpts = o; return window.__fakeHandle('new-doc.html', '') }
    })
    await page.reload(); await page.waitForFunction(() => !!window.offidia); await page.waitForSelector('.page-title')
    ok(await page.evaluate(() => typeof window.showOpenFilePicker === 'function'), 'file pickers are available')
    const first = await doc()
    ok(await page.evaluate(() => window.offidia.attachHandle(window.__fakeHandle('mine.html', window.offidia.serialize()))), 'connected to a fake file')
    await page.evaluate(() => localStorage.setItem('offidia:cloud-link:' + window.offidia.doc().docId, JSON.stringify({ p: 'dropbox', id: 'id:x', name: 'cloud.html' })))
    await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
    // 저장 안 된 변경이 있는 채로 새 문서를 시작해도, 연결된 파일에 마저 쓴다
    await page.evaluate(() => { const d = window.offidia.doc(); d.pages.push({ id: 'p-last', title: '마지막 변경', icon: '', parent: null, blocks: [{ id: 'b-last', type: 'p', html: 'x' }] }); window.offidia.loadDoc(d) })
    ok((await st()).dirty, 'has an unsaved change before starting')

    await openDocMenu()
    const items = await page.evaluate(() => [...document.querySelectorAll('.menu.doc-menu > *')].map((e) => e.textContent.trim()))
    const sec = items.findIndex((t) => t === '문서 작업')
    ok(sec >= 0 && items[sec + 1].startsWith('새 문서…'), '"새 문서…" is the first item of the 문서 작업 section', items)
    await page.keyboard.press('Escape')

    const text = await startNew()
    ok(text.includes('빈 문서에서 새로 시작') && text.includes('mine.html'), 'the dialog explains a detached start and that the current file keeps its document', text)
    const d = await doc(), s = await st()
    ok(d.docId !== first.docId && d.pages.length === 1 && d.title === '새 문서', 'a blank document with a new docId', { id: d.docId, pages: d.pages.length, title: d.title })
    ok(!s.connected && s.detached && s.mode === 'edit' && !s.dirty, 'not connected, detached, editing, nothing to save yet', s)
    const disk = await page.evaluate(() => window.__disks['mine.html'].text)
    ok(disk.includes('"p-last"') && disk.includes(first.docId), 'the original file got the last change and keeps its own document')
    ok(await page.evaluate(() => document.activeElement && document.activeElement.dataset.edit === 'title'), 'the caret is in the page title')
    ok(await page.evaluate((id) => !!localStorage.getItem('offidia:cloud-link:' + id), first.docId), 'the original file’s cloud link is kept for next time')
    await page.keyboard.press('Control+z'); await page.waitForTimeout(80)
    ok((await doc()).docId === d.docId && (await doc()).pages.length === 1, 'undo does not bring the old document back')

    // 새 문서의 저장: 상태 표시 → "새 문서 저장"(이 파일이 아니라 새 파일)
    await page.keyboard.type('새로 쓴 문서'); await page.waitForTimeout(400)
    ok((await st()).dirty, 'typing makes it dirty')
    await page.click('.status'); await page.waitForSelector('.modal')
    eq('status opens the new-document save dialog', await modalTitle(), '새 문서 저장')
    ok(!(await modalText()).includes('지금 열려 있는 이 HTML 파일을 고르세요'), 'it does not ask to pick the open HTML file')
    await page.click('.modal .acts button:has-text("새 파일로 저장…")')
    await page.waitForFunction(() => window.offidia.status().connected)
    const s2 = await st()
    ok(s2.file === 'new-doc.html' && !s2.dirty, 'saved to the new file and connected to it', s2)
    eq('suggested file name follows the document title', await page.evaluate(() => window.__saveOpts.suggestedName), '새 문서.html')
    const nd = await page.evaluate(() => window.__disks['new-doc.html'].text)
    ok(nd.includes(d.docId) && nd.includes('새로 쓴 문서') && nd.includes('<script'), 'the new file is a full offidia HTML with the new document')
    ok((await page.evaluate(() => window.__disks['mine.html'].text)).includes(first.docId), 'the original file is untouched')
    await page.keyboard.press('Enter'); await page.keyboard.type('본문'); await page.waitForTimeout(100)
    await page.evaluate(() => window.offidia.flush())
    ok((await page.evaluate(() => window.__disks['new-doc.html'].text)).includes('본문'), 'later edits are saved to the new file')

    // 연결 없는 새 문서에서 다시 "새 문서": 저장 안 된 변경은 그 문서의 임시본으로 남는다
    const t2 = await startNew()
    ok(t2.includes('new-doc.html'), 'the dialog names the connected file', t2)
    const d3 = await doc()
    await page.keyboard.type('셋째'); await page.waitForTimeout(400)
    ok((await st()).dirty && !(await st()).connected, 'third document: dirty and not connected')
    await startNew()
    ok(await page.evaluate((id) => { const v = JSON.parse(localStorage.getItem('offidia:draft:' + id) || 'null'); return !!v && v.body.includes('셋째') }, d3.docId), 'unsaved changes are kept as a draft of that document')
    // 언어를 바꾸면 창을 다시 연다: 저장하지 않은 새 문서면 먼저 묻는다
    await page.keyboard.type('넷째'); await page.waitForTimeout(300)
    await openDocMenu(); await page.click('.menu.doc-menu .item:has-text("설정")'); await page.waitForSelector('.modal.st') // 설정 창 › 일반 › 언어
    await page.click('.st-item[data-page="general"]')
    await page.selectOption('.st-row[data-key="lang"] select', 'en'); await page.waitForSelector('.modal .acts')
    eq('changing language asks first', await modalTitle(), '저장하지 않은 새 문서')
    await page.click('.modal .acts button:has-text("취소")'); await page.waitForTimeout(200)
    ok((await doc()).pages[0].title.includes('넷째'), 'cancel keeps the new document on screen')
    eq('cancel: the language select goes back', await page.inputValue('.st-row[data-key="lang"] select'), '')
    await page.keyboard.press('Escape'); await page.waitForSelector('.modal.st', { state: 'detached' })
    // 보기 모드에서 시작해도 연결을 묻지 않고 바로 편집한다
    await page.evaluate(() => window.offidia.setMode('view')); await page.waitForTimeout(80)
    await startNew()
    ok((await st()).mode === 'edit' && !(await page.$('.modal')), 'starting from view mode goes straight to editing')
    ok(!errs.length, 'no console errors', errs)
  } catch (e) {
    ok(false, 'test ran without throwing', e.stack || String(e))
  }
  await browser.close()
  process.exit(H.fails() ? 1 : 0)
})()
