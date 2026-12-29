// ---- 번역 사전 묶음 풀기 ----------------------------------------------------------------
// 사전(i18n-<언어>.js · demo-<언어>.js)은 언어마다 같은 한국어 원문을 키로 되풀이해 아주 크다. 그래서 빌드가 원문을 한 벌로 모으고
// 언어마다 deflate-raw로 압축해 I18N_PACK 하나로 바꿔 담는다(tools/i18n-pack.mjs). 고치는 곳은 언제나 src/js 의 사전 파일이다.
// 여기서는 지금 화면 언어의 것만 푼다. 모듈 최상위의 표 · 상수도 tt()를 쓰므로 부팅 중에 기다리지 않고 바로 풀어야 한다:
// DecompressionStream은 비동기라 쓸 수 없어 압축 풀기(RFC 1951)를 직접 한다. 덕분에 그것이 없는 브라우저에서도 번역이 보인다.
function i18nInflate(src) {
  const LEN = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
  const LEN_X = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
  const DIST = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
  const DIST_X = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]
  const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]
  let out = new Uint8Array(src.length * 5), at = 0, pos = 0, buf = 0, have = 0
  const byte = () => { if (pos >= src.length) throw new Error('inflate: truncated'); return src[pos++] }
  const bits = (n) => {
    while (have < n) { buf |= byte() << have; have += 8 }
    const v = buf & ((1 << n) - 1)
    buf >>>= n; have -= n
    return v
  }
  const room = (n) => { if (at + n > out.length) { const t = new Uint8Array((at + n) * 2); t.set(out); out = t } }
  /** 부호 길이들 → 허프만 표: count(길이마다 몇 개), syms(부호 차례의 기호) */
  const tree = (lens) => {
    const count = new Uint16Array(16), next = new Uint16Array(16), syms = new Uint16Array(lens.length)
    for (const l of lens) if (l) count[l]++
    for (let i = 1; i < 16; i++) next[i] = next[i - 1] + count[i - 1]
    lens.forEach((l, i) => { if (l) syms[next[l]++] = i })
    return { count, syms }
  }
  const symbol = (t) => {
    let code = 0, first = 0, index = 0
    for (let l = 1; l < 16; l++) {
      code |= bits(1)
      const n = t.count[l]
      if (code - n < first) return t.syms[index + code - first]
      index += n
      first = (first + n) << 1
      code <<= 1
    }
    throw new Error('inflate: bad code')
  }
  for (let last = 0; !last;) {
    last = bits(1)
    const type = bits(2)
    if (type === 3) throw new Error('inflate: bad block')
    if (type === 0) { // 압축하지 않은 구간: 바이트 경계부터 길이 · 길이의 보수 · 내용
      buf = have = 0
      const n = byte() | (byte() << 8)
      pos += 2
      if (pos + n > src.length) throw new Error('inflate: truncated')
      room(n)
      out.set(src.subarray(pos, pos + n), at)
      pos += n; at += n
      continue
    }
    let lit, dist
    if (type === 1) {
      lit = tree(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)))
      dist = tree(new Array(30).fill(5))
    } else {
      const nLit = bits(5) + 257, nDist = bits(5) + 1, nCode = bits(4) + 4, codeLens = new Array(19).fill(0), lens = []
      for (let i = 0; i < nCode; i++) codeLens[ORDER[i]] = bits(3)
      const codes = tree(codeLens)
      while (lens.length < nLit + nDist) {
        const s = symbol(codes)
        if (s < 16) { lens.push(s); continue }
        const v = s === 16 ? lens[lens.length - 1] : 0
        for (let n = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); n > 0; n--) lens.push(v)
      }
      lit = tree(lens.slice(0, nLit))
      dist = tree(lens.slice(nLit))
    }
    for (;;) {
      const s = symbol(lit)
      if (s === 256) break
      if (s < 256) { room(1); out[at++] = s; continue }
      const n = LEN[s - 257] + bits(LEN_X[s - 257]), ds = symbol(dist), back = DIST[ds] + bits(DIST_X[ds])
      room(n)
      for (let i = 0; i < n; i++, at++) out[at] = out[at - back]
    }
  }
  return out.subarray(0, at)
}
/** 묶음에서 한 언어의 사전 → { dict: { 원문: 번역 }, t: 시작 문서의 { 원문: 번역 }, assets }. 그 언어가 없으면 null. 번역이 없는 원문은 뺀다 */
function i18nUnpack(pack, lang) {
  if (!Object.prototype.hasOwnProperty.call(pack.langs, lang)) return null
  const open = (b64) => { // 줄바꿈은 atob이 건너뛴다
    const s = atob(b64), u = new Uint8Array(s.length)
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i)
    return JSON.parse(new TextDecoder().decode(i18nInflate(u)))
  }
  const [keys, demoKeys] = open(pack.keys), [vals, demoVals, assets] = open(pack.langs[lang])
  const zip = (ks, vs) => { const o = {}; ks.forEach((k, i) => { if (vs[i]) o[k] = vs[i] }); return o }
  return { dict: zip(keys, vals), t: zip(demoKeys, demoVals), assets }
}
/** 부팅: 지금 화면 언어의 사전을 I18N · DEMO_I18N에 채운다. 시작 문서의 지문(src)은 어느 언어 화면에서나 쓰므로(demoPristine) 모두 채운다 */
function i18nLoadPack(pack) {
  for (const [l, src] of Object.entries(pack.src)) DEMO_I18N[l] = { src }
  try {
    const L = i18nUnpack(pack, UI_LANG)
    if (!L) return
    I18N[UI_LANG] = L.dict
    if (DEMO_I18N[UI_LANG]) Object.assign(DEMO_I18N[UI_LANG], { t: L.t, assets: L.assets })
  } catch (e) { console.warn('offidia: 번역 사전을 풀지 못해 원문으로 보입니다', e) }
}
