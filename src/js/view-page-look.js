// ---- 페이지 모양: 커버 · 글꼴 · 작은 텍스트 · 전체 너비 · 잠금 · 단어 수 ------------------------
// 모델(페이지 필드, 모두 선택이고 꺼져 있으면 저장하지 않는다)
//  - cover: 'preset:이름'(기본 제공) | 'asset:키'(파일에 담긴 이미지) | 'https://…'(링크) · coverPos: 세로 위치 0~100(기본 50)
//  - font: 'serif' | 'mono' | 'doc:이름'(문서에 담은 글꼴 — fonts.js) · smallText · fullWidth · locked: true
//  - 페이지 사용자 지정: backlinks: 'open'(펼쳐 두기) | 'off'(숨기기) — 없으면 접어 둔 단추, discussion: 'off' — 페이지 맨 위 댓글 칸 숨기기
//  - icon: 이모지 또는 이미지('asset:키' | 'https://…'). 이미지 아이콘은 iconNode()가 <img>로 그린다.
const PAGE_FONTS = [['', tt('기본'), ''], ['serif', tt('세리프'), 'Georgia,"Noto Serif KR","Nanum Myeongjo",Batang,serif'], ['mono', tt('고정폭'), 'var(--mono)']]
const COVER_PRESETS = {
  red: '#e16259', orange: '#f0a35e', yellow: '#f5d76e', green: '#6fbf9a', blue: '#5b9bd5', purple: '#9a7fd1', pink: '#e58fb5', gray: '#9b9a97',
  sunrise: 'linear-gradient(120deg,#f6d365,#fda085)', peach: 'linear-gradient(120deg,#ffecd2,#fcb69f)', rose: 'linear-gradient(120deg,#ff9a9e,#fecfef)',
  sunset: 'linear-gradient(135deg,#fa709a,#fee140)', lavender: 'linear-gradient(120deg,#a18cd1,#fbc2eb)', sky: 'linear-gradient(120deg,#a1c4fd,#c2e9fb)',
  ocean: 'linear-gradient(135deg,#2193b0,#6dd5ed)', mint: 'linear-gradient(120deg,#84fab0,#8fd3f4)', forest: 'linear-gradient(135deg,#134e5e,#71b280)',
  aurora: 'linear-gradient(135deg,#43cea2,#185a9d)', dusk: 'linear-gradient(135deg,#2c3e50,#fd746c)', night: 'linear-gradient(135deg,#0f2027,#203a43,#2c5364)',
  grape: 'linear-gradient(135deg,#667eea,#764ba2)', candy: 'linear-gradient(135deg,#ff6a88,#ff99ac,#fcb69f)', sand: 'linear-gradient(120deg,#e6dada,#c9b8a4)', steel: 'linear-gradient(135deg,#bdc3c7,#2c3e50)',
}
const COVER_SOLIDS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'gray']
function normalizePageLook(page) {
  const c = str(page.cover)
  const cover = c.startsWith('preset:') ? (COVER_PRESETS[c.slice(7)] ? c : '') : safeSrc(c)
  if (cover) page.cover = cover; else delete page.cover
  const pos = Number(page.coverPos)
  if (cover && Number.isFinite(pos) && Math.round(pos) !== 50) page.coverPos = Math.max(0, Math.min(100, Math.round(pos))); else delete page.coverPos
  if (page.font !== 'serif' && page.font !== 'mono' && !(str(page.font).startsWith('doc:') && page.font.length > 4)) delete page.font // 'doc:이름' = 문서에 담은 글꼴(fonts.js)
  for (const k of ['smallText', 'fullWidth', 'locked']) { if (page[k]) page[k] = true; else delete page[k] }
  if (page.backlinks !== 'open' && page.backlinks !== 'off') delete page.backlinks
  if (page.discussion !== 'off') delete page.discussion
}
const pageLocked = (p = curPage()) => !!(p && (p.locked || trashedPage(p.id) === p))
/** 데이터베이스 잠금: 행(값)은 고칠 수 있고 보기·속성 구조만 막는다. */
const dbLocked = (dbId) => pageLocked(pageById(dbId))
/** 보기 구조 잠금: DB가 잠겼거나, 이 보기가 잠긴 페이지에 놓인 링크된 보기일 때(그 보기 설정은 그 페이지의 블록에 저장된다) */
function viewLocked(dbId, viewId) {
  if (dbLocked(dbId)) return true
  if (!viewId) return false
  for (const p of S.doc.pages) if (p.locked) for (const b of p.blocks) if (b.type === 'database' && Array.isArray(b.views) && b.views.some((v) => v.id === viewId && viewSrc(b, v) === dbId)) return true
  return false
}
function viewLockGuard(dbId, viewId) {
  if (dbLockGuard(dbId)) return true
  if (!viewLocked(dbId, viewId)) return false
  toast(tt('잠긴 페이지의 링크된 보기입니다. 보기를 바꾸려면 페이지 잠금을 해제하세요.'))
  return true
}
function dbLockGuard(dbId) {
  if (!dbLocked(dbId)) return false
  toast(tt('잠긴 데이터베이스입니다. 보기와 속성을 바꾸려면 잠금을 해제하세요.'))
  return true
}
function setPageLook(id, key, val) {
  if (key === 'locked') { clearBlockSel(); hideFmt() }
  commit(() => { const q = pageById(id); if (!q) return; if (val) q[key] = val; else delete q[key] })
}

// 아이콘: 이모지는 Twemoji 그림(emojiNode — 묶음에 없으면 글자 그대로), 이미지는 <img>, 'icon:이름:색'은 Lucide 선 아이콘(page-icons.js)
const isIconImg = (s) => /^(asset:|data:image\/|https?:)/i.test(str(s))
function iconNode(icon) {
  if (isPageIcon(icon)) return pageIconNode(icon)
  if (!isIconImg(icon)) return emojiNode(icon)
  const src = safeSrc(resolveSrc(icon))
  return src ? h('img', { class: 'icon-img', src, alt: '', draggable: 'false', referrerpolicy: 'no-referrer' }) : '🖼'
}
/** 글자만 쓸 수 있는 곳(Markdown, 복사한 텍스트)용: 이미지 · 선 아이콘이면 fallback */
const iconText = (icon, fallback = '') => (isIconImg(icon) || isPageIcon(icon) ? fallback : icon || fallback)
function setMentionIcon(a, p) {
  let icon = p ? p.icon || defaultPageIcon(p) : '' // 아이콘을 고르지 않았으면 기본 선 아이콘
  const img = p && isIconImg(icon) ? safeSrc(resolveSrc(icon)) : ''
  if (p && isIconImg(icon) && !img) icon = defaultPageIcon(p) // 그릴 수 없는 이미지 주소
  const line = p && isPageIcon(icon)
  a.dataset.icon = !p ? '⚠️' : img || line ? '' : icon
  a.classList.toggle('img-icon', !!img)
  a.classList.remove('emo-icon')
  if (mentionPageIcon(a, line ? icon : '')) return
  if (img) a.style.setProperty('--mi', `url("${img.replace(/["\\\s]/g, (c) => encodeURIComponent(c))}")`)
  else if (!mentionEmoji(a, a.dataset.icon)) a.style.removeProperty('--mi')
}
/** 아이콘으로 올린 이미지는 가운데를 정사각형으로 잘라 작게 줄여 담는다. */
async function iconToAsset(file) {
  let data = await readAsDataURL(file)
  if (/^image\/(png|jpeg|webp)$/.test(file.type)) {
    try {
      const img = new Image()
      img.src = data
      await img.decode()
      const side = Math.min(img.naturalWidth, img.naturalHeight), out = Math.min(280, side)
      const c = document.createElement('canvas')
      c.width = c.height = out
      c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out)
      const small = c.toDataURL('image/webp', 0.9)
      if (small.length < data.length || side !== Math.max(img.naturalWidth, img.naturalHeight)) data = small
    } catch { /* 읽을 수 없는 그림은 원본 그대로 */ }
  }
  const key = 'img-' + cyrb53(data).toString(36)
  S.doc.assets[key] = data
  return 'asset:' + key
}
let favBase = null
/** 브라우저 탭 아이콘: 지금 페이지의 아이콘, 없으면 문서 아이콘, 둘 다 없으면 앱 로고. 실행 중인 화면만 바꾸며 파일에는 쓰이지 않는다. */
function updateFavicon(p) {
  const link = document.querySelector('link[rel="icon"]')
  if (!link) return
  if (favBase == null) favBase = link.getAttribute('href') || ''
  let href = favBase
  const icon = (p && p.icon) || str(S.doc.icon)
  if (isPageIcon(icon)) href = pageIconUrl(icon, pageIconHex(icon, matchMedia('(prefers-color-scheme: dark)').matches)) || favBase // 아직 못 풀었으면 다 풀린 뒤 다시
  else if (icon) {
    href = isIconImg(icon) ? safeSrc(resolveSrc(icon)) || favBase
      : emojiSrc(icon) || 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">${escapeHtml(icon)}</text></svg>`)
  }
  if (link.getAttribute('href') !== href) link.setAttribute('href', href)
}

let selSnap = null
let relockId = null // 잠김 표시로 잠금을 푼 페이지: 다른 페이지로 갈 때까지 "다시 잠금"을 남긴다
function initPageLook() {
  if (ui.lockBadge) return
  ui.lockBadge = h('button', { class: 'lock-badge', hidden: true, onclick: () => {
    const p = pageById(S.pageId) // 휴지통의 페이지는 잠그거나 풀 수 없다
    if (!p) return
    if (S.mode !== 'edit') { toast(p.locked ? tt('편집 모드에서 잠금을 해제할 수 있습니다') : tt('편집 모드에서 잠글 수 있습니다')); return }
    if (p.locked) {
      relockId = p.id
      setPageLook(p.id, 'locked', false)
      toast(tt('잠금을 해제했습니다'))
    } else {
      setPageLook(p.id, 'locked', true)
      toast(tt('다시 잠갔습니다'))
    }
  } })
  ui.updBadge.after(ui.lockBadge)
  ui.cover = h('figure', { class: 'page-cover', hidden: true })
  ui.page.before(ui.cover)
  // ⋯ 메뉴를 누르는 순간 선택이 풀리므로(블록 선택), 단어 수에 쓸 선택 영역을 미리 잡아 둔다
  document.addEventListener('mousedown', (e) => { if (e.target.closest && e.target.closest('.topbar, .botbar')) selSnap = { at: Date.now(), sel: grabSelection() } }, true)
}
/** renderPage가 부른다: 글꼴·너비 클래스, 커버, 잠김 표시("커버 추가" 단추는 제목 위 단추 줄 — view-page.js pageTools) */
function applyPageLook(p, edit) {
  initPageLook()
  const cl = ui.page.classList
  cl.toggle('f-serif', p.font === 'serif' && !p.db)
  cl.toggle('f-mono', p.font === 'mono' && !p.db)
  const df = !p.db && pageDocFont(p) // 문서에 담은 글꼴: 없어졌으면 기본 글꼴로 보인다
  ui.page.style.fontFamily = df && docFontFamilies().includes(df) ? cssFamily(df) + ',var(--font)' : ''
  cl.toggle('small-text', !!p.smallText && !p.db)
  cl.toggle('full-width', (!!p.fullWidth || rowFullWidth(p)) && !p.db) // 행 페이지는 DB 레이아웃의 "전체 너비"도 따른다
  cl.toggle('has-cover', !!p.cover)
  cl.toggle('has-icon', !!p.icon)
  cl.toggle('locked', !!p.locked)
  renderCover(p, edit)
  if (relockId !== p.id) relockId = null
  const relock = !p.locked && relockId === p.id && S.mode === 'edit'
  ui.lockBadge.hidden = !p.locked && !relock
  ui.lockBadge.title = relock ? tt('눌러서 다시 잠금') : tt('눌러서 잠금 해제')
  ui.lockBadge.replaceChildren(...(relock ? withIcon('lock-open', tt('다시 잠금')) : withIcon('lock', p.db ? tt('데이터베이스 잠김') : tt('잠김'))))
}

// 커버
const coverCss = (cover) => (str(cover).startsWith('preset:') && COVER_PRESETS[cover.slice(7)]) || ''
const coverPosOf = (p) => (Number.isFinite(p.coverPos) ? p.coverPos : 50)
function randomCover() {
  const names = Object.keys(COVER_PRESETS).filter((k) => !COVER_SOLIDS.includes(k))
  return 'preset:' + names[Math.floor(Math.random() * names.length)]
}
// 커버 연출: 같은 페이지에서 커버가 생기면 높이 0에서 펼쳐지고(아래 글은 따라 내려간다), 지우면 접혀 올라간 뒤 숨는다.
// 다른 커버로 바꾸면 새 커버가 번지듯 들어온다. 움직임 줄이기에서는 곧바로 바뀐다.
const COVER_SEEN = new WeakMap() // 커버 자리 → 지난번에 그린 { doc, id, cover } (문서를 새로 불러오면 연출하지 않는다)
const COVER_ANIM = new WeakMap() // 커버 자리 → 움직이는 중인 애니메이션
function coverStop(el) {
  const run = COVER_ANIM.get(el)
  if (!run) return
  COVER_ANIM.delete(el)
  for (const a of run) if (a) a.cancel()
}
function coverUnfold(el, grow) {
  const img = el.querySelector('img')
  if (!grow) { COVER_ANIM.set(el, [moAnim(el, [{ opacity: 0.3 }, { opacity: 1 }], { duration: 320, easing: MO_EASE_OUT })]); return }
  const ht = el.getBoundingClientRect().height
  if (!ht) return
  COVER_ANIM.set(el, [
    moAnim(el, [{ height: '0px', minHeight: '0px' }, { height: ht + 'px', minHeight: ht + 'px' }], { duration: 460, easing: MO_DRAWER }),
    moAnim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: MO_EASE_OUT }),
    img && moAnim(img, [{ scale: 1.08 }, { scale: 1 }], { duration: 760, easing: MO_EASE_OUT }),
  ])
}
function coverFold(el) {
  const ht = el.getBoundingClientRect().height
  el.onpointerdown = null
  el.classList.remove('moving')
  for (const x of el.querySelectorAll('.cover-tools, .cover-hint')) x.remove()
  const done = () => { el.hidden = true; el.className = 'page-cover'; el.style.background = ''; el.textContent = '' }
  const a = ht ? moAnim(el, [{ height: ht + 'px', minHeight: ht + 'px', opacity: 1 }, { height: '0px', minHeight: '0px', opacity: 0 }], { duration: 360, easing: MO_DRAWER, fill: 'forwards' }) : null
  if (!a) { done(); return }
  COVER_ANIM.set(el, [a])
  a.onfinish = () => {
    const run = COVER_ANIM.get(el)
    if (!run || run[0] !== a) return
    COVER_ANIM.delete(el)
    done()
    a.cancel()
  }
}
function renderCover(p, edit) {
  const el = ui.cover
  const was = COVER_SEEN.get(el), cover = p.cover || ''
  COVER_SEEN.set(el, { doc: S.doc, id: p.id, cover })
  const samePage = !!was && was.doc === S.doc && was.id === p.id, changed = !samePage || was.cover !== cover
  if (!changed && !cover && COVER_ANIM.has(el)) return // 접는 중에 다시 그림: 끝까지 접게 둔다
  if (changed) coverStop(el) // 그대로면 펼치는 중인 움직임은 이어 간다(안의 그림만 새로 그린다)
  const motion = samePage && changed && moOn()
  if (motion && !cover && !el.hidden) { coverFold(el); return }
  el.className = 'page-cover'
  el.style.background = ''
  el.textContent = ''
  el.onpointerdown = null
  el.hidden = !p.cover
  if (!p.cover) return
  const css = coverCss(p.cover), pos = coverPosOf(p)
  const missing = () => h('div', { class: 'cover-missing' }, tt('🖼 커버 이미지를 불러올 수 없습니다'))
  let img = null
  if (css) el.style.background = css
  else {
    const src = safeSrc(resolveSrc(p.cover))
    if (!src) el.append(missing())
    else {
      img = h('img', { src, alt: '', draggable: 'false', referrerpolicy: 'no-referrer' })
      img.style.objectPosition = `center ${pos}%`
      img.addEventListener('error', () => { img.replaceWith(missing()); img = null })
      el.append(img)
    }
  }
  if (motion) coverUnfold(el, !was.cover)
  if (!edit) return
  const tools = h('div', { class: 'cover-tools' })
  const idle = () => tools.replaceChildren(...[
    h('button', { onclick: (e) => openCoverPicker(e.currentTarget, p.id) }, tt('커버 변경')),
    img && h('button', { onclick: startMove }, tt('위치 조정')),
    h('button', { onclick: () => setCover(p.id, '') }, tt('제거')),
  ].filter(Boolean))
  // 위치 조정: 세로로 끌어 맞춘 뒤 "위치 저장"
  const startMove = () => {
    if (!img) return
    closeMenu()
    let cur = pos
    const hint = h('div', { class: 'cover-hint' }, tt('이미지를 위아래로 끌어 위치 조정'))
    el.classList.add('moving')
    el.append(hint)
    el.onpointerdown = (e) => {
      if (e.button !== 0 || e.target.closest('.cover-tools')) return
      e.preventDefault()
      const y0 = e.clientY, p0 = cur
      const over = el.clientWidth * img.naturalHeight / (img.naturalWidth || 1) - el.clientHeight // 가려진 세로 길이
      const move = (ev) => {
        if (over <= 0) return
        cur = Math.max(0, Math.min(100, p0 - (ev.clientY - y0) / over * 100))
        img.style.objectPosition = `center ${cur}%`
      }
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
    }
    const stop = () => { el.onpointerdown = null; el.classList.remove('moving'); hint.remove(); idle() }
    tools.replaceChildren(
      h('button', { onclick: () => {
        const v = Math.round(cur)
        stop()
        if (v !== pos) commit(() => { const q = pageById(p.id); if (!q) return; if (v === 50) delete q.coverPos; else q.coverPos = v })
      } }, tt('위치 저장')),
      h('button', { onclick: () => { img.style.objectPosition = `center ${pos}%`; stop() } }, tt('취소')))
  }
  idle()
  el.append(tools)
}
function setCover(pageId, v) {
  closeMenu()
  commit(() => {
    const q = pageById(pageId)
    if (!q) return
    if (!v) { delete q.cover; delete q.coverPos; return }
    if (q.cover !== v) delete q.coverPos
    q.cover = v
  })
}
/** 탭이 있는 작은 고르기 창(아이콘·커버 공용). tabs: [{label, build() → Node, focus?: 선택자}], start: 처음 보일 탭 번호 */
function openPicker(anchor, tabs, { onRemove = null, start = 0 } = {}) {
  if (popRepress(anchor.getBoundingClientRect())) { closeMenu(); return } // 여는 단추를 다시 눌렀다: 닫기만(ui-menu.js)
  closeMenu()
  const body = h('div', { class: 'ep-body' })
  const btns = tabs.map((t) => h('button', { class: 'ep-tab', onclick: () => show(t) }, t.label))
  const show = (t) => {
    btns.forEach((b, i) => b.classList.toggle('on', tabs[i] === t))
    body.replaceChildren(t.build())
    const f = t.focus && body.querySelector(t.focus)
    if (f) f.focus({ preventScroll: true })
  }
  const el = h('div', { class: 'menu epick' },
    h('div', { class: 'ep-tabs' }, btns, h('span', { class: 'sp' }), onRemove && h('button', { class: 'ep-x', onclick: () => { closeMenu(); onRemove() } }, tt('제거'))), body)
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu() } })
  menu = { el, items: [], active: 0, keyboard: false, anchor }
  const rect = anchor.getBoundingClientRect()
  placePopup(el, rect)
  const first = tabs[start] || tabs[0]
  show(first)
  placePopup(el, rect)
  // 다시 배치하며 body에 옮겨 붙이면 초점이 풀리므로 첫 탭의 입력 칸에 다시 준다
  const f0 = first.focus && body.querySelector(first.focus)
  if (f0) f0.focus({ preventScroll: true })
}
/** 이미지 주소 입력 줄. http(s) 주소만 받는다. */
function urlRow(placeholder, onUrl) {
  const input = h('input', { type: 'text', placeholder, spellcheck: 'false' })
  const go_ = () => {
    const v = safeSrc(input.value)
    if (!isRemote(v)) { toast(tt('http:// 또는 https:// 로 시작하는 이미지 주소를 넣으세요')); return }
    onUrl(v)
  }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go_() } })
  return h('div', { class: 'row' }, input, h('button', { class: 'primary', onclick: go_ }, tt('적용')))
}
function openCoverPicker(anchor, pageId) {
  const sw = (name) => h('button', { title: name, style: 'background:' + COVER_PRESETS[name], onclick: () => setCover(pageId, 'preset:' + name) })
  openPicker(anchor, [
    { label: tt('갤러리'), build: () => h('div', { class: 'ep-scroll' },
      h('div', { class: 'ep-sec' }, tt('색상')), h('div', { class: 'cv-grid' }, COVER_SOLIDS.map(sw)),
      h('div', { class: 'ep-sec' }, tt('그라데이션')), h('div', { class: 'cv-grid' }, Object.keys(COVER_PRESETS).filter((k) => !COVER_SOLIDS.includes(k)).map(sw))) },
    { label: tt('업로드'), build: () => h('div', { class: 'ep-up' },
      h('button', { class: 'primary', onclick: () => { closeMenu(); pickImages(async (f) => { const src = f[0] ? await fileToAsset(f[0]) : ''; if (src) setCover(pageId, src) }) } }, tt('이미지 올리기')),
      h('small', null, tt('이미지는 이 HTML 파일 안에 담깁니다. 큰 사진은 줄여서 넣습니다. 가로로 긴 이미지(1500px 이상)가 잘 어울려요.'))) },
    { label: tt('링크'), focus: 'input', build: () => h('div', { class: 'ep-up' },
      urlRow(tt('이미지 주소 붙여넣기…'), (v) => setCover(pageId, v)),
      h('small', null, tt('링크한 이미지는 이 파일에 담기지 않습니다. 인터넷에 연결되어 있을 때만 보입니다.'))) },
  ], { onRemove: pageById(pageId) && pageById(pageId).cover ? () => setCover(pageId, '') : null })
}
/** 갤러리 보기 카드: 행 페이지에 커버가 있으면 미리보기로 쓴다. */
function applyCoverPreview(prev, row) {
  if (!row.cover) return
  const css = coverCss(row.cover)
  if (css) { prev.replaceChildren(h('div', { class: 'prev-cover', style: 'background:' + css })); return }
  const src = safeSrc(resolveSrc(row.cover))
  if (!src) return
  const img = h('img', { src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })
  img.style.objectPosition = `center ${coverPosOf(row)}%`
  prev.replaceChildren(img)
}

const VIEWER_ZOOM_KEY = 'offidia:viewer-zoom'
const VIEWER_ZOOM_MIN = 25, VIEWER_ZOOM_MAX = 150
const VIEWER_ZOOM_SNAP = 3
const viewerZoomFormat = new Intl.NumberFormat(UI_LOCALE, { style: 'percent' })
function getViewerZoom() {
  const value = lsGet(VIEWER_ZOOM_KEY, 100)
  return Number.isInteger(value) && value >= VIEWER_ZOOM_MIN && value <= VIEWER_ZOOM_MAX ? value : 100
}
function applyViewerZoom(value = getViewerZoom()) {
  ui.main.style.setProperty('--viewer-zoom', value / 100)
}
function viewerZoomControl() {
  const current = getViewerZoom()
  const format = (value) => viewerZoomFormat.format(value / 100)
  const output = h('output', { for: 'viewer-zoom-range' }, format(current))
  let pointer = false
  const selectedZoom = () => {
    const value = slider.valueAsNumber
    return pointer && Math.abs(value - 100) <= VIEWER_ZOOM_SNAP ? 100 : value
  }
  const preview = () => {
    const value = selectedZoom()
    output.value = format(value)
    slider.setAttribute('aria-valuetext', output.value)
    hideGutter()
    applyViewerZoom(value)
  }
  const persist = () => {
    const value = selectedZoom()
    if (value !== slider.valueAsNumber) slider.valueAsNumber = value
    preview()
    if (value !== getViewerZoom()) lsSet(VIEWER_ZOOM_KEY, value)
  }
  const slider = h('input', { id: 'viewer-zoom-range', type: 'range', min: VIEWER_ZOOM_MIN, max: VIEWER_ZOOM_MAX,
    step: 1, value: current, 'aria-label': tt('뷰어 배율'), 'aria-valuetext': format(current),
    oninput: preview,
    onchange: persist,
    onpointerdown: () => { pointer = true; slider.focus({ preventScroll: true }) },
    onkeydown: (e) => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
        pointer = false
        e.stopPropagation()
      }
    },
  })
  return h('div', { class: 'viewer-zoom-control' },
    svgIcon('search', 'viewer-zoom-icon'), h('label', { for: slider.id }, tt('뷰어 배율')), slider, output)
}

// ⋯ 메뉴: 뷰어 배율과 문서에 저장되는 페이지 모양
function pageLookItems(anchor) {
  const p = curPage()
  const zoom = { control: viewerZoomControl() }
  if (S.mode !== 'edit' || !p) return [zoom]
  const tog = (label, icon, key, hint) => ({ label, icon, hint, toggle: !!p[key], action: () => { setPageLook(p.id, key, !p[key]); openMoreMenu(anchor) } })
  return [
    zoom,
    !p.db && !p.locked && tog(tt('작은 텍스트'), 'ᴀ', 'smallText'),
    !p.db && !p.locked && tog(tt('전체 너비'), '↔', 'fullWidth'),
    tog(p.db ? tt('데이터베이스 잠금') : tt('페이지 잠금'), p.locked ? '🔒' : '🔓', 'locked', p.db ? tt('보기와 속성 구조를 바꾸지 못하게') : tt('실수로 고치지 못하게')),
    !p.db && !p.locked && { label: tt('페이지 사용자 지정'), icon: '⚙', hint: tt('백링크 · 페이지 댓글'), action: () => openPageCustomize(anchor) },
    p.db && !p.locked && { label: tt('레이아웃 사용자 지정'), icon: 'layout-template', hint: tt('이 데이터베이스의 모든 페이지 모습'), action: () => openRowLayout(p.id) },
  ].filter(Boolean)
}
/** 페이지 사용자 지정: 백링크(접어 두기·펼쳐 두기·숨기기), 페이지 맨 위 댓글(보이기·숨기기) */
function openPageCustomize(anchor) {
  const p = curPage()
  if (!p) return
  const mark = (on) => (on ? '  ✓' : '')
  const set = (key, val) => () => { setPageLook(p.id, key, val); openPageCustomize(anchor) }
  openMenu(anchor.getBoundingClientRect(), [
    { section: tt('백링크') },
    { label: tt('접어 두기') + mark(!p.backlinks), icon: '▸', hint: tt('개수만 보이고 눌러서 펼침'), action: set('backlinks', '') },
    { label: tt('펼쳐 두기') + mark(p.backlinks === 'open'), icon: '▾', action: set('backlinks', 'open') },
    { label: tt('숨기기') + mark(p.backlinks === 'off'), icon: '⊘', action: set('backlinks', 'off') },
    { section: tt('페이지 맨 위 댓글') },
    { label: tt('보이기') + mark(p.discussion !== 'off'), icon: '💬', action: set('discussion', '') },
    { label: tt('숨기기') + mark(p.discussion === 'off'), icon: '⊘', hint: tt('열린 댓글이 있으면 그대로 보입니다'), action: set('discussion', 'off') },
  ], { keyboard: true })
}
function decorateMoreMenu(anchor) {
  const m = menu, p = curPage()
  if (!m || !p) return
  m.el.classList.add('more-menu') // 켜고 끄는 항목(toggle)의 스위치는 openMenu가 그린다(ui-menu.js)
  if (S.mode === 'edit' && !p.db && !p.locked) {
    // 기본 · 세리프 · 고정폭, 그리고 문서에 담은 글꼴(fonts.js — 설정 › 일반에서 담는다)
    const fonts = [...PAGE_FONTS, ...docFontFamilies().map((f) => ['doc:' + f, f, cssFamily(f)])]
    m.el.prepend(h('div', { class: 'sec' }, tt('스타일')), h('div', { class: 'pl-fonts' + (fonts.length > 3 ? ' many' : '') }, fonts.map(([k, label, family]) =>
      h('button', { class: (p.font || '') === k ? 'on' : null, title: tt('{font} 글꼴', { font: label }), onmousedown: (e) => e.preventDefault(),
        onclick: () => { setPageLook(p.id, 'font', k); openMoreMenu(anchor) } }, h('b', { style: family ? 'font-family:' + family : null }, 'Ag'), h('span', null, label)))))
  }
  m.el.append(pageStatsEl(p))
  placePopup(m.el, anchor.getBoundingClientRect())
}
const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g
/** 단어 수(공백으로 나눈 덩어리), 글자 수(공백 포함·제외, 줄바꿈 제외), 읽는 데 걸리는 분 */
function textStats(text) {
  const t = str(text).replace(/\u200b/g, '')
  const words = (t.match(/\S+/g) || []).length
  const chars = [...t.replace(/[\r\n]/g, '')].length
  const noSpace = [...t.replace(/\s/g, '')].length
  const cjk = (t.match(CJK_RE) || []).length
  const latin = (t.replace(CJK_RE, ' ').match(/[^\s\W]+/g) || []).length
  return { words, chars, noSpace, minutes: cjk / 500 + latin / 220 } // 한글 분당 500자, 영어 분당 220단어쯤
}
function grabSelection() {
  if (BS.ids.length) { const list = selectedBlocks(); return { text: list.map(blockPlain).join('\n'), blocks: list.length } }
  const sel = getSelection()
  if (sel.rangeCount && !sel.isCollapsed && ui.page.contains(sel.getRangeAt(0).commonAncestorContainer)) return { text: sel.toString(), blocks: 0 }
  return null
}
function pageStatsEl(p) {
  const n = (v) => v.toLocaleString(UI_LOCALE)
  const when = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(UI_DATE_LOCALE) }
  // 개수 문구: 글에는 자리 구분을 넣은 수를 쓰고, 복수형은 원래 수(n)로 고른다
  const words = (v) => tt('단어 {words}개', { words: n(v), n: v })
  const blocks = (v) => tt('블록 {blocks}개', { blocks: n(v), n: v })
  const chars = (s) => tt('글자 {chars}자 (공백 제외 {noSpace}자)', { chars: n(s.chars), noSpace: n(s.noSpace), n: s.chars })
  const box = h('div', { class: 'pl-stats' })
  const line = (...kids) => box.append(h('div', null, ...kids))
  if (p.db) { const rows = dbRows(p).length; line(h('b', null, tt('행 {rows}개', { rows: n(rows), n: rows })), ' · ' + tt('보기 {n}개', { n: p.db.views.length }) + ' · ' + tt('속성 {n}개', { n: p.db.props.length })) }
  else {
    const s = textStats(p.blocks.map(blockPlain).join('\n')), m = Math.round(s.minutes)
    const mins = !s.noSpace ? tt('0분') : s.minutes < 1 ? tt('1분 미만') : tt('약 {min}분', { min: n(m), n: m })
    line(h('b', null, words(s.words)), ' · ' + blocks(p.blocks.length))
    line(chars(s))
    line(tt('예상 읽기 시간 {time}', { time: mins }))
    const sel = grabSelection() || (selSnap && Date.now() - selSnap.at < 1500 ? selSnap.sel : null)
    if (sel && sel.text.trim()) {
      const q = textStats(sel.text)
      line(h('b', null, tt('선택 영역')), ' · ' + words(q.words) + ' · ' + chars(q) + (sel.blocks ? ' · ' + blocks(sel.blocks) : ''))
    }
  }
  const up = when(p.updated || p.created), cr = when(p.created)
  if (up) line(h('span', { class: 't' }, tt('마지막 수정 {time}', { time: up })))
  if (cr) line(h('span', { class: 't' }, tt('만든 날 {time}', { time: cr })))
  const by = pageCreator(p), ed = pageEditor(p) // 가져온 페이지의 작성자 · 마지막으로 고친 사람
  if (by) line(h('span', { class: 't' }, tt('만든 사람') + ' '), personChip(by, 'sm'))
  if (ed) line(h('span', { class: 't' }, tt('마지막으로 고친 사람') + ' '), personChip(ed, 'sm'))
  return box
}

