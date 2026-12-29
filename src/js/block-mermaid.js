// ---- Mermaid 다이어그램 -----------------------------------------------------------
// 언어가 mermaid인 코드 블록은 미리보기를 함께 보여 준다. 보기 방식은 블록의 mview('code'|'split'|'preview')에 둔다
// (없으면 편집 모드는 나란히, 보기 모드는 미리보기). 그리기는 이 파일에 든 가벼운 SVG 렌더러가 맡는다:
// flowchart/graph(방향, 노드 모양, 화살표·라벨, subgraph)와 sequenceDiagram의 자주 쓰는 문법.
// 더 보기 메뉴에서 "온라인 렌더러"를 켜면(기본 꺼짐, 이 브라우저에만 기억) CDN의 mermaid를 불러와 덧그린다. 실패하면 내장 결과 그대로.
const isMermaid = (b) => b.type === 'code' && str(b.lang).toLowerCase().trim() === 'mermaid'
const MMD_MODES = [['code', tt('코드')], ['split', tt('나란히')], ['preview', tt('미리보기')]]
/** 빈 블록 안내의 예시 코드: 문법은 그대로, 노드 글만 화면 언어로 */
const MMD_EXAMPLE = { ko: 'graph TD; A[시작] --> B{확인}', zh: 'graph TD; A[开始] --> B{检查}', ja: 'graph TD; A[開始] --> B{確認}', de: 'graph TD; A[Start] --> B{Prüfen}', pt: 'graph TD; A[Início] --> B{Verificar}', ro: 'graph TD; A[Început] --> B{Verificare}', ar: 'graph TD; A[بداية] --> B{تحقق}', he: 'graph TD; A[התחלה] --> B{בדיקה}' }[UI_LANG] || 'graph TD; A[Start] --> B{Check}' // i18n-ignore — 예시 코드
const MMD_CDN_KEY = 'offidia:mermaid-cdn'
const MMD_CDN_URL = 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js'
const mmdCdnOn = () => lsGet(MMD_CDN_KEY, false) === true
function mermaidAttach(el, b, edit) {
  const body = el.querySelector('.body'), view = h('div', { class: 'mmd-view' })
  const apply = () => {
    const m = MMD_MODES.some(([k]) => k === b.mview) ? b.mview : edit ? 'split' : 'preview'
    el.dataset.mview = m
    for (const x of bar.children) x.classList.toggle('on', x.dataset.m === m)
    if (m !== 'code' && view._src !== (b.text || '')) mermaidPaint(view, b.text || '')
  }
  const bar = h('div', { class: 'mmd-modes' }, MMD_MODES.map(([m, label]) => h('button', { tabindex: '-1', dataset: { m }, onmousedown: (e) => e.preventDefault(), onclick: () => {
    const cur = blockById(b.id) || b
    if (S.mode === 'edit') commit(() => { cur.mview = m }, { render: false }); else cur.mview = m // 보기 모드: 화면 상태만
    b.mview = m
    apply()
  } }, label)))
  body.append(bar, view)
  apply()
}
// 입력이 잠시 멈추면 화면의 미리보기를 다시 그린다
let mmdTimer = 0
changeHooks.push(() => { clearTimeout(mmdTimer); mmdTimer = setTimeout(mermaidRefresh, 250) })
function mermaidRefresh() {
  if (!ui.blocks) return
  for (const view of $$('.mmd-view', ui.blocks)) {
    const row = view.closest('.blk'), b = row && blockById(row.dataset.id)
    if (b && row.dataset.mview !== 'code' && view._src !== (b.text || '')) mermaidPaint(view, b.text || '')
  }
}
function mermaidPaint(view, text) {
  view._src = text
  const r = mmdRender(text)
  if (r.svg) view.innerHTML = r.svg
  else view.replaceChildren(h('div', { class: 'mmd-msg' + (r.error ? ' err' : '') }, r.msg))
  if (mmdCdnOn() && text.trim()) void mmdCdnPaint(view, text)
}
let mmdLib = null
function mmdLoad() {
  if (mmdLib) return mmdLib
  mmdLib = new Promise((resolve, reject) => {
    if (window.mermaid && window.mermaid.render) return resolve(window.mermaid)
    if (navigator.onLine === false) return reject(new Error('offline'))
    const s = h('script', { src: MMD_CDN_URL, crossorigin: 'anonymous', referrerpolicy: 'no-referrer', 'data-transient': '' })
    s.onload = () => (window.mermaid && window.mermaid.render ? resolve(window.mermaid) : reject(new Error('mermaid')))
    s.onerror = () => { s.remove(); reject(new Error('load')) }
    document.head.append(s)
  }).then((lib) => {
    lib.initialize({ startOnLoad: false, securityLevel: 'strict', theme: matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'default' })
    return lib
  })
  mmdLib.catch(() => setTimeout(() => { mmdLib = null }, 60000)) // 실패하면 1분 뒤에 다시 시도할 수 있게
  return mmdLib
}
async function mmdCdnPaint(view, text) {
  const id = 'mmd-' + uid('g')
  try {
    const lib = await mmdLoad()
    const { svg } = await lib.render(id, text)
    if (view._src === text && document.contains(view)) view.innerHTML = svg
  } catch { /* 내장 렌더러가 그린 결과를 그대로 둔다 */ }
  for (const junk of [document.getElementById(id), document.getElementById('d' + id)]) if (junk && !ui.page.contains(junk)) junk.remove()
}

/** 주석·지시문·프런트매터를 걷어낸 줄들 */
function mmdLines(text) {
  const s = str(text).replace(/\r\n?/g, '\n').replace(/^\s*---\n[\s\S]*?\n---[ \t]*\n/, '').replace(/%%\{[\s\S]*?\}%%/g, '')
  return s.split('\n').map((l) => l.replace(/%%.*$/, '').trim()).filter(Boolean)
}
function mmdRender(text) {
  const lines = mmdLines(text)
  if (!lines.length) return { msg: tt('다이어그램 코드를 입력하세요. 예) {example}', { example: MMD_EXAMPLE }) }
  const head = lines[0]
  try {
    const m = head.match(/^(?:graph|flowchart)(?:\s+(TB|TD|BT|LR|RL))?\s*;?\s*(.*)$/i)
    if (m) return { svg: mmdFlowSvg(mmdFlowParse([m[2], ...lines.slice(1)], (m[1] || 'TD').toUpperCase())) }
    if (/^sequenceDiagram\b/i.test(head)) return { svg: mmdSeqSvg(mmdSeqParse(lines.slice(1))) }
  } catch (err) {
    return { msg: tt('다이어그램을 그릴 수 없습니다: {error}', { error: (err && err.message) || err }), error: true }
  }
  const kind = head.split(/[\s:;-]/)[0]
  return { msg: tt('지원하지 않는 다이어그램입니다 ({kind}).\n내장 렌더러는 flowchart/graph와 sequenceDiagram을 그립니다.', { kind })
    + (mmdCdnOn() ? '' : tt('\n더 보기(⋯) 메뉴에서 “Mermaid 온라인 렌더러”를 켜면 다른 문법도 그릴 수 있습니다.')) }
}
/** 라벨 글: 따옴표를 벗기고 <br>은 줄바꿈으로, 나머지 태그는 버린다. */
function mmdLabel(t) {
  t = str(t).trim()
  if (/^"[\s\S]*"$/.test(t)) t = t.slice(1, -1)
  if (/^`[\s\S]*`$/.test(t)) t = t.slice(1, -1)
  return t.replace(/<br\s*\/?>/gi, '\n').replace(/\\n/g, '\n').replace(/<[^>]*>/g, '').replace(/#quot;/g, '"').replace(/#(\d+);/g, (m0, n) => String.fromCharCode(Number(n)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').split('\n').map((l) => l.trim()).join('\n').trim()
}
let mmdCtx = null, mmdFont = ''
function mmdTextSize(text, px = 14) {
  const lines = String(text).split('\n')
  if (mmdCtx === null) {
    try { mmdCtx = document.createElement('canvas').getContext('2d') || false } catch { mmdCtx = false }
    mmdFont = getComputedStyle(document.body).fontFamily || 'sans-serif'
  }
  let w = 0
  for (const l of lines) {
    let lw = 0
    if (mmdCtx) { mmdCtx.font = `${px}px ${mmdFont}`; lw = mmdCtx.measureText(l).width }
    if (!lw) lw = Array.from(l).reduce((s, c) => s + (c.charCodeAt(0) > 0x2e7f ? px : px * 0.58), 0)
    w = Math.max(w, lw)
  }
  return { w: Math.ceil(w), h: lines.length * Math.round(px * 1.3), lines }
}
/** (x, y)를 가운데로 하는 여러 줄 글 */
function mmdText(x, y, text, { px = 14, anchor = 'middle', cls = 'mt' } = {}) {
  const lines = String(text).split('\n'), lh = Math.round(px * 1.3)
  const y0 = y - ((lines.length - 1) * lh) / 2
  return `<text class="${cls}" text-anchor="${anchor}" font-size="${px}" dominant-baseline="central">`
    + lines.map((l, i) => `<tspan x="${mmdN(x)}" y="${mmdN(y0 + i * lh)}">${escapeHtml(l) || ' '}</tspan>`).join('') + '</text>'
}
const mmdN = (v) => Math.round(v * 10) / 10
let mmdSeq = 0
/** 화살촉 정의. id가 문서에서 겹치지 않게 그림마다 번호를 붙인다. */
function mmdDefs(k) {
  return `<defs><marker id="${k}a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path class="mh" d="M0 0L10 5L0 10z"/></marker>`
    + `<marker id="${k}o" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><circle class="mh open" cx="5" cy="5" r="4"/></marker>`
    + `<marker id="${k}x" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path class="mh line" d="M1 1L9 9M9 1L1 9"/></marker>`
    + `<marker id="${k}v" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path class="mh line" d="M1 1L9 5L1 9"/></marker></defs>`
}
const mmdSvg = (x0, y0, w, ht, inner) => `<svg class="mmd-svg" xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(w)}" height="${Math.ceil(ht)}" viewBox="${mmdN(x0)} ${mmdN(y0)} ${Math.ceil(w)} ${Math.ceil(ht)}" role="img">${inner}</svg>`

// flowchart / graph ---------------------------------------------------------
const MMD_SHAPES = [['([', '])', 'stadium'], ['[[', ']]', 'sub'], ['[(', ')]', 'cyl'], ['((', '))', 'circle'], ['{{', '}}', 'hex'],
  ['[/', '/]', 'para'], ['[\\', '\\]', 'para2'], ['[/', '\\]', 'trap'], ['[\\', '/]', 'trap2'], ['>', ']', 'flag'], ['[', ']', 'rect'], ['(', ')', 'round'], ['{', '}', 'diamond']]
/** 세미콜론으로 문장 나누기(따옴표 안은 빼고) */
function mmdSplit(line) {
  const out = []
  let cur = '', q = false
  for (const c of line) {
    if (c === '"') q = !q
    if (c === ';' && !q) { out.push(cur.trim()); cur = '' } else cur += c
  }
  out.push(cur.trim())
  return out.filter(Boolean)
}
function mmdShapeAt(s, i) {
  for (const [op, cl, shape] of MMD_SHAPES) {
    if (!s.startsWith(op, i)) continue
    let j = i + op.length, text
    if (s[j] === '"') {
      const q = s.indexOf('"', j + 1)
      if (q < 0 || !s.startsWith(cl, q + 1)) continue
      text = s.slice(j + 1, q); j = q + 1
    } else {
      const e = s.indexOf(cl, j)
      if (e < 0) continue
      text = s.slice(j, e); j = e
    }
    return { shape, text: mmdLabel(text), end: j + cl.length }
  }
  return null
}
function mmdEdgeAt(s, i) {
  const t = s.slice(i)
  // 글이 가운데 있는 꼴: A -- 글 --> B · A == 글 ==> B · A -. 글 .-> B
  let m = /^(<)?(--|==|-\.)(?![-=.>|])(?![ox]\s)\s*((?:(?!--|==|\.-)[^|])+?)\s*(?:-{2,}|={2,}|\.+-)([>ox])?/.exec(t)
  if (m) return { end: i + m[0].length, label: mmdLabel(m[3]), style: m[2] === '==' ? 'thick' : m[2] === '-.' ? 'dot' : 'solid', head: m[4] || '', tail: m[1] ? '>' : '' }
  m = /^([<ox])?(-{2,}|={2,}|-\.+-|~{3,})([>ox])?(?:\s*\|([^|]*)\|)?/.exec(t)
  if (!m) return null
  return { end: i + m[0].length, label: mmdLabel(m[4] || ''), style: m[2][0] === '=' ? 'thick' : m[2].includes('.') ? 'dot' : m[2][0] === '~' ? 'none' : 'solid',
    head: m[3] || '', tail: m[1] === '<' ? '>' : m[1] || '' }
}
function mmdFlowParse(lines, dir) {
  const g = { dir, nodes: new Map(), edges: [], subs: [] }
  const stack = []
  const node = (id, shape, text) => {
    let n = g.nodes.get(id)
    if (!n) { n = { id, shape: 'rect', text: id, sub: null }; g.nodes.set(id, n) }
    if (stack.length) n.sub = stack[stack.length - 1] // subgraph 안에서 언급하면 그 안의 노드다
    if (shape) { n.shape = shape; n.text = text || id }
    return n
  }
  for (const raw of lines) for (const st of mmdSplit(raw)) {
    let m
    if ((m = st.match(/^subgraph\b\s*(.*)$/i))) {
      let id = m[1].trim(), title = id
      const t = id.match(/^(\S+?)\s*\[(.*)\]$/)
      if (t) { id = t[1]; title = t[2] }
      const sub = { id: id || 'sub' + g.subs.length, title: mmdLabel(title), parent: stack.length ? stack[stack.length - 1] : null }
      g.subs.push(sub); stack.push(sub)
      continue
    }
    if (/^end$/i.test(st)) { stack.pop(); continue }
    if (/^(classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\b/i.test(st)) continue
    let i = 0
    const ws = () => { while (st[i] === ' ' || st[i] === '\t') i++ }
    const group = () => {
      const out = []
      for (;;) {
        ws()
        const idm = /^[^\s[\](){}<>|&;"=~.:-]+/.exec(st.slice(i))
        if (!idm) break
        i += idm[0].length
        const sh = mmdShapeAt(st, i)
        if (sh) i = sh.end
        const cls = /^:::[\w-]+/.exec(st.slice(i))
        if (cls) i += cls[0].length
        out.push(node(idm[0], sh && sh.shape, sh && sh.text))
        ws()
        if (st[i] !== '&') break
        i++
      }
      return out
    }
    let prev = group()
    while (prev.length) {
      ws()
      const e = mmdEdgeAt(st, i)
      if (!e) break
      i = e.end
      const next = group()
      for (const a of prev) for (const b of next) g.edges.push({ from: a.id, to: b.id, label: e.label, style: e.style, head: e.head, tail: e.tail })
      prev = next
    }
  }
  if (!g.nodes.size) throw new Error(tt('노드가 없습니다'))
  return g
}
function mmdNodeSize(n) {
  const s = mmdTextSize(n.text)
  let w = s.w + 28, ht = s.h + 18
  if (n.shape === 'diamond') { w = s.w + 56; ht = s.h + 36 }
  else if (n.shape === 'circle') { w = ht = Math.max(s.w, s.h) + 24 }
  else if (n.shape === 'hex' || n.shape === 'para' || n.shape === 'para2' || n.shape === 'trap' || n.shape === 'trap2') w = s.w + 48
  else if (n.shape === 'stadium' || n.shape === 'flag' || n.shape === 'sub') w = s.w + 40
  else if (n.shape === 'cyl') ht = s.h + 32
  return { w: Math.max(44, w), h: Math.max(36, ht) }
}
function mmdShape(n) {
  const { x, y, w, h: ht } = n, l = x - w / 2, r = x + w / 2, t = y - ht / 2, b = y + ht / 2, N = mmdN
  const poly = (pts) => `<polygon class="mn" points="${pts.map((p) => N(p[0]) + ',' + N(p[1])).join(' ')}"/>`
  const rect = (rx) => `<rect class="mn" x="${N(l)}" y="${N(t)}" width="${N(w)}" height="${N(ht)}" rx="${rx}"/>`
  switch (n.shape) {
    case 'round': return rect(8)
    case 'stadium': return rect(N(ht / 2))
    case 'sub': return rect(0) + `<path class="me" d="M${N(l + 8)} ${N(t)}V${N(b)}M${N(r - 8)} ${N(t)}V${N(b)}"/>`
    case 'cyl': return `<path class="mn" d="M${N(l)} ${N(t + 7)}a${N(w / 2)} 7 0 0 1 ${N(w)} 0V${N(b - 7)}a${N(w / 2)} 7 0 0 1 ${N(-w)} 0z"/><path class="me" d="M${N(l)} ${N(t + 7)}a${N(w / 2)} 7 0 0 0 ${N(w)} 0"/>`
    case 'circle': return `<circle class="mn" cx="${N(x)}" cy="${N(y)}" r="${N(w / 2)}"/>`
    case 'diamond': return poly([[x, t], [r, y], [x, b], [l, y]])
    case 'hex': return poly([[l + 12, t], [r - 12, t], [r, y], [r - 12, b], [l + 12, b], [l, y]])
    case 'para': return poly([[l + 12, t], [r, t], [r - 12, b], [l, b]])
    case 'para2': return poly([[l, t], [r - 12, t], [r, b], [l + 12, b]])
    case 'trap': return poly([[l + 12, t], [r - 12, t], [r, b], [l, b]])
    case 'trap2': return poly([[l, t], [r, t], [r - 12, b], [l + 12, b]])
    case 'flag': return poly([[l, t], [r, t], [r, b], [l, b], [l + 12, y]])
    default: return rect(3)
  }
}
/** 층을 나눠 배치하는 단순한 그래프 그리기: 순환 끊기 → 층 매기기 → 층 안 순서(무게중심) → 좌표 → 곡선 */
function mmdFlowSvg(g) {
  const horiz = g.dir === 'LR' || g.dir === 'RL', flip = g.dir === 'BT' || g.dir === 'RL'
  const nodes = [...g.nodes.values()]
  nodes.forEach((n, i) => { Object.assign(n, mmdNodeSize(n)); n.i = i; n.top = n.sub; while (n.top && n.top.parent) n.top = n.top.parent })
  const E = g.edges.filter((e) => e.from !== e.to).map((e) => ({ e, u: g.nodes.get(e.from).i, v: g.nodes.get(e.to).i, rev: false }))
  // 1. 순환 끊기: 깊이 우선 탐색에서 되돌아가는 간선은 뒤집어서 층을 매긴다
  const outs = nodes.map(() => []), indeg = nodes.map(() => 0)
  for (const x of E) { outs[x.u].push(x); indeg[x.v]++ }
  const mark = nodes.map(() => 0)
  const dfs = (u) => { mark[u] = 1; for (const x of outs[u]) { if (mark[x.v] === 1) x.rev = true; else if (!mark[x.v]) dfs(x.v) } mark[u] = 2 }
  nodes.forEach((n, i) => { if (!indeg[i] && !mark[i]) dfs(i) })
  nodes.forEach((n, i) => { if (!mark[i]) dfs(i) })
  // 2. 층: 가장 긴 경로
  const lo = (x) => (x.rev ? x.v : x.u), hi = (x) => (x.rev ? x.u : x.v)
  const dag = nodes.map(() => []), deg = nodes.map(() => 0), rank = nodes.map(() => 0)
  for (const x of E) { dag[lo(x)].push(hi(x)); deg[hi(x)]++ }
  const queue = nodes.map((n, i) => i).filter((i) => !deg[i])
  for (let q = 0; q < queue.length; q++) { const u = queue[q]; for (const v of dag[u]) { rank[v] = Math.max(rank[v], rank[u] + 1); if (!--deg[v]) queue.push(v) } }
  // 3. 배치용 노드: 진짜 노드 + 여러 층을 건너는 간선의 꺾임점
  const L = nodes.map((n, i) => ({ n, r: rank[i], sw: horiz ? n.h : n.w, sh: horiz ? n.w : n.h, up: [], down: [], top: n.top, o: 0, x: 0 }))
  for (const x of E) {
    const a = lo(x), b = hi(x)
    x.chain = [a]
    for (let r = rank[a] + 1; r < rank[b]; r++) { L.push({ n: null, r, sw: 8, sh: 0, up: [], down: [], top: null, o: 0, x: 0 }); x.chain.push(L.length - 1) }
    x.chain.push(b)
    for (let k = 0; k + 1 < x.chain.length; k++) { L[x.chain[k]].down.push(x.chain[k + 1]); L[x.chain[k + 1]].up.push(x.chain[k]) }
  }
  const R = Math.max(...L.map((v) => v.r)) + 1
  const layers = Array.from({ length: R }, () => [])
  L.forEach((v, i) => layers[v.r].push(i))
  const number = (lay) => lay.forEach((i, k) => { L[i].o = k })
  layers.forEach(number)
  // 4. 층 안 순서: 이웃 층의 무게중심으로 여러 번 쓸어 정렬. 같은 subgraph의 노드는 붙여 둔다.
  const subOrd = new Map(g.subs.map((s, i) => [s, i]))
  const avg = (list, f) => list.reduce((s, j) => s + f(L[j]), 0) / list.length
  for (let it = 0; it < 8; it++) {
    const down = it % 2 === 0
    for (let k = 1; k < R; k++) {
      const lay = layers[down ? k : R - 1 - k]
      const gsum = new Map()
      for (const i of lay) {
        const v = L[i], nb = down ? v.up : v.down
        v.bc = nb.length ? avg(nb, (w) => w.o) : v.o
        if (v.top) { const s = gsum.get(v.top) || [0, 0]; s[0] += v.bc; s[1]++; gsum.set(v.top, s) }
      }
      const key = (v) => (v.top ? gsum.get(v.top)[0] / gsum.get(v.top)[1] : v.bc)
      lay.sort((p, q) => key(L[p]) - key(L[q]) || (L[p].top !== L[q].top ? (subOrd.get(L[p].top) ?? -1) - (subOrd.get(L[q].top) ?? -1) : 0) || L[p].bc - L[q].bc || L[p].o - L[q].o)
      number(lay)
    }
  }
  // 5. 좌표. 층 안: 순서를 지키며 이웃들의 가운데로 끌어당긴다(왼쪽부터·오른쪽부터 놓은 두 답의 평균).
  const SEP = 28, hasLabel = g.edges.some((e) => e.label)
  const labelMax = g.edges.reduce((m, e) => { const s = e.label ? mmdTextSize(e.label, 12) : { w: 0, h: 0 }; return Math.max(m, horiz ? s.w : s.h) }, 0)
  const GAP = Math.max(46, hasLabel ? labelMax + 34 : 0)
  for (const lay of layers) { let x = 0; for (const i of lay) { L[i].x = x + L[i].sw / 2; x += L[i].sw + SEP } const off = (x - SEP) / 2; for (const i of lay) L[i].x -= off }
  const sep = (a, b) => (L[a].sw + L[b].sw) / 2 + (L[a].n && L[b].n ? SEP : SEP / 2)
  const place = (lay, want) => {
    const xl = [], xr = []
    lay.forEach((i, k) => { xl[k] = k ? Math.max(want[k], xl[k - 1] + sep(lay[k - 1], i)) : want[k] })
    for (let k = lay.length - 1; k >= 0; k--) xr[k] = k < lay.length - 1 ? Math.min(want[k], xr[k + 1] - sep(lay[k], lay[k + 1])) : want[k]
    lay.forEach((i, k) => { L[i].x = (xl[k] + xr[k]) / 2 })
  }
  for (let it = 0; it < 10; it++) {
    const down = it % 2 === 0
    for (let k = it < 2 ? 1 : 0; k < R; k++) {
      const lay = layers[down ? k : R - 1 - k]
      place(lay, lay.map((i) => {
        const v = L[i], nb = it < 2 ? (down ? v.up : v.down) : [...v.up, ...v.down]
        return nb.length ? avg(nb, (w) => w.x) : v.x
      }))
    }
  }
  const rankSize = layers.map((lay) => Math.max(0, ...lay.map((i) => L[i].sh)))
  const rankPos = []
  let acc = 0
  for (let r = 0; r < R; r++) { rankPos[r] = acc + rankSize[r] / 2; acc += rankSize[r] + GAP }
  const total = acc - GAP
  for (const v of L) {
    const ry = flip ? total - rankPos[v.r] : rankPos[v.r]
    v.px = horiz ? ry : v.x
    v.py = horiz ? v.x : ry
    if (v.n) { v.n.x = v.px; v.n.y = v.py }
  }
  // 6. 그리기
  const k = 'mmd' + (++mmdSeq), N = mmdN
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  const grow = (x0, y0, x1, y1) => { box.x0 = Math.min(box.x0, x0); box.y0 = Math.min(box.y0, y0); box.x1 = Math.max(box.x1, x1); box.y1 = Math.max(box.y1, y1) }
  for (const n of nodes) grow(n.x - n.w / 2, n.y - n.h / 2, n.x + n.w / 2, n.y + n.h / 2)
  // subgraph 상자: 안쪽 것부터 크기를 정한다
  let subsSvg = ''
  const depthOf = (s) => { let d = 0; for (let p = s.parent; p; p = p.parent) d++; return d }
  for (const s of g.subs.slice().sort((a, b) => depthOf(b) - depthOf(a))) {
    const inside = (n) => { for (let p = n.sub; p; p = p.parent) if (p === s) return true; return false }
    const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
    for (const n of nodes) if (inside(n)) { b.x0 = Math.min(b.x0, n.x - n.w / 2); b.y0 = Math.min(b.y0, n.y - n.h / 2); b.x1 = Math.max(b.x1, n.x + n.w / 2); b.y1 = Math.max(b.y1, n.y + n.h / 2) }
    for (const c of g.subs) if (c.parent === s && c.box) { b.x0 = Math.min(b.x0, c.box.x0); b.y0 = Math.min(b.y0, c.box.y0); b.x1 = Math.max(b.x1, c.box.x1); b.y1 = Math.max(b.y1, c.box.y1) }
    if (b.x0 === Infinity) continue
    const tw = mmdTextSize(s.title, 12).w + 20, mid = (b.x0 + b.x1) / 2, half = Math.max((b.x1 - b.x0) / 2 + 12, tw / 2)
    s.box = { x0: mid - half, y0: b.y0 - 26, x1: mid + half, y1: b.y1 + 12 }
    grow(s.box.x0, s.box.y0, s.box.x1, s.box.y1)
    subsSvg = `<rect class="ms" x="${N(s.box.x0)}" y="${N(s.box.y0)}" width="${N(s.box.x1 - s.box.x0)}" height="${N(s.box.y1 - s.box.y0)}" rx="5"/>`
      + mmdText(mid, s.box.y0 + 12, s.title.split('\n')[0], { px: 12, cls: 'mt sub' }) + subsSvg
  }
  let edgesSvg = '', labelsSvg = ''
  const sgn = flip ? -1 : 1
  const side = (v, d) => (horiz ? [v.px + (d * sgn * v.sh) / 2, v.py] : [v.px, v.py + (d * sgn * v.sh) / 2])
  const markers = { '>': 'a', o: 'o', x: 'x' }
  for (const x of E) {
    const e = x.e
    if (e.style === 'none') continue
    const pts = x.chain.map((i, j) => (j === 0 ? side(L[i], 1) : j === x.chain.length - 1 ? side(L[i], -1) : [L[i].px, L[i].py]))
    for (const q of pts) grow(q[0] - 4, q[1] - 4, q[0] + 4, q[1] + 4)
    let d = `M${N(pts[0][0])} ${N(pts[0][1])}`
    for (let j = 1; j < pts.length; j++) {
      const [ax, ay] = pts[j - 1], [bx, by] = pts[j]
      d += horiz ? `C${N((ax + bx) / 2)} ${N(ay)} ${N((ax + bx) / 2)} ${N(by)} ${N(bx)} ${N(by)}` : `C${N(ax)} ${N((ay + by) / 2)} ${N(bx)} ${N((ay + by) / 2)} ${N(bx)} ${N(by)}`
    }
    // 뒤집어 놓은 간선은 경로의 시작 쪽이 진짜 도착점이다
    const endM = x.rev ? e.tail : e.head, startM = x.rev ? e.head : e.tail
    edgesSvg += `<path class="me ${e.style}" d="${d}"${endM ? ` marker-end="url(#${k}${markers[endM]})"` : ''}${startM ? ` marker-start="url(#${k}${markers[startM]})"` : ''}/>`
    if (e.label) {
      const j = Math.floor(pts.length / 2), s = mmdTextSize(e.label, 12)
      const mx = (pts[j - 1][0] + pts[j][0]) / 2, my = (pts[j - 1][1] + pts[j][1]) / 2
      labelsSvg += `<rect class="ml" x="${N(mx - s.w / 2 - 4)}" y="${N(my - s.h / 2 - 2)}" width="${s.w + 8}" height="${s.h + 4}" rx="3"/>` + mmdText(mx, my, e.label, { px: 12 })
      grow(mx - s.w / 2 - 4, my - s.h / 2 - 2, mx + s.w / 2 + 4, my + s.h / 2 + 2)
    }
  }
  for (const e of g.edges) { // 자기 자신으로 돌아오는 간선
    if (e.from !== e.to || e.style === 'none') continue
    const n = g.nodes.get(e.from), rx = n.x + n.w / 2
    edgesSvg += `<path class="me ${e.style}" d="M${N(rx)} ${N(n.y - 8)}C${N(rx + 38)} ${N(n.y - 30)} ${N(rx + 38)} ${N(n.y + 30)} ${N(rx)} ${N(n.y + 8)}"${e.head ? ` marker-end="url(#${k}${markers[e.head]})"` : ''}/>`
    const s = e.label ? mmdTextSize(e.label, 12) : { w: 0, h: 0 }
    if (e.label) labelsSvg += mmdText(rx + 34 + s.w / 2, n.y, e.label, { px: 12 })
    grow(rx, n.y - 30, rx + 36 + s.w, n.y + 30)
  }
  const nodesSvg = nodes.map((n) => mmdShape(n) + mmdText(n.x, n.y, n.text)).join('')
  const pad = 10
  return mmdSvg(box.x0 - pad, box.y0 - pad, box.x1 - box.x0 + pad * 2, box.y1 - box.y0 + pad * 2, mmdDefs(k) + subsSvg + edgesSvg + nodesSvg + labelsSvg)
}

// sequenceDiagram -----------------------------------------------------------
const MMD_SEQ_ARROW = /^(.+?)\s*(<<-->>|<<->>|-->>|->>|--x|-x|--\)|-\)|-->|->)\s*([+-])?\s*([^:]+?)\s*(?::\s*(.*))?$/
function mmdSeqParse(lines) {
  const P = [], byId = new Map(), items = []
  const part = (id, label, actor) => {
    id = id.trim()
    let p = byId.get(id)
    if (!p) { p = { id, label: id, actor: false }; byId.set(id, p); P.push(p) }
    if (label != null) p.label = mmdLabel(label)
    if (actor) p.actor = true
    return p
  }
  let auto = false
  for (const st of lines) {
    let m
    if ((m = st.match(/^(participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/i))) part(m[2], m[3] != null ? m[3] : null, /^actor$/i.test(m[1]))
    else if (/^autonumber\b/i.test(st)) auto = true
    else if ((m = st.match(/^note\s+(right of|left of|over)\s+([^:]+):\s*(.*)$/i))) items.push({ k: 'note', side: m[1].toLowerCase().split(' ')[0], ps: m[2].split(',').map((s) => part(s)), text: mmdLabel(m[3]) })
    else if ((m = st.match(/^(loop|alt|opt|par|critical|break|rect)\b\s*(.*)$/i))) items.push({ k: 'open', kind: m[1].toLowerCase(), text: /^rect$/i.test(m[1]) ? '' : mmdLabel(m[2]) })
    else if ((m = st.match(/^(else|and|option)\b\s*(.*)$/i))) items.push({ k: 'else', text: mmdLabel(m[2]) })
    else if (/^end$/i.test(st)) items.push({ k: 'close' })
    else if ((m = st.match(/^(activate|deactivate)\s+(.+)$/i))) items.push({ k: m[1].toLowerCase(), p: part(m[2]) })
    else if (/^(title|box|link|links|properties|create|destroy|accTitle|accDescr)\b/i.test(st)) continue
    else if ((m = st.match(MMD_SEQ_ARROW))) items.push({ k: 'msg', from: part(m[1]), to: part(m[4]), arrow: m[2], act: m[3] || '', text: mmdLabel(m[5] || '') })
  }
  if (!P.length) throw new Error(tt('참여자가 없습니다'))
  return { P, items, auto }
}
function mmdSeqSvg(d) {
  const { P, items } = d, N = mmdN, k = 'mmd' + (++mmdSeq)
  P.forEach((p, i) => { const s = mmdTextSize(p.label); p.i = i; p.w = Math.max(84, s.w + 28); p.h = Math.max(36, s.h + 16) })
  const headH = Math.max(...P.map((p) => p.h))
  let num = 0
  for (const it of items) if (it.k === 'msg') { if (d.auto) it.text = `${++num}. ${it.text}`; it.size = mmdTextSize(it.text, 13) } else if (it.k === 'note') it.size = mmdTextSize(it.text, 13)
  // 참여자 사이 간격: 그 사이를 오가는 글이 들어갈 만큼
  const gap = P.slice(1).map((p, i) => (P[i].w + p.w) / 2 + 24)
  const widen = (a, b, need) => {
    if (a === b || a < 0 || b >= P.length) return
    let have = 0
    for (let j = a; j < b; j++) have += gap[j]
    if (need > have) for (let j = a; j < b; j++) gap[j] += (need - have) / (b - a)
  }
  for (const it of items) {
    if (it.k === 'msg') {
      const a = Math.min(it.from.i, it.to.i), b = Math.max(it.from.i, it.to.i)
      if (a === b) widen(a, a + 1, it.size.w + 70); else widen(a, b, it.size.w + 36)
    } else if (it.k === 'note') {
      const i = it.ps[0].i
      if (it.side === 'right') widen(i, i + 1, it.size.w + 50); else if (it.side === 'left') widen(i - 1, i, it.size.w + 50)
    }
  }
  let x = 0
  P.forEach((p, i) => { p.x = x; x += gap[i] || 0 })
  const box = { x0: -P[0].w / 2, x1: P[P.length - 1].x + P[P.length - 1].w / 2 }
  const growX = (a, b) => { box.x0 = Math.min(box.x0, a); box.x1 = Math.max(box.x1, b) }
  let y = headH + 22, body = '', notes = '', framesSvg = '', bars = ''
  const frames = [], active = new Map()
  const touch = (a, b) => { growX(a, b); for (const f of frames) { f.x0 = Math.min(f.x0, a); f.x1 = Math.max(f.x1, b) } }
  const activate = (p, at) => { if (!active.has(p)) active.set(p, []); active.get(p).push(at) }
  const deactivate = (p, at) => {
    const st = active.get(p)
    if (!st || !st.length) return
    const y0 = st.pop(), off = st.length * 4
    bars += `<rect class="mact" x="${N(p.x - 5 + off)}" y="${N(y0)}" width="10" height="${N(Math.max(8, at - y0))}"/>`
  }
  for (const it of items) {
    if (it.k === 'msg') {
      const dot = it.arrow.includes('--') ? ' dot' : ''
      const head = /x$/.test(it.arrow) ? 'x' : /\)$/.test(it.arrow) ? 'v' : />>$/.test(it.arrow) ? 'a' : ''
      const both = it.arrow.startsWith('<<')
      const mk = (head ? ` marker-end="url(#${k}${head})"` : '') + (both ? ` marker-start="url(#${k}a)"` : '')
      if (it.from === it.to) {
        const px = it.from.x
        body += `<path class="me${dot}" d="M${N(px)} ${N(y)}h36v22H${N(px + 2)}"${mk}/>` + mmdText(px + 44, y + 11, it.text, { px: 13, anchor: 'start' })
        touch(px - 10, px + 50 + it.size.w)
        if (it.act === '+') activate(it.to, y + 22)
        if (it.act === '-') deactivate(it.from, y + 22)
        y += 22 + 18
      } else {
        const x1 = it.from.x, x2 = it.to.x, ly = y + it.size.h + 4
        if (it.text) body += mmdText((x1 + x2) / 2, y + it.size.h / 2, it.text, { px: 13 })
        body += `<path class="me${dot}" d="M${N(x1)} ${N(ly)}H${N(x2)}"${mk}/>`
        touch(Math.min(x1, x2, (x1 + x2) / 2 - it.size.w / 2), Math.max(x1, x2, (x1 + x2) / 2 + it.size.w / 2))
        if (it.act === '+') activate(it.to, ly)
        if (it.act === '-') deactivate(it.from, ly)
        y = ly + 18
      }
    } else if (it.k === 'note') {
      const xs = it.ps.map((p) => p.x), lo = Math.min(...xs), hi = Math.max(...xs)
      let w = it.size.w + 20, nx
      const ht = it.size.h + 12
      if (it.side === 'right') nx = hi + 12
      else if (it.side === 'left') nx = lo - 12 - w
      else { w = Math.max(w, hi - lo + 40); nx = (lo + hi) / 2 - w / 2 }
      notes += `<rect class="mnote" x="${N(nx)}" y="${N(y)}" width="${N(w)}" height="${ht}" rx="2"/>` + mmdText(nx + w / 2, y + ht / 2, it.text, { px: 13 })
      touch(nx, nx + w)
      y += ht + 14
    } else if (it.k === 'open') {
      frames.push({ kind: it.kind, text: it.text, y0: y, x0: Infinity, x1: -Infinity, elses: [], inner: 0 })
      y += 30
    } else if (it.k === 'else') {
      const f = frames[frames.length - 1]
      if (f) { f.elses.push({ y: y - 4, text: it.text }); y += 24 }
    } else if (it.k === 'close') {
      const f = frames.pop()
      if (!f) continue
      if (f.x0 === Infinity) { f.x0 = P[0].x; f.x1 = P[P.length - 1].x }
      const pad = 14 + f.inner * 8, fx = f.x0 - pad, fw = f.x1 - f.x0 + pad * 2, tab = mmdTextSize(f.kind, 12).w + 14
      let s = `<rect class="mframe" x="${N(fx)}" y="${N(f.y0)}" width="${N(fw)}" height="${N(y - f.y0)}" rx="3"/>`
      if (f.kind !== 'rect') s += `<path class="mtab" d="M${N(fx)} ${N(f.y0)}h${tab}v14l-6 6H${N(fx)}z"/>` + mmdText(fx + 6, f.y0 + 10, f.kind, { px: 12, anchor: 'start', cls: 'mt b' })
        + (f.text ? mmdText(fx + tab + 8, f.y0 + 10, `[${f.text.replace(/\n/g, ' ')}]`, { px: 12, anchor: 'start' }) : '')
      for (const el of f.elses) s += `<path class="mframe dot" d="M${N(fx)} ${N(el.y)}h${N(fw)}"/>` + (el.text ? mmdText(fx + 10, el.y + 11, `[${el.text.replace(/\n/g, ' ')}]`, { px: 12, anchor: 'start' }) : '')
      framesSvg += s
      growX(fx, Math.max(fx + fw, fx + tab + 16 + (f.text ? mmdTextSize(f.text, 12).w + 16 : 0)))
      const outer = frames[frames.length - 1]
      if (outer) { outer.x0 = Math.min(outer.x0, f.x0 - pad + 14); outer.x1 = Math.max(outer.x1, f.x1 + pad - 14); outer.inner = Math.max(outer.inner, f.inner + 1) }
      y += 14
    } else if (it.k === 'activate') activate(it.p, y - 12)
    else if (it.k === 'deactivate') deactivate(it.p, y - 12)
  }
  for (const [p, st] of active) while (st.length) deactivate(p, y)
  y += 6
  const lines = P.map((p) => `<path class="mlife" d="M${N(p.x)} ${N(headH)}V${N(y)}"/>`).join('')
  const actor = (p, top) => `<rect class="mn" x="${N(p.x - p.w / 2)}" y="${N(top + (headH - p.h) / 2)}" width="${N(p.w)}" height="${p.h}" rx="${p.actor ? N(p.h / 2) : 3}"/>` + mmdText(p.x, top + headH / 2, p.label)
  const heads = P.map((p) => actor(p, 0) + actor(p, y)).join('')
  const pad = 10
  return mmdSvg(box.x0 - pad, -pad, box.x1 - box.x0 + pad * 2, y + headH + pad * 2, mmdDefs(k) + framesSvg + lines + bars + body + notes + heads)
}

