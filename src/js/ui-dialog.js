// ---- 대화상자와 알림 -----------------------------------------------------------
/** actions: [{label, value, primary, danger, run}] — run은 클릭(사용자 제스처) 안에서 바로 실행된다.
 *  onOpen({ el, close }): 띄운 뒤 한 번 불린다. close(v)로 단추 없이 닫을 수 있다(기다리던 일이 끝났을 때 등).
 *  head: true → .xp-head(icon + 제목 + 닫기 단추), cls → .modal에 덧붙일 class. */
function modal({ title, body, actions = [{ label: tt('확인'), value: true, primary: true }], onOpen, icon = '', head = false, cls = '' }) {
  closeMenu(); hideFmt()
  return new Promise((resolve) => {
    let done = false
    const finish = (v) => { if (done) return; done = true; back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v) }
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null) } }
    const btns = actions.map((a) => h('button', { class: a.primary ? 'primary' : a.danger ? 'danger' : null,
      onclick: () => finish(a.run ? a.run() : a.value === undefined ? null : a.value) }, ico(a.label)))
    const titleEl = head
      ? h('div', { class: 'xp-head' }, h('h2', null, icon ? iconSlot(icon) : null, title),
        h('button', { type: 'button', class: 'xp-x', title: tt('닫기 (Esc)'), 'aria-label': tt('닫기'), onclick: () => finish(null) }, svgIcon('x')))
      : h('h2', null, title)
    const back = h('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === back) finish(null) } },
      h('div', { class: 'modal' + (cls ? ' ' + cls : ''), role: 'dialog', 'aria-modal': 'true' }, titleEl,
        typeof body === 'string' ? h('p', null, body) : body, h('div', { class: 'acts' }, btns)))
    document.body.append(back)
    document.addEventListener('keydown', onKey, true)
    const i = actions.findIndex((a) => a.primary)
    ;(btns[i >= 0 ? i : btns.length - 1] || back).focus()
    if (onOpen) onOpen({ el: back, close: finish })
  })
}
let toastEl = null, toastTimer = 0
/** 알림: 한 일의 결과 · 안내. 진행(…하는 중 · 비율)은 알림이 아니라 상단 바의 상태 표시에 보인다(sync-progress.js의 busyJob).
 *  o.anchor: 화면 아래가 아니라 그 요소 바로 밑에 띄운다(누른 단추의 결과) */
function toast(msg, ms = 2800, o = {}) {
  if (!toastEl) { toastEl = h('div', { class: 'toast', role: 'status' }); document.body.append(toastEl) }
  toastEl.textContent = msg
  toastEl.classList.remove('mo-leaving')
  if (!toastEl.hidden) moBump(toastEl) // 떠 있는 알림에 새 글: 살짝 다시 튄다
  toastEl.hidden = false
  toastPlace(o.anchor)
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => moHide(toastEl), ms)
}
/** 단추 밑: 가운데를 단추에 맞추되 화면 밖으로 나가지 않게. right로 잡는다 — left로 잡으면 오른쪽 끝의 단추에서
 *  남은 폭만큼 줄어든 너비로 글이 여러 줄로 접힌다 */
function toastPlace(anchor) {
  const r = anchor && anchor.isConnected ? anchor.getBoundingClientRect() : null, at = !!(r && r.width)
  toastEl.classList.toggle('toast-at', at)
  if (!at) { toastEl.style.right = toastEl.style.top = ''; return }
  const vw = document.documentElement.clientWidth
  toastEl.style.right = '8px'
  const w = toastEl.offsetWidth
  toastEl.style.right = Math.round(Math.max(8, Math.min(vw - w - 8, vw - (r.left + r.width / 2) - w / 2))) + 'px'
  const th = toastEl.offsetHeight, over = r.bottom + 8 + th > innerHeight // 하단 표시줄의 항목처럼 아래에 자리가 없으면 위에
  toastEl.style.top = Math.round(over ? r.top - 8 - th : r.bottom + 8) + 'px'
}
function hideToast() { clearTimeout(toastTimer); if (toastEl && !toastEl.hidden) moHide(toastEl) }
function copyText(text, msg) {
  const fallback = () => {
    const ta = h('textarea', { style: 'position:fixed;opacity:0' })
    ta.value = text; document.body.append(ta); ta.select()
    try { document.execCommand('copy'); toast(msg) } catch { toast(tt('복사하지 못했습니다')) }
    ta.remove()
  }
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(() => toast(msg), fallback)
  else fallback()
}


// ---- 안내 말풍선(노션처럼 어두운 두어 줄): 마우스를 올려 두면 잠시 뒤 그 아래에 뜬다 ------------------------------
// 글자열이면 코드에 적은 고정 문구만 넘긴다(<b>로 강조). 사용자가 쓴 글(속성 설명 등)은 DOM 노드를 만드는 함수로 넘긴다.
// opts.place: 'top'(요소 위, 왼쪽 맞춤) | 'left'(요소 왼쪽) — 자리가 모자라면 기본 자리(아래 가운데)로. opts.cls: 말풍선에 더할 클래스.
// 누르거나 끌기 시작하면 바로 걷는다.
let tipEl = null, tipTimer = 0
function hoverTip(el, html, opts) {
  el.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch' || e.buttons) return
    clearTimeout(tipTimer)
    tipTimer = setTimeout(() => showTip(el, html, opts), 400)
  })
  el.addEventListener('pointerleave', hideTip)
}
function showTip(el, html, opts = {}) {
  hideTip()
  if (!el.isConnected) return
  tipEl = h('div', { class: 'hint-tip' + (opts.cls ? ' ' + opts.cls : ''), role: 'tooltip' })
  if (typeof html === 'function') tipEl.append(html())
  else tipEl.innerHTML = html
  document.body.append(tipEl)
  const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, ht = tipEl.offsetHeight
  const clampX = (x) => Math.round(Math.max(8, Math.min(innerWidth - w - 8, x)))
  let left = clampX(r.left + r.width / 2 - w / 2), top = r.bottom + 8 + ht > innerHeight - 8 ? r.top - ht - 8 : r.bottom + 8
  if (opts.place === 'top' && r.top - ht - 6 >= 8) { left = clampX(r.left); top = r.top - ht - 6 }
  else if (opts.place === 'left' && r.left - w - 8 >= 8) { left = Math.round(r.left - w - 8); top = Math.max(8, Math.min(innerHeight - ht - 8, r.top + r.height / 2 - ht / 2)) }
  tipEl.style.left = left + 'px'
  tipEl.style.top = Math.round(top) + 'px'
  for (const t of ['pointerdown', 'keydown', 'wheel']) addEventListener(t, hideTip, { capture: true, once: true })
}
function hideTip() {
  clearTimeout(tipTimer)
  if (tipEl) { tipEl.remove(); tipEl = null }
}
