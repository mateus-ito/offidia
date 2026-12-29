// ---- 수식: 인라인(<span data-tex>) · 블록(equation) -------------------------------------
// 글 안의 수식은 <span data-tex="TeX">TeX</span>로 저장한다(정화가 이 모양으로 되돌린다). 그릴 때 MathML로 바꿔 보여 주고
// 편집 모드에서는 한 덩어리(contenteditable=false)로 다룬다. 누르면 TeX 편집 팝오버가 열린다.
function decorateMath(root, edit = S.mode === 'edit') {
  for (const s of root.querySelectorAll('span[data-tex]')) {
    const tex = s.getAttribute('data-tex')
    if (tex) s.innerHTML = texToMathML(tex, false); else s.textContent = tt('수식', null, 'math')
    s.classList.add('imath')
    s.classList.toggle('empty', !tex)
    if (edit) { s.contentEditable = 'false'; s.title = tt('클릭해서 수식 편집') }
  }
}
function mathSpan(tex) {
  const box = document.createElement('div')
  const s = document.createElement('span')
  s.setAttribute('data-tex', tex)
  box.append(s)
  decorateMath(box, true)
  return s
}
/** 붙여 넣은 HTML의 수식 요소에서 TeX 원문을 꺼낸다: <span data-tex>, MathML·KaTeX의 TeX 주석. 수식이 아니면 ''. */
function texOfNode(n) {
  if (n.hasAttribute('data-tex')) return n.getAttribute('data-tex').trim()
  if (n.localName !== 'math' && !/\bkatex\b/.test(classOf(n))) return ''
  const a = n.querySelector('annotation[encoding="application/x-tex"]')
  return a ? a.textContent.trim() : ''
}
let texPop = null
/** TeX 편집 팝오버. onInput(지금 입력), onDone(결과 | null(취소), 키보드로 끝냈는가). Enter: 완료, Shift+Enter: 줄바꿈, Esc: 취소. */
function openTexPop(anchor, tex, { block = false, onInput, onDone }) {
  if (popRepress(anchor.getBoundingClientRect())) { closeTexPop(true); return } // 수식을 다시 눌렀다: 닫기만(ui-menu.js)
  closeTexPop(true)
  closeMenu(); hideFmt()
  const ta = h('textarea', { spellcheck: 'false', rows: block ? '3' : '1', placeholder: block ? '\\int_0^1 x^2 \\, dx = \\frac{1}{3}' : 'E = mc^2' })
  ta.value = tex
  const prev = h('div', { class: 'tex-prev' })
  const paint = () => { if (ta.value.trim()) prev.innerHTML = texToMathML(ta.value, false); else prev.textContent = tt('TeX 수식을 입력하세요') }
  const el = h('div', { class: 'texpop', 'data-norubber': '' }, ta,
    h('div', { class: 'tex-row' }, prev, h('button', { class: 'tex-ok', title: 'Enter', onclick: () => closeTexPop(true, true) }, tt('완료 ↵'))))
  texPop = { el, ta, onDone, anchor, rect: snapRect(anchor.getBoundingClientRect()) }
  ta.addEventListener('input', () => { paint(); if (onInput) onInput(ta.value) })
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation() // 문서의 단축키(실행 취소 등)가 입력 상자의 것을 가로채지 않게
    if (e.isComposing) return
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); closeTexPop(true, true) }
    else if (e.key === 'Escape') { e.preventDefault(); closeTexPop(false, true) }
  })
  paint()
  placePopup(el, anchor.getBoundingClientRect())
  ta.focus()
  ta.select()
}
function closeTexPop(apply, byKey = false) {
  const p = texPop
  if (!p) return
  texPop = null
  p.el.remove()
  p.onDone(apply ? p.ta.value.trim() : null, byKey)
}
function editInlineMath(span) {
  const el = editableOf(span)
  if (!el || S.mode !== 'edit') return
  const before = span.getAttribute('data-tex') || ''
  const show = (tex) => { span.setAttribute('data-tex', tex); decorateMath(span.parentNode, true) }
  openTexPop(span, before, { onInput: (v) => show(v.trim()), onDone: (tex, byKey) => {
    if (!document.contains(span)) return
    show(before)
    if (tex == null ? !before : !tex) { domEdit(el, () => span.remove()); if (byKey) el.focus({ preventScroll: true }); return } // 빈 수식은 지운다
    if (tex != null && tex !== before) domEdit(el, () => show(tex))
    if (!byKey) return
    const r = document.createRange() // 캐럿을 수식 바로 뒤에
    r.setStartAfter(span)
    r.collapse(true)
    el.focus({ preventScroll: true })
    getSelection().removeAllRanges()
    getSelection().addRange(r)
  } })
}
/** 서식바의 √x · Ctrl+Shift+E · /인라인 수식: 고른 글자를 수식으로 바꾼다. 고른 글자가 없으면 빈 수식을 넣고 편집을 연다. */
function inlineMathCommand() {
  const el = selectionEditable(), sel = getSelection()
  if (!el || !sel.rangeCount || el.contentEditable === 'plaintext-only') return
  const r = sel.getRangeAt(0), tex = r.toString().trim()
  let span = null
  domEdit(el, () => {
    span = mathSpan(tex)
    r.deleteContents()
    r.insertNode(span)
    const after = document.createTextNode('​') // 수식 뒤에 캐럿이 설 자리(저장할 때 지워진다)
    span.after(after)
    const c = document.createRange()
    c.setStart(after, 1)
    c.collapse(true)
    sel.removeAllRanges()
    sel.addRange(c)
  })
  hideFmt()
  if (!tex) editInlineMath(span)
}
function editEquation(id) {
  const b = blockById(id), row = rowEl(id), body = row && row.querySelector('.eq')
  if (!b || !body || S.mode !== 'edit') return
  const before = b.tex || ''
  const show = (tex) => {
    body.classList.toggle('empty', !tex.trim())
    if (tex.trim()) body.innerHTML = texToMathML(tex, true); else body.replaceChildren(...withIcon('sigma', tt('TeX 수식 추가')))
  }
  selectBlocks([id], { keepFocus: true, scroll: false })
  openTexPop(body, before, { block: true, onInput: show, onDone: (tex, byKey) => {
    const cur = blockById(id)
    if (tex == null || !cur || tex === before) { if (document.contains(body)) show(before) } else {
      const caret = byKey ? null : captureCaret()
      commit(() => { cur.tex = tex })
      if (caret) focusEditable(caret.key, caret.offset)
    }
    if (byKey) selectBlocks([id]); else if (BS.ids.length === 1 && BS.ids[0] === id && document.activeElement !== sink) clearBlockSel()
  } })
}
defineBlock('equation', {
  fields: ['tex'],
  init(b) { b.tex = '' },
  normalize(b, out) { out.tex = str(b.tex).trim() },
  render(b, el, { edit }) {
    const body = h('div', { class: 'body eq' + (b.tex ? '' : ' empty'), 'data-norubber': '', title: edit ? tt('클릭해서 수식 편집') : null, onclick: edit ? () => editEquation(b.id) : null })
    if (b.tex) body.innerHTML = texToMathML(b.tex, true); else if (edit) body.replaceChildren(...withIcon('sigma', tt('TeX 수식 추가')))
    el.append(body)
  },
  plain: (b) => b.tex || '',
  md: (b) => '$$\n' + (b.tex || '') + '\n$$',
  html: (b) => (b.tex ? `<p>${texToMathML(b.tex, true)}</p>` : ''),
  menu: (b) => [{ label: tt('수식 편집'), icon: '∑', action: () => editEquation(b.id) }],
  slash: [
    { t: 'equation', label: tt('블록 수식'), hint: tt('TeX로 쓰는 수식 한 줄'), icon: '∑', kw: 'equation math tex latex katex formula 수식 수학 공식 블록', make: () => newBlock('equation'), after: (made) => editEquation(made[0].id) },
    { t: 'imath', label: tt('인라인 수식'), hint: tt('글 안에 넣는 수식 · $$식$$ 로도 만들 수 있어요'), icon: '√x', kw: 'inline equation math tex latex 수식 수학 인라인', run: (b, el) => { el.focus({ preventScroll: true }); inlineMathCommand() } },
  ],
})
