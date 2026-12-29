// ---- 목록 · 갤러리 ----------------------------------------------------------------
function listView(dbp, view, rows, edit) {
  const body = h('div', { class: 'db-body db-list' })
  // 제목도 보기의 속성 순서를 따른다: 제목보다 앞선 속성은 왼쪽(.lp.pre), 뒤의 속성은 오른쪽
  const all = visibleProps(dbp, view), ti = all.findIndex((p) => p.type === 'title')
  const before = all.slice(0, ti), after = all.slice(ti + 1), shown = [...before, ...after]
  const mkRow = (r) => {
    const t = h('span', { class: 'lt' }, titleView(r) || h('span', { class: 'faint' }, tt('제목 없음')))
    const checks = shown.filter((p) => statusAsCheck(view, p)) // 상태를 체크박스로(노션의 체크리스트): 제목 앞에
    const vals = (ps) => ps.filter((p) => !isEmptyVal(r, p) && !checks.includes(p)).map((p) => h('span', { class: 'cp t-' + p.type, title: p.name }, renderValue(r, p, { view })))
    const pre = vals(before)
    const li = h('div', { class: 'db-li', dataset: { row: r.id }, onclick: (e) => rowClick(e, r.id, e.currentTarget) },
      checks.map((p) => h('span', { class: 'li-ck t-status', title: p.name }, renderValue(r, p, { view }))),
      pre.length ? h('span', { class: 'lp pre' }, pre) : null,
      h('span', { class: 'li-ic' }, pageIcon(r)), t,
      h('span', { class: 'lp' }, vals(after)),
      edit && rowMoreBtn(r.id))
    return li
  }
  const grouped = groupedBody(dbp, view, rows, edit, body, mkRow, { drag: true })
  if (!rows.length) body.append(h('div', { class: 'db-empty' }, tt('행이 없습니다')))
  if (edit && !groupHasAdd(body, grouped)) body.append(h('div', { class: 'db-add-row', onclick: () => addRow(dbp.id, view.id, { edit: true }) }, ico(tt('+ 새로 만들기'))))
  return body
}
function firstImage(row) {
  const b = (row.blocks || []).find((x) => x.type === 'image' && x.src)
  return b ? resolveSrc(b.src) : ''
}
function galleryView(dbp, view, rows, edit) {
  const body = h('div', { class: 'db-body db-gallery' + (view.card === 'small' || view.card === 'large' ? ' cs-' + view.card : '') })
  const shown = visibleProps(dbp, view).filter((p) => p.type !== 'title')
  // 카드 미리보기: 기본은 페이지 커버(없으면 첫 이미지나 앞부분 글), view.cover가 파일 속성 id면 그 속성의 첫 이미지, 'none'이면 없음
  const cp = view.cover && view.cover !== 'none' ? propById(dbp, view.cover) : null
  const cover = cp && cp.type === 'files' ? cp : null
  const mkRow = (r) => {
    const src = cover ? firstFileImage(r, cover) : firstImage(r)
    const prev = h('div', { class: 'prev' }, src ? h('img', { src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })
      : h('div', { class: 'ptxt' }, cover ? '' : (r.blocks || []).filter((b) => isRich(b.type)).slice(0, 4).map((b) => htmlToText(b.html)).filter(Boolean).join('\n')))
    const c = card(dbp, view, r, shown.filter((p) => p !== cover), edit, 'db-gcard')
    if (view.cover !== 'none') { c.prepend(prev); if (!cover) applyCoverPreview(prev, r) }
    return c
  }
  const grouped = groupedBody(dbp, view, rows, edit, body, mkRow, { drag: true, itemsClass: 'db-gallery' })
  if (edit) { if (!groupHasAdd(body, grouped)) body.append(h('div', { class: 'db-gcard add', onclick: () => addRow(dbp.id, view.id, { edit: true }) }, ico(tt('+ 새로 만들기')))) }
  else if (!rows.length) body.append(h('div', { class: 'db-empty' }, tt('행이 없습니다')))
  const more = body.querySelector(':scope > .db-load-row')
  if (more) body.append(more) // 격자 맨 아래 한 줄로(새로 만들기 카드 뒤)
  return body
}

