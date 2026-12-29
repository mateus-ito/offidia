// 설정 창(이슈 #11, 노션의 설정처럼): 문서 메뉴의 "설정" · 사이드바 아래 톱니 · Ctrl+, 로 연다.
// 왼쪽 분류(이 브라우저: 일반 · 모양 · AI · 음성 인식 · MCP · 단축키 / 이 문서: 일반 · 암호 · 공유와 동기화 · 플러그인 / offidia: 정보 · 업데이트)와 설정 찾기, 오른쪽 줄의 조작(테마 · Mermaid · 휴지통 기한 · 문서 이름 · 자동 업데이트 확인),
// AI 프로바이더 칸(창에 바로 있고 고치면 곧바로 저장), 위에 띄우는 메뉴 · 팝오버와 Esc 의 차례, 보기 모드의 문서 설정, 좁은 창
const H = require('./lib/harness'), { ok, eq } = H
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook' })
  const ev = (f, a) => page.evaluate(f, a)
  const app = (src) => page.evaluate((s) => window.__ev(s), src)
  const w = (ms = 120) => page.waitForTimeout(ms)
  const isOpen = () => ev(() => !!document.querySelector('.modal.st'))
  const navItems = () => ev(() => [...document.querySelectorAll('.st-nav > *')].map((e) => (e.classList.contains('st-group') ? '#' : '') + e.textContent.trim()))
  const rows = () => ev(() => [...document.querySelectorAll('.st-main .st-row')].map((r) => r.dataset.key))
  const title = () => ev(() => document.querySelector('.st-main .st-title').textContent)
  const upd = (info) => app(`void updSave(${JSON.stringify(info)})`)
  // 정보 · 업데이트 분류 옆의 새 버전 알림 점: 숨김 · 파란색(강조색) · 자리 · 이름 제목
  const dot = (sel = '.st-item[data-page="about"] .st-dot') => ev((s) => {
    const d = document.querySelector(s); if (!d) return null
    const item = d.closest('.st-item'), chev = item && item.querySelector('.st-chev'), r = d.getBoundingClientRect(), ir = item.getBoundingClientRect()
    const p = document.createElement('span'); p.style.cssText = 'position:absolute;background:var(--accent)'; document.body.append(p)
    const accent = getComputedStyle(p).backgroundColor; p.remove()
    const cr = chev && getComputedStyle(chev).display !== 'none' ? chev.getBoundingClientRect() : null
    return { hidden: d.hidden, shown: getComputedStyle(d).display !== 'none', bg: getComputedStyle(d).backgroundColor, accent, title: d.title, label: d.getAttribute('aria-label'),
      w: r.width, h: r.height, rightGap: ir.right - r.right, toChev: cr ? cr.left - r.right : null, beforeChev: !cr || r.right <= cr.left + 1 }
  }, sel)

  // ---- 문서 메뉴: 설정 항목은 "설정" 하나로 ----
  await page.click('.ws-title'); await page.waitForSelector('.menu.doc-menu')
  const items = await ev(() => [...document.querySelectorAll('.menu.doc-menu .item .lb')].map((e) => e.firstChild.textContent.trim()))
  eq('문서 메뉴: 맨 위가 설정', items[0], '설정 · Settings')
  ok(!items.some((t) => /^(테마|단축키|언어|날짜 형식|AI 프로바이더|업데이트 확인|개인정보처리방침|Mermaid)/.test(t)), '문서 메뉴: 테마 · 언어 · AI · 업데이트 … 항목이 없다', items)
  await page.click('.menu.doc-menu .item:has-text("설정")'); await page.waitForSelector('.modal.st')
  ok(await ev(() => !document.querySelector('.menu')), '설정 창을 열면 메뉴는 닫힌다')
  eq('분류 목록', await navItems(), ['#이 브라우저', '일반', '모양', 'AI', '음성 인식', 'MCP', '단축키', '#이 문서', '일반', '암호', '공유와 동기화', '플러그인', '#offidia', '정보 · 업데이트'])
  eq('처음은 일반', await title(), '일반')
  ok(await ev(() => document.activeElement === document.querySelector('.st-search')), '찾기 칸에 초점')
  eq('일반 줄(한국어는 날짜 형식이 하나뿐이라 없다)', await rows(), ['lang', 'week', 'draft-auto']) // draft-auto: 브라우저 임시본 자동 복구
  const dOff = await dot()
  ok(dOff.hidden && !dOff.shown && dOff.w === 0 && dOff.h === 0, '새 버전 알림 점: 없으면 숨김', dOff)
  await page.click('.st-item[data-page="appearance"]')
  eq('모양 줄', await rows(), ['theme', 'status-bar', 'dir', 'font-ui', 'font-text', 'font-mono', 'mermaid'])

  // ---- 새 버전 알림 점: 있으면 정보 · 업데이트 옆에 파란 점 ---- (바로 켜고 끈다)
  await upd({ at: Date.now(), tag: 'v9.9.9', version: '9.9.9', name: '', notes: '', url: 'https://github.com/cr545l/offidia/releases/tag/v9.9.9', published: '' }); await w()
  const dOn = await dot()
  ok(dOn && !dOn.hidden && dOn.shown && dOn.bg === dOn.accent && dOn.w === 8 && dOn.h === 8 && dOn.rightGap >= 0 && dOn.rightGap <= 20 && dOn.beforeChev, '새 버전: 정보 · 업데이트 옆 파란 점', dOn)
  ok(dOn.title.includes('9.9.9') && dOn.label.includes('9.9.9'), '새 버전 점: 제목 · 이름으로 버전을 알린다', [dOn.title, dOn.label])
  await upd({ at: Date.now(), none: true }); await w()
  eq('새 버전이 사라지면 점도 숨긴다', (await dot()).hidden, true)

  // ---- 테마: 고르기 칸 → 앱 메뉴 → 다크 ----
  await page.click('.st-row[data-key="theme"] select'); await page.waitForSelector('.menu.menu-sel')
  ok(await ev(() => { const m = document.querySelector('.menu.menu-sel'), r = m.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.menu') === m }), '고르기 메뉴가 설정 창 위에 보인다')
  await page.keyboard.press('Escape'); await w()
  ok(await isOpen() && !(await ev(() => document.querySelector('.menu'))), 'Esc: 펼친 고르기 메뉴만 닫고 창은 둔다')
  await page.selectOption('.st-row[data-key="theme"] select', 'dark'); await w(200)
  eq('테마: 다크로', await ev(() => [document.documentElement.dataset.theme, localStorage.getItem('offidia:theme')]), ['dark', '"dark"'])
  await page.selectOption('.st-row[data-key="theme"] select', 'system'); await w(200)
  eq('테마: 시스템 설정으로(저장 값을 지운다)', await ev(() => localStorage.getItem('offidia:theme')), null)

  // ---- Mermaid 스위치 ----
  const sw = '.st-row[data-key="mermaid"] .st-sw'
  eq('Mermaid: 처음은 꺼짐', await ev((s) => document.querySelector(s).getAttribute('aria-checked'), sw), 'false')
  await page.click(sw)
  eq('Mermaid: 켜면 저장', await ev((s) => [document.querySelector(s).getAttribute('aria-checked'), localStorage.getItem('offidia:mermaid-cdn')], sw), ['true', 'true'])
  await page.click(sw)
  eq('Mermaid: 끄면 지운다', await ev(() => localStorage.getItem('offidia:mermaid-cdn')), null)

  // ---- 설정 찾기: 분류 · 구획 이름도 본다 ----
  await page.fill('.st-search', '시간'); await w()
  eq('찾기 "시간": 설명에 든 줄', [await title(), await rows()], ['찾은 설정', ['stt-keep', 'p2p-share', 'auto']]) // stt-keep: 설명의 "한 시간" · p2p-share: 설명의 "실시간" · auto: "12시간"
  await page.fill('.st-search', '언어와 지역'); await w()
  eq('찾기: 낱말을 모두 담은 줄만', await rows(), ['lang', 'week'])
  await page.fill('.st-search', '업데이트'); await w()
  eq('찾기 "업데이트": 정보 · 업데이트의 줄', await rows(), ['version', 'auto', 'releases', 'source', 'privacy'])
  await page.fill('.st-search', '굵게'); await w()
  ok((await rows()).length === 1 && /굵게/.test(await ev(() => document.querySelector('.st-main mark').parentElement.textContent)), '찾기 "굵게": 단축키 줄 · 찾은 글자 표시', await rows())
  await page.fill('.st-search', 'zzz없는설정'); await w()
  ok(await ev(() => !!document.querySelector('.st-empty')), '찾기: 맞는 것이 없으면 알린다')
  ok(await ev(() => !document.querySelector('.st-item[aria-current]')), '찾는 동안에는 고른 분류 표시가 없다')
  await page.click('.st-item[data-page="keys"]')
  eq('분류를 누르면 찾기를 비우고 그 분류로', await ev(() => [document.querySelector('.st-search').value, document.querySelector('.st-item[aria-current]').dataset.page]), ['', 'keys'])
  ok(await ev(() => [...document.querySelectorAll('.st-row')].some((r) => r.textContent.includes('설정') && r.querySelector('kbd')?.textContent === 'Ctrl+,')), '단축키: 설정 Ctrl+,')

  // ---- 음성 인식: AI 와 따로 분류 하나 (회의록의 음성 인식 설정 · stt.js) ----
  await page.click('.st-item[data-page="stt"]')
  eq('음성 인식 분류: AI 와 따로', await ev(() => [document.querySelector('.st-main .st-title').textContent, [...document.querySelectorAll('.st-main .st-row')].map((r) => r.dataset.key)]), ['음성 인식', ['stt', 'stt-model', 'stt-lang', 'stt-keep', 'stt-left']])

  // ---- AI: 프로바이더 고르기와 키 · 모델 칸이 창에 바로 있고, 고치면 곧바로 저장한다 ----
  await page.click('.st-item[data-page="ai"]')
  const aiDesc = () => ev(() => document.querySelector('.st-row[data-key="ai"] .st-desc').textContent)
  ok(/키를 넣지 않음/.test(await aiDesc()), 'AI: 지금 상태')
  eq('AI: 고르기 칸과 프로바이더마다의 칸 · 대화상자 없음', await ev(() => [!!document.querySelector('.st-row[data-key="ai"] select'), document.querySelectorAll('.st-main .ai-key').length, document.querySelectorAll('.modal').length]), [true, 5, 1])
  await page.fill('.st-row[data-key="ai-openai-key"] .ai-key', 'sk-test-0000000000000000000000000000')
  ok(/OpenAI 사용 중/.test(await aiDesc()), 'AI: 키를 넣으면 곧바로 줄 설명이 바뀐다')
  eq('AI: 곧바로 이 브라우저에 저장', await ev(() => JSON.parse(localStorage.getItem('offidia:ai-providers'))), { openai: { key: 'sk-test-0000000000000000000000000000' }, active: 'openai' })
  await page.fill('.st-search', 'anthropic'); await w()
  ok((await rows()).includes('ai-anthropic-key') && await ev(() => [...document.querySelectorAll('.st-main .st-sec h3')].some((e) => e.textContent === 'AI › Anthropic')), '찾기: AI 칸도 찾고 머리에 분류 › 프로바이더', await rows())
  await page.fill('.st-search', ''); await w()
  ok(await ev(() => document.activeElement === document.querySelector('.st-search')), 'AI: 찾기 칸에 초점이 남는다')
  await page.click('.st-row[data-key="ai-openai-key"] .ai-key')
  await page.keyboard.press('Escape'); await w()
  ok(!(await isOpen()), 'Esc: 키 칸에서도 설정 창을 닫는다')
  await ev(() => localStorage.removeItem('offidia:ai-providers'))

  // ---- 여는 다른 길: 톱니 단추 · Ctrl+, ----
  await page.click('.ws-actions .ws-settings'); await page.waitForSelector('.modal.st')
  eq('다시 열면 마지막으로 본 분류', await title(), 'AI')
  await page.mouse.click(5, 5); await w()
  ok(!(await isOpen()), '바깥을 누르면 닫힌다')
  await page.click('.page-title'); await page.keyboard.press('Control+Comma'); await page.waitForSelector('.modal.st')
  ok(await isOpen(), 'Ctrl+, 로 연다')

  // ---- 문서(보기 모드): 안내와 막힌 조작 ----
  await page.click('.st-item[data-page="doc"]')
  eq('보기 모드: 안내 줄 + 막힌 조작', await ev(() => [document.querySelector('.st-row[data-key="view"]') != null, document.querySelector('.st-row[data-key="name"] input').disabled,
    document.querySelector('.st-row[data-key="icon"] button').disabled, document.querySelector('.st-row[data-key="trash"] select').disabled]), [true, true, true, true])
  ok(await ev(() => !!document.querySelector('.st-row[data-key="me"]')) && (await rows()).includes('me'), '문서 분류: 구성원 구획의 나 줄(people-me.js)', await rows())
  await page.keyboard.press('Escape'); await w()
  await ev(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')

  // ---- 문서(편집 모드): 이름 · 휴지통 기한 · 아이콘 ----
  await page.keyboard.press('Control+Comma'); await page.waitForSelector('.modal.st')
  eq('문서 분류로 다시 열린다', await title(), '일반')
  ok(await ev(() => !document.querySelector('.st-row[data-key="view"]') && !document.querySelector('.st-row[data-key="name"] input').disabled), '편집 모드: 안내가 없고 바꿀 수 있다')
  const [before, iconBefore] = await ev(() => [window.offidia.doc().title, window.offidia.doc().icon])
  await page.fill('.st-row[data-key="name"] input', '새 이름'); await w()
  eq('이름: 문서 · 사이드바 · 탭 제목이 함께 바뀐다', await ev(() => [window.offidia.doc().title, document.querySelector('.ws-name').textContent, document.title.endsWith('새 이름')]), ['새 이름', '새 이름', true])
  await page.selectOption('.st-row[data-key="trash"] select', '7'); await w()
  eq('휴지통 기한: 문서에 저장', await ev(() => window.offidia.doc().trashDays), 7)
  await page.click('.st-row[data-key="icon"] button'); await w(250)
  const pick = await ev(() => { const p = document.querySelector('.menu.epick'); if (!p) return null; const r = p.getBoundingClientRect(); return { z: getComputedStyle(p).zIndex, top: document.elementFromPoint(r.left + r.width / 2, r.top + 20)?.closest('.menu') === p } })
  ok(pick && pick.top, '아이콘: 고르기 창이 설정 창 위에 보인다', pick)
  await page.fill('.menu.epick .ep-search input', 'rocket'); await page.keyboard.press('Enter'); await w(150)
  const picked = await ev(() => window.offidia.doc().icon)
  ok(picked && picked !== iconBefore && !(await ev(() => document.querySelector('.menu.epick'))), '아이콘: 고르면 문서에 들어간다', picked)
  ok(await ev(() => !!document.querySelector('.st-row[data-key="icon"] button .emo, .st-row[data-key="icon"] button img, .st-row[data-key="icon"] button svg')), '아이콘: 줄을 다시 그린다')
  await page.click('.st-row[data-key="icon"] button'); await page.waitForSelector('.menu.epick')
  await page.keyboard.press('Escape'); await w()
  ok(await isOpen() && !(await ev(() => document.querySelector('.menu.epick'))), 'Esc: 아이콘 고르기 창만 닫는다')
  await page.keyboard.press('Escape'); await w()
  await page.click('.page-title'); await page.keyboard.press('Control+z'); await w(150)
  eq('실행 취소: 아이콘부터', await ev(() => window.offidia.doc().icon), iconBefore)
  await page.keyboard.press('Control+z'); await w(150)
  eq('이름 바꾸기도 실행 취소된다', await ev(() => window.offidia.doc().title), before)

  // ---- 정보 · 업데이트: 자동 확인 스위치 ----
  await page.keyboard.press('Control+Comma'); await page.waitForSelector('.modal.st')
  await page.click('.st-item[data-page="about"]')
  ok(await ev(() => document.querySelector('.st-row[data-key="version"] .st-name').textContent.includes(window.offidia.version)), '정보: 지금 버전')
  const auto = '.st-row[data-key="auto"] .st-sw'
  eq('자동 확인: 자동화 브라우저에서는 꺼짐', await ev((s) => document.querySelector(s).getAttribute('aria-checked'), auto), 'false')
  await page.click(auto)
  eq('자동 확인: 켜면 저장', await ev(() => localStorage.getItem('offidia:update-auto')), 'true')
  await page.click(auto)
  eq('자동 확인: 끄면 false', await ev(() => localStorage.getItem('offidia:update-auto')), 'false')
  eq('정보: 바깥 주소는 새 탭으로', await ev(() => [...document.querySelectorAll('.st-main a')].map((a) => [a.target, a.rel])), [['_blank', 'noopener'], ['_blank', 'noopener'], ['_blank', 'noopener']])
  await page.keyboard.press('Escape'); await w()

  // ---- 좁은 창: 대화상자 대신 전체 화면 쪽지(분류 목록 → 분류를 누르면 설정 쪽지) ----
  await page.setViewportSize({ width: 600, height: 800 }); await w()
  await app('void openSettings()'); await page.waitForSelector('.st-full')
  ok(await ev(() => !document.querySelector('.modal.st')), '좁은 창: 대화상자가 아니라 전체 화면 쪽지')
  ok(await ev(() => { const m = document.querySelector('.st-full').getBoundingClientRect(); return m.width >= innerWidth && m.height >= innerHeight }), '좁은 창: 화면을 채운다')
  eq('좁은 창: 분류 목록이 먼저', await ev(() => [...document.querySelectorAll('.st-full .st-nav .st-item')].map((e) => e.dataset.page)), ['general', 'appearance', 'ai', 'stt', 'mcp', 'keys', 'doc', 'crypt', 'p2p', 'plugins', 'about'])
  ok(await ev(() => getComputedStyle(document.querySelector('.st-full .st-nav')).flexDirection === 'column' && getComputedStyle(document.querySelector('.st-full .st-main')).display === 'none'), '좁은 창: 분류는 전체 화면 세로 목록')
  ok(await ev(() => document.activeElement !== document.querySelector('.st-search')), '좁은 창: 찾기 칸에 초점을 보내 키보드를 띄우지 않는다')
  eq('좁은 창: 찾기 칸이 있다', await ev(() => document.querySelector('.st-full .st-search').placeholder), '설정 찾기')
  // 분류를 누르면 그 설정 쪽지가 전체 화면으로 열린다
  await page.click('.st-full .st-item[data-page="general"]'); await w()
  ok(await ev(() => !!document.querySelector('.st-full.st-cat') && getComputedStyle(document.querySelector('.st-full .st-main')).display === 'block' && getComputedStyle(document.querySelector('.st-full .st-nav')).display === 'none'), '좁은 창: 분류를 누르면 설정 쪽지가 전체 화면으로')
  eq('좁은 창: 분류 이름은 머리 줄에', await ev(() => [document.querySelector('.st-head-title').textContent, getComputedStyle(document.querySelector('.st-full .st-main .st-title')).display]), ['일반', 'none'])
  eq('좁은 창: 일반 줄', await rows(), ['lang', 'week', 'draft-auto'])
  // 모바일: 줄의 조작은 설명 아래, 구획 제목의 조작은 제목 오른쪽
  await app('void ST.cur.show("appearance")'); await w()
  const below = await ev(() => ['theme', 'mermaid', 'font-ui'].map((key) => {
    const r = document.querySelector(`.st-row[data-key="${key}"]`), t = r.querySelector('.st-text').getBoundingClientRect(), c = r.querySelector('.st-ctl').getBoundingClientRect()
    return [getComputedStyle(r).flexDirection, c.top >= t.bottom, Math.abs(c.left - t.left) <= 1]
  }))
  eq('좁은 창: 줄의 조작은 설명 아래', below, [['column', true, true], ['column', true, true], ['column', true, true]])
  await app('void ST.cur.show("plugins")'); await w()
  const headLayout = await ev(() => {
    const h = document.querySelector('.st-sec-head'), t = h.querySelector('h3').getBoundingClientRect(), e = h.querySelector('.st-sec-end button').getBoundingClientRect()
    return [getComputedStyle(h).flexDirection, getComputedStyle(h).justifyContent, e.left >= t.right, Math.abs((e.top + e.bottom) / 2 - (t.top + t.bottom) / 2) < 20]
  })
  eq('좁은 창: 제목의 조작은 제목 오른쪽', headLayout, ['row', 'space-between', true, true])
  await app('void ST.cur.show("appearance")'); await w()
  // 설정은 대화상자와 똑같이 동작한다
  await page.selectOption('.st-row[data-key="theme"] select', 'dark'); await w(200)
  eq('좁은 창: 테마 바꾸기', await ev(() => document.documentElement.dataset.theme), 'dark')
  await page.selectOption('.st-row[data-key="theme"] select', 'system'); await w(200)
  // 설정이 떠 있으면 전역 단축키는 쉰다: 가려진 문서가 바뀌지 않는다
  await app('void enterEdit()'); await w(300)
  await app('void sideNewPage()'); await w(300)
  const doc = () => app('[S.mode, S.pageId, JSON.stringify(S.doc.pages)]')
  await app('void ST.cur.show("appearance")'); await w()
  ok(await ev(() => document.activeElement === document.querySelector('.st-full')), '좁은 창: 분류를 열면 초점은 설정 쪽지에')
  const docWas = await doc()
  for (const k of ['Control+z', 'Control+Alt+n', 'Control+Alt+e', 'Control+p', 'Control+j']) { await page.keyboard.press(k); await w() }
  eq('좁은 창: 전역 단축키가 뒤의 문서를 바꾸지 않는다', await doc(), docWas)
  ok(await ev(() => document.querySelectorAll('.modal-back').length === 1 && !document.body.classList.contains('ai-open')), '좁은 창: 단축키로 검색 · AI 채팅이 열리지 않는다')
  eq('좁은 창: 대화상자로 알린다', await ev(() => { const e = document.querySelector('.st-full'); return [e.getAttribute('role'), e.getAttribute('aria-modal'), e.getAttribute('aria-label')] }), ['dialog', 'true', '설정'])
  await page.emulateMedia({ media: 'print' })
  eq('좁은 창: 인쇄에는 나오지 않는다', await ev(() => getComputedStyle(document.querySelector('.st-full')).display), 'none')
  await page.emulateMedia({ media: null })
  // 뒤로: 분류 목록으로
  await page.click('.st-full .st-backbtn'); await w()
  ok(await ev(() => !document.querySelector('.st-full.st-cat') && getComputedStyle(document.querySelector('.st-full .st-nav')).display === 'flex'), '좁은 창: 뒤로 → 분류 목록')
  // 좁은 창의 분류 목록에도 새 버전 알림 점(화살표 앞, 오른쪽)
  await upd({ at: Date.now(), tag: 'v9.9.9', version: '9.9.9', name: '', notes: '', url: 'https://github.com/cr545l/offidia/releases/tag/v9.9.9', published: '' }); await w()
  const dN = await dot('.st-full .st-item[data-page="about"] .st-dot')
  ok(dN && !dN.hidden && dN.shown && dN.bg === dN.accent && dN.w === 8 && dN.h === 8 && dN.beforeChev && dN.toChev >= 0 && dN.toChev <= 20 && dN.rightGap <= 60 && dN.title.includes('9.9.9'), '좁은 창: 새 버전이 있으면 정보 · 업데이트 옆에 파란 점', dN)
  await upd({ at: Date.now(), none: true }); await w()
  eq('좁은 창: 새 버전이 사라지면 점도 숨긴다', (await dot('.st-full .st-item[data-page="about"] .st-dot')).hidden, true)
  // 찾기: 모든 분류에서 맞는 줄
  await page.fill('.st-full .st-search', '업데이트'); await w()
  ok(await ev(() => !!document.querySelector('.st-full.st-find-on') && getComputedStyle(document.querySelector('.st-full .st-nav')).display === 'none' && document.querySelectorAll('.st-full .st-main .st-row').length > 0), '좁은 창: 찾기 → 맞는 줄')
  await page.click('.st-full .st-x'); await w()
  ok(await ev(() => !document.querySelector('.st-full')), '좁은 창: 닫기 단추로 닫는다')
  // 다른 곳에서 분류를 지정해 열면 그 쪽지부터
  await app('void openSettings("doc")'); await page.waitForSelector('.st-full.st-cat')
  eq('좁은 창: 분류를 지정해 열면 그 쪽지', await ev(() => [document.querySelector('.st-head-title').textContent, !document.querySelector('.st-backbtn').hidden]), ['일반', true])
  // Esc: 분류 쪽지에서는 목록으로, 목록에서는 닫는다
  await page.keyboard.press('Escape'); await w()
  ok(await ev(() => !!document.querySelector('.st-full') && !document.querySelector('.st-full.st-cat')), '좁은 창 Esc: 분류 쪽지 → 분류 목록')
  await page.keyboard.press('Escape'); await w()
  ok(await ev(() => !document.querySelector('.st-full')), '좁은 창 Esc: 목록에서 닫는다')
  // 넓은 창으로 돌아오면 대화상자
  await page.setViewportSize({ width: 1300, height: 900 }); await w()
  await app('void openSettings()'); await page.waitForSelector('.modal.st')
  ok(await ev(() => !document.querySelector('.st-full')), '넓은 창: 다시 대화상자')
  await page.keyboard.press('Escape'); await w()

  // ---- 창을 여는 동안 너비가 바뀌면: 대화상자 ↔ 전체 화면 쪽지(분류 목록부터) ----
  await app('void openSettings("keys")'); await page.waitForSelector('.modal.st')
  await page.setViewportSize({ width: 600, height: 800 })
  await page.waitForSelector('.st-full')
  ok(await ev(() => !document.querySelector('.modal.st')), '열린 채 좁아지면: 대화상자 대신 전체 화면 쪽지')
  eq('열린 채 좁아지면: 분류 목록부터', await ev(() => [!!document.querySelector('.st-full:not(.st-cat)'), [...document.querySelectorAll('.st-full .st-nav .st-item')].map((e) => e.dataset.page), getComputedStyle(document.querySelector('.st-full .st-main')).display]), [true, ['general', 'appearance', 'ai', 'stt', 'mcp', 'keys', 'doc', 'crypt', 'p2p', 'plugins', 'about'], 'none'])
  ok(await ev(() => getComputedStyle(document.querySelector('.st-full .st-nav')).flexDirection === 'column'), '열린 채 좁아지면: 분류는 세로 목록(위쪽 가로 줄이 아니다)')
  await page.click('.st-full .st-item[data-page="keys"]'); await w()
  ok(await ev(() => document.querySelector('.st-full.st-cat .st-head-title').textContent === '단축키'), '열린 채 좁아진 쪽지: 고른 분류를 연다')
  await page.setViewportSize({ width: 1300, height: 900 })
  await page.waitForSelector('.modal.st')
  ok(await ev(() => !document.querySelector('.st-full') && document.querySelector('.st-main .st-title').textContent === '단축키' && document.querySelector('.st-item[aria-current="page"]').dataset.page === 'keys'), '분류 쪽지에서 넓어지면: 그 분류의 대화상자')
  await page.fill('.st-search', '업데이트'); await w()
  await page.setViewportSize({ width: 600, height: 800 })
  await page.waitForSelector('.st-full.st-find-on')
  ok(await ev(() => !!document.querySelector('.st-full.st-find-on .st-main .st-row') && getComputedStyle(document.querySelector('.st-full .st-nav')).display === 'none'), '찾는 중에 좁아지면: 찾기 결과를 전체 화면으로')
  await page.setViewportSize({ width: 1300, height: 900 })
  await page.waitForSelector('.modal.st')
  eq('찾는 중에 넓어지면: 찾기 칸과 결과를 지킨다', await ev(() => [document.querySelector('.st-search').value, document.querySelector('.st-main .st-title').textContent]), ['업데이트', '찾은 설정'])
  await page.keyboard.press('Escape'); await w()

  ok(!errs.length, 'no console errors', errs.slice(0, 10))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
