// ---- 음성 인식(STT) 설정과 요청 ----------------------------------------------------------------------
// 회의록 블록(block-meeting.js)이 음성을 글로 바꿀 곳. 라이브러리 없이 OpenAI 호환 API(…/audio/transcriptions)로 바로 보낸다.
// AI 프로바이더(ai-providers.js)와 따로 고른다: Anthropic처럼 음성 인식이 없는 곳으로 요약하는 사람도 쓸 수 있게.
// OpenAI 키는 AI 프로바이더에 넣은 것을 함께 쓴다. 설정은 이 브라우저의 localStorage에만 둔다(파일 · 내보내기에 들어가지 않는다).
// 저장 모양: { active, openai: { model }, groq: { key, model }, local: { base, key, model }, lang, keep }
const STT_KEY = 'offidia:stt'
const STT_PROVIDERS = {
  openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-transcribe' },
  groq: { name: 'Groq', base: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3-turbo', keyUrl: 'https://console.groq.com/keys', keyHint: 'gsk_…' },
  local: { name: tt('로컬 서버'), base: '', model: 'whisper-1', local: true },
}
const STT_IDS = Object.keys(STT_PROVIDERS)
const STT_LANGS = ['ko', 'en', 'ja', 'zh', 'es', 'fr', 'de', 'pt', 'ro', 'it', 'ru', 'vi', 'th', 'id', 'ar', 'he']
const STT_WAIT = { cloud: 180000, local: 1800000, retry: 2000 } // 요청 하나의 시간 제한 · 다시 보내기 전 쉬는 시간(ms)

function sttSettings() {
  const raw = lsGet(STT_KEY, null), v = isObj(raw) ? raw : {}, s = { active: STT_IDS.includes(v.active) ? v.active : '', lang: STT_LANGS.includes(v.lang) ? v.lang : '', keep: v.keep === true }
  for (const id of STT_IDS) { const x = isObj(v[id]) ? v[id] : {}; s[id] = { key: str(x.key).trim(), model: str(x.model).trim(), base: id === 'local' ? aiLocalBase(x.base) : '' } }
  s.openai.key = aiSettings().openai.key
  return s
}
function sttSave(s) {
  const out = { ...(s.active ? { active: s.active } : null), ...(s.lang ? { lang: s.lang } : null), ...(s.keep ? { keep: true } : null) }
  for (const id of STT_IDS) {
    const x = s[id], o = { ...(x.key && id !== 'openai' ? { key: x.key } : null), ...(x.model ? { model: x.model } : null), ...(x.base ? { base: x.base } : null) }
    if (Object.keys(o).length) out[id] = o
  }
  lsSet(STT_KEY, Object.keys(out).length ? out : null)
}
const sttReady = (id, s) => !!(id === 'local' ? s.local.base : s[id].key)
/** 고른 곳(고르지 않았으면 채워 둔 첫 곳, 그것도 없으면 OpenAI) */
const sttActive = (s) => s.active || STT_IDS.find((id) => sttReady(id, s)) || 'openai'
/** 지금 쓸 곳 { id, name, base, key, model, lang, local } | null(채우지 않음) */
function sttProvider() {
  const s = sttSettings(), id = sttActive(s), P = STT_PROVIDERS[id]
  if (!sttReady(id, s)) return null
  return { id, name: P.name, base: P.local ? s.local.base : P.base, key: s[id].key, model: s[id].model || P.model, lang: s.lang, local: !!P.local }
}
const sttNetText = (e, p) => (p.local && !(e && e.name === 'AbortError') ? aiLocalBlocked(p.base) || tt('연결하지 못했습니다. 서버와 CORS 설정을 확인하세요') : aiNetText(e))

/** 음성 하나 → [{ t: 초(이 음성 안에서), text }]. 실패하면 사람이 읽을 메시지를 담은 Error({ status }), 멈추면 AbortError */
async function sttSend(p, blob, name, signal) {
  // gpt-transcribe는 시각을 주지 않고(json만) 언어를 languages[]로 받는다. Whisper 계열은 verbose_json으로 구간의 시각까지 받는다
  let verbose = !/^gpt-/i.test(p.model)
  const wait = (ms) => new Promise((res) => { const t = setTimeout(done, ms); function done() { clearTimeout(t); signal.removeEventListener('abort', done); res() } signal.addEventListener('abort', done) })
  for (let tries = 0; ; tries++) {
    signal.throwIfAborted()
    const f = new FormData()
    f.append('file', blob, name)
    f.append('model', p.model)
    f.append('response_format', verbose ? 'verbose_json' : 'json')
    if (p.lang) f.append(/^gpt-transcribe/i.test(p.model) ? 'languages[]' : 'language', p.lang)
    const ctl = new AbortController(), stop = () => ctl.abort(), timer = setTimeout(stop, p.local ? STT_WAIT.local : STT_WAIT.cloud)
    signal.addEventListener('abort', stop)
    let r = null, data = null, err = null
    try {
      r = await fetch(p.base + '/audio/transcriptions', { method: 'POST', headers: p.key ? { Authorization: 'Bearer ' + p.key } : {}, body: f, signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
      const body = await r.text()
      try { data = JSON.parse(body) } catch { /* 본문이 JSON이 아님 */ }
    } catch (e) { err = e; r = null } finally { clearTimeout(timer); signal.removeEventListener('abort', stop) }
    signal.throwIfAborted()
    if (r && r.ok) {
      if (!isObj(data) || (typeof data.text !== 'string' && !Array.isArray(data.segments))) throw aiFail(tt('응답을 읽지 못했습니다'))
      return sttLines(data)
    }
    if (r && r.status === 400 && verbose && /response_format|verbose_json/i.test(aiErrorMsg(data))) { verbose = false; continue }
    if (tries < 2 && (!r || r.status === 429 || r.status >= 500) && navigator.onLine !== false) { await wait(STT_WAIT.retry * (tries * 2 + 1)); continue }
    throw r ? aiFail(aiErrorText({ status: r.status, data }), r.status) : aiFail(sttNetText(err, p))
  }
}
/** 응답 → 줄들. 구간이 있으면 가까운 것끼리 한 문단(30초 · 200자쯤)으로 묶는다. 말이 없는 곳에서 지어낸 구간은 뺀다 */
function sttLines(data) {
  const segs = (Array.isArray(data.segments) ? data.segments : []).filter((x) => isObj(x) && typeof x.text === 'string' && x.text.trim())
  if (!segs.length) { const text = str(data.text).trim(); return text && !Array.isArray(data.segments) ? [{ t: 0, text }] : text ? [{ t: 0, text }] : [] }
  const out = []
  let end = 0
  for (const x of segs) {
    if (Number(x.no_speech_prob) > 0.6 && Number(x.avg_logprob) < -1) continue
    const t = Math.max(0, Number(x.start) || 0), text = x.text.trim(), last = out[out.length - 1]
    if (last && t - end < 1.5 && t - last.t < 30 && last.text.length < 200) last.text += ' ' + text
    else out.push({ t, text })
    end = Math.max(t, Number(x.end) || 0)
  }
  return out
}
/** 설정 창의 연결 확인: 모델 목록을 불러 본다. 목록이 없는 로컬 서버(404)는 닿은 것으로 본다 */
async function sttVerify(p) {
  try {
    const r = await aiFetchJson(p.base + '/models', { headers: p.key ? { Authorization: 'Bearer ' + p.key } : {} })
    return r.ok || (p.local && (r.status === 404 || r.status === 405)) ? { ok: true, msg: tt('연결되었습니다') } : { ok: false, msg: aiErrorText(r) }
  } catch (e) { return { ok: false, msg: sttNetText(e, p) } }
}

// ---- 설정 창 › 음성 인식 ----
const sttLangName = (c) => { try { return new Intl.DisplayNames([UI_LOCALE], { type: 'language' }).of(c) || c } catch { return c } }
function openSttSettings() {
  const w = openSettings('stt')
  const row = document.querySelector('.st-row[data-key="stt"]')
  if (row) { row.scrollIntoView({ block: 'start' }); const f = row.querySelector('select'); if (f) f.focus({ preventScroll: true }) }
  return w
}
function sttSection(repaint) {
  const s = sttSettings(), id = sttActive(s), P = STT_PROVIDERS[id]
  const state = h('span', { class: 'ai-msg stt-msg', role: 'status' })
  const put = (fn) => { const n = sttSettings(); fn(n); sttSave(n); state.textContent = '' }
  const field = (k, type, label, ph, cls) => {
    const inp = h('input', { type, class: cls, value: s[id][k], placeholder: ph, autocomplete: 'off', spellcheck: 'false', 'aria-label': label, 'data-lpignore': 'true', 'data-1p-ignore': 'true' })
    inp.addEventListener('input', () => put((n) => { n[id][k] = k === 'base' ? aiLocalBase(inp.value) : inp.value.trim() }))
    return inp
  }
  const check = stBtn(tt('연결 확인'), async () => {
    const p = sttProvider()
    if (!p) { state.textContent = id === 'local' ? tt('서버 주소를 넣으세요') : tt('키를 넣지 않음'); return }
    check.disabled = true; state.textContent = tt('확인하는 중…')
    const r = await sttVerify(p)
    check.disabled = false; state.textContent = r.msg; state.className = 'ai-msg stt-msg ' + (r.ok ? 'ok' : 'err')
  })
  check.classList.add('stt-verify')
  const left = h('span', null, '')
  const manage = stBtn(tt('보기'), () => meetLeftDialog())
  void meetLeftAll().then((l) => { left.textContent = l.length ? tt('{n}개', { n: l.length }) : tt('없음'); manage.disabled = !l.length })
  const kw = 'stt speech transcribe whisper meeting 회의 녹음' // i18n-ignore
  return { name: tt('회의 녹음 · 음성 인식'), cls: 'stt-sec', rows: [
    { key: 'stt', name: tt('음성 인식'), desc: h('span', null, id === 'openai' ? tt('AI 프로바이더에 넣은 OpenAI 키를 함께 씁니다.') + ' ' : null, state), kw,
      ctl: [stSelect(id, STT_IDS.map((x) => [x, STT_PROVIDERS[x].name]), (v) => { put((n) => { n.active = v }); repaint() }, { label: tt('음성 인식') }), check] },
    id === 'local' && { key: 'stt-base', name: tt('서버 주소'), desc: tt('OpenAI 호환 /audio/transcriptions 를 받는 서버(whisper.cpp · faster-whisper 등)'), kw, ctl: field('base', 'text', tt('서버 주소'), 'http://localhost:8000/v1', 'ai-base') },
    id !== 'openai' && { key: 'stt-key', name: id === 'local' ? tt('API 키 (선택)') : tt('API 키'), kw,
      desc: P.keyUrl ? h('a', { href: P.keyUrl, target: '_blank', rel: 'noopener noreferrer', class: 'ai-link' }, tt('키 발급')) : null, ctl: field('key', 'password', tt('API 키'), P.keyHint || '', 'ai-key') },
    { key: 'stt-model', name: tt('모델', null, 'stt'), kw, ctl: field('model', 'text', tt('모델', null, 'stt'), P.model, 'ai-model') },
    { key: 'stt-lang', name: tt('말하는 언어'), kw, ctl: stSelect(s.lang, [['', tt('자동 감지')], ...STT_LANGS.map((c) => [c, sttLangName(c)])], (v) => put((n) => { n.lang = v }), { label: tt('말하는 언어') }) },
    { key: 'stt-keep', name: tt('녹음한 음성을 문서에 보관'), desc: tt('끄면 글로 바꾼 뒤 지웁니다. 켜면 한 시간에 약 20 MB씩 문서가 커집니다.'), kw, ctl: stSwitch(s.keep, (on) => put((n) => { n.keep = on }), { label: tt('녹음한 음성을 문서에 보관') }) },
    { key: 'stt-left', name: tt('글로 바꾸지 못한 녹음'), desc: left, kw, ctl: manage },
  ].filter(Boolean) }
}
