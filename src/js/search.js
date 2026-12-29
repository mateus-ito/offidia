// ---- 검색 (Ctrl+P) ----------------------------------------------------------
// 검색어는 공백으로 나눈 낱말이 모두 들어 있어야 한다. 필터: 범위(제목+내용 / 제목만 / 지금 페이지 안),
// 위치(어느 페이지 아래), 종류(페이지 / 데이터베이스 / 행), 날짜(수정일·생성일), 정렬. 검색어가 없으면 최근 페이지부터.
// 태그: 검색어의 #태그 · #"두 낱말" 은 그 태그가 붙은 페이지만, -#태그 는 붙지 않은 페이지만 남긴다(searchTagTokens). 태그 단추는 #태그를 검색어에 더한다.
// 명령: 검색어가 > 로 시작하면 페이지 대신 앱 명령을 찾아 실행한다(commands.js — 옵시디언 · VS Code의 명령 팔레트처럼). 필터 줄은 숨고,
// 필터 줄 끝의 "> 명령" 단추가 이 모드로 바꾼다. 페이지를 찾다가 Enter로 명령이 실행되는 일이 없게 > 없이는 섞지 않는다.
const blockPlain = (b) => (BLOCK_DEFS[b.type] ? (BLOCK_DEFS[b.type].plain ? BLOCK_DEFS[b.type].plain(b) : '') : b.type === 'code' ? (b.text || '') + codeCapPlain(b) : MEDIA_TYPES.has(b.type) ? mediaPlain(b) : htmlToText(b.html || b.caption || b.label || ''))
const pageKind = (p) => (p.db ? 'db' : isRowPage(p) ? 'row' : 'page')
const dayStart = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
/** 글에서 낱말이 나온 곳을 <mark>로 감싼 조각들. */
function markTerms(text, terms) {
  if (!terms.length || !text) return [text]
  const re = new RegExp('(' + terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi')
  return text.split(re).map((part, i) => (i % 2 ? h('mark', null, part) : part)).filter((x) => x !== '')
}
/** 검색 결과의 블록으로 가기: 블록 링크와 같은 동작(jumpToBlock). */
const revealBlock = (id) => jumpToBlock(id)
/** 검색어에서 태그 조건을 떼어 낸다: { tags: [{ name, not }], rest: 나머지 검색어 }. 이름 없는 # 은 버린다(치는 중). */
function searchTagTokens(q) {
  const tags = []
  const rest = q.replace(/(^|\s)(-?)#(?:"([^"]*)"?|(\S*))/g, (m, sp, not, quoted, plain) => {
    const name = tagClean(quoted != null ? quoted : plain)
    if (name) tags.push({ name, not: !!not })
    return sp
  })
  return { tags, rest: rest.trim() }
}
/** 태그 조건 하나 → (페이지) => 맞는가. 문서에 그 이름(이나 그 아래 태그)이 있으면 그 태그와 하위 태그, 없으면 그렇게 시작하는 태그(치는 중). */
function tagMatcher(cond, known) {
  const k = tagKey(cond.name)
  const exact = [...known].some((x) => x === k || x.startsWith(k + '/'))
  const hit = (p) => pageTags(p).some((t) => (exact ? tagWithin(t, k) : t.toLowerCase().startsWith(k)))
  return cond.not ? (p) => !hit(p) : hit
}
function openSearch(init = '') {
  if ($('.modal-back')) return
  closeMenu(); closePop(); hideFmt()
  const st = { scope: 'all', under: null, kind: '', field: 'updated', range: '', from: '', to: '', sort: 'rel' }
  const input = h('input', { spellcheck: 'false', value: str(init) })
  const tagsAll = docTags()
  const results = h('div', { class: 'results' })
  const bar = h('div', { class: 'sf' })
  const tplEd = tplEditIds()
  const index = S.doc.pages.filter((p) => !p.tpl && !tplEd.has(p.id)).map((p) => ({ p, title: (p.title || '').toLowerCase(), blocks: null })) // 행 템플릿은 찾지 않는다
  // 댓글도 찾는다: 블록 댓글은 그 블록으로, 페이지 토론은 페이지로 간다
  const commentsOf = (p) => (Array.isArray(p.comments) ? p.comments.map((t) => ({ id: t.block && blockById(t.block, p) ? t.block : null, text: cmSearchText({ comments: [t] }).trim() })).map((c) => ({ id: c.id, text: c.text && '💬 ' + c.text })) : [])
  const propsOf = (p) => (isRowPage(p) ? [{ id: null, text: rowSearchText(p).trim() }] : []) // 행의 속성 값(관계형·파일·수식 결과 포함)
  const tagsOf = (p) => (pageTags(p).length ? [{ id: null, text: pageTags(p).map((t) => '#' + t).join(' ') }] : []) // 태그 이름도 낱말로 찾는다
  const blocksOf = (it) => it.blocks || (it.blocks = [...it.p.blocks.map((b) => ({ id: b.id, text: blockPlain(b) })), ...commentsOf(it.p), ...propsOf(it.p), ...tagsOf(it.p)].filter((b) => b.text.trim()))
  const recent = recentIds()
  const stamp = (p, field) => Date.parse(field === 'created' ? p.created : p.updated || p.created) || 0
  let list = [], rows = [], active = 0
  const paint = () => rows.forEach((el, i) => el.classList.toggle('active', i === active))
  const sel = (pairs, value, onchange, title) => {
    const s = h('select', { title, class: value && value !== pairs[0][0] ? 'on' : null }, pairs.map(([v, l]) => h('option', { value: v }, l)))
    s.value = value
    s.addEventListener('change', () => { onchange(s.value); renderBar(); render(); input.focus() })
    return s
  }
  const renderBar = () => {
    const under = st.under && pageById(st.under)
    const date = (key) => { const d = h('input', { type: 'date', title: key === 'from' ? tt('이 날부터') : tt('이 날까지') }); d.value = st[key]; d.addEventListener('change', () => { st[key] = d.value; render() }); return d }
    bar.replaceChildren(...[
      sel([['all', tt('제목 + 내용')], ['title', tt('제목만')], ['page', tt('지금 페이지 안')]], st.scope, (v) => { st.scope = v }, tt('범위', null, 'scope')),
      st.scope === 'page' ? null : h('button', { type: 'button', class: under ? 'on' : null, title: tt('특정 페이지 아래에서만 찾기'), 'aria-haspopup': 'listbox', onclick: (e) => openLoc(e.currentTarget) },
        under ? [pageIcon(under), ' ' + tt('{title} 아래', { title: under.title || tt('제목 없음') })] : tt('모든 위치'), svgIcon('chevron-down', 'dd')),
      st.scope === 'page' ? null : sel([['', tt('모든 종류')], ['page', tt('페이지')], ['db', tt('데이터베이스', null, 'filter')], ['row', tt('데이터베이스 행')]], st.kind, (v) => { st.kind = v }, tt('종류')),
      st.scope === 'page' || !tagsAll.size ? null : h('button', { type: 'button', class: 'sf-tag' + (searchTagTokens(input.value).tags.length ? ' on' : ''), title: tt('태그로 거르기'), 'aria-haspopup': 'listbox', onclick: (e) => openTagPick(e.currentTarget) },
        withIcon('tag', tt('태그')), svgIcon('chevron-down', 'dd')),
      st.scope === 'page' ? null : sel([['', tt('모든 날짜')], ['today', tt('오늘')], ['7', tt('지난 7일')], ['30', tt('지난 30일')], ['custom', tt('직접 지정…')]], st.range, (v) => { st.range = v }, tt('날짜')),
      st.scope !== 'page' && st.range ? sel([['updated', tt('수정일 기준')], ['created', tt('생성일 기준')]], st.field, (v) => { st.field = v }, tt('날짜 기준')) : null,
      ...(st.scope !== 'page' && st.range === 'custom' ? [date('from'), date('to')] : []),
      st.scope === 'page' ? null : sel([['rel', tt('관련도순')], ['updated', tt('최근 수정순')], ['created', tt('최근 생성순')], ['name', tt('이름순')]], st.sort, (v) => { st.sort = v }, tt('정렬')),
      h('button', { type: 'button', class: 'sf-cmd', title: tt('명령 실행') + ' (>)', onclick: () => { input.value = '> '; render(); input.focus() } }, h('kbd', null, '>'), tt('명령'))].filter(Boolean))
    input.placeholder = st.scope === 'page' ? tt('지금 페이지 안에서 찾기') : tagsAll.size ? tt('페이지 제목이나 내용, #태그로 검색') : tt('페이지 제목이나 내용으로 검색')
  }
  // 태그 고르기: 위치 고르기처럼 단추 아래로 펼친다. 고르면 검색어에 #태그를 더하고(이미 있으면 뺀다) 검색 칸으로 돌아온다.
  const openTagPick = (btn) => {
    const q = h('input', { type: 'text', class: 'pq', placeholder: tt('태그 찾기'), spellcheck: 'false', 'aria-label': tt('태그로 거르기') })
    const box = h('div', { class: 'mv-list', role: 'listbox' })
    let found = [], at = 0
    const using = () => new Set(searchTagTokens(input.value).tags.filter((t) => !t.not).map((t) => tagKey(t.name)))
    const paintPick = () => [...box.children].forEach((el, i) => el.classList.toggle('active', i === at))
    const pick = (e) => {
      if (!e) return
      closePop()
      const on = using().has(e.key)
      const toks = searchTagTokens(input.value)
      const keep = toks.tags.filter((t) => tagKey(t.name) !== e.key || t.not).map((t) => (t.not ? '-' : '') + tagToken(t.name))
      input.value = [...keep, ...(on ? [] : [tagToken(e.name)]), toks.rest].filter(Boolean).join(' ') + ' '
      renderBar(); render(); input.focus()
    }
    const fill = () => {
      const cur = using()
      found = tagRank([...tagsAll.values()], q.value).slice(0, 100)
      at = Math.min(at, Math.max(0, found.length - 1))
      box.replaceChildren(...found.map((e, i) => h('div', { class: 'oi', role: 'option', 'aria-selected': cur.has(e.key) ? 'true' : 'false', onmousedown: (ev) => ev.preventDefault(), onclick: () => pick(e), onmousemove: () => { if (at !== i) { at = i; paintPick() } } },
        tagPill(e.name), h('small', null, String(e.count)), cur.has(e.key) ? h('span', { class: 'ck' }, svgIcon('check')) : null)))
      if (!found.length) box.append(h('div', { class: 'pad', style: 'color:var(--faint)' }, tt('결과 없음')))
      paintPick()
    }
    q.addEventListener('input', () => { at = 0; fill() })
    q.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        if (!found.length) return
        at = (at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length
        paintPick()
        box.children[at].scrollIntoView({ block: 'nearest' })
      } else if (e.key === 'Enter') { e.preventDefault(); pick(found[at]) }
    })
    fill()
    openPop(btn, () => h('div', null, q, box), { focus: '.pq', cls: 'search-loc search-tag', onClose: () => { if (back.isConnected && !back.contains(document.activeElement)) input.focus() } })
  }
  // 위치 고르기: 다른 필터(고르기 칸)처럼 단추 아래로 펼친다. 페이지 제목으로 걸러 고르면 그 페이지와 하위만 찾는다.
  const openLoc = (btn) => {
    const q = h('input', { type: 'text', class: 'pq', placeholder: tt('페이지 검색'), spellcheck: 'false', 'aria-label': tt('특정 페이지 아래에서만 찾기') })
    const box = h('div', { class: 'mv-list', role: 'listbox' })
    let found = [], at = 0
    const paintLoc = () => [...box.children].forEach((el, i) => el.classList.toggle('active', i === at))
    const pick = (it) => { if (!it) return; closePop(); st.under = it.p ? it.p.id : null; renderBar(); render(); input.focus() }
    const fill = (first = false) => {
      const terms = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
      const rank = (p) => { if (p.id === st.under) return -1; const i = recent.indexOf(p.id); return i < 0 ? 1e9 : i }
      const pages = index.filter((it) => terms.every((t) => it.title.includes(t)))
      if (!terms.length) pages.sort((a, b) => rank(a.p) - rank(b.p)) // 안정 정렬: 고른 위치 · 최근 연 페이지 다음은 문서 순서
      found = [...(terms.length ? [] : [{ p: null }]), ...pages.slice(0, 50).map((it) => ({ p: it.p }))]
      at = first ? Math.max(0, found.findIndex((it) => (it.p ? it.p.id : null) === st.under)) : 0
      box.replaceChildren(...found.map((it, i) => {
        const path = it.p ? pathOf(it.p) : '', on = (it.p ? it.p.id : null) === st.under
        return h('div', { class: 'oi', role: 'option', 'aria-selected': on ? 'true' : 'false', onmousedown: (e) => e.preventDefault(), onclick: () => pick(it), onmousemove: () => { if (at !== i) { at = i; paintLoc() } } },
          h('span', null, it.p ? pageIcon(it.p) : svgIcon('globe')),
          h('span', { class: 'mv-t' }, it.p ? it.p.title || tt('제목 없음') : tt('모든 위치')),
          path ? h('small', null, path) : null,
          on ? h('span', { class: 'ck' }, svgIcon('check')) : null)
      }))
      if (!found.length) box.append(h('div', { class: 'pad', style: 'color:var(--faint)' }, tt('결과 없음')))
      paintLoc()
    }
    q.addEventListener('input', () => fill())
    q.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        if (!found.length) return
        at = (at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length
        paintLoc()
        box.children[at].scrollIntoView({ block: 'nearest' })
      } else if (e.key === 'Enter') { e.preventDefault(); pick(found[at]) }
    })
    fill(true)
    // 닫히면(Esc · 바깥 누름) 검색 칸으로 돌아온다. 검색 창 안의 다른 칸을 누른 것이면 그 칸에 둔다
    const opened = openPop(btn, () => h('div', null, q, box), { focus: '.pq', cls: 'search-loc', onClose: () => { if (back.isConnected && !back.contains(document.activeElement)) input.focus() } })
    if (opened && box.children[at]) box.children[at].scrollIntoView({ block: 'nearest' })
  }
  const inRange = (p) => {
    if (!st.range) return true
    const t = stamp(p, st.field)
    if (!t) return false
    if (st.range === 'today') return t >= dayStart()
    if (st.range === '7' || st.range === '30') return t >= Date.now() - Number(st.range) * 864e5
    const a = st.from ? dayStart(new Date(st.from + 'T00:00')) : -Infinity, b = st.to ? dayStart(new Date(st.to + 'T00:00')) + 864e5 : Infinity
    return t >= a && t < b
  }
  const snippet = (text, terms) => {
    const low = text.toLowerCase()
    const at = Math.max(0, Math.min(...terms.map((t) => low.indexOf(t)).filter((i) => i >= 0)))
    const from = Math.max(0, at - 24)
    return (from ? '…' : '') + text.slice(from, at + 90).replace(/\s+/g, ' ') + (text.length > at + 90 ? '…' : '')
  }
  const pathOf = (p) => ancestors(p).map((a) => a.title || tt('제목 없음')).join(' / ')
  const compute = () => {
    // 태그가 하나도 없는 문서에서는 # 도 그냥 글자로 찾는다
    const toks = tagsAll.size ? searchTagTokens(input.value.trim()) : { tags: [], rest: input.value.trim() }, q = toks.rest.toLowerCase(), terms = q.split(/\s+/).filter(Boolean)
    const tagOk = toks.tags.map((t) => tagMatcher(t, tagsAll.keys()))
    if (st.scope === 'page') {
      const it = index.find((x) => x.p.id === S.pageId)
      const hits = !it || !terms.length ? [] : blocksOf(it).filter((b) => { const low = b.text.toLowerCase(); return terms.every((t) => low.includes(t)) })
        .map((b) => ({ p: it.p, block: b.id, text: b.text }))
      return { terms, hits, inPage: true }
    }
    const hits = []
    for (const it of index) {
      const p = it.p
      if (st.kind && pageKind(p) !== st.kind) continue
      if (!tagOk.every((ok) => ok(p))) continue
      if (st.under && p.id !== st.under && !ancestors(p).some((a) => a.id === st.under)) continue
      if (!inRange(p)) continue
      const hit = { p, score: 0, block: null, text: '' }
      if (terms.length) {
        const inTitle = terms.filter((t) => it.title.includes(t)).length
        let body = null
        if (st.scope === 'all') {
          const bl = blocksOf(it)
          // 낱말이 모두 한 블록에 있으면 그 블록, 아니면 처음으로 하나라도 나온 블록을 보여 준다
          body = bl.find((b) => { const low = b.text.toLowerCase(); return terms.every((t) => low.includes(t)) }) || bl.find((b) => { const low = b.text.toLowerCase(); return terms.some((t) => low.includes(t)) }) || null
          if (inTitle < terms.length) {
            const all = bl.map((b) => b.text.toLowerCase()).join('\n')
            if (!terms.every((t) => it.title.includes(t) || all.includes(t))) continue
          }
        } else if (inTitle < terms.length) continue
        hit.score = (it.title === q ? 100 : it.title.startsWith(q) ? 70 : it.title.includes(q) ? 50 : inTitle === terms.length ? 40 : inTitle * 5) + (body ? 10 : 0)
        if (body) { hit.block = body.id; hit.text = body.text }
      }
      hits.push(hit)
    }
    const rank = (p) => { const i = recent.indexOf(p.id); return i < 0 ? 1e9 : i }
    const by = {
      rel: (a, b) => (terms.length ? b.score - a.score : rank(a.p) - rank(b.p)),
      updated: (a, b) => stamp(b.p, 'updated') - stamp(a.p, 'updated'),
      created: (a, b) => stamp(b.p, 'created') - stamp(a.p, 'created'),
      name: (a, b) => cmpText(a.p.title || tt('제목 없음'), b.p.title || tt('제목 없음')),
    }
    hits.sort(by[st.sort]) // 안정 정렬: 같은 값이면 문서 순서
    return { terms, hits, tagged: tagOk.length > 0 }
  }
  const cmdQuery = () => { const m = /^\s*>/.exec(input.value); return m ? input.value.slice(m[0].length) : null }
  /** > 로 시작하는 검색어: 앱 명령을 찾는다. 단축키가 있으면 오른쪽에, 플러그인 명령은 아래 줄에 플러그인 이름 */
  const renderCmds = (q) => {
    const { terms, list: cmds } = findCommands(q)
    list = cmds.map((cmd) => ({ cmd }))
    active = 0
    rows = list.map(({ cmd }, i) => h('div', { class: 'res res-cmd', onclick: () => choose(i), onmousemove: () => { if (active !== i) { active = i; paint() } } },
      h('span', null, uiIcon(cmd.icon)),
      h('div', { class: 'rb' }, markTerms(cmd.label, terms), cmd.sub ? h('small', null, cmd.sub) : null),
      cmd.keys ? h('span', { class: 'rd' }, shortcutLabel(cmd.keys)) : null))
    results.replaceChildren(h('div', { class: 'sec' }, tt('명령')), ...(rows.length ? rows : [h('div', { class: 'res', style: 'color:var(--faint)' }, tt('결과 없음'))]))
    paint()
  }
  const render = () => {
    const cq = cmdQuery()
    bar.style.display = cq === null ? '' : 'none'
    if (cq !== null) { renderCmds(cq); return }
    const { terms, hits, inPage, tagged } = compute()
    list = hits.slice(0, 50)
    active = 0
    const out = []
    rows = list.map((it, i) => {
      const p = it.p, path = inPage ? '' : pathOf(p)
      const dated = st.sort === 'updated' || st.sort === 'created'
      const when = !inPage && (dated || st.range) ? stamp(p, dated ? st.sort : st.field) : 0
      const row = h('div', { class: 'res', onclick: () => choose(i), onmousemove: () => { if (active !== i) { active = i; paint() } } },
        h('span', null, inPage ? '¶' : pageIcon(p)),
        h('div', { class: 'rb' }, inPage ? markTerms(snippet(it.text, terms), terms) : markTerms(p.title || tt('제목 없음'), terms),
          path ? h('small', null, path) : null,
          !inPage && it.text ? h('small', null, markTerms(snippet(it.text, terms), terms)) : null,
          tagged && pageTags(p).length ? h('span', { class: 'rtags' }, pageTags(p).slice(0, 4).map((t) => tagPill(t))) : null),
        when ? h('span', { class: 'rd' }, new Date(when).toLocaleDateString(UI_DATE_LOCALE)) : null)
      // 검색어도 필터도 없을 때: 최근 연 페이지를 먼저 보여 준다
      if (!inPage && !terms.length && st.sort === 'rel') {
        const isRecent = recent.includes(p.id), prev = list[i - 1]
        if (i === 0 && isRecent) out.push(h('div', { class: 'sec' }, tt('최근 페이지')))
        else if (!isRecent && prev && recent.includes(prev.p.id)) out.push(h('div', { class: 'sec' }, tt('모든 페이지')))
      }
      out.push(row)
      return row
    })
    if (!list.length) out.push(h('div', { class: 'res', style: 'color:var(--faint)' }, inPage && !terms.length ? tt('찾을 말을 입력하세요') : tt('결과 없음')))
    else if (hits.length > list.length) out.push(h('div', { class: 'sec' }, tt('결과 {total}개 중 {n}개를 보여 줍니다', { total: hits.length, n: list.length })))
    results.replaceChildren(...out)
    paint()
  }
  const close = () => { back.remove(); closePop() }
  const choose = (i) => {
    const it = list[i]
    if (!it) return
    close()
    if (it.cmd) { it.cmd.run(); return }
    if (it.p.id !== S.pageId || !it.block) go(it.p.id)
    if (it.block) revealBlock(it.block)
  }
  const head = h('div', { class: 'xp-head' },
    h('h2', null, iconSlot('search'), tt('검색')),
    h('button', { type: 'button', class: 'xp-x', title: tt('닫기 (Esc)'), 'aria-label': tt('닫기'), onclick: () => close() }, svgIcon('x')))
  const back = h('div', { class: 'modal-back', style: 'place-items:start center;padding-top:12vh', onmousedown: (e) => { if (e.target === back) close() } },
    h('div', { class: 'modal search', role: 'dialog', 'aria-modal': 'true', 'aria-label': tt('검색') }, head, input, bar, results))
  input.addEventListener('input', () => { render(); const on = searchTagTokens(input.value).tags.length > 0, b = bar.querySelector('.sf-tag'); if (b) b.classList.toggle('on', on) })
  back.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape') { e.preventDefault(); close(); return }
    if (e.target !== input) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.length) { active = (active + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length; paint(); rows[active].scrollIntoView({ block: 'nearest' }) } }
    else if (e.key === 'Enter') { e.preventDefault(); choose(active) }
  })
  document.body.append(back)
  renderBar()
  render()
  input.focus()
  if (init) input.setSelectionRange(input.value.length, input.value.length)
}

