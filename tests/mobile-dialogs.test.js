// 좁은 화면(휴대폰 너비): 검색 · 라이브러리 · 할 일 · 가져오기 창은 전체 화면을 채운다.
// 검색 · 가져오기 창에도 다른 창과 같은 머리 줄(제목 · 닫기 단추)이 있고, 창 너비가 바뀌어도 바로 따른다.
const H = require('./lib/harness'), { ok, eq } = H
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', viewport: { width: 390, height: 844 } })
  const ev = (f, a) => page.evaluate(f, a)
  const app = (src) => page.evaluate((s) => window.__ev(s), src)
  const w = (ms = 150) => page.waitForTimeout(ms)
  const box = (sel) => ev((s) => {
    const el = document.querySelector(s); if (!el) return null
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el)
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
      vw: innerWidth, vh: innerHeight, pos: cs.position, radius: cs.borderRadius, bg: cs.backgroundColor,
      backdrop: cs.backdropFilter, pageBg: getComputedStyle(document.body).backgroundColor }
  }, sel)
  const fills = (b, label) => {
    ok(b && b.left <= 0.5 && b.top <= 0.5 && b.right >= b.vw - 0.5 && b.bottom >= b.vh - 0.5 && b.pos === 'fixed' && b.radius === '0px' &&
      b.bg === b.pageBg && (b.backdrop === 'none' || !b.backdrop), label + ': 전체 화면을 채우고 바탕은 문서와 같은 불투명색이다', b)
  }
  const head = (sel) => ev((s) => {
    const m = document.querySelector(s)
    return { title: m?.querySelector('.xp-head h2')?.textContent.trim() || '', x: !!m?.querySelector('.xp-head .xp-x') }
  }, sel)

  // ---- 검색: 좁은 화면에서 전체 화면 + 제목 · 닫기 단추 ----
  await app('void openSearch()'); await page.waitForSelector('.modal.search'); await w()
  const sh = await head('.modal.search')
  ok(sh.title.includes('검색') && sh.x, '좁은 화면 검색: 제목과 닫기 단추', sh)
  fills(await box('.modal.search'), '좁은 화면 검색')
  ok(await ev(() => { const r = document.querySelector('.search .results'); const cs = getComputedStyle(r); return cs.flexGrow === '1' && cs.overflowY === 'auto' }), '좁은 화면 검색: 결과 목록이 남은 높이를 채우고 스크롤한다')
  await page.click('.modal.search .xp-x'); await w()
  ok(await ev(() => !document.querySelector('.modal-back')), '좁은 화면 검색: 닫기 단추로 닫는다')

  // ---- 라이브러리: 좁은 화면에서 전체 화면 ----
  // 사이드바가 열린 채(본문 어둡게 덮는 ::after 가 켜진 채) 열어도 줄의 .main 에 그 덮개가 얹히지 않는다
  await ev(() => document.body.classList.remove('side-hidden')); await w()
  await app('void openLibrary("pages")'); await page.waitForSelector('.modal.xp.lib'); await w()
  ok((await head('.modal.xp.lib')).title.includes('라이브러리'), '좁은 화면 라이브러리: 제목')
  fills(await box('.modal.xp.lib'), '좁은 화면 라이브러리')
  ok(await ev(() => {
    const m = document.querySelector('.lib-row .main')
    return getComputedStyle(m, '::after').content === 'none' && getComputedStyle(m).position === 'static' && getComputedStyle(m).backgroundColor === 'rgba(0, 0, 0, 0)'
  }), '좁은 화면 라이브러리: 항목 바탕은 데스크톱처럼 그대로다(본문 덮개가 항목에 얹히지 않는다)')
  ok(await ev(() => getComputedStyle(document.querySelector('#app > main.main'), '::after').content !== 'none'), '좁은 화면 라이브러리: 본문 덮개는 그대로 있다')
  // 보기 모드에서도(휴대폰 너비) 모든 항목에 "즐겨찾기에 추가" 별 단추가 보인다(보기 모드에서는 문서를 바꾸지 않는다)
  ok(await app("S.mode") === 'view', '좁은 화면 라이브러리: 보기 모드에서 시험')
  const stars = await ev(() => [...document.querySelectorAll('.lib-row')].map((r) => {
    const b = r.querySelector('.lib-star'); return b ? { id: r.dataset.id, opacity: getComputedStyle(b).opacity, label: b.getAttribute('aria-label') || b.title } : null
  }))
  ok(stars.length > 1 && stars.every((s) => s && s.opacity === '1' && s.label.includes('즐겨찾기에 추가')), '좁은 화면 라이브러리: 모든 항목에 즐겨찾기 별 단추가 보인다', stars)
  const favId = stars[stars.length - 1].id
  await page.click(`.lib-row[data-id="${favId}"] .lib-star`); await w()
  ok(!(await app(`isFav(pageById('${favId}'))`)) && await ev(() => !!document.querySelector('.modal.xp.lib') && /편집 모드/.test(document.querySelector('.toast')?.textContent || '')),
    '좁은 화면 라이브러리: 보기 모드에서는 편집 모드에서 바꿀 수 있다고 알리고 창은 그대로 열려 있다')
  await page.click('.modal.xp.lib .xp-x'); await w()
  ok(await ev(() => !document.querySelector('.modal-back')), '좁은 화면 라이브러리: 닫기 단추로 닫는다')
  // 편집 모드에서는 별 단추로 즐겨찾기를 켜고 끄며, 눌러도 창이 닫히지 않는다
  await app("setMode('edit')"); await w()
  await app('void openLibrary("pages")'); await page.waitForSelector('.modal.xp.lib'); await w()
  await page.click(`.lib-row[data-id="${favId}"] .lib-star`); await w()
  ok(await app(`isFav(pageById('${favId}'))`) && await ev((id) => document.querySelector(`.lib-row[data-id="${id}"] .lib-star`)?.classList.contains('on'), favId),
    '좁은 화면 라이브러리: 별 단추로 즐겨찾기에 넣는다')
  ok(await ev(() => !!document.querySelector('.modal.xp.lib')), '좁은 화면 라이브러리: 별을 눌러도 창은 그대로 열려 있다')
  await page.click(`.lib-row[data-id="${favId}"] .lib-star`); await w()
  ok(!(await app(`isFav(pageById('${favId}'))`)), '좁은 화면 라이브러리: 다시 눌러 즐겨찾기에서 뺀다')
  await page.click('.modal.xp.lib .xp-x'); await w()
  ok(await ev(() => !document.querySelector('.modal-back')), '좁은 화면 라이브러리: 편집 모드에서도 닫기 단추로 닫는다')
  await app("setMode('view')"); await w()

  // ---- 할 일: 좁은 화면에서 전체 화면 ----
  await app('void openTasks()'); await page.waitForSelector('.modal.xp.tasks'); await w()
  ok((await head('.modal.xp.tasks')).title.includes('할 일'), '좁은 화면 할 일: 제목')
  fills(await box('.modal.xp.tasks'), '좁은 화면 할 일')
  await page.click('.modal.xp.tasks .xp-x'); await w()
  ok(await ev(() => !document.querySelector('.modal-back')), '좁은 화면 할 일: 닫기 단추로 닫는다')

  // ---- 가져오기: 좁은 화면에서 전체 화면 + 제목 · 닫기 단추 ----
  await app('void openImportDialog()'); await page.waitForSelector('.modal.xp.imp'); await w()
  const ih = await head('.modal.xp.imp')
  ok(ih.title.includes('가져오기') && ih.x, '좁은 화면 가져오기: 제목과 닫기 단추', ih)
  fills(await box('.modal.xp.imp'), '좁은 화면 가져오기')
  ok(await ev(() => { const f = document.querySelector('.modal.xp.imp > .x-form'), a = document.querySelector('.modal.xp.imp > .acts'); const cs = getComputedStyle(f); return cs.flexGrow === '1' && cs.overflowY === 'auto' && getComputedStyle(a).flexShrink === '0' }),
    '좁은 화면 가져오기: 본문이 남은 높이를 채우고 스크롤하며 단추 줄은 아래에 남는다')
  await page.click('.modal.xp.imp .xp-x'); await w()
  ok(await ev(() => !document.querySelector('.modal-back')), '좁은 화면 가져오기: 닫기 단추로 닫는다')

  // ---- 넓은 화면: 대화상자 그대로, 검색 · 가져오기에도 제목 · 닫기 단추 ----
  await page.setViewportSize({ width: 1300, height: 900 }); await w()
  await app('void openSearch()'); await page.waitForSelector('.modal.search'); await w()
  ok((await head('.modal.search')).x, '넓은 화면 검색: 닫기 단추')
  const wideSearch = await box('.modal.search')
  ok(wideSearch.width < wideSearch.vw && wideSearch.height < wideSearch.vh, '넓은 화면 검색: 전체 화면이 아니다', wideSearch)
  await page.click('.modal.search .xp-x'); await w()
  ok(await ev(() => !document.querySelector('.modal-back')), '넓은 화면 검색: 닫기 단추로 닫는다')
  await app('void openImportDialog()'); await page.waitForSelector('.modal.xp.imp'); await w()
  ok((await head('.modal.xp.imp')).x, '넓은 화면 가져오기: 닫기 단추')
  const wideImp = await box('.modal.xp.imp')
  ok(wideImp.width < wideImp.vw && wideImp.height < wideImp.vh, '넓은 화면 가져오기: 전체 화면이 아니다', wideImp)
  await page.click('.modal.xp.imp .xp-x'); await w()
  ok(await ev(() => !document.querySelector('.modal-back')), '넓은 화면 가져오기: 닫기 단추로 닫는다')
  await app('void openLibrary("pages")'); await page.waitForSelector('.modal.xp.lib'); await w()
  const wideLib = await box('.modal.xp.lib')
  ok(wideLib.width < wideLib.vw && wideLib.height < wideLib.vh, '넓은 화면 라이브러리: 대화상자', wideLib)
  await page.setViewportSize({ width: 390, height: 844 }); await w()
  fills(await box('.modal.xp.lib'), '열린 채 좁아진 라이브러리')
  await page.keyboard.press('Escape'); await w()

  ok(!errs.length, 'no page errors', errs)
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(1) })
