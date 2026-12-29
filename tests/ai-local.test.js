// AI 로컬 모델(이슈 #3): Ollama · LM Studio 같은 이 컴퓨터의 OpenAI 호환 서버를 주소로 부른다. 키는 선택이고 오프라인에서도 쓴다.
// 서버는 가로채 가짜 응답을 돌려준다(네트워크를 쓰지 않는다). 응답 모양은 실제 Ollama 0.21 · LM Studio에서 받은 것을 따랐다.
const H = require('./lib/harness'), { ok, eq } = H
const LS = 'offidia:ai-providers'
const OLLAMA = 'http://localhost:11434/v1', LMS = 'http://localhost:1234/v1'
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|ERR_FAILED|ERR_CONNECTION_REFUSED|status of 40\d/ })
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const ls = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), LS)
  const sec = '.ai-prov[data-provider="local"]'
  const msg = () => page.locator(`${sec} .ai-msg`).textContent()
  const waitMsg = (re) => page.waitForFunction(([s, r]) => new RegExp(r).test((document.querySelector(s + ' .ai-msg') || {}).textContent || ''), [sec, re.source])

  // ---- 가짜 Ollama(11434) · LM Studio(1234) ----
  const seen = [] // { url, method, auth, body }
  let down = false // 서버가 꺼졌거나 CORS로 막힌 것과 같다(브라우저에서는 둘 다 연결 실패)
  let ctxLen = 32768 // Ollama /api/ps의 문맥 길이
  let replies = [] // 채팅 답 차례: { sse: [조각…], usage } | { tool: { name, args } } | { status, error }
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const chunk = (delta, extra = {}) => `data: ${JSON.stringify({ id: 'chatcmpl-1', object: 'chat.completion.chunk', model: 'm', choices: [{ index: 0, delta, finish_reason: null }], ...extra })}\n\n`
  const OLLAMA_CAPS = { 'qwen3:8b': ['completion', 'tools', 'thinking'], 'gemma2:2b': ['completion'], 'nomic-embed-text:latest': ['embedding'] }
  await page.route(/^http:\/\/localhost:(11434|1234)\//, async (route) => {
    const req = route.request(), url = new URL(req.url())
    if (down) return route.abort('connectionrefused')
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    let body = null
    try { body = JSON.parse(req.postData() || 'null') } catch { /* 본문 없음 */ }
    seen.push({ url: req.url(), method: req.method(), auth: req.headers().authorization || '', body })
    const path = url.pathname, ollama = url.port === '11434'
    if (path === '/v1/models') return json(route, 200, { object: 'list', data: (ollama ? Object.keys(OLLAMA_CAPS) : ['qwen/qwen3.8-27b', 'text-embedding-nomic']).map((id) => ({ id, object: 'model' })) })
    if (ollama && path === '/api/version') return json(route, 200, { version: '0.21.2' })
    if (ollama && path === '/api/show') return OLLAMA_CAPS[body.model] ? json(route, 200, { capabilities: OLLAMA_CAPS[body.model] }) : json(route, 404, { error: 'model not found' })
    if (ollama && path === '/api/ps') return json(route, 200, { models: [{ name: 'qwen3:8b', model: 'qwen3:8b', context_length: ctxLen }] })
    if (!ollama && path === '/api/version') return json(route, 200, { error: 'Unexpected endpoint or method. (GET /api/version)' })
    if (!ollama && path === '/api/v0/models') return json(route, 200, { data: [{ id: 'qwen/qwen3.8-27b', type: 'vlm', capabilities: ['tool_use'] }, { id: 'text-embedding-nomic', type: 'embeddings' }] })
    if (path === '/v1/chat/completions') {
      const r = replies.shift() || { sse: ['(답 없음)'] }
      if (r.status) return json(route, r.status, { error: { message: r.error } })
      // LM Studio: 문맥을 넘으면 200 스트림 안의 error 이벤트로 알린다
      if (r.sseError) return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: `event: error\ndata: ${JSON.stringify({ error: { message: r.sseError } })}\n\n` })
      let out = chunk({ role: 'assistant', content: '', reasoning: '생각 중' }) // Ollama는 생각을 reasoning에 담는다(보이지 않는다)
      if (r.tool) out += chunk({ role: 'assistant', content: '', tool_calls: [{ id: 'call_x1', index: 0, type: 'function', function: { name: r.tool.name, arguments: JSON.stringify(r.tool.args) } }] })
      for (const c of r.sse || []) out += chunk({ role: 'assistant', content: c })
      if (r.usage) out += `data: ${JSON.stringify({ id: 'chatcmpl-1', object: 'chat.completion.chunk', choices: [], usage: { prompt_tokens: r.usage, completion_tokens: 5, total_tokens: r.usage + 5 } })}\n\n`
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: out + 'data: [DONE]\n\n' })
    }
    return json(route, 404, { error: 'not found' })
  })

  const openDialog = async () => { // 설정 창 › AI (칸이 창에 바로 있다)
    await page.click('.ws-actions .ws-settings'); await page.waitForSelector('.modal.st')
    await page.click('.st-item[data-page="ai"]'); await page.waitForSelector(sec + ' .ai-base')
  }
  const saveDialog = async () => { // 고칠 때마다 저장되므로 창만 닫는다
    await page.keyboard.press('Escape'); await page.waitForSelector('.modal.st', { state: 'detached' })
  }

  // ---- 설정: 로컬 모델 칸 ----
  await openDialog()
  eq('dialog: local section after the cloud ones', await page.evaluate(() => [...document.querySelectorAll('.ai-prov')].map((e) => e.dataset.provider)), ["openai", "openrouter", "anthropic", "local", "opencode"])
  eq('local: preset buttons', await page.evaluate((s) => [...document.querySelectorAll(s + ' .ai-preset')].map((b) => b.textContent), sec), ['Ollama', 'LM Studio'])
  ok(await page.evaluate((s) => document.querySelector(s + ' .ai-verify').disabled, sec), 'local: verify disabled without an address')
  eq('local: state says not connected', await page.locator(`${sec} .ai-state`).textContent(), '연결 안 함')
  ok(/선택/.test(await page.locator('.st-row[data-key="ai-local-key"] .st-name').textContent()), 'local: key is optional')

  // 주소 고르기 · 다듬기
  await page.fill(`${sec} .ai-base`, 'localhost:1234')
  eq('address: scheme and /v1 added', await page.locator(`${sec} .ai-state`).textContent(), 'localhost:1234/v1')
  await page.fill(`${sec} .ai-base`, 'ftp://x')
  ok(/http:\/\/ 또는 https:\/\//.test(await msg()), 'address: non-http address warns', await msg())
  ok(await page.evaluate((s) => document.querySelector(s + ' .ai-verify').disabled, sec), 'address: verify stays disabled for a bad address')
  await page.click(`${sec} .ai-preset:has-text("Ollama")`)
  eq('preset: Ollama fills the address', await page.inputValue(`${sec} .ai-base`), OLLAMA)

  // 연결 확인(Ollama): 키 없이, 모델 능력은 /api/show로
  await page.click(`${sec} .ai-verify`)
  await waitMsg(/연결됨|연결하지|HTTP/)
  ok(/연결됨 · 모델 3개 \(도구를 쓰는 모델 1개\)/.test(await msg()), 'verify ollama: models and tool support counted', await msg())
  eq('verify ollama: first tool model filled in', await page.inputValue(`${sec} .ai-model`), 'qwen3:8b')
  eq('verify ollama: embedding model left out of the list', await page.evaluate(() => [...document.querySelectorAll('#ai-models-local option')].map((o) => o.value)), ['gemma2:2b', 'qwen3:8b'])
  eq('verify ollama: tools shown from the server info', await page.evaluate((s) => document.querySelector(s + ' .ai-cap').dataset.tools, sec), 'yes')
  ok(seen.length && seen.every((r) => !r.auth), 'verify ollama: no Authorization header without a key', seen.map((r) => r.url))
  // 이미지: Ollama capabilities에 vision이 없는 채팅 모델은 이미지를 못 읽는다(첨부를 글로 바꿔 보낸다)
  eq('vision ollama: models without vision cannot read images', await ev(`[aiVisionSupport('local', 'gemma2:2b'), aiVisionSupport('local', 'qwen3:8b')]`), ['no', 'no'])
  await page.fill(`${sec} .ai-model`, 'gemma2:2b')
  eq('cap: completion-only model cannot use tools', await page.evaluate((s) => document.querySelector(s + ' .ai-cap').dataset.tools, sec), 'no')
  await page.fill(`${sec} .ai-model`, '')
  ok(/qwen3:8b/.test(await page.getAttribute(`${sec} .ai-model`, 'placeholder')), 'empty model: placeholder names the model that will be used')

  // 연결 확인(LM Studio): /api/v0/models로
  await page.click(`${sec} .ai-preset:has-text("LM Studio")`)
  eq('preset: LM Studio fills the address', await page.inputValue(`${sec} .ai-base`), LMS)
  eq('address change: old list dropped', await page.evaluate(() => document.querySelectorAll('#ai-models-local option').length), 0)
  await page.click(`${sec} .ai-verify`)
  await waitMsg(/연결됨|연결하지|HTTP/)
  ok(/연결됨 · 모델 2개 \(도구를 쓰는 모델 1개\)/.test(await msg()), 'verify lm studio: models and tool support counted', await msg())
  eq('verify lm studio: chat models in the list', await page.evaluate(() => [...document.querySelectorAll('#ai-models-local option')].map((o) => o.value)), ['qwen/qwen3.8-27b'])
  eq('vision lm studio: type vlm reads images', await ev(`aiVisionSupport('local', 'qwen/qwen3.8-27b')`), 'yes')

  // 키를 넣으면 그 서버로만 보낸다
  seen.length = 0
  await page.fill(`${sec} .ai-key`, 'lm-secret')
  await page.click(`${sec} .ai-verify`)
  await waitMsg(/연결됨|연결하지|HTTP/)
  ok(seen.length && seen.every((r) => r.auth === 'Bearer lm-secret' && r.url.startsWith('http://localhost:1234/')), 'key: sent as bearer only to the local server', seen)
  await page.fill(`${sec} .ai-key`, '')

  // 꺼진 서버 · CORS: 짧은 안내
  down = true
  await page.click(`${sec} .ai-verify`)
  await waitMsg(/연결됨|연결하지|HTTP/)
  const origin = await page.evaluate(() => (location.protocol === 'file:' ? '*' : location.origin))
  const downText = await msg()
  ok(downText.includes(`OLLAMA_ORIGINS=${origin}`) && /Enable CORS/.test(downText) && downText.length < 140, 'down: one short line with the CORS settings', downText)
  down = false

  // 저장: 주소 · 모델, 키 없이도 쓸 수 있다
  await page.click(`${sec} .ai-preset:has-text("Ollama")`)
  await page.fill(`${sec} .ai-model`, 'qwen3:8b')
  await page.selectOption('.ai-active', 'local')
  await page.screenshot({ path: H.tmp('shot-ai-local.png') })
  await saveDialog()
  eq('save: local settings stored', await ls(), { local: { base: OLLAMA, model: 'qwen3:8b' }, active: 'local' })
  eq('aiProvider(): local without a key', await ev('aiProvider()'), { id: 'local', name: '로컬 모델', base: OLLAMA, key: '', model: 'qwen3:8b' })
  eq('aiHeaders(): no Authorization without a key', await ev('aiHeaders(aiProvider())'), { 'Content-Type': 'application/json' })
  eq('robust: stored address is normalized on read', await page.evaluate((k) => { localStorage.setItem(k, JSON.stringify({ local: { base: 'localhost:11434/' }, active: 'local' })); const r = window.__ev('aiSettings().local.base'); return r }, LS), 'http://localhost:11434/v1')
  await page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [LS, { local: { base: OLLAMA, model: 'qwen3:8b' }, active: 'local' }])

  // ---- 채팅: 오프라인이어도 로컬 서버는 부른다 ----
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }))
  await page.click('.ai-fab')
  await page.waitForSelector('.ai-panel')
  ok(/로컬 모델 · qwen3:8b/.test(await page.locator('.ai-model-btn').textContent()), 'chat: model button shows the local model', await page.locator('.ai-model-btn').textContent())
  const ask = async (q) => {
    const n = await page.locator('.ai-a').count()
    await page.fill('.ai-input', q)
    await page.keyboard.press('Enter')
    await page.waitForFunction((c) => document.querySelectorAll('.ai-a').length > c && !document.querySelector('.ai-a.busy'), n)
    return page.locator('.ai-a').last().textContent()
  }
  seen.length = 0
  replies = [{ sse: ['로컬에서 ', '답합니다'], usage: 1200 }]
  let text = await ask('안녕')
  ok(/로컬에서 답합니다/.test(text) && !/생각 중/.test(text), 'chat offline: streamed answer shown, thinking hidden', text)
  const chat1 = seen.find((r) => r.url.endsWith('/v1/chat/completions'))
  ok(chat1 && !chat1.auth && chat1.body.model === 'qwen3:8b' && chat1.body.stream_options && chat1.body.stream_options.include_usage === true && Array.isArray(chat1.body.tools) && chat1.body.tools.length > 5,
    'chat: no key, usage requested, tools attached', chat1 && { auth: chat1.auth, model: chat1.body.model, so: chat1.body.stream_options, tools: (chat1.body.tools || []).length })

  // 도구 호출(Ollama 모양: 한 조각에 통째로) → 결과를 붙여 다시 묻는다
  seen.length = 0
  replies = [{ tool: { name: 'list_pages', args: {} }, usage: 2000 }, { sse: ['페이지를 살펴봤습니다'], usage: 2500 }]
  text = await ask('페이지 목록 보여 줘')
  const chats = seen.filter((r) => r.url.endsWith('/v1/chat/completions'))
  ok(/페이지를 살펴봤습니다/.test(text) && chats.length === 2 && chats[1].body.messages.some((m) => m.role === 'tool' && m.tool_call_id === 'call_x1'), 'tool call: run and answered in a second step', { text, n: chats.length })

  // Ollama가 문맥을 넘어 잘라 냈다(받은 토큰 = 문맥 길이) → 버리고 짧게 안내
  ctxLen = 4096
  replies = [{ sse: [''], usage: 4096 }]
  text = await ask('긴 질문')
  ok(/문맥 길이\(4096 토큰\)가 모자랍니다\. 서버 설정에서 32k 이상으로 늘리세요/.test(text), 'ollama truncation: detected from usage and /api/ps', text)
  ctxLen = 32768

  // usage 옵션을 받지 않는 서버: 빼고 다시 보낸다
  seen.length = 0
  replies = [{ status: 400, error: 'Unrecognized request argument supplied: stream_options' }, { sse: ['옵션 없이 답'] }]
  text = await ask('다시')
  const so = seen.filter((r) => r.url.endsWith('/v1/chat/completions')).map((r) => !!r.body.stream_options)
  ok(/옵션 없이 답/.test(text) && JSON.stringify(so) === '[true,false]', 'stream_options rejected: retried without it, still streaming', { text, so })

  // 서버가 꺼짐
  down = true
  text = await ask('꺼졌나')
  ok(text.includes('OLLAMA_ORIGINS=') && /Enable CORS/.test(text), 'chat down: CORS hint instead of the offline message', text)
  down = false

  // LM Studio: 문맥을 넘으면 스트림 안의 오류 이벤트 → 같은 짧은 안내
  await page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [LS, { local: { base: LMS, model: 'qwen/qwen3.8-27b' }, active: 'local' }])
  replies = [{ sseError: 'Engine protocol predict request returned 400: {"error":{"code":400,"message":"request (10631 tokens) exceeds the available context size (8192 tokens), try increasing it","type":"exceed_context_size_error","n_prompt_tokens":10631,"n_ctx":8192}}' }]
  text = await ask('LM Studio로')
  ok(/문맥 길이\(8192 토큰\)가 모자랍니다/.test(text) && !/Engine protocol/.test(text), 'lm studio overflow: short message with the context size', text)

  // 모델을 모르면(서버에 모델이 없다) 보내지 않고 설정을 연다
  await page.evaluate(([k, v]) => { localStorage.setItem(k, JSON.stringify(v)); localStorage.removeItem('offidia:ai-models') }, [LS, { local: { base: 'http://localhost:11435/v1' }, active: 'local' }])
  await page.fill('.ai-input', '모델 없음')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.modal.st .ai-prov')
  ok(/모델을 고르세요/.test(await page.locator('.toast').last().textContent()), 'no model: asks to choose one in the settings', await page.locator('.toast').last().textContent())
  ok(await page.evaluate((s) => document.activeElement === document.querySelector(s + ' .ai-model'), sec), 'no model: settings open with focus in the model field')
  await page.keyboard.press('Escape')

  ok(!errs.length, 'no console errors', errs.slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
