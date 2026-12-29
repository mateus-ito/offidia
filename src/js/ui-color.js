// ---- 색 ---------------------------------------------------------------------
// 키(gray…)는 문서에 저장되는 색 이름, 값은 화면 이름
const COLOR_LABEL = { gray: tt('회색'), brown: tt('갈색'), orange: tt('주황'), yellow: tt('노랑'), green: tt('초록'), blue: tt('파랑'), purple: tt('보라'), pink: tt('분홍'), red: tt('빨강') }
function colorItems(apply) {
  const swatch = (style) => h('span', { style: 'font-weight:600;border-radius:3px;padding:0 5px;' + style }, 'A')
  return [
    { section: tt('글자 색') },
    { label: tt('기본'), icon: swatch(''), action: () => apply('') },
    ...COLOR_NAMES.map((c) => ({ label: COLOR_LABEL[c], icon: swatch(`color:var(--t-${c})`), action: () => apply(c) })),
    { section: tt('배경 색') },
    ...COLOR_NAMES.map((c) => ({ label: tt('{color} 배경', { color: COLOR_LABEL[c] }), icon: swatch(`background:var(--b-${c})`), action: () => apply(c + '_bg') })),
  ]
}
function setBlockColor(ids, c) {
  commit(() => { for (const id of ids) { const b = blockById(id); if (!b) continue; if (c) b.color = c; else delete b.color } })
  if (BS.ids.length) focusSink()
}
/** node를 조상 anc 밖으로 빼낸다: anc를 앞·뒤 조각으로 나누고 node를 감싼 가운데 껍데기만 벗긴다. */
function liftOut(node, anc) {
  const r = document.createRange()
  r.setStart(anc, 0)
  r.setEndBefore(node)
  const before = r.extractContents()
  r.setStartAfter(node)
  r.setEnd(anc, anc.childNodes.length)
  const after = r.extractContents()
  const keep = (f) => f.textContent || f.querySelector('br')
  if (keep(before)) { const x = anc.cloneNode(false); x.append(before); anc.before(x) }
  if (keep(after)) { const x = anc.cloneNode(false); x.append(after); anc.after(x) }
  anc.replaceWith(...anc.childNodes)
}
/** 고른 글자에 색을 준다. 한 글자에는 색이 하나: 안팎의 다른 색은 걷어낸다. ''이면 색을 지운다. */
function applyInlineColor(c) {
  const el = selectionEditable(), sel = getSelection()
  if (!el || !sel.rangeCount || sel.isCollapsed) return
  const r = sel.getRangeAt(0)
  domEdit(el, () => {
    const w = document.createElement('span')
    w.append(r.extractContents())
    for (const x of w.querySelectorAll('span[data-color]')) x.replaceWith(...x.childNodes)
    r.insertNode(w)
    for (let a = w.parentElement.closest('span[data-color]'); a && el.contains(a); a = w.parentElement.closest('span[data-color]')) liftOut(w, a)
    const nr = document.createRange()
    if (c) { w.setAttribute('data-color', c); nr.selectNodeContents(w) }
    else {
      const first = w.firstChild, last = w.lastChild
      w.replaceWith(...w.childNodes)
      if (!first) return
      nr.setStartBefore(first)
      nr.setEndAfter(last)
    }
    sel.removeAllRanges()
    sel.addRange(nr)
  })
  updateFmt()
}
function openTurnMenu(id, anchor) {
  const b = blockById(id)
  if (!b) return
  openMenu(anchor.getBoundingClientRect(), [{ section: tt('전환') }, ...SLASH_ITEMS.filter((it) => TEXT_TYPES.has(it.t) || it.t === 'code')
    .map((it) => ({ label: it.label + (it.t === b.type && !b.toggle ? '  ✓' : ''), icon: it.icon, action: () => turnInto([id], it.t, { focusText: true }) })),
  ...TOGGLE_TURNS.map((it) => ({ label: it.label + (it.t === b.type && b.toggle ? '  ✓' : ''), icon: it.icon, action: () => turnIntoToggleHeading([id], it.t, { focusText: true }) })), pageTurnItem(() => [id])], { keyboard: true })
}
/** 블록 종류를 바꾼다. 하나를 글 편집 중에 바꿀 때만 캐럿을 그 블록에 둔다. */
function turnInto(ids, t, { focusText = false } = {}) {
  const list = ids.map((id) => blockById(id)).filter((b) => b && b.type !== t)
  if (!list.length) return
  commit(() => { for (const b of list) convertBlock(b, t) },
    { focus: focusText && ids.length === 1 && (isRich(t) || t === 'code') ? [ids[0], 'end'] : null })
}
/** 전환 목록(블록 메뉴 · Ctrl+/ · 전환 메뉴)에 덧붙는 종류: 토글 제목 1~3 */
const TOGGLE_TURNS = [1, 2, 3].map((n) => ({ t: 'h' + n, label: tt('토글 제목 {n}', { n }), icon: '▸H' + n, kw: `toggle heading h${n} 토글 제목 접기 헤딩` }))
function turnIntoToggleHeading(ids, t, { focusText = false } = {}) {
  const list = ids.map((id) => blockById(id)).filter((b) => b && (isRich(b.type) || b.type === 'code') && !(b.type === t && b.toggle))
  if (!list.length) return
  commit(() => { for (const b of list) { if (b.type !== t) convertBlock(b, t); b.toggle = true; b.open = true } },
    { focus: focusText && ids.length === 1 ? [ids[0], 'end'] : null })
}

// ---- 슬래시 색 명령 ------------------------------------------------------------
// /빨강 · /파랑 배경 · /red · /red background · /기본 · /红色 · /蓝色背景 · /默认 · /赤 · /青の背景 · /デフォルト · /أحمر · /خلفية زرقاء · /אדום · /רקע כחול · /rot · /blau hintergrund · /vermelho · /fundo azul · /roșu · /fundal albastru
// — 지금 블록의 글자 색·배경 색을 바꾼다.
// 항목은 블록 메뉴·블록 명령(Ctrl+/)과 같은 colorItems()에서 얻고, 여기서는 이름으로 찾는 법만 더한다.
// 입력을 알아듣는 낱말(번역하지 않는다). 영어 색 이름은 키(red…)로 받는다
// 아랍어는 남성 · 여성형을 함께 받는다(/أحمر · /خلفية حمراء), 히브리어는 /אדום · /רקע אדום. 독일어 · 포르투갈어 · 루마니아어는 악센트 없이 적는다(uiFold로 견준다)
const COLOR_ALIAS = { gray: '회색 그레이 grey 灰色 グレー 灰 رمادي رمادية אפור grau cinza gri', brown: '갈색 브라운 棕色 褐色 ブラウン 茶色 茶 بني بنية חום braun marrom maro', // i18n-ignore
  orange: '주황 주황색 오렌지 橙色 オレンジ 橙 برتقالي برتقالية כתום laranja portocaliu', yellow: '노랑 노란색 노란 옐로 黄色 イエロー 黄 أصفر اصفر صفراء צהוב gelb amarelo galben', // i18n-ignore
  green: '초록 초록색 녹색 그린 绿色 緑 緑色 グリーン أخضر اخضر خضراء ירוק grun gruen verde', blue: '파랑 파란색 파란 블루 蓝色 青 青色 ブルー أزرق ازرق زرقاء כחול blau azul albastru', // i18n-ignore
  purple: '보라 보라색 퍼플 紫色 紫 パープル بنفسجي بنفسجية أرجواني סגול lila violett roxo mov violet', pink: '분홍 분홍색 핑크 粉色 粉红色 ピンク 桃色 وردي وردية ורוד rosa roz', red: '빨강 빨간색 빨간 레드 红色 赤 赤色 レッド أحمر احمر حمراء אדום rot vermelho rosu' } // i18n-ignore
/** 슬래시 메뉴 항목에 색 명령을 붙인다. 색 이름을 정확히 쳤으면(/빨강, /red) 색을 맨 위에 둔다. */
function withColorSlash(q, ctx, base) {
  q = uiFold(q.trim()).replace(/\s+/g, ' ')
  const all = []
  colorItems((c) => applyColorSlash(c, ctx)).filter((it) => !it.section).forEach((it, i) => {
    // colorItems의 순서: 기본, 글자 색 9개, 배경 색 9개
    const name = i ? COLOR_NAMES[(i - 1) % COLOR_NAMES.length] : '', bg = i > COLOR_NAMES.length
    const own = name ? [name, ...COLOR_ALIAS[name].split(' ')] : ['기본', '기본 색', 'default', 'none', '색 지우기', '색 없음', '默认', '默认颜色', '清除颜色', '无颜色', 'デフォルト', '既定', '色なし', '色をクリア', // i18n-ignore — 입력 낱말
      'افتراضي', 'بدون لون', 'إزالة اللون', 'ברירת מחדל', 'ללא צבע', 'ניקוי צבע', 'standard', 'keine farbe', 'farbe entfernen', 'padrao', 'sem cor', 'remover cor', 'implicit', 'fara culoare', 'elimina culoarea'] // i18n-ignore — 입력 낱말
    const names = bg ? [...own.flatMap((n) => [n + ' 배경', n + '배경', n + ' background', n + ' bg', n + '背景', n + ' 背景', n + 'の背景', n + '背景色', 'خلفية ' + n, n + ' خلفية', 'רקע ' + n, n + ' רקע', n + ' hintergrund', n + 'er hintergrund', 'fundo ' + n, n + ' fundo', 'fundal ' + n, n + ' fundal']), name + '_bg'] : own // i18n-ignore — 입력 낱말
    const hint = name ? (bg ? tt('배경 색') : tt('글자 색')) : tt('글자 색 · 배경 색 지우기')
    const generic = bg ? ['색', 'color', '배경', 'background', 'bg', '颜色', '背景', '背景色', '色', 'لون', 'خلفية', 'צבע', 'רקע', 'farbe', 'hintergrund', 'hintergrundfarbe', 'cor', 'fundo', 'cor de fundo', 'culoare', 'fundal', 'culoare de fundal'] : ['색', 'color', '글자 색', '颜色', '文字颜色', '色', '文字色', 'لون', 'لون النص', 'צבע', 'צבע טקסט', 'farbe', 'textfarbe', 'cor', 'cor do texto', 'culoare', 'culoarea textului'] // i18n-ignore — 입력 낱말
    all.push({ item: { ...it, hint }, names, generic })
  })
  const hit = q ? all.filter((x) => x.names.some((n) => n.includes(q)) || x.generic.some((g) => g.startsWith(q))) : all
  if (!hit.length) return base
  if (!q) return [...base, { section: tt('색') }, ...hit.map((x) => x.item)]
  const exact = hit.filter((x) => x.names.includes(q))
  return exact.length ? [...exact, ...hit.filter((x) => !exact.includes(x))].map((x) => x.item).concat(base) : [...base, ...hit.map((x) => x.item)]
}
function applyColorSlash(c, ctx) {
  const b = blockById(ctx.id), el = ctx.el
  if (!b || !document.contains(el) || pageLocked()) return
  const end = Math.max(caretOffset(el), ctx.start + 1)
  if (el.textContent[ctx.start] === '/') rangeOf(el, ctx.start, end).deleteContents()
  commit(() => { syncEditable(el); if (c) b.color = c; else delete b.color }, { focus: [b.id, ctx.start] })
}

