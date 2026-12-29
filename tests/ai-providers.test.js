// AI 프로바이더 설정: 설정 창 › AI 에 칸이 바로 있다(따로 뜨는 대화상자 없음). OpenAI · OpenRouter 키와 기본 모델을 고치면 곧바로
// 이 브라우저(localStorage)에만 저장하고 문서 · 저장 파일에는 넣지 않는다(로컬 모델 칸은 ai-local.test.js, Anthropic은 ai-anthropic.test.js, 직접 추가하는 곳은 ai-custom.test.js).
// 연결 확인은 프로바이더 주소를 가로채 가짜 응답으로 본다(네트워크를 쓰지 않는다).
const H = require('./lib/harness'), { ok, eq } = H
const OPENAI_KEY = 'sk-test-openai-1234567890abcd'
const OR_KEY = 'sk-or-v1-test-openrouter-wxyz'
const LS = 'offidia:ai-providers'
;(async () => {
  // 일부러 돌려준 401 응답은 브라우저가 콘솔 오류로 찍는다
  const { browser, page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|status of 401/ })
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const ls = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), LS)
  const n = (sel) => page.locator(sel).count()

  // ---- 가짜 프로바이더 ----
  const seen = [] // [{ url, method, auth }]
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  await page.route(/^https:\/\/(api\.openai\.com|openrouter\.ai)\//, (route) => {
    const req = route.request(), url = req.url()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const auth = req.headers().authorization || ''
    seen.push({ url, method: req.method(), auth })
    if (url === 'https://api.openai.com/v1/models') {
      if (auth !== 'Bearer ' + OPENAI_KEY) return json(route, 401, { error: { message: 'Incorrect API key provided' } })
      return json(route, 200, { object: 'list', data: [{ id: 'gpt-b', object: 'model' }, { id: 'gpt-a', object: 'model' }, { id: 'text-embed', object: 'model' }] })
    }
    if (url === 'https://openrouter.ai/api/v1/key') {
      if (auth !== 'Bearer ' + OR_KEY) return json(route, 401, { error: { code: 401, message: 'No auth credentials found' } })
      return json(route, 200, { data: { label: 'sk-or-v1-tes...xyz', usage: 1.5, limit: 10, limit_remaining: 8.5, is_free_tier: false } })
    }
    if (url === 'https://openrouter.ai/api/v1/models') return json(route, 200, { data: [{ id: 'openai/gpt-x' }, { id: 'anthropic/claude-x' }] })
    return json(route, 404, { error: { message: 'not found' } })
  })

  // 설정 창 › AI (이미 떠 있으면 그대로)
  const openSettingsAi = async () => {
    if (!(await page.$('.modal.st'))) { await page.click('.ws-actions .ws-settings'); await page.waitForSelector('.modal.st') }
    await page.click('.st-item[data-page="ai"]')
  }
  const closeSettings = async () => { await page.keyboard.press('Escape'); await page.waitForSelector('.modal.st', { state: 'detached' }) }
  const aiRow = () => page.locator('.st-row[data-key="ai"]').textContent()
  const sec = (id) => `.ai-prov[data-provider="${id}"]`
  const msg = (id) => page.locator(`${sec(id)} .ai-msg`).textContent()
  const state = (id) => page.locator(`${sec(id)} .ai-state`).textContent()
  const waitMsg = (id, re) => page.waitForFunction(([s, r]) => new RegExp(r).test((document.querySelector(s + ' .ai-msg') || {}).textContent || ''), [sec(id), re.source])
  const rev0 = await page.evaluate(() => window.offidia.status().rev)

  // ---- 설정 창의 AI 분류: 고르기 칸과 프로바이더마다의 칸이 바로 있다 ----
  await openSettingsAi()
  const item = await aiRow()
  ok(/AI 프로바이더/.test(item) && /키를 넣지 않음/.test(item), 'settings: AI 프로바이더 row shows "no key"', item)
  eq('settings: AI page uses the sparkles icon', await page.evaluate(() => document.querySelector('.st-item[data-page="ai"] svg')?.dataset.icon), 'sparkles')
  ok((await n('.modal')) === 1 && (await n('.modal.ai-modal')) === 0, 'inline: no separate dialog')
  eq('inline: provider sections (cloud three + local + opencode)', await page.evaluate(() => [...document.querySelectorAll('.ai-prov')].map((e) => e.dataset.provider)), ['openai', 'openrouter', 'anthropic', 'local', 'opencode'])
  eq('inline: rows', await page.evaluate(() => [...document.querySelectorAll('.st-main .st-row')].map((r) => r.dataset.key)),
    ['ai', 'ai-add', 'ai-openai-key', 'ai-openai-model', 'ai-openrouter-key', 'ai-openrouter-model', 'ai-anthropic-key', 'ai-anthropic-model', 'ai-local-base', 'ai-local-key', 'ai-local-model', 'ai-opencode-base', 'ai-opencode-key', 'ai-opencode-model'])
  await page.click('.st-item[data-page="stt"]')
  eq('inline: speech recognition has its own page', await page.evaluate(() => [document.querySelector('.st-main .st-title').textContent, [...document.querySelectorAll('.st-main .st-row')].map((r) => r.dataset.key)]),
    ['음성 인식', ['stt', 'stt-model', 'stt-lang', 'stt-keep', 'stt-left']])
  await openSettingsAi()
  eq('inline: default provider choices', await page.evaluate(() => [...document.querySelectorAll('.st-row[data-key="ai"] select.ai-active option')].map((o) => o.value)), ['openai', 'openrouter', 'anthropic', 'local', 'opencode'])
  eq('inline: key inputs are password fields', await page.evaluate(() => [...document.querySelectorAll('.ai-key')].map((e) => e.type)), ['password', 'password', 'password', 'password', 'password'])
  ok(await page.evaluate(() => [...document.querySelectorAll('.ai-verify')].every((b) => b.disabled)), 'inline: verify is disabled without a key')
  const links = await page.evaluate(() => [...document.querySelectorAll('.ai-link')].map((a) => [a.href, a.target, a.rel]))
  ok(links.length === 3 && links.every(([href, t, rel]) => /^https:\/\//.test(href) && t === '_blank' && /noopener/.test(rel) && !href.includes('?')), 'inline: key pages open in a new tab with noopener and no tracking parameters', links)
  ok(/공용 컴퓨터/.test(await page.locator('.st-main .st-foot').textContent()), 'inline: storage note under the sections')
  await page.screenshot({ path: H.tmp('shot-ai-empty.png') })

  // 넣으면 곧바로 저장(저장 단추 없음) · 보이기 단추
  await page.fill(`${sec('openai')} .ai-key`, OPENAI_KEY)
  eq('autosave: typing a key saves it right away', await ls(), { openai: { key: OPENAI_KEY }, active: 'openai' })
  ok(/OpenAI 사용 중/.test(await aiRow()), 'autosave: the status line follows', await aiRow())
  ok(/저장된 키 …abcd/.test(await state('openai')), 'state: only the last four characters', await state('openai'))
  await page.click(`${sec('openai')} .ai-eye`)
  eq('eye: shows the key as text', await page.getAttribute(`${sec('openai')} .ai-key`, 'type'), 'text')
  await page.click(`${sec('openai')} .ai-eye`)
  eq('eye: hides it again', await page.getAttribute(`${sec('openai')} .ai-key`, 'type'), 'password')

  // 다른 곳의 키처럼 보이면 알린다
  await page.fill(`${sec('openrouter')} .ai-key`, OPENAI_KEY)
  ok(/OpenAI 키처럼/.test(await msg('openrouter')), 'warn: OpenAI-looking key in the OpenRouter field', await msg('openrouter'))
  await page.fill(`${sec('openrouter')} .ai-key`, 'sk-or-wrong')

  // 연결 확인: 키 칸의 Enter. OpenAI 성공 → 모델 목록
  await page.focus(`${sec('openai')} .ai-key`)
  await page.keyboard.press('Enter')
  await waitMsg('openai', /연결됨|HTTP|맞지|연결하지/)
  ok(/연결됨 · 모델 3개/.test(await msg('openai')), 'verify openai (Enter): success with model count', await msg('openai'))
  eq('verify openai: datalist filled (sorted)', await page.evaluate(() => [...document.querySelectorAll('#ai-models-openai option')].map((o) => o.value)), ['gpt-a', 'gpt-b', 'text-embed'])
  ok(seen.some((r) => r.url === 'https://api.openai.com/v1/models' && r.auth === 'Bearer ' + OPENAI_KEY), 'verify openai: key sent as a bearer token to api.openai.com', seen)
  // 연결 확인: OpenRouter 실패(401)
  await page.click(`${sec('openrouter')} .ai-verify`)
  await waitMsg('openrouter', /연결됨|HTTP|맞지|연결하지/)
  ok(/키가 맞지 않거나/.test(await msg('openrouter')) && (await page.locator(`${sec('openrouter')} .ai-msg.err`).count()) === 1, 'verify openrouter: 401 shows an error', await msg('openrouter'))
  // 고친 키로 성공 → 한도와 모델 목록
  await page.fill(`${sec('openrouter')} .ai-key`, OR_KEY)
  await page.click(`${sec('openrouter')} .ai-verify`)
  await waitMsg('openrouter', /연결됨|HTTP|맞지|연결하지/)
  ok(/연결됨 · 남은 한도 \$8\.5 · 모델 2개/.test(await msg('openrouter')), 'verify openrouter: success with remaining limit and models', await msg('openrouter'))
  ok(!seen.some((r) => r.url.endsWith('/api/v1/models') && r.auth), 'verify openrouter: public model list is fetched without the key', seen.filter((r) => r.url.endsWith('/models')))
  ok(seen.every((r) => (r.auth.includes(OPENAI_KEY) ? r.url.startsWith('https://api.openai.com/') : true) && (r.auth.includes(OR_KEY) ? r.url.startsWith('https://openrouter.ai/') : true)), 'verify: each key goes only to its own provider', seen)

  // 기본 프로바이더 고르기 · 모델: 곧바로 저장되고 줄 설명이 바뀐다
  await page.fill(`${sec('openrouter')} .ai-model`, 'anthropic/claude-x')
  await page.selectOption('.ai-active', 'openrouter')
  ok(/OpenRouter 사용 중 · anthropic\/claude-x/.test(await aiRow()), 'active: the row names the chosen provider and model', await aiRow())
  await page.screenshot({ path: H.tmp('shot-ai-filled.png') })
  await page.fill(`${sec('openai')} .ai-key`, '  ' + OPENAI_KEY + '  ')
  await page.fill(`${sec('openai')} .ai-model`, 'gpt-a')
  await page.fill(`${sec('openrouter')} .ai-model`, '')
  eq('save: settings in localStorage (trimmed)', await ls(), { openai: { key: OPENAI_KEY, model: 'gpt-a' }, openrouter: { key: OR_KEY }, active: 'openrouter' })
  eq('aiProvider(): active provider', await ev('aiProvider()'), { id: 'openrouter', name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', key: OR_KEY, model: '' })
  eq('aiProvider("openai"): a specific provider', await ev('aiProvider("openai").model'), 'gpt-a')
  eq('aiHeaders(): bearer + json', await ev('aiHeaders(aiProvider())'), { Authorization: 'Bearer ' + OR_KEY, 'Content-Type': 'application/json' })

  // 키는 문서 · 저장 파일 · 내보내기에 들어가지 않는다
  const leak = await page.evaluate(([a, b]) => {
    const texts = { doc: JSON.stringify(window.offidia.doc()), docText: window.offidia.docText(), serialize: window.offidia.serialize() }
    return Object.entries(texts).filter(([, t]) => t.includes(a) || t.includes(b)).map(([k]) => k)
  }, [OPENAI_KEY, OR_KEY])
  eq('no leak: keys are not in doc / docText / serialized file', leak, [])
  const files = await page.evaluate(async () => (await window.offidia.exportFiles({ format: 'html', scope: 'all' })).map((f) => (typeof f.data === 'string' ? f.data : '')).join('\n'))
  ok(!files.includes(OPENAI_KEY) && !files.includes(OR_KEY), 'no leak: keys are not in exported files')
  eq('no doc change: saving settings does not touch the document', await page.evaluate(() => window.offidia.status().rev), rev0)

  // 닫았다 다시 열면 저장된 값
  await closeSettings()
  await openSettingsAi()
  ok(/OpenRouter 사용 중/.test(await aiRow()), 'reopen: row shows the active provider')
  eq('reopen: saved values restored', await page.evaluate(() => [...document.querySelectorAll('.ai-prov')].map((s) => [s.querySelector('.ai-key').value, s.querySelector('.ai-model').value])), [[OPENAI_KEY, 'gpt-a'], [OR_KEY, ''], ['', ''], ['', ''], ['', '']])
  eq('reopen: active provider restored', await page.inputValue('.ai-active'), 'openrouter')
  ok(/저장된 키 …abcd/.test(await state('openai')), 'reopen: state shows the saved key tail')

  // 고른 곳의 키를 지우면 키가 있는 곳이 기본이 된다
  await page.click(`${sec('openrouter')} .ai-clear`)
  ok(/키 없음/.test(await state('openrouter')), 'clear: state says no key')
  eq('clear: active falls back to the provider that has a key', await ls(), { openai: { key: OPENAI_KEY, model: 'gpt-a' }, active: 'openai' })
  eq('clear: the select follows', await page.inputValue('.ai-active'), 'openai')
  // 고르기 칸에서 비어 있는 곳을 직접 고르면 그대로 두고, 채워 둔 곳을 쓰는 까닭을 적는다
  await page.selectOption('.ai-active', 'anthropic')
  eq('pick an empty provider: kept as chosen', [(await ls()).active, await ev('aiProvider().id')], ['anthropic', 'openai'])
  ok(/OpenAI 사용 중 · gpt-a/.test(await aiRow()) && /Anthropic 설정이 비어 있어 쓰지 않습니다/.test(await aiRow()), 'pick an empty provider: the row explains', await aiRow())
  await page.selectOption('.ai-active', 'openai')

  // 모두 지우면 저장 자리도 지운다
  await page.click(`${sec('openai')} .ai-clear`)
  eq('clear all: localStorage entry removed', await ls(), null)
  eq('clear all: aiProvider() is null', await ev('aiProvider()'), null)
  ok(/키를 넣지 않음/.test(await aiRow()), 'clear all: row says no key')

  // 설정 찾기: 구획 머리에 분류 › 프로바이더
  await page.fill('.st-search', 'openai key')
  eq('search: the OpenAI key row', await page.evaluate(() => [...document.querySelectorAll('.st-main .st-row')].map((r) => r.dataset.key)), ['ai-openai-key'])
  eq('search: heading names the provider', await page.locator('.st-main .st-sec h3').first().textContent(), 'AI › OpenAI')
  await page.fill('.st-search', '')

  // openAiSettings(): 설정 창 › AI 로 열고 채울 칸(쓰려는 곳의 키)에 초점
  await closeSettings()
  await ev('void openAiSettings()')
  await page.waitForSelector('.modal.st')
  eq('openAiSettings(): opens the AI page', await page.locator('.st-main .st-title').textContent(), 'AI')
  ok(await page.evaluate(() => document.activeElement && document.activeElement.matches('.ai-prov[data-provider="openai"] .ai-key')), 'openAiSettings(): focus in the empty key field')
  await closeSettings()

  // 망가진 저장 값도 견딘다
  await page.evaluate((k) => localStorage.setItem(k, '{"active":"nope","openai":{"key":42},"openrouter":"x"}'), LS)
  eq('robust: malformed storage reads as empty', await ev('aiSettings()'), { active: '', openai: { key: '', model: '' }, openrouter: { key: '', model: '' }, anthropic: { key: '', model: '' }, local: { key: '', model: '', base: '' }, opencode: { key: '', model: '', base: '' } })
  await page.evaluate((k) => localStorage.removeItem(k), LS)

  // 보기 모드에서도 고친다(이 브라우저 설정)
  await page.evaluate(() => window.offidia.setMode('view'))
  await page.waitForSelector('body:not(.editing)')
  await openSettingsAi()
  ok((await n('.ai-prov')) === 5 && !(await page.evaluate(() => document.querySelector('.ai-prov .ai-key').disabled)), 'view mode: fields are there and editable')
  await closeSettings()
  ok(!errs.length, 'no console errors (light)', errs.slice(0, 5))

  // 어두운 화면: 칸 모양
  const D = await H.open({ name: 'dark.html', colorScheme: 'dark' })
  await D.page.click('.ws-actions .ws-settings'); await D.page.waitForSelector('.modal.st')
  await D.page.click('.st-item[data-page="ai"]'); await D.page.waitForSelector('.ai-prov .ai-key')
  const look = await D.page.evaluate(() => ({ input: getComputedStyle(document.querySelector('.ai-key')).backgroundColor, color: getComputedStyle(document.querySelector('.ai-key')).color }))
  const lum = (c) => (c.match(/\d+/g) || []).slice(0, 3).reduce((a, b) => a + +b, 0)
  ok(lum(look.input) < 200 && lum(look.color) > 400, 'dark: key field is dark with light text', look)
  await D.page.waitForTimeout(300) // 나타나는 움직임이 끝난 뒤에 찍는다
  await D.page.screenshot({ path: H.tmp('shot-ai-dark.png') })
  ok(!D.errs.length, 'no console errors (dark)', D.errs.slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
