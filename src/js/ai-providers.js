// ---- AI 프로바이더: OpenAI · OpenRouter · Anthropic(Claude) API 키, 로컬 모델(Ollama · LM Studio), OpenCode 서버, 직접 추가한 OpenAI 호환 서비스 -------------------
// AI 기능이 부를 프로바이더, API 키, 기본 모델을 정한다(설정 창 › AI).
// 키는 비밀이라 문서(이 HTML 파일의 #offidia-doc)에는 넣지 않고 이 브라우저의 localStorage에만 둔다.
// 그래서 파일을 저장 · 내보내기 · 사본 다운로드 · 공유해도 키는 따라가지 않는다(테마 설정과 같은 자리).
// 저장 모양: { active: 'openai'|'openrouter'|'anthropic'|'local'|'opencode'|'custom-…', openai: { key, model }, openrouter: { key, model }, anthropic: { key, model }, local: { base, key, model }, opencode: { base, key, model } } (빈 값은 빼고 적는다)
// Anthropic은 자체 Messages API(…/messages, 키는 x-api-key 머리글)를 쓰고, 나머지는 OpenAI 호환 API(…/chat/completions, …/models)여서 주소(base)만 다르다. 로컬 모델은 이 컴퓨터에서 도는 서버
// (Ollama · LM Studio · llama.cpp · vLLM …)라 주소를 사용자가 정하고 키는 있을 때만 보낸다. 글이 이 컴퓨터 밖으로 나가지 않는다.
// OpenCode는 `opencode serve`의 주소와 암호(key)를 넣는다. API가 달라 ai-opencode.js가 부르고, 설정 칸은 로컬 모델과 같은 길을 쓴다(local: true).
// OpenAI 호환 API를 쓰는 다른 서비스는 여기에 이름을 더하지 않는다: 사용자가 설정에서 이름 · 주소 · 키를 넣어 직접 추가한다(여러 개, id는 'custom-…').
// 서비스마다 다른 것은 이름으로 가르지 않고 응답의 모양으로 알아낸다. AI_PROVIDERS에 더하는 것은 API 형식이 다를 때뿐이다(CONTRIBUTING.md).
// 다른 기능은 aiProvider()로 지금 쓸 설정을, aiHeaders()로 요청 머리글을 얻는다.
const AI_KEY = 'offidia:ai-providers'
// 직접 추가한 프로바이더: [{ id: 'custom-…', name, base, key, model }] (빈 값은 빼고 적는다). AI_KEY에 넣지 않는 까닭:
// 같은 저장소를 쓰는 예전 버전의 offidia가 AI_KEY를 아는 이름만 남기고 다시 적어 지워 버린다
const AI_CUSTOM_KEY = 'offidia:ai-custom'
const AI_PROVIDERS = {
  openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys', keyHint: 'sk-…' },
  openrouter: { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/settings/keys', keyHint: 'sk-or-…' },
  anthropic: { name: 'Anthropic', base: 'https://api.anthropic.com/v1', keyUrl: 'https://platform.claude.com/settings/keys', keyHint: 'sk-ant-…' },
  local: { name: tt('로컬 모델'), base: '', local: true, keyHint: '', path: '/v1', presets: [{ name: 'Ollama', base: 'http://localhost:11434/v1' }, { name: 'LM Studio', base: 'http://localhost:1234/v1' }] },
  opencode: { name: 'OpenCode', base: '', local: true, keyHint: 'OPENCODE_PASSWORD', path: '', presets: [{ name: 'opencode serve', base: 'http://localhost:4096' }] },
}
const AI_IDS = Object.keys(AI_PROVIDERS) // 기본으로 든 것만. 직접 추가한 것까지는 aiIds()
const AI_ANTHROPIC_VERSION = '2026-10-21' // anthropic-version 머리글
const AI_TIMEOUT = 15000
const AI_LOCAL_TIMEOUT = 180000 // 로컬 서버는 첫 요청 때 모델을 메모리에 올리느라 오래 걸린다
// path: 주소에 경로가 없을 때 붙일 것, presets: 주소 바로 넣기(기본 포트)
const aiIsLocal = (id) => !!(AI_PROVIDERS[id] && AI_PROVIDERS[id].local)
/** 직접 추가한 프로바이더인가 */
const aiIsCustom = (id) => /^custom-/.test(str(id))
/** 주소를 사용자가 정하는 곳(로컬 · 직접 추가) */
const aiHasBase = (id) => aiIsLocal(id) || aiIsCustom(id)
/** 쓸 수 있게 채웠나: 주소를 정하는 곳은 주소(키는 없어도 되는 서버가 있다), 나머지는 키 */
const aiReady = (id, v) => !!(v && (aiHasBase(id) ? v.base : AI_PROVIDERS[id] && v.key))
const aiHost = (base) => { try { return new URL(base).host } catch { return '' } }
/** 프로바이더의 정의 { name, base, … } | null(모르는 id). 직접 추가한 것은 저장된 값으로 만들고, 이름이 비면 주소의 호스트를 쓴다 */
function aiInfo(id) {
  if (AI_PROVIDERS[id]) return AI_PROVIDERS[id]
  if (!aiIsCustom(id)) return null
  const v = aiCustoms().find((x) => x.id === id) || { name: '', base: '' }
  return { name: v.name || aiHost(v.base) || tt('새 프로바이더'), base: v.base, custom: true, keyHint: '' }
}

/** 서버 주소를 고른다: http(s)만, 끝의 / 는 빼고, 경로가 없으면 그 프로바이더의 것(로컬 모델 · 직접 추가는 /v1)을 붙인다. 못 쓰면 ''.
 *  직접 추가하는 곳은 문서에서 복사한 전체 주소(…/chat/completions · …/models)도 받고, http(s)://를 빼면 이 컴퓨터 · IP가 아닌 한 https로 본다 */
function aiLocalBase(v, id = 'local') {
  let s = str(v).trim()
  if (!s) return ''
  const custom = aiIsCustom(id)
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = (custom && !/^(localhost|[\d.]+|\[[^\]]*\])(:|\/|$)/i.test(s) ? 'https://' : 'http://') + s
  let u
  try { u = new URL(s) } catch { return '' }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return ''
  let path = u.pathname.replace(/\/+$/, '')
  if (custom) path = path.replace(/\/(chat\/completions|models)$/i, '').replace(/\/+$/, '')
  return u.origin + (path || (custom ? '/v1' : AI_PROVIDERS[id].path))
}
/** https 페이지는 http 주소를 막는다(localhost는 예외) → 까닭 | '' */
function aiLocalBlocked(base) {
  if (location.protocol !== 'https:' || !/^http:/i.test(base)) return ''
  let host = ''
  try { host = new URL(base).hostname } catch { return '' }
  return /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/i.test(host) ? '' : tt('https 페이지에서는 localhost가 아닌 http 주소에 연결할 수 없습니다')
}

/** 직접 추가한 프로바이더 목록(모양을 맞춰서) */
function aiCustoms() {
  const raw = lsGet(AI_CUSTOM_KEY, null), seen = new Set()
  return (Array.isArray(raw) ? raw : []).filter((v) => isObj(v) && aiIsCustom(v.id) && !seen.has(v.id) && seen.add(v.id))
    .map((v) => ({ id: v.id, name: str(v.name).trim(), base: aiLocalBase(v.base, v.id), key: str(v.key).trim(), model: str(v.model).trim() }))
}
/** 모든 프로바이더의 id: 기본으로 든 것 다음에 직접 추가한 것 */
const aiIds = () => [...AI_IDS, ...aiCustoms().map((v) => v.id)]
/** 잠깐 기본으로 들었던 TrustedRouter(2026-12-28의 데모)에 넣은 키를 직접 추가한 프로바이더로 한 번 옮긴다 */
function aiMigrateTrusted(raw) {
  const v = raw.trustedrouter, id = 'custom-trustedrouter', key = isObj(v) ? str(v.key).trim() : '', list = aiCustoms()
  if (key && !list.some((x) => x.id === id)) {
    if (!lsSet(AI_CUSTOM_KEY, [...list, { id, name: 'TrustedRouter', base: 'https://api.trustedrouter.com/v1', key, model: str(v.model).trim() || 'trustedrouter/auto' }])) return raw // 옮기지 못했으면 그대로 둔다
  }
  const { trustedrouter: _, ...next } = raw
  if (next.active === 'trustedrouter') { if (key) next.active = id; else delete next.active }
  lsSet(AI_KEY, Object.keys(next).length ? next : null)
  return next
}
/** 저장된 설정(모양을 맞춰서) { active, 프로바이더 id: { key, model, base? }, 'custom-…': { name, base, key, model } }. 값은 늘 문자열 */
function aiSettings() {
  let raw = lsGet(AI_KEY, null)
  if (isObj(raw) && 'trustedrouter' in raw) raw = aiMigrateTrusted(raw)
  const s = { active: '' }
  for (const id of AI_IDS) {
    const v = isObj(raw) && isObj(raw[id]) ? raw[id] : {}
    s[id] = { key: str(v.key).trim(), model: str(v.model).trim(), ...(aiIsLocal(id) ? { base: aiLocalBase(v.base, id) } : null) }
  }
  for (const { id, ...v } of aiCustoms()) s[id] = v
  if (isObj(raw) && typeof raw.active === 'string' && raw.active !== 'active' && Object.hasOwn(s, raw.active)) s.active = raw.active
  return s
}
function aiSaveSettings(s) {
  const out = {}
  for (const id of AI_IDS) {
    const v = s[id] || {}, key = str(v.key).trim(), model = str(v.model).trim(), base = aiIsLocal(id) ? aiLocalBase(v.base, id) : ''
    if (key || model || base) out[id] = { ...(base ? { base } : null), ...(key ? { key } : null), ...(model ? { model } : null) }
  }
  const customs = Object.keys(s).filter(aiIsCustom).map((id) => {
    const v = s[id], c = { name: str(v.name).trim(), base: aiLocalBase(v.base, id), key: str(v.key).trim(), model: str(v.model).trim() }
    return { id, ...Object.fromEntries(Object.entries(c).filter(([, x]) => x)) }
  }).filter((v) => Object.keys(v).length > 1) // 아무것도 넣지 않은 칸은 적지 않는다
  lsSet(AI_CUSTOM_KEY, customs.length ? customs : null)
  if ((AI_IDS.includes(s.active) && (Object.keys(out).length || customs.length)) || customs.some((v) => v.id === s.active)) out.active = s.active
  lsSet(AI_KEY, Object.keys(out).length ? out : null)
}
/** 지금 쓸 프로바이더 { id, name, base, key, model } — 고른 곳을 쓸 수 없으면(키 · 주소 없음) 쓸 수 있는 다른 곳,
 *  아무 데도 없으면 null. id를 주면 그곳만 본다. */
function aiProvider(id) {
  const s = aiSettings()
  const pick = id ? [id] : [s.active, ...Object.keys(s).filter((k) => k !== 'active')].filter(Boolean)
  for (const k of pick) {
    if (!aiReady(k, s[k])) continue
    const p = aiInfo(k)
    return { id: k, name: p.name, base: aiHasBase(k) ? s[k].base : p.base, key: s[k].key, model: s[k].model }
  }
  return null
}
/** 프로바이더 요청 머리글(키가 없으면 Authorization은 뺀다 — 로컬 서버). Anthropic은 x-api-key와 버전 머리글을 쓰고,
 *  브라우저에서 바로 부르려면 anthropic-dangerous-direct-browser-access를 붙여야 CORS를 열어 준다(키는 사용자 자신의 것) */
function aiHeaders(p, json = true) {
  if (p.id === 'opencode') return { ...(p.key ? { Authorization: 'Basic ' + btoa(String.fromCharCode(...new TextEncoder().encode('opencode:' + p.key))) } : null), ...(json ? { 'Content-Type': 'application/json' } : null) }
  if (p.id === 'anthropic') return { ...(p.key ? { 'x-api-key': p.key } : null), 'anthropic-version': AI_ANTHROPIC_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true', ...(json ? { 'Content-Type': 'application/json' } : null) }
  return { ...(p.key ? { Authorization: 'Bearer ' + p.key } : null), ...(json ? { 'Content-Type': 'application/json' } : null) }
}
/** 키 끝 네 자리만 보인다 */
const aiMask = (key) => (key ? '…' + key.slice(-4) : '')
/** ⋯ 메뉴의 한 줄 상태 */
function aiStatusHint() {
  const p = aiProvider()
  return p ? tt('{name} 사용 중', { name: p.name }) + (p.model ? ' · ' + p.model : '') : tt('키를 넣지 않음')
}
/** 키 모양이 다른 곳의 것처럼 보이면 알려 줄 글(확인만 돕는다. 저장은 막지 않는다) */
function aiKeyWarn(id, key) {
  if (!key) return ''
  if (/\s/.test(key)) return tt('키 가운데에 빈칸이 있습니다')
  if (aiHasBase(id)) return ''
  const from = key.startsWith('sk-or-') ? 'openrouter' : key.startsWith('sk-ant-') ? 'anthropic' : key.startsWith('sk-') ? 'openai' : ''
  if (from && from !== id) return tt('{name} 키처럼 보입니다', { name: AI_PROVIDERS[from].name })
  return ''
}

/** 시간 제한이 있는 fetch. 응답 JSON(읽지 못하면 null)과 상태를 돌려준다 */
async function aiFetchJson(url, opt = {}) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = ctl && setTimeout(() => ctl.abort(), AI_TIMEOUT)
  try {
    const r = await fetch(url, { ...opt, signal: ctl ? ctl.signal : undefined, credentials: 'omit', referrerPolicy: 'no-referrer' })
    let data = null
    try { data = await r.json() } catch { /* 본문이 JSON이 아님 */ }
    return { status: r.status, ok: r.ok, data }
  } finally { clearTimeout(timer) }
}
/** 오류 응답의 사람이 읽을 메시지. OpenRouter는 원래 프로바이더의 말을 error.metadata.raw에 담는다(앞부분만 붙인다) */
function aiErrorMsg(data) {
  const e = data && isObj(data.error) ? data.error : null
  if (!e) return ''
  let m = str(e.message)
  const md = isObj(e.metadata) ? e.metadata : {}
  let raw = typeof md.raw === 'string' ? md.raw : md.raw != null ? JSON.stringify(md.raw) : ''
  try { const j = JSON.parse(raw); const x = j && (isObj(j.error) ? j.error.message : j.message); if (typeof x === 'string' && x) raw = x } catch { /* 글 그대로 */ }
  raw = raw.replace(/\s+/g, ' ').trim()
  if (raw && !m.includes(raw)) m += (m ? ' — ' : '') + (md.provider_name ? str(md.provider_name) + ': ' : '') + (raw.length > 400 ? raw.slice(0, 400) + '…' : raw)
  return m
}
function aiErrorText(res) {
  const m = aiErrorMsg(res.data)
  if (res.status === 401 || res.status === 403) return tt('키가 맞지 않거나 권한이 없습니다') + (m ? ` (${m})` : '')
  if (res.status === 429) return tt('요청이 너무 많거나 한도를 넘었습니다') + (m ? ` (${m})` : '')
  return `HTTP ${res.status}` + (m ? ` · ${m}` : '')
}
/** 로컬 서버에 닿지 못했을 때. 서버가 꺼졌거나, 이 페이지의 출처를 CORS로 허용하지 않았다(브라우저는 둘을 가려 주지 않는다).
 *  Ollama는 파일로 연 페이지(출처 null)를 OLLAMA_ORIGINS=* 로만 받는다 */
function aiLocalNetText(id = 'local') {
  const head = tt('연결하지 못했습니다. 서버와 CORS 설정을 확인하세요')
  if (id === 'opencode') return head + ` (opencode serve --cors ${location.protocol === 'file:' ? 'null' : location.origin})`
  const origin = location.protocol === 'file:' || location.origin === 'null' ? '*' : location.origin
  return head + ` (Ollama: OLLAMA_ORIGINS=${origin} · LM Studio: Enable CORS)`
}
/** local: 로컬 서버면 그 프로바이더 id(또는 true), 직접 추가한 곳이면 그 id */
const aiNetText = (e, local = false) => (e && e.name === 'AbortError' ? tt('응답이 없습니다(시간 초과)')
  : aiIsCustom(local) && navigator.onLine !== false ? tt('연결하지 못했습니다. 주소가 맞는지, 그 서비스가 브라우저에서 부르는 것(CORS)을 허용하는지 확인하세요')
  : local && !aiIsCustom(local) ? aiLocalNetText(local === true ? 'local' : local)
  : navigator.onLine === false ? tt('오프라인입니다') : tt('연결하지 못했습니다(네트워크 · 방화벽 · 확장 프로그램을 확인하세요)'))
/** 로컬 모델의 문맥이 모자라다는 안내. msg가 서버의 "문맥을 넘었다" 오류(LM Studio · llama.cpp · vLLM)가 아니면 ''.
 *  ctx를 주면(Ollama가 조용히 잘라 낸 것을 알아냈을 때) 그 길이로 만든다 */
function aiCtxText(msg, ctx = 0) {
  const m = str(msg)
  if (!ctx) {
    if (!/exceeds? (the )?(available )?context|exceed_context|maximum context length|context (size|length|window)[^.]{0,60}(exceed|too (long|small)|not enough|overflow)|n_ctx/i.test(m)) return ''
    const n = m.match(/n_ctx\\?"?\s*[:=]\s*(\d+)/) || m.match(/context (?:size|length|window)\D{0,20}(\d+)/i) || m.match(/maximum context length is (\d+)/i)
    ctx = n ? +n[1] : 0
  }
  return (ctx ? tt('문맥 길이({n} 토큰)가 모자랍니다', { n: ctx }) : tt('문맥 길이가 모자랍니다')) + '. ' + tt('서버 설정에서 32k 이상으로 늘리세요')
}
/** Ollama는 문맥을 넘으면 오류 없이 앞부분(지시 · 도구 정의)을 잘라 내고 답한다. 받은 프롬프트 토큰 수가
 *  불러 둔 모델의 문맥 길이(/api/ps)에 닿았으면 잘린 것 → 그 길이 | 0(아니거나 모름) */
async function aiLocalCut(p, model, promptTokens) {
  const root = p.base.replace(/\/v1$/, '')
  if (!(promptTokens > 0) || root === p.base) return 0
  try {
    const res = await aiFetchJson(root + '/api/ps', { headers: aiHeaders(p, false) })
    const list = res.ok && res.data && Array.isArray(res.data.models) ? res.data.models.filter(isObj) : []
    const want = model.includes(':') ? model : model + ':latest'
    const m = list.find((x) => x.name === model || x.model === model || x.name === want || x.model === want)
    const ctx = m ? Number(m.context_length) : 0
    return ctx > 0 && promptTokens >= ctx ? ctx : 0
  } catch { return 0 }
}
/** 키(로컬은 주소)를 실제로 써 본다 → { ok, msg }. 받은 모델 목록은 aiModelCache에 둔다(모델 칸의 고르기 목록 · 도구 지원 표시).
 *  키는 그 프로바이더 주소로만 보낸다 */
async function aiVerify(id, key, base = '') {
  const p = aiInfo(id), local = aiIsLocal(id), custom = aiIsCustom(id)
  key = str(key).trim()
  if (!p) return { ok: false, msg: tt('모르는 프로바이더입니다') }
  if (local || custom) {
    base = aiLocalBase(base, id)
    if (!base) return { ok: false, msg: tt('서버 주소를 넣으세요') }
    if (aiLocalBlocked(base)) return { ok: false, msg: aiLocalBlocked(base) }
  } else {
    if (!key) return { ok: false, msg: tt('키를 넣으세요') }
    if (navigator.onLine === false) return { ok: false, msg: tt('오프라인입니다') }
  }
  const tools = (list) => list.filter((m) => aiToolSupport(id, m).tools === 'yes').length
  const counts = (list) => tt('모델 {n}개', { n: list.length }) + (list.length ? ` (${tt('도구를 쓰는 모델 {n}개', { n: tools(list) })})` : '')
  try {
    if (local) {
      const res = await aiFetchModels(id, key, base)
      if (!res.ok) return { ok: false, msg: id === 'opencode' ? aiOcErrorText(res) : aiErrorText(res) }
      return { ok: true, msg: tt('연결됨') + ' · ' + (res.ids.length ? counts(res.ids) : tt('서버에 모델이 없습니다')) }
    }
    if (custom) {
      const res = await aiFetchModels(id, key, base)
      if (res.status === 404 || res.status === 405 || (res.ok && !res.ids.length)) return { ok: false, msg: tt('모델 목록을 받지 못했습니다. 주소를 확인하세요. 목록을 주지 않는 서비스면 모델 이름을 직접 넣고 “직접 확인”을 누르세요') }
      if (!res.ok) return { ok: false, msg: aiErrorText(res) }
      // 목록을 키 없이 여는 서비스가 많아, 목록을 받은 것만으로 키가 맞다고 하지 않는다
      return { ok: true, msg: tt('모델 목록을 받았습니다') + ' · ' + counts(res.ids) + (key ? '. ' + tt('키가 맞는지는 모델을 고른 뒤 “직접 확인”으로 알 수 있습니다') : '') }
    }
    if (id === 'openai' || id === 'anthropic') {
      const res = await aiFetchModels(id, key)
      if (!res.ok) return { ok: false, msg: aiErrorText(res) }
      return { ok: true, msg: tt('연결됨') + ' · ' + counts(res.ids) }
    }
    // OpenRouter: /key 가 키를 확인한다(/models 는 키 없이도 열린다)
    const res = await aiFetchJson(p.base + '/key', { headers: aiHeaders({ id, key }, false) })
    if (!res.ok) return { ok: false, msg: aiErrorText(res) }
    const d = res.data && isObj(res.data.data) ? res.data.data : {}
    const usd = (v) => '$' + (Math.round(v * 100) / 100).toLocaleString(UI_LOCALE)
    const left = typeof d.limit_remaining === 'number' ? ' · ' + tt('남은 한도 {amount}', { amount: usd(d.limit_remaining) })
      : typeof d.usage === 'number' ? ' · ' + tt('사용 {amount}', { amount: usd(d.usage) }) : ''
    let ids = []
    try { const list = await aiFetchModels(id); if (list.ok) ids = list.ids } catch { /* 목록은 없어도 된다 */ }
    return { ok: true, msg: tt('연결됨') + (d.is_free_tier ? ' · ' + tt('무료 등급') : '') + left + (ids.length ? ' · ' + counts(ids) : '') }
  } catch (e) {
    return { ok: false, msg: aiNetText(e, (local || custom) && id) }
  }
}

// ---- 모델이 도구(함수 호출)를 쓰는지 ----
// AI 채팅은 도구로 페이지를 읽고 바꾸므로, 도구를 못 쓰는 모델은 질문에 답만 한다. 모델을 고를 때 이것을 보인다.
// 아는 길은 차례로:
//  1. 써 본 결과: 채팅에서 tools를 받아 주었는지 · 거절했는지, 설정의 "직접 확인"(도구를 붙인 짧은 요청 한 번) — 이 브라우저에 기억한다
//  2. OpenRouter · 직접 추가한 서비스의 모델 목록에 적힌 supported_parameters('tools'), 로컬 서버가 알려 주는 능력(Ollama /api/show · LM Studio /api/v0/models)
//  3. OpenAI 목록에는 능력이 없어 모델 이름으로 짐작한다(확실한 것만. 나머지는 모름 → 직접 확인)
// 받은 모델 목록(비밀 아님): { openai: { at, ids }, openrouter: { at, ids, notools, noimage }, local · custom-…: { at, base, ids, tools, notools, nochat, vision, noimage }, opencode: { 로컬과 같음, def: 서버의 기본 모델 } }
// (로컬은 그 주소의 목록일 때만 쓴다. tools · notools · nochat, vision · noimage에 없는 모델은 모름)
const AI_MODELS_KEY = 'offidia:ai-models'
const AI_TOOLS_KEY = 'offidia:ai-tool-support' // { 'openai:gpt-x': 1 도구 씀 | 0 못 씀 | -1 채팅 모델이 아님 } 써 보고 안 것
const AI_MODELS_TTL = 7 * 864e5 // 목록이 이보다 오래되었으면 설정을 열 때 다시 받는다
// 도구를 못 쓰는 모델이 돌려주는 오류. "도구를 지원하지 않는다"고 분명히 말할 때만 본다: 도구 정의(스키마)가 틀렸다거나
// 이전 도구 호출의 생각 서명이 빠졌다는 오류도 'tools'라는 말을 담고 있어, 넓게 잡으면 그런 오류를 "도구를 못 쓰는 모델"로 잘못 읽는다
const AI_NOTOOLS_RE = /no endpoints found that support tool|\b(tools?|tool[ _-]?(use|calls?|calling|choice)|function[ _-]?call\w*)['"]?\s+(is |are )?(not supported|unsupported)|\b(does not|doesn't|do not|cannot|can't) (support|use) (the )?['"]?(tools?|tool[ _-]?(use|calls?|calling)|function[ _-]?call\w*)|unsupported parameter:?\s*['"]?tools\b/i
const AI_NOCHAT_RE = /not a chat model|v1\/responses|only supported in|not supported in the v1\/chat|does not support (chat|generate|completions?)\b/i // 채팅(chat/completions)에 못 쓰는 모델
const AI_NO_RESPONSES_RE = /responses api|not supported (with|by|in|for) (the )?(v1\/)?responses|(use|only supported in|supported only in) (the )?(v1\/)?chat[ /]completions/i // Responses API를 받지 않는 OpenAI 모델
const AI_TOOLS_UI = {
  yes: { icon: 'check', short: tt('도구 사용'), text: tt('도구를 씁니다 · 페이지를 읽고 바꾸는 일을 맡길 수 있습니다') },
  no: { icon: 'ban', short: tt('도구 못 씀'), text: tt('도구를 못 씁니다 · 질문에 답만 하고 페이지를 읽거나 바꾸지 못합니다') },
  nochat: { icon: 'ban', short: tt('채팅 불가'), text: tt('채팅 모델이 아닙니다(음성 · 이미지 · 임베딩 등)') },
  '': { icon: 'triangle-alert', short: tt('도구 확인 안 됨'), text: tt('도구를 쓰는지 아직 모릅니다') },
}
const AI_TOOLS_FROM = { tried: tt('써 보고 확인함'), list: tt('프로바이더의 모델 정보'), name: tt('모델 이름으로 짐작') }

/** 받아 둔 모델 목록 { at, base, ids, tools, notools, nochat, vision, noimage, def } | null. 로컬은 base를 주면 그 주소의 목록만 */
function aiModelCache(id, base = '') {
  const all = lsGet(AI_MODELS_KEY, null), v = isObj(all) && isObj(all[id]) ? all[id] : null
  if (!v || !Array.isArray(v.ids)) return null
  if (base && aiHasBase(id) && v.base !== base) return null
  const strs = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x) : [])
  return { at: Number(v.at) || 0, base: str(v.base), ids: strs(v.ids), tools: strs(v.tools), notools: strs(v.notools), nochat: strs(v.nochat),
    vision: strs(v.vision), noimage: strs(v.noimage), def: str(v.def) }
}
/** 직접 추가한 서비스의 모델 목록에서 능력을 읽는다 → { tools, notools, nochat, vision, noimage }. 라우터들이 OpenRouter의 모양을 따른다:
 *  supported_parameters(받는 매개변수) · architecture.input_modalities · output_modalities. 적히지 않은 것은 모름으로 둔다(→ 직접 확인) */
function aiListCaps(list) {
  const out = { tools: [], notools: [], nochat: [], vision: [], noimage: [] }
  for (const m of list) {
    const a = isObj(m.architecture) ? m.architecture : {}
    if (Array.isArray(a.output_modalities) && !a.output_modalities.includes('text')) { out.nochat.push(m.id); continue } // 이미지 · 음성 · 임베딩 모델
    if (Array.isArray(m.supported_parameters)) out[m.supported_parameters.includes('tools') ? 'tools' : 'notools'].push(m.id)
    if (Array.isArray(a.input_modalities)) out[a.input_modalities.includes('image') ? 'vision' : 'noimage'].push(m.id)
  }
  return out
}
/** 모델 목록을 받아 둔다 → { ok, status, data, ids }. OpenAI는 키가 있어야 하고, OpenRouter 목록은 키 없이 받는다.
 *  로컬 · 직접 추가는 base(서버 주소)로, 키가 있을 때만 보낸다 */
async function aiFetchModels(id, key, base = '') {
  const p = aiInfo(id), local = aiIsLocal(id), custom = aiIsCustom(id), router = id === 'openrouter'
  if (local || custom) base = aiLocalBase(base, id)
  const oc = id === 'opencode' ? await aiOcModels({ id, key, base }) : null
  const res = oc || await aiFetchJson((local || custom ? base : p.base) + '/models' + (id === 'anthropic' ? '?limit=1000' : ''), !router ? { headers: aiHeaders({ id, key }, false) } : {})
  if (!res.ok) return { ...res, ids: [] }
  const data = res.data && Array.isArray(res.data.data) ? res.data.data : custom && Array.isArray(res.data) ? res.data : [] // 목록을 배열 그대로 주는 서비스도 있다
  const list = data.filter((m) => isObj(m) && typeof m.id === 'string' && m.id)
  const ids = oc ? oc.ids : list.map((m) => m.id).sort()
  // OpenRouter는 모델마다 받는 매개변수를 알려 준다(없으면 모른다고 보고 도구를 쓴다고 두지 않는다)
  const caps = oc ? oc.caps : custom ? aiListCaps(list) : router ? { notools: list.filter((m) => !Array.isArray(m.supported_parameters) || !m.supported_parameters.includes('tools')).map((m) => m.id).sort() }
    : local ? await aiLocalCaps(base, key, ids) : {}
  // 받는 입력의 종류(architecture.input_modalities)를 알려 주는 모델 중 이미지를 받지 않는 것(OpenRouter). 로컬은 aiLocalCaps가 서버에 물어, 직접 추가한 곳은 aiListCaps가 채운다
  if (!local && !custom) caps.noimage = list.filter((m) => isObj(m.architecture) && Array.isArray(m.architecture.input_modalities) && !m.architecture.input_modalities.includes('image')).map((m) => m.id).sort()
  const all = lsGet(AI_MODELS_KEY, null)
  const keep = Object.fromEntries(Object.entries(caps).filter(([, v]) => v.length))
  lsSet(AI_MODELS_KEY, { ...(isObj(all) ? all : null), [id]: { at: Date.now(), ...(local || custom ? { base } : null), ids, ...keep } })
  return { ...res, ids }
}
/** 로컬 서버가 알려 주는 모델 능력 → { tools, notools, nochat, vision, noimage }. Ollama는 모델마다 /api/show의 capabilities,
 *  LM Studio는 /api/v0/models 한 번(type · capabilities). 다른 서버이거나 알 수 없으면 빈 목록(모름 → 직접 확인) */
async function aiLocalCaps(base, key, ids) {
  const root = base.replace(/\/v1$/, ''), out = { tools: [], notools: [], nochat: [], vision: [], noimage: [] }
  if (root === base || !ids.length) return out
  const get = (path) => aiFetchJson(root + path, { headers: aiHeaders({ key }, false) }).catch(() => ({ ok: false, data: null }))
  const ver = await get('/api/version') // Ollama만 답한다
  if (ver.ok && ver.data && typeof ver.data.version === 'string') {
    const list = ids.slice(0, 60)
    const caps = await Promise.all(list.map((model) => aiFetchJson(root + '/api/show', { method: 'POST', headers: aiHeaders({ key }), body: JSON.stringify({ model }) })
      .then((r) => (r.ok && r.data && Array.isArray(r.data.capabilities) ? r.data.capabilities : null), () => null)))
    list.forEach((m, i) => {
      const c = caps[i]
      if (!c) return
      out[c.includes('tools') ? 'tools' : c.includes('completion') ? 'notools' : 'nochat'].push(m) // completion이 없으면 임베딩 모델
      if (c.includes('completion')) out[c.includes('vision') ? 'vision' : 'noimage'].push(m) // 이미지를 읽는 모델은 vision
    })
    return out
  }
  const lms = await get('/api/v0/models')
  for (const m of lms.ok && lms.data && Array.isArray(lms.data.data) ? lms.data.data : []) {
    if (!isObj(m) || typeof m.id !== 'string' || !ids.includes(m.id)) continue
    if (m.type === 'embeddings') out.nochat.push(m.id)
    else if (Array.isArray(m.capabilities) && m.capabilities.includes('tool_use')) out.tools.push(m.id)
    if (m.type === 'vlm') out.vision.push(m.id); else if (m.type === 'llm') out.noimage.push(m.id) // vlm: 이미지를 읽는 모델
  }
  return out
}
/** 로컬 서버에서 모델을 비워 두었을 때 쓸 것: 서버가 알려 준 기본 모델(OpenCode), 없으면 받아 둔 목록에서 도구를 쓰는 첫 모델, 없으면 채팅 모델 */
function aiLocalPick(base, id = 'local') {
  const c = aiModelCache(id, base)
  if (!c) return ''
  return c.def || c.tools[0] || c.ids.find((m) => !c.nochat.includes(m) && !/embed/i.test(m)) || ''
}
/** OpenAI 모델 이름으로 짐작 → 'yes' | 'no' | 'nochat' | ''(모름). 미세 조정 모델(ft:기반:…)은 기반 이름으로 본다 */
function aiGuessOpenAi(model) {
  const m = model.toLowerCase().replace(/^ft:/, '').split(':')[0]
  // deep-research는 웹 검색 도구를 붙여야만, computer-use는 컴퓨터 도구로만 부를 수 있다
  if (/embedding|whisper|tts|transcribe|dall-e|image|moderation|^davinci|^babbage|instruct|realtime|^sora|computer-use|deep-research/.test(m)) return 'nochat'
  if (/^(o1-mini|o1-preview|chatgpt-4o)/.test(m)) return 'no'
  if (/search|audio|chat-latest/.test(m)) return '' // 도구를 받는지 갈리는 갈래(-pro · codex는 Responses API로 부르므로 쓴다)
  return /^(gpt-\d|o\d)/.test(m) ? 'yes' : ''
}
/** 모델이 도구를 쓰는지 → { tools: 'yes'|'no'|'nochat'|'', from: 'tried'|'list'|'name'|'' } */
function aiToolSupport(id, model) {
  model = str(model).trim()
  if (!model || !(AI_PROVIDERS[id] || aiIsCustom(id))) return { tools: '', from: '' }
  const tried = lsGet(AI_TOOLS_KEY, null), v = isObj(tried) ? tried[id + ':' + model] : undefined
  if (v === 1 || v === 0 || v === -1) return { tools: v === 1 ? 'yes' : v === 0 ? 'no' : 'nochat', from: 'tried' }
  if (id === 'openrouter') {
    const c = aiModelCache(id)
    // '모델:free' · ':online' 같은 갈래가 목록에 없으면 바탕 모델로 본다
    if (c) for (const m of [model, model.replace(/:[^/]*$/, '')]) if (c.ids.includes(m)) return { tools: c.notools.includes(m) ? 'no' : 'yes', from: 'list' }
    return { tools: '', from: '' }
  }
  if (aiHasBase(id)) {
    const c = aiModelCache(id)
    // Ollama는 태그 없이 부르면 ':latest'. 직접 추가한 라우터의 '모델:free' 같은 갈래는 바탕 모델로 본다
    if (c) for (const m of [model, aiIsCustom(id) ? model.replace(/:[^/]*$/, '') : model + ':latest']) for (const k of ['tools', 'notools', 'nochat']) if (c[k].includes(m)) return { tools: k === 'tools' ? 'yes' : k === 'notools' ? 'no' : 'nochat', from: 'list' }
    return { tools: '', from: '' }
  }
  if (id === 'anthropic') return /^claude-/i.test(model) ? { tools: 'yes', from: 'name' } : { tools: '', from: '' } // Claude 모델은 모두 도구를 쓴다
  const g = aiGuessOpenAi(model)
  return { tools: g, from: g ? 'name' : '' }
}
/** 써 보고 안 것을 기억한다. tools: 'yes' | 'no' | 'nochat' */
function aiLearnTools(id, model, tools) {
  const k = id + ':' + str(model).trim(), v = tools === 'yes' ? 1 : tools === 'no' ? 0 : tools === 'nochat' ? -1 : null
  const all = lsGet(AI_TOOLS_KEY, null), next = isObj(all) ? { ...all } : {}
  if (v == null || next[k] === v) return
  next[k] = v
  const keys = Object.keys(next)
  if (keys.length > 200) for (const x of keys.slice(0, keys.length - 200)) delete next[x] // 오래된 것부터 덜어 낸다
  lsSet(AI_TOOLS_KEY, next)
}
// ---- 모델이 이미지를 읽는지 ----
// 첨부 · view_images가 쓴다. 못 읽는 줄 알면 이미지를 글 표시로 바꿔 보내고 view_images를 주지 않는다. 아는 길은 차례로:
//  써 본 결과(이미지를 받아 주었는지 · 오류로 거절했는지) → OpenRouter · 직접 추가한 서비스 목록의 input_modalities · 로컬 서버가 알려 주는 능력
//  (Ollama capabilities의 vision · LM Studio type vlm) → OpenAI 모델 이름(확실한 것만)
const AI_VISION_KEY = 'offidia:ai-vision' // { 'openai:gpt-x': 1 읽음 | 0 못 읽음 }
// 이미지를 못 읽는 모델이 돌려주는 오류(이미지를 보냈을 때만 본다). 그림 자체가 잘못되었다는 오류(형식 · 크기)는 넣지 않는다
const AI_NOIMAGE_RE = /no endpoints found that support image|image_url is only supported by certain models|invalid value:?\s*['"]?input_image|image inputs? (is |are )?not supported|\b(does not|doesn't|do not|cannot|can't) (support|accept|process|handle) (images?|image inputs?|image content|vision)\b|\b(images?|vision) (is |are )?(not supported|unsupported)\b|not a (vision|multimodal) model|only (supports|accepts) text( input)?\b/i
/** OpenAI 모델 이름으로 짐작 → 'yes' | 'no' | ''(모름) */
function aiGuessVisionOpenAi(model) {
  const m = model.toLowerCase().replace(/^ft:/, '').split(':')[0]
  if (/^gpt-3\.5|^gpt-4(-0314|-0613|-32k\S*|-1106-preview|-0125-preview|-turbo-preview)?$|^o1-(mini|preview)|^o3-mini|^gpt-oss|audio|realtime|transcribe|tts|embedding|moderation|^davinci|^babbage|instruct/.test(m)) return 'no'
  return /^(gpt-4o|gpt-4\.1|gpt-4\.5|gpt-4-turbo|gpt-5|chatgpt-4o|o1|o3|o4)/.test(m) ? 'yes' : ''
}
/** 모델이 이미지를 읽는지 → 'yes' | 'no' | ''(모름) */
function aiVisionSupport(id, model) {
  model = str(model).trim()
  if (!model || !(AI_PROVIDERS[id] || aiIsCustom(id))) return ''
  const tried = lsGet(AI_VISION_KEY, null), v = isObj(tried) ? tried[id + ':' + model] : undefined
  if (v === 1 || v === 0) return v ? 'yes' : 'no'
  if (id === 'openrouter') {
    const c = aiModelCache(id)
    if (c) for (const m of [model, model.replace(/:[^/]*$/, '')]) if (c.ids.includes(m)) return c.noimage.includes(m) ? 'no' : ''
    return ''
  }
  if (aiHasBase(id)) {
    const c = aiModelCache(id)
    // Ollama는 태그 없이 부르면 ':latest'. 서버가 알려 주지 않은 모델은 이름으로 짐작한다(gpt-oss처럼 이름이 같은 모델)
    if (c) for (const m of [model, aiIsCustom(id) ? model.replace(/:[^/]*$/, '') : model + ':latest']) { if (c.vision.includes(m)) return 'yes'; if (c.noimage.includes(m)) return 'no' }
  }
  if (id === 'anthropic') return /^claude-/i.test(model) ? 'yes' : '' // Claude 3 이후는 모두 이미지를 읽는다
  return aiGuessVisionOpenAi(model)
}
/** 써 보고 안 것을 기억한다. v: 'yes' | 'no' */
function aiLearnVision(id, model, v) {
  const k = id + ':' + str(model).trim(), n = v === 'yes' ? 1 : v === 'no' ? 0 : null
  const all = lsGet(AI_VISION_KEY, null), next = isObj(all) ? { ...all } : {}
  if (n == null || next[k] === n) return
  next[k] = n
  const keys = Object.keys(next)
  if (keys.length > 200) for (const x of keys.slice(0, keys.length - 200)) delete next[x]
  lsSet(AI_VISION_KEY, next)
}

/** 도구를 붙인 짧은 요청을 한 번 보내 모델이 도구를 받는지 본다 → { tools: 'yes'|'no'|'nochat'|'', msg }.
 *  채팅과 같은 길로 보낸다(OpenAI는 Responses API, 받지 않는 모델이면 Chat Completions).
 *  받아 주면(200) 곧바로 끊는다(스트림이라 답을 기다리지 않는다). 결과는 aiLearnTools로 기억한다 */
async function aiProbeTools(id, key, model, base = '') {
  const p = aiInfo(id), local = aiIsLocal(id), hosted = aiHasBase(id)
  key = str(key).trim(); model = str(model).trim()
  if (hosted) base = aiLocalBase(base, id)
  if (!p || !(hosted ? base : key) || !model) return { tools: '', msg: hosted ? tt('서버 주소와 모델이 있어야 합니다') : tt('키와 모델이 있어야 합니다') }
  if (!hosted && navigator.onLine === false) return { tools: '', msg: tt('오프라인입니다') }
  // 속성이 빈 객체 스키마를 받지 않는 프로바이더가 있어 선택 인자 하나를 둔다
  const fn = { name: 'ping', description: 'Checks that tool calling works.', parameters: { type: 'object', properties: { note: { type: 'string', description: 'Optional.' } } } }
  const learn = (tools, msg) => { aiLearnTools(id, model, tools); return { tools, msg } }
  let api = id === 'openai' ? 'responses' : id === 'anthropic' ? 'messages' : 'chat'
  const body = (stream) => JSON.stringify(api === 'responses'
    ? { model, stream, store: false, input: 'Call the ping tool.', tools: [{ type: 'function', ...fn }] }
    : api === 'messages' ? { model, stream, max_tokens: 256, messages: [{ role: 'user', content: 'Call the ping tool.' }], tools: [{ name: fn.name, description: fn.description, input_schema: fn.parameters }] }
    : { model, stream, messages: [{ role: 'user', content: 'Call the ping tool.' }], tools: [{ type: 'function', function: fn }] })
  const path = { responses: '/responses', messages: '/messages', chat: '/chat/completions' }
  for (let stream = true, tries = 0; tries < 3; tries++) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null
    const timer = ctl && setTimeout(() => ctl.abort(), local ? AI_LOCAL_TIMEOUT : stream ? AI_TIMEOUT : 4 * AI_TIMEOUT)
    try {
      const r = await fetch((hosted ? base : p.base) + path[api], { method: 'POST', headers: aiHeaders({ id, key }), credentials: 'omit', referrerPolicy: 'no-referrer',
        signal: ctl ? ctl.signal : undefined, body: body(stream) })
      if (r.ok) { if (ctl) ctl.abort(); return learn('yes', tt('{model}은(는) 도구를 씁니다', { model })) }
      let data = null
      try { data = await r.json() } catch { /* 본문이 JSON이 아님 */ }
      const m = aiErrorMsg(data)
      if ((r.status === 400 || r.status === 404) && AI_NOTOOLS_RE.test(m)) return learn('no', tt('{model}은(는) 도구를 못 씁니다', { model }) + ` (${m})`)
      if (stream && r.status === 400 && /stream/i.test(m)) { stream = false; continue } // 스트리밍을 막아 둔 모델
      if (api === 'responses' && (r.status === 400 || r.status === 404) && AI_NO_RESPONSES_RE.test(m)) { api = 'chat'; continue } // Responses API를 받지 않는 모델
      if ((r.status === 400 || r.status === 404) && AI_NOCHAT_RE.test(m)) return learn('nochat', tt('{model}은(는) 채팅에 쓸 수 없는 모델입니다', { model }) + ` (${m})`)
      return { tools: '', msg: aiErrorText({ status: r.status, data }) }
    } catch (e) {
      return { tools: '', msg: aiNetText(e, hosted && id) }
    } finally { clearTimeout(timer) }
  }
  return { tools: '', msg: tt('확인하지 못했습니다') }
}

// ---- 설정 창의 AI 분류 ----
// 대화상자를 따로 띄우지 않고 설정 창(settings.js › AI)에서 바로 고친다. 줄의 배치는 settings.js가 하고, 여기는 칸과 동작을 만든다.
// 다른 설정처럼 칸을 고치면 곧바로 이 브라우저에 저장하고, 'offidia:ai-settings' 이벤트로 알린다(AI 채팅 창이 모델 단추를 다시 그린다).
/** 설정 창을 AI 분류로 열고, 채울 칸(쓰려는 곳의 키 · 주소, 다 있으면 모델)에 초점을 둔다. 설정 창을 돌려준다 */
function openAiSettings() {
  const w = openSettings('ai')
  const ai = w && w.st && w.st.ai
  if (ai) ai.focusSetup()
  return w
}
/** 설정 창 하나의 AI 칸 묶음 → { rows: 프로바이더마다 aiProviderRow, status(지금 쓰는 곳 한 줄), active(), setActive(id), bindSelect(고르기 칸),
 *  addBtn(프로바이더 추가), focusSetup(), wake(), dispose() }. repaint: 직접 추가하거나 지운 뒤 설정 창을 다시 그린다 */
function aiSettingsPanel(repaint) {
  const s = aiSettings()
  let active = s.active || (aiProvider() || { id: AI_IDS[0] }).id
  let dead = false // 설정 창이 닫혔다
  let sel = null // 기본 프로바이더 고르기 칸(설정 창이 다시 그릴 때마다 새로 붙인다)
  const status = h('span', { class: 'ai-status' })
  const paintStatus = () => {
    const p = aiProvider()
    // 고른 곳이 비어 있으면 aiProvider()는 채워 둔 다른 곳을 쓴다: 그 까닭을 함께 적는다
    status.textContent = aiStatusHint() + (p && p.id !== active ? ' — ' + tt('{name} 설정이 비어 있어 쓰지 않습니다', { name: aiInfo(active).name }) : '')
  }
  /** from: 칸을 고친 프로바이더. 고른 곳이 비어 있으면(키 · 주소 없음) 방금 채운 곳, 아니면 채워 둔 다른 곳을 기본으로 한다.
   *  고르기 칸에서 직접 고른 것(from 없음)은 비어 있어도 그대로 둔다 */
  const save = (from) => {
    const next = { active }
    for (const r of rows) next[r.id] = r.value()
    if (from && !aiReady(active, next[active])) {
      const other = aiReady(from, next[from]) ? from : rows.map((r) => r.id).find((id) => aiReady(id, next[id]))
      if (other) {
        active = next.active = other
        if (sel && sel.isConnected) { sel.value = active; selShowIcon(sel) }
      }
    }
    aiSaveSettings(next)
    const opt = sel && [...sel.options].find((o) => o.value === from) // 직접 추가한 것의 이름은 고르기 칸에도 바로 보인다
    if (opt && aiIsCustom(from)) opt.textContent = aiInfo(from).name
    paintStatus()
    window.dispatchEvent(new Event('offidia:ai-settings'))
  }
  const make = (id, cur) => { const r = aiProviderRow(id, cur, save, () => drop(r)); return r }
  const rows = Object.keys(s).filter((id) => id !== 'active').map((id) => make(id, s[id]))
  // 직접 추가한 것 지우기: 곧바로 저장하고, 알림의 "되돌리기"로 그 자리에 다시 넣는다(MCP 서버와 같다)
  const drop = (r) => {
    const i = rows.indexOf(r)
    if (i < 0) return
    const was = r.value(), wasActive = active === r.id
    rows.splice(i, 1); r.dispose()
    if (wasActive) active = (rows.find((x) => x.ready()) || rows[0]).id
    save()
    const all = lsGet(AI_MODELS_KEY, null) // 받아 둔 모델 목록도 지운다
    if (isObj(all) && all[r.id]) { const { [r.id]: _, ...rest } = all; lsSet(AI_MODELS_KEY, rest) }
    repaint()
    addBtn.focus()
    if (!Object.values(was).some(Boolean)) return
    toastAction(tt('프로바이더를 삭제했습니다'), tt('되돌리기'), () => {
      if (!dead) {
        const back = make(r.id, was)
        rows.splice(Math.min(i, rows.length), 0, back)
        if (wasActive) active = r.id
        save(); repaint(); back.focus(); back.wake()
        return
      }
      const now = aiSettings() // 창을 닫은 뒤: 저장된 설정에 바로 되돌린다
      aiSaveSettings({ ...now, [r.id]: was, ...(wasActive ? { active: r.id } : null) })
      window.dispatchEvent(new Event('offidia:ai-settings'))
    })
  }
  const addBtn = h('button', { type: 'button', class: 'xb st-btn ai-prov-add', onclick: () => {
    const r = make(uid('custom'), { name: '', base: '', key: '', model: '' })
    rows.push(r); repaint(); r.focus()
  } }, '+ ' + tt('프로바이더 추가'))
  paintStatus()
  let woke = false
  return {
    rows, status, addBtn,
    active: () => active,
    setActive: (id) => { if (rows.some((r) => r.id === id) && id !== active) { active = id; save() } },
    bindSelect: (el) => { sel = el },
    focusSetup: () => { const r = rows.find((x) => x.id === active) || rows[0]; if (r.ready()) r.focusModel(); else r.focus() },
    wake: () => { if (woke) return; woke = true; for (const r of rows) r.wake() },
    dispose: () => { dead = true; for (const r of rows) r.dispose() },
  }
}
/** 프로바이더 한 곳의 칸들 → { id, parts, title(), value(), ready(), focus(), focusModel(), wake(), dispose() }. 칸을 고칠 때마다 onChange(id)로 저장한다.
 *  parts: head(구획 머리 오른쪽: 키 발급 링크 · 로컬 서버 바로 넣기), clear, keyBox(키 + 보이기), base(로컬 서버 주소), verify, model([칸, 목록]),
 *  cap(모델이 도구를 쓰는지 + 직접 확인), info(저장 상태 + 알림). 로컬 모델은 서버 주소가 있어야 하고 키는 선택.
 *  직접 추가한 곳도 주소를 넣고, 더해서 titleEl(구획 이름) · name(이름) 칸이 있으며 clear 자리는 삭제 단추(remove) */
function aiProviderRow(id, cur, onChange, remove) {
  const p = aiInfo(id), dl = 'ai-models-' + id, local = !!p.local, custom = !!p.custom, hosted = local || custom
  let seq = 0, dead = false // seq: 확인 중에 키 · 주소를 바꾸면 늦게 온 결과는 버린다. dead: 설정 창이 닫혔다
  const key = h('input', { type: 'password', class: 'ai-key', value: cur.key, placeholder: p.keyHint, autocomplete: 'off', spellcheck: 'false',
    'aria-label': tt('{name} API 키', { name: p.name }), 'data-lpignore': 'true', 'data-1p-ignore': 'true' })
  const eye = h('button', { type: 'button', class: 'ai-eye', title: tt('키 보이기'), 'aria-pressed': 'false', onclick: () => {
    const show = key.type === 'password'
    key.type = show ? 'text' : 'password'
    eye.replaceChildren(show ? svgIcon('eye-off') : svgIcon('eye'))
    eye.title = show ? tt('키 가리기') : tt('키 보이기')
    eye.setAttribute('aria-pressed', String(show))
  } }, svgIcon('eye'))
  const keyBox = h('div', { class: 'ai-keybox' }, key, eye)
  const base = hosted ? h('input', { type: 'text', class: 'ai-base', value: cur.base || '', placeholder: custom ? 'https://api.example.com/v1' : p.presets[0].base, autocomplete: 'off', spellcheck: 'false',
    inputmode: 'url', 'aria-label': tt('{name} 서버 주소', { name: p.name }) }) : null
  const baseNow = () => (hosted ? aiLocalBase(base.value, id) : '')
  const name = custom ? h('input', { type: 'text', class: 'st-in ai-name', value: cur.name || '', placeholder: tt('이름'), maxlength: 60, autocomplete: 'off', spellcheck: 'false', 'aria-label': tt('프로바이더 이름') }) : null
  const title = () => (custom ? name.value.trim() || aiHost(baseNow()) || tt('새 프로바이더') : p.name)
  const titleEl = custom ? h('span', { class: 'mcp-title' }) : null
  const ready = () => (hosted ? !!baseNow() : !!key.value.trim())
  const model = h('input', { type: 'text', class: 'ai-model', value: cur.model, list: dl, autocomplete: 'off', spellcheck: 'false', 'aria-label': tt('{name} 기본 모델', { name: p.name }) })
  const models = h('datalist', { id: dl })
  const defModel = () => (local ? aiLocalPick(baseNow(), id) : AI_DEFAULT_MODEL[id] || '') // 직접 추가한 곳은 고르지 않는다(수백 개 중 비싼 것이 잡힐 수 있다)
  const changed = () => { if (!dead) onChange(id) }
  // 고르기 목록: 받아 둔 모델마다 도구를 쓰는지 붙인다. 채팅에 못 쓰는 모델(음성 · 임베딩 …)은 뺀다
  const fillModels = () => {
    const c = hosted ? (baseNow() ? aiModelCache(id, baseNow()) : null) : aiModelCache(id)
    models.replaceChildren(...(c ? c.ids : []).map((m) => [m, aiToolSupport(id, m).tools]).filter(([, t]) => t !== 'nochat')
      .map(([m, t]) => h('option', { value: m, label: AI_TOOLS_UI[t].short })))
    model.placeholder = defModel() ? tt('비워 두면 {model}', { model: defModel() }) : tt('연결 확인 후 목록에서 고르세요')
  }
  // 모델 줄의 설명: 지금 고른(비우면 기본) 모델이 도구를 쓰는지 · 어떻게 알았는지 · 직접 확인
  let pseq = 0
  const cap = h('div', { class: 'ai-cap' })
  const probe = h('button', { type: 'button', class: 'ai-probe', title: local ? tt('이 모델에 도구를 붙인 짧은 요청을 한 번 보내 봅니다')
    : tt('이 모델에 도구를 붙인 짧은 요청을 한 번 보내 봅니다(요금이 아주 조금 들 수 있습니다)') }, tt('직접 확인'))
  const modelNow = () => model.value.trim() || defModel()
  const paintCap = () => {
    const s = aiToolSupport(id, modelNow()), u = AI_TOOLS_UI[s.tools]
    cap.hidden = !modelNow()
    cap.dataset.tools = s.tools || 'unknown'
    cap.replaceChildren(...[svgIcon(u.icon), h('span', { class: 'ai-cap-t' }, u.text), s.from && h('span', { class: 'ai-cap-from' }, AI_TOOLS_FROM[s.from]), id !== 'opencode' && probe].filter(Boolean))
    probe.textContent = s.from === 'tried' ? tt('다시 확인') : tt('직접 확인')
    probe.disabled = !ready() || probe.classList.contains('busy')
  }
  const state = h('span', { class: 'ai-state' })
  const msg = h('span', { class: 'ai-msg', role: 'status' })
  const info = h('span', { class: 'ai-info' }, state, msg)
  const verify = h('button', { type: 'button', class: 'xb st-btn ai-verify' }, tt('연결 확인'))
  const clear = custom ? h('button', { type: 'button', class: 'mcp-del ai-del', title: tt('프로바이더 삭제'), 'aria-label': tt('프로바이더 삭제'), onclick: () => remove() }, svgIcon('trash-2'))
    : h('button', { type: 'button', class: 'ai-clear' }, tt('지우기'))
  const say = (text, kind = '') => { msg.textContent = text; msg.className = 'ai-msg' + (kind ? ' ' + kind : '') }
  const paint = () => {
    const k = key.value.trim()
    if (custom) titleEl.textContent = title()
    if (hosted) {
      const b = baseNow()
      state.textContent = b ? b.replace(/^https?:\/\//, '') : tt('연결 안 함')
      state.classList.toggle('on', !!b)
    } else {
      state.textContent = k ? tt('저장된 키 {key}', { key: aiMask(k) }) : tt('키 없음')
      state.classList.toggle('on', !!k)
    }
    verify.disabled = !ready() || verify.classList.contains('busy')
    if (!custom) clear.hidden = !k && !model.value.trim() && !(local && base.value.trim())
  }
  key.addEventListener('input', () => { seq++; verify.classList.remove('busy'); say(aiKeyWarn(id, key.value.trim()), 'warn'); paint(); paintCap(); changed() })
  model.addEventListener('input', () => { paint(); paintCap(); changed() })
  const onBase = () => {
    seq++; verify.classList.remove('busy')
    const raw = base.value.trim(), b = baseNow()
    say(raw && !b ? tt('http:// 또는 https:// 주소를 넣으세요') : aiLocalBlocked(b), 'warn')
    paint(); fillModels(); paintCap(); changed()
  }
  if (hosted) base.addEventListener('input', onBase)
  if (custom) {
    name.addEventListener('input', () => { paint(); changed() })
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); base.focus() } })
  }
  // 키 · 주소 칸의 Enter = 연결 확인(모델 칸의 Enter는 목록 고르기에 둔다)
  for (const f of [key, base]) if (f) f.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!verify.disabled) verify.click() } })
  verify.addEventListener('click', async () => {
    const my = ++seq
    verify.classList.add('busy'); verify.disabled = true; say(tt('확인하는 중…'))
    const r = await aiVerify(id, key.value, hosted ? base.value : '')
    if (my !== seq || dead) return
    verify.classList.remove('busy'); paint()
    say(r.msg, r.ok ? 'ok' : 'err')
    fillModels()
    if (local && r.ok && !model.value.trim() && defModel()) { model.value = defModel(); paint(); changed() } // 처음 연결하면 쓸 모델을 채워 둔다
    paintCap()
  })
  probe.addEventListener('click', async () => {
    const my = ++pseq, m = modelNow()
    probe.classList.add('busy'); probe.disabled = true; say(tt('{model}에 도구를 붙인 요청을 보내 보는 중…', { model: m }))
    const r = await aiProbeTools(id, key.value, m, hosted ? base.value : '')
    if (my !== pseq || dead) return
    probe.classList.remove('busy')
    say(r.msg, r.tools === 'yes' ? 'ok' : r.tools ? 'warn' : 'err')
    fillModels(); paintCap()
  })
  if (!custom) clear.addEventListener('click', () => {
    seq++; pseq++; probe.classList.remove('busy'); verify.classList.remove('busy'); key.value = ''; model.value = ''
    if (local) base.value = ''
    say(''); paint(); fillModels(); paintCap(); changed(); (local ? base : key).focus()
  })
  // 구획 머리: 클라우드는 키 발급 링크, 로컬은 서버 주소 바로 넣기, 직접 추가한 곳은 없음
  const head = custom ? null : local ? h('span', { class: 'ai-presets' }, p.presets.map((x) => h('button', { type: 'button', class: 'ai-preset', title: x.base,
    onclick: () => { base.value = x.base; onBase(); base.focus() } }, x.name)))
    : h('a', { href: p.keyUrl, target: '_blank', rel: 'noopener noreferrer', class: 'ai-link' }, tt('키 발급') + ' ', svgIcon('arrow-up-right'))
  paint(); fillModels(); paintCap()
  // 받아 둔 목록이 없거나 오래되었으면 조용히 다시 받는다(그 프로바이더 주소로만). 로컬 서버는 모델을 자주 받고 지우니 볼 때마다.
  // 설정 창의 AI 분류가 처음 보일 때 한 번 부른다(다른 분류만 보고 닫으면 요청하지 않는다)
  const wake = () => {
    const c = aiModelCache(id), k = key.value.trim(), b = baseNow()
    const stale = local ? !!b : (custom ? !!b : !!k) && (!c || (custom && c.base !== b) || Date.now() - c.at > AI_MODELS_TTL) && navigator.onLine !== false
    if (!stale) return
    const my = seq
    aiFetchModels(id, k, b).then(() => { if (my === seq && !dead) { fillModels(); paintCap() } }, () => { /* 목록은 없어도 된다 */ })
  }
  return { id, title, parts: { head, clear, keyBox, base, name, titleEl, verify, model: [model, models], cap, info },
    value: () => ({ ...(custom ? { name: name.value.trim() } : null), key: key.value.trim(), model: model.value.trim(), ...(hosted ? { base: baseNow() } : null) }),
    ready, focus: () => (custom && !name.value ? name : hosted ? base : key).focus(), focusModel: () => model.focus(), wake, dispose: () => { dead = true; seq++; pseq++ } }
}
