// ---- 라이브러리 ---------------------------------------------------------------------------------
// 노션의 라이브러리처럼 사이드바 구획(즐겨찾기 · 최근 · 페이지)의 전체 목록을 한곳에서 본다. 사이드바의 "라이브러리" 단추,
// 구획 머리의 ↗, 표시 개수를 넘은 구획의 "더 보기"로 연다. 탭마다 제목으로 찾고 정렬을 바꾸며(기본 · 최근 수정 · 이름),
// 사이드바에서 숨긴 구획은 여기서 다시 추가한다. 별로 즐겨찾기를 켜고 끈다(보기 모드에서는 편집 모드에서 바꿀 수 있다고 알린다).
const LIB = { last: 'pages' }
const LIB_MAX = 500 // 한 번에 그리는 줄 수(넘으면 검색으로 좁히게 알린다)
const libDay = (t) => {
  if (!t) return ''
  const d = new Date(t)
  return t >= dayStart() ? d.toLocaleTimeString(UI_DATE_LOCALE, { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(UI_DATE_LOCALE)
}
function libPages(sec) {
  if (sec === 'fav') return favPages()
  if (sec === 'recent') { const tplEd = tplEditIds(); return recentIds().filter((id) => !(pageById(id) || {}).tpl && !tplEd.has(id)).map(pageById) }
  return treePages()
}
/** focusId: 열자마자 그 페이지 줄을 고른 줄로 보인다(사이드바의 "지금 페이지 찾기"가 트리에서 감춰진 줄을 찾을 때) */
function openLibrary(sec, focusId) {
  const st = { sec: SIDE_SECS.includes(sec) ? sec : LIB.last, sort: 'default', active: 0 }
  const P = openPanel(tt('라이브러리'), 'lib')
  const head = P.body.parentElement.querySelector('.xp-head h2')
  if (head) head.prepend(iconSlot('library'))
  const tabs = h('div', { class: 'lib-tabs', role: 'tablist' })
  const input = h('input', { type: 'search', class: 'xp-in grow', placeholder: tt('제목으로 찾기'), spellcheck: 'false', 'aria-label': tt('제목으로 찾기') })
  const sort = h('select', { class: 'xp-in', title: tt('정렬') },
    [['default', tt('기본 순서')], ['edited', tt('최근 수정순')], ['name', tt('이름순')]].map(([v, l]) => h('option', { value: v }, l)))
  const pin = h('button', { class: 'xb lib-pin', type: 'button', onclick: () => { setSideSecHidden(st.sec, !sideSecs().hide[st.sec]); paint() } })
  const note = h('div', { class: 'lib-note', hidden: true })
  const list = h('div', { class: 'xp-list lib-list', role: 'listbox', 'aria-label': tt('라이브러리') })
  let rows = []
  const openPage = (id) => { P.close(); if (sideNarrow()) setSideHidden(true); go(id) }
  const mark = () => rows.forEach((r, i) => r.classList.toggle('active', i === st.active))
  const paint = () => {
    LIB.last = st.sec
    const order = sideSecs().order, hidden = sideSecs().hide
    tabs.replaceChildren(...order.map((key) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(key === st.sec), dataset: { sec: key },
      onclick: () => { st.sec = key; st.active = 0; paint(); input.focus() } },
    sideSecName(key), h('small', null, String(libPages(key).length)))))
    pin.textContent = hidden[st.sec] ? tt('사이드바에 추가') : tt('사이드바에서 숨기기')
    pin.classList.toggle('primary', !!hidden[st.sec])
    pin.title = hidden[st.sec] ? tt('사이드바에서 숨긴 구획입니다') : ''
    const terms = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
    let all = libPages(st.sec).filter((p) => { const t = titleOf(p).toLowerCase(); return terms.every((w) => t.includes(w)) })
    if (st.sort === 'edited') all = [...all].sort((a, b) => pageStamp(b) - pageStamp(a))
    else if (st.sort === 'name') all = [...all].sort((a, b) => titleOf(a).localeCompare(titleOf(b), UI_LOCALE, { numeric: true }))
    const shown = all.slice(0, LIB_MAX)
    note.hidden = shown.length === all.length
    note.textContent = note.hidden ? '' : tt('{n}개 중 {shown}개만 보입니다. 검색으로 좁혀 보세요.', { n: all.length, shown: shown.length })
    st.active = Math.max(0, Math.min(st.active, shown.length - 1))
    rows = shown.map((p) => {
      const path = ancestors(p).map(titleOf).join(' / ') || tt('최상위')
      const fav = isFav(p)
      return h('div', { class: 'xp-row lib-row', role: 'option', dataset: { id: p.id }, onclick: () => openPage(p.id),
        onmousemove: (e) => { const i = rows.indexOf(e.currentTarget); if (i >= 0 && i !== st.active) { st.active = i; mark() } } },
      h('span', { class: 'ic' }, pageIcon(p)),
      h('span', { class: 'main' }, h('b', null, ...markTerms(titleOf(p), terms)), h('small', null, [path, libDay(pageStamp(p))].filter(Boolean).join(' · '))),
      h('button', { type: 'button', class: 'lib-star' + (fav ? ' on' : ''), title: fav ? tt('즐겨찾기에서 제거') : tt('즐겨찾기에 추가'),
        'aria-label': fav ? tt('즐겨찾기에서 제거') : tt('즐겨찾기에 추가'),
        onclick: (e) => { e.stopPropagation(); toggleFav(p.id); paint() } }, svgIcon('star')))
    })
    list.replaceChildren(...(rows.length ? rows : [h('div', { class: 'xp-empty' }, terms.length ? tt('결과 없음')
      : st.sec === 'fav' ? tt('즐겨찾기한 페이지가 없습니다') : st.sec === 'recent' ? tt('최근에 본 페이지가 없습니다') : tt('페이지가 없습니다'))]))
    mark()
  }
  input.addEventListener('input', () => { st.active = 0; paint() })
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!rows.length) return
      st.active = (st.active + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length
      mark()
      rows[st.active].scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter' && rows[st.active]) { e.preventDefault(); openPage(rows[st.active].dataset.id) }
  })
  sort.addEventListener('change', () => { st.sort = sort.value; st.active = 0; paint(); input.focus() })
  P.body.append(tabs, h('div', { class: 'xp-bar' }, input, sort, pin), note, list)
  paint()
  if (focusId) {
    const at = () => rows.findIndex((r) => r.dataset.id === focusId)
    let i = at()
    if (i < 0 && pageById(focusId)) { input.value = titleOf(pageById(focusId)); paint(); i = at() } // 한 번에 그리는 줄 수 밖이면 제목으로 좁힌다
    if (i >= 0) { st.active = i; mark(); rows[i].scrollIntoView({ block: 'center' }) }
  }
  input.focus()
  return P
}
