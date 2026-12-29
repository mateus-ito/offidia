// ===================================================================
// E. 팝업: 메뉴, 슬래시 명령, 서식 도구, 블록 메뉴, 드래그 이동, 이미지, 이모지
// ===================================================================
let menu = null

// ---- 펼친 팝업의 여는 단추를 다시 누르면 닫기만 한다 ---------------------------------------------
// 팝업(메뉴 · 팝오버 · 아이콘 고르기 · 수식 창)은 바깥을 누르는 mousedown에 닫히고, 여는 단추는 click(손잡이는 pointerup)에서
// 연다. 그래서 펼친 채 여는 단추를 다시 누르면 닫혔다가 곧바로 다시 열려 펼침 움직임만 되풀이됐다.
// 누름으로 연 팝업은 그 단추 자리(rect)를 적어 두고(popOpened), 팝업이 떠 있는 동안 그 자리를 다시 누르면 그 누름 끝에서
// 같은 자리로 여는 것을 막는다(popRepress — 바깥 누름 처리가 이미 닫았거나, 여는 쪽이 닫는다).
// 고르기 칸 · 날짜 칸은 저마다 처리하므로(ui-select.js selSkip · ui-datetime.js dtSkip) 입력 칸을 누른 것은 보지 않는다.
const POP_OPENED = [] // { el: 팝업, rect: 연 단추 자리, layer: 단추가 든 팝업(본문이면 null) }
const POP_LAYER = '.menu, .dbpop, .texpop, .fmtbar, .modal-back'
let popDown = null // 이번 누름의 시작: { layer }
let popEnd = null // 지금 처리 중인 누름 끝(pointerup · click): { x, y, layer }
let popPress = null // 이번 누름이 떠 있는 팝업의 여는 단추를 다시 누른 것: { rect, x, y }
const popIn = (r, x, y) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1
const popSame = (a, b) => Math.abs(a.left - b.left) < 3 && Math.abs(a.top - b.top) < 3 && Math.abs(a.width - b.width) < 3 && Math.abs(a.height - b.height) < 3
function popInit() {
  // window의 capture: 문서의 바깥 누름 처리(팝업 닫기)보다 먼저 본다
  addEventListener('pointerdown', (e) => {
    popPress = null
    for (let i = POP_OPENED.length - 1; i >= 0; i--) if (!POP_OPENED[i].el.isConnected) POP_OPENED.splice(i, 1)
    const t = e.target instanceof Element ? e.target : null
    const layer = t && t.closest(POP_LAYER)
    popDown = { layer }
    if (!t || e.button !== 0 || t.closest('input, select, textarea')) return
    const hit = POP_OPENED.find((o) => !o.el.contains(t) && o.layer === layer && popIn(o.rect, e.clientX, e.clientY))
    if (hit) popPress = { rect: hit.rect, x: e.clientX, y: e.clientY }
  }, true)
  const end = (e) => {
    const t = e.target instanceof Element ? e.target : null
    let x = e.clientX, y = e.clientY, layer = popDown ? popDown.layer : null
    if (e.type === 'click' && e.detail === 0 && t) { // 키보드(Enter · Space)로 누른 단추: 단추의 가운데를 누른 것으로
      const b = t.getBoundingClientRect()
      x = b.left + b.width / 2; y = b.top + b.height / 2; layer = t.closest(POP_LAYER)
    }
    const cur = popEnd = { x, y, layer }
    setTimeout(() => { if (popEnd === cur) popEnd = null; if (e.type === 'click') popPress = null }, 0)
  }
  addEventListener('pointerup', end, true)
  addEventListener('click', end, true)
}
/** 팝업 el을 rect 자리에 연다: 누름으로 열었으면(누른 곳이 rect 안) 여는 단추로 적어 둔다.
 *  팝업 안의 항목으로 같은 자리에 다시 열면(켜고 끄는 항목 뒤 메뉴 다시 열기 등) 앞의 것을 잇는다. */
function popOpened(el, rect) {
  const i = POP_OPENED.findIndex((o) => o.el === el)
  const was = i >= 0 ? POP_OPENED.splice(i, 1)[0] : null
  const r = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }
  const e = popEnd
  if (!(r.width || r.height)) return
  if (was && !(e && popIn(r, e.x, e.y))) { POP_OPENED.push({ el, rect: r, layer: was.layer }); return } // 화면 키보드 등으로 자리만 다시 잡았다
  if (!e) return
  let layer = e.layer
  if (!popIn(r, e.x, e.y)) { const prev = POP_OPENED.find((o) => !o.el.isConnected && popSame(o.rect, r)); if (!prev) return; layer = prev.layer }
  POP_OPENED.push({ el, rect: r, layer })
}
/** 이 열기가 떠 있던 팝업의 여는 단추를 다시 누른 것인가. 그렇다면 열지 않는다(부른 쪽이 남은 팝업을 닫고 돌아간다). */
function popRepress(rect) {
  const p = popPress
  if (!p || !popEnd || !rect || !popIn(rect, p.x, p.y) || !popSame(rect, p.rect)) return false
  popPress = null
  return true
}

function placePopup(el, rect) {
  el.style.left = '-9999px'; el.style.top = '0px'; el.style.bottom = ''; el.style.maxHeight = ''
  mountFloat(el)
  const v = viewBox()
  const maxH = Math.max(80, v.height - 16)
  if (el.offsetHeight > maxH) el.style.maxHeight = maxH + 'px'
  const w = el.offsetWidth, ht = el.offsetHeight
  const x = popX(rect, w) // 화면 방향의 시작 쪽 가장자리에 맞춘다(text-dir.js)
  let y = rect.bottom + 6
  if (y + ht > v.bottom - 8) y = Math.max(v.top + 8, rect.top - ht - 6)
  if (y + ht > v.bottom - 8) y = Math.max(v.top + 8, v.bottom - 8 - Math.min(ht, maxH))
  if (y < v.top + 8) y = v.top + 8
  el.style.left = x + 'px'; el.style.top = y + 'px'
  moOrigin(el, rect) // 연 자리에서 펼쳐지게
  popOpened(el, rect)
  if (menu && menu.el === el) menu.rect = snapRect(rect)
  clampFloat(el)
}
/** 여는 단추를 다시 눌러 닫은 것이면 null(메뉴를 열지 않는다). head: 목록 위에 붙어 있는 칸(검색) — 다시 채워도 남는다 */
function openMenu(rect, items, { onClose, keyboard = false, cls = '', minWidth = 0, head = null } = {}) {
  if (popRepress(rect)) { closeMenu(); return null }
  closeMenu()
  menu = { el: h('div', { class: 'menu' + (cls ? ' ' + cls : ''), role: 'menu' }), items: [], active: 0, onClose, keyboard, head }
  if (head) { menu.el.classList.add('has-head'); menu.el.append(head) }
  if (minWidth) menu.el.style.minWidth = Math.round(minWidth) + 'px'
  fillMenu(items)
  menu.rect = snapRect(rect)
  placePopup(menu.el, rect)
  return menu
}
function fillMenu(items) {
  const m = menu
  if (m.items.length) m.el.classList.remove('mo-in') // 걸러 다시 채우면 차례 등장 없이 바로
  while (m.el.lastChild && m.el.lastChild !== m.head) m.el.lastChild.remove() // 검색 칸은 떼지 않는다(포커스 · 한글 조합이 끊기지 않게)
  m.items = []
  for (const it of items) {
    if (it.section) { m.el.append(h('div', { class: 'sec' }, it.section)); continue }
    const idx = m.items.length
    if (it.control) {
      it.control.addEventListener('focusin', () => setActive(idx))
      m.items.push({ ...it, row: it.control })
      m.el.append(it.control)
      continue
    }
    // 고른 상태는 오른쪽 ✓ 아이콘으로: it.checked, 또는 글 끝의 '  ✓'(예전 표기).
    // 켜고 끄는 설정은 it.toggle(true · false): 오른쪽에 스위치(.tgl)를 둔다
    let label = it.label, checked = !!it.checked
    if (typeof label === 'string' && /\s+✓$/.test(label)) { label = label.replace(/\s+✓$/, ''); checked = true }
    const sw = 'toggle' in it, hint = it.hint && shortcutLabel(it.hint)
    const row = h('div', { class: 'item' + (it.danger ? ' danger' : '') + (it.off ? ' off' : ''), role: sw ? 'menuitemcheckbox' : 'menuitem',
      'aria-checked': sw ? String(!!it.toggle) : checked ? 'true' : null, 'aria-disabled': it.off ? 'true' : null,
      onmousedown: (e) => e.preventDefault(), onclick: () => { if (!it.off) pickMenu(idx) }, onmousemove: () => { if (m.active !== idx) setActive(idx) } },
    it.icon != null ? h('span', { class: 'ic' }, uiIcon(it.icon)) : null,
    h('span', { class: 'lb' }, label, hint ? h('small', { title: typeof hint === 'string' ? hint : null }, hint) : null),
    sw ? h('span', { class: 'tgl' + (it.toggle ? ' on' : '') }) : checked ? h('span', { class: 'mk' }, svgIcon('check')) : null)
    m.items.push({ ...it, row })
    m.el.append(row)
  }
  if (!m.items.length) m.el.append(h('div', { class: 'empty' }, tt('결과 없음')))
  setActive(0)
}
function setActive(i) {
  if (!menu) return
  menu.items.forEach((it, k) => it.row.classList.toggle('active', k === i))
  menu.active = i
  const row = menu.items[i] && menu.items[i].row
  if (row) row.scrollIntoView({ block: 'nearest' })
}
function pickMenu(i) {
  const it = menu && menu.items[i]
  if (!it || it.off) return
  if (it.control) { it.control.querySelector('input').focus(); return }
  closeMenu()
  if (it.action) it.action()
}
function closeMenu() {
  if (!menu) return
  const m = menu
  menu = null
  m.el.remove()
  if (m.onClose) m.onClose()
}
function menuKeydown(e) {
  if (!menu || !menu.keyboard) return false
  if (e.key === 'Tab' && menu.items[menu.active]?.control?.contains(e.target)) {
    e.preventDefault()
    e.target.blur()
    setActive((menu.active + (e.shiftKey ? menu.items.length - 1 : 1)) % menu.items.length)
    return true
  }
  const n = menu.items.length
  if (e.key === 'ArrowDown') { e.preventDefault(); if (n) setActive((menu.active + 1) % n); return true }
  if (e.key === 'ArrowUp') { e.preventDefault(); if (n) setActive((menu.active - 1 + n) % n); return true }
  if (e.key === 'Enter' || e.key === 'Tab') { if (!n) { closeMenu(); return false } e.preventDefault(); pickMenu(menu.active); return true }
  if (e.key === 'Escape') { e.preventDefault(); closeMenu(); return true }
  return false
}

