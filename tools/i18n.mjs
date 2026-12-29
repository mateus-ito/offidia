#!/usr/bin/env node
// 다국어 사전 검사·정리. Node 내장 모듈만 쓴다.
//
//   node tools/i18n.mjs                 보고: 쓰인 키, 언어별 빠진 번역, 쓰지 않는 번역, tt()로 감싸지 않은 한글 문자열
//   node tools/i18n.mjs --check         위 보고 + 문제가 있으면 종료 코드 1 (빠진 번역, 감싸지 않은 한글 포함)
//   node tools/i18n.mjs --sync          사전 파일(src/js/i18n-<언어>.js)을 다시 쓴다: 원문이 처음 나오는 파일 순서로 묶고,
//                                       빠진 키는 null 로 자리만 만들고, 소스에서 쓰지 않는 키는 뺀다
//   node tools/i18n.mjs --merge <언어> <조각.json>…   { "원문": "번역" } 조각을 사전에 합친다(이미 다른 번역이 있으면 알리고 둔다). --sync 와 함께 쓴다
//   node tools/i18n.mjs --missing <언어>              빠진 원문을 { "원문": null } JSON 으로 보인다(번역 맡길 때)
//   node tools/i18n.mjs --merge-demo <언어> <조각.json>…  시작 문서(데모) 사전(src/js/demo-<언어>.js)에 합친다. --sync 와 함께 쓴다
//   node tools/i18n.mjs --missing-demo <언어>         시작 문서에서 빠진 원문을 JSON 으로 보인다
//   --all  감싸지 않은 한글 문자열을 다 보인다(기본은 앞의 몇 개)      --src <폴더>  다른 src 폴더
//
// 규칙(src/js/i18n.js 머리 주석과 같다)
// - 화면 글은 tt('한국어 원문', vars?, 맥락?) 로 쓴다(문장 가운데 요소를 끼우는 ttParts('원문', nodes, 맥락?)도 같은 키를 쓴다). 첫 인자는 문자열 리터럴(자리 표시는 {이름}). 맥락이 있으면 사전 키는 '맥락::원문'.
// - 번역하지 않는 한글 문자열(입력 패턴, 검색 키워드 등)은 그 줄에 // i18n-ignore 를 단다. kw: 값과 이모지 사전의 키워드는 저절로 빠진다.
// - 함수 이름 tt 를 지역 변수·매개변수로 쓰면 그 안에서 번역이 깨진다 → 오류.
// - 시작 문서(src/doc.json)는 한국어로 쓰고, 언어별 데모 사전 demo-<언어>.js 가 글을 통째로 옮긴다(규칙은 src/js/i18n.js 의 "시작 문서" 주석).
//   사전의 src 는 doc.json 글의 지문이라 doc.json 을 고치면 --sync 로 다시 맞춘다. 글자가 든 그림 · 파일(svg · csv …)은 assets 에 그 언어판을 둔다.
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HANGUL = /[가-힣ㄱ-ㆎ]/
const SKIP_FILES = new Set(['icons-data.js', 'twemoji-data.js', 'icon-pack-data.js'])
const KEYWORDS_BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await', 'instanceof'])

// ---- 아주 작은 JS 어휘 분석: 문자열 · 템플릿 · 이름 · 기호. 주석과 정규식은 건너뛴다 ----
function lex(src, from = 0, to = src.length) {
  const toks = []
  let i = from
  const last = () => toks[toks.length - 1]
  const regexOk = () => {
    const t = last()
    if (!t) return true
    if (t.type === 'punc') return !')]'.includes(t.v)
    if (t.type === 'ident') return KEYWORDS_BEFORE_REGEX.has(t.v)
    return false
  }
  while (i < to) {
    const c = src[i]
    if (c === '/' && src[i + 1] === '/') { while (i < to && src[i] !== '\n') i++; continue }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? to : e + 2; continue }
    if (/\s/.test(c)) { i++; continue }
    if (c === '"' || c === "'") {
      const s = i++
      while (i < to && src[i] !== c && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1
      i++
      toks.push({ type: 'str', s, e: i, raw: src.slice(s, i) })
      continue
    }
    if (c === '`') {
      const s = i++
      const parts = [], exprs = []
      let ps = i
      while (i < to && src[i] !== '`') {
        if (src[i] === '\\') { i += 2; continue }
        if (src[i] === '$' && src[i + 1] === '{') {
          parts.push([ps, i])
          const es = i + 2
          let depth = 1
          i += 2
          // 식 안의 문자열 · 템플릿 · 주석을 건너뛰며 짝 맞는 } 를 찾는다
          while (i < to && depth) {
            const d = src[i]
            if (d === '"' || d === "'") { i++; while (i < to && src[i] !== d && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1; i++; continue }
            if (d === '`') { const sub = lex(src, i, to); const t = sub[0]; i = t ? t.e : to; continue }
            if (d === '/' && src[i + 1] === '/') { while (i < to && src[i] !== '\n') i++; continue }
            if (d === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? to : e + 2; continue }
            if (d === '{') depth++
            else if (d === '}') depth--
            i++
          }
          exprs.push([es, i - 1])
          ps = i
          continue
        }
        i++
      }
      parts.push([ps, i])
      i++
      toks.push({ type: 'tpl', s, e: i, raw: src.slice(s, i), parts, exprs })
      continue
    }
    if (c === '/' && regexOk()) {
      i++
      let cls = false
      while (i < to && src[i] !== '\n') {
        if (src[i] === '\\') { i += 2; continue }
        if (src[i] === '[') cls = true
        else if (src[i] === ']') cls = false
        else if (src[i] === '/' && !cls) break
        i++
      }
      i++
      while (i < to && /[a-z]/i.test(src[i])) i++
      toks.push({ type: 'regex', s: i, e: i })
      continue
    }
    if (/[\w$]/.test(c)) {
      const s = i
      while (i < to && /[\w$]/.test(src[i])) i++
      toks.push({ type: 'ident', v: src.slice(s, i), s, e: i })
      continue
    }
    toks.push({ type: 'punc', v: c, s: i, e: i + 1 })
    i++
  }
  return toks
}
const evalLit = (raw) => vm.runInNewContext(raw)
/** toks[k]가 console.log/warn/error/info/debug( … ) 의 인자 안에 있는가 */
function inConsole(toks, k) {
  let depth = 0
  for (let j = k - 1, n = 0; j >= 0 && n < 400; j--, n++) {
    const u = toks[j]
    if (u.type !== 'punc') continue
    if (')]}'.includes(u.v)) depth++
    else if ('([{'.includes(u.v)) {
      if (depth) { depth--; continue }
      if (u.v !== '(') return false
      const m = toks[j - 1], dot = toks[j - 2], obj = toks[j - 3]
      if (m && m.type === 'ident' && /^(log|warn|error|info|debug)$/.test(m.v) && dot && dot.v === '.' && obj && obj.v === 'console') return true
      return false
    }
  }
  return false
}
const lineOf = (src, pos) => { let n = 1; for (let i = 0; i < pos; i++) if (src.charCodeAt(i) === 10) n++; return n }

/** 한 파일을 훑는다 → { calls: [{key, line}], errors: [...], loose: [{line, text}] } */
function scanFile(name, src) {
  const calls = [], errors = [], loose = []
  const lines = src.split('\n')
  const ignored = (pos) => /i18n-ignore/.test(lines[lineOf(src, pos) - 1] || '')
  const isCatalog = /^(i18n|demo)-[\w-]+\.js$/.test(name)
  const walk = (toks) => {
    const used = new Set()
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k]
      if (t.type === 'ident' && (t.v === 'tt' || t.v === 'ttParts') && toks[k + 1] && toks[k + 1].v === '(') {
        const prev = toks[k - 1]
        const viaRenderer = prev && prev.v === '.' && toks[k - 2] && toks[k - 2].v === 'renderer' // mobile/viewer.js 의 renderer.tt()
        if (prev && ((prev.v === '.' && !viaRenderer) || (prev.type === 'ident' && prev.v === 'function'))) continue
        const a = toks[k + 2]
        const where = `${name}:${lineOf(src, t.s)}`
        if (ignored(t.s)) continue // 받은 원문을 넘기는 감싸개(ttParts 안의 tt 등)
        if (!a || !(a.type === 'str' || (a.type === 'tpl' && !a.exprs.length))) { errors.push(`${where}: ${t.v}()의 첫 인자가 문자열 리터럴이 아닙니다`); continue }
        let key
        try { key = evalLit(a.raw) } catch { errors.push(`${where}: ${t.v}()의 첫 인자를 읽지 못했습니다`); continue }
        used.add(a)
        // 셋째 인자(맥락): 괄호 깊이 0의 쉼표를 센다
        let depth = 0, commas = 0, ctx = null
        for (let j = k + 3; j < toks.length; j++) {
          const u = toks[j]
          if (u.type === 'punc') {
            if ('([{'.includes(u.v)) depth++
            else if (')]}'.includes(u.v)) { if (depth === 0) break; depth-- }
            else if (u.v === ',' && depth === 0) {
              commas++
              if (commas === 2) { const c = toks[j + 1]; if (c && c.type === 'str') { try { ctx = evalLit(c.raw); used.add(c) } catch { /* 둔다 */ } } }
            }
          }
        }
        calls.push({ key: ctx ? ctx + '::' + key : key, line: lineOf(src, t.s) })
        continue
      }
      // tt 를 지역 이름으로 쓰는지
      if (t.type === 'ident' && t.v === 'tt') {
        const prev = toks[k - 1], next = toks[k + 1]
        const decl = prev && prev.type === 'ident' && ['const', 'let', 'var'].includes(prev.v)
        const arrow = next && next.v === '=' && toks[k + 2] && toks[k + 2].v === '>'
        const param = prev && (prev.v === '(' || prev.v === ',') && next && (next.v === ',' || next.v === ')' || next.v === '=') && (() => {
          // 이 괄호가 매개변수 목록인지: 닫는 괄호 뒤가 => 이거나 앞이 function 이름
          let depth = 0, j = k
          for (; j < toks.length; j++) { const u = toks[j]; if (u.v === '(') depth++; else if (u.v === ')') { if (depth === 0) break; depth-- } }
          const after = toks[j + 1], after2 = toks[j + 2]
          if (after && after.v === '=' && after2 && after2.v === '>') return true
          if (after && after.v === '{') { // function f(a, tt) { … } 꼴
            let d = 0, o = k
            for (; o >= 0; o--) { const u = toks[o]; if (u.v === ')') d++; else if (u.v === '(') { if (d === 0) break; d-- } }
            const b1 = toks[o - 1], b2 = toks[o - 2]
            return !!(b1 && ((b1.type === 'ident' && b2 && b2.v === 'function') || b1.v === 'function'))
          }
          return false
        })()
        if (decl || arrow || param) errors.push(`${name}:${lineOf(src, t.s)}: 이름 tt 를 지역 이름으로 씁니다(번역 함수 tt 가 가려집니다)`)
      }
    }
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k]
      if (t.type === 'tpl') for (const [s, e] of t.exprs) walk(lex(src, s, e))
      if (isCatalog || used.has(t)) continue
      const texts = t.type === 'str' ? [[t.s, t.e]] : t.type === 'tpl' ? t.parts : []
      if (!texts.some(([s, e]) => HANGUL.test(src.slice(s, e)))) continue
      if (ignored(t.s)) continue
      const p1 = toks[k - 1], p2 = toks[k - 2], p3 = toks[k - 3]
      if (p1 && p1.v === ':' && p2 && p2.type === 'ident' && p2.v === 'kw') continue // 검색 키워드
      if (name === 'emoji.js' && p1 && p1.v === ',' && p2 && p2.type === 'str' && p3 && p3.v === '[') continue // [이모지, '키워드', 분류]
      if (inConsole(toks, k)) continue // 개발자용 console 글
      loose.push({ line: lineOf(src, t.s), text: t.raw.length > 90 ? t.raw.slice(0, 87) + '…' : t.raw })
    }
  }
  walk(lex(src))
  return { calls, errors, loose }
}

function loadCatalogs(jsDir) {
  const out = {}
  for (const f of fs.readdirSync(jsDir)) {
    const m = /^i18n-([\w-]+)\.js$/.exec(f)
    if (!m) continue
    const text = fs.readFileSync(path.join(jsDir, f), 'utf8')
    const ctx = { I18N: {} }
    try { vm.runInNewContext(text, ctx, { filename: f }) } catch (e) { throw new Error(`${f}: 읽지 못했습니다: ${e.message}`) }
    out[m[1]] = { file: path.join(jsDir, f), text, dict: ctx.I18N[m[1]] || {} }
  }
  return out
}
const slots = (s) => new Set((String(s).match(/\{\w+\}/g) || []))
const sameSlots = (a, b) => { const x = slots(a), y = slots(b); return x.size === y.size && [...x].every((v) => y.has(v)) }

// ---- 시작 문서(데모) 사전 ----
// 지문은 앱과 같은 함수로 만든다(core-base.js 의 cyrb53 을 그대로 읽어 쓴다)
function loadCyrb53(jsDir) {
  const m = /^function cyrb53[\s\S]*?^}/m.exec(fs.readFileSync(path.join(jsDir, 'core-base.js'), 'utf8'))
  if (!m) throw new Error('core-base.js 에서 cyrb53 을 찾지 못했습니다')
  return vm.runInNewContext(m[0] + '\ncyrb53')
}
/** data URL 이 글(svg · csv …)이면 그 글, 아니면 null */
function dataText(src) {
  const m = /^data:([^;,]+)((?:;[^,]*)?),(.*)$/s.exec(String(src))
  if (!m || !/^(image\/svg\+xml|text\/|application\/(json|xml))/.test(m[1])) return null
  try { return /;base64/.test(m[2]) ? Buffer.from(m[3], 'base64').toString('utf8') : decodeURIComponent(m[3]) } catch { return null }
}
/** doc.json → { print, strings: Map(원문 → 묶음 이름), textAssets: [id…] (한글이 든 글 에셋) } */
function demoSource(srcDir) {
  const jsDir = path.join(srcDir, 'js')
  const file = path.join(srcDir, 'doc.json')
  const text = fs.readFileSync(file, 'utf8').trim()
  const cyrb53 = loadCyrb53(jsDir)
  const doc = JSON.parse(text)
  const strings = new Map()
  const walk = (v, group) => {
    if (typeof v === 'string') { if (HANGUL.test(v) && !strings.has(v)) strings.set(v, group); return }
    if (Array.isArray(v)) { for (const x of v) walk(x, group); return }
    if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x, group)
  }
  const GROUP = { trash: '휴지통', templates: '템플릿', history: '버전 기록' }
  for (const [k, v] of Object.entries(doc)) {
    if (k === 'assets') continue
    if (k === 'pages' && Array.isArray(v)) { for (const p of v) walk(p, `${p.id} ${p.title || ''}`.trim()); continue }
    walk(v, GROUP[k] || '문서')
  }
  const textAssets = Object.entries(doc.assets || {}).filter(([, s]) => { const t = dataText(s); return t != null && HANGUL.test(t) }).map(([k]) => k)
  return { print: text.length + ':' + cyrb53(text).toString(36), strings, textAssets, assetIds: new Set(Object.keys(doc.assets || {})) }
}
function loadDemoCatalogs(jsDir) {
  const out = {}
  for (const f of fs.readdirSync(jsDir)) {
    const m = /^demo-([\w-]+)\.js$/.exec(f)
    if (!m) continue
    const text = fs.readFileSync(path.join(jsDir, f), 'utf8')
    const ctx = { DEMO_I18N: {} }
    try { vm.runInNewContext(text, ctx, { filename: f }) } catch (e) { throw new Error(`${f}: 읽지 못했습니다: ${e.message}`) }
    const L = ctx.DEMO_I18N[m[1]] || {}
    out[m[1]] = { file: path.join(jsDir, f), text, src: String(L.src || ''), t: L.t || {}, assets: L.assets || {} }
  }
  return out
}
/** 언어별: 빠진 번역, 쓰지 않는 번역, 지문이 다른지, 옮기지 않은 글 에셋 */
export function demoReport(srcDir) {
  const D = demoSource(srcDir)
  const catalogs = loadDemoCatalogs(path.join(srcDir, 'js'))
  const langs = {}
  for (const [lang, cat] of Object.entries(catalogs)) {
    const missing = [...D.strings.keys()].filter((k) => typeof cat.t[k] !== 'string' || cat.t[k] === '')
    const unused = Object.keys(cat.t).filter((k) => !D.strings.has(k) && !D.strings.has(k.replace(/^[\w-]+::/, '')))
    const bad = Object.entries(cat.t).filter(([, v]) => v != null && typeof v !== 'string').map(([k]) => `demo-${lang}: "${k}": 번역 값이 글자가 아닙니다`)
    const missingAssets = D.textAssets.filter((k) => typeof cat.assets[k] !== 'string')
    const unusedAssets = Object.keys(cat.assets).filter((k) => !D.assetIds.has(k))
    langs[lang] = { missing, unused, bad, stale: cat.src !== D.print, missingAssets, unusedAssets }
  }
  return { ...D, catalogs, langs }
}
const demoProblems = (L) => L.missing.length || L.stale || L.missingAssets.length
function writeDemoCatalog(lang, cat, D) {
  const head = cat.text.slice(0, cat.text.indexOf(`DEMO_I18N.${lang} = {`))
  let body = '', group = null
  const ctxKeys = Object.keys(cat.t).filter((k) => /^[\w-]+::/.test(k) && D.strings.has(k.replace(/^[\w-]+::/, '')))
  for (const [k, g] of D.strings) {
    if (g !== group) { body += `${body ? '\n' : ''}    // ${g}\n`; group = g }
    body += `    ${q(k)}: ${val(cat.t[k])},\n`
    for (const c of ctxKeys) if (c.replace(/^[\w-]+::/, '') === k) body += `    ${q(c)}: ${val(cat.t[c])},\n`
  }
  const assets = Object.keys(cat.assets).filter((k) => D.assetIds.has(k)).map((k) => `    ${q(k)}: ${q(cat.assets[k])},\n`).join('')
  fs.writeFileSync(cat.file, `${head}DEMO_I18N.${lang} = {\n  src: ${q(D.print)},\n  t: {\n${body}  },\n  assets: {\n${assets}  },\n}\n`)
}

/** src 폴더 전체 보고 */
export function i18nReport(srcDir) {
  const jsDir = path.join(srcDir, 'js')
  const order = fs.readFileSync(path.join(jsDir, 'order.txt'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  const keys = new Map() // key → [file:line…] (처음 나온 순서)
  const errors = [], loose = []
  for (const f of order) {
    if (SKIP_FILES.has(f)) continue
    const r = scanFile(f, fs.readFileSync(path.join(jsDir, f), 'utf8'))
    errors.push(...r.errors)
    for (const c of r.calls) { if (!keys.has(c.key)) keys.set(c.key, []); keys.get(c.key).push(`${f}:${c.line}`) }
    for (const l of r.loose) loose.push({ file: f, ...l })
  }
  // mobile/viewer.js(Android 앱)도 앱 사전을 쓴다. src/js 의 파일과 똑같이 본다: 부른 원문(tt · renderer.tt)과 감싸지 않은 한글
  const mobileViewer = path.join(path.dirname(srcDir), 'mobile', 'viewer.js')
  if (fs.existsSync(mobileViewer)) {
    const r = scanFile('mobile/viewer.js', fs.readFileSync(mobileViewer, 'utf8'))
    errors.push(...r.errors)
    for (const c of r.calls) { if (!keys.has(c.key)) keys.set(c.key, []); keys.get(c.key).push(`mobile/viewer.js:${c.line}`) }
    for (const l of r.loose) loose.push({ file: 'mobile/viewer.js', ...l })
  }
  const catalogs = loadCatalogs(jsDir)
  const langs = {}
  for (const [lang, cat] of Object.entries(catalogs)) {
    const missing = [], bad = []
    for (const k of keys.keys()) {
      const v = cat.dict[k]
      if (v == null || v === '') { missing.push(k); continue }
      const forms = typeof v === 'object' ? Object.values(v) : [v]
      if (typeof v === 'object' && v.other == null) bad.push(`${lang}: "${k}": 복수형에 other 가 없습니다`)
      for (const s of forms) if (typeof s !== 'string') bad.push(`${lang}: "${k}": 번역 값이 글자가 아닙니다`)
      // 자리 표시: 번역이 원문에 없는 {이름}을 쓰면 안 된다(복수형은 숫자를 빼고 적어도 된다)
      const src = slots(k.replace(/^[\w-]+::/, ''))
      for (const s of forms) for (const x of slots(s)) if (!src.has(x)) bad.push(`${lang}: "${k}": 원문에 없는 자리 표시 ${x}`)
      if (typeof v === 'string' && !sameSlots(k.replace(/^[\w-]+::/, ''), v)) bad.push(`${lang}: "${k}": 자리 표시가 원문과 다릅니다 → "${v}"`)
    }
    const unused = Object.keys(cat.dict).filter((k) => !keys.has(k))
    langs[lang] = { missing, unused, bad }
    errors.push(...bad)
  }
  let demo = null
  if (fs.existsSync(path.join(srcDir, 'doc.json'))) { demo = demoReport(srcDir); for (const L of Object.values(demo.langs)) errors.push(...L.bad) }
  return { keys, errors, loose, langs, catalogs, order, demo }
}

// ---- 사전 파일 다시 쓰기 ----
export const q = (s) => (String(s).includes("'") && !/["\\\n\r\t\u2028\u2029]/.test(s) ? JSON.stringify(String(s)) : qs(s))
const qs = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') + "'"
export const val = (v) => (v == null ? 'null' : typeof v === 'string' ? q(v) : '{ ' + Object.entries(v).map(([k, s]) => `${k}: ${q(s)}`).join(', ') + ' }')
function writeCatalog(lang, cat, keys) {
  const head = cat.text.slice(0, cat.text.indexOf(`I18N.${lang} = {`))
  let body = '', file = ''
  for (const [k, where] of keys) {
    const f = where[0].split(':')[0]
    if (f !== file) { body += `${body ? '\n' : ''}  // ${f}\n`; file = f }
    body += `  ${q(k)}: ${val(cat.dict[k])},\n`
  }
  fs.writeFileSync(cat.file, `${head}I18N.${lang} = {\n${body}}\n`)
}

// ---- 명령 ----
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const args = process.argv.slice(2)
  const opt = { src: path.join(root, 'src'), check: false, sync: false, all: false, merge: null, missing: null, mergeDemo: null, missingDemo: null }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--check') opt.check = true
    else if (a === '--sync') opt.sync = true
    else if (a === '--all') opt.all = true
    else if (a === '--src') opt.src = path.resolve(args[++i])
    else if (a === '--missing') opt.missing = args[++i]
    else if (a === '--merge') { opt.merge = { lang: args[++i], files: [] }; while (args[i + 1] && !args[i + 1].startsWith('--')) opt.merge.files.push(args[++i]) }
    else if (a === '--missing-demo') opt.missingDemo = args[++i]
    else if (a === '--merge-demo') { opt.mergeDemo = { lang: args[++i], files: [] }; while (args[i + 1] && !args[i + 1].startsWith('--')) opt.mergeDemo.files.push(args[++i]) }
    else { console.error(`모르는 옵션: ${a}`); process.exit(2) }
  }
  let r
  try { r = i18nReport(opt.src) } catch (e) { console.error(e.message); process.exit(2) }

  if (opt.missing) {
    const L = r.langs[opt.missing]
    if (!L) { console.error(`사전이 없습니다: i18n-${opt.missing}.js`); process.exit(2) }
    console.log(JSON.stringify(Object.fromEntries(L.missing.map((k) => [k, null])), null, 2))
    process.exit(0)
  }
  if (opt.missingDemo) {
    const L = r.demo && r.demo.langs[opt.missingDemo]
    if (!L) { console.error(`데모 사전이 없습니다: demo-${opt.missingDemo}.js`); process.exit(2) }
    console.log(JSON.stringify(Object.fromEntries(L.missing.map((k) => [k, null])), null, 2))
    process.exit(0)
  }
  if (opt.mergeDemo) {
    const cat = r.demo && r.demo.catalogs[opt.mergeDemo.lang]
    if (!cat) { console.error(`데모 사전이 없습니다: demo-${opt.mergeDemo.lang}.js`); process.exit(2) }
    let added = 0
    for (const f of opt.mergeDemo.files) {
      const frag = JSON.parse(fs.readFileSync(f, 'utf8'))
      for (const [k, v] of Object.entries(frag)) {
        if (v == null || v === '') continue
        const cur = cat.t[k]
        if (cur != null && cur !== '' && cur !== v) { console.log(`겹침(그대로 둠): ${JSON.stringify(k)}: ${JSON.stringify(cur)} ↔ ${JSON.stringify(v)} (${path.basename(f)})`); continue }
        if (cur == null || cur === '') { cat.t[k] = v; added++ }
      }
    }
    console.log(`demo-${opt.mergeDemo.lang}: ${added}개를 합쳤습니다`)
    if (!opt.sync) { writeDemoCatalog(opt.mergeDemo.lang, cat, { ...r.demo, print: cat.src, strings: new Map([...r.demo.strings, ...Object.keys(cat.t).filter((k) => !r.demo.strings.has(k) && !/^[\w-]+::/.test(k)).map((k) => [k, '(시작 문서에서 쓰지 않음)'])]) }); console.log('(--sync 없이 합쳤습니다: 지문과 쓰지 않는 키는 그대로 둡니다)'); r = i18nReport(opt.src) }
  }
  if (opt.merge) {
    const cat = r.catalogs[opt.merge.lang]
    if (!cat) { console.error(`사전이 없습니다: i18n-${opt.merge.lang}.js`); process.exit(2) }
    let added = 0
    for (const f of opt.merge.files) {
      const frag = JSON.parse(fs.readFileSync(f, 'utf8'))
      for (const [k, v] of Object.entries(frag)) {
        if (v == null || v === '') continue
        const cur = cat.dict[k]
        if (cur != null && JSON.stringify(cur) !== JSON.stringify(v)) { console.log(`겹침(그대로 둠): ${JSON.stringify(k)}: ${JSON.stringify(cur)} ↔ ${JSON.stringify(v)} (${path.basename(f)})`); continue }
        if (cur == null) { cat.dict[k] = v; added++ }
      }
    }
    console.log(`${opt.merge.lang}: ${added}개를 합쳤습니다`)
    if (!opt.sync) { writeCatalog(opt.merge.lang, cat, new Map([...r.keys, ...Object.keys(cat.dict).filter((k) => !r.keys.has(k)).map((k) => [k, ['(소스에서 쓰지 않음):0']])])); console.log('(--sync 없이 합쳤습니다: 쓰지 않는 키도 남겨 둡니다)') }
  }
  if (opt.sync) {
    for (const [lang, cat] of Object.entries(r.catalogs)) {
      writeCatalog(lang, cat, r.keys)
      const L = r.langs[lang]
      const miss = [...r.keys.keys()].filter((k) => cat.dict[k] == null || cat.dict[k] === '').length
      console.log(`${path.relative(process.cwd(), cat.file)}: 키 ${r.keys.size}개로 정리 (빠진 번역 ${miss}, 뺀 키 ${L.unused.length})`)
      if (L.unused.length) console.log('  뺀 키: ' + L.unused.slice(0, 20).map((k) => JSON.stringify(k)).join(', ') + (L.unused.length > 20 ? ' …' : ''))
    }
    if (r.demo) for (const [lang, cat] of Object.entries(r.demo.catalogs)) {
      writeDemoCatalog(lang, cat, r.demo)
      const L = r.demo.langs[lang]
      const miss = [...r.demo.strings.keys()].filter((k) => typeof cat.t[k] !== 'string' || cat.t[k] === '').length
      console.log(`${path.relative(process.cwd(), cat.file)}: 시작 문서의 글 ${r.demo.strings.size}개로 정리 (빠진 번역 ${miss}, 뺀 키 ${L.unused.length}${L.stale ? ', 지문을 새로 맞춤' : ''})`)
      if (L.unused.length) console.log('  뺀 키: ' + L.unused.slice(0, 20).map((k) => JSON.stringify(k.length > 60 ? k.slice(0, 57) + '…' : k)).join(', ') + (L.unused.length > 20 ? ' …' : ''))
    }
    if (opt.merge || opt.mergeDemo || r.demo) r = i18nReport(opt.src)
  }

  console.log(`쓰인 원문: ${r.keys.size}개`)
  for (const [lang, L] of Object.entries(r.langs)) {
    console.log(`${lang}: 빠진 번역 ${L.missing.length} · 쓰지 않는 번역 ${L.unused.length}`)
    if (L.missing.length) console.log('  빠짐: ' + L.missing.slice(0, opt.all ? 1e9 : 15).map((k) => `${JSON.stringify(k)} (${r.keys.get(k)[0]})`).join('\n         '))
  }
  if (r.loose.length) {
    console.log(`tt()로 감싸지 않은 한글 문자열: ${r.loose.length}개${opt.all ? '' : ' (--all 로 전부)'}`)
    for (const l of r.loose.slice(0, opt.all ? 1e9 : 20)) console.log(`  ${l.file}:${l.line}  ${l.text}`)
  }
  if (r.demo) for (const [lang, L] of Object.entries(r.demo.langs)) {
    console.log(`시작 문서 demo-${lang}: 글 ${r.demo.strings.size}개 · 빠진 번역 ${L.missing.length} · 쓰지 않는 번역 ${L.unused.length}` + (L.missingAssets.length ? ` · 옮기지 않은 글 에셋 ${L.missingAssets.join(', ')}` : '') + (L.unusedAssets.length ? ` · 없는 에셋 ${L.unusedAssets.join(', ')}` : ''))
    if (L.stale) console.log('  src/doc.json 이 사전을 만든 뒤에 바뀌었습니다(이대로면 데모를 옮기지 않습니다) — --sync 로 지문을 맞추고 빠진 번역을 채우세요')
    if (L.missing.length) console.log('  빠짐: ' + L.missing.slice(0, opt.all ? 1e9 : 10).map((k) => JSON.stringify(k.length > 80 ? k.slice(0, 77) + '…' : k)).join('\n         '))
  }
  for (const e of r.errors) console.log('오류: ' + e)
  const fail = r.errors.length || (opt.check && (r.loose.length || Object.values(r.langs).some((L) => L.missing.length) || (r.demo && Object.values(r.demo.langs).some(demoProblems))))
  process.exit(fail ? 1 : 0)
}
