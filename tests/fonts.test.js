// 글꼴(이슈 #36): 글꼴 파일을 문서에 담아(doc.fonts + 자산) 페이지 스타일 · 문서 기본 글꼴로 쓰고, 이름을 바꾸거나 빼면 쓰던 곳도 따라간다.
// 저장했다 다시 열어도 남고, 글꼴이 아닌 파일은 담지 않는다. 이 브라우저의 글꼴(화면 · 본문 · 코드 이름, localStorage)은 CSS 변수로 바로 바뀐다.
const { H, check, fails } = require('./lib/blocks-env')
// 시험용 글꼴: 'A' 하나만 네모로 그린 636바이트 TTF(fontTools로 만듦, 이름 OffidiaTest)
const TEST_TTF = Buffer.from('AAEAAAAKAIAAAwAgT1MvMkUgRP0AAAEoAAAAYGNtYXAADACUAAABkAAAADRnbHlm99FWagAAAcwAAAAaaGVhZDAKaLgAAACsAAAANmhoZWEFegH2AAAA5AAAACRobXR4ArwAAAAAAYgAAAAGbG9jYQANAAAAAAHEAAAABm1heHAABAAGAAABCAAAACBuYW1ltY3sBQAAAegAAABscG9zdAAoAAAAAAJUAAAAJgABAAAAAQAAT463WV8PPPUAAwPoAAAAAOdOEo4AAAAA504SjgBkAAAB9AK8AAAAAwACAAAAAAAAAAEAAAMg/zgAAAJYAGQAZAH0AAEAAAAAAAAAAAAAAAAAAAABAAEAAAACAAQAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwJYAZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAAEEAQQMgAAAAAAMgAMgAAAAAAAAAAAAAAAAAAAAgAAACWAAAAGQAAAAAAAIAAAADAAAAFAADAAEAAAAUAAQAIAAAAAQABAABAAAAQf//AAAAQf///8AAAQAAAAAAAAAAAA0AAAABAGQAAAH0ArwAAwAAMxEhEWQBkAK8/UQAAAAAAAAEADYAAQAAAAAAAQALAAAAAQAAAAAAAgAHAAsAAwABBAkAAQAWABIAAwABBAkAAgAOAChPZmZpZGlhVGVzdFJlZ3VsYXIATwBmAGYAaQBkAGkAYQBUAGUAcwB0AFIAZQBnAHUAbABhAHIAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAJAAA', 'base64')
;(async () => {
  const { browser, ctx, page, errs: errors } = await H.open({ kind: 'empty+hook', name: 'test.html', timeout: 30000, ignore: null })
  await ctx.addInitScript(H.noPicker)
  await page.waitForSelector('.page-title')
  await page.evaluate(() => window.offidia.setMode('edit'))
  await page.waitForSelector('body.editing')
  const ev = (s) => page.evaluate((s) => window.__ev(s), s)
  const doc = () => page.evaluate(() => window.offidia.doc())
  const load = async (d) => {
    if (!(await page.evaluate((d) => window.offidia.loadDoc(d), d))) throw new Error('loadDoc failed')
    await page.evaluate(() => { location.hash = '#p/p1' })
    await page.waitForTimeout(80)
  }
  const pick = async (files) => {
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), ev('pickDocFonts()')])
    await fc.setFiles(files)
    await page.waitForTimeout(400)
  }
  try {
    // ---- 파일 이름 → 글꼴 이름 · 굵기 · 기울임 ----
    const info = await ev(`['NotoNaskhArabic-Bold.ttf', 'Vazirmatn[wght].woff2', 'Inter-Italic.woff2', 'Roboto-LightItalic.ttf', 'MyFont.otf', 'Heebo-VariableFont_wght.ttf', 'Lato_SemiBold.woff'].map((n) => { const x = fontFileInfo(n); return x.family + '|' + x.weight + '|' + (x.italic ? 'i' : '') })`)
    check('fontFileInfo', JSON.stringify(info) === JSON.stringify(['Noto Naskh Arabic|700|', 'Vazirmatn|100 900|', 'Inter|400|i', 'Roboto|300|i', 'My Font|400|', 'Heebo|100 900|', 'Lato|600|']), info)

    await load({ format: 'offidia/notes', version: 1, title: 'T', home: 'p1', pages: [
      { id: 'p1', title: 'Fonts', icon: '', parent: null, blocks: [{ id: 'a', type: 'p', html: 'AAAA' }] },
      { id: 'p2', title: 'Other', icon: '', parent: 'p1', blocks: [] }] })

    // ---- 글꼴이 아닌 파일은 담지 않는다 ----
    await pick([{ name: 'broken.ttf', mimeType: 'font/ttf', buffer: Buffer.from('not a font at all') }])
    check('broken font file is refused', !(await doc()).fonts)

    // ---- 담기 ----
    await pick([{ name: 'OffidiaTest-Regular.ttf', mimeType: 'font/ttf', buffer: TEST_TTF }])
    let d = await doc()
    const f = (d.fonts || [])[0] || {}
    check('font embedded: doc.fonts entry', d.fonts && d.fonts.length === 1 && f.family === 'Offidia Test' && f.weight === 400 && !f.italic && /^asset:font-/.test(f.src), d.fonts)
    check('font bytes stored as a font data URL', /^data:font\/ttf;base64,/.test(d.assets[f.src.slice(6)] || ''))
    const loaded = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some((x) => x.family.replace(/"/g, '') === 'Offidia Test' && x.status === 'loaded') })
    check('font face registered and loaded', loaded)
    check('used assets keep the font', await ev(`usedAssets(S.doc).has(S.doc.fonts[0].src.slice(6))`))
    // 같은 파일을 또 담아도 하나
    await pick([{ name: 'OffidiaTest-Regular.ttf', mimeType: 'font/ttf', buffer: TEST_TTF }])
    check('same file twice stays one entry', (await doc()).fonts.length === 1)

    // ---- 페이지 스타일: ••• › 스타일에 보이고, 고르면 그 글꼴로 ----
    const w0 = await page.evaluate(() => document.querySelector('[data-edit="a"]').getBoundingClientRect().width)
    await ev(`setPageLook('p1', 'font', 'doc:Offidia Test')`); await page.waitForTimeout(150)
    const ff = await page.evaluate(() => getComputedStyle(document.querySelector('.page')).fontFamily)
    check('page style uses the embedded font', /Offidia Test/.test(ff), ff)
    const span = await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('[data-edit="a"]')); return Math.round(r.getBoundingClientRect().width) })
    check('text is drawn with it (4 × 600 units at 16px ≈ 38px)', span >= 34 && span <= 42, { span, w0 })
    await ev(`openMoreMenu(document.querySelector('.topbar .tb-btn') || document.body)`).catch(() => {})
    await page.waitForTimeout(150)
    const menuFonts = await page.evaluate(() => [...document.querySelectorAll('.pl-fonts button')].map((b) => b.textContent))
    check('page style menu lists the embedded font', menuFonts.some((t) => t.includes('Offidia Test')), menuFonts)
    await page.keyboard.press('Escape')

    // ---- 문서 기본 글꼴 ----
    await ev(`setDocDefaultFont('Offidia Test')`); await page.waitForTimeout(100)
    const css = await page.evaluate(() => (document.getElementById('font-css') || {}).textContent || '')
    check('document default font goes into the page CSS', /\.page\{font-family:"Offidia Test",var\(--font\)\}/.test(css), css)

    // ---- 이름 바꾸기: 쓰던 페이지와 기본 글꼴도 ----
    await ev(`renameDocFont('Offidia Test', 'Box Font')`); await page.waitForTimeout(150)
    d = await doc()
    check('rename updates fonts, page style and default', d.fonts[0].family === 'Box Font' && d.font === 'Box Font' && d.pages.find((p) => p.id === 'p1').font === 'doc:Box Font', { fonts: d.fonts, font: d.font })
    check('renamed face is registered', await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some((x) => x.family.replace(/"/g, '') === 'Box Font' && x.status === 'loaded') }))

    // ---- 저장했다 다시 열기 ----
    const text = await ev(`docText(S.doc)`)
    check('saved text has fonts and the font asset', /"fonts": \[/.test(text) && /"font-[0-9a-z]+": "data:font\/ttf;base64,/.test(text))
    await load(text)
    d = await doc()
    check('reload keeps fonts', d.fonts && d.fonts[0].family === 'Box Font' && d.font === 'Box Font')

    // ---- 설정 창 ----
    await ev('void openSettings("doc")'); await page.waitForTimeout(200)
    const st = await page.evaluate(() => document.querySelector('.modal.st').innerText)
    check('settings › general lists the embedded font', /문서에 담은 글꼴/.test(st) && /Box Font/.test(st) && /문서 기본 글꼴/.test(st), st.slice(0, 400))
    await page.click('.st-item[data-page="appearance"]'); await page.waitForTimeout(100)
    const sp = await page.evaluate(() => document.querySelector('.modal.st').innerText)
    check('settings › appearance has font names and direction controls', /화면 글꼴/.test(sp) && /본문 글꼴/.test(sp) && /코드 글꼴/.test(sp) && /방향 컨트롤 항상 보이기/.test(sp))
    await page.keyboard.press('Escape'); await page.waitForTimeout(100)

    // ---- 빼기: 쓰던 페이지는 기본 글꼴로 ----
    await ev(`removeDocFont('Box Font')`); await page.waitForTimeout(150)
    d = await doc()
    check('remove drops fonts, default and page style', !d.fonts && !d.font && !d.pages.find((p) => p.id === 'p1').font)
    check('font asset is no longer saved', !/"font-[0-9a-z]+":/.test(await ev(`docText(S.doc)`)))
    check('face unregistered', !(await page.evaluate(() => [...document.fonts].some((x) => x.family.replace(/"/g, '') === 'Box Font'))))

    // ---- 이 브라우저의 글꼴 ----
    await ev(`setUserFont('ui', 'Tahoma'); setUserFont('mono', 'Courier New'); setUserFont('text', 'Georgia')`)
    const v = await page.evaluate(() => { const cs = getComputedStyle(document.documentElement); return { font: cs.getPropertyValue('--font').trim(), mono: cs.getPropertyValue('--mono').trim(), page: getComputedStyle(document.querySelector('.page')).fontFamily, ls: localStorage.getItem('offidia:fonts') } })
    check('user fonts: interface / code / text', v.font.startsWith('"Tahoma"') && v.mono.startsWith('"Courier New"') && v.page.startsWith('Georgia'), v)
    await ev(`setUserFont('ui', ''); setUserFont('mono', ''); setUserFont('text', '')`)
    const v2 = await page.evaluate(() => ({ font: getComputedStyle(document.documentElement).getPropertyValue('--font').trim(), ls: localStorage.getItem('offidia:fonts'), css: !!document.getElementById('font-css') }))
    check('clearing user fonts restores the defaults', !v2.font.startsWith('"Tahoma"') && v2.ls === null && !v2.css, v2)
  } catch (e) { console.log('EXC', e.stack); check('no exception', false) }
  check('no console errors', errors.length === 0, errors)
  await browser.close()
  process.exit(fails() ? 1 : 0)
})()
