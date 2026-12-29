// ---- 글 안 링크: 누르면 이동, 마우스를 올리면 작은 창(대상 · 복사 · 편집) -----------------------------------------
// 노션 실측(2026-12-19)에 맞춘다: 글 안 링크는 편집 중에도 한 번 누르면 이동한다(문서 안 페이지는 이 탭, 다른 주소는 새 탭).
// 고치기는 링크에 마우스를 올리면 아래에 뜨는 작은 창의 "편집"으로 한다 — 페이지 또는 URL · 링크 제목 · 링크 제거.
// 대상은 멘션(data-page)이 아닌 보통 링크 <a href>다. 문서 안 페이지 링크(#p/ID, #p/ID/b/블록)는 그 페이지의 아이콘 · 제목을,
// 다른 주소는 🌐와 주소를 보인다. 링크 입력(서식 막대의 링크 · Ctrl+K)과 편집 창의 주소 칸은 페이지 제목으로도 찾는다(linkSuggest).

/** 글 안의 보통 링크(멘션 · 페이지 링크 블록이 아닌 것). 아니면 null */
function plainLinkOf(t) {
  const a = t && t.nodeType === 1 && t.closest('a[href]')
  return a && !a.hasAttribute('data-page') && !a.classList.contains('plink') && a.closest('.txt') ? a : null
}
/** '#p/ID' · '#p/ID/b/블록' → 페이지 id. 아니면 '' */
function linkPageId(href) {
  const m = /^#p\/([^/]+)/.exec(str(href))
  if (!m) return ''
  try { return decodeURIComponent(m[1]) } catch { return m[1] }
}
/** 주소처럼 보이는 글(그대로 링크로): 스킴 · # · 경로 · example.com 꼴 */
const looksLikeUrl = (s) => /^([a-z][\w+.-]*:|#|\/|\.\.?\/)/i.test(s) || /^[\w-]+(\.[\w-]+)+(\/|$)/.test(s)
/** 링크 따라가기: 문서 안(#…)은 이 탭에서, 다른 주소는 새 탭에서 */
function followLink(href) {
  hideLinkPop()
  if (href.startsWith('#')) location.hash = href
  else window.open(href, '_blank', 'noopener')
}
function copyLink(href) {
  if (linkPageId(href)) { copyText(location.href.split('#')[0] + href, tt('페이지 링크를 복사했습니다')); return }
  let url = href
  try { url = new URL(href, location.href).href } catch {}
  copyText(url, tt('링크를 복사했습니다'))
}
const linkIcon = (node) => h('span', { class: 'lp-ic' }, node)

// ---- 페이지 찾기 목록: 입력 칸 아래에 제목이 맞는 페이지. 주소처럼 보이는 글이면 Enter는 주소 그대로 ----
function linkSuggest(input, list, pick) {
  let hits = [], act = -1
  const mark = () => [...list.children].forEach((c, i) => c.classList.toggle('active', i === act))
  const paint = () => {
    list.replaceChildren(...hits.map((p, i) => h('div', { class: 'item', role: 'option',
      onmousedown: (e) => e.preventDefault(), onmouseenter: () => { act = i; mark() }, onclick: () => pick(p) },
    linkIcon(pageIcon(p)), h('span', { class: 'lb' }, p.title || tt('제목 없음'), pathHint(p) ? h('small', null, pathHint(p)) : null))))
    list.hidden = !hits.length
    mark()
  }
  list.hidden = true
  return {
    refresh() {
      const v = input.value.trim()
      hits = v ? pageMatches(v, 6) : []
      act = hits.length && !looksLikeUrl(v) ? 0 : -1
      paint()
    },
    clear() { hits = []; act = -1; paint() },
    /** 화살표 · Enter를 맡았으면 true */
    key(e) {
      if (!hits.length || e.isComposing || e.keyCode === 229) return false
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        act = e.key === 'ArrowDown' ? (act + 1) % hits.length : act <= 0 ? hits.length - 1 : act - 1
        mark()
        return true
      }
      if (e.key === 'Enter' && act >= 0) { e.preventDefault(); pick(hits[act]); return true }
      return false
    },
  }
}

// ---- 마우스를 올리면 뜨는 작은 창 ----
const LP = { a: null, el: null, y: 0, timer: 0, hideTimer: 0, edit: null }
function hideLinkPop() {
  clearTimeout(LP.timer); clearTimeout(LP.hideTimer)
  if (LP.el) LP.el.remove()
  LP.el = null; LP.a = null
}
/** el을 링크 아래(자리가 없으면 위)에 둔다. 여러 줄에 걸친 링크는 마우스가 있던 줄 기준 */
function placeLinkPop(el, a, y) {
  const rs = [...a.getClientRects()]
  const r = rs.find((q) => y >= q.top - 1 && y <= q.bottom + 1) || rs[rs.length - 1] || a.getBoundingClientRect()
  mountFloat(el)
  const w = el.offsetWidth, ht = el.offsetHeight
  const v = viewBox()
  const top = r.bottom + 4 + ht > v.bottom - 8 ? r.top - ht - 4 : r.bottom + 4
  el.style.left = Math.round(popX(r, w)) + 'px'
  el.style.top = Math.round(Math.max(v.top + 8, top)) + 'px'
  clampFloat(el)
}
const linkEditable = (a) => { const ed = editableOf(a); return S.mode === 'edit' && !pageLocked() && ed && ed.isContentEditable ? ed : null }
function showLinkPop(a, y) {
  hideLinkPop()
  if (!a.isConnected || LP.edit || fmtLink || $('.modal-back')) return
  const href = a.getAttribute('href') || '', id = linkPageId(href), p = id ? pageById(id) : null
  const target = id
    ? [linkIcon(p ? pageIcon(p) : svgIcon('file-text')), h('span', { class: 'lp-t' }, p ? p.title || tt('제목 없음') : tt('삭제된 페이지'))]
    : [linkIcon(svgIcon('globe')), h('span', { class: 'lp-t' }, href)]
  LP.el = h('div', { class: 'lnk-pop', role: 'dialog', 'data-transient': true },
    h('button', { class: 'lp-go' + (id && !p ? ' missing' : ''), title: id ? tt('페이지로 이동') : tt('새 탭에서 열기'), onclick: () => followLink(href) }, target),
    h('span', { class: 'sep' }),
    h('button', { class: 'lp-copy', title: tt('링크 복사'), 'aria-label': tt('링크 복사'), onclick: () => { copyLink(href); hideLinkPop() } }, svgIcon('copy')),
    linkEditable(a) && h('button', { class: 'lp-edit', onclick: () => openLinkEdit(a, y) }, tt('편집')))
  LP.a = a; LP.y = y
  placeLinkPop(LP.el, a, y)
}
function bindLinkPop() {
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch' || LP.edit) return
    const t = e.target
    if (LP.el && LP.el.contains(t)) { clearTimeout(LP.hideTimer); return }
    const a = ui.page.contains(t) ? plainLinkOf(t) : null
    if (a && a === LP.a) { clearTimeout(LP.hideTimer); return }
    clearTimeout(LP.timer)
    if (a && !e.buttons) LP.timer = setTimeout(() => showLinkPop(a, e.clientY), LP.el ? 150 : 400)
    if (LP.el) { clearTimeout(LP.hideTimer); LP.hideTimer = setTimeout(hideLinkPop, 300) }
  })
  document.documentElement.addEventListener('pointerleave', () => { clearTimeout(LP.timer); if (LP.el) LP.hideTimer = setTimeout(hideLinkPop, 300) })
  // 누르기 · 글 입력 · 스크롤 · 페이지 이동이면 걷는다(창 안을 누른 것은 빼고)
  document.addEventListener('pointerdown', (e) => {
    if (LP.edit) { if (!LP.edit.box.contains(e.target)) LP.edit.done(true); return }
    if (!LP.el || !LP.el.contains(e.target)) hideLinkPop()
  }, true)
  document.addEventListener('keydown', (e) => { if (LP.el && !LP.el.contains(e.target)) hideLinkPop() }, true)
  ui.scroller.addEventListener('scroll', () => {
    if (LP.edit && keepFloatOnScroll()) { repositionOpenFloats(); return }
    hideLinkPop(); if (LP.edit) LP.edit.done(true)
  }, { passive: true })
  window.addEventListener('hashchange', () => { hideLinkPop(); if (LP.edit) LP.edit.done(false) })
}

// ---- 편집 창: 페이지 또는 URL · 링크 제목 · 링크 제거 ----
// 고친 것은 창을 닫을 때(Enter · 바깥 누르기) 한 번에 넣는다(실행 취소 한 번). Esc는 고치지 않고 닫는다.
function openLinkEdit(a, y = 0) {
  hideLinkPop()
  closeLinkEdit()
  if (!a.isConnected || !linkEditable(a)) return
  const href0 = a.getAttribute('href') || '', text0 = a.textContent
  const id0 = linkPageId(href0)
  const st = { page: id0 && pageById(id0) ? id0 : '', changed: false }
  const field = h('div', { class: 'le-field' })
  const url = h('input', { class: 'le-url', placeholder: tt('링크 주소 또는 페이지 검색'), spellcheck: 'false' })
  url.value = st.page ? '' : href0
  const list = h('div', { class: 'lnk-sug', role: 'listbox' })
  const title = h('input', { class: 'le-title', spellcheck: 'false' })
  title.value = text0
  const paint = () => {
    if (!st.page) { field.replaceChildren(url); return }
    const p = pageById(st.page)
    field.replaceChildren(h('button', { class: 'le-chip', title: tt('다른 페이지나 주소로 바꾸기'),
      onclick: () => { st.page = ''; st.changed = true; url.value = ''; paint(); url.focus() } }, linkIcon(pageIcon(p)), h('span', { class: 'lp-t' }, p.title || tt('제목 없음'))))
  }
  const sug = linkSuggest(url, list, (p) => { st.page = p.id; st.changed = true; sug.clear(); paint(); title.focus(); title.select() })
  url.addEventListener('input', () => { st.changed = true; sug.refresh() })
  const box = h('div', { class: 'lnk-pop lnk-edit', role: 'dialog', 'data-transient': true },
    h('div', { class: 'le-lb' }, tt('페이지 또는 URL')), field, list,
    h('div', { class: 'le-lb' }, tt('링크 제목')), title,
    h('hr'),
    h('button', { class: 'le-del', onclick: () => done(true, true) }, linkIcon(svgIcon('trash-2')), tt('링크 제거')))
  box.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (e.target === url && sug.key(e)) return
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false) }
    else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); done(true) }
  })
  function done(apply, remove = false) {
    if (LP.edit !== edit) return
    LP.edit = null
    box.remove()
    if (!apply || !a.isConnected) return
    const ed = editableOf(a)
    if (!ed) return
    // 주소 칸을 비우거나 쓸 수 없는 주소(javascript: 등)면 원래 주소를 둔다 — 링크를 없애는 것은 "링크 제거"만
    const typed = url.value.trim()
    const href = !st.changed ? href0 : st.page ? '#p/' + st.page : (typed && safeHref(typed)) || href0
    const text = title.value.replace(/\s+/g, ' ').trim()
    if (!remove && href === href0 && (!text || text === text0)) return
    domEdit(ed, () => {
      if (remove) { a.replaceWith(...a.childNodes); return }
      if (href !== href0) a.setAttribute('href', href)
      if (text && text !== text0) a.textContent = text
    })
  }
  const top0 = a.getBoundingClientRect().top
  const edit = { box, done, a, dy: y ? y - top0 : 0 } // dy: 여러 줄 링크에서 누른 줄(화면 키보드가 떠 다시 놓을 때도 그 줄에)
  LP.edit = edit
  paint()
  placeLinkPop(box, a, top0 + edit.dy)
  title.focus()
  title.select()
}
function closeLinkEdit() { if (LP.edit) LP.edit.done(false) }
