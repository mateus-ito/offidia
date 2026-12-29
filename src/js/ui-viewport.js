// ---- Visible viewport: keep floating UI above the on-screen keyboard ----------
// Mobile browsers and Android WebView shrink or shift the visual viewport when
// the keyboard opens. Layout-viewport metrics (innerHeight / 100vh) then leave
// dropdowns under the keyboard, and the resulting resize/scroll events used to
// dismiss those dropdowns while their text field was focused.
const VIEW_PAD = 8
const TEXT_FIELD_SKIP = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'file', 'hidden', 'image', 'color'])
let viewFrame = 0

/** Visible rectangle in layout-viewport coordinates (visualViewport when present). */
function viewBox() {
  const vv = window.visualViewport
  if (vv && vv.width && vv.height) {
    return { left: vv.offsetLeft, top: vv.offsetTop, width: vv.width, height: vv.height, right: vv.offsetLeft + vv.width, bottom: vv.offsetTop + vv.height }
  }
  return { left: 0, top: 0, width: innerWidth, height: innerHeight, right: innerWidth, bottom: innerHeight }
}
function snapRect(r) {
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
}
/** Attach a floater to body without moving an already-mounted node (moving blurs the focused field). */
function mountFloat(el) {
  if (el.parentNode !== document.body) document.body.append(el)
}
function isTextField(el) {
  if (!(el instanceof Element)) return false
  if (el.isContentEditable) return true
  if (el.tagName === 'TEXTAREA') return !el.disabled && !el.readOnly
  if (el.tagName !== 'INPUT') return false
  if (el.disabled || el.readOnly) return false
  return !TEXT_FIELD_SKIP.has((el.type || 'text').toLowerCase())
}
/** True when a floating layer currently holds a focused text field (keyboard is likely open or opening). */
function floatHasTextFocus() {
  const a = document.activeElement
  if (!isTextField(a)) return false
  if (a.classList.contains('menu-filter')) return true
  return !!a.closest('.menu, .dbpop, .texpop, .fmtbar, .lnk-edit')
}
/** On scroll, only touch devices keep a focused floater open (the keyboard scrolls the field into view).
 *  With a mouse there is no on-screen keyboard, so scrolling the page dismisses popups as before. */
const keepFloatOnScroll = () => touchFirst() && floatHasTextFocus()
/** Where to attach a floater: the anchor's current box, or the last known one when a re-render replaced or hid the anchor. */
function liveRect(anchor, last) {
  if (!anchor || anchor.isConnected === false) return last || null // virtual anchors ({ getBoundingClientRect }) have no isConnected
  const r = anchor.getBoundingClientRect()
  return r.width || r.height || !last ? snapRect(r) : last
}
/** Layout box of a position:fixed floater. Unlike getBoundingClientRect it ignores the opening animation's scale. */
function floatBox(el) {
  const left = el.offsetLeft, top = el.offsetTop, width = el.offsetWidth, height = el.offsetHeight
  return { left, top, width, height, right: left + width, bottom: top + height }
}
function syncViewCss() {
  const v = viewBox()
  const root = document.documentElement.style
  root.setProperty('--vvh', Math.round(v.height) + 'px')
  root.setProperty('--vvw', Math.round(v.width) + 'px')
  root.setProperty('--vvt', Math.round(v.top) + 'px')
  root.setProperty('--vvl', Math.round(v.left) + 'px')
}
/** Cap size and shift a position:fixed floater so it stays inside the visible viewport. One that already fits is left alone. */
function clampFloat(el) {
  if (!el || !el.isConnected) return
  const v = viewBox()
  const maxH = Math.max(80, v.height - VIEW_PAD * 2)
  const maxW = Math.max(80, v.width - VIEW_PAD * 2)
  if (el.offsetHeight > maxH) el.style.maxHeight = maxH + 'px'
  if (el.offsetWidth > maxW) el.style.maxWidth = maxW + 'px'
  const r = floatBox(el)
  let top = r.top, left = r.left
  if (r.bottom > v.bottom - VIEW_PAD) top = v.bottom - VIEW_PAD - r.height
  if (top < v.top + VIEW_PAD) top = v.top + VIEW_PAD
  if (r.right > v.right - VIEW_PAD) left = v.right - VIEW_PAD - r.width
  if (left < v.left + VIEW_PAD) left = v.left + VIEW_PAD
  if (top !== r.top) { el.style.bottom = ''; el.style.top = Math.round(top) + 'px' }
  if (left !== r.left) el.style.left = Math.round(left) + 'px'
}
function menuAnchorRect() {
  if (typeof selMenu !== 'undefined' && selMenu && selMenu.s && selMenu.s.isConnected) return selMenu.s.getBoundingClientRect()
  if (typeof dtMenu !== 'undefined' && dtMenu && dtMenu.inp && dtMenu.inp.isConnected) return dtMenu.inp.getBoundingClientRect()
  return menu && liveRect(menu.anchor, menu.rect)
}
function pinSelMenu() {
  if (typeof selMenu === 'undefined' || !selMenu || !menu || selMenu.m !== menu) return
  const el = menu.el, s = selMenu.s
  if (!el.querySelector('.menu-q') || !s || !s.isConnected) return
  const rect = s.getBoundingClientRect()
  const bottom = (parseFloat(el.style.top) || el.offsetTop) + el.offsetHeight
  el.style.minWidth = el.offsetWidth + 'px'
  if ((parseFloat(el.style.top) || 0) < rect.top) {
    el.style.top = 'auto'
    el.style.bottom = Math.round(innerHeight - bottom) + 'px'
    // Keep the pinned box inside the visible viewport after the keyboard shrinks it.
    clampFloat(el)
  }
}
function placeBlockCmd() {
  if (typeof blockCmd === 'undefined' || !blockCmd || !blockCmd.input || !blockCmd.input.isConnected) return
  const input = blockCmd.input
  const v = viewBox()
  const row = blockCmd.row && blockCmd.row.isConnected ? blockCmd.row.getBoundingClientRect() : null
  if (row) { // same place openBlockCmd() picks: just under the block
    input.style.left = popX(row, 248) + 'px'
    input.style.top = Math.max(v.top + VIEW_PAD, Math.min(row.bottom + 4, v.bottom - 48)) + 'px'
  } else clampFloat(input)
  if (menu && menu.el) placePopup(menu.el, floatBox(input))
}
function repositionOpenFloats() {
  syncViewCss()
  if (typeof menu !== 'undefined' && menu && menu.el && menu.el.isConnected) {
    const rect = menuAnchorRect()
    if (rect) placePopup(menu.el, rect)
    pinSelMenu()
    clampFloat(menu.el)
  }
  if (typeof pop !== 'undefined' && pop && pop.el && pop.el.isConnected) {
    const rect = liveRect(pop.anchor, pop.rect)
    if (rect) { pop.rect = rect; placePop(pop.el, rect) }
  }
  if (typeof texPop !== 'undefined' && texPop && texPop.el && texPop.el.isConnected) {
    const rect = liveRect(texPop.anchor, texPop.rect)
    if (rect) { texPop.rect = rect; placePopup(texPop.el, rect) }
  }
  placeBlockCmd()
  if (typeof fmtEl !== 'undefined' && fmtEl && fmtEl.isConnected) {
    if (typeof fmtLink !== 'undefined' && fmtLink) clampFloat(fmtEl)
    else if (typeof updateFmt === 'function') updateFmt()
  }
  if (typeof LP !== 'undefined' && LP.edit && LP.edit.box && LP.edit.box.isConnected) {
    const { box, a, dy } = LP.edit
    if (a.isConnected) placeLinkPop(box, a, a.getBoundingClientRect().top + dy)
    else clampFloat(box)
  }
}
/** Viewport changed because of the keyboard (or a similar visual shift): keep focused input dropdowns open. */
function onViewChange() {
  syncViewCss()
  if (!floatHasTextFocus()) return false
  if (viewFrame) cancelAnimationFrame(viewFrame)
  viewFrame = requestAnimationFrame(() => { viewFrame = 0; repositionOpenFloats() })
  repositionOpenFloats()
  return true
}
function viewInit() {
  syncViewCss()
  const on = () => { onViewChange() }
  window.addEventListener('resize', on)
  if (window.visualViewport) {
    visualViewport.addEventListener('resize', on)
    visualViewport.addEventListener('scroll', on)
  }
}
