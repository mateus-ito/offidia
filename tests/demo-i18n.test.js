// 시작 문서(데모)의 언어: 배포본 그대로인 문서(src/doc.json)는 화면 언어로 옮겨 보이고(demo-<언어>.js),
// 파일에 연결해도 다른 문서로 보지 않으며, 저장하면 옮긴 글이 들어간다. 한 글자라도 고친 문서는 옮기지 않는다.
const H = require('./lib/harness'), { chromium, ok, eq } = H
const fs = require('fs'), path = require('path')
const HANGUL = /[가-힣]/
const DOC = fs.readFileSync(path.join(H.ROOT, 'src', 'doc.json'), 'utf8')
const DOC_OPEN = 'id="offidia-doc">'
// 빌드한 앱에 문서 블록만 바꿔 넣는다(빌드가 시작 문서를 넣는 모양 그대로: 여는 태그 다음 줄부터)
function withDoc(name, doc) {
  const s = H.targetHtml({ hook: true })
  const i = s.indexOf(DOC_OPEN) + DOC_OPEN.length, j = s.indexOf('</script>', i)
  fs.writeFileSync(H.tmp(name), s.slice(0, i) + '\n' + doc + s.slice(j))
}
withDoc('demo.html', DOC)
// 호스팅 데모(GitHub Pages): 빌드 뒤 <html lang="en">으로 바꾼다. 예전 배포본은 data-default-ui-lang="en"도 달았다 — 어느 쪽이든 화면 언어는 브라우저를 따른다
for (const [name, tag] of [['hosted.html', '<html lang="en">'], ['hosted-old.html', '<html lang="en" data-default-ui-lang="en">']]) {
  const t = fs.readFileSync(H.tmp('demo.html'), 'utf8')
  if (!t.includes('<html lang="ko">')) throw new Error('built page has no <html lang="ko">')
  fs.writeFileSync(H.tmp(name), t.replace('<html lang="ko">', tag))
}
withDoc('demo-edited.html', DOC.replace('단순한 것이 오래 간다.', '단순한 것이 오래 간다!'))

;(async () => {
  const br = await chromium.launch()
  const open = async (file, locale, init) => {
    const ctx = await br.newContext({ locale, viewport: { width: 1300, height: 900 } })
    await ctx.addInitScript(H.noPicker)
    if (init) await ctx.addInitScript(init)
    const page = await ctx.newPage(); page.setDefaultTimeout(8000)
    const errs = H.watchErrors(page)
    await page.goto(H.url(file))
    await page.waitForFunction(() => !!window.offidia)
    return { ctx, page, errs, ev: (s) => page.evaluate((s) => window.__ev(s), s) }
  }
  // 수식 열의 값(행 다섯 개씩): 언어가 달라도 숫자는 같고 글은 옮겨져야 한다
  const FX = `JSON.stringify(S.doc.pages.filter((p) => p.db).flatMap((dbp) => dbp.db.props.filter((p) => p.type === 'formula').map((p) =>
    S.doc.pages.filter((r) => r.parent === dbp.id && !r.db).slice(0, 5).map((r) => { const v = formulaRaw(r, p, dbp); return v == null ? null : String(v) }))))`
  // 제목 서식 예시(이슈 #19): 어느 언어로 옮겨도 titleHtml의 글자가 title과 같아야 서식째 보인다(다르면 일반 글자로 떨어진다)
  const RICH = `(async () => {
    const wait = () => new Promise((r) => setTimeout(r, 250))
    location.hash = '#p/p-look-title'; await wait()
    const h1 = document.querySelector('h1.page-title'), a = h1 && h1.querySelector('a[data-page="p-dm-kickoff"]')
    const head = [!!richTitle(pageById('p-look-title')), !!richTitle(pageById('p-dm-t8')), !!a && a.textContent.includes(pageById('p-dm-kickoff').title), !!(h1 && h1.querySelector('span[data-color="red"]'))]
    location.hash = '#p/p-dm-tasks'; await wait()
    const cell = document.querySelector('.db-tr[data-row="p-dm-t8"] .rt a[data-page="p-dm-kickoff"]')
    return [...head, !!cell]
  })()`
  try {
    let fxKo
    {
      const T = await open('demo.html', 'ko-KR')
      eq('ko: 시작 문서는 한국어 그대로', await T.ev('[S.doc.title, S.doc.pages[0].title, docText(S.doc) === docText(normalizeDoc({ ...JSON.parse(BOOT_BLOCK), docId: S.doc.docId }))]'), ['offidia 데모', '시작하기', true])
      fxKo = JSON.parse(await T.ev(FX))
      ok(fxKo.flat().length > 5 && fxKo.flat().every((v) => v != null), 'ko: 수식 값이 나온다', fxKo)
      eq('ko: 제목 서식 예시(페이지 · DB 행)가 서식째 보인다', await T.ev(RICH), [true, true, true, true, true])
      ok(!T.errs.length, 'ko: no console errors', T.errs)
      await T.ctx.close()
    }
    {
      const T = await open('demo.html', 'en-US')
      eq('en: 데모를 영어로 옮긴다', await T.ev('[S.doc.title, S.doc.pages[0].title, document.title, dirty()]'), ['offidia demo', 'Getting started', 'Getting started — offidia demo', false])
      const left = await T.ev('(docText(S.doc).match(/.{0,30}[가-힣]+.{0,30}/g) || []).slice(0, 8)')
      ok(!left.length, 'en: 옮긴 문서 전체(제목 · 블록 · DB · 휴지통 · 템플릿 · 기록)에 한글이 없다', left)
      eq('en: 같은 원문도 자리(id)마다 옮긴다', await T.ev(`[pageById('p-dm-tasks').title, pageById('p-dm-tasks').db.props[0].name, blockById('b-dm-k16', pageById('p-dm-kickoff')).html, blockById('b-dm-p06', pageById('p-dm-proj')).html]`),
        ['Tasks', 'Task', 'Action items', 'Tasks'])
      const fxEn = JSON.parse(await T.ev(FX))
      eq('en: 수식(prop 이름을 옮긴 식)의 숫자는 한국어와 같다', fxEn.map((col) => col.map((v) => (v != null && /^[\d.]+$/.test(v) ? v : typeof v))), fxKo.map((col) => col.map((v) => (v != null && /^[\d.]+$/.test(v) ? v : typeof v))))
      ok(fxEn.flat().some((v) => /Past halfway|Approved/.test(v)), 'en: 수식의 글도 옮긴다', fxEn)
      eq('en: 옮긴 제목 서식 예시도 서식째 보인다', await T.ev(RICH), [true, true, true, true, true])
      const asset = await T.ev(`[atob(S.doc.assets['img-hero'].split(',')[1]), atob(S.doc.assets['avatar-1'].split(',')[1]).includes('>H<')]`)
      ok(asset[0].includes('Notes in a single file') && asset[1], 'en: 글자가 든 그림도 영어판으로 바꾼다', asset[0].slice(-120))
      // 페이지를 열어 보아도 본문에 한글이 없다
      const bad = []
      for (const id of ['p-start', 'p-demo', 'p-dm-proj', 'p-dm-tasks', 'p-help-page', 'p-look-title', 'p-help-db', 'p-help-keys']) {
        await T.page.evaluate((id) => { location.hash = '#p/' + id }, id)
        await T.page.waitForTimeout(250)
        const lines = (await T.page.evaluate(() => document.body.innerText)).split('\n').filter((l) => HANGUL.test(l))
        if (lines.length) bad.push([id, lines.slice(0, 3)])
      }
      ok(!bad.length, 'en: 데모 페이지 화면에 한글이 없다', bad)
      // 파일에 연결: 디스크의 문서(한국어 배포본)를 읽어도 같은 문서 → 묻지도 덮어쓰지도 않는다. 고치면 옮긴 글이 저장된다.
      const conn = await T.ev(`(async () => {
        let cur = '<!DOCTYPE html><html><head><title>t</title><script type="application/offidia+json" id="offidia-doc">\\n' + BOOT_BLOCK + '\\n</' + 'script></head><body></body></html>', mod = 1000, writes = 0
        const handle = { kind: 'file', name: 'demo.html', queryPermission: async () => 'granted', getFile: async () => new File([cur], 'demo.html', { lastModified: mod }),
          createWritable: async () => { let buf = ''; return { write: async (d) => { buf = typeof d === 'string' ? d : await d.text() }, close: async () => { cur = buf; mod++; writes++ }, abort: async () => {} } } }
        const same = docText(parseDocText(BOOT_BLOCK)) === docText(S.doc)
        const adopted = await adopt(handle, false)
        const before = { same, adopted, writes, title: S.doc.title, dirty: dirty() }
        checkpoint(); S.doc.pages[0].title = 'Getting started!'; touched()
        await flush()
        const body = extractDocBlock(cur)
        disconnect(false)
        return { ...before, after: writes, saved: body.includes('"title":"Getting started!"') && body.includes('"title": "offidia demo"'), hangul: /[가-힣]/.test(body) }
      })()`)
      eq('en: 파일에 연결해도 다른 문서로 보지 않고, 저장하면 영어 문서가 들어간다', conn,
        { same: true, adopted: true, writes: 0, title: 'offidia demo', dirty: false, after: 1, saved: true, hangul: false })
      ok(!T.errs.length, 'en: no console errors', T.errs)
      await T.ctx.close()
    }
    {
      const T = await open('demo.html', 'zh-CN')
      eq('zh: 데모를 중국어(간체)로 옮긴다', await T.ev('[S.doc.title, S.doc.pages[0].title, document.title, dirty()]'), ['offidia 演示', '快速上手', '快速上手 — offidia 演示', false])
      const left = await T.ev('(docText(S.doc).match(/.{0,30}[가-힣]+.{0,30}/g) || []).slice(0, 8)')
      ok(!left.length, 'zh: 옮긴 문서 전체에 한글이 없다', left)
      const fxZh = JSON.parse(await T.ev(FX))
      eq('zh: 수식(prop 이름을 옮긴 식)의 숫자는 한국어와 같다', fxZh.map((col) => col.map((v) => (v != null && /^[\d.]+$/.test(v) ? v : typeof v))), fxKo.map((col) => col.map((v) => (v != null && /^[\d.]+$/.test(v) ? v : typeof v))))
      ok(fxZh.flat().some((v) => /已过半|已验收/.test(v)), 'zh: 수식의 글도 옮긴다', fxZh)
      eq('zh: 옮긴 제목 서식 예시도 서식째 보인다', await T.ev(RICH), [true, true, true, true, true])
      const asset = await T.ev(`[decodeURIComponent(escape(atob(S.doc.assets['img-hero'].split(',')[1]))), decodeURIComponent(escape(atob(S.doc.assets['avatar-1'].split(',')[1]))).includes('>晓<'), decodeURIComponent(escape(atob(S.doc.assets['file-csv'].split(',')[1])))]`)
      ok(asset[0].includes('装在一个文件里的笔记') && asset[1] && asset[2].includes('林晓天') && !HANGUL.test(asset.join('')), 'zh: 글자가 든 그림 · CSV도 중국어판으로 바꾼다', asset[0].slice(-120))
      const bad = []
      for (const id of ['p-start', 'p-demo', 'p-dm-proj', 'p-dm-tasks', 'p-help-page', 'p-look-title', 'p-help-db', 'p-help-keys']) {
        await T.page.evaluate((id) => { location.hash = '#p/' + id }, id)
        await T.page.waitForTimeout(250)
        const lines = (await T.page.evaluate(() => document.body.innerText)).split('\n').filter((l) => HANGUL.test(l))
        if (lines.length) bad.push([id, lines.slice(0, 3)])
      }
      ok(!bad.length, 'zh: 데모 페이지 화면에 한글이 없다', bad)
      ok(!T.errs.length, 'zh: no console errors', T.errs)
      await T.ctx.close()
    }
    {
      const T = await open('demo.html', 'ja-JP')
      eq('ja: 데모를 일본어로 옮긴다', await T.ev('[S.doc.title, S.doc.pages[0].title, document.title, dirty()]'), ['offidiaデモ', 'はじめに', 'はじめに — offidiaデモ', false])
      const left = await T.ev('(docText(S.doc).match(/.{0,30}[가-힣]+.{0,30}/g) || []).slice(0, 8)')
      ok(!left.length, 'ja: 옮긴 문서 전체에 한글이 없다', left)
      const fxJa = JSON.parse(await T.ev(FX))
      eq('ja: 수식(prop 이름을 옮긴 식)의 숫자는 한국어와 같다', fxJa.map((col) => col.map((v) => (v != null && /^[\d.]+$/.test(v) ? v : typeof v))), fxKo.map((col) => col.map((v) => (v != null && /^[\d.]+$/.test(v) ? v : typeof v))))
      ok(fxJa.flat().some((v) => /半分超え|検収済み/.test(v)), 'ja: 수식의 글도 옮긴다', fxJa)
      eq('ja: 옮긴 제목 서식 예시도 서식째 보인다', await T.ev(RICH), [true, true, true, true, true])
      const asset = await T.ev(`[decodeURIComponent(escape(atob(S.doc.assets['img-hero'].split(',')[1]))), decodeURIComponent(escape(atob(S.doc.assets['avatar-1'].split(',')[1]))).includes('>空<'), decodeURIComponent(escape(atob(S.doc.assets['file-csv'].split(',')[1])))]`)
      ok(asset[0].includes('ファイルひとつに収まるノート') && asset[1] && asset[2].includes('高橋 空') && !HANGUL.test(asset.join('')), 'ja: 글자가 든 그림 · CSV도 일본어판으로 바꾼다', asset[0].slice(-120))
      // 시작 문서가 알려 주는 슬래시 명령은 일본어 화면의 이름으로 찾아진다
      const slash = await T.ev(`(() => { const t = JSON.stringify(S.doc); return [...new Set((t.match(/<code>\\/[^<]+<\\/code>/g) || []).map((c) => c.slice(7, -7)))] })()`)
      const notFound = await T.ev(`${JSON.stringify(slash)}.filter((q) => !slashItems(q, {}).some((it) => !it.section))`)
      ok(slash.length > 15 && !notFound.length, 'ja: 시작 문서의 /명령을 일본어 슬래시 메뉴가 찾는다', { slash, notFound })
      const bad = []
      for (const id of ['p-start', 'p-demo', 'p-dm-proj', 'p-dm-tasks', 'p-help-page', 'p-look-title', 'p-help-db', 'p-help-keys']) {
        await T.page.evaluate((id) => { location.hash = '#p/' + id }, id)
        await T.page.waitForTimeout(250)
        const lines = (await T.page.evaluate(() => document.body.innerText)).split('\n').filter((l) => HANGUL.test(l))
        if (lines.length) bad.push([id, lines.slice(0, 3)])
      }
      ok(!bad.length, 'ja: 데모 페이지 화면에 한글이 없다', bad)
      ok(!T.errs.length, 'ja: no console errors', T.errs)
      await T.ctx.close()
    }
    // ---- 아랍어 · 히브리어(오른쪽에서 왼쪽 화면, 이슈 #36): 옮긴 데모 · 그림 · CSV · /명령, 데모 문단은 오른쪽에서 왼쪽으로 판정된다 ----
    for (const [locale, lang, want, fxWord, hero, avatar, person] of [
      ['ar-EG', 'ar', ['عرض offidia التوضيحي', 'البدء', 'البدء — عرض offidia التوضيحي', false], /تجاوز المنتصف|تمت المراجعة/, 'ملاحظات في ملف واحد', '>س<', 'سما الخطيب'],
      ['he-IL', 'he', ['הדגמת offidia', 'צעדים ראשונים', 'צעדים ראשונים — הדגמת offidia', false], /מעל החצי|אושר/, 'פתקים בקובץ אחד', '>נ<', 'נועה כהן'],
    ]) {
      const T = await open('demo.html', locale)
      eq(`${lang}: 데모를 옮긴다`, await T.ev('[S.doc.title, S.doc.pages[0].title, document.title, dirty()]'), want)
      eq(`${lang}: 화면은 오른쪽에서 왼쪽`, await T.ev('[document.documentElement.lang, document.documentElement.dir]'), [lang, 'rtl'])
      const left = await T.ev('(docText(S.doc).match(/.{0,30}[가-힣]+.{0,30}/g) || []).slice(0, 8)')
      ok(!left.length, `${lang}: 옮긴 문서 전체에 한글이 없다`, left)
      const fx = JSON.parse(await T.ev(FX))
      eq(`${lang}: 수식(prop 이름을 옮긴 식)의 숫자는 한국어와 같다`, fx.map((col) => col.map((v) => (v != null && /^[\d.]+$/.test(v) ? v : typeof v))), fxKo.map((col) => col.map((v) => (v != null && /^[\d.]+$/.test(v) ? v : typeof v))))
      ok(fx.flat().some((v) => fxWord.test(v)), `${lang}: 수식의 글도 옮긴다`, fx)
      eq(`${lang}: 옮긴 제목 서식 예시도 서식째 보인다`, await T.ev(RICH), [true, true, true, true, true])
      const asset = await T.ev(`[decodeURIComponent(escape(atob(S.doc.assets['img-hero'].split(',')[1]))), decodeURIComponent(escape(atob(S.doc.assets['avatar-1'].split(',')[1]))), decodeURIComponent(escape(atob(S.doc.assets['file-csv'].split(',')[1])))]`)
      ok(asset[0].includes(hero) && asset[1].includes(avatar) && asset[2].includes(person) && asset[2].startsWith('\ufeff') && !HANGUL.test(asset.join('')), `${lang}: 글자가 든 그림 · CSV도 그 언어판으로 바꾼다`, asset[0].slice(-120))
      const slash = await T.ev(`(() => { const t = JSON.stringify(S.doc); return [...new Set((t.match(/<code>\\/[^<]+<\\/code>/g) || []).map((c) => c.slice(7, -7)))] })()`)
      const notFound = await T.ev(`${JSON.stringify(slash)}.filter((q) => !slashItems(q, {}).some((it) => !it.section))`)
      ok(slash.length > 15 && !notFound.length, `${lang}: 시작 문서의 /명령을 그 언어의 슬래시 메뉴가 찾는다`, { slash, notFound })
      const bad = [], ltr = []
      for (const id of ['p-start', 'p-demo', 'p-dm-proj', 'p-dm-tasks', 'p-help-page', 'p-look-title', 'p-help-db', 'p-help-keys']) {
        await T.page.evaluate((id) => { location.hash = '#p/' + id }, id)
        await T.page.waitForTimeout(250)
        const lines = (await T.page.evaluate(() => document.body.innerText)).split('\n').filter((l) => HANGUL.test(l))
        if (lines.length) bad.push([id, lines.slice(0, 3)])
        // 글 블록(코드 · 수식 빼고)은 첫 글자로 오른쪽에서 왼쪽이 된다: 왼쪽에서 오른쪽으로 판정된 블록이 없어야 한다
        ltr.push(...(await T.page.evaluate(() => [...document.querySelectorAll('.page .blocks .blk[data-dir-auto][dir="ltr"]')].map((b) => b.textContent.slice(0, 40)))).map((t) => id + ': ' + t))
      }
      ok(!bad.length, `${lang}: 데모 페이지 화면에 한글이 없다`, bad)
      ok(!ltr.length, `${lang}: 데모의 글 블록은 모두 오른쪽에서 왼쪽`, ltr)
      ok(!T.errs.length, `${lang}: no console errors`, T.errs)
      await T.ctx.close()
    }
    // ---- 독일어 · 포르투갈어(브라질) · 루마니아어: 옮긴 데모 · 수식 · 그림 · CSV · /명령 ----
    for (const [locale, lang, first, hero, csv] of [
      ['de-DE', 'de', 'Erste Schritte', 'Notizen in einer einzigen Datei', 'Designsystem ordnen'],
      ['pt-BR', 'pt', 'Primeiros passos', 'Notas em um único arquivo', 'Organizar o design system'],
      ['ro-RO', 'ro', 'Primii pași', 'Notițe într-un singur fișier', 'Organizarea sistemului de design'],
    ]) {
      const T = await open('demo.html', locale)
      eq(`${lang}: 데모를 옮긴다`, await T.ev('[UI_LANG, S.doc.pages[0].title, dirty()]'), [lang, first, false])
      const left = await T.ev('(docText(S.doc).match(/.{0,30}[가-힣]+.{0,30}/g) || []).slice(0, 8)')
      ok(!left.length, `${lang}: 옮긴 문서 전체에 한글이 없다`, left)
      const num = (v) => (v != null && /^[\d.]+$/.test(v) ? v : typeof v)
      eq(`${lang}: 수식(prop 이름을 옮긴 식)의 숫자는 한국어와 같다`, JSON.parse(await T.ev(FX)).map((col) => col.map(num)), fxKo.map((col) => col.map(num)))
      eq(`${lang}: 옮긴 제목 서식 예시도 서식째 보인다`, await T.ev(RICH), [true, true, true, true, true])
      const asset = await T.ev(`['img-hero', 'file-csv'].map((k) => decodeURIComponent(escape(atob(S.doc.assets[k].split(',')[1]))))`)
      ok(asset[0].includes(hero) && asset[1].includes(csv) && asset[1].startsWith('\ufeff') && !HANGUL.test(asset.join('')), `${lang}: 글자가 든 그림 · CSV도 그 언어판으로 바꾼다`, asset[1])
      const slash = await T.ev(`(() => { const t = JSON.stringify(S.doc); return [...new Set((t.match(/<code>\\/[^<]+<\\/code>/g) || []).map((c) => c.slice(7, -7)))] })()`)
      const notFound = await T.ev(`${JSON.stringify(slash)}.filter((q) => !slashItems(q, {}).some((it) => !it.section))`)
      ok(slash.length > 15 && !notFound.length, `${lang}: 시작 문서의 /명령을 그 언어의 슬래시 메뉴가 찾는다`, { slash, notFound })
      const bad = []
      for (const id of ['p-start', 'p-demo', 'p-dm-proj', 'p-dm-tasks', 'p-help-page', 'p-look-title', 'p-help-db', 'p-help-keys']) {
        await T.page.evaluate((id) => { location.hash = '#p/' + id }, id)
        await T.page.waitForTimeout(250)
        const lines = (await T.page.evaluate(() => document.body.innerText)).split('\n').filter((l) => HANGUL.test(l))
        if (lines.length) bad.push([id, lines.slice(0, 3)])
      }
      ok(!bad.length, `${lang}: 데모 페이지 화면에 한글이 없다`, bad)
      ok(!T.errs.length, `${lang}: no console errors`, T.errs)
      await T.ctx.close()
    }
    // ---- 호스팅 데모도 브라우저 언어로 열린다(“브라우저 설정 따르기”) ----
    for (const file of ['hosted.html', 'hosted-old.html']) {
      const got = []
      for (const locale of ['ko-KR', 'ja-JP', 'zh-CN', 'es-ES', 'fr-FR', 'ar-EG', 'he-IL', 'de-DE', 'pt-BR', 'ro-RO', 'it-IT']) {
        const T = await open(file, locale)
        got.push([locale, ...(await T.ev('[UI_LANG, S.doc.pages[0].title]'))])
        await T.ctx.close()
      }
      eq(`${file}: 호스팅 데모는 브라우저 언어로(모르는 언어는 영어)`, got,
        [['ko-KR', 'ko', '시작하기'], ['ja-JP', 'ja', 'はじめに'], ['zh-CN', 'zh', '快速上手'], ['es-ES', 'es', 'Primeros pasos'], ['fr-FR', 'fr', 'Premiers pas'], ['ar-EG', 'ar', 'البدء'], ['he-IL', 'he', 'צעדים ראשונים'], ['de-DE', 'de', 'Erste Schritte'], ['pt-BR', 'pt', 'Primeiros passos'], ['ro-RO', 'ro', 'Primii pași'], ['it-IT', 'en', 'Getting started']])
    }
    {
      // 언어를 영어로 골랐다가 “브라우저 설정 따르기”를 고르면 한국어 브라우저에서는 한국어로 돌아온다.
      // 영어는 연 페이지에서 저장하고 다시 열어 넣는다. init 스크립트에 sessionStorage 표시로 “처음 한 번만” 쓰게 하면 안 된다:
      // 리눅스 headless shell은 다시 연 문서의 init 스크립트에서 sessionStorage가 가끔(2~4%) 비어 보여 영어를 또 써 넣는다(CI에서 실패)
      const T = await open('hosted-old.html', 'ko-KR')
      await T.page.evaluate(() => localStorage.setItem('offidia:lang', '"en"'))
      await T.page.reload(); await T.page.waitForFunction(() => !!window.offidia)
      eq('hosted: saved English first', await T.ev('[UI_LANG, S.doc.pages[0].title]'), ['en', 'Getting started'])
      await T.ev('void openSettings("general")'); await T.page.waitForSelector('.st-row[data-key="lang"] select') // 설정 창 › General › Language
      eq('hosted: the language select shows English', await T.page.inputValue('.st-row[data-key="lang"] select'), 'en')
      await Promise.all([T.page.waitForNavigation(), T.page.selectOption('.st-row[data-key="lang"] select', '')])
      await T.page.waitForFunction(() => !!window.offidia)
      eq('hosted: “Use browser setting” → Korean browser → Korean', await T.ev("[UI_LANG, S.doc.pages[0].title, localStorage.getItem('offidia:lang')]"), ['ko', '시작하기', null])
      ok(!T.errs.length, 'hosted: no console errors', T.errs)
      await T.ctx.close()
    }
    {
      const T = await open('demo.html', 'ko-KR', () => localStorage.setItem('offidia:lang', '"en"'))
      eq('저장한 언어 설정(영어)을 따른다', await T.ev('[S.doc.title, S.doc.pages[0].title]'), ['offidia demo', 'Getting started'])
      // 기억한 파일 핸들로 다시 잇기(부팅 · ✏️ 편집): file:// 의 저장소는 모든 HTML이 함께 쓰므로 같은 이름 · 같은 docId의
      // 다른 폴더 파일(예전에 저장한 한국어 데모)이 기억돼 있을 수 있다 → 그 파일은 잇지 않고, 이 파일일 때만 잇는다
      const resume = await T.ev(`(async () => {
        window.__fake = (block) => ({ kind: 'file', name: FILE_NAME, queryPermission: async () => 'granted',
          getFile: async () => new File(['<title>t</title><script type="application/offidia+json" id="offidia-doc">\\n' + block + '\\n</' + 'script>'], FILE_NAME, { lastModified: 1 }),
          createWritable: async () => ({ write: async () => {}, close: async () => {}, abort: async () => {} }) })
        window.__other = docText(normalizeDoc(JSON.parse(BOOT_BLOCK.replace('단순한 것이 오래 간다.', '단순한 것이 오래 간다!'))))
        const keep = rememberedHandle
        const out = []
        for (const block of [window.__other, BOOT_BLOCK]) {
          rememberedHandle = async () => window.__fake(block)
          await resumeConnection(true)
          out.push([!!F.handle, F.handle ? S.mode : '-', S.doc.title, !!S.carried])
          disconnect(false); setMode('view')
        }
        rememberedHandle = keep
        return out
      })()`)
      eq('기억한 핸들: 다른 파일이면 잇지 않고(화면 그대로), 이 파일이면 잇는다', resume,
        [[false, '-', 'offidia demo', false], [true, 'edit', 'offidia demo', false]])
      // 묻지 않고 이어 온 다른 곳의 문서(클라우드 자동 연결 등): 완료 옆에 [버리기] → 연결을 끊고 이 파일의 문서로 돌아간다
      const carried = await T.ev(`(async () => {
        await adopt(window.__fake(window.__other.replace('"offidia-demo"', JSON.stringify(S.doc.docId))), false); setMode('edit')
        const before = [S.doc.title, S.carried && S.carried.from, ui.discardBtn.hidden, ui.modeBtn.textContent]
        const p = discardCarried()
        await new Promise((r) => setTimeout(r, 50))
        const btn = [...document.querySelectorAll('.modal button')].find((b) => /Discard and use/.test(b.textContent))
        btn.click(); await p
        return { before, after: [S.doc.title, S.doc.pages[0].title, !!F.handle, S.carried, ui.discardBtn.hidden, S.mode, dirty(), S.undo.length] }
      })()`)
      eq('이어 온 문서: [버리기]가 보이고, 누르면 연결을 끊고 이 파일의 (영어) 데모로 돌아간다', carried,
        { before: ['offidia 데모', 'demo.html', false, 'Done'], after: ['offidia demo', 'Getting started', false, null, true, 'view', false, 0] })
      ok(!T.errs.length, 'carried: no console errors', T.errs)
      await T.ctx.close()
    }
    {
      const T = await open('demo-edited.html', 'en-US')
      eq('고친 문서는 옮기지 않는다', await T.ev(`[S.doc.title, S.doc.pages[0].title, blockById('b-f8h7dqwz', pageById('p-demo')).html]`), ['offidia 데모', '시작하기', '단순한 것이 오래 간다!'])
      ok(!T.errs.length, 'edited: no console errors', T.errs)
      await T.ctx.close()
    }
  } finally {
    await br.close()
  }
  process.exit(H.fails() ? 1 : 0)
})()
