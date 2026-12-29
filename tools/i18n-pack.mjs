// 번역 사전 묶음: assemble.mjs 가 사전 조각들(src/js 의 i18n-<언어>.js · demo-<언어>.js)을 압축한 덩어리 하나로 바꿀 때,
// split.mjs 가 그것을 다시 사전 파일로 펼칠 때 쓴다. 앱에서 푸는 쪽은 src/js/dict-pack.js. Node 내장 모듈만 쓴다.
//
// 묶음: { src: { 언어: 시작 문서의 지문 }, keys: [원문들, 시작 문서의 원문들], langs: { 언어: [번역들, 시작 문서의 번역들, assets] } }
//   keys 와 langs 의 값은 JSON 을 deflate-raw 로 압축한 base64 다. 번역은 원문과 같은 차례이고, 그 언어의 사전에 없는 원문은 0 이다.
import vm from 'node:vm'
import zlib from 'node:zlib'
import { q, val } from './i18n.mjs'

export const RUNTIME = 'dict-pack.js' // 묶음을 푸는 조각. 이것이 없는 src(옛 파일을 펼친 것)는 묶지 않는다
const DICT_RE = /^(i18n|demo)-([a-z]{2})\.js$/
export const isDict = (name) => DICT_RE.test(name)
const HEAD = '// ---- 번역 사전 묶음 (빌드가 만든 것: tools/i18n-pack.mjs — 고치는 곳은 src/js 의 사전 파일이다) ----\nconst I18N_PACK = {\n'
const TAIL = '}\ni18nLoadPack(I18N_PACK)\n'

const zip = (v) => '`' + zlib.deflateRawSync(Buffer.from(JSON.stringify(v)), { level: 9 }).toString('base64').replace(/.{200}(?=.)/g, '$&\n') + '`'
const unzip = (s) => JSON.parse(zlib.inflateRawSync(Buffer.from(s, 'base64')).toString('utf8'))
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

/** 사전 조각 하나의 값: i18n-*.js 는 { 원문: 번역 }, demo-*.js 는 { src, t, assets } */
export function readDict(name, text) {
  const [, kind, lang] = DICT_RE.exec(name), ctx = { I18N: {}, DEMO_I18N: {} }
  try { vm.runInNewContext(text, ctx, { filename: name }) } catch (e) { throw new Error(`${name}: 읽지 못했습니다: ${e.message}`) }
  const v = (kind === 'i18n' ? ctx.I18N : ctx.DEMO_I18N)[lang]
  if (!v) throw new Error(`${name}: ${kind === 'i18n' ? 'I18N' : 'DEMO_I18N'}.${lang} 이(가) 없습니다`)
  return JSON.parse(JSON.stringify(v))
}

/** 사전 조각들 [{ name, text }] → 그 자리에 넣을 스크립트 글 */
export function packDicts(parts) {
  const langs = {}
  for (const p of parts) { const [, kind, lang] = DICT_RE.exec(p.name); (langs[lang] = langs[lang] || {})[kind] = readDict(p.name, p.text) }
  const all = Object.values(langs)
  for (const [l, L] of Object.entries(langs)) if (!L.i18n || !L.demo) throw new Error(`사전 ${l}: i18n-${l}.js 와 demo-${l}.js 가 함께 있어야 합니다`)
  const keys = [...new Set(all.flatMap((L) => Object.keys(L.i18n)))], demoKeys = [...new Set(all.flatMap((L) => Object.keys(L.demo.t || {})))]
  const line = (ks, o) => ks.map((k) => (own(o, k) ? o[k] : 0))
  return HEAD + `  src: ${JSON.stringify(Object.fromEntries(Object.entries(langs).map(([l, L]) => [l, L.demo.src])))},\n  keys: ${zip([keys, demoKeys])},\n  langs: {\n`
    + Object.entries(langs).map(([l, L]) => `    ${l}: ${zip([line(keys, L.i18n), line(demoKeys, L.demo.t || {}), L.demo.assets || {}])},\n`).join('') + '  },\n' + TAIL
}

/** 조각 목록 → 이어 붙인 스크립트. 사전들은 첫 사전의 자리에 묶음 하나로 들어간다 */
export function joinJs(parts, pack = true) {
  if (!pack || !parts.some((p) => p.name === RUNTIME)) return parts.map((p) => p.text).join('')
  const dicts = parts.filter((p) => isDict(p.name)), first = parts.indexOf(dicts[0])
  if (dicts.length && !dicts.every((p, i) => parts[first + i] === p)) throw new Error('js/order.txt: 번역 사전(i18n-*.js · demo-*.js)은 한자리에 이어 적어야 합니다')
  if (dicts.length && parts.findIndex((p) => p.name === RUNTIME) > first) throw new Error(`js/order.txt: ${RUNTIME} 는 번역 사전보다 앞에 있어야 합니다`)
  return parts.map((p) => (!isDict(p.name) ? p.text : p === dicts[0] ? packDicts(dicts) : '')).join('')
}

/**
 * 스크립트에서 묶음을 떼어 사전 파일들로 되돌린다 → { text: 묶음을 뺀 스크립트, at: 묶음이 있던 자리, parts: [{ name, text }] }. 묶음이 없으면 null.
 * old(name): 지금 src 에 있는 그 파일의 글(없으면 null). 값이 같으면 그 글을 그대로 쓰고(주석 · 줄 차례가 산다), 다르면 머리 주석만 이어받아 새로 쓴다.
 */
export function unpackDicts(js, old = () => null) {
  const at = js.indexOf(HEAD), end = at < 0 ? -1 : js.indexOf(TAIL, at)
  if (end < 0) return null
  const pack = vm.runInNewContext(js.slice(at, end) + '}\nI18N_PACK')
  const [keys, demoKeys] = unzip(pack.keys), parts = []
  const obj = (ks, vs) => Object.fromEntries(ks.map((k, i) => [k, vs[i]]).filter(([, v]) => v !== 0))
  const same = (a, b) => { const s = (v) => (v && typeof v === 'object' ? '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + s(v[k])).join() + '}' : JSON.stringify(v)); return s(a) === s(b) }
  const lines = (o, pad) => Object.entries(o).map(([k, v]) => `${pad}${q(k)}: ${val(v)},\n`).join('')
  for (const l of Object.keys(pack.langs)) {
    const [vals, demoVals, assets] = unzip(pack.langs[l]), dict = obj(keys, vals), t = obj(demoKeys, demoVals), src = pack.src[l]
    for (const [name, value, open, body] of [
      [`i18n-${l}.js`, dict, `I18N.${l} = {\n`, () => lines(dict, '  ')],
      [`demo-${l}.js`, { src, t, assets }, `DEMO_I18N.${l} = {\n`, () => `  src: ${q(src)},\n  t: {\n${lines(t, '    ')}  },\n  assets: {\n${lines(assets, '    ')}  },\n`],
    ]) {
      const was = old(name)
      let keep = false
      if (was != null) { try { const v = readDict(name, was); keep = same(name.startsWith('demo') ? { src: v.src, t: v.t || {}, assets: v.assets || {} } : v, value) } catch { /* 깨진 파일은 새로 쓴다 */ } }
      const i = was == null ? -1 : was.indexOf(open)
      parts.push({ name, text: keep ? was : (i > 0 ? was.slice(0, i) : '') + open + body() + '}\n', kept: keep })
    }
  }
  return { text: js.slice(0, at) + js.slice(end + TAIL.length), at, parts }
}
