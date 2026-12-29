// ---- 나: 이 브라우저에서 이 문서의 어느 구성원인지 (이슈 #35, 노션 필터의 "나") ----
// 계정이 없는 앱이라 "나"는 브라우저마다 고른다: localStorage 'offidia:me:<docId>' = 구성원 id. 문서에는 적지 않는다(사람마다 다르다).
// 사람 속성(사람 · 만든 사람 · 최종 편집자) 필터의 값 'me'가 이 구성원을 뜻한다 — 같은 문서를 연 사람마다 자기 행이 보인다.
// 정하지 않았으면 'me'에 맞는 사람이 없다(포함 → 행 없음, 포함하지 않음 → 모든 행).
// 설정 창 › 이 문서 › 일반 › 구성원 구획의 '나' 줄.
const ME = 'me'
const meKey = () => 'offidia:me:' + str(S.doc && S.doc.docId)
/** 이 브라우저의 나(구성원 id). 정하지 않았거나 목록에 없는 사람이면 '' */
function meId() {
  const id = S.doc ? lsGet(meKey(), '') : ''
  return typeof id === 'string' && personById(id) ? id : ''
}
function setMe(id) {
  lsSet(meKey(), id && personById(id) ? id : null)
  dbCacheClear()
  renderAll()
}
/** 필터 값 → 실제 구성원 id(나는 지금 고른 사람으로) */
const filterPersonVal = (p, v) => (PERSON_TYPES.has(p.type) && v === ME ? meId() : v)
/** 보기 필터에 "나"가 있는데 나를 정하지 않았을 때 DB 아래에 보일 안내 */
function meHint(dbp, view) {
  const uses = (items) => (Array.isArray(items) ? items : []).some((n) => (isFilterGroup(n) ? uses(n.items) : n && n.value === ME && PERSON_TYPES.has((propById(dbp, n.prop) || {}).type)))
  if (meId() || !view || !uses(view.filters)) return null
  return h('div', { class: 'db-me-hint' }, svgIcon('user'), h('span', null, peopleOf().length ? tt('이 보기는 “나”로 거릅니다. 이 브라우저에서 내가 어느 구성원인지 정하세요.') : tt('이 보기는 “나”로 거릅니다. 문서에 구성원이 없습니다.')),
    peopleOf().length ? h('button', { type: 'button', class: 'xb', onclick: () => void openSettings('doc') }, tt('나 정하기…')) : null)
}
/** 설정 창 › 문서 일반 › 구성원의 줄 */
function stMeRow(repaint) {
  const list = peopleOf()
  return { key: 'me', name: tt('나'), desc: tt('이 문서에서 내가 어느 구성원인지 이 브라우저에 적어 둡니다. 사람 필터의 “나”가 이 구성원을 뜻합니다.'), kw: 'me person member filter',
    ctl: stSelect(meId(), [['', list.length ? tt('정하지 않음') : tt('구성원이 없습니다')], ...list.map((x) => [x.id, personLabel(x)])], (v) => { setMe(v); repaint() }, { label: tt('나') }) }
}
