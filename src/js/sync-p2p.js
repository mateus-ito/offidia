// ---- 기기 간 동기화(이슈 #37의 4번): 서버 없이 WebRTC로 기기끼리 직접 ------------------------------------------
// 짝짓기: 한 기기가 방을 만들면 방 코드(12글자, 약 60비트)가 생긴다. 다른 기기에서 그 코드를 넣거나(QR · #p2p=코드 링크) 들어오면 잇는다.
//   방은 문서마다 이 브라우저에 기억해(localStorage — 문서 파일에는 들어가지 않는다) 다음에 열 때 저절로 다시 잇는다.
// 신호: 서로를 찾고 연결 정보(SDP)를 주고받는 데만 공개 Nostr 릴레이(P2P_RELAYS)를 쓴다. 지나가는 것은 방 코드에서 만든 키로 암호화한 글뿐이고
//   (PBKDF2 → AES-GCM), 릴레이가 보는 표시(x 태그)도 방 코드에서 만든 값이다. Nostr 이벤트는 저장하지 않는 종류(P2P_KIND, 20000번대)로,
//   세션마다 새 키로 BIP-340 서명한다(아래 secp256k1 — 서명만 하고 남의 서명은 보지 않는다: 믿음은 방 키의 암호가 준다).
//   'local:이름'인 릴레이는 BroadcastChannel(같은 브라우저의 탭끼리 — 시험 · 개발용)이다.
// 내용: 문서는 WebRTC 데이터 채널(DTLS로 종단 암호화)로 기기끼리 직접 오간다. 채널의 지문(SDP 안)이 방 키로 암호화되어 오가므로 릴레이가 끼어들 수 없다.
//   STUN만 쓰고 TURN은 없다: 두 기기가 모두 대칭 NAT 뒤에 있으면 잇지 못할 수 있다.
// 맞추기(리더 한 대 · 3방향 병합): 두 기기 중 기기 id가 작은 쪽이 리더다.
//   · 공통 기준(base): 두 기기가 마지막으로 같았던 문서(페이지마다 JSON). 기기마다 상대별로 IndexedDB에 남긴다(잠근 문서면 그 키로 암호화).
//   · 리더는 바뀐 페이지를 sync로 보낸다(곧 기준). 따르는 쪽은 그것을 받아 자기 변경과 합치고(기준 · 내 것 · 리더 것의 3방향), 자기 변경은 push로 보낸다
//     (기준 사본을 함께 — 리더가 그 기준으로 합친다). 리더가 합친 결과를 다시 sync(ack)로 돌려주므로 두 기기는 리더의 문서로 모인다.
//   · 3방향 병합: 페이지 필드(속성은 속성마다) → 블록(id로: 한쪽만 고쳤으면 그쪽, 둘 다 고쳤으면 막 들어온 쪽, 지우기와 고치기가 겹치면 고친 것을 남긴다,
//     새 블록은 앞 블록 뒤에) → 페이지 차례 · 문서 필드(휴지통 · 템플릿 · 버전 기록은 id로 합친다).
//   · 처음 잇는 두 기기(기준이 없거나 서로 다르면): 페이지를 합집합으로, 둘 다 있는데 다르면 블록을 합집합으로(나중에 고친 페이지 쪽이 이긴다).
//   · 저장하지 않고 닫았다가 옛 상태로 다시 연 문서는 남겨 둔 기준보다 옛것이다. 그대로 3방향으로 합치면 그 뒤에 생긴 페이지를 "지웠다"로 읽는다:
//     기준을 버리고 처음 잇는 것처럼 합친다(p2pBaseLoad의 at · core-state.js docBorn). 손대지 않은 시작 문서는 합치지 않고 상대의 문서를 받는다(hello의 fresh).
//   · 날짜 멘션의 글자는 기기의 언어로 쓴 것이라 견주지 않는다(p2pPlain). 그 밖에 기기마다 다르게 정리되는 내용은 서로 되돌려 보내지 않는다(p.echo).
//   · 그림 · 파일은 상대에게 없는 것만 페이지보다 먼저 보낸다. 플러그인 블록은 맞추지 않는다.
// 다른 문서가 열린 기기: 코드를 넣고 들어온 쪽에 "상대의 문서로 바꿀까요?"를 묻는다(바꾸면 지금 연결된 파일에도 그 문서가 저장된다).
// 잠근 문서(doc-crypt.js): 한쪽이라도 잠겨 있으면 같은 암호여야 한다. 다르면 상대의 암호를 물어 그 키를 쓴다(그 문서도 같은 암호로 잠긴다).
// 쓰는 중에는 받은 변경을 잠깐 미룬다(IME 조합 중 · 마지막 입력 뒤 0.7초): 화면을 다시 그려 캐럿이 튀지 않게.
const P2P_RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net', 'wss://relay.snort.social']
const P2P_ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }]
const P2P_KIND = 25078
const P2P_CHUNK = 48000 // 데이터 채널 메시지 하나의 글자 수(넘으면 조각으로)
const P2P_ROOM_KEY = () => 'offidia:p2p-room:' + S.doc.docId // { code, on }
const P2P_DEV_KEY = 'offidia:p2p-device'
const P2P_RELAY_KEY = 'offidia:p2p-relays'
const P2P_WEB = 'https://cr545l.github.io/offidia/' // 공식 페이지: 로컬 파일 · 앱에서 낸 공유 링크가 여는 곳(p2pLink)
const P2P = {
  code: '', sig: null, me: '', dev: '', joined: false, peers: new Map(), state: 'off', err: '', timer: 0, lastInput: 0, snap: null,
  skip: new Set(), // 이번에 잇지 않기로 한 세션(다른 문서 · 암호를 넣지 않음): 다시 알려 와도 무시한다(15초마다 다시 묻지 않게)
  views: new Set(), // 상태가 바뀌면 다시 그릴 것(설정 창의 줄 · 상태 표시)
  at: '', // 마지막으로 맞춘 문서의 수정 시각 · held: 임시본을 어떻게 할지 고른 뒤에 기억한 방에 잇는다
  held: false,
  noted: false, // 이 방에서 편집을 켤 때 함께 편집한다고 알렸다(p2pEditNote)
  viaLink: false, // 공유 링크(#p2p=)로 들어왔다: 상대 문서로 바꿀지 다시 묻지 않는다(p2pOnHello)
}

// ---- secp256k1 · BIP-340 서명(Nostr 이벤트) ----
const SECP_P = 2n ** 256n - 0x1000003d1n
const SECP_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n
const SECP_G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n]
const secpMod = (a, m = SECP_P) => { const r = a % m; return r >= 0n ? r : r + m }
function secpInv(a, m = SECP_P) {
  let lm = 1n, hm = 0n, low = secpMod(a, m), high = m
  while (low > 1n) { const r = high / low; [lm, hm] = [hm - lm * r, lm]; [low, high] = [high - low * r, low] }
  return secpMod(lm, m)
}
function secpDbl(p) {
  if (!p || p[1] === 0n) return null
  const [x, y] = p, l = secpMod(3n * x * x * secpInv(2n * y)), x3 = secpMod(l * l - 2n * x)
  return [x3, secpMod(l * (x - x3) - y)]
}
function secpAdd(p, q) {
  if (!p) return q
  if (!q) return p
  if (p[0] === q[0]) return secpMod(p[1] + q[1]) === 0n ? null : secpDbl(p)
  const l = secpMod((q[1] - p[1]) * secpInv(q[0] - p[0])), x3 = secpMod(l * l - p[0] - q[0])
  return [x3, secpMod(l * (p[0] - x3) - p[1])]
}
function secpMul(k, p = SECP_G) { let r = null, a = p; for (k = secpMod(k, SECP_N); k > 0n; k >>= 1n) { if (k & 1n) r = secpAdd(r, a); a = secpDbl(a) } return r }
function secpPow(b, e, m = SECP_P) { let r = 1n; b = secpMod(b, m); for (; e > 0n; e >>= 1n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m } return r }
/** x좌표 → 짝수 y의 점(BIP-340 lift_x). 곡선 위가 아니면 null */
function secpLift(x) {
  if (x >= SECP_P) return null
  const c = secpMod(x * x * x + 7n), y = secpPow(c, (SECP_P + 1n) / 4n)
  return secpMod(y * y) === c ? [x, y & 1n ? SECP_P - y : y] : null
}
const p2pHex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('')
const p2pUnhex = (s) => Uint8Array.from(s.match(/../g) || [], (b) => parseInt(b, 16))
const p2pBig = (u8) => BigInt('0x' + (p2pHex(u8) || '0'))
const p2pB32 = (n) => p2pUnhex(n.toString(16).padStart(64, '0'))
const p2pCat = (...a) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of a) { out.set(x, o); o += x.length } return out }
const p2pSha = async (u8) => new Uint8Array(await crypto.subtle.digest('SHA-256', u8))
async function p2pTagged(tag, ...parts) { const t = await p2pSha(encUtf8(tag)); return p2pSha(p2pCat(t, t, ...parts)) }
/** BIP-340 서명: 비밀 키 sk(32바이트) · 메시지 m(32바이트) → 64바이트 */
async function schnorrSign(sk, m, aux = crypto.getRandomValues(new Uint8Array(32))) {
  const d0 = p2pBig(sk)
  if (d0 <= 0n || d0 >= SECP_N) throw new Error('bad key')
  const P = secpMul(d0), d = P[1] & 1n ? SECP_N - d0 : d0, px = p2pB32(P[0])
  const t = p2pB32(d)
  const ah = await p2pTagged('BIP0340/aux', aux)
  for (let i = 0; i < 32; i++) t[i] ^= ah[i]
  const k0 = secpMod(p2pBig(await p2pTagged('BIP0340/nonce', t, px, m)), SECP_N)
  if (k0 === 0n) throw new Error('bad nonce')
  const R = secpMul(k0), k = R[1] & 1n ? SECP_N - k0 : k0, rx = p2pB32(R[0])
  const e = secpMod(p2pBig(await p2pTagged('BIP0340/challenge', rx, px, m)), SECP_N)
  return p2pCat(rx, p2pB32(secpMod(k + e * d, SECP_N)))
}
/** BIP-340 확인(시험에서 서명을 견준다) */
async function schnorrVerify(pk, m, sig) {
  const P = secpLift(p2pBig(pk)), r = p2pBig(sig.subarray(0, 32)), s = p2pBig(sig.subarray(32))
  if (!P || r >= SECP_P || s >= SECP_N) return false
  const e = secpMod(p2pBig(await p2pTagged('BIP0340/challenge', sig.subarray(0, 32), pk, m)), SECP_N)
  const R = secpAdd(secpMul(s), secpMul(SECP_N - e, P))
  return !!R && !(R[1] & 1n) && R[0] === r
}
/** 세션마다 새 Nostr 키 */
function nostrKeys() {
  for (;;) {
    const sk = crypto.getRandomValues(new Uint8Array(32)), d = p2pBig(sk)
    if (d > 0n && d < SECP_N) return { sk, pk: p2pHex(p2pB32(secpMul(d)[0])) }
  }
}
/** NIP-01 이벤트: id = sha256([0, pubkey, created_at, kind, tags, content]), sig = BIP-340(id) */
async function nostrSign(keys, kind, tags, content) {
  const created_at = Math.floor(Date.now() / 1000)
  const id = p2pHex(await p2pSha(encUtf8(JSON.stringify([0, keys.pk, created_at, kind, tags, content]))))
  return { id, pubkey: keys.pk, created_at, kind, tags, content, sig: p2pHex(await schnorrSign(keys.sk, p2pUnhex(id))) }
}

// ---- 방 코드 · 신호 ----
const P2P_ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ' // 헷갈리는 0 · 1 · I · O를 뺀 32글자
const p2pNormCode = (s) => str(s).toUpperCase().replace(/[^0-9A-Z]/g, '')
function p2pNewCode() { const b = crypto.getRandomValues(new Uint8Array(12)); return Array.from(b, (x) => P2P_ABC[x & 31]).join('') }
const p2pShowCode = (c) => c.replace(/(.{4})(?=.)/g, '$1-')
const p2pValidCode = (c) => c.length === 12 && [...c].every((x) => P2P_ABC.includes(x))
/** 방 코드 → { key(AES-GCM), topic(릴레이가 보는 표시) }. PBKDF2라 릴레이에서 본 표시로 코드를 되짚기 어렵다 */
async function p2pRoomKeys(code) {
  const base = await crypto.subtle.importKey('raw', encUtf8('offidia-p2p:' + code), 'PBKDF2', false, ['deriveBits'])
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encUtf8('offidia-p2p-room-v1'), iterations: 200000 }, base, 384))
  return { key: await crypto.subtle.importKey('raw', bits.subarray(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']), topic: p2pHex(bits.subarray(32, 48)) }
}
const p2pRelays = () => { const l = lsGet(P2P_RELAY_KEY, null); return Array.isArray(l) && l.length ? l.filter((u) => /^(wss?:\/\/|local:)/.test(u)) : P2P_RELAYS }
/**
 * 신호 통로: 방의 다른 기기들과 작은 JSON을 주고받는다(방 키로 암호화). onMsg(메시지). → { send(obj), close(), relays() }
 * 릴레이마다 웹소켓 하나(끊기면 다시 잇는다), 'local:'은 BroadcastChannel
 */
function p2pSignal(room, onMsg) {
  const keys = nostrKeys(), seen = new Set(), conns = [], since = Math.floor(Date.now() / 1000) - 30
  let closed = false
  const accept = async (content) => {
    try {
      const raw = encUnB64(content)
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12), additionalData: encUtf8('offidia-p2p-signal') }, room.key, raw.subarray(12))
      const msg = JSON.parse(encText(new Uint8Array(pt)))
      if (isObj(msg) && typeof msg.t === 'string' && msg.from !== P2P.me && (!msg.at || Math.abs(Date.now() - msg.at) < 120000)) onMsg(msg)
    } catch { /* 다른 방(표시 충돌) · 깨진 글: 버린다 */ }
  }
  for (const url of p2pRelays()) {
    if (url.startsWith('local:')) {
      const bc = new BroadcastChannel('offidia-p2p:' + url.slice(6) + ':' + room.topic)
      bc.onmessage = (e) => { if (isObj(e.data) && typeof e.data.content === 'string') void accept(e.data.content) }
      conns.push({ url, send: (ev) => bc.postMessage({ content: ev.content }), close: () => bc.close(), up: () => true })
      continue
    }
    const c = { url, ws: null, queue: [], tries: 0, up: () => !!c.ws && c.ws.readyState === 1 }
    const open = () => {
      if (closed) return
      let ws
      try { ws = new WebSocket(url) } catch { return }
      c.ws = ws
      ws.onopen = () => { c.tries = 0; ws.send(JSON.stringify(['REQ', 'offidia', { kinds: [P2P_KIND], '#x': [room.topic], since }])); for (const m of c.queue.splice(0)) ws.send(m); p2pPaint() }
      ws.onmessage = (e) => {
        let m
        try { m = JSON.parse(e.data) } catch { return }
        if (!Array.isArray(m) || m[0] !== 'EVENT' || !isObj(m[2])) return
        const ev = m[2]
        if (seen.has(ev.id) || ev.pubkey === keys.pk || ev.kind !== P2P_KIND || typeof ev.content !== 'string') return
        seen.add(ev.id); if (seen.size > 500) seen.delete(seen.values().next().value)
        void accept(ev.content)
      }
      ws.onclose = () => { if (c.ws === ws) c.ws = null; p2pPaint(); if (!closed) setTimeout(open, Math.min(30000, 1000 * 2 ** c.tries++)) }
      ws.onerror = () => {}
    }
    c.send = (ev) => { const s = JSON.stringify(['EVENT', ev]); if (c.up()) c.ws.send(s); else { c.queue.push(s); if (c.queue.length > 20) c.queue.shift() } }
    c.close = () => { try { c.ws && c.ws.close() } catch { /* 무시 */ } }
    conns.push(c)
    open()
  }
  return {
    async send(obj) {
      if (closed) return
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encUtf8('offidia-p2p-signal') }, room.key, encUtf8(JSON.stringify({ ...obj, from: P2P.me, at: Date.now() }))))
      const content = encB64(p2pCat(iv, ct))
      const ev = conns.some((c) => !c.url.startsWith('local:')) ? await nostrSign(keys, P2P_KIND, [['x', room.topic]], content) : { content }
      for (const c of conns) c.send(ev)
    },
    close() { closed = true; for (const c of conns) c.close() },
    relays: () => conns.map((c) => ({ url: c.url, up: c.up() })),
  }
}

// ---- 방에 들어가기 · 나가기 ----
function p2pDevice() {
  let d = lsGet(P2P_DEV_KEY, null)
  if (typeof d !== 'string' || d.length < 8) { d = uid('d'); lsSet(P2P_DEV_KEY, d) }
  return d
}
function p2pDeviceName() {
  const ua = navigator.userAgent, os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac/.test(ua) ? 'macOS' : /Win/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : ''
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  return [os, br].filter(Boolean).join(' · ') || tt('기기')
}
const p2pAvailable = () => typeof RTCPeerConnection === 'function' && encAvailable()
/** 방에 들어간다(만든 방도 같다). joined: 코드를 넣고 들어왔다 — 다른 문서가 열린 기기와 이어지면 이쪽이 바꿀지 정한다 */
async function p2pStart(code, joined = false, { link = false } = {}) {
  code = p2pNormCode(code)
  if (!p2pValidCode(code)) throw new Error(tt('방 코드가 올바르지 않습니다'))
  if (!p2pAvailable()) throw new Error(tt('이 브라우저(또는 http 주소)에서는 기기 간 동기화를 쓸 수 없습니다'))
  p2pStop(false)
  Object.assign(P2P, { code, joined, me: uid('s'), dev: p2pDevice(), state: 'waiting', err: '', docId: S.doc.docId, skip: new Set(), noted: false, viaLink: link, held: false, at: '' })
  lsSet(P2P_ROOM_KEY(), { code, on: true })
  const room = await p2pRoomKeys(code)
  if (P2P.code !== code) return
  P2P.sig = p2pSignal(room, p2pOnSignal)
  P2P.room = room
  void P2P.sig.send({ t: 'here', dev: P2P.dev })
  clearInterval(P2P.timer)
  P2P.timer = setInterval(() => { if (P2P.sig && ![...P2P.peers.values()].some((p) => p.state === 'ready')) void P2P.sig.send({ t: 'here', dev: P2P.dev }) }, 15000) // 아무와도 잇지 못했으면 가끔 다시 알린다
  p2pPaint()
}
/** 방에서 나간다. forget: 이 문서의 방 기억도 지운다(다음에 열 때 다시 잇지 않는다) */
function p2pStop(forget = true) {
  clearInterval(P2P.timer)
  for (const p of P2P.peers.values()) p2pDrop(p, true)
  P2P.peers.clear()
  if (P2P.sig) P2P.sig.close()
  Object.assign(P2P, { sig: null, room: null, code: '', state: 'off', joined: false })
  if (forget) lsSet(P2P_ROOM_KEY(), null)
  p2pPaint()
}
/** 부팅 뒤: 이 문서에 기억한 방이 있으면 조용히 다시 잇는다. 주소에 #p2p=코드가 있으면 들어갈지 묻는다 */
async function p2pBoot(linkCode, drafted = false) {
  if (!P2P.booted) {
    P2P.booted = true
    changeHooks.push(p2pOnChange)
    document.addEventListener('input', () => { P2P.lastInput = Date.now() }, true)
    document.addEventListener('compositionstart', () => { P2P.composing = true }, true)
    document.addEventListener('compositionend', () => { P2P.composing = false; P2P.lastInput = Date.now() }, true)
  }
  if (window.offidiaMobile && !p2pAvailable()) return
  if (linkCode) {
    try { history.replaceState(history.state, '', location.pathname + location.search) } catch { /* file:// 등 */ } // 다시 열 때 또 묻지 않게
    const code = p2pNormCode(linkCode)
    // 공유받은 링크: 한 번만 묻는다. 들어가면 공유한 기기의 문서가 이 페이지에 열린다(다른 문서여도 다시 묻지 않는다 — p2pOnHello)
    if (p2pValidCode(code) && (await modal({ title: tt('공유받은 문서'), body: tt('공유받은 방({code})에 들어가, 공유한 기기의 문서를 이 페이지에서 함께 편집할까요?', { code: p2pShowCode(code) }),
      actions: [{ label: tt('취소'), value: false }, { label: tt('들어가기'), value: true, primary: true }] }))) {
      try { await p2pStart(code, true, { link: true }) } catch (err) { toast(err.message, 5000) }
      return
    }
  }
  // 저장하지 못한 임시본이 남아 있다: 지금 이으면 맞춘 내용이 임시본을 덮는다. 복구하거나 버린 뒤에 잇는다(p2pAfterDraft)
  // 큰 임시본은 IndexedDB에서 읽는 중이다(약속 — browser-draft.js): 물을 것이 있는지 알 때까지 기다린다
  if (await drafted) { P2P.held = true; return }
  if (!P2P.code) await p2pRejoin() // 기다리는 사이 사용자가 방을 열었거나 들어갔으면 그대로
}
function p2pAfterDraft() { if (P2P.held) { P2P.held = false; setTimeout(() => { if (!P2P.code) void p2pRejoin() }, 0) } } // 복구한 문서를 화면에 놓은 다음에
/** 이 문서에 기억한 방에 다시 들어간다 */
async function p2pRejoin() {
  const r = lsGet(P2P_ROOM_KEY(), null)
  if (isObj(r) && r.on && typeof r.code === 'string' && p2pAvailable()) { try { await p2pStart(r.code, false) } catch { /* 다음에 */ } }
}

/** 방에 든 채 문서를 다른 곳(파일 · 클라우드 · 임시본)에서 불러왔다. 마지막으로 맞춘 것보다 옛 상태면 거기 없는 내용이 지운 것으로
 *  전해지지 않게 방에 다시 들어가 처음처럼 합친다. 아니면 바뀐 것을 보낸다 */
function p2pDocLoaded() {
  if (!P2P.code || P2P.docId !== S.doc.docId) return
  if (P2P.at && docBorn(S.doc) < P2P.at) void p2pStart(P2P.code, P2P.joined, { link: P2P.viaLink }).catch((err) => console.warn('[offidia] 방에 다시 들어가지 못함', err))
  else p2pOnChange()
}

// ---- 기기 하나와의 연결(WebRTC) ----
const p2pLess = (a, b) => (a.dev === b.dev ? a.me < b.me : a.dev < b.dev) // 리더: 기기 id(같은 브라우저의 두 탭이면 세션 id)가 작은 쪽
function p2pOnSignal(msg) {
  if (!P2P.sig || typeof msg.from !== 'string' || P2P.skip.has(msg.from)) return
  if (msg.to && msg.to !== P2P.me) return
  let p = P2P.peers.get(msg.from)
  if (msg.t === 'here') {
    if (!msg.to) void P2P.sig.send({ t: 'here', dev: P2P.dev, to: msg.from }) // 새로 온 기기에 나도 있다고
    if (p && p.state !== 'closed') return
    p = p2pPeer(msg.from, str(msg.dev))
    if (p2pLess({ dev: P2P.dev, me: P2P.me }, { dev: p.dev, me: p.id })) void p2pOffer(p) // 기기 id가 작은 쪽이 먼저 부른다
    return
  }
  if (msg.t === 'offer' && typeof msg.sdp === 'string') {
    if (p && p.state !== 'closed' && p.pc.signalingState !== 'stable') return
    if (p) p2pDrop(p, true)
    p = p2pPeer(msg.from, str(msg.dev))
    void p2pAnswer(p, msg.sdp)
    return
  }
  if (msg.t === 'answer' && typeof msg.sdp === 'string' && p && p.pc.signalingState === 'have-local-offer') {
    p.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp }).catch((err) => p2pFail(p, err))
  }
}
function p2pPeer(id, dev) {
  const pc = new RTCPeerConnection({ iceServers: P2P_ICE })
  const p = { id, dev, name: '', pc, dc: null, state: 'connecting', parts: new Map(), sendQ: Promise.resolve(), inQ: Promise.resolve(),
    hello: null, readyMe: false, readyThem: null, leader: false, base: null, baseHash: '', inflight: null, echo: new Map(), noop: 0, at: '', assets: new Set(), saveTimer: 0, timeout: 0 }
  p.leader = p2pLess({ dev: P2P.dev, me: P2P.me }, { dev, me: id })
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') p2pDrop(p) }
  pc.ondatachannel = (e) => p2pChannel(p, e.channel)
  p.timeout = setTimeout(() => { if (p.state === 'connecting') p2pFail(p, new Error(tt('연결 시간이 지났습니다'))) }, 25000)
  P2P.peers.set(id, p)
  p2pPaint()
  return p
}
/** ICE 후보를 다 모은 SDP(조각 후보를 따로 보내지 않는다 — 릴레이 메시지를 줄인다) */
async function p2pGathered(pc) {
  if (pc.iceGatheringState !== 'complete') {
    await new Promise((r) => { const t = setTimeout(r, 3000); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); r() } }) })
  }
  return pc.localDescription.sdp
}
async function p2pOffer(p) {
  try {
    p2pChannel(p, p.pc.createDataChannel('offidia', { ordered: true }))
    await p.pc.setLocalDescription(await p.pc.createOffer())
    await P2P.sig.send({ t: 'offer', to: p.id, dev: P2P.dev, sdp: await p2pGathered(p.pc) })
  } catch (err) { p2pFail(p, err) }
}
async function p2pAnswer(p, sdp) {
  try {
    await p.pc.setRemoteDescription({ type: 'offer', sdp })
    await p.pc.setLocalDescription(await p.pc.createAnswer())
    await P2P.sig.send({ t: 'answer', to: p.id, dev: P2P.dev, sdp: await p2pGathered(p.pc) })
  } catch (err) { p2pFail(p, err) }
}
function p2pFail(p, err) { console.warn('[offidia] 기기 연결 실패', err); P2P.err = String((err && err.message) || err); p2pDrop(p) }
function p2pDrop(p, quiet = false) {
  if (p.state === 'closed') return
  const was = p.state
  p.state = 'closed'
  clearTimeout(p.timeout)
  if (p.saveTimer) { clearTimeout(p.saveTimer); void p2pBaseSave(p) }
  try { if (p.dc && p.dc.readyState === 'open') p.dc.send(JSON.stringify({ t: 'bye' })) } catch { /* 무시 */ }
  try { p.pc.close() } catch { /* 무시 */ }
  P2P.peers.delete(p.id)
  if (!quiet && was === 'ready') toast(tt('{name}과(와)의 연결이 끊겼습니다', { name: p.name || tt('기기') }), 3000)
  p2pPaint()
}
function p2pChannel(p, dc) {
  p.dc = dc
  dc.bufferedAmountLowThreshold = 1 << 20
  dc.onopen = () => { if (p.state !== 'connecting') return; clearTimeout(p.timeout); p.state = 'open'; p2pPaint(); p2pSend(p, p2pHello()) }
  dc.onclose = () => p2pDrop(p)
  dc.onmessage = (e) => {
    let m
    try { m = JSON.parse(e.data) } catch { return }
    if (m && m.t === '~') { // 조각: 다 모이면 하나로
      let a = p.parts.get(m.id)
      if (!a) p.parts.set(m.id, (a = []))
      a[m.i] = m.s
      if (a.filter((x) => x != null).length < m.n) return
      p.parts.delete(m.id)
      try { m = JSON.parse(a.join('')) } catch { return }
    }
    p.inQ = p.inQ.then(() => p2pOnMessage(p, m)).catch((err) => { console.error('[offidia] 기기 동기화 오류', err); P2P.err = String(err.message || err); p2pPaint() })
  }
  if (dc.readyState === 'open') dc.onopen() // 받은 채널은 이미 열려 있을 수 있다
}
/** 보내기: 큰 메시지는 조각으로, 채널에 쌓인 것이 많으면 기다린다 */
function p2pSend(p, obj) {
  p.sendQ = p.sendQ.then(async () => {
    const dc = p.dc
    if (!dc || dc.readyState !== 'open') return
    const s = JSON.stringify(obj), parts = []
    if (s.length <= P2P_CHUNK) parts.push(s)
    else { const id = uid('m'), n = Math.ceil(s.length / P2P_CHUNK); for (let i = 0; i < n; i++) parts.push(JSON.stringify({ t: '~', id, i, n, s: s.slice(i * P2P_CHUNK, (i + 1) * P2P_CHUNK) })) }
    for (const x of parts) {
      if (dc.bufferedAmount > 1 << 22) await new Promise((r) => { dc.addEventListener('bufferedamountlow', r, { once: true }); setTimeout(r, 5000) })
      if (dc.readyState !== 'open') return
      dc.send(x)
    }
  }).catch((err) => console.warn('[offidia] 기기에 보내지 못함', err))
  return p.sendQ
}

// ---- 인사 · 암호 · 문서 확인 ----
function p2pHello() {
  return { t: 'hello', v: 1, dev: P2P.dev, name: p2pDeviceName(), doc: S.doc.docId, title: S.doc.title, n: S.doc.pages.length, joined: P2P.joined, app: APP_VERSION, fresh: DOC_STARTER.has(S.doc),
    enc: ENC.key ? { salt: encB64(ENC.salt), iter: ENC.iter, iv: encB64(ENC.check.iv), ct: encB64(ENC.check.ct) } : null }
}
async function p2pOnMessage(p, m) {
  if (p.state === 'closed' || !isObj(m)) return
  switch (m.t) {
    case 'hello': return p2pOnHello(p, m)
    case 'ready': p.readyThem = m; return p2pMaybeStart(p)
    case 'want-all': return p2pSendAll(p)
    case 'all': return p.wantAll ? p2pOnAll(p, m) : undefined // 달라고 한 적이 없으면 받지 않는다
    case 'asset': if (typeof m.k === 'string' && validAssetData(str(m.v)) && (p.state === 'ready' || p.wantAll)) { S.doc.assets[m.k] = m.v; p.assets.add(m.k) } return
    case 'push': case 'sync':
      if (P2P.docId !== S.doc.docId) { p2pStop(false); return } // 그 사이 다른 문서를 열었다: 섞지 않는다
      await p2pIdle()
      return m.t === 'push' ? p2pOnPush(p, m) : p2pOnSync(p, m)
    case 'other-doc': toast(tt('{name}에는 다른 문서가 열려 있어 잇지 않았습니다', { name: p.name || tt('기기') }), 5000); return p2pSkip(p, '')
    case 'skip': return p2pSkip(p, '')
    case 'bye': return p2pDrop(p)
  }
}
/** 이 세션과는 이번에 잇지 않는다. tell: 저쪽에도 알릴 메시지('skip' 조용히 · 'other-doc' 알림) — 저쪽도 다시 부르지 않게 */
function p2pSkip(p, tell = 'skip') {
  P2P.skip.add(p.id)
  if (tell) p2pSend(p, { t: tell })
  void p.sendQ.then(() => p2pDrop(p, true))
}
async function p2pOnHello(p, m) {
  p.hello = m; p.name = str(m.name).slice(0, 60); p.dev = str(m.dev) || p.dev
  p.leader = p2pLess({ dev: P2P.dev, me: P2P.me }, { dev: p.dev, me: p.id })
  const who = p.name || tt('기기')
  // 정하는 쪽: 코드를 넣고 들어온 쪽(둘 다 그렇거나 둘 다 아니면 따르는 쪽). 서로 정하면 엇갈린다(암호를 맞바꾸거나 문서를 맞바꾼다)
  const iDecide = P2P.joined === !!m.joined ? !p.leader : P2P.joined
  const locked = isObj(m.enc) && encKid(m.enc.salt, m.enc.iter) !== ENC.kid
  // 다른 문서: 정하는 쪽이 바꿀지 묻는다(둘 다 방을 기억해 다시 이은 것이면 잇지 않는다). 상대 문서가 잠겨 있으면 받기 전에 암호부터
  if (m.doc !== S.doc.docId) {
    if (!P2P.joined && !m.joined) { p2pSkip(p, 'other-doc'); return }
    if (!iDecide) return // 저쪽이 묻는다
    // 방의 여러 기기가 같은 문서를 열고 있으면 한 번만 묻는다: 처음 물은 기기에서 받고, 나머지는 바꾼 뒤 다시 인사한다(p2pOnAll)
    const first = !P2P.deciding
    if (first) {
      P2P.deciding = (async () => {
        // 공유 링크로 들어왔고 이 페이지가 파일 · 클라우드에 이어져 있지 않다: 들어갈 때 이미 물었다(바뀐 문서가 어디에 덮어 쓰이지도 않는다)
        const yes = (P2P.viaLink && !F.handle && !cloudLink()) || await modal({ title: tt('다른 문서가 열린 기기'),
          body: tt('{name}에는 다른 문서 “{title}”(페이지 {n}개)가 열려 있습니다. 이 기기의 문서를 그 문서로 바꿀까요? 지금 문서는 실행 취소로 되돌릴 수 있지만, 연결된 파일에는 바뀐 문서가 저장됩니다.',
            { name: who, title: str(m.title) || tt('제목 없음'), n: m.n | 0 }),
          actions: [{ label: tt('잇지 않기'), value: false }, { label: tt('상대 문서로 바꾸기'), value: true, primary: true }] })
        if (!yes) return false
        if (isObj(m.enc)) { p.encNext = await p2pAskKey(m.enc, who); if (!p.encNext) return false }
        return true
      })()
    }
    const yes = await P2P.deciding
    if (!yes || p.state === 'closed') { if (first) P2P.deciding = null; p2pSkip(p, 'other-doc'); return }
    if (first) { p.wantAll = true; p2pSend(p, { t: 'want-all' }) }
    return
  }
  // 같은 문서인데 한쪽이 손대지 않은 시작 문서다: 합치면 지운 시작 페이지가 되살아난다. 그쪽이 상대의 문서를 통째로 받는다(둘 다면 정하는 쪽이)
  const fresh = DOC_STARTER.has(S.doc)
  if (fresh && (!m.fresh || iDecide)) {
    if (p.wantAll) return
    if (isObj(m.enc)) { p.encNext = await p2pAskKey(m.enc, who); if (!p.encNext || p.state === 'closed') { p2pSkip(p); return } }
    p.wantAll = true; p2pSend(p, { t: 'want-all' })
    return
  }
  if (m.fresh) return // 저쪽이 받아 간 뒤 다시 인사한다
  // 잠근 문서: 상대가 잠겨 있고 키가 다르면 상대의 암호를 묻는다. 둘 다 잠겨 있으면 정하는 쪽만
  if (locked && (!ENC.key || iDecide)) {
    const k = await p2pAskKey(m.enc, who)
    if (!k || p.state === 'closed') { p2pSkip(p); return }
    await encUse(k.key, k.salt, k.iter)
    touched(null) // 같은 암호로 다시 저장
  }
  await p2pReady(p)
}
/** 상대 문서의 암호를 묻는다(그 문서의 확인 암호문으로 맞는지 본다). → { key, salt, iter } | null */
async function p2pAskKey(enc, who) {
  const salt = encUnB64(enc.salt), iv = encUnB64(enc.iv), ct = encUnB64(enc.ct)
  let key = null
  const pass = await encPassDialog({ title: tt('잠긴 문서와 잇기'), ok: tt('잇기'),
    desc: tt('{name}의 문서는 암호로 잠겨 있습니다. 그 암호를 넣으면 이 기기의 문서도 같은 암호로 잠가 저장합니다.', { name: who }),
    check: async (pw) => { const k = await encDerive(pw, salt, enc.iter); try { await encUnseal(k, iv, ct, 'offidia-check') } catch { return tt('암호가 맞지 않습니다') } key = k; return null } })
  return pass && key ? { key, salt, iter: enc.iter } : null
}
/** 같은 문서 · 같은 키임을 알린다(기준 id와 함께) */
async function p2pReady(p) {
  const b = await p2pBaseLoad(p)
  p.base = b ? b.snap : null; p.baseHash = b ? b.hash : ''
  p.readyMe = true
  p2pSend(p, { t: 'ready', kid: ENC.kid, base: p.baseHash, doc: S.doc.docId, assets: Object.keys(S.doc.assets) })
  return p2pMaybeStart(p)
}
async function p2pMaybeStart(p) {
  const r = p.readyThem
  if (!p.readyMe || !r || p.state === 'ready') return
  if (r.doc !== S.doc.docId) return
  if (r.kid !== ENC.kid) return // 저쪽이 암호를 넣는 중: 넣으면 다시 ready가 온다
  for (const k of Array.isArray(r.assets) ? r.assets : []) p.assets.add(k)
  if (!p.baseHash || r.base !== p.baseHash) p.base = null // 기준이 서로 다르다: 처음 잇는 것처럼
  p.state = 'ready'
  P2P.state = 'connected'
  toast(tt('{name}과(와) 이어졌습니다', { name: p.name || tt('기기') }), 3000)
  p2pPaint()
  if (!p.leader) p2pPush(p, true)
}
/** 다른 문서를 통째로 보낸다(자산 먼저) */
async function p2pSendAll(p) {
  const d = syncStripped(S.doc)
  for (const k of docAssetKeys(d)) { p2pSend(p, { t: 'asset', k, v: d.assets[k] }); p.assets.add(k) }
  p2pSend(p, { t: 'all', doc: docText(S.doc, true) })
}
async function p2pOnAll(p, m) {
  const doc = parseDocText(str(m.doc), S.doc.assets)
  if (!doc) { toast(tt('받은 문서를 읽을 수 없습니다'), 5000); p2pDrop(p, true); return }
  endRun(); checkpoint()
  doc.assets = { ...S.doc.assets, ...doc.assets }
  lsSet(P2P_ROOM_KEY(), null) // 바꾸기 전 문서는 이 방을 잊는다(나중에 그 문서를 열어도 이 방에 다시 들어가지 않게)
  if (p.encNext) await encUse(p.encNext.key, p.encNext.salt, p.encNext.iter) // 받은 문서는 보낸 기기의 잠금을 따른다
  else encDrop()
  p.encNext = null
  S.doc = doc
  DRAFT.noBase = true // 이 HTML 파일에서 온 문서가 아니다: 임시본을 파일과 견주지 않는다(browser-draft.js)
  if (!pageById(S.pageId)) S.pageId = S.doc.home
  P2P.joined = false
  P2P.docId = doc.docId
  p.wantAll = false
  if (p.hello) p.hello.fresh = false // 이제 같은 내용이다
  lsSet(P2P_ROOM_KEY(), { code: P2P.code, on: true }) // 바뀐 문서의 방으로 기억
  touched(null)
  renderAll()
  toast(tt('{name}의 문서로 바꿨습니다', { name: p.name || tt('기기') }), 4000)
  P2P.deciding = null
  for (const q of [...P2P.peers.values()]) if (q.state === 'open') { p2pSend(q, p2pHello()); if (q.hello && q.hello.doc === S.doc.docId) await p2pOnHello(q, q.hello) } // 방의 다른 기기에도 다시 인사
}

// ---- 문서 사진(스냅샷)과 차이 ----
/** 지금 문서를 맞추기 단위로: 페이지마다 JSON 글, 차례, 문서 필드(modified는 빼고) */
function p2pSnapNow() {
  const raw = JSON.parse(docText(S.doc, true))
  p2pPlain(raw)
  const pages = new Map()
  for (const pg of raw.pages) pages.set(pg.id, JSON.stringify(pg))
  const { pages: _p, format: _f, version: _v, modified: _m, assets: _a, ...meta } = raw
  return { order: raw.pages.map((x) => x.id), pages, meta: JSON.stringify(meta) }
}
/** 날짜 멘션(<time data-date>)의 글자를 날짜 값으로: 글자는 기기마다 자기 언어로 다시 쓰므로(mention-date.js) 견주면 고치지 않아도 늘 다르다.
 *  받은 쪽은 normalizeDoc이 그 기기의 언어로 되돌린다. HTML이 담기는 자리만 고친다(코드 블록 · 속성의 글은 사용자가 쓴 그대로) */
function p2pPlain(v, html = false) {
  if (!v || typeof v !== 'object') return v
  for (const k of Object.keys(v)) {
    const x = v[k], on = html || k === 'html' || k === 'caption' || k === 'rows'
    if (typeof x === 'string') { if (on && x.includes('<time')) v[k] = x.replace(/(<time\b[^>]*\bdata-date="([^"]*)"[^>]*>)[^<]*(<\/time>)/g, '$1$2$3') } else if (x && typeof x === 'object') p2pPlain(x, on)
  }
  return v
}
/** 받은 JSON 글도 같은 모양으로(옛 버전의 기기는 글자를 그대로 보낸다) */
const p2pPlainText = (s) => (typeof s === 'string' && s.includes('<time') ? JSON.stringify(p2pPlain(JSON.parse(s))) : s)
const p2pPlainMsg = (m) => {
  for (const k of ['pages', 'removed']) if (Array.isArray(m[k])) m[k] = m[k].map((x) => (Array.isArray(x) ? x.map((s, i) => (i ? p2pPlainText(s) : s)) : x))
  m.meta = Array.isArray(m.meta) ? m.meta.map(p2pPlainText) : p2pPlainText(m.meta)
  return m
}
const p2pSnapHash = (s) => (s ? cyrb53(s.order.join(',') + '\n' + s.meta + '\n' + s.order.map((id) => s.pages.get(id)).join('\n')).toString(36) : '')
const p2pSnapClone = (s) => ({ order: s.order.slice(), pages: new Map(s.pages), meta: s.meta })
/** 그 페이지들 · 문서 필드가 쓰는 자산 중 상대에게 없는 것을 먼저 보낸다 */
function p2pSendAssets(p, texts) {
  const re = /"asset:([^"\\]+)"/g
  for (const s of texts) {
    let m
    re.lastIndex = 0
    while ((m = re.exec(s))) { const k = m[1]; if (!p.assets.has(k) && S.doc.assets[k]) { p.assets.add(k); p2pSend(p, { t: 'asset', k, v: S.doc.assets[k] }) } }
  }
}

// ---- 3방향 병합 ----
const p2pJ = (v) => (v === undefined ? undefined : JSON.stringify(v))
/** 값 하나: 한쪽만 바뀌었으면 그쪽, 둘 다 바뀌었으면 y(preferY) 또는 x */
function p2pPick(b, x, y, preferY, hasBase) {
  const sx = p2pJ(x), sy = p2pJ(y)
  if (sx === sy) return x
  if (hasBase) { const sb = p2pJ(b); if (sx === sb) return y; if (sy === sb) return x }
  return preferY ? y : x
}
/** id가 있는 객체들의 목록(블록 · 휴지통 · 템플릿 · 버전 기록): 내용은 id마다 3방향, 지우기와 고치기가 겹치면 고친 것, 차례는 바꾼 쪽(둘 다면 preferY 쪽)에 새 것을 끼운다 */
function p2pMergeList(B, X, Y, preferY) {
  const hasBase = Array.isArray(B), bm = new Map((B || []).map((b) => [b.id, b])), xm = new Map(X.map((b) => [b.id, b])), ym = new Map(Y.map((b) => [b.id, b]))
  const keep = new Map()
  for (const id of new Set([...xm.keys(), ...ym.keys()])) {
    const bb = bm.get(id), xb = xm.get(id), yb = ym.get(id)
    if (xb && yb) keep.set(id, p2pPick(bb, xb, yb, preferY, !!bb))
    else if (xb) { if (!(bb && p2pJ(bb) === p2pJ(xb))) keep.set(id, xb) } // y가 지웠는데 x가 고치지 않았으면 지운다
    else if (!(bb && p2pJ(bb) === p2pJ(yb))) keep.set(id, yb)
  }
  const ids = (L) => L.filter((b) => keep.has(b.id) && bm.has(b.id)).map((b) => b.id).join('\u0001')
  const baseOrder = hasBase ? ids(B) : null, xMoved = hasBase && ids(X) !== baseOrder, yMoved = hasBase && ids(Y) !== baseOrder
  const yFirst = hasBase ? (yMoved && !xMoved) || (yMoved && xMoved && preferY) : preferY
  const prim = yFirst ? Y : X, sec = yFirst ? X : Y
  const out = prim.filter((b) => keep.has(b.id)).map((b) => b.id), have = new Set(out)
  let prev = null
  for (const b of sec) {
    if (!keep.has(b.id)) continue
    if (!have.has(b.id)) { out.splice(prev == null ? 0 : out.indexOf(prev) + 1, 0, b.id); have.add(b.id) }
    prev = b.id
  }
  return out.map((id) => keep.get(id))
}
const p2pIsIdList = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && typeof x.id === 'string')
/** 객체 둘(페이지 · 문서 필드)을 키마다 합친다. blocks와 id 목록은 p2pMergeList, props(행의 속성 값)는 속성마다 */
function p2pMergeObj(b, x, y, preferY) {
  const hasBase = isObj(b), out = {}
  for (const k of new Set([...Object.keys(x), ...Object.keys(y), ...(hasBase ? Object.keys(b) : [])])) {
    const bv = hasBase ? b[k] : undefined, xv = x[k], yv = y[k]
    let v
    if ((k === 'blocks' || p2pIsIdList(xv) || p2pIsIdList(yv)) && (Array.isArray(xv) || Array.isArray(yv))) v = p2pMergeList(hasBase && Array.isArray(bv) ? bv : hasBase ? [] : null, xv || [], yv || [], preferY)
    else if (k === 'props' && isObj(xv) && isObj(yv)) v = p2pMergeObj(hasBase && isObj(bv) ? bv : null, xv, yv, preferY)
    else if (k === 'updated' || k === 'modified') v = str(xv) > str(yv) ? xv : yv
    else v = p2pPick(bv, xv, yv, preferY, hasBase)
    if (v !== undefined) out[k] = v
  }
  return out
}
/** 페이지 JSON 글 셋 → 합친 글. 기준이 없으면 나중에 고친 쪽이 이긴다 */
function p2pMergePage(bs, xs, ys, preferY) {
  if (xs === ys) return xs
  if (bs != null) { if (xs === bs) return ys; if (ys === bs) return xs }
  const x = JSON.parse(xs), y = JSON.parse(ys)
  const pref = bs == null && (x.updated || y.updated) ? str(y.updated) > str(x.updated) : preferY
  return JSON.stringify(p2pMergeObj(bs == null ? null : JSON.parse(bs), x, y, pref))
}
/** 페이지 차례: 바꾼 쪽을 따르고, 다른 쪽에만 있는 페이지를 앞 페이지 뒤에 끼운다 */
function p2pMergeOrder(B, X, Y, preferY, alive) {
  const L = (a) => a.filter((id) => alive.has(id)).map((id) => ({ id }))
  return p2pMergeList(B ? L(B) : null, L(X), L(Y), preferY).map((o) => o.id).filter((id) => alive.has(id))
}

// ---- 리더 · 따르는 쪽 ----
/** 따르는 쪽: 기준과 다른 것을 리더에게(기준 사본과 함께). first: 처음 잇는 때(기준이 없으면 모든 페이지) */
function p2pPush(p, first = false) {
  if (p.state !== 'ready' || p.leader || p.inflight) return
  const cur = P2P.snap || p2pSnapNow(), base = p.base
  const pages = [], removed = []
  for (const [id, s] of cur.pages) { const b = base ? base.pages.get(id) : null; if (b !== s && p.echo.get(id) !== s) pages.push([id, b ?? null, s]) }
  if (base) for (const [id, b] of base.pages) if (!cur.pages.has(id)) removed.push([id, b])
  const meta = !base || (base.meta !== cur.meta && p.echo.get('') !== cur.meta) ? [base ? base.meta : null, cur.meta] : null
  const order = !base || (base.order.join() !== cur.order.join() && p.echo.get(' order') !== cur.order.join()) ? [base ? base.order : null, cur.order] : null
  if (!first && !pages.length && !removed.length && !meta && !order) return
  p2pSendAssets(p, [...pages.map((x) => x[2]), cur.meta])
  p.inflight = new Map(pages.map(([id, , s]) => [id, s]))
  p.inflightMeta = meta ? cur.meta : null
  p.inflightOrder = order ? cur.order.join() : null
  p2pSend(p, { t: 'push', first, pages, removed, meta, order, at: S.doc.modified })
}
/** 리더: 따르는 쪽의 변경을 합쳐 적용하고, 합친 결과를 sync(ack)로 돌려준다 */
async function p2pOnPush(p, m) {
  if (!p.leader || p.state !== 'ready') return
  p2pPlainMsg(m)
  const cur = p2pSnapNow(), next = p2pSnapClone(cur)
  for (const [id, b, s] of Array.isArray(m.pages) ? m.pages : []) {
    if (typeof s !== 'string') continue
    const mine = next.pages.get(id)
    next.pages.set(id, mine == null ? s : p2pMergePage(b, mine, s, true))
    if (mine == null) next.order.push(id)
  }
  for (const [id, b] of Array.isArray(m.removed) ? m.removed : []) if (next.pages.get(id) === b) next.pages.delete(id) // 리더가 그 사이 고쳤으면 남긴다
  if (Array.isArray(m.meta) && typeof m.meta[1] === 'string') next.meta = p2pMergePage(m.meta[0], next.meta, m.meta[1], m.meta[0] != null || str(m.at) > str(S.doc.modified)) // 기준이 없으면 나중에 고친 문서의 제목 · 설정
  const alive = new Set(next.pages.keys())
  if (Array.isArray(m.order) && Array.isArray(m.order[1])) next.order = p2pMergeOrder(m.order[0], next.order, m.order[1], true, alive)
  for (const id of alive) if (!next.order.includes(id)) next.order.push(id)
  next.order = next.order.filter((id) => alive.has(id))
  const applied = p2pSnapHash(next) !== p2pSnapHash(cur)
  if (applied) p2pApply(next)
  // 상대(옛 버전)가 바뀐 것 없는 내용을 쉬지 않고 되풀이해 보낸다: 답을 늦춰 두 기기가 헛돌지 않게
  p.noop = !applied || p2pSnapHash(p2pSnapNow()) === p2pSnapHash(cur) ? p.noop + 1 : 0
  if (p.noop > 3) { await new Promise((r) => setTimeout(r, Math.min(5000, 250 * 2 ** (p.noop - 3)))); if (p.state !== 'ready') return }
  p2pSync(p, true)
}
/** 리더: 기준과 다른 것을 보낸다. 보낸 것이 곧 새 기준이다 */
function p2pSync(p, ack = false) {
  if (p.state !== 'ready' || !p.leader) return
  const cur = P2P.snap || p2pSnapNow(), base = p.base
  const pages = [], removed = []
  for (const [id, s] of cur.pages) if (!base || base.pages.get(id) !== s) pages.push([id, s])
  if (base) for (const id of base.pages.keys()) if (!cur.pages.has(id)) removed.push(id)
  const meta = !base || base.meta !== cur.meta ? cur.meta : null, order = !base || base.order.join() !== cur.order.join() ? cur.order : null
  if (!ack && !pages.length && !removed.length && meta == null && !order) return
  p2pSendAssets(p, [...pages.map((x) => x[1]), cur.meta])
  p2pSend(p, { t: 'sync', ack, full: !base, pages, removed, meta, order })
  p.base = cur
  p2pBaseLater(p)
}
/** 따르는 쪽: 리더의 문서를 받아 내 변경과 합친다. 기준은 리더가 보낸 것으로 */
async function p2pOnSync(p, m) {
  if (p.leader || p.state !== 'ready') return
  p2pPlainMsg(m)
  const cur = p2pSnapNow(), next = p2pSnapClone(cur), base = m.full || !p.base ? { order: [], pages: new Map(), meta: null } : p2pSnapClone(p.base)
  const fresh = !p.base || m.full
  const sent = m.ack ? p.inflight : null
  for (const [id, s] of Array.isArray(m.pages) ? m.pages : []) {
    if (typeof s !== 'string') continue
    const mine = cur.pages.get(id), b = fresh ? null : base.pages.get(id)
    if (mine == null) { if (b == null || fresh) next.pages.set(id, s) } // 내가 지운 페이지를 리더가 고쳤으면 아래 removed와 같이: 고친 것을 남긴다
    else if (b != null && mine === b) next.pages.set(id, s)
    else if (sent && sent.get(id) === mine) next.pages.set(id, s) // 내가 보낸 그대로다: 리더가 합친 결과를 받는다
    else next.pages.set(id, p2pMergePage(fresh ? null : b ?? null, mine, s, false))
    if (mine == null && !next.order.includes(id) && next.pages.has(id)) next.order.push(id)
    base.pages.set(id, s)
  }
  // 리더에 없는 내 페이지(처음 맞춘 뒤에 만들었다)는 그대로 두면 다음 push로 간다
  for (const id of Array.isArray(m.removed) ? m.removed : []) {
    if (cur.pages.get(id) === base.pages.get(id)) next.pages.delete(id)
    base.pages.delete(id)
  }
  if (typeof m.meta === 'string') {
    const sentMeta = sent && p.inflightMeta
    next.meta = cur.meta === (fresh ? null : base.meta) || sentMeta === cur.meta ? m.meta : p2pMergePage(fresh ? null : base.meta, cur.meta, m.meta, false)
    base.meta = m.meta
  } else if (fresh) base.meta = cur.meta
  const alive = new Set(next.pages.keys())
  if (Array.isArray(m.order)) {
    next.order = cur.order.join() === base.order.join() || fresh ? m.order.filter((id) => alive.has(id)) : p2pMergeOrder(base.order, cur.order, m.order, true, alive)
    base.order = m.order.slice()
  }
  for (const id of alive) if (!next.order.includes(id)) next.order.push(id)
  next.order = next.order.filter((id) => alive.has(id))
  base.order = base.order.filter((id) => base.pages.has(id))
  // 되돌려 보내지 않을 것(echo: 페이지 id → 내 글, '' 문서 필드, ' order' 차례). 내용은 같은데 이 기기와 리더가 다르게 정리하는 것(언어 · 앱 버전)을
  // 변경으로 보고 주고받으면 저장이 끝나지 않는다(이슈 #40). 여기서 다시 고치면 글이 달라지므로 그때는 보낸다.
  const got = new Set((Array.isArray(m.pages) ? m.pages : []).map((x) => x[0]))
  if (m.ack) { // 보냈는데 리더의 것이 그대로다: 리더에게는 같은 내용이다
    for (const [id, s] of sent || []) if (!got.has(id) && cur.pages.get(id) === s && base.pages.has(id) && base.pages.get(id) !== s) p.echo.set(id, s)
    if (p.inflightMeta && m.meta == null && cur.meta === p.inflightMeta) p.echo.set('', cur.meta)
    if (p.inflightOrder && !m.order && cur.order.join() === p.inflightOrder) p.echo.set(' order', p.inflightOrder)
    p.inflight = null; p.inflightMeta = null; p.inflightOrder = null
  }
  p.base = base
  const apply = p2pSnapHash(next) !== p2pSnapHash(cur)
  if (apply) {
    p2pApply(next)
    const now = p2pSnapNow() // 리더의 것을 그대로 받았는데 이 기기가 다르게 정리했다
    for (const id of got) { const s = now.pages.get(id); if (s != null && next.pages.get(id) === base.pages.get(id) && s !== base.pages.get(id)) p.echo.set(id, s) }
    if (next.meta === base.meta && now.meta !== base.meta) p.echo.set('', now.meta)
  }
  p2pBaseLater(p) // 받은 것을 화면에 놓은 다음에: 그때의 수정 시각을 기준과 함께 남긴다
  if (apply) return
  p2pPush(p) // 바뀐 것이 없어도 아직 보내지 못한 내 변경이 있으면
}
/** 합친 문서를 화면에: 실행 취소 한 번, 캐럿 · 스크롤은 그대로. 저장 대상(파일 · 클라우드)에도 저장된다 */
function p2pApply(next) {
  const meta = JSON.parse(next.meta)
  const raw = { ...meta, format: FORMAT, version: 1, docId: S.doc.docId, modified: S.doc.modified, pages: next.order.map((id) => JSON.parse(next.pages.get(id))) }
  raw.assets = S.doc.assets
  const doc = normalizeDoc(raw)
  if (!doc) return
  const caret = captureCaret(), scroll = ui.scroller ? ui.scroller.scrollTop : 0
  endRun(); checkpoint()
  S.doc = doc
  if (!pageById(S.pageId)) S.pageId = S.doc.home
  P2P.snap = null
  touched(null) // 저장 · 다른 기기에도(changeHooks)
  renderAll()
  if (ui.scroller) ui.scroller.scrollTop = scroll
  if (caret) focusEditable(caret.key, caret.offset)
}
/** 문서가 바뀔 때(changeHooks): 잠깐 모았다가 리더는 sync, 따르는 쪽은 push */
function p2pOnChange() {
  if (P2P.code && P2P.docId !== S.doc.docId) { p2pStop(false); return } // 다른 문서를 열었다(새 문서 · 불러오기): 이 방에서 나간다(방은 그 문서에 기억된 채)
  if (!P2P.code || ![...P2P.peers.values()].some((p) => p.state === 'ready')) return
  clearTimeout(P2P.changeTimer)
  P2P.changeTimer = setTimeout(() => {
    P2P.snap = p2pSnapNow()
    for (const p of P2P.peers.values()) { if (p.state !== 'ready') continue; if (p.leader) p2pSync(p); else p2pPush(p) }
    P2P.snap = null
  }, 300)
}
/** 받은 변경을 적용하기 전에: 쓰는 중이면(IME 조합 · 마지막 입력 0.7초 안) 잠깐 기다린다(최대 4초) */
async function p2pIdle() {
  const t0 = Date.now()
  while (Date.now() - t0 < 4000 && (P2P.composing || Date.now() - P2P.lastInput < 700)) await new Promise((r) => setTimeout(r, 150))
}

// ---- 기준을 이 브라우저에(IndexedDB — 잠근 문서면 암호화) ----
const p2pBaseKey = (p) => 'p2p\u001f' + S.doc.docId + '\u001f' + p.dev
/** 지금 문서는 이 기준을 담고 있다. at: 그때의 수정 시각 — 다음에 연 문서가 이보다 옛것이면(저장하지 않고 닫았다) 기준을 쓰지 않는다 */
function p2pBaseLater(p) {
  p.at = P2P.at = str(S.doc.modified)
  DOC_BORN.set(S.doc, p.at)
  clearTimeout(p.saveTimer); p.saveTimer = setTimeout(() => { p.saveTimer = 0; void p2pBaseSave(p) }, 1500)
}
async function p2pBaseSave(p) {
  if (!p.base || p.dev === P2P.dev) return // 같은 브라우저의 다른 탭: 남기지 않는다
  const s = p.base, at = p.at, hash = p2pSnapHash(s)
  const text = JSON.stringify({ order: s.order, meta: s.meta, pages: [...s.pages] })
  try { await idb('put', p2pBaseKey(p), { hash, at, enc: !!ENC.key, data: ENC.key ? await encSealDoc(text, S.doc.docId) : text }) } catch (err) { console.warn('[offidia] 동기화 기준을 남기지 못함', err) }
}
async function p2pBaseLoad(p) {
  if (p.dev === P2P.dev) return null
  try {
    const r = await idb('get', p2pBaseKey(p))
    if (!isObj(r) || typeof r.data !== 'string') return null
    if (typeof r.at !== 'string' || docBorn(S.doc) < r.at) return null // 기준을 남긴 뒤의 내용이 없는 문서다(at이 없는 옛 기록은 알 수 없다)
    let text = r.data
    if (r.enc) { const env = encEnvelope(text); if (!env || !ENC.key || encKid(env.salt, env.iter) !== ENC.kid) return null; text = await encOpenDoc(env, ENC.key) }
    const o = JSON.parse(text), snap = { order: o.order, meta: o.meta, pages: new Map(o.pages) }
    return p2pSnapHash(snap) === r.hash ? { snap, hash: r.hash } : null
  } catch { return null }
}

// ---- 화면 ----
function p2pPaint() {
  P2P.state = !P2P.code ? 'off' : [...P2P.peers.values()].some((p) => p.state === 'ready') ? 'connected' : 'waiting'
  renderStatus()
  shareBtnPaint() // 상단 바의 공유 단추(share.js)
  for (const f of P2P.views) f()
}
const p2pReadyPeers = () => [...P2P.peers.values()].filter((p) => p.state === 'ready')
/** 편집을 켤 때(enterEdit): 방에 들어가 있으면 방의 기기들과 함께 고친다는 것을 알린다 — 방에 들어갈 때마다 한 번(켜고 끌 때마다 뜨지 않게) */
function p2pEditNote() {
  if (!P2P.code || P2P.noted) return
  P2P.noted = true
  toast(p2pReadyPeers().length ? tt('방의 기기들과 이 문서를 함께 편집합니다. 고친 내용은 서로에게 곧바로 반영됩니다.')
    : tt('방의 기기들과 이 문서를 함께 편집합니다. 아직 이어진 기기가 없어, 기기가 이어지면 그때 맞춥니다.'), 5000)
}
/** 공유 링크: http(s)로 연 페이지는 그 주소, 로컬 파일(file://) · 앱에서 연 문서는 공식 페이지(P2P_WEB) — 받는 쪽은 설치 없이 브라우저로 연다 */
const p2pLink = () => (/^https?:$/.test(location.protocol) && !window.offidiaMobile ? location.origin + location.pathname : P2P_WEB) + '#p2p=' + p2pShowCode(P2P.code)
/** 설정 창이 이 분류를 보고 있을 때만, 칸에 쓰는 중이 아닐 때만 다시 그린다(연결 상태가 바뀔 때) */
function p2pWatchSettings(repaint) {
  if (P2P.stPaint === repaint) return
  P2P.views.delete(P2P.stView)
  P2P.stPaint = repaint
  P2P.stView = () => {
    const c = ST.cur
    if (!c || !c.back.isConnected || c.paint !== repaint) { P2P.views.delete(P2P.stView); P2P.stPaint = null; return }
    const a = document.activeElement
    if (c.st.page !== 'p2p' || (c.st.full && c.st.list) || c.st.q || (a && a.closest('.st-main') && a.matches('input, textarea')) || !stOnTop(c)) return // 찾기 칸에 초점이 있는 것은 괜찮다
    repaint()
  }
  P2P.views.add(P2P.stView)
}
/** 설정 › 공유와 동기화: 기기 간 동기화 · 신호 릴레이. 방 열기 · 들어가기 · 나가기는 상단 바의 공유 단추(share.js)로 옮겼다. 여기에는 그리로 가는 줄과 신호 릴레이만 */
function stP2p(repaint) {
  p2pWatchSettings(repaint)
  const ok = p2pAvailable(), n = p2pReadyPeers().length
  const now = !ok ? tt('이 브라우저(또는 http 주소)에서는 기기 간 동기화를 쓸 수 없습니다')
    : P2P.code ? (n ? tt('기기 {n}대와 동기화 중', { n }) : tt('기기 간 동기화: 다른 기기를 기다리는 중')) + ' · ' + p2pShowCode(P2P.code) : ''
  return [{ name: tt('기기 간 동기화'), rows: [
    { key: 'p2p-share', name: tt('공유'), kw: 'p2p sync webrtc device pair room join code qr link share',
      desc: h('div', null, tt('방을 열어 링크나 코드를 받은 기기와 이 문서를 실시간으로 함께 편집합니다. 공유 시작 · 코드로 들어가기 · 나가기는 위쪽 막대의 공유 단추에서 합니다.'),
        now && h('small', { class: 'p2p-now' + (ok ? '' : ' p2p-err') }, now)),
      ctl: stBtn(tt('공유 열기'), () => { if (ST.cur) ST.cur.close(); openShare() }, { primary: true }) },
  ] }, p2pRelayRows(repaint)]
}
function p2pRelayRows(repaint) {
  const cur = lsGet(P2P_RELAY_KEY, null)
  const ta = h('textarea', { class: 'p2p-relays', rows: 3, spellcheck: 'false', 'aria-label': tt('신호 릴레이'), placeholder: P2P_RELAYS.join('\n') }, Array.isArray(cur) ? cur.join('\n') : '')
  ta.addEventListener('change', () => { const l = ta.value.split(/\s+/).filter((u) => /^(wss?:\/\/|local:)/.test(u)); lsSet(P2P_RELAY_KEY, l.length ? l : null); if (P2P.code) { const c = P2P.code; void p2pStart(c, P2P.joined).then(repaint) } })
  return { name: tt('신호 릴레이'), rows: [
    { key: 'p2p-relays', name: tt('Nostr 릴레이'), kw: 'nostr relay signaling privacy',
      desc: tt('서로를 찾는 연결 정보만 이 공개 릴레이로 오가며, 방 코드로 암호화되어 릴레이는 내용을 볼 수 없습니다. 문서는 기기끼리 직접(WebRTC) 오갑니다. 비우면 기본 릴레이를 씁니다. 두 기기가 모두 엄격한 NAT 뒤에 있으면 잇지 못할 수 있습니다.'),
      ctl: ta },
  ] }
}
