// build.mjs 와 split.mjs 가 함께 쓰는 것: src 읽기와 이어 붙이기. Node 내장 모듈만 쓴다.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { joinJs } from './i18n-pack.mjs'

export const MARK = { doc: '<!--@build:doc-->\n', css: '<!--@build:css-->\n', js: '<!--@build:js-->\n' }
export const DOC_OPEN = '<script type="application/offidia+json" id="offidia-doc">\n'
export const DOC_CLOSE = '</script>'

const read = (p) => fs.readFileSync(p, 'utf8')

/** order.txt → 파일 이름 배열 (빈 줄과 # 주석은 건너뛴다) */
export function readOrder(dir) {
  const file = path.join(dir, 'order.txt')
  if (!fs.existsSync(file)) throw new Error(`순서 파일이 없습니다: ${file}`)
  return read(file).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
}

/** 한 폴더의 조각들을 순서대로 읽는다 → [{ name, text, lines }] */
export function readParts(dir, ext) {
  const order = readOrder(dir)
  const seen = new Set()
  for (const name of order) {
    if (seen.has(name)) throw new Error(`${dir}/order.txt: "${name}"이(가) 두 번 나옵니다`)
    seen.add(name)
    if (!fs.existsSync(path.join(dir, name))) throw new Error(`${dir}/order.txt: "${name}" 파일이 없습니다`)
  }
  for (const name of fs.readdirSync(dir)) {
    if (name.endsWith(ext) && !seen.has(name)) throw new Error(`${dir}/${name}: order.txt에 없는 파일입니다(순서를 적어 주세요)`)
  }
  return order.map((name) => {
    const text = read(path.join(dir, name))
    if (text.includes('\r')) throw new Error(`${dir}/${name}: CR(\\r)이 들어 있습니다. 줄 끝은 LF만 씁니다`)
    if (text && !text.endsWith('\n')) throw new Error(`${dir}/${name}: 파일 끝에 줄바꿈이 없습니다`)
    return { name, text, lines: text.split('\n').length - 1 }
  })
}

// ---- 앱 버전 ----------------------------------------------------------------------
// 소스(src/js/core-base.js)에는 const APP_VERSION = '주.부.x' 틀만 있고, 빌드가 x 를 리비전 수(git rev-list --count HEAD:
// HEAD 에서 닿는 커밋 수)로 바꿔 넣는다 → 예: '1.4.41'. 커밋할 때마다 하나 이상 늘어나므로 버전을 손으로 올리지 않는다.
// 주 · 부 번호는 큰 변화가 있을 때만 틀에서 고친다. git 을 못 쓰면(소스만 받은 경우 등) 끝자리는 0 이다.
export const VERSION_RE = /\nconst APP_VERSION = '([^'\n]*)'/
const TEMPLATE_RE = /^(\d+)\.(\d+)\.x$/
/** 이 폴더가 속한 git 저장소에서 HEAD 의 리비전 수. 저장소가 아니거나 git 이 없으면 null */
export function revisionCount(dir) {
  const r = spawnSync('git', ['rev-list', '--count', 'HEAD'], { cwd: dir, encoding: 'utf8', windowsHide: true })
  const n = !r.error && r.status === 0 ? Number(String(r.stdout).trim()) : NaN
  return Number.isInteger(n) && n > 0 ? n : null
}
/** src 의 버전 틀(주.부.x)에 리비전 수를 넣은 버전. rev 를 주지 않으면 src 가 속한 저장소의 HEAD 로 센다 */
export function appVersion(srcDir, rev = revisionCount(srcDir)) {
  const m = VERSION_RE.exec(fs.readFileSync(path.join(srcDir, 'js', 'core-base.js'), 'utf8'))
  const t = m && TEMPLATE_RE.exec(m[1])
  if (!t) throw new Error(`src/js/core-base.js: const APP_VERSION = '주.부.x' 틀이 없습니다(지금 ${m ? `'${m[1]}'` : '줄 없음'})`)
  return `${t[1]}.${t[2]}.${rev == null ? 0 : rev}`
}
/** 완성된 html 의 앱 버전(없으면 null) */
export const versionOf = (html) => { const m = VERSION_RE.exec(html); return m ? m[1] : null }

/** src 폴더 → { html, doc, css, js, shell, version }. docOverride를 주면 src/doc.json 대신 그 글을 문서로 쓴다.
 *  js 는 src 의 조각 그대로이고, html 에는 번역 사전들이 압축한 묶음 하나로 들어간다(tools/i18n-pack.mjs). pack: false 면 사전도 그대로 이어 붙인다.
 *  version: 넣을 앱 버전(없으면 appVersion(srcDir)). null 이면 버전 틀을 그대로 둔다(분할기가 옛 파일을 되돌릴 때). */
export function assemble(srcDir, docOverride, { version, pack = true } = {}) {
  if (version === undefined) version = appVersion(srcDir)
  const shell = read(path.join(srcDir, 'index.html'))
  const doc = docOverride != null ? docOverride : read(path.join(srcDir, 'doc.json'))
  const css = readParts(path.join(srcDir, 'css'), '.css')
  const js = readParts(path.join(srcDir, 'js'), '.js')
  if (shell.includes('\r') || doc.includes('\r')) throw new Error('index.html 또는 doc.json에 CR(\\r)이 들어 있습니다')
  const fill = { doc, css: css.map((p) => p.text).join(''), js: joinJs(js, pack) }
  if (version != null) {
    const m = VERSION_RE.exec(fill.js)
    if (!m || !TEMPLATE_RE.test(m[1])) throw new Error(`src/js/core-base.js: const APP_VERSION = '주.부.x' 틀이 없습니다`)
    fill.js = fill.js.replace(VERSION_RE, () => `\nconst APP_VERSION = '${version}'`)
  }
  let html = '', at = 0
  for (const k of ['doc', 'css', 'js']) {
    const i = shell.indexOf(MARK[k], at)
    if (i < 0 || shell.indexOf(MARK[k]) !== shell.lastIndexOf(MARK[k])) throw new Error(`src/index.html: ${MARK[k].trim()} 자리 표시가 (doc, css, js 순서로) 정확히 한 번씩 있어야 합니다`)
    if (fill[k] && !fill[k].endsWith('\n')) throw new Error(`${k}: 내용 끝에 줄바꿈이 없습니다`)
    html += shell.slice(at, i) + fill[k]
    at = i + MARK[k].length
  }
  html += shell.slice(at)
  return { html, doc, css, js, shell, version }
}

/** 완성된 html에서 문서 블록의 내용(여는 태그 다음 줄부터 닫는 태그 앞까지)을 꺼낸다. 없으면 null */
export function extractDoc(html) {
  const i = html.indexOf(DOC_OPEN)
  if (i < 0) return null
  const j = html.indexOf(DOC_CLOSE, i + DOC_OPEN.length)
  return j < 0 ? null : html.slice(i + DOC_OPEN.length, j)
}
