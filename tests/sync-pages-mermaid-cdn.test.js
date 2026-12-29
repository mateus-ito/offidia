// 동기화 블록 × 페이지: 시작 문서 렌더 · 왕복, 잘라 붙이기(원본 이동), 페이지 복제, 원본 페이지 삭제(확인 창 없이 휴지통) → 사본 승격, Mermaid CDN 옵션
const H = require('./lib/harness'), { chromium, ok } = H
H.prep({'work.html':'full'})
const path = require('path')
const work = H.tmp('work.html')
;(async () => {
  const br = await chromium.launch()
  const ctx = await br.newContext({ viewport: { width: 1300, height: 900 } })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
  const page = await ctx.newPage()
  const errs = []
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
  page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
  await page.addInitScript(() => { delete window.showOpenFilePicker })
  await page.goto('file:///' + work.replace(/\\/g, '/'))
  const O = (fn, ...a) => page.evaluate(fn, ...a)
  // 시작 문서(1.3.0) 그대로: 보기 모드 렌더, 편집, 왕복
  ok(await page.locator('.blk').count() > 10, '1.3.0 시작 문서 렌더')
  const t0 = await O(() => window.offidia.docText())
  ok(await O((t) => window.offidia.loadDoc(t) && JSON.stringify(JSON.parse(window.offidia.docText()).pages.map((p) => p.blocks)) === JSON.stringify(JSON.parse(t).pages.map((p) => p.blocks)), t0), '1.3.0 문서 왕복 동일')
  await O(() => window.offidia.setMode('edit'))
  await page.waitForSelector('body.editing')
  const base = await O(() => window.offidia.doc())
  await O((d) => window.offidia.loadDoc(d), { ...base, home: 'p-a', pages: [
    { id: 'p-a', title: 'A', parent: null, blocks: [
      { id: 'a1', type: 'p', html: '첫 줄' },
      { id: 'sh', type: 'synced', sync: 's1', orig: true },
      { id: 'c1', type: 'p', html: '내용', indent: 1 },
      { id: 'a2', type: 'p', html: '끝 줄' },
      { id: 'm1', type: 'code', lang: 'mermaid', text: 'pie title Pets\n "Dogs" : 386\n "Cats" : 85' },
    ] },
    { id: 'p-b', title: 'B', parent: null, blocks: [{ id: 'sh2', type: 'synced', sync: 's1' }, { id: 'stale', type: 'p', html: '낡은 사본 내용', indent: 1 }] },
  ] })
  await O(() => { location.hash = '#p/p-a' }); await page.waitForTimeout(100)
  let d = await O(() => window.offidia.doc())
  ok(d.pages[1].blocks.length === 2 && d.pages[1].blocks[1].html === '내용', '파일의 낡은 사본 내용은 원본으로 덮임')
  // 잘라내기 → 다른 페이지에 붙여넣기 (원본 이동)
  await page.locator('[data-edit=c1]').click(); await page.keyboard.press('Escape'); await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Control+c')
  await page.waitForTimeout(100)
  await page.locator('[data-edit=a2]').click(); await page.keyboard.press('End'); await page.keyboard.press('Enter')
  await page.keyboard.press('Control+v'); await page.waitForTimeout(150)
  d = await O(() => window.offidia.doc())
  const hs = d.pages[0].blocks.filter((b) => b.type === 'synced')
  ok(hs.length === 2 && hs.filter((b) => b.orig).length === 1 && d.pages[0].blocks.filter((b) => b.html === '내용').length === 2, '블록 복사·붙여넣기 = 동기화된 사본: ' + JSON.stringify(d.pages[0].blocks.map((b) => b.id)))
  // 붙여 넣은 사본에서 타이핑
  const nh = hs.find((b) => b.id !== 'sh'), kid = d.pages[0].blocks[d.pages[0].blocks.findIndex((b) => b.id === nh.id) + 1]
  await page.locator(`[data-edit="${kid.id}"]`).click(); await page.keyboard.press('End'); await page.keyboard.type('+사본')
  d = await O(() => window.offidia.doc())
  ok(d.pages[0].blocks.find((b) => b.id === 'c1').html === '내용+사본' && d.pages[1].blocks[1].html === '내용+사본', '새 사본 편집 전파')
  ok(await page.locator('[data-edit=c1]').innerText() === '내용+사본', '같은 페이지 원본 화면 갱신')
  // 페이지 복제
  await O(() => { document.querySelector('.tnode[data-id=p-b] .ta button:last-child').click() })
  await page.locator('.menu .item', { hasText: '복제' }).click(); await page.waitForTimeout(100)
  d = await O(() => window.offidia.doc())
  const all = d.pages.flatMap((p) => p.blocks).filter((b) => b.type === 'synced')
  ok(all.length === 4 && all.filter((b) => b.orig).length === 1 && d.pages.flatMap((p) => p.blocks).filter((b) => b.html === '내용+사본').length === 4, '페이지 복제 뒤에도 한 묶음')
  const saved = JSON.parse(await O(() => window.offidia.docText()))
  ok(saved.pages.flatMap((p) => p.blocks).filter((b) => b.html === '내용+사본').length === 1, '저장은 한 곳')
  // 원본이 있는 페이지 삭제 → 승격
  await O(() => { location.hash = '#p/p-b' }); await page.waitForTimeout(100)
  await O(() => { document.querySelector('.tnode[data-id=p-a] .ta button:last-child').click() })
  await page.locator('.menu .item', { hasText: '삭제' }).click()
  await page.waitForTimeout(300)
  d = await O(() => window.offidia.doc())
  const rest = d.pages.flatMap((p) => p.blocks).filter((b) => b.type === 'synced')
  ok(rest.length === 2 && rest.filter((b) => b.orig).length === 1 && d.pages.flatMap((p) => p.blocks).filter((b) => b.html === '내용+사본').length === 2, '원본 페이지 삭제 → 사본 승격')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)
  d = await O(() => window.offidia.doc())
  ok(d.pages.find((p) => p.id === 'p-a').blocks.find((b) => b.id === 'sh').orig === true, '삭제 취소 → 원래 원본')
  // CDN 옵션
  await O(() => { location.hash = '#p/p-a' }); await page.waitForTimeout(100)
  ok((await page.locator('.blk[data-id=m1] .mmd-view').innerText()).includes('지원하지 않는'), 'CDN 꺼짐(기본): 안내')
  ok(await O(() => !document.querySelector('script[src*=jsdelivr]')), '기본값에서는 CDN 스크립트 없음')
  await page.locator('.ws-actions .ws-settings').click() // 설정 창 › 모양 › Mermaid 온라인 렌더러
  await page.locator('.st-item[data-page="appearance"]').click()
  await page.locator('.st-row[data-key="mermaid"] .st-sw').click()
  await page.keyboard.press('Escape'); await page.waitForSelector('.modal.st', { state: 'detached' })
  try {
    await page.waitForSelector('.blk[data-id=m1] .mmd-view svg', { timeout: 20000 })
    ok(true, 'CDN 켬: pie 다이어그램을 mermaid로 그림')
    await page.locator('.blk[data-id=m1] .mmd-view').screenshot({ path: H.tmp('cdn.png') })
  } catch { console.log('SKIP CDN 렌더(네트워크 없음?) — 안내문 유지: ' + (await page.locator('.blk[data-id=m1] .mmd-view').innerText()).slice(0, 30)) }
  const ser = await O(() => window.offidia.serialize())
  ok(!ser.includes('jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js"'), '직렬화에 CDN 스크립트 태그 없음')
  console.log('ERRORS', errs)
  ok(!errs.length, '콘솔 오류 없음')
  await br.close()
  console.log(H.fails() ? 'FAILED ' + H.fails() : 'ALL PASS')
})().catch((e) => { console.error('CRASH', e); process.exit(1) })
