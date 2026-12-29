#!/usr/bin/env node
// offidia.html → src/ (분할기). 단일 파일로 들어온 변경(머지 결과 등)을 src 구조로 다시 펼칠 때 쓴다.
//
//   node tools/split.mjs [offidia.html] [--out src] [--strict]
//
// - 어디서 자를지는 tools/split-map.mjs 의 앵커(구역 주석의 앞 글자)로 정한다. 줄 번호는 쓰지 않는다.
// - 앵커를 못 찾으면 경고하고, 그 자리의 코드는 바로 앞 파일에 붙는다(어디에도 안 들어가는 코드는 없다).
// - 내용은 한 글자도 고치지 않는다. 쓰고 나서 다시 이어 붙여 입력과 바이트가 같은지 확인한다(다르면 실패).
// - 압축된 번역 사전 묶음은 i18n-<언어>.js · demo-<언어>.js 로 되돌린다. --out 폴더에 있던 사전과 값이 같으면 그 파일을 그대로 두고,
//   다르면 머리 주석만 남기고 새로 쓴다(node tools/i18n.mjs --sync 로 묶음 주석을 다시 단다). 왕복 확인도 사전을 푼 채로 한다.
// - src/css, src/js 의 기존 조각과 order.txt, src/index.html, src/doc.json 을 덮어쓴다.
//   src 쪽에서 고친 것이 아직 offidia.html 에 빌드되지 않았다면 사라지니, 먼저 node tools/build.mjs --check 로 확인한다.
// - 입력 파일에 사용자 문서가 들어 있으면 그것이 src/doc.json(시작 문서)이 된다. 배포본으로만 돌린다.
// - --strict: 경고가 하나라도 있으면 0이 아닌 코드로 끝낸다.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MARK, DOC_OPEN, DOC_CLOSE, VERSION_RE, assemble } from './assemble.mjs'
import * as map from './split-map.mjs'
import { RUNTIME, isDict, unpackDicts } from './i18n-pack.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const opt = { input: path.join(root, 'offidia.html'), out: path.join(root, 'src'), strict: false }
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') opt.out = path.resolve(args[++i])
  else if (args[i] === '--strict') opt.strict = true
  else if (args[i].startsWith('--')) fail(`모르는 옵션: ${args[i]}`)
  else opt.input = path.resolve(args[i])
}

const warnings = []
const notes = []
function fail(msg) { console.error('실패: ' + msg); process.exit(2) }

const input = fs.readFileSync(opt.input, 'utf8')
if (input.includes('\r')) fail('입력에 CR(\\r)이 들어 있습니다. LF 파일만 다룹니다.')
// 앱 버전: 빌드가 넣은 '주.부.리비전'을 소스의 틀 '주.부.x'로 되돌린다. 왕복 확인 때는 그 버전을 다시 넣는다(tools/assemble.mjs)
const stampedVersion = (() => { const m = VERSION_RE.exec(input); return m && /^\d+\.\d+\.\d+$/.test(m[1]) ? m[1] : null })()
const html = stampedVersion ? input.replace(VERSION_RE, () => `\nconst APP_VERSION = '${stampedVersion.replace(/\.\d+$/, '.x')}'`) : input
for (const m of Object.values(MARK)) if (html.includes(m.trim())) fail(`입력에 자리 표시 ${m.trim()} 가 이미 들어 있습니다.`)

// ---- 뼈대에서 세 덩어리(문서, CSS, JS)를 떼어 낸다 ----
const docA = html.indexOf(DOC_OPEN)
if (docA < 0) fail('문서 블록(#offidia-doc)의 여는 태그를 찾지 못했습니다.')
const docS = docA + DOC_OPEN.length
const docE = html.indexOf(DOC_CLOSE, docS)
const STYLE_OPEN = '<style>\n'
const cssA = html.indexOf(STYLE_OPEN, docE)
const cssS = cssA + STYLE_OPEN.length
const cssE = html.indexOf('</style>', cssS)
if (docE < 0 || cssA < 0 || cssE < 0) fail('<style> 구역을 찾지 못했습니다.')
const SCRIPT_OPEN = '\n<script>\n'
const jsA = html.indexOf(SCRIPT_OPEN, cssE)
let jsS = jsA + SCRIPT_OPEN.length
let jsE = html.indexOf('</script>', jsS)
if (jsA < 0 || jsE < 0) fail('앱 <script> 구역을 찾지 못했습니다.')
if (jsE !== html.lastIndexOf('</script>')) fail('앱 스크립트 안에 닫는 script 태그 글자가 들어 있습니다(SCRIPT_CLOSE를 써야 합니다).')
for (const [name, s, e] of [['문서', docS, docE], ['CSS', cssS, cssE], ['JS', jsS, jsE]]) {
  if (e > s && html[e - 1] !== '\n') fail(`${name} 구역이 줄바꿈으로 끝나지 않습니다.`)
}
// 스크립트를 감싸는 껍데기('use strict' + 즉시 실행 함수)는 뼈대에 둔다. 조각 파일은 그 안의 최상위 문장들만 담는다.
const WRAP_HEAD = "'use strict';\n(() => {\n"
const WRAP_TAIL = '})();\n'
const body = html.slice(jsS, jsE)
if (body.startsWith(WRAP_HEAD) && body.endsWith(WRAP_TAIL) && body.length > WRAP_HEAD.length + WRAP_TAIL.length) {
  jsS += WRAP_HEAD.length
  jsE -= WRAP_TAIL.length
} else warnings.push("스크립트가 \"'use strict'; (() => { … })();\" 모양으로 시작·끝나지 않습니다. 껍데기를 뼈대로 옮기지 않고 첫/끝 조각에 그대로 둡니다.")

const shell = html.slice(0, docS) + MARK.doc + html.slice(docE, cssS) + MARK.css + html.slice(cssE, jsS) + MARK.js + html.slice(jsE)
const doc = html.slice(docS, docE)
if (doc.trim()) { try { JSON.parse(doc) } catch (e) { warnings.push('문서 블록이 JSON으로 읽히지 않습니다: ' + e.message) } }
else notes.push('문서 블록이 비어 있습니다(src/doc.json도 빈 파일).')

// ---- 한 구역을 지도대로 자른다 ----
function cut(kind, text, entries) {
  const lines = text.split('\n')
  lines.pop() // 마지막 줄바꿈 뒤의 빈 조각
  const cuts = [] // { name, at }
  let from = 0
  const seenNames = new Set()
  for (const [name, anchor, o = {}] of entries) {
    if (seenNames.has(name)) fail(`split-map: ${kind} "${name}"이(가) 두 번 나옵니다.`)
    seenNames.add(name)
    if (anchor == null) {
      if (cuts.length) fail(`split-map: ${kind} "${name}": 앵커 없는 항목은 맨 처음에만 둘 수 있습니다.`)
      cuts.push({ name, at: 0 }); from = 1
      continue
    }
    const cands = Array.isArray(anchor) ? anchor : [anchor]
    const find = (start, end) => { for (const a of cands) for (let i = start; i < end; i++) if (lines[i].startsWith(a)) return i; return -1 }
    let at = find(from, lines.length)
    if (at < 0) {
      const before = find(0, from)
      const where = cuts.length ? cuts[cuts.length - 1].name : '(없음)'
      if (before >= 0) warnings.push(`${kind}/${name}: 앵커 "${cands[0]}" 가 지도의 순서보다 앞(${before + 1}번째 줄)에 있습니다. 파일을 만들지 않고 그 코드는 앞쪽 파일에 남깁니다. 지도의 순서를 고치세요.`)
      else if (o.optional) notes.push(`${kind}/${name}: 아직 없는 구역(앵커 "${cands[0]}"). 건너뜁니다.`)
      else warnings.push(`${kind}/${name}: 앵커 "${cands[0]}" 를 찾지 못했습니다. 파일을 만들지 않고, 그 자리의 코드는 "${where}" 쪽에 붙습니다.`)
      continue
    }
    const more = cands.reduce((n, a) => n + lines.filter((l, i) => i > at && l.startsWith(a)).length, 0)
    if (more) warnings.push(`${kind}/${name}: 앵커 "${cands[0]}" 가 뒤에 ${more}곳 더 맞습니다. 첫 번째(${at + 1}번째 줄)를 썼습니다. 앵커를 더 길게 적으세요.`)
    const anchorLine = at
    if (kind === 'js') while (at > from && lines[at - 1].startsWith('// ====')) at--
    cuts.push({ name, at })
    from = anchorLine + 1
  }
  const parts = []
  cuts.forEach((c, i) => {
    const end = i + 1 < cuts.length ? cuts[i + 1].at : lines.length
    if (end <= c.at) { notes.push(`${kind}/${c.name}: 내용이 없어 만들지 않습니다.`); return }
    const seg = lines.slice(c.at, end)
    parts.push({ name: c.name, text: seg.join('\n') + '\n', lines: seg.length, seg })
  })
  if (!parts.length && lines.length) fail(`${kind}: 조각이 하나도 만들어지지 않았습니다.`)
  for (const p of parts) {
    if (p.lines <= map.maxLines) continue
    const inner = p.seg.map((l, i) => [i, l]).filter(([i, l]) => i > 0 && /^(\/\/ (----|[A-Z]\d?\. )|\/\* ?----)/.test(l)).map(([, l]) => '      ' + l.slice(0, 60))
    warnings.push(`${kind}/${p.name}: ${p.lines}줄로 ${map.maxLines}줄을 넘습니다. 지도에 앵커를 더해 나누세요.` + (inner.length ? ' 안쪽 구역 주석:\n' + inner.join('\n') : ''))
  }
  return parts
}

const cssParts = cut('css', html.slice(cssS, cssE), map.css)
// 번역 사전 묶음은 떼어 놓고 자른 뒤, 풀어 둔 사전 파일들을 그 자리(RUNTIME 바로 뒤)에 넣는다
const jsText = html.slice(jsS, jsE)
const dicts = unpackDicts(jsText, (name) => { const p = path.join(opt.out, 'js', name); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null })
const jsParts = cut('js', dicts ? dicts.text : jsText, dicts ? map.js.filter(([name]) => !isDict(name)) : map.js)
if (dicts) {
  const i = jsParts.findIndex((p) => p.name === RUNTIME)
  if (i < 0) fail(`번역 사전 묶음은 있는데 푸는 조각(${RUNTIME})을 찾지 못했습니다.`)
  jsParts.splice(i + 1, 0, ...dicts.parts.map((p) => ({ ...p, lines: p.text.split('\n').length - 1 })))
  const fresh = dicts.parts.filter((p) => !p.kept).map((p) => p.name)
  if (fresh.length) notes.push(`새로 쓴 번역 사전: ${fresh.join(', ')}`)
}

// ---- 쓰기 ----
function writeDir(dir, ext, parts) {
  fs.mkdirSync(dir, { recursive: true })
  for (const f of fs.readdirSync(dir)) if (f.endsWith(ext) || f === 'order.txt') fs.unlinkSync(path.join(dir, f))
  for (const p of parts) fs.writeFileSync(path.join(dir, p.name), p.text)
  fs.writeFileSync(path.join(dir, 'order.txt'),
    '# 이어 붙이는 순서(위에서 아래로). 한 줄에 파일 하나. 새 파일은 들어갈 자리에 한 줄 더한다.\n' + parts.map((p) => p.name + '\n').join(''))
}
fs.mkdirSync(opt.out, { recursive: true })
fs.writeFileSync(path.join(opt.out, 'index.html'), shell)
fs.writeFileSync(path.join(opt.out, 'doc.json'), doc)
writeDir(path.join(opt.out, 'css'), '.css', cssParts)
writeDir(path.join(opt.out, 'js'), '.js', jsParts)

// ---- 확인: 다시 이어 붙이면 입력과 같아야 한다 ----
// 사전은 압축을 푼 채로 견준다(압축한 바이트는 Node 판에 따라 다를 수 있다)
const back = assemble(opt.out, undefined, { version: stampedVersion, pack: false }).html
const want = !dicts ? input : (() => { const u = unpackDicts(input, (name) => dicts.parts.find((p) => p.name === name).text); return u.text.slice(0, u.at) + dicts.parts.map((p) => p.text).join('') + u.text.slice(u.at) })()
if (back !== want) fail('다시 이어 붙인 결과가 입력과 다릅니다(분할기 오류). src를 쓰지 마세요.')

const count = (s) => s.split('\n').length - 1
console.log(`분할: ${path.relative(process.cwd(), opt.input) || opt.input} → ${path.relative(process.cwd(), opt.out) || opt.out}`)
console.log(`  index.html ${count(shell)}줄, doc.json ${count(doc)}줄, css ${cssParts.length}개 ${count(html.slice(cssS, cssE))}줄, js ${jsParts.length}개 ${count(html.slice(jsS, jsE))}줄`)
for (const [kind, parts] of [['css', cssParts], ['js', jsParts]]) for (const p of parts) console.log(`  ${String(p.lines).padStart(5)}  ${kind}/${p.name}`)
for (const n of notes) console.log('알림: ' + n)
for (const w of warnings) console.warn('경고: ' + w)
console.log(`왕복 확인: 동일 (${Buffer.byteLength(input)}바이트${stampedVersion ? `, 버전 ${stampedVersion} → 틀로 되돌림` : ''})` + (warnings.length ? `, 경고 ${warnings.length}건` : ''))
if (opt.strict && warnings.length) process.exit(1)
