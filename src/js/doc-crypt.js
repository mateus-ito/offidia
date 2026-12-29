// ---- 문서 암호화(이슈 #37의 3번): 암호로 잠근 문서 ---------------------------------------------------------
// 암호 → PBKDF2-SHA256(ENC_ITER회, 소금 16바이트) → AES-256-GCM 키. 문서 블록에는 문서 JSON 대신 봉투(JSON 한 줄)를 쓴다:
//   {"format":"offidia/encrypted","version":1,"docId":…,"cipher":"AES-256-GCM","kdf":"PBKDF2-SHA256","iter":600000,"salt":b64,"iv":b64,"zip":"gzip","data":b64}
//   data = AES-GCM(gzip(문서 JSON 글)), 덧붙인 데이터(AAD)는 'offidia-doc:' + docId — docId를 바꾸면 풀리지 않는다.
//   평문으로 남는 것은 docId(뜻 없는 id — 기억한 연결 · 놓은 파일이 어느 문서인지 볼 때)뿐이다. 제목 · 페이지 · 휴지통 · 버전 기록은 모두 data 안에 있고,
//   HTML의 <title>도 문서 제목 대신 ENC_TITLE이다. 플러그인 블록(코드)은 평문 그대로다.
// 그림 · 파일이 있으면 언제나 큰 문서처럼 자산 블록에 하나씩 따로 담는다(core-fileformat.js): data-key는 e1, e2 … 뜻 없는 이름이고
//   내용은 b64(iv) + '.' + b64(AES-GCM(머리 JSON + 줄바꿈 + 바이트)), 머리는 {"k":자산 키,"p":"data:image/png;base64,"} — 바이트는 base64를 푼 원래 바이트라
//   크기가 평문 자산과 거의 같다. 자산은 키 · 내용이 같으면 지난번 암호문을 다시 쓴다(ENC_ASSETS — 저장마다 수백 MB를 다시 암호화하지 않게).
// 예전 앱은 봉투를 문서로 읽지 못한다(format이 다르고 pages가 없다): "문서 블록을 읽을 수 없음"으로 다루고 덮어쓰지 않는다.
// 키는 이 탭의 메모리에만 있다(내보낼 수 없는 CryptoKey). 저장할 데이터(docOutData)는 ENC가 켜져 있으면 늘 암호화하고, 파일 읽기(readDocFile)는
// 봉투면 풀어서 평문 { body, assets }를 돌려준다: 그 위의 견주기(F.lastBody) · 충돌 처리 · 가져오기는 평문으로 그대로 돈다.
// docOutText(동기)는 평문이다 — 스크립트 API(serialize · exportFiles)와 모바일 사본만 쓴다.
// 한번 잠근 문서는 계속 잠근다: 잠긴 파일에 잇거나 그 파일에서 바뀐 내용을 읽으면 그 키로 저장하고, 잠기지 않은 파일에 이어도 키는 그대로다.
// 풀기는 설정 › 암호에서만(지금 암호를 넣고).
const ENC_FORMAT = 'offidia/encrypted'
const ENC_ITER = 600000
const ENC_TITLE = 'offidia'
/** 지금 문서의 암호화. key가 있으면 저장할 때 암호화한다. kid: 소금 · 횟수(같은 암호에서 나온 키를 알아본다) · check: 암호 확인용 암호문 */
const ENC = { key: null, kid: '', salt: null, iter: ENC_ITER, check: null }
const ENC_KEYS = new Map() // kid → CryptoKey: 이 탭에서 한 번 푼 파일은 다시 묻지 않는다
const ENC_ASSETS = new Map() // 자산 키 → { v, kid, b(암호문 Blob) }
const ENC_DRAFTS = new Map() // 임시본의 자리 → 잠금을 풀 때 함께 푼 임시본 글(checkDraft)
let encBootPlain = null // 잠금을 푼 문서 블록의 평문: 이 페이지 자신의 파일인지 견줄 때(sync-connect.js의 isOwnBlock)
const encOn = () => !!ENC.key
const encAvailable = () => !!(window.crypto && crypto.subtle)
const ENC_ZIP = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function'

// ---- 바이트 · base64 ----
/** 바이트 → base64. 큰 배열은 조각으로(글 하나를 한 번에 만들지 않는다). parts를 주면 조각을 거기에 넣는다 */
function encB64(u8, parts) {
  const out = parts || [], STEP = 3 << 18
  for (let i = 0; i < u8.length; i += STEP) {
    const sub = u8.subarray(i, i + STEP)
    let s = ''
    for (let j = 0; j < sub.length; j += 0x2000) s += String.fromCharCode.apply(null, sub.subarray(j, j + 0x2000))
    out.push(btoa(s))
  }
  return parts ? '' : out.join('')
}
/** base64(s의 [from, to)) → 바이트. 4의 배수 길이가 아니거나 다른 글자가 섞이면 던진다(atob) */
function encUnB64(s, from = 0, to = s.length) {
  const n = to - from
  if (n % 4) throw new Error('base64')
  const pad = n && s[to - 1] === '=' ? (s[to - 2] === '=' ? 2 : 1) : 0
  const out = new Uint8Array(n / 4 * 3 - pad), STEP = 4 << 18
  let o = 0
  for (let i = from; i < to; i += STEP) {
    const bin = atob(s.slice(i, Math.min(to, i + STEP)))
    for (let j = 0; j < bin.length; j++) out[o++] = bin.charCodeAt(j)
  }
  return out
}
const encUtf8 = (s) => new TextEncoder().encode(s)
const encText = (u8) => new TextDecoder().decode(u8)
async function encGzip(u8, pack) {
  const s = new Blob([u8]).stream().pipeThrough(pack ? new CompressionStream('gzip') : new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(s).arrayBuffer())
}

// ---- 키 ----
const encKid = (salt, iter) => (typeof salt === 'string' ? salt : encB64(salt)) + ':' + iter
/** 암호 → AES-GCM 키. 암호는 NFC로 맞춘다(macOS에서 친 한글은 NFD로 올 수 있다) */
async function encDerive(pass, salt, iter) {
  const base = await crypto.subtle.importKey('raw', encUtf8(String(pass).normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
async function encSeal(key, u8, ad) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  return { iv, ct: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encUtf8(ad) }, key, u8)) }
}
const encUnseal = async (key, iv, ct, ad) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encUtf8(ad) }, key, ct))
/** 이 키를 지금 문서의 암호화로 삼는다(저장이 이 키로 암호화한다). 암호 확인용 암호문도 만들어 둔다(암호 바꾸기 · 풀기에서 지금 암호를 확인) */
async function encUse(key, salt, iter) {
  const kid = encKid(salt, iter)
  ENC_KEYS.set(kid, key)
  if (ENC.kid !== kid) ENC_ASSETS.clear()
  Object.assign(ENC, { key, kid, salt, iter, check: await encSeal(key, encUtf8('offidia'), 'offidia-check') })
}
function encDrop() { Object.assign(ENC, { key: null, kid: '', salt: null, iter: ENC_ITER, check: null }); ENC_ASSETS.clear() }
/** 넣은 암호가 지금 문서의 암호인가 */
async function encCheckPass(pass) {
  if (!ENC.key || !ENC.check) return false
  try { await encUnseal(await encDerive(pass, ENC.salt, ENC.iter), ENC.check.iv, ENC.check.ct, 'offidia-check'); return true } catch { return false }
}

// ---- 봉투 ----
/** 문서 블록의 글이 봉투인가(앞머리만 본다) */
const encIs = (body) => typeof body === 'string' && /^\{\s*"format"\s*:\s*"offidia\/encrypted"/.test(body.slice(0, 64))
/** 봉투 글 → 봉투 객체(필드를 확인한다). 아니면 null */
function encEnvelope(body) {
  if (!encIs(body)) return null
  try {
    const e = JSON.parse(body)
    const ok = isObj(e) && e.format === ENC_FORMAT && e.version === 1 && e.cipher === 'AES-256-GCM' && e.kdf === 'PBKDF2-SHA256'
      && Number.isInteger(e.iter) && e.iter >= 1000 && e.iter <= 1e8 && typeof e.salt === 'string' && typeof e.iv === 'string' && typeof e.data === 'string' && typeof e.docId === 'string'
    return ok ? e : null
  } catch { return null }
}
/** 문서 JSON 글 → 봉투 글 */
async function encSealDoc(body, docId, enc = ENC) {
  const { key, salt, iter } = enc // 기다리는 동안 암호가 바뀌어도(encUse가 ENC를 고친다) 키와 소금이 어긋나지 않게 먼저 잡아 둔다
  let u8 = encUtf8(body), zip = ''
  if (ENC_ZIP) { u8 = await encGzip(u8, true); zip = 'gzip' }
  const { iv, ct } = await encSeal(key, u8, 'offidia-doc:' + docId)
  return JSON.stringify({ format: ENC_FORMAT, version: 1, docId, cipher: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iter, salt: encB64(salt), iv: encB64(iv), ...(zip ? { zip } : {}), data: encB64(ct) })
}
/** 봉투 → 문서 JSON 글. 키가 맞지 않으면 던진다 */
async function encOpenDoc(env, key) {
  let u8 = await encUnseal(key, encUnB64(env.iv), encUnB64(env.data), 'offidia-doc:' + env.docId)
  if (env.zip === 'gzip') u8 = await encGzip(u8, false)
  return encText(u8)
}
/** 자산(데이터 URL) → 자산 블록에 담을 암호문 Blob. 같은 키 · 같은 내용이면 지난번 것 */
async function encAssetBlob(k, v, enc) {
  const c = ENC_ASSETS.get(k)
  if (c && c.kid === enc.kid && c.v === v) return c.b
  const comma = v.indexOf(','), prefix = v.slice(0, comma + 1)
  let raw = null, t = 0
  if (/;base64,$/i.test(prefix)) { try { raw = encUnB64(v, comma + 1) } catch { raw = null } }
  if (!raw) { raw = encUtf8(v.slice(comma + 1)); t = 1 } // base64가 아닌 데이터 URL(svg 글 등)
  const head = encUtf8(JSON.stringify({ k, p: prefix, ...(t ? { t } : {}) }) + '\n'), pt = new Uint8Array(head.length + raw.length)
  pt.set(head); pt.set(raw, head.length); raw = null
  const { iv, ct } = await encSeal(enc.key, pt, 'offidia-asset')
  const parts = [encB64(iv) + '.']
  encB64(ct, parts)
  const b = new Blob(parts)
  ENC_ASSETS.set(k, { v, kid: enc.kid, b })
  return b
}
/** 자산 블록의 암호문 → { k, v }. 풀 수 없으면 null */
async function encOpenAsset(s, key) {
  const dot = s.indexOf('.')
  if (dot < 0) return null
  try {
    const u8 = await encUnseal(key, encUnB64(s, 0, dot), encUnB64(s, dot + 1), 'offidia-asset'), nl = u8.indexOf(10)
    const head = JSON.parse(encText(u8.subarray(0, nl))), rest = u8.subarray(nl + 1)
    if (!isObj(head) || typeof head.k !== 'string' || typeof head.p !== 'string') return null
    return { k: head.k, v: head.p + (head.t ? encText(rest) : encB64(rest)) }
  } catch { return null }
}

// ---- 저장 · 읽기(core-fileformat.js의 docOutData · readDocFile이 부른다) ----
/** docOut(enc) → 암호화한 저장 데이터. 자산이 있으면 Blob(자산 블록마다 암호문), 없으면 글 */
async function encOutData(o) {
  const env = await encSealDoc(o.body, o.docId, o.enc)
  const parts = [o.pre, '\n' + env + '\n' + SCRIPT_CLOSE], used = new Set()
  let i = 0
  for (const k of o.keys) {
    parts.push('\n' + ASSET_TAG + ' data-key="e' + (++i) + '">', await encAssetBlob(k, o.assets[k], o.enc), SCRIPT_CLOSE)
    used.add(k)
  }
  if (o.enc.kid === ENC.kid) for (const k of [...ENC_ASSETS.keys()]) if (!used.has(k)) ENC_ASSETS.delete(k)
  parts.push(o.plugins + o.post)
  return o.keys.length ? new Blob(parts, { type: 'text/html' }) : parts.join('')
}
/**
 * readDocFile이 읽은 것(r)의 문서 블록이 봉투면 푼다 → { ...r, body: 문서 JSON 글, assets: 자산 키 → 데이터 URL, enc: 봉투 }.
 * 이 탭에서 처음 보는 키면 암호를 묻는다(o.ask === false면 묻지 않는다). 풀지 못하면(취소 · 깨진 봉투) body는 봉투 그대로이고 locked가 붙는다:
 * 봉투는 문서로 읽히지 않으므로(parseDocText → null) 부르는 쪽이 "읽을 수 없는 문서"로 다룬다 — 덮어쓰지 않는다.
 * needPass: 파일은 멀쩡한데 암호를 넣지 않았다(취소 · 이 브라우저에서 못 묻는다). 키가 있는데도 풀리지 않은 깨진 봉투와 달리 "암호를 넣으세요"로 알린다.
 * o.adopt: 이 문서의 저장 대상(이 파일 · 이은 파일 · 클라우드)에서 읽었다 — 풀었으면 그 키로 저장한다(잠긴 채 계속)
 */
async function encOpenRead(r, o = {}) {
  const env = encEnvelope(r.body)
  if (!env) return r
  const kid = encKid(env.salt, env.iter)
  let key = ENC_KEYS.get(kid)
  if (!key && o.ask !== false) key = await encAsk(env, o.name)
  if (!key) return { ...r, locked: env, needPass: true }
  try {
    const body = await encOpenDoc(env, key), assets = {}
    for (const v of Object.values(r.assets || {})) { const a = await encOpenAsset(v, key); if (a) assets[a.k] = a.v }
    if (o.adopt && ENC.kid !== kid) {
      const was = encOn()
      await encUse(key, encUnB64(env.salt), env.iter)
      if (!was) toast(tt('이 파일은 암호로 잠겨 있습니다. 이 문서는 앞으로도 같은 암호로 암호화해 저장합니다.'), 5000)
    }
    return { ...r, body, assets, enc: env }
  } catch (err) {
    console.warn('[offidia] 암호 풀기 실패', err)
    return { ...r, locked: env }
  }
}

// ---- 암호 묻기 ----
/**
 * 암호 넣는 창. check(암호) → 오류 글(그대로 머문다) | null(닫는다). 돌려주는 값: 넣은 암호 | null(취소).
 * confirm: 확인 칸을 하나 더 둔다(새 암호). opts.title · desc · ok(단추 글) · note(아래의 작은 글)
 */
function encPassDialog({ title, desc, ok = tt('확인'), note = '', confirm = false, check }) {
  closeMenu(); hideFmt()
  return new Promise((resolve) => {
    let done = false, busy = false
    const finish = (v) => { if (done) return; done = true; back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v) }
    const onKey = (e) => { if (e.key === 'Escape' && !busy) { e.preventDefault(); e.stopPropagation(); finish(null) } }
    const pass = h('input', { type: 'password', class: 'enc-in', autocomplete: confirm ? 'new-password' : 'current-password', spellcheck: 'false', 'aria-label': tt('암호') })
    const again = confirm ? h('input', { type: 'password', class: 'enc-in', autocomplete: 'new-password', spellcheck: 'false', 'aria-label': tt('암호 확인') }) : null
    const err = h('p', { class: 'enc-err', role: 'alert', hidden: true })
    const go = h('button', { class: 'primary', type: 'submit' }, ok)
    const form = h('form', { class: 'enc-form', onsubmit: async (e) => {
      e.preventDefault()
      if (busy) return
      const fail = (m) => { err.textContent = m; err.hidden = false; pass.select() }
      if (confirm && pass.value.length < 8) return fail(tt('암호는 8자 이상으로 정하세요'))
      if (confirm && pass.value !== again.value) return fail(tt('두 칸의 암호가 다릅니다'))
      if (!pass.value) return fail(tt('암호를 넣으세요'))
      busy = true; go.disabled = true; go.textContent = tt('확인하는 중…'); err.hidden = true
      let m = null
      try { m = check ? await check(pass.value) : null } catch (x) { m = String((x && x.message) || x) }
      busy = false; go.disabled = false; go.textContent = ok
      if (m) return fail(m)
      finish(pass.value)
    } },
    h('label', { class: 'cl-field' }, h('span', null, tt('암호')), pass),
    again && h('label', { class: 'cl-field' }, h('span', null, tt('암호 확인')), again),
    err,
    note && h('p', { class: 'x-note' }, note),
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: () => { if (!busy) finish(null) } }, tt('취소')), go))
    const back = h('div', { class: 'modal-back enc-back', onmousedown: (e) => { if (e.target === back && !busy) finish(null) } },
      h('div', { class: 'modal enc-modal', role: 'dialog', 'aria-modal': 'true' }, h('h2', null, title), desc && h('p', null, desc), form))
    document.body.append(back)
    document.addEventListener('keydown', onKey, true)
    pass.focus()
  })
}
const ENC_ASKING = new Map() // kid → 지금 묻고 있는 약속: 클라우드와 이 HTML 파일(cloud-mirror.js)이 함께 잠겨도 창은 하나만
/** 이 탭이 모르는 키로 잠긴 파일: 암호를 물어 키를 얻는다. name: 파일 이름(보일 것) */
function encAsk(env, name) {
  const kid = encKid(env.salt, env.iter)
  let p = ENC_ASKING.get(kid)
  if (!p) { p = encAskPass(env, name).finally(() => ENC_ASKING.delete(kid)); ENC_ASKING.set(kid, p) }
  return p
}
async function encAskPass(env, name) {
  if (!encAvailable()) { toast(tt('이 브라우저(또는 http 주소)에서는 암호를 풀 수 없습니다. 파일로 열거나 https 주소로 여세요.'), 6000); return null }
  let key = null
  const salt = encUnB64(env.salt)
  const pass = await encPassDialog({ title: tt('잠긴 문서'), ok: tt('열기'),
    desc: name ? tt('{name}은(는) 암호로 잠겨 있습니다. 암호를 넣으세요.', { name }) : tt('이 문서는 암호로 잠겨 있습니다. 암호를 넣으세요.'),
    check: async (p) => {
      const k = await encDerive(p, salt, env.iter)
      try { await encOpenDoc(env, k) } catch { return tt('암호가 맞지 않습니다') }
      key = k; return null
    } })
  if (!pass || !key) return null
  ENC_KEYS.set(encKid(env.salt, env.iter), key)
  return key
}

// ---- 부팅: 잠금 화면 ----
/** 이 HTML 파일의 문서 블록이 봉투면 잠금 화면을 띄우고, 풀면 opened(문서)를 부른다. 봉투가 아니거나 깨졌으면 false(보통 부팅) */
function encBootGate(opened) {
  const env = encEnvelope(BOOT_BLOCK)
  if (!env) return false
  const root = $('#app') || document.body
  document.title = ENC_TITLE
  const pass = h('input', { type: 'password', class: 'enc-in', autocomplete: 'current-password', spellcheck: 'false', 'aria-label': tt('암호'), placeholder: tt('암호') })
  const err = h('p', { class: 'enc-err', role: 'alert', hidden: true })
  const go = h('button', { class: 'enc-go', type: 'submit' }, tt('열기'))
  let busy = false
  const form = h('form', { class: 'enc-lock-card', onsubmit: async (e) => {
    e.preventDefault()
    if (busy || !pass.value) return
    if (!encAvailable()) { err.textContent = tt('이 브라우저(또는 http 주소)에서는 암호를 풀 수 없습니다. 파일로 열거나 https 주소로 여세요.'); err.hidden = false; return }
    busy = true; go.disabled = true; go.textContent = tt('여는 중…'); err.hidden = true
    try {
      const salt = encUnB64(env.salt), key = await encDerive(pass.value, salt, env.iter)
      let text
      try { text = await encOpenDoc(env, key) } catch { throw new Error(tt('암호가 맞지 않습니다')) }
      const assets = {}
      for (const v of Object.values(BOOT_ASSETS)) { const a = await encOpenAsset(v, key); if (a) assets[a.k] = a.v }
      const doc = parseDocText(text, assets)
      if (!doc) throw new Error(tt('암호는 맞지만 문서 JSON을 읽을 수 없습니다'))
      for (const k of Object.keys(BOOT_ASSETS)) delete BOOT_ASSETS[k] // 암호문은 더 쓰지 않는다
      await encUse(key, salt, env.iter)
      encBootPlain = text
      for (const d of draftList(doc.docId)) { // 임시본(browser-draft.js)도 같은 키로 잠겨 있다. IndexedDB의 것은 물을 때 푼다
        const de = typeof d.v.enc === 'string' ? encEnvelope(d.v.enc) : null
        if (de && encKid(de.salt, de.iter) === ENC.kid) { try { ENC_DRAFTS.set(d.key, await encOpenDoc(de, key)) } catch { /* 다른 키: 못 쓴다 */ } }
      }
      pass.value = ''
      screen.remove()
      opened(doc)
    } catch (x) {
      busy = false; go.disabled = false; go.textContent = tt('열기')
      err.textContent = (x && x.message) || String(x); err.hidden = false
      pass.select()
    }
  } },
  h('div', { class: 'enc-lock-ic' }, svgIcon('lock')),
  h('h1', null, tt('잠긴 문서')),
  h('p', { class: 'enc-lock-sub' }, tt('이 문서는 암호로 암호화되어 있습니다. 암호를 넣으면 이 탭에서만 풀립니다.')),
  h('div', { class: 'enc-row' }, pass, go), err,
  h('p', { class: 'enc-lock-foot' }, 'offidia ' + APP_VERSION))
  const screen = h('div', { class: 'enc-lock' }, form)
  root.append(screen)
  pass.focus()
  return true
}

// ---- 임시본(browser-draft.js) ----
/** 임시본 { key, v } → 문서 JSON 글. 잠긴 임시본은 잠금을 풀 때 함께 푼 것(없으면 null — 지우지 않고 둔다) */
const encDraftBody = ({ key, v }) => (typeof v.body === 'string' ? v.body : typeof v.enc === 'string' ? ENC_DRAFTS.get(key) ?? null : null)

// ---- 설정 › 암호 ----
/** 암호를 정한다(켜기) · 바꾼다. 지금 암호가 있으면 먼저 확인한다 */
async function encSetFlow(after) {
  if (!encAvailable()) { toast(tt('이 브라우저(또는 http 주소)에서는 암호화를 쓸 수 없습니다. 파일로 열거나 https 주소로 여세요.'), 6000); return }
  const had = encOn()
  if (had && !(await encPassDialog({ title: tt('암호 바꾸기'), desc: tt('지금 암호를 넣으세요.'), ok: tt('다음'), check: async (p) => ((await encCheckPass(p)) ? null : tt('암호가 맞지 않습니다')) }))) return
  const pass = await encPassDialog({ title: had ? tt('새 암호') : tt('암호로 잠그기'), confirm: true, ok: had ? tt('바꾸기') : tt('잠그기'),
    desc: had ? tt('새 암호를 두 번 넣으세요.') : tt('이 문서(HTML 파일)를 암호로 암호화해 저장합니다. 파일 · 클라우드 · 서버 어디에 두어도 암호 없이는 열 수 없습니다.'),
    note: tt('암호를 잊으면 문서를 되살릴 방법이 없습니다. 암호는 어디에도 저장되지 않습니다.') })
  if (!pass) return
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const drafts = await draftReadOthers()
  await encUse(await encDerive(pass, salt, ENC_ITER), salt, ENC_ITER)
  void draftRewrite(drafts)
  encChanged(had ? tt('암호를 바꿨습니다. 다음 저장부터 새 암호로 암호화합니다.') : tt('암호로 잠갔습니다. 다음 저장부터 암호화합니다.'))
  if (after) after()
}
async function encOffFlow(after) {
  if (!encOn()) return
  const ok = await encPassDialog({ title: tt('암호 풀기'), desc: tt('이 문서를 암호화하지 않고 저장합니다. 지금 암호를 넣으세요.'), ok: tt('풀기'),
    check: async (p) => ((await encCheckPass(p)) ? null : tt('암호가 맞지 않습니다')) })
  if (!ok) return
  const drafts = await draftReadOthers()
  encDrop()
  void draftRewrite(drafts)
  encChanged(tt('암호를 풀었습니다. 다음 저장부터 암호화하지 않습니다.'))
  if (after) after()
}
/** 암호화가 바뀌었다: 내용은 그대로지만 파일을 다시 써야 한다(저장 안 된 변경으로 표시 → 이어진 곳에 저장) */
function encChanged(msg) {
  draftCancel()
  touched(null)
  renderStatus()
  toast(msg + (F.handle || MIRROR.handle ? '' : ' ' + tt('파일에 연결되어 있지 않으니 Ctrl+S로 저장하세요.')), 6000)
}
/** 지금 잠그기: 저장을 마치고 이 탭을 다시 연다(키는 메모리에만 있으므로 다시 열면 잠금 화면) */
async function encLockNow() {
  if (!encOn()) return
  if (dirty() && F.handle) { try { await flush() } catch { /* 아래에서 남은 변경을 알린다 */ } }
  if (MIRROR.handle) { try { await mirrorFlush() } catch { /* 같다 */ } }
  if (dirty()) {
    const go = await modal({ title: tt('지금 잠그기'), body: tt('저장하지 않은 변경이 있습니다. 잠그면 이 변경은 이 브라우저의 (암호화된) 임시본으로만 남습니다.'),
      actions: [{ label: tt('취소'), value: false }, { label: tt('잠그기'), value: true, primary: true }] })
    if (!go) return
    await draftPut() // 임시본 암호화까지 마친다
  }
  S.savedRev = S.rev // 다시 열 때 "저장하지 않은 변경" 경고를 띄우지 않게
  encDrop(); ENC_KEYS.clear()
  location.reload()
}
function stCrypt(repaint) {
  const on = encOn()
  return [
    { name: tt('암호'), rows: [
      { key: 'enc', name: on ? tt('암호로 잠근 문서') : tt('암호로 잠그기'), kw: 'password passphrase encrypt lock aes',
        desc: on ? tt('이 문서는 저장할 때 AES-256으로 암호화됩니다. 파일을 열면 먼저 암호를 묻습니다.')
          : tt('파일 · 클라우드 · 서버에 저장되는 문서를 암호로 암호화합니다(PBKDF2 + AES-256-GCM). 열 때마다 암호를 묻고, 암호를 잊으면 되살릴 수 없습니다.'),
        ctl: on ? [stBtn(tt('암호 바꾸기'), () => encSetFlow(repaint)), stBtn(tt('암호 풀기'), () => encOffFlow(repaint))]
          : stBtn(tt('암호 정하기'), () => encSetFlow(repaint), { primary: true, disabled: !encAvailable() }) },
      on && { key: 'enc-lock', name: tt('지금 잠그기'), desc: tt('저장을 마치고 이 탭을 다시 열어 잠금 화면으로 돌아갑니다.'), kw: 'lock', ctl: stBtn(tt('잠그기'), () => encLockNow()) },
    ].filter(Boolean) },
  ]
}
