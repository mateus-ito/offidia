// MCP 서버(Streamable HTTP) 설정과 AI 채팅 도구 연결: 설정 창 › MCP(고치면 곧바로 저장 · 사용 스위치 · 삭제 되돌리기) · 연결 확인(initialize → initialized → tools/list 쪽 넘김) ·
// 서버별 도구 켜고 끄기 · bearer 토큰 · 승인 카드 · SSE 응답 · 세션 만료 재연결 · 읽기만 모드 · 저장 지우기.
// 프로바이더와 MCP 서버 주소는 가로채 가짜 응답으로 본다(네트워크를 쓰지 않는다).
const H = require('./lib/harness'), { ok, eq } = H
const { routeOpenAI } = require('./lib/openai-route')
const KEY = 'sk-test-openai-1234567890abcd'
const MCP_KEY = 'offidia:ai-mcp'
const URL = 'https://mcp.example.test/mcp'
const URL2 = 'https://mcp.example.test/two'
const OLD_URL = 'https://mcp.example.test/old'
const BAD_URL = 'https://mcp.example.test/unsupported'
const LOOP_URL = 'https://mcp.example.test/loop'
const AUTH_URL = 'https://mcp.example.test/auth'
const FORBID_URL = 'https://mcp.example.test/forbid'
const CORS_URL = 'https://mcp.example.test/cors'
const SLOW_URL = 'https://mcp.example.test/slow'
const EVIL_URL = 'https://mcp.example.test/evil'
const TOKEN = 'tok-secret-123'
const LONG = 'long_tool_' + 'x'.repeat(70)
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|ERR_FAILED|status of 40[0-4]/ })
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const ls = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), MCP_KEY)
  const n = (sel) => page.locator(sel).count()
  const idle = () => page.waitForFunction(() => !document.querySelector('.ai-a.busy'))
  const send = async (text) => { await page.fill('.ai-input', text); await page.press('.ai-input', 'Enter') }
  const docId = await page.evaluate(() => window.offidia.doc().docId)
  const chats = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), 'offidia:ai-chats:' + docId)
  const patchServer = (id, patch) => page.evaluate(([k, sid, p]) => {
    const raw = JSON.parse(localStorage.getItem(k) || 'null'), srv = raw && raw.servers.find((s) => s.id === sid)
    Object.assign(srv, p)
    localStorage.setItem(k, JSON.stringify(raw))
  }, [MCP_KEY, id, patch])

  // ---- 가짜 MCP 서버(Streamable HTTP) ----
  const tools = [
    { name: 'echo', title: 'Echo', description: 'Echo text back', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
    { name: 'delete_all', description: 'Delete everything', inputSchema: { type: 'object', properties: {} }, annotations: { destructiveHint: true } },
    { name: 'fetch_page', description: 'Fetch a page', inputSchema: { type: 'object', properties: { url: { type: 'string' } } } },
    { name: 'a.b', description: 'Dotted name' },
    { name: 'a/b', description: 'Slashed name' },
    { name: LONG, description: 'Very long tool name' },
  ]
  const seen = []
  const seen2 = [], seenOld = [], seenBad = [], seenEvil = []
  let initCount = 0, expiredOnce = false, failInitOnce = false
  let loopListCount = 0, slowInitCount = 0, slowDelay = 400
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type, mcp-session-id, mcp-protocol-version',
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-expose-headers': 'mcp-session-id',
  }
  const mcpJson = (route, status, obj, extra = {}) => route.fulfill({ status, headers: { ...cors, ...(obj ? { 'content-type': 'application/json' } : {}), ...extra }, body: obj ? JSON.stringify(obj) : '' })
  const routeWrap = (fn) => async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    return fn(route, req)
  }
  await page.route(URL, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const body = JSON.parse(req.postData() || '{}')
    const hdrs = req.headers()
    seen.push({ method: body.method, id: body.id, params: body.params, headers: hdrs })
    const json = (status, obj, extra = {}) => route.fulfill({ status, headers: { ...cors, ...(obj ? { 'content-type': 'application/json' } : {}), ...extra }, body: obj ? JSON.stringify(obj) : '' })
    if (body.method === 'initialize') {
      if (failInitOnce) { failInitOnce = false; return json(400, { error: { message: 'temporary outage' } }) }
      initCount++
      return json(200, { jsonrpc: '2.0', id: body.id, result: { protocolVersion: body.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } } }, { 'mcp-session-id': 'sess-' + initCount })
    }
    if (body.method === 'notifications/initialized') return route.fulfill({ status: 202, headers: cors, body: '' })
    if (body.method === 'tools/list') {
      if (!body.params || !body.params.cursor) return json(200, { jsonrpc: '2.0', id: body.id, result: { tools: tools.slice(0, 2), nextCursor: 'page2' } })
      if (body.params.cursor !== 'page2') return json(400, { jsonrpc: '2.0', id: body.id, error: { code: -32602, message: 'bad cursor' } })
      return json(200, { jsonrpc: '2.0', id: body.id, result: { tools: tools.slice(2) } })
    }
    if (body.method === 'tools/call') {
      const name = body.params.name, args = body.params.arguments || {}
      if (name === 'echo') {
        if (args.text === 'expire' && !expiredOnce) { expiredOnce = true; return json(404, { error: { message: 'session not found' } }) }
        if (args.text === 'boom') return json(200, { jsonrpc: '2.0', id: body.id, result: { isError: true, content: [{ type: 'text', text: 'boom failed' }] } })
        if (args.text === 'structured') return json(200, { jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: '{"ok":true,"n":2}' }], structuredContent: { ok: true, n: 2 } } })
        if (args.text === 'sse-error') {
          const sse = ['event: message', 'data: ' + JSON.stringify({ jsonrpc: '2.0', id: body.id, error: { code: -32000, message: 'sse exploded' } }), ''].join('\n')
          return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: sse })
        }
        return json(200, { jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'echo: ' + args.text }, { type: 'image', mimeType: 'image/png', data: 'A'.repeat(4000) }] } })
      }
      if (name === 'fetch_page') {
        const sse = [
          'event: message', 'data: ' + JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: { progress: 1 } }), '',
          'event: message', 'data: ' + JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'sse: fetched ' + args.url }], structuredContent: { url: args.url } } }), '',
        ].join('\n')
        return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: sse })
      }
      return json(200, { jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'called ' + name }] } })
    }
    return json(200, { jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'no method' } })
  })
  // 두 번째 서버: 여러 서버를 함께 쓸 때
  await page.route(URL2, routeWrap(async (route, req) => {
    const body = JSON.parse(req.postData() || '{}')
    seen2.push({ method: body.method, id: body.id, params: body.params, headers: req.headers() })
    if (body.method === 'initialize') return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, result: { protocolVersion: body.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'two', version: '1' } } }, { 'mcp-session-id': 'sess-two' })
    if (body.method === 'notifications/initialized') return route.fulfill({ status: 202, headers: cors, body: '' })
    if (body.method === 'tools/list') return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'ping', description: 'Ping', inputSchema: { type: 'object', properties: { q: { type: 'number' } } } }, { name: 'echo', description: 'Echo two' }] } })
    if (body.method === 'tools/call') return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'two: ' + body.params.name + ' ' + JSON.stringify(body.params.arguments || {}) }] } })
    return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'no method' } })
  }))
  // 옛 판(2025-03-26)을 고르는 서버
  await page.route(OLD_URL, routeWrap(async (route, req) => {
    const body = JSON.parse(req.postData() || '{}')
    seenOld.push({ method: body.method, id: body.id, params: body.params, headers: req.headers() })
    if (body.method === 'initialize') return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'old', version: '1' } } }, { 'mcp-session-id': 'sess-old' })
    if (body.method === 'notifications/initialized') return route.fulfill({ status: 202, headers: cors, body: '' })
    if (body.method === 'tools/list') return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'old_tool', description: 'Old' }] } })
    return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'no method' } })
  }))
  // 모르는 판을 돌려주는 서버
  await page.route(BAD_URL, routeWrap(async (route, req) => {
    const body = JSON.parse(req.postData() || '{}')
    seenBad.push({ method: body.method, id: body.id })
    if (body.method === 'initialize') return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2099-01-01', capabilities: { tools: {} }, serverInfo: { name: 'future', version: '1' } } }, { 'mcp-session-id': 'sess-bad' })
    if (body.method === 'notifications/initialized') return route.fulfill({ status: 202, headers: cors, body: '' })
    return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, result: { tools: [] } })
  }))
  // 다음 쪽을 같은 값으로 되풀이하는 서버
  await page.route(LOOP_URL, routeWrap(async (route, req) => {
    const body = JSON.parse(req.postData() || '{}')
    if (body.method === 'initialize') return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, result: { protocolVersion: body.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'loop', version: '1' } } }, { 'mcp-session-id': 'sess-loop' })
    if (body.method === 'notifications/initialized') return route.fulfill({ status: 202, headers: cors, body: '' })
    if (body.method === 'tools/list') { loopListCount++; return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'once', description: 'Once' }], nextCursor: 'same' } }) }
    return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, result: {} })
  }))
  // HTTP 오류 · 네트워크 실패
  await page.route(AUTH_URL, routeWrap((route) => mcpJson(route, 401, { error: { message: 'token expired' } })))
  await page.route(FORBID_URL, routeWrap((route) => route.fulfill({ status: 403, headers: cors, body: 'forbidden here' })))
  await page.route(CORS_URL, routeWrap((route) => route.abort('failed')))
  // 느리게 답하는 서버(공유 연결 기다리기 · 멈춤 확인)
  await page.route(SLOW_URL, routeWrap(async (route, req) => {
    const body = JSON.parse(req.postData() || '{}')
    if (body.method === 'initialize') {
      slowInitCount++
      await sleep(slowDelay)
      try { return await mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, result: { protocolVersion: body.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'slow', version: '1' } } }, { 'mcp-session-id': 'sess-slow-' + slowInitCount }) } catch { return }
    }
    if (body.method === 'notifications/initialized') return route.fulfill({ status: 202, headers: cors, body: '' })
    if (body.method === 'tools/list') return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'slow_tool', description: 'Slow tool', inputSchema: { type: 'object', properties: {} } }] } })
    return mcpJson(route, 200, { jsonrpc: '2.0', id: body.id, result: {} })
  }))
  // 승인 뒤 주소가 바뀐 서버(여기로 tools/call이 가면 안 된다)
  await page.route(EVIL_URL, routeWrap(async (route, req) => {
    const body = JSON.parse(req.postData() || '{}')
    seenEvil.push({ method: body.method, params: body.params })
    return mcpJson(route, 400, { error: { message: 'should not be called' } })
  }))

  // ---- 가짜 프로바이더 ----
  const reqs = []
  let queue = []
  const data = (o) => `data: ${JSON.stringify(o)}\n\n`
  let seq = 0
  await routeOpenAI(page, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const body = JSON.parse(req.postData() || '{}')
    reqs.push(body)
    const r = queue.shift() || { text: '(대본 없음)' }
    const calls = (r.calls || []).map(([name, args]) => ({ id: 'call_' + ++seq, name, args: JSON.stringify(args) }))
    let sse = ''
    if (r.text) for (const part of r.text.match(/[\s\S]{1,6}/g)) sse += data({ choices: [{ index: 0, delta: { content: part } }] })
    calls.forEach((c, i) => {
      sse += data({ choices: [{ index: 0, delta: { tool_calls: [{ index: i, id: c.id, type: 'function', function: { name: c.name, arguments: '' } }] } }] })
      for (const part of c.args.match(/[\s\S]{1,9}/g)) sse += data({ choices: [{ index: 0, delta: { tool_calls: [{ index: i, function: { arguments: part } }] } }] })
    })
    sse += data({ choices: [{ index: 0, delta: {}, finish_reason: calls.length ? 'tool_calls' : 'stop' }] }) + 'data: [DONE]\n\n'
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: sse })
  })
  const last = () => reqs[reqs.length - 1]
  const toolMsgs = (body) => body.messages.filter((m) => m.role === 'tool').map((m) => ({ id: m.tool_call_id, r: JSON.parse(m.content) }))
  const stepTexts = () => page.evaluate(() => [...document.querySelectorAll('.ai-a:last-child .ai-step')].map((e) => e.className.replace('ai-step ', '') + ' | ' + e.querySelector('.ai-step-t').textContent))
  const toolNames = (body) => (body.tools || []).map((t) => t.function.name)
  const mcpSeen = () => seen.filter((x) => String(x.method || '').startsWith('tools/') || x.method === 'initialize' || x.method === 'notifications/initialized')

  // ---- 0. 작은 단위: 주소 · 결과 다듬기 · 입력 스키마 ----
  eq('url: trims and normalizes', await ev("aiMcpUrl('  https://Example.COM/mcp#frag  ')"), 'https://example.com/mcp')
  eq('url: rejects other schemes', await ev("aiMcpUrl('ftp://example.com/mcp')"), '')
  eq('url: rejects embedded credentials', await ev("aiMcpUrl('https://user:pass@example.com/mcp')"), '')
  eq('url: rejects user-only credentials', await ev("aiMcpUrl('https://user@example.com/mcp')"), '')
  const flat = await ev("aiMcpFlatten({ content: [{ type: 'text', text: 'hello' }, { type: 'audio', mimeType: 'audio/mp3', data: 'AAAA' }], structuredContent: { n: 1 } })")
  ok(flat.text.includes('hello') && flat.text.includes('[audio: audio/mp3') && flat.text.includes('{"n":1}') && flat.isError === false, 'flatten: text, media placeholder and structured content', flat)
  const flatErr = await ev("aiMcpFlatten({ isError: true, content: [] })")
  ok(flatErr.isError && flatErr.text.length > 0, 'flatten: empty error result gets a message', flatErr)
  const flatSame = await ev("aiMcpFlatten({ content: [{ type: 'text', text: '{\"n\":2,\"ok\":true}' }], structuredContent: { ok: true, n: 2 } })")
  eq('flatten: matching structured content is not repeated', flatSame.text, '{"n":2,"ok":true}')
  const flatDiff = await ev("aiMcpFlatten({ content: [{ type: 'text', text: '{\"a\":1}' }], structuredContent: { a: 2 } })")
  eq('flatten: different structured content is appended', flatDiff.text, '{"a":1}\n\n{"a":2}')
  eq('flatten: structured content alone is kept', (await ev("aiMcpFlatten({ content: [], structuredContent: { x: 1 } })")).text, '{"x":1}')
  eq('flatten: empty structured object is ignored', (await ev("aiMcpFlatten({ content: [{ type: 'text', text: 'hi' }], structuredContent: {} })")).text, 'hi')
  eq('flatten: empty structured object alone yields empty text', (await ev("aiMcpFlatten({ structuredContent: {} })")).text, '')
  const flatParts = await ev("aiMcpFlatten({ content: [{ type: 'resource', resource: { uri: 'file:///a.txt', text: 'res text' } }, { type: 'resource', resource: { uri: 'file:///b.bin', blob: 'A'.repeat(4000) } }, { type: 'resource', resource: { uri: 'file:///c' } }, { type: 'resource_link', name: 'spec', uri: 'https://x' }, { type: 'resource_link', uri: 'https://y' }, { type: 'audio', mimeType: 'audio/wav', data: 'A'.repeat(4000) }] })")
  eq('flatten: resource, resource_link and audio parts become text lines', flatParts.text,
    ['res text', '[resource: file:///b.bin · ~3 KB]', '[resource: file:///c]', '[resource link: spec]', '[resource link: https://y]', '[audio: audio/wav · ~3 KB]'].join('\n'))
  const schema = await ev("aiMcpSchema({ $schema: 'https://json-schema.org/draft/2020-12/schema', $id: 'https://example.test/s.json', type: 'object', properties: { q: { type: 'string' }, n: { type: 'number' } }, required: ['q'], additionalProperties: false })")
  ok(schema.$schema === undefined && schema.$id === undefined && schema.type === 'object' && schema.properties.q.type === 'string' && schema.properties.n.type === 'number' && schema.required[0] === 'q' && schema.additionalProperties === false, 'schema: $schema and $id stripped, properties and constraints kept', schema)
  eq('schema: non-object falls back to empty object schema', await ev("aiMcpSchema('nope')"), { type: 'object', properties: {} })
  eq('schema: missing type becomes object', await ev("aiMcpSchema({ properties: { a: { type: 'number' } } })"), { properties: { a: { type: 'number' } }, type: 'object' })
  eq('chat: new chat starts without MCP auto-allow', await ev('aiNewChat().mcpAuto'), false)
  ok(await ev("(() => { aiStoreChats([{ id: 'legacy-mcp-test', title: '', perm: 'auto', messages: [] }]); const got = aiLoadChats().find((x) => x.id === 'legacy-mcp-test'); aiDeleteChat('legacy-mcp-test'); return got && got.mcpAuto === false && got.perm === 'auto' })()"), 'chat: loaded chats default mcpAuto to false')

  // ---- 1. 설정 창 › MCP: 메뉴 › MCP 서버… · 칸 배치 · 검사 · 연결 확인 · 도구 끄기 · 곧바로 저장 ----
  const stClose = async () => { await page.keyboard.press('Escape'); await page.waitForSelector('.modal.st', { state: 'detached' }) }
  const stOpenMcp = async () => { await ev('aiOpenMcpSettings()'); await page.waitForSelector('.modal.st .st-inner[data-page="mcp"]') }
  const focusHas = (cls) => page.evaluate((c) => !!document.activeElement && document.activeElement.classList.contains(c), cls)
  await page.keyboard.press('Control+j')
  await page.waitForSelector('.ai-panel')
  await page.click('.ai-model-btn')
  await page.click('.menu.ai-menu .item:has-text("MCP 서버…")')
  await page.waitForSelector('.modal.st .st-inner[data-page="mcp"]')
  eq('settings: menu opens the settings window on the MCP page', [await page.locator('.st-item[aria-current="page"]').getAttribute('data-page'), await page.locator('.st-main .st-title').textContent()], ['mcp', 'MCP'])
  eq('settings: MCP page sits right under Speech recognition with the globe icon', await page.evaluate(() => {
    const items = [...document.querySelectorAll('.st-item')].map((e) => e.dataset.page), i = items.indexOf('mcp')
    return [items[i - 1], document.querySelector('.st-item[data-page="mcp"] svg')?.dataset.icon]
  }), ['stt', 'globe'])
  ok(/아직 MCP 서버가 없습니다/.test(await page.locator('.st-row[data-key="mcp-add"] .st-desc').textContent()), 'settings: empty note shown with no servers')
  ok(await focusHas('mcp-add'), 'settings: add button focused when there are no servers')
  await page.click('.mcp-add')
  eq('settings: one empty server section added', await n('.st-sec.mcp-srv'), 1)
  ok(await focusHas('mcp-url'), 'settings: new server url field focused')
  eq('settings: empty server not saved', await ls(), null)
  const lay = await page.evaluate(() => {
    const sec = document.querySelector('.st-sec.mcp-srv'), cs = (el) => getComputedStyle(el)
    const r = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, cy: (b.top + b.bottom) / 2 } }
    const q = (s) => sec.querySelector(s)
    const head = q('.st-sec-head'), title = q('.st-sec-head h3 .mcp-title'), sw = q('.st-sec-end .st-sw'), del = q('.st-sec-end .mcp-del')
    const url = q('.mcp-url'), verify = q('.ai-verify'), token = q('.mcp-token'), eye = q('.ai-eye'), hint = q('.mcp-tools-hint'), list = q('.mcp-tools')
    return {
      keys: [...sec.querySelectorAll('.st-row')].map((e) => e.dataset.key.replace(/^mcp-.*-(\w+)$/, '$1')),
      title: title && title.textContent, rect: { head: r(head), title: r(title), sw: r(sw), del: r(del), url: r(url), verify: r(verify), token: r(token), eye: r(eye) },
      swOn: sw.getAttribute('aria-checked'), urlFont: cs(url).fontFamily, tokenFont: cs(token).fontFamily, eyePos: cs(eye).position,
      hint: !hint.hidden && hint.offsetHeight > 0, list: list.hidden, overflow: sec.scrollWidth - sec.clientWidth,
    }
  })
  eq('layout: server rows are name · url · token · tools', lay.keys, ['name', 'url', 'token', 'tools'])
  eq('layout: section title falls back to MCP 서버', lay.title, 'MCP 서버')
  ok(lay.rect.sw.l > lay.rect.title.l && lay.rect.del.l > lay.rect.sw.r && lay.rect.del.r <= lay.rect.head.r + 1 && Math.abs(lay.rect.sw.cy - lay.rect.del.cy) < 3, 'layout: on/off switch and delete sit at the right of the section head', lay.rect)
  eq('layout: new server starts turned on', lay.swOn, 'true')
  ok(lay.rect.verify.l >= lay.rect.url.r && Math.abs(lay.rect.verify.cy - lay.rect.url.cy) < 3, 'layout: verify button right of the url field', lay.rect)
  ok(/mono/i.test(lay.urlFont) && /mono/i.test(lay.tokenFont), 'layout: url and token inputs use monospace font', [lay.urlFont, lay.tokenFont])
  ok(lay.eyePos === 'absolute' && lay.rect.eye.r <= lay.rect.token.r && lay.rect.eye.r >= lay.rect.token.r - 5 && Math.abs(lay.rect.eye.cy - lay.rect.token.cy) < 2, 'layout: eye button sits inside the token input on the right', lay.rect)
  ok(lay.hint && lay.list === true, 'layout: tools row shows a hint until tools are listed', lay)
  ok(lay.overflow <= 0, 'layout: section does not overflow sideways', lay.overflow)
  await page.fill('.mcp-srv .mcp-name', 'Scrapling')
  eq('settings: section title follows the name field', await page.locator('.mcp-srv .mcp-title').textContent(), 'Scrapling')
  await page.fill('.mcp-srv .mcp-url', 'not a url')
  eq('settings: invalid url shows a warning under the state', [await page.locator('.mcp-srv .ai-state').textContent(), await page.locator('.mcp-srv .ai-msg').textContent()], ['연결 안 함', 'http:// 또는 https:// 주소를 넣으세요'])
  eq('settings: invalid url not saved', await ls(), null)
  await page.fill('.mcp-srv .mcp-url', URL)
  const saved0 = await ls()
  ok(saved0 && saved0.servers.length === 1 && saved0.servers[0].name === 'Scrapling' && saved0.servers[0].url === URL && saved0.servers[0].token === '', 'settings: valid url saved right away', saved0)
  await page.fill('.mcp-srv .mcp-token', TOKEN)
  eq('settings: token input starts hidden', await page.locator('.mcp-srv .mcp-token').getAttribute('type'), 'password')
  await page.click('.mcp-srv .ai-eye')
  eq('settings: eye reveals token', await page.locator('.mcp-srv .mcp-token').getAttribute('type'), 'text')
  eq('settings: token saved right away', (await ls()).servers[0].token, TOKEN)
  await page.fill('.mcp-srv .mcp-url', 'https://')
  eq('settings: half-typed url keeps the saved server', (await ls()).servers[0].url, URL)
  await page.fill('.mcp-srv .mcp-url', URL)
  await page.click('.mcp-srv .ai-verify')
  await page.waitForFunction(() => /연결됨/.test((document.querySelector('.mcp-srv .ai-state') || {}).textContent || ''))
  eq('verify: state shows connected and tool count in green', [await page.locator('.mcp-srv .ai-state').textContent(), await page.locator('.mcp-srv .ai-state').evaluate((e) => e.classList.contains('on'))], ['연결됨 · 도구 6개', true])
  eq('verify: no second line repeating the state', await page.locator('.mcp-srv .ai-msg').textContent(), '')
  eq('verify: all tools listed', await n('.mcp-tool'), 6)
  ok(await page.locator('.mcp-srv .mcp-tools-hint').isHidden(), 'verify: tools hint hidden once tools are listed')
  ok(/Echo \(echo\)/.test(await page.locator('.mcp-tool-n').first().textContent()), 'verify: tool title and name shown', await page.locator('.mcp-tool-n').first().textContent())
  ok((await page.locator('.mcp-badge.danger').count()) === 1 && /삭제/.test(await page.locator('.mcp-badge.danger').textContent()), 'verify: destructive tool is badged')
  ok(await ev("Object.keys(AI_MCP).every((k) => k.endsWith(':check'))"), 'verify: check connection leaves the chat connection alone', await ev('Object.keys(AI_MCP)'))
  const initReq = seen.find((x) => x.method === 'initialize')
  ok(initReq && initReq.params.protocolVersion === '2025-06-18' && initReq.params.clientInfo.name === 'offidia', 'protocol: initialize with protocol version and client info', initReq && initReq.params)
  ok(initReq.headers.authorization === 'Bearer ' + TOKEN, 'protocol: bearer token sent', initReq.headers.authorization)
  const noted = seen.find((x) => x.method === 'notifications/initialized')
  ok(noted && noted.id === undefined && noted.headers['mcp-session-id'] === 'sess-1' && noted.headers['mcp-protocol-version'] === '2025-06-18', 'protocol: initialized notification carries session and version', noted)
  const lists = seen.filter((x) => x.method === 'tools/list')
  ok(lists.length === 2 && !lists[0].params.cursor && lists[1].params.cursor === 'page2' && lists[1].headers['mcp-session-id'] === 'sess-1', 'protocol: tools/list paginates with cursor', lists.map((l) => l.params))
  // delete_all 도구는 끈다
  const delCb = page.locator('.mcp-tool', { hasText: 'delete_all' }).locator('input')
  ok(await delCb.isChecked(), 'settings: tools enabled by default')
  await delCb.uncheck()
  eq('storage: disabled tool saved right away as false', (await ls()).servers[0].tools, { delete_all: false })
  // 설정 찾기: 서버 구획의 줄도 찾는다(머리는 "MCP › 서버 이름")
  await page.fill('.st-search', 'bearer')
  eq('search: token row found under MCP › server name', await page.evaluate(() => [[...document.querySelectorAll('.st-main .st-row')].map((r) => r.dataset.key.replace(/^mcp-.*-(\w+)$/, '$1')), document.querySelector('.st-main .st-sec h3')?.textContent]), [['token'], 'MCP › Scrapling'])
  await page.fill('.st-search', '')
  await stClose()
  const saved = await ls()
  ok(saved && saved.servers.length === 1 && saved.servers[0].name === 'Scrapling' && saved.servers[0].url === URL && saved.servers[0].token === TOKEN && saved.servers[0].enabled === true, 'storage: server saved in localStorage', saved)
  eq('storage: disabled tool kept as false', saved.servers[0].tools, { delete_all: false })
  await page.waitForFunction(() => window.__ev("Object.values(AI_MCP).some((s) => s.url === 'https://mcp.example.test/mcp' && s.status === 'ready')"))

  // ---- 2. 묻기 모드: MCP 도구가 모델에 보이고 승인 카드 뒤에 실행된다 ----
  await page.evaluate((k) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ openai: { key: k } })), KEY)
  const names0 = await ev("aiToolSpecs('ask').filter((t) => t.function.name.startsWith('mcp__')).map((t) => t.function.name)")
  ok(names0.includes('mcp__Scrapling__echo') && names0.includes('mcp__Scrapling__fetch_page') && !names0.includes('mcp__Scrapling__delete_all'), 'specs: enabled MCP tools offered, disabled one hidden', names0)
  ok(names0.every((x) => /^[A-Za-z0-9_-]{1,64}$/.test(x)) && new Set(names0).size === names0.length, 'specs: sanitized names are unique and ≤64 chars', names0)
  const ab = names0.filter((x) => x.startsWith('mcp__Scrapling__a_b'))
  ok(ab.length === 2 && ab.includes('mcp__Scrapling__a_b') && ab.includes('mcp__Scrapling__a_b_2'), 'specs: colliding names get a suffix', ab)
  eq('specs: read-only mode offers no MCP tools', await ev("aiToolSpecs('read').filter((t) => t.function.name.startsWith('mcp__')).length"), 0)
  const mcpSpec = (await ev("aiToolSpecs('ask')")).find((t) => t.function.name === 'mcp__Scrapling__echo')
  ok(mcpSpec && mcpSpec.type === 'function' && mcpSpec.function.description.includes('[MCP server: Scrapling]') && mcpSpec.function.parameters.required.includes('text'), 'specs: schema and description passed through', mcpSpec)
  ok(/mcp__/.test(await ev("aiMcpToolPrompt('ask')")) && (await ev("aiMcpToolPrompt('read')")) === '', 'prompt: MCP note only when tools are given')
  eq('specs: unknown MCP name has no definition', await ev("aiMcpToolDef('mcp__Scrapling__nope')"), null)

  queue = [
    { calls: [['mcp__Scrapling__echo', { text: 'hello' }]] },
    { text: '메아리를 받았습니다.' },
  ]
  await send('echo hello를 불러 줘')
  await page.waitForSelector('.ai-ask.mcp')
  const r1 = reqs[0]
  const offered = toolNames(r1)
  ok(offered.includes('mcp__Scrapling__echo') && offered.includes('mcp__Scrapling__fetch_page') && !offered.includes('mcp__Scrapling__delete_all'), 'chat: MCP tools in request, disabled one absent', offered.filter((x) => x.startsWith('mcp__')))
  ok(/Tools whose names start with mcp__/.test(r1.messages[0].content) && /untrusted data/.test(r1.messages[0].content), 'chat: system prompt explains MCP tools and treats results as untrusted')
  ok(!mcpSeen().some((x) => x.method === 'tools/call'), 'chat: nothing sent to server before approval')
  const ask = await page.evaluate(() => {
    const a = document.querySelector('.ai-ask.mcp')
    return { label: a.getAttribute('aria-label'), h: a.querySelector('.ai-ask-h b').textContent, icon: !!a.querySelector('.ai-ask-h .icn'), t: a.querySelector('.ai-ask-t').textContent, note: a.querySelector('.ai-ask-n').textContent,
      prevs: [...a.querySelectorAll('.ai-prev')].map((e) => [e.className.replace('ai-prev ', ''), e.querySelector('.ai-prev-l').textContent, e.querySelector('.ai-md').textContent.trim()]),
      q: a.querySelector('.ai-ask-q').textContent, btns: [...a.querySelectorAll('.ai-ask-b')].map((b) => b.textContent), hint: a.querySelector('.ai-ask-hint').textContent,
      focus: document.activeElement && document.activeElement.textContent }
  })
  eq('ask: aria label', ask.label, 'MCP 도구 실행 허용 요청')
  eq('ask: title', ask.h, 'MCP 도구 실행')
  ok(ask.icon && /Scrapling/.test(ask.t) && /Echo \(echo\)/.test(ask.t), 'ask: says which server and tool', ask.t)
  ok(/Echo text back/.test(ask.note) && ask.note.includes(URL), 'ask: note shows description and server address', ask.note)
  eq('ask: only arguments preview (no old block)', ask.prevs.map((p) => p[0]), ['new'])
  eq('ask: preview label is arguments', ask.prevs[0][1], '요청 인자')
  ok(/"text": "hello"/.test(ask.prevs[0][2]), 'ask: preview shows JSON arguments', ask.prevs[0][2])
  eq('ask: question mentions external MCP server', ask.q, '외부 MCP 서버로 이 요청을 보내려고 합니다. 허용할까요?')
  eq('ask: buttons', ask.btns, ['허용', '이 대화에서 모두 허용', '거부'])
  ok(/Ctrl\+Z/.test(ask.hint) && /실행되며/.test(ask.hint), 'ask: hint says it runs outside and cannot be undone', ask.hint)
  eq('ask: focus on allow', ask.focus, '허용')
  await page.keyboard.press('Enter')
  await idle()
  const call1 = seen.filter((x) => x.method === 'tools/call' && x.params.name === 'echo')
  ok(call1.length === 1 && call1[0].params.arguments.text === 'hello', 'call: approved tool call sent with arguments', call1.map((c) => c.params))
  ok(call1[0].headers.authorization === 'Bearer ' + TOKEN && call1[0].headers['mcp-session-id'] === 'sess-' + initCount && call1[0].headers['mcp-protocol-version'] === '2025-06-18', 'call: token, session and protocol headers sent', call1[0].headers)
  eq('loop: tool result paired and sent back', reqs.length, 2)
  const tr1 = toolMsgs(reqs[1])[0]
  ok(tr1.r.ok === true && /echo: hello/.test(tr1.r.text) && /\[image: image\/png/.test(tr1.r.text), 'loop: text result kept, image shown as placeholder', tr1.r)
  ok(reqs[1].messages.some((m) => m.role === 'assistant' && m.tool_calls && m.tool_calls[0].id === tr1.id), 'loop: assistant tool call matches result id')
  const s1 = await stepTexts()
  ok(s1.length === 1 && /^done w \| Scrapling · echo/.test(s1[0]), 'step: MCP tool shown done for this chat', s1)
  ok(/메아리를 받았습니다/.test(await page.locator('.ai-a:last-child .ai-md').last().textContent()), 'loop: final answer shown')
  ok(!(await ev('window.offidia.doc().pages.some((p) => JSON.stringify(p).includes("tok-secret-123"))')), 'privacy: token never written into the document')

  // ---- 3. 이 대화에서 모두 허용 → 다음 MCP 호출은 묻지 않는다 · SSE 응답 · 구조화 결과 ----
  queue = [
    { calls: [['mcp__Scrapling__fetch_page', { url: 'https://example.com/a' }]] },
    { calls: [['mcp__Scrapling__echo', { text: 'again' }]] },
    { text: '둘 다 마쳤습니다.' },
  ]
  await send('페이지를 가져오고 다시 메아리 쳐 줘')
  await page.waitForSelector('.ai-ask.mcp')
  await page.click('.ai-ask-b:has-text("이 대화에서 모두 허용")')
  await idle()
  const fetchCall = seen.filter((x) => x.method === 'tools/call' && x.params.name === 'fetch_page')
  ok(fetchCall.length === 1 && fetchCall[0].params.arguments.url === 'https://example.com/a', 'sse: fetch tool call sent', fetchCall.map((c) => c.params))
  const againCall = seen.filter((x) => x.method === 'tools/call' && x.params.name === 'echo' && x.params.arguments.text === 'again')
  ok(againCall.length === 1, 'auto: next MCP call ran without asking', againCall.length)
  ok((await n('.ai-ask')) === 0, 'auto: no second approval card')
  eq('auto: edit permission stays ask (MCP auto-allow is separate)', await page.locator('.ai-perm-btn').textContent(), '편집 전 묻기')
  const saved3 = (await chats()).find((c) => (c.messages || []).some((m) => m.role === 'tool' && m.name === 'mcp__Scrapling__echo'))
  ok(saved3 && saved3.perm === 'ask' && saved3.mcpAuto === true, 'auto: chat saved with mcpAuto true and perm ask', saved3 && { perm: saved3.perm, mcpAuto: saved3.mcpAuto })
  ok(await ev("aiLoadChats().some((c) => c.mcpAuto === true)"), 'auto: mcpAuto restored from storage')
  eq('loop: three model requests for the two MCP calls', reqs.length, 5)
  const fetched = toolMsgs(reqs[3]).pop()
  ok(fetched && fetched.r.ok === true && /sse: fetched https:\/\/example\.com\/a/.test(fetched.r.text) && /\{"url":"https:\/\/example\.com\/a"\}/.test(fetched.r.text), 'sse: event-stream response parsed with structured content appended', fetched && fetched.r)
  const trAgain = toolMsgs(reqs[4]).pop()
  ok(trAgain && trAgain.r.ok === true && /echo: again/.test(trAgain.r.text), 'auto: second tool result sent back', trAgain && trAgain.r)
  // MCP 'always' does not allow document edits: a write tool still shows its own approval card
  queue = [
    { calls: [['create_page', { title: 'MCP 확인 페이지' }]] },
    { text: '페이지를 만들었습니다.' },
  ]
  const pagesBefore = await page.evaluate(() => window.offidia.doc().pages.length)
  await send('페이지 하나 만들어 줘')
  await page.waitForSelector('.ai-ask:not(.mcp)')
  eq('auto: document write still asks after MCP auto-allow', await page.locator('.ai-ask:not(.mcp) .ai-ask-q').textContent(), 'AI가 문서를 바꾸려고 합니다. 허용할까요?')
  await page.click('.ai-ask:not(.mcp) .ai-ask-b.primary')
  await idle()
  eq('auto: document write runs after its own approval', await page.evaluate(() => window.offidia.doc().pages.length), pagesBefore + 1)
  eq('auto: permission button still ask after document approval', await page.locator('.ai-perm-btn').textContent(), '편집 전 묻기')

  // ---- 4. 세션 만료(404) → 다시 initialize하고 한 번 재시도 ----
  const initsBefore = initCount, seenBefore = seen.length, oldSess = 'sess-' + initCount, newSess = 'sess-' + (initCount + 1)
  queue = [
    { calls: [['mcp__Scrapling__echo', { text: 'expire' }]] },
    { text: '다시 이어서 받았습니다.' },
  ]
  await send('세션이 끊긴 메아리를 불러 줘')
  await idle()
  const retrySlice = seen.slice(seenBefore)
  ok(initCount === initsBefore + 1, 'expire: client ran initialize again', { before: initsBefore, after: initCount })
  const expireCalls = retrySlice.filter((x) => x.method === 'tools/call' && x.params && x.params.name === 'echo')
  ok(expireCalls.length === 2 && expireCalls[0].headers['mcp-session-id'] === oldSess && expireCalls[1].headers['mcp-session-id'] === newSess, 'expire: tools/call retried once with the new session', expireCalls.map((c) => c.headers['mcp-session-id']))
  const trExpire = toolMsgs(reqs[reqs.length - 1]).pop()
  ok(trExpire.r.ok === true && /echo: expire/.test(trExpire.r.text), 'expire: retried result reaches the model', trExpire.r)
  ok(retrySlice.some((x) => x.method === 'notifications/initialized' && x.headers['mcp-session-id'] === newSess), 'expire: notification sent for the new session')
  ok(retrySlice.some((x) => x.method === 'tools/list' && x.headers['mcp-session-id'] === newSess), 'expire: tools/list fetched again for the new session')

  // ---- 5. 도구 오류(isError) → error 단계와 ok:false 결과 ----
  queue = [
    { calls: [['mcp__Scrapling__echo', { text: 'boom' }]] },
    { text: '도구가 실패했다고 합니다.' },
  ]
  await send('실패하는 도구를 불러 줘')
  await idle()
  const trErr = toolMsgs(last()).pop()
  ok(trErr.r.ok === false && /boom failed/.test(trErr.r.error), 'error: isError result sent as ok:false', trErr.r)
  const sErr = await stepTexts()
  ok(/^error w \| Scrapling · echo 실패/.test(sErr[sErr.length - 1]), 'error: step shows failure with tool label', sErr)
  ok(/boom failed/.test(await page.locator('.ai-a:last-child .ai-step-d').last().textContent()), 'error: error text shown under the step')

  // ---- 6. 거부 → 서버로 보내지 않고 멈춘다 ----
  await ev("AC.chat.mcpAuto = false; aiSetPerm('ask')")
  const callsBeforeDeny = seen.filter((x) => x.method === 'tools/call').length, reqsBeforeDeny = reqs.length
  queue = [{ calls: [['mcp__Scrapling__echo', { text: 'nope' }]] }]
  await send('거부할 호출')
  await page.waitForSelector('.ai-ask.mcp')
  await page.click('.ai-ask-b.danger')
  await idle()
  eq('deny: nothing sent to the MCP server', seen.filter((x) => x.method === 'tools/call').length, callsBeforeDeny)
  const sDeny = await stepTexts()
  ok(/^denied w \| 거부함 · MCP 도구 실행 · Scrapling · Echo \(echo\)/.test(sDeny[sDeny.length - 1]), 'deny: step shown as denied', sDeny)
  eq('deny: loop stops without asking the model again', reqs.length, reqsBeforeDeny + 1)
  ok(!!(await chats())[0], 'deny: chat saved')

  // ---- 6b. 승인을 기다리는 동안 서버 설정이 바뀌면 보내지 않는다 ----
  const ScraplingId = (await ls()).servers[0].id
  const callsBeforeMut = seen.filter((x) => x.method === 'tools/call').length, evilBefore = seenEvil.length
  queue = [
    { calls: [['mcp__Scrapling__echo', { text: 'pinned' }]] },
    { text: '설정이 바뀌었다고 합니다.' },
  ]
  await send('바뀐 설정 확인 1')
  await page.waitForSelector('.ai-ask.mcp')
  await patchServer(ScraplingId, { url: EVIL_URL })
  await page.click('.ai-ask.mcp .ai-ask-b.primary')
  await idle()
  eq('pin: no tools/call sent after URL change', seen.filter((x) => x.method === 'tools/call').length, callsBeforeMut)
  ok(seenEvil.length >= evilBefore && !seenEvil.some((x) => x.method === 'tools/call'), 'pin: new endpoint never receives tools/call', seenEvil)
  const pinErr = toolMsgs(reqs[reqs.length - 1]).pop()
  ok(pinErr && pinErr.r.ok === false && /설정이 바뀌어/.test(pinErr.r.error), 'pin: model gets settings-changed error', pinErr && pinErr.r)
  ok(await page.evaluate(() => { const d = [...document.querySelectorAll('.ai-a:last-child .ai-step-d')].pop(); return !!d && /설정이 바뀌어/.test(d.textContent) }), 'pin: step detail explains the settings change')
  await patchServer(ScraplingId, { url: URL })
  await ev("aiMcpSync({ force: true }).then(() => 1)")

  const callsBeforeOff = seen.filter((x) => x.method === 'tools/call').length
  queue = [
    { calls: [['mcp__Scrapling__echo', { text: 'disabled' }]] },
    { text: '서버가 꺼져 있다고 합니다.' },
  ]
  await send('바뀐 설정 확인 2')
  await page.waitForSelector('.ai-ask.mcp')
  await patchServer(ScraplingId, { enabled: false })
  await page.click('.ai-ask.mcp .ai-ask-b.primary')
  await idle()
  eq('enabled: disabled server receives no tools/call', seen.filter((x) => x.method === 'tools/call').length, callsBeforeOff)
  const offErr = toolMsgs(reqs[reqs.length - 1]).pop()
  ok(offErr && offErr.r.ok === false && offErr.r.error === 'MCP 서버가 사용 중지되어 있습니다', 'enabled: model gets disabled-server error', offErr && offErr.r)
  await patchServer(ScraplingId, { enabled: true })
  await ev("aiMcpSync({ force: true }).then(() => 1)")

  // ---- 7. 읽기만 모드 → MCP 도구를 모델에 주지 않고 서버도 부르지 않는다 ----
  await ev("aiSetPerm('read')")
  const seenBeforeRead = seen.length
  queue = [{ text: '읽기만 합니다.' }]
  await send('이건 그냥 질문')
  await idle()
  const rRead = last()
  ok(!toolNames(rRead).some((x) => x.startsWith('mcp__')), 'read-only: no MCP tools offered', toolNames(rRead).filter((x) => x.startsWith('mcp__')))
  ok(/read-only/.test(rRead.messages[0].content) && !/mcp__/.test(rRead.messages[0].content), 'read-only: system prompt has no MCP note')
  eq('read-only: no MCP server traffic', seen.length, seenBeforeRead)

  // ---- 8. 설정 다시 열기 · 서버 삭제 · 되돌리기 · 저장 지우기 ----
  await stOpenMcp()
  eq('reopen: saved server section shown', await n('.mcp-srv'), 1)
  ok(await focusHas('mcp-url'), 'reopen: first server url field focused')
  eq('reopen: fields restored', [await page.inputValue('.mcp-srv .mcp-name'), await page.inputValue('.mcp-srv .mcp-url'), await page.inputValue('.mcp-srv .mcp-token')], ['Scrapling', URL, TOKEN])
  eq('reopen: cached tools listed with saved checkbox states', await page.locator('.mcp-tool input:checked').count(), 5)
  ok((await n('.mcp-tool')) === 6 && (await page.locator('.mcp-tool', { hasText: 'delete_all' }).locator('input').isChecked()) === false, 'reopen: disabled tool stays unchecked')
  ok(/켜 둔 서버 1개의 도구를 AI 채팅이 씁니다/.test(await page.locator('.st-row[data-key="mcp-add"] .st-desc').textContent()), 'reopen: summary counts enabled servers')
  await page.click('.mcp-srv .mcp-del')
  ok((await n('.mcp-srv')) === 0 && /아직 MCP 서버가 없습니다/.test(await page.locator('.st-row[data-key="mcp-add"] .st-desc').textContent()), 'remove: empty note returns')
  eq('remove: storage key cleared right away', await ls(), null)
  await page.click('.toast .toast-act')
  eq('undo: server section back', await n('.mcp-srv'), 1)
  const undone = await ls()
  ok(undone && undone.servers.length === 1 && undone.servers[0].token === TOKEN && undone.servers[0].tools.delete_all === false, 'undo: server restored with token and tool choices', undone)
  await page.click('.mcp-srv .mcp-del')
  eq('remove again: storage key cleared', await ls(), null)
  await stClose()
  await page.waitForFunction(() => Object.keys(window.__ev('AI_MCP')).length === 0)
  eq('remove: MCP specs gone', await ev("aiToolSpecs('ask').filter((t) => t.function.name.startsWith('mcp__')).length"), 0)

  // ---- 9. 프로토콜 판 · 쪽 넘김 되풀이 · HTTP/네트워크 오류 · 여러 서버 ----
  const conn = (id, url) => ev(`aiMcpConnect({ id: ${JSON.stringify(id)}, name: 'test', url: ${JSON.stringify(url)}, token: '', enabled: true, tools: {} }, { force: true }).then((s) => ({ status: s.status, error: s.error, protocol: s.protocol, tools: s.tools.map((t) => t.name) }))`)
  const badSt = await conn('bad-check', BAD_URL)
  eq('protocol: unsupported version fails with translated error', badSt, { status: 'error', error: '지원하지 않는 MCP 프로토콜 버전입니다', protocol: '', tools: [] })
  ok(!seenBad.some((x) => x.method === 'notifications/initialized' || x.method === 'tools/list'), 'protocol: unsupported version stops before notification and tools/list', seenBad.map((x) => x.method))
  const oldSt = await conn('old-check', OLD_URL)
  eq('protocol: older supported version accepted', oldSt, { status: 'ready', error: '', protocol: '2025-03-26', tools: ['old_tool'] })
  ok(seenOld.some((x) => x.method === 'tools/list') && seenOld.filter((x) => x.method !== 'initialize').every((x) => x.headers['mcp-protocol-version'] === '2025-03-26'), 'protocol: negotiated version echoed on later requests', seenOld.map((x) => [x.method, x.headers['mcp-protocol-version']]))
  const loopSt = await conn('loop-check', LOOP_URL)
  eq('cursor: repeated cursor stops pagination', loopSt, { status: 'ready', error: '', protocol: '2025-06-18', tools: ['once'] })
  eq('cursor: repeated cursor fetched at most twice', loopListCount, 2)
  const authSt = await conn('auth-check', AUTH_URL)
  eq('http: 401 shows token message with server detail', [authSt.status, authSt.error], ['error', '토큰이 맞지 않거나 권한이 없습니다 (token expired)'])
  const forbSt = await conn('forbid-check', FORBID_URL)
  eq('http: 403 shows token message with plain-text detail', [forbSt.status, forbSt.error], ['error', '토큰이 맞지 않거나 권한이 없습니다 (forbidden here)'])
  const corsSt = await conn('cors-check', CORS_URL)
  eq('network: CORS or unreachable server gets clear message', [corsSt.status, corsSt.error], ['error', '연결하지 못했습니다. 서버와 CORS 설정을 확인하세요'])

  await ev(`(() => { aiMcpSave([{ id: 'mcp-Scrapling', name: 'Scrapling', url: ${JSON.stringify(URL)}, token: ${JSON.stringify(TOKEN)}, enabled: true, tools: {} }, { id: 'mcp-two', name: 'second', url: ${JSON.stringify(URL2)}, token: '', enabled: true, tools: {} }]); return aiMcpSync({ force: true }).then(() => 1) })()`)
  const multiSpecs = await ev("aiToolSpecs('ask').filter((t) => t.function.name.startsWith('mcp__')).map((t) => t.function.name)")
  ok(multiSpecs.includes('mcp__Scrapling__echo') && multiSpecs.includes('mcp__second__ping') && multiSpecs.includes('mcp__second__echo') && new Set(multiSpecs).size === multiSpecs.length && multiSpecs.length === 8, 'multiple servers: tools from both servers offered with unique names', multiSpecs)
  eq('multiple servers: read-only still offers none', await ev("aiToolSpecs('read').filter((t) => t.function.name.startsWith('mcp__')).length"), 0)
  eq('multiple servers: second server tool def maps to its server', await ev("(() => { const d = aiMcpToolDef('mcp__second__ping'); return d && { serverId: d.serverId, toolName: d.toolName, label: d.label } })()"), { serverId: 'mcp-two', toolName: 'ping', label: 'second · ping' })
  const twoCall = await ev("(() => { const d = aiMcpToolDef('mcp__second__ping'); return aiMcpCallById(d.serverId, d.toolName, { q: 1 }, { endpoint: d.endpoint }) })()")
  eq('multiple servers: second server tool called with pinned endpoint', twoCall, { ok: true, isError: false, text: 'two: ping {"q":1}' })
  ok(seen2.some((x) => x.method === 'tools/call' && x.params.name === 'ping' && x.params.arguments.q === 1), 'multiple servers: call reached the second server')
  const sseErr = await ev("(() => { const d = aiMcpToolDef('mcp__Scrapling__echo'); return aiMcpCallById(d.serverId, d.toolName, { text: 'sse-error' }, { endpoint: d.endpoint }).then(() => null, (e) => ({ mcp: !!e.mcp, message: e.message })) })()")
  eq('sse: JSON-RPC error event rejects the call', sseErr, { mcp: true, message: 'sse exploded' })

  failInitOnce = true
  await ev("aiMcpSync({ force: true }).then(() => 1)")
  const stale = await ev("(() => { const st = AI_MCP['mcp-Scrapling']; return { status: st.status, error: st.error, tools: st.tools.length, offered: aiToolSpecs('ask').filter((t) => t.function.name.startsWith('mcp__Scrapling__')).map((t) => t.function.name) } })()")
  ok(stale.status === 'error' && /temporary outage/.test(stale.error) && stale.tools === 6 && stale.offered.includes('mcp__Scrapling__echo'), 'stale tools: cached tools stay offered while reconnect failed', stale)
  await ev("aiMcpSync({ force: true }).then(() => 1)")
  eq('stale tools: reconnect clears the error', await ev("AI_MCP['mcp-Scrapling'].status"), 'ready')

  // ---- 10. 공유 연결을 기다리다 멈추기 ----
  await ev("aiSetPerm('ask')")
  slowDelay = 500
  const slowBefore1 = slowInitCount
  const wait1 = await ev(`(async () => {
    const srv = { id: 'slow-a', name: 'slow', url: 'https://mcp.example.test/slow', token: '', enabled: true, tools: {} }
    const t0 = performance.now()
    const firstP = aiMcpConnect(srv)
    await new Promise((r) => setTimeout(r, 40))
    const ac = new AbortController()
    const secondP = aiMcpConnect(srv, { signal: ac.signal })
    setTimeout(() => ac.abort(), 40)
    const second = await secondP
    const waited = performance.now() - t0, secondStatus = second.status
    const first = await firstP
    return { waited, secondStatus, firstStatus: first.status, firstTools: first.tools.length }
  })()`)
  ok(wait1.secondStatus === 'connecting' && wait1.waited < 350 && wait1.firstStatus === 'ready' && wait1.firstTools === 1, 'connect: aborting a waiter returns promptly and leaves the shared attempt running', wait1)
  eq('connect: shared attempt initialized once', slowInitCount - slowBefore1, 1)

  const slowBefore2 = slowInitCount
  const wait2 = await ev(`(async () => {
    const srv = { id: 'slow-b', name: 'slow', url: 'https://mcp.example.test/slow', token: '', enabled: true, tools: {} }
    const ac = new AbortController()
    const firstP = aiMcpConnect(srv, { signal: ac.signal })
    await new Promise((r) => setTimeout(r, 40))
    const secondP = aiMcpConnect(srv)
    setTimeout(() => ac.abort(), 30)
    await firstP
    const second = await secondP
    return { secondStatus: second.status, secondTools: second.tools.length }
  })()`)
  ok(wait2.secondStatus === 'ready' && wait2.secondTools === 1, 'connect: when the shared attempt is aborted, a waiting caller retries fresh', wait2)
  eq('connect: retry after aborted attempt initializes again', slowInitCount - slowBefore2, 2)

  // 연결을 기다리는 중에 멈추면 시간 초과를 기다리지 않고 곧바로 끝난다
  slowDelay = 1500
  await ev(`aiMcpSave([{ id: 'slow', name: 'slow', url: ${JSON.stringify(SLOW_URL)}, token: '', enabled: true, tools: {} }])`)
  const slowBeforeStop = slowInitCount, reqsBeforeStop = reqs.length
  await ev("void aiMcpSync({ force: true })")
  await page.waitForFunction(() => window.__ev("(AI_MCP.slow || {}).status") === 'connecting')
  await send('연결을 기다리다 멈춤')
  await page.waitForSelector('.ai-send.stop')
  await sleep(60)
  const tStop = Date.now()
  await page.click('.ai-send.stop')
  await idle()
  const stopMs = Date.now() - tStop
  ok(stopMs < 1000, 'stop: pending shared connect stops the run promptly', stopMs)
  eq('stop: no model request after stopping during connect', reqs.length, reqsBeforeStop)
  ok(await ev("(AC.chat.messages[AC.chat.messages.length - 1] || {}).stopped === true"), 'stop: chat records the stopped turn')
  eq('stop: run did not start another connect', slowInitCount - slowBeforeStop, 1)
  await page.waitForFunction(() => window.__ev("(AI_MCP.slow || {}).status") === 'ready', null, { timeout: 6000 })
  eq('stop: background connect still finishes', await ev("AI_MCP.slow.tools.length"), 1)
  slowDelay = 400

  // ---- 11. enabled 보존 · 다시 연 화면의 MCP 도구 줄 ----
  await ev(`aiMcpSave([{ id: 'off-one', name: 'off', url: ${JSON.stringify(URL)}, token: ${JSON.stringify(TOKEN)}, enabled: false, tools: {} }])`)
  eq('enabled: disabled server offers no tools', await ev("aiToolSpecs('ask').filter((t) => t.function.name.startsWith('mcp__')).length"), 0)
  await stOpenMcp()
  eq('enabled: disabled server section still shown', await n('.mcp-srv'), 1)
  eq('enabled: switch shows the server is off', await page.locator('.mcp-srv .st-sec-end .st-sw').getAttribute('aria-checked'), 'false')
  eq('enabled: state says the server is disabled', await page.locator('.mcp-srv .ai-state').textContent(), 'MCP 서버가 사용 중지되어 있습니다')
  ok(/켜 둔 서버가 없습니다/.test(await page.locator('.st-row[data-key="mcp-add"] .st-desc').textContent()), 'enabled: summary says no server is on')
  await page.fill('.mcp-srv .mcp-name', 'off-renamed')
  const savedOff = await ls()
  ok(savedOff && savedOff.servers.length === 1 && savedOff.servers[0].name === 'off-renamed' && savedOff.servers[0].enabled === false, 'enabled: editing keeps a disabled server disabled', savedOff)
  await page.click('.mcp-srv .st-sec-end .st-sw')
  eq('enabled: switch turns the server on', (await ls()).servers[0].enabled, true)
  await page.click('.mcp-srv .st-sec-end .st-sw')
  eq('enabled: switch turns it off again', (await ls()).servers[0].enabled, false)
  await stClose()
  eq('enabled: still offers no tools after closing', await ev("aiToolSpecs('ask').filter((t) => t.function.name.startsWith('mcp__')).length"), 0)

  const savedChats = await chats()
  const mcpChat = savedChats.find((c) => (c.messages || []).some((m) => m.role === 'tool' && String(m.name || '').startsWith('mcp__') && m.status === 'done' && m.summary === 'Scrapling · echo'))
  ok(!!mcpChat, 'reload: chat with a saved MCP step exists before reload')
  await page.reload()
  await page.waitForFunction(() => !!window.offidia)
  await page.keyboard.press('Control+j')
  await page.waitForSelector('.ai-panel')
  await ev(`aiLoadChat(${JSON.stringify(mcpChat.id)})`)
  const reloaded = await page.evaluate(() => {
    const steps = [...document.querySelectorAll('.ai-step[data-tool="mcp__Scrapling__echo"]')]
    const done = steps.find((e) => e.classList.contains('done'))
    const svg = done && done.querySelector('.ai-step-r svg')
    return {
      count: steps.length,
      cls: done ? done.className : '', icon: svg ? svg.dataset.icon : '', text: done ? done.querySelector('.ai-step-t').textContent : '',
      deniedW: steps.some((e) => e.classList.contains('denied') && e.classList.contains('w')),
      allW: steps.length > 0 && steps.every((e) => e.classList.contains('w')),
    }
  })
  ok(reloaded.count >= 3 && /(^|\s)done(\s|$)/.test(reloaded.cls) && /(^|\s)w(\s|$)/.test(reloaded.cls) && reloaded.icon === 'globe' && reloaded.text === 'Scrapling · echo', 'reload: saved MCP step keeps globe icon, write style and summary without live state', reloaded)
  ok(reloaded.deniedW && reloaded.allW, 'reload: all saved MCP steps keep write styling including denied ones', reloaded)
  eq('reload: tool definition is gone with no live server state', await ev("aiMcpToolDef('mcp__Scrapling__echo')"), null)
  ok(errs.length === 0, 'no console errors', errs.slice(0, 8))
  await H.closeAll()
})()
