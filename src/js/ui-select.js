// ---- 고르기 칸(<select>): 운영체제 목록 대신 앱 메뉴로 펼친다 -------------------------
// 값과 change 이벤트는 그대로 <select> 가 맡는다(화살표 키로 바꾸기, 자동화 테스트의 selectOption 도 그대로 된다).
// 바뀌는 것은 펼친 목록의 모습뿐이다: 운영체제 목록은 기호·이모지의 폭이 제각각이라 글자가 들쭉날쭉했다.
// 앱 메뉴는 아이콘 칸 너비가 고정이고 지금 값에 ✓ 가 붙는다. 옵션의 아이콘은 data-ic(아이콘 이름)로 준다.
// 속성을 고르는 칸(popPropSel)은 목록 위에 검색 칸이 붙는다.
let selMenu = null // { s, m } 지금 메뉴로 펼친 고르기 칸
let selSkip = false // 펼친 칸을 다시 눌렀다: 닫기만 한다
const selUsable = (s) => s instanceof HTMLSelectElement && !s.multiple && !(s.size > 1) && !s.disabled && !s.classList.contains('native')
function selInit() {
  document.addEventListener('mousedown', (e) => {
    const s = e.target
    if (e.button !== 0 || !selUsable(s)) return
    e.preventDefault() // 운영체제 목록을 열지 않는다
    s.focus({ preventScroll: true })
    selSkip = !!(menu && selMenu && selMenu.m === menu && selMenu.s === s) // 바깥 누름 처리(events.js)가 이미 닫는다
  }, true)
  document.addEventListener('click', (e) => {
    const s = e.target
    if (!selUsable(s)) return
    if (selSkip) { selSkip = false; return }
    openSelMenu(s)
  }, true)
  // 대화상자(.modal-back)가 떠 있으면 전역 키 처리가 메뉴까지 오지 않으므로 여기서 먼저 받는다
  window.addEventListener('keydown', (e) => {
    if (selMenu && menu && selMenu.m === menu) {
      const n = menu.items.length
      const stop = () => { e.preventDefault(); e.stopImmediatePropagation() }
      if (menu.head && menu.head.contains(e.target)) { // 검색 칸: 조합 중인 키와 글자 · 커서 키는 입력 칸의 것
        if (e.isComposing || e.keyCode === 229) { e.stopImmediatePropagation(); return }
        if (e.key === ' ' || e.key === 'Home' || e.key === 'End') return
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { stop(); if (n) setActive((menu.active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n) }
      else if (e.key === 'Home' || e.key === 'End') { stop(); if (n) setActive(e.key === 'Home' ? 0 : n - 1) }
      else if (e.key === 'Enter' || e.key === ' ') { stop(); pickMenu(menu.active) }
      else if (e.key === 'Escape') { stop(); closeMenu() }
      else if (e.key === 'Tab') closeMenu()
      return
    }
    const s = e.target
    if (!selUsable(s)) return
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) {
      e.preventDefault(); e.stopImmediatePropagation(); openSelMenu(s)
    }
  }, true)
  // 메뉴 밖에서 값이 바뀌면(화살표 키 · 자동화) 펼친 목록은 낡았다
  document.addEventListener('change', (e) => { if (selMenu && menu && selMenu.m === menu && e.target === selMenu.s) closeMenu() }, true)
}
/** 손가락으로 쓰는 기기: 검색 칸에 저절로 포커스를 주지 않는다(화면 키보드가 목록을 가린다) */
const touchFirst = () => matchMedia('(pointer: coarse)').matches
function openSelMenu(s) {
  const items = []
  const add = (o) => {
    if (o.hidden) return
    items.push({ label: o.textContent, icon: o.dataset.ic || '', checked: o.selected, off: o.disabled, action: () => selPick(s, o.value) })
  }
  for (const c of s.children) {
    if (c.tagName === 'OPTGROUP') { items.push({ section: c.label }); for (const o of c.children) add(o) } else if (c.tagName === 'OPTION') add(c)
  }
  if (!items.some((it) => it.icon)) for (const it of items) delete it.icon // 아이콘이 하나도 없으면 칸도 두지 않는다
  const toCur = () => { const cur = m.items.findIndex((it) => it.checked); if (cur >= 0) setActive(cur) }
  let input = null, inHead = false // inHead: 검색 칸에 포커스가 있었다
  if (s.classList.contains('prop-sel')) {
    input = laySearch((q) => {
      if (!menu || menu !== m) return
      fillMenu(q ? items.filter((it) => !it.section && it.label.toLowerCase().includes(q)) : items)
      if (!q) toCur()
    })
    input.addEventListener('focus', () => { inHead = true })
  }
  const rect = s.getBoundingClientRect()
  const m = openMenu(rect, items, { keyboard: true, cls: 'menu-sel', minWidth: s.offsetWidth, head: input && h('div', { class: 'menu-q' }, input),
    onClose: () => {
      if (selMenu && selMenu.m === m) selMenu = null
      if (inHead && s.isConnected && document.activeElement === document.body) s.focus({ preventScroll: true }) // 키보드로 이어서 쓸 수 있게
    } })
  selMenu = { s, m }
  toCur()
  if (!input) return
  // 거르는 동안 메뉴가 움직이지 않게: 폭을 지키고, 위로 펼쳤으면 아래쪽을 고르기 칸에 붙여 둔다
  pinSelMenu()
  if (!touchFirst()) input.focus({ preventScroll: true })
}
function selPick(s, v) {
  if (!s.isConnected || s.value === v) return
  s.value = v
  s.dispatchEvent(new Event('input', { bubbles: true }))
  s.dispatchEvent(new Event('change', { bubbles: true }))
}
/** 닫힌 고르기 칸에도 지금 값의 아이콘을 보인다(옵션에 data-ic 가 있을 때) */
function selShowIcon(s) {
  const o = s.selectedOptions[0], name = o && o.dataset.ic
  s.classList.toggle('has-ic', !!name)
  if (name) s.style.setProperty('--sel-ic', svgIconUrl(name, '#8f8e8a'))
  else s.style.removeProperty('--sel-ic')
}
