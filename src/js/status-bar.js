// ---- 하단 상태 표시줄 -------------------------------------------------------------------------------
// 저장 · 동기화 · 진행 상태(ui.status)와 플러그인 상태 항목(ui.plgStatus)은 기본으로 상단 바에 있다. 설정 › 모양 › 상태 표시 위치를
// "화면 아래"로 바꾸면 그 두 요소를 옵시디언처럼 본문 아래의 얇은 줄(.botbar)로 옮긴다(이슈 #41). 같은 요소를 옮기는 것이라 진행은 늘 한 곳에만 보인다.
// 하단 줄에는 지금 페이지(글을 고르면 고른 글)의 단어 · 글자 수도 보이고, 누르면 ⋯ 메뉴 아래와 같은 자세한 통계가 뜬다.
// 자리는 이 브라우저에만 기억한다.
const SB_KEY = 'offidia:status-bar'
const SB = { el: null, words: null, timer: 0 }
const statusBarBottom = () => lsGet(SB_KEY, null) === 'bottom'
function setStatusBar(where) {
  lsSet(SB_KEY, where === 'bottom' ? 'bottom' : null)
  statusBarPlace()
  statusBarPaint()
}
/** 설정대로 자리를 잡는다(buildShell과 설정을 바꿀 때) */
function statusBarPlace() {
  const on = statusBarBottom()
  document.body.classList.toggle('botbar-on', on)
  if (on) {
    if (!SB.el) {
      SB.words = h('button', { class: 'bb-words', type: 'button', 'aria-haspopup': 'dialog', onclick: (e) => openPageStats(e.currentTarget) })
      SB.el = h('footer', { class: 'botbar', 'aria-label': tt('상태 표시줄') })
      const later = () => { if (!SB.el.isConnected) return; clearTimeout(SB.timer); SB.timer = setTimeout(statusBarPaint, 150) }
      for (const ev of ['selectionchange', 'pointerup', 'keyup']) document.addEventListener(ev, later) // 블록 선택은 selectionchange가 오지 않는다
      changeHooks.push(later)
    }
    SB.el.append(ui.plgStatus, SB.words, ui.status)
    ui.main.append(SB.el)
  } else if (SB.el) {
    SB.el.remove()
    ui.shareBtn.before(ui.plgStatus, ui.status)
  }
}
function statusBarPaint() {
  const p = curPage()
  if (!SB.el || !SB.el.isConnected || !p) return
  const n = (v) => v.toLocaleString(UI_LOCALE)
  let text
  if (p.db) { const rows = dbRows(p).length; text = tt('행 {rows}개', { rows: n(rows), n: rows }) }
  else {
    const sel = grabSelection(), on = !!(sel && sel.text.trim()), s = textStats(on ? sel.text : (p.blocks || []).map(blockPlain).join('\n'))
    text = (on ? tt('선택 영역') + ': ' : '') + tt('단어 {words}개', { words: n(s.words), n: s.words }) + ' · ' + tt('글자 {chars}자', { chars: n(s.chars), n: s.chars })
  }
  if (SB.words.textContent !== text) SB.words.textContent = text
}
function openPageStats(anchor) {
  const p = curPage()
  if (p) openPop(anchor, () => pageStatsEl(p), { cls: 'bb-stats' })
}
