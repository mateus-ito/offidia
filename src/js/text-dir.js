// ---- 글 방향: 오른쪽에서 왼쪽으로 쓰는 글(아랍어 · 히브리어 · 페르시아어 · 우르두어 …) — 이슈 #36 ----------------------
// 노션처럼(2026-12-21 실측) 글 블록마다 첫 글자(문자)로 방향을 정한다 — 노션은 dir=auto지만 브라우저의 auto는 빈 블록을 늘
// 왼쪽에서 오른쪽으로 보아, 아래 textDirOf로 직접 판정해 dir을 단다(글자가 없으면 달지 않아 페이지 · 화면 방향을 따른다).
// 아랍어 문단은 오른쪽에 붙고, 블록이 flex라 글머리표 · 번호 · 체크박스 · 토글 삼각형 · 콜아웃 아이콘 · 들여쓰기(padding-inline-start)도
// 함께 오른쪽으로 간다.
// - 영어로 시작하는 아랍어 줄처럼 자동이 틀리면 블록 메뉴 › 글 방향에서 직접 정한다: b.dir = 'ltr' | 'rtl'(없으면 자동).
// - ⋮⋮ 손잡이 · 댓글 배지 같은 UI는 블록 방향이 아니라 화면 방향(UI_RTL)을 따른다(노션도 한국어 화면에서는 아랍어 블록의 손잡이를 왼쪽에 둔다).
// - 코드 · 수식 블록은 늘 왼쪽에서 오른쪽. 단순 표는 칸마다 자동이고(노션은 단순 표를 자동 판정에서 뺀다) 표 전체 방향은 블록 메뉴로 정한다.
// - 블록 메뉴의 "글 방향"은 노션처럼 평소엔 숨긴다: 화면이 RTL 언어이거나, 설정 › 모양 › "방향 컨트롤 항상 보이기"를
//   켰거나, 이미 방향을 정한 블록이 있을 때 보인다.
const TEXT_DIR_KEY = 'offidia:dir-controls'
const TEXT_DIRS = ['ltr', 'rtl']
/** 블록 요소에 줄 dir 값. null이면 두지 않는다(부모 = 페이지 · 화면 방향을 따른다) */
function blockDirAttr(b) {
  if (TEXT_DIRS.includes(b.dir)) return b.dir
  if (b.type === 'code' || b.type === 'equation') return 'ltr'
  return TEXT_TYPES.has(b.type) ? 'auto' : null
}
/** 블록 메뉴에 "글 방향"을 보일까 */
const dirControlsOn = () => UI_RTL || lsGet(TEXT_DIR_KEY, false) === true
function setDirControls(on) { lsSet(TEXT_DIR_KEY, on ? true : null) }
/** 요소에 실제로 쓰인 글 방향이 오른쪽에서 왼쪽인가(dir=auto의 판정 결과 포함) */
const isRtlEl = (el) => !!el && el.nodeType === 1 && getComputedStyle(el).direction === 'rtl'
/** 화면 방향 기준의 가로 변위: 오른쪽에서 왼쪽 화면이면 부호를 뒤집는다(크기 조절 손잡이 · 끌기) */
const uiDx = (dx) => (UI_RTL ? -dx : dx)
/** 기준 사각형에 붙여 띄우는 창의 x: 화면 방향의 시작 쪽 가장자리를 맞추고 보이는 화면(visualViewport) 안에 둔다 */
const popX = (rect, w) => {
  const v = typeof viewBox === 'function' ? viewBox() : { left: 0, right: innerWidth }
  return Math.max(v.left + 8, Math.min(UI_RTL ? rect.right - w : rect.left, v.right - w - 8))
}

function setBlockDir(ids, d) {
  commit(() => { for (const id of ids) { const b = blockById(id); if (!b) continue; if (TEXT_DIRS.includes(d)) b.dir = d; else delete b.dir } })
  if (BS.ids.length) focusSink()
}
const textDirLabel = (d) => (d === 'ltr' ? tt('왼쪽에서 오른쪽') : d === 'rtl' ? tt('오른쪽에서 왼쪽') : tt('자동', null, 'dir'))
/** 블록 메뉴 항목: 글 방향 › 자동 · 왼쪽에서 오른쪽 · 오른쪽에서 왼쪽. 고른 블록이 모두 같은 방향이면 그 항목에 ✓ */
function textDirMenuItems(heads, rect) {
  const blocks = heads.map((id) => blockById(id)).filter(Boolean)
  if (!blocks.length || (!dirControlsOn() && !blocks.some((b) => TEXT_DIRS.includes(b.dir)))) return []
  const cur = new Set(blocks.map((b) => (TEXT_DIRS.includes(b.dir) ? b.dir : '')))
  const one = cur.size === 1 ? [...cur][0] : null
  return [{ label: tt('글 방향'), icon: '⇄', hint: one != null ? textDirLabel(one) : null, action: () => openMenu(rect, ['', 'ltr', 'rtl'].map((d) => ({
    label: textDirLabel(d), checked: one === d, hint: d ? null : tt('첫 글자로 정합니다'),
    action: () => setBlockDir(selHeads().length ? selHeads() : heads, d) })), { keyboard: true }) }]
}

// ---- 자동 방향: 첫 '강한' 글자(문자)로 정한다 ----
// 브라우저의 dir=auto는 글자가 없으면(빈 블록 · 숫자만) 부모와 상관없이 늘 왼쪽에서 오른쪽이라, 아랍어 화면의 빈 줄이 왼쪽에 붙는다.
// 그래서 직접 판정한다: 글자가 있으면 그 방향, 없으면 dir을 두지 않아 부모(페이지 · 콜아웃 · 화면)를 따른다. 칠 때마다 다시 판정한다.
const RTL_CHAR = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/
/** 글의 방향: 첫 문자가 오른쪽에서 왼쪽 글자면 'rtl', 다른 글자면 'ltr', 문자가 없으면 null */
function textDirOf(text) {
  const m = /\p{L}/u.exec(String(text || ''))
  return m ? (RTL_CHAR.test(m[0]) ? 'rtl' : 'ltr') : null
}
// 판정에서 빼는 것: 인라인 코드 · 단축키 · 수식. "<code>Ctrl+Z</code> تراجع"이나 "<code>npm i</code>로 설치" 같은 줄은 코드 뒤의 글이 방향을 정한다
const DIR_SKIP = 'code, kbd, [data-tex]'
/** 요소 글의 방향(textDirOf와 같다): 코드 · 수식 안의 글자는 건너뛴다 */
function elDirOf(el) {
  if (!el) return null
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const p = n.parentElement
    if (p && p !== el && p.closest(DIR_SKIP) && el.contains(p.closest(DIR_SKIP))) continue
    const d = textDirOf(n.data)
    if (d) return d
  }
  return null
}
/** el(data-dir-auto)의 dir을 src 요소의 글로 정한다. 글자가 없으면 dir을 지워 부모를 따르게 한다 */
function setElDir(el, src) {
  const d = elDirOf(src)
  if (d) { if (el.getAttribute('dir') !== d) el.setAttribute('dir', d) } else if (el.hasAttribute('dir')) el.removeAttribute('dir')
}
/** 그린 블록 요소에 방향을 단다(view-page.js renderBlock): 자동이면 글로 판정하고, 칠 때 다시 판정하도록 표시해 둔다 */
function applyBlockDir(row, b) {
  const d = blockDirAttr(b)
  if (d === 'auto') {
    row.dataset.dirAuto = ''
    setElDir(row, row.querySelector('.txt'))
  } else if (d) row.setAttribute('dir', d)
}
/** 자동 방향인 글 칸(제목 · 표의 칸 …): 글로 판정하고 칠 때 다시 판정한다 */
function autoDirEl(el) {
  el.dataset.dirAuto = ''
  setElDir(el, el)
  return el
}
// 칠 때: 글 칸을 품은 가장 가까운 자동 방향 요소(블록 · 제목 · 표의 칸)를 다시 판정한다
document.addEventListener('input', (e) => {
  const t = e.target
  if (!t || !t.closest) return
  const own = t.closest('[data-dir-auto]')
  if (!own) return
  const txt = own.matches('.txt, .page-title') ? own : own.querySelector('.txt')
  if (txt === t || own === t || (txt && txt.contains(t))) setElDir(own, txt || own)
}, true)
