// 직접 추가하는 AI 프로바이더: OpenAI 호환 서비스를 이름 · 주소 · 키로 더한다(설정 › AI › 프로바이더 추가). 특정 서비스의 이름을 앱에 넣지 않으려는 길이다.
// 능력은 서비스 이름이 아니라 모델 목록의 모양으로 알아낸다. 서버는 가로채 가짜 응답을 돌려준다(네트워크를 쓰지 않는다).
const H = require('./lib/harness'), { ok, eq } = H
const LS = 'offidia:ai-providers', CUSTOM = 'offidia:ai-custom'
const KEY = 'acme-key-1234', BASE = 'https://api.acme.test/v1'
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|ERR_FAILED|status of 40\d/ })
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const get = (k) => page.evaluate((x) => JSON.parse(localStorage.getItem(x) || 'null'), k)
  const set = (k, v) => page.evaluate(([x, y]) => { if (y == null) localStorage.removeItem(x); else localStorage.setItem(x, JSON.stringify(y)) }, [k, v])

  // ---- 가짜 서비스: acme는 라우터처럼 목록이 키 없이 열리고 능력을 적는다. plain은 이름만 배열로 준다. nolist는 목록이 없다. dead는 막혔다(CORS) ----
  const seen = []
  let replies = []
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  await page.route(/^https:\/\/[a-z]+\.(acme|other)\.test\//, (route) => {
    const req = route.request(), url = new URL(req.url())
    if (url.host === 'dead.acme.test') return route.abort('failed')
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const auth = req.headers().authorization || '', body = JSON.parse(req.postData() || 'null')
    seen.push({ url: req.url(), auth, body })
    if (url.pathname === '/v1/models') {
      if (url.host === 'plain.acme.test') return json(route, 200, [{ id: 'plain-1' }])
      if (url.host !== 'api.acme.test') return json(route, 404, { error: { message: 'not found' } })
      return json(route, 200, { data: [
        { id: 'acme/smart', architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] }, supported_parameters: ['tools', 'max_tokens'] },
        { id: 'acme/text-only', architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: ['max_tokens'] },
        { id: 'acme/painter', architecture: { input_modalities: ['text'], output_modalities: ['image'] }, supported_parameters: [] },
        { id: 'acme/unknown' },
      ] })
    }
    if (url.pathname === '/v1/chat/completions') {
      if (auth !== 'Bearer ' + KEY) return json(route, 401, { error: { message: 'Invalid key' } })
      const deltas = replies.shift() || [{ content: '안녕하세요' }]
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: deltas.map((delta) => `data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\n`).join('') + 'data: [DONE]\n\n' })
    }
    return json(route, 404, { error: { message: 'not found' } })
  })

  const openAi = async () => {
    if (!(await page.$('.modal.st'))) { await page.click('.ws-actions .ws-settings'); await page.waitForSelector('.modal.st') }
    await page.click('.st-item[data-page="ai"]')
  }
  const closeSt = async () => { await page.keyboard.press('Escape'); await page.waitForSelector('.modal.st', { state: 'detached' }) }
  const last = '.ai-custom:last-of-type'
  const msg = (s = last) => page.locator(`${s} .ai-msg`).textContent()
  const verify = async (s = last) => {
    await page.click(`${s} .ai-verify`)
    await page.waitForFunction((x) => { const b = document.querySelector(x + ' .ai-verify'); return b && !b.classList.contains('busy') }, s)
    return msg(s)
  }

  // ---- 추가 ----
  await openAi()
  eq('none at first', await page.locator('.ai-custom').count(), 0)
  await page.click('.ai-prov-add')
  eq('add: one empty section', await page.locator('.ai-custom').count(), 1)
  ok(await page.evaluate(() => document.activeElement.matches('.ai-custom .ai-name')), 'add: focus in the name field')
  eq('add: nothing saved while empty', [await get(LS), await get(CUSTOM)], [null, null])
  await page.fill(`${last} .ai-name`, 'Acme')
  await page.fill(`${last} .ai-base`, 'api.acme.test')
  await page.fill(`${last} .ai-key`, KEY)
  const id = await page.getAttribute(last, 'data-provider')
  ok(/^custom-/.test(id), 'add: id starts with custom-', id)
  eq('autosave: in its own storage entry, https and /v1 filled in', await get(CUSTOM), [{ id, name: 'Acme', base: BASE, key: KEY }])
  eq('autosave: becomes the active provider when nothing else is set up', await get(LS), { active: id })
  eq('heading and the default provider choice follow the name', await page.evaluate(() => [document.querySelector('.ai-custom h3').textContent, document.querySelector('.ai-active').selectedOptions[0].textContent]), ['Acme', 'Acme'])

  // 주소 다듬기
  const bases = ['https://api.acme.test/v1/chat/completions', 'https://api.acme.test/v1/models/', 'https://x.test/api/v1/', 'localhost:4000', '192.168.0.5:8000/v1', 'localhost.evil.test', 'ftp://x.test', 'https://']
  eq('address: normalized', await ev(`${JSON.stringify(bases)}.map((b) => aiLocalBase(b, 'custom-x'))`), [BASE, BASE, 'https://x.test/api/v1', 'http://localhost:4000/v1', 'http://192.168.0.5:8000/v1', 'https://localhost.evil.test/v1', '', ''])

  // ---- 연결 확인: 목록을 받은 것만으로 키가 맞다고 하지 않는다 ----
  const m1 = await verify()
  ok(/모델 목록을 받았습니다 · 모델 4개 \(도구를 쓰는 모델 1개\)/.test(m1) && /키가 맞는지는/.test(m1) && !/연결됨/.test(m1), 'verify: says the list arrived and how to check the key', m1)
  eq('verify: only /models was asked (no Ollama or key probes)', [...new Set(seen.map((r) => r.url))], [BASE + '/models'])
  eq('list: image-only models are not offered', await page.evaluate((i) => [...document.getElementById('ai-models-' + i).children].map((o) => o.value), id), ['acme/smart', 'acme/text-only', 'acme/unknown'])
  eq('verify: no model is chosen for the user', await page.inputValue(`${last} .ai-model`), '')
  eq('list: tools', await ev(`['acme/smart', 'acme/smart:free', 'acme/text-only', 'acme/painter', 'acme/unknown'].map((m) => aiToolSupport('${id}', m).tools)`), ['yes', 'yes', 'no', 'nochat', ''])
  eq('list: images', await ev(`['acme/smart', 'acme/text-only', 'acme/unknown'].map((m) => aiVisionSupport('${id}', m))`), ['yes', 'no', ''])

  // 직접 확인: 틀린 키를 알아낸다
  await page.fill(`${last} .ai-model`, 'acme/unknown')
  const probe = async () => { await page.click(`${last} .ai-probe`); await page.waitForFunction((s) => !document.querySelector(s + ' .ai-probe').classList.contains('busy'), last); return msg() }
  await page.fill(`${last} .ai-key`, 'wrong')
  ok(/키가 맞지 않거나/.test(await probe()), 'check now: a wrong key is found', await msg())
  await page.fill(`${last} .ai-key`, KEY)
  ok(/도구를 씁니다/.test(await probe()), 'check now: the right key works', await msg())
  await page.fill(`${last} .ai-model`, 'acme/smart')
  eq('aiProvider(): usable by the rest of the app', await ev('aiProvider()'), { id, name: 'Acme', base: BASE, key: KEY, model: 'acme/smart' })
  await page.screenshot({ path: H.tmp('shot-ai-custom.png') })

  // ---- 둘째 · 다른 모양의 서비스 ----
  await page.click('.ai-prov-add')
  await page.fill(`${last} .ai-base`, 'https://plain.acme.test/v1')
  await page.fill(`${last} .ai-key`, 'other-key')
  eq('name left empty: the host is used', await page.locator(`${last} h3`).textContent(), 'plain.acme.test')
  ok(/모델 1개/.test(await verify()), 'verify: a bare array is read too', await msg())
  eq('list without capabilities: unknown, not "no"', await ev(`aiToolSupport('${await page.getAttribute(last, 'data-provider')}', 'plain-1').tools`), '')
  await page.fill(`${last} .ai-base`, 'https://nolist.other.test/v1')
  ok(/모델 이름을 직접 넣고/.test(await verify()), 'verify: no model list → type the name', await msg())
  await page.fill(`${last} .ai-base`, 'https://dead.acme.test/v1')
  ok(/CORS/.test(await verify()) && !/Ollama/.test(await msg()), 'verify: unreachable → address or CORS, no Ollama hints', await msg())
  ok(seen.every((r) => !r.auth.includes('other-key') || !r.url.includes('//api.acme.test')) && seen.every((r) => !r.auth.includes(KEY) || r.url.startsWith(BASE)), 'each key goes only to its own address', seen.map((r) => [r.url, r.auth]))
  eq('two saved, in order', (await get(CUSTOM)).map((v) => v.id === id), [true, false])

  // ---- 삭제 · 되돌리기 ----
  await page.click(`${last} .ai-del`)
  eq('delete: gone at once', [(await get(CUSTOM)).length, await page.locator('.ai-custom').count()], [1, 1])
  await page.click('.toast-act')
  eq('undo: back with its values', (await get(CUSTOM)).map((v) => v.base), [BASE, 'https://dead.acme.test/v1'])
  await page.click(`${last} .ai-del`)
  await page.click(`${last} .ai-del`) // 쓰던 곳을 지운다
  eq('delete the active one: no dangling choice', [await get(CUSTOM), await get(LS), await ev('aiProvider()')], [null, null, null])
  ok(!((await get('offidia:ai-models')) || {})[id], 'delete: its cached model list goes too')
  await closeSt()
  await page.click('.toast-act')
  eq('undo after closing the window: restored and active again', [await ev('aiProvider().name'), (await get(LS)).active === id], ['Acme', true])

  // 다시 열면 그대로, 찾기, 문서에는 없음
  await openAi()
  eq('reopen: values restored', await page.evaluate(() => ['.ai-name', '.ai-base', '.ai-key', '.ai-model'].map((s) => document.querySelector('.ai-custom ' + s).value)), ['Acme', BASE, KEY, 'acme/smart'])
  await page.fill('.st-search', 'openai compatible')
  ok(await page.locator('.st-row[data-key="ai-add"]').count(), 'search: "openai compatible" finds it')
  await page.fill('.st-search', '')
  await closeSt()
  ok(!(await page.evaluate((k) => JSON.stringify(window.offidia.doc()).includes(k) || window.offidia.serialize().includes(k), KEY)), 'no leak: the key is not in the document or the file')

  // ---- 채팅: Chat Completions로 보내고, 받은 reasoning_details를 도구 단계에 돌려준다 ----
  seen.length = 0
  replies = [[{ reasoning_details: [{ type: 'reasoning.encrypted', data: 'sig', index: 0 }] }, { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'list_pages', arguments: '{}' } }] }], [{ content: '다 봤습니다' }]]
  await page.click('.ai-fab')
  await page.fill('.ai-input', '페이지를 보여줘')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => /다 봤습니다/.test((document.querySelector('.ai-panel') || document.body).textContent))
  const chat = seen.filter((r) => r.url === BASE + '/chat/completions')
  ok(chat.length === 2 && chat.every((r) => r.auth === 'Bearer ' + KEY && r.body.model === 'acme/smart' && r.body.tools.length), 'chat: sent to the added service with tools', chat.map((r) => [r.url, r.body.model]))
  eq('chat: no usage option (only for local servers)', chat[0].body.stream_options, undefined)
  eq('chat: reasoning_details are handed back in the tool step', chat[1].body.messages.find((m) => m.tool_calls).reasoning_details, [{ type: 'reasoning.encrypted', data: 'sig', index: 0 }])

  // ---- 예전 버전이 AI_KEY를 다시 적어도 직접 추가한 것은 남는다 · TrustedRouter 옮기기 · 망가진 값 ----
  await set(LS, { active: 'openai', openai: { key: 'sk-x' } })
  eq('older version rewrote its entry: custom ones survive', await ev(`[aiProvider().id, aiProvider('${id}').name]`), ['openai', 'Acme'])
  await set(LS, { active: 'trustedrouter', openai: { key: 'sk-x' }, trustedrouter: { key: 'sk-tr-1' } })
  eq('trustedrouter: moved to an added provider and still active', await ev('aiProvider()'), { id: 'custom-trustedrouter', name: 'TrustedRouter', base: 'https://api.trustedrouter.com/v1', key: 'sk-tr-1', model: 'trustedrouter/auto' })
  eq('trustedrouter: old entry removed, the others kept', [await get(LS), (await get(CUSTOM)).map((v) => v.name)], [{ active: 'custom-trustedrouter', openai: { key: 'sk-x' } }, ['Acme', 'TrustedRouter']])
  await set(LS, { active: 'trustedrouter', trustedrouter: { model: 'm' } }); await set(CUSTOM, null)
  eq('trustedrouter: without a key nothing is added', [await ev('aiProvider()'), await get(CUSTOM), await get(LS)], [null, null, null])
  await set(CUSTOM, [null, 3, { id: 'openai', base: BASE }, { id: 'custom-a', base: 'nope://x', key: 5 }, { id: 'custom-a', base: BASE }])
  eq('robust: malformed entries', await ev('aiCustoms()'), [{ id: 'custom-a', name: '', base: '', key: '', model: '' }])
  ok(!errs.length, 'no console errors', errs.slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
