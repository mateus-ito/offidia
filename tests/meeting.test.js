// 회의록 블록(block-meeting.js)과 음성 인식(stt.js): 가짜 마이크로 녹음하고 음성 인식 · AI 응답은 가로채 돌려준다(네트워크를 쓰지 않는다).
const H = require('./lib/harness'), { ok, eq } = H
const { routeOpenAI } = require('./lib/openai-route')
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
const json = (o, status = 200) => ({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(o) })
;(async () => {
  const file = H.copy('offidia.html', 'empty+hook')
  const browser = await H.chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true })
  await ctx.addInitScript(H.noPicker)
  await ctx.addInitScript(() => { if (!localStorage.getItem('offidia:ai-providers')) localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openai', openai: { key: 'sk-test-1234567890' } })) })
  const stt = [], chats = []
  let sttReply = () => json({ text: '예산은 삼천만 원으로 확정하고 다음 주 화요일까지 민지가 견적을 정리하기로 했습니다.' })
  const wire = async (page) => {
    await routeOpenAI(page, async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
      chats.push(JSON.parse(route.request().postData() || '{}'))
      const md = '예산을 확정했다.\n\n### 결정\n- 예산 3천만 원\n\n### 할 일\n- [ ] 견적 정리 — 민지\n\n![x](https://evil.example/x.png)'
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: md } }] })}\n\ndata: [DONE]\n\n` })
    })
    await page.route(/\/audio\/transcriptions$/, async (route) => {
      const q = route.request()
      if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
      const buf = q.postDataBuffer() || Buffer.alloc(0), body = buf.toString('latin1')
      const f = (k) => (new RegExp('name="' + k.replace(/[[\]]/g, '\\$&') + '"\\r\\n\\r\\n([^\\r]*)').exec(body) || [])[1]
      const at = body.indexOf('\r\n\r\n', body.indexOf('name="file"')) + 4
      stt.push({ url: q.url(), auth: q.headers().authorization, model: f('model'), fmt: f('response_format'), langs: f('languages[]'), lang: f('language'), name: (/filename="([^"]*)"/.exec(body) || [])[1], size: buf.length, magic: buf.subarray(at, at + 4).toString('hex') })
      return route.fulfill(sttReply(stt.length))
    })
  }
  const start = async (edit = true) => {
    const page = await ctx.newPage(); page.setDefaultTimeout(8000)
    const errs = H.watchErrors(page, { ignore: /ERR_|status of [45]\d\d/ })
    page.on('dialog', (d) => d.accept().catch(() => {}))
    await wire(page)
    await page.goto(H.url(file)); await page.waitForFunction(() => !!window.offidia)
    const ev = (s) => page.evaluate((x) => window.__ev(x), s)
    await ev('MEET_SEG.min = 1; MEET_SEG.max = 2; STT_WAIT.retry = 20; 0')
    if (edit) { await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing') }
    return { page, ev, errs }
  }
  let { page, ev, errs } = await start()
  const block = (i = 0) => ev(`JSON.parse(JSON.stringify(curPage().blocks.filter((b) => b.type === 'meeting')[${i}] || null))`)
  const idle = () => page.waitForFunction(() => window.__ev('!MEET.cur'), null, { timeout: 20000 })
  const recs = () => ev(`meetTx('rec', 'readonly', (st) => st.getAll()).then((l) => l.length)`)
  const chunks = () => ev(`meetTx('chunk', 'readonly', (st) => st.count())`)

  // ---- 슬래시로 만들기 ----
  await ev(`commit(() => { curPage().blocks = [newBlock('p')] }); focusEditable(curPage().blocks[0].id, 0); 0`)
  await page.keyboard.type('/회의록'); await page.waitForSelector('.menu'); await page.keyboard.press('Enter')
  await page.waitForSelector('.blk[data-type=meeting] .meet-start')
  await page.keyboard.type('민지: 예산 담당')
  eq('slash: block with a note line inside', await ev(`curPage().blocks.map((b) => [b.type, indentOf(b), htmlToText(b.html || '')])`), [['meeting', 0, ''], ['p', 1, '민지: 예산 담당']])
  ok(/동의/.test(await page.locator('.meet-note').textContent()) && /OpenAI/.test(await page.locator('.meet-note').textContent()), 'idle: consent and destination are stated')

  // ---- 녹음 → 조각 → 전사 → 요약 ----
  await page.click('.meet-start'); await page.waitForSelector('.meet-stop')
  ok(await ev('!MEET.cur.stream.getAudioTracks()[0].getSettings().echoCancellation'), 'record: echo cancellation is off (keeps voices from the speakers)')
  await page.waitForFunction(() => window.__ev('MEET.cur.rec.segs.filter((s) => s.lines).length >= 2'), null, { timeout: 15000 })
  ok(/녹음 중 00:0\d/.test(await ev('ui.status.textContent')), 'record: the top bar shows it', await ev('ui.status.textContent'))
  ok((await block()).lines.length >= 2, 'record: finished parts are written while recording')
  await page.click('.meet-pause'); const t1 = await page.locator('.meet-clock').textContent(); await page.waitForTimeout(1200)
  eq('pause: clock stands still', await page.locator('.meet-clock').textContent(), t1)
  await page.click('.meet-pause'); await page.waitForTimeout(300); await page.click('.meet-stop')
  await idle()
  const b1 = await block()
  ok(stt.length >= 3 && stt.every((r) => r.magic === '1a45dfa3' && /\.webm$/.test(r.name)), 'stt: every part is a webm file of its own', stt)
  ok(stt.every((r) => r.model === 'gpt-transcribe' && r.fmt === 'json' && r.auth === 'Bearer sk-test-1234567890'), 'stt: model, format and key', stt[0])
  ok(b1.lines.length === stt.length && b1.lines.every((l, i) => !i || l.t >= b1.lines[i - 1].t) && b1.len >= 2 && b1.at, 'transcript: one line per part, in order', b1)
  eq('cleanup: audio is removed after transcription', [await recs(), await chunks()], [0, 0])
  eq('mic: released', await ev('MEET.cur'), null)
  const usr = chats[0].messages.find((m) => m.role === 'user').content
  ok(/민지: 예산 담당/.test(usr) && /\[00:00\]/.test(usr), 'summary: gets notes and transcript', usr)
  const after = await ev(`curPage().blocks.map((b) => [b.type, indentOf(b)])`)
  eq('summary: toggle heading before the notes', after, [['meeting', 0], ['h2', 1], ['p', 2], ['h3', 2], ['bullet', 2], ['h3', 2], ['todo', 2], ['p', 2], ['p', 1]])
  ok(await ev(`!curPage().blocks.some((b) => b.type === 'image')`), 'summary: images from the model are not loaded')

  // ---- 다시 요약은 바꿔 쓰고, 실행 취소 · 내보내기 ----
  await page.click('.meet-more'); await page.locator('.menu').getByText('다시 요약').click(); await page.waitForFunction(() => window.__ev('!!MEET.cur') || true); await idle()
  eq('summary again: replaces, does not pile up', await ev(`curPage().blocks.map((b) => [b.type, indentOf(b)])`), after)
  const md = await ev(`blocksToMarkdown(curPage().blocks)`)
  ok(/\*\*회의록/.test(md) && /> \\?\[00:00\\?\] 예산은/.test(md), 'markdown: transcript is exported', md.slice(0, 300))
  eq('normalize: idempotent', await ev(`(() => { const a = JSON.stringify(S.doc.pages), d = normalizeDoc(JSON.parse(JSON.stringify(S.doc))); return JSON.stringify(d.pages) === a })()`), true)
  eq('search: transcript is found', await ev(`blockPlain(curPage().blocks[0]).includes('삼천만')`), true)

  // ---- 실패하면 남기고, 다시 열어 이어서 ----
  sttReply = () => json({ error: { message: 'bad key' } }, 401)
  await page.click('.meet-start'); await page.waitForSelector('.meet-stop'); await page.waitForTimeout(700); await page.click('.meet-stop'); await idle()
  ok(/bad key/.test(await page.locator('.meet-note.warn').textContent()), 'error: shown in the block')
  ok((await recs()) === 1 && (await chunks()) > 0, 'error: the recording is kept')
  await page.click('.meet-lines > summary'); await page.screenshot({ path: H.tmp('meet.png') })
  if (process.env.MEET_SHOT) require('fs').copyFileSync(H.tmp('meet.png'), process.env.MEET_SHOT)
  const dl = page.waitForEvent('download'); await page.click('.meet-dl'); ok(/\.webm$/.test((await dl).suggestedFilename()), 'left: can be downloaded')
  const n0 = (await block()).lines.length
  sttReply = () => json({ text: '이어서 말한 내용' })
  await page.click('.meet-resume'); await idle()
  const b2 = await block()
  ok(b2.lines.length > n0 && b2.lines[b2.lines.length - 1].t >= b1.len - 1, 'retry: appended after the first recording', b2.lines)
  eq('retry: cleaned up', [await recs(), await chunks()], [0, 0])

  // ---- 녹음 중에 탭이 닫혀도 남는다 ----
  await ev('MEET_SEG.min = 100; MEET_SEG.max = 200; lsSet("t-doc", JSON.stringify(S.doc)); 0')
  await page.click('.meet-start'); await page.waitForSelector('.meet-stop'); await page.waitForTimeout(2600)
  const two = await start()
  await two.ev('S.doc = normalizeDoc(JSON.parse(lsGet("t-doc"))); S.pageId = S.doc.home; renderAll(); 0'); await two.page.waitForTimeout(400)
  eq('other tab: a recording in use is not offered', await two.page.locator('.meet-resume').count(), 0)
  await page.close(); errs = errs.concat(two.errs)
  await two.ev('MEET.scan = ""; renderAll(); 0'); await two.page.waitForSelector('.meet-resume')
  const s0 = stt.length
  await two.page.click('.meet-resume'); await two.page.waitForFunction(() => window.__ev('!MEET.cur'))
  ok(stt.length === s0 + 1 && stt[s0].magic === '1a45dfa3' && stt[s0].size > 1000, 'crash: the unfinished part is transcribed', stt[s0])
  page = two.page; ev = two.ev; errs = two.errs

  // ---- 파일 올리기: 긴 파일은 WAV로 나눈다 · Groq · 보관 ----
  await page.evaluate(() => localStorage.setItem('offidia:stt', JSON.stringify({ active: 'groq', groq: { key: 'gsk_x' }, lang: 'ko', keep: true })))
  await ev(`MEET_SEG.min = 3; MEET_SEG.max = 5; MEET_FILE.whole = 6; commit(() => { curPage().blocks = [newBlock('meeting')] }); 0`)
  sttReply = () => json({ text: 'x', segments: [{ start: 0, end: 1, text: ' 첫 문장.' }, { start: 1.2, end: 2, text: ' 둘째.' }, { start: 4, end: 4.5, text: ' 셋째.' }, { start: 4.6, end: 5, text: ' 감사합니다', no_speech_prob: 0.9, avg_logprob: -1.4 }] })
  const s1 = stt.length
  await ev(`(() => { const r = 8000, w = meetWav((i) => Math.sin(i / 5) * 0.3, r * 12, r); return meetFile(curPage().blocks[0].id, new File([w], '회의.wav', { type: 'audio/wav' })) })()`)
  const up = stt.slice(s1), b3 = await block()
  ok(up.length >= 3 && up.every((r) => r.magic === '52494646' && /groq/.test(r.url) && r.fmt === 'verbose_json' && r.lang === 'ko' && r.auth === 'Bearer gsk_x'), 'file: long audio is split into wav parts (Groq)', up)
  eq('segments: joined into paragraphs, made-up tail dropped', b3.lines.slice(0, 2).map((l) => [l.t, l.text]), [[0, '첫 문장. 둘째.'], [4, '셋째.']])
  ok(await ev(`curPage().blocks.some((b) => b.type === 'audio' && indentOf(b) === 1 && /^data:audio\\/wav;base64,/.test(assetData(b.src.slice(6))))`), 'keep: audio goes into the document when asked')

  // ---- 블록을 지우면 녹음을 멈춘다 ----
  await page.click('.meet-start'); await page.waitForSelector('.meet-stop'); await page.waitForTimeout(400)
  await ev(`commit(() => { curPage().blocks = [newBlock('p')] }); 0`); await page.waitForFunction(() => window.__ev('!MEET.cur'))
  eq('deleted block: microphone off, recording kept', await recs(), 1)

  // ---- 설정 창 ----
  await ev('openSttSettings(); 0'); await page.waitForSelector('.st-inner[data-page="stt"] .st-row[data-key="stt"]')
  eq('settings: opens the speech recognition page, not AI', await page.evaluate(() => document.querySelector('.st-item[aria-current="page"]').dataset.page), 'stt')
  ok((await page.locator('.st-row[data-key="stt-key"] input').inputValue()) === 'gsk_x', 'settings: saved values')
  await page.locator('.st-row[data-key="stt"] select').selectOption('local'); await page.fill('.st-row[data-key="stt-base"] input', 'localhost:9000')
  eq('settings: local server address is completed', (await page.evaluate(() => JSON.parse(localStorage.getItem('offidia:stt')))).local.base, 'http://localhost:9000/v1')
  if (process.env.MEET_SHOT) await page.screenshot({ path: process.env.MEET_SHOT.replace('.png', '-set.png') })
  await page.click('.st-row[data-key="stt-left"] button'); await page.waitForSelector('.meet-left > div')
  await page.locator('.meet-left .danger').click(); await page.locator('.modal-back').last().locator('.acts .danger').click()
  await page.waitForFunction(() => !document.querySelector('.meet-left > div')); eq('settings: leftover recording deleted', await recs(), 0)
  ok(!errs.length, 'no console errors', errs)
  await H.closeAll()
})()
