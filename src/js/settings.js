// ---- 설정 창 --------------------------------------------------------------------------------------
// 노션의 설정처럼 앱의 설정을 한곳에 모은다(이슈 #11). 사이드바 아래 문서 메뉴의 "설정", 사이드바 아래 톱니 단추, Ctrl+, 로 연다.
// 왼쪽은 설정 찾기 칸과 분류(이 브라우저: 일반 · 모양 · AI · 음성 인식 · MCP · 단축키 / 이 문서: 일반 · 암호 · 공유와 동기화 · 플러그인 / offidia: 정보 · 업데이트), 오른쪽은 고른 분류의 줄이다.
// 줄 하나 = 이름 · 설명 + 오른쪽의 조작(고르기 칸 · 스위치 · 단추). 값은 저마다 원래 자리에 둔다:
// 이 브라우저의 설정은 localStorage(테마 · 언어 · 날짜 형식 · 주 시작 요일 · Mermaid · AI 키 · MCP 서버 · 업데이트 확인), 문서 설정은 문서(이름 · 아이콘 · 휴지통 기한).
// AI 프로바이더는 키 · 모델 칸을, MCP는 서버 칸을 이 창에 바로 둔다(ai-providers.js · ai-mcp.js). 큰 설정(업데이트 · 구성원)은 그 대화상자를 이 창 위에 띄우고, 닫히면 줄을 다시 그린다.
// 창은 .modal-back 이라 전역 단축키가 쉬고, 위에 뜬 대화상자 · 메뉴 · 팝오버가 Esc 를 먼저 받는다.
const ST = { last: 'general', cur: null } // cur: 떠 있는 창 { back, st(창 상태), show(분류), close(), paint() }
const ST_SOURCE = 'https://github.com/' + UPDATE_REPO
const ST_PRIVACY = 'https://cr545l.github.io/offidia/privacy.html'
/** 분류 목록. 그릴 때마다 지금 값으로 다시 만든다. { group } 은 왼쪽의 묶음 이름, 나머지는 분류 { id, icon, name, sub, secs, foot? }.
 *  st: 창이 떠 있는 동안 이어지는 상태(다시 그려도 남아야 하는 칸을 둔다) */
function stPages(repaint, st) {
  return [
    { group: tt('이 브라우저') },
    { id: 'general', icon: 'settings', name: tt('일반', null, 'settings'), sub: tt('이 브라우저에서 offidia가 보이고 움직이는 방식입니다. 이 브라우저에만 저장되고 HTML 파일에는 들어가지 않습니다.'), secs: stGeneral(repaint) },
    { id: 'appearance', icon: 'palette', name: tt('모양', null, 'settings'), sub: tt('이 브라우저에서 offidia가 보이는 방식입니다. 이 브라우저에만 저장되고 HTML 파일에는 들어가지 않습니다.'), secs: stAppearance(repaint) },
    { id: 'ai', icon: 'sparkles', name: 'AI', sub: tt('AI 채팅(Ctrl+J)이 쓸 프로바이더와 모델입니다. 키는 이 브라우저에만 저장됩니다.'), secs: stAi(st, repaint),
      foot: tt('키는 이 브라우저에만 저장되고 HTML 파일 · 내보내기 · 사본에는 들어가지 않습니다. 로컬 파일로 열면 같은 브라우저로 연 다른 HTML 파일도 이 저장소를 함께 쓰므로, 공용 컴퓨터에서는 다 쓴 뒤 키를 지우세요.') },
    { id: 'stt', icon: 'mic', name: tt('음성 인식'), sub: tt('회의록의 음성 인식이 쓸 프로바이더와 모델입니다. 키는 이 브라우저에만 저장됩니다.'), secs: [sttSection(repaint)] }, // stt.js
    { id: 'mcp', icon: 'globe', name: 'MCP', sub: tt('MCP 서버의 도구를 AI 채팅에 더합니다. 주소와 토큰은 이 브라우저에만 저장되고 HTML 파일 · 내보내기 · 사본에는 들어가지 않습니다. 브라우저가 서버를 직접 부르므로 서버가 이 페이지의 출처를 CORS로 허용해야 하며, AI가 보낸 인자는 그 서버로 전달됩니다.'),
      secs: stMcp(repaint, st) },
    { id: 'keys', icon: 'keyboard', name: tt('단축키'), sub: stKeysNote(), secs: stKeys() },
    { group: tt('이 문서') },
    { id: 'doc', icon: 'file-text', name: tt('일반', null, 'settings'), sub: tt('이 문서(HTML 파일)에 함께 저장되는 설정입니다.'), secs: stDoc(repaint) },
    { id: 'crypt', icon: 'lock', name: tt('암호'), sub: tt('이 문서(HTML 파일)를 암호로 암호화해 저장합니다. 암호는 어디에도 저장되지 않고, 연 탭의 메모리에만 있습니다.'), secs: stCrypt(repaint) }, // doc-crypt.js
    { id: 'p2p', icon: 'users', name: tt('공유와 동기화'), sub: tt('서버 없이 기기끼리 바로 이어져(WebRTC) 이 문서의 편집 내용을 실시간으로 맞춥니다. 방은 이 브라우저에 기억되고 문서 파일에는 들어가지 않습니다.'), secs: stP2p(repaint) }, // sync-p2p.js
    { id: 'plugins', icon: 'puzzle', name: tt('플러그인'), sub: tt('이 문서(HTML 파일)에 담긴 플러그인입니다. 플러그인은 격리된 틀 안에서 실행되어 이 브라우저의 키 · 토큰과 offidia 화면에 닿지 못하고, 허용한 권한만큼만 문서를 읽고 씁니다.'),
      secs: stPlugins(repaint) }, // plugins-settings.js
    { group: 'offidia' },
    { id: 'about', icon: 'package', name: tt('정보 · 업데이트'), sub: tt('파일 하나에 담긴 노트 편집기 offidia의 버전과 업데이트입니다.'), secs: stAbout(repaint) },
  ]
}

// ---- 조작 -------------------------------------------------------------------------------------------
/** 고르기 칸. opts: [[값, 글, 아이콘?]] · onPick(값) */
function stSelect(value, opts, onPick, { label = '', disabled = false } = {}) {
  const s = h('select', { class: 'st-sel', 'aria-label': label || null, disabled }, opts.map(([v, l, ic]) => h('option', { value: v, dataset: ic ? { ic } : null }, l)))
  s.value = value
  selShowIcon(s)
  s.addEventListener('change', () => { selShowIcon(s); onPick(s.value) })
  return s
}
/** 켜고 끄는 스위치 */
function stSwitch(on, onFlip, { label = '', disabled = false } = {}) {
  const b = h('button', { type: 'button', class: 'st-sw', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label || null, disabled })
  b.addEventListener('click', () => { const next = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(next)); onFlip(next) })
  return b
}
/** 이 브라우저의 글꼴 이름 칸(fonts.js): 이 컴퓨터에 깔린 글꼴 이름. 그 글꼴로 미리 보여 주고, 깔린 글꼴 목록을 불러왔으면 고를 수 있다 */
function stFontIn(kind, label) {
  const v = userFonts()[kind] || ''
  const inp = h('input', { type: 'text', class: 'st-in st-font', value: v, placeholder: tt('기본', null, 'font'), spellcheck: 'false', maxlength: 80, 'aria-label': label,
    list: LOCAL_FONTS ? 'st-font-list' : null, style: v ? 'font-family:' + cssFamily(v) + (kind === 'mono' ? ',var(--mono)' : ',var(--font)') : null })
  const apply = () => { setUserFont(kind, inp.value); const n = userFonts()[kind]; inp.style.fontFamily = n ? cssFamily(n) + (kind === 'mono' ? ',var(--mono)' : ',var(--font)') : '' }
  inp.addEventListener('change', apply)
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); inp.blur() } })
  const list = LOCAL_FONTS && kind === 'ui' ? h('datalist', { id: 'st-font-list' }, LOCAL_FONTS.map((n) => h('option', { value: n }))) : null
  return list ? [inp, list] : inp
}
const stBtn = (label, onclick, { primary = false, disabled = false } = {}) => h('button', { type: 'button', class: 'xb st-btn' + (primary ? ' primary' : ''), disabled, onclick }, label)
const stLink = (label, href) => h('a', { class: 'xb st-btn', href, target: '_blank', rel: 'noopener' }, label)

// ---- 분류마다의 줄 -------------------------------------------------------------------------------
// 줄: { key, name, desc?(글 | 스스로 바뀌는 요소), ctl?(조작 요소 | 그 배열), kw?(찾기 낱말) }. 구획: { name, rows, end?(머리 오른쪽 요소), cls?, data? }
function stGeneral(repaint) {
  const lang = lsGet(UI_LANG_KEY, null)
  const regions = uiRegionChoices()
  return [
    { name: tt('언어와 지역'), rows: [
      { key: 'lang', name: tt('언어') + (UI_LANG === 'en' ? '' : ' · Language'), desc: tt('화면에 쓰는 언어입니다. 바꾸면 저장을 마친 뒤 창을 다시 엽니다.'), kw: 'language',
        ctl: stSelect(lang && UI_LANGS[lang] ? lang : '', [['', tt('브라우저 설정 따르기')], ...Object.keys(UI_LANGS).map((c) => [c, UI_LANGS[c]])],
          async (v) => { await setUiLang(v || null); repaint() }, { label: tt('언어') }) },
      regions.length > 1 && { key: 'region', name: tt('날짜 형식'), desc: tt('날짜와 시각을 적는 방식입니다. 바꾸면 창을 다시 엽니다.'), kw: 'date format region',
        ctl: stSelect(uiRegionSaved() || '', [['', tt('브라우저 설정 따르기') + ' (' + uiRegionSample(UI_REGION_AUTO) + ')'], ...regions.map((c) => [c, uiRegionName(c) + ' (' + uiRegionSample(c) + ')'])],
          async (v) => { await setUiRegion(v || null); repaint() }, { label: tt('날짜 형식') }) },
      { key: 'week', name: tt('주 시작 요일'), desc: tt('캘린더 보기와 날짜를 고르는 달력이 이 요일부터 시작합니다. 보기를 새로 “주”로 묶을 때도 이 요일이 기본입니다. 자동은 지역에 맞춥니다.'),
        kw: 'week start monday sunday calendar', ctl: stSelect(uiWeekSaved() || '', [['', tt('자동') + ' (' + fmtDow(UI_WEEK_AUTO, 'long') + ')'], ['sun', fmtDow(0, 'long')], ['mon', fmtDow(1, 'long')]],
          (v) => { setUiWeekStart(v || null); repaint() }, { label: tt('주 시작 요일') }) },
    ].filter(Boolean) },
    !window.offidiaMobile && { name: tt('저장', null, 'settings'), rows: [ // Android 앱은 저장을 앱이 맡아 임시본을 묻지 않는다
      { key: 'draft-auto', name: tt('변경 자동 복구'), kw: 'automatically restore unsaved changes draft recovery indexeddb',
        desc: tt('파일에 저장되지 않고 이 브라우저에 남은 변경을, 문서를 열 때 묻지 않고 복구합니다. 그 사이 파일이 바뀌었거나 클라우드에 이어 둔 문서이거나 더 오래된 변경이 따로 남아 있으면 그때는 묻습니다.'),
        ctl: stSwitch(draftAutoOn(), (on) => lsSet(DRAFT_AUTO_KEY, on ? true : null), { label: tt('변경 자동 복구') }) },
    ] },
    window.offidiaMobile?.reminders && { name: tt('알림', null, 'settings'), rows: stReminders() },
  ].filter(Boolean)
}
function stAppearance(repaint) {
  return [
    { name: tt('모양', null, 'settings'), rows: [
      { key: 'theme', name: tt('테마'), desc: tt('이 브라우저에서 쓸 색 테마입니다. Ctrl+Shift+L로 라이트와 다크를 오갑니다.'), kw: 'theme dark light',
        ctl: stSelect(getTheme(), [['system', THEME_LABEL.system, 'monitor'], ['light', THEME_LABEL.light, 'sun'], ['dark', THEME_LABEL.dark, 'moon']], (v) => setTheme(v), { label: tt('테마') }) },
      { key: 'status-bar', name: tt('상태 표시 위치'), desc: tt('저장 상태와 플러그인이 보이는 상태를 둘 곳입니다. 화면 아래에 두면 지금 페이지의 단어 수도 함께 보입니다.'), kw: 'status bar top bottom word count',
        ctl: stSelect(statusBarBottom() ? 'bottom' : 'top', [['top', tt('상단 바')], ['bottom', tt('화면 아래')]], (v) => setStatusBar(v), { label: tt('상태 표시 위치') }) },
      { key: 'dir', name: tt('방향 컨트롤 항상 보이기'), kw: 'rtl ltr text direction arabic hebrew',
        desc: UI_RTL ? tt('블록 메뉴(⋮⋮)에 “글 방향”을 보여 줍니다. 아랍어 · 히브리어 화면에서는 늘 보입니다.')
          : tt('블록 메뉴(⋮⋮)에 “글 방향”을 늘 보여 줍니다. 끄면 방향을 정해 둔 블록에서만 보입니다. 아랍어 · 히브리어 글은 켜지 않아도 첫 글자를 보고 오른쪽에서 왼쪽으로 씁니다.'),
        ctl: stSwitch(dirControlsOn(), (on) => setDirControls(on), { label: tt('방향 컨트롤 항상 보이기'), disabled: UI_RTL }) },
    ] },
    { name: tt('글꼴'), end: typeof queryLocalFonts === 'function' ? stBtn(LOCAL_FONTS ? tt('설치된 글꼴 {n}개', { n: LOCAL_FONTS.length }) : tt('설치된 글꼴 불러오기'),
      async () => { const n = await localFontNames(); if (!n.length) toast(tt('설치된 글꼴 목록을 읽지 못했습니다')); repaint() }, { disabled: !!LOCAL_FONTS }) : null,
    rows: [
      { key: 'font-ui', name: tt('화면 글꼴'), desc: tt('메뉴 · 사이드바 · 설정 같은 화면의 글꼴입니다.'), kw: 'font interface', ctl: stFontIn('ui', tt('화면 글꼴')) },
      { key: 'font-text', name: tt('본문 글꼴'), desc: tt('페이지 글의 글꼴입니다. 문서의 기본 글꼴이나 페이지 스타일(••• › 스타일)을 고른 페이지는 그쪽이 앞섭니다.'), kw: 'font text body', ctl: stFontIn('text', tt('본문 글꼴')) },
      { key: 'font-mono', name: tt('코드 글꼴'), desc: tt('코드 블록 · 인라인 코드 · 고정폭 페이지의 글꼴입니다.'), kw: 'font monospace code', ctl: stFontIn('mono', tt('코드 글꼴')) },
    ] },
    { name: tt('다이어그램'), rows: [
      { key: 'mermaid', name: tt('Mermaid 온라인 렌더러'), kw: 'mermaid cdn',
        desc: tt('켜면 온라인일 때 cdn.jsdelivr.net에서 mermaid를 불러와 모든 문법을 그립니다. 다이어그램 내용은 밖으로 보내지 않습니다. 끄면 내장 렌더러(flowchart · sequence)만 씁니다.'),
        ctl: stSwitch(mmdCdnOn(), (on) => { lsSet(MMD_CDN_KEY, on ? true : null); renderAll() }, { label: tt('Mermaid 온라인 렌더러') }) },
    ] },
  ]
}
/** Android 앱의 날짜 알림(mobile/viewer.js의 reminders). 상태가 바뀌면 앱이 이 창을 다시 그린다 */
function stReminders() {
  const R = window.offidiaMobile.reminders, s = R.status(), on = s.on && s.allowed
  return [
    { key: 'remind', name: tt('날짜 알림'), kw: 'reminder notification android',
      desc: s.on && !s.allowed ? tt('Android가 offidia의 알림을 막고 있습니다. 켜면 권한을 묻거나 시스템 설정을 엽니다.')
        : tt('날짜에 건 알림을 앱이 닫혀 있어도 이 기기의 알림으로 받습니다. 기기에 있는 모든 문서에 적용되고, 서버를 쓰지 않습니다.'),
      ctl: stSwitch(on, (v) => { void R.setOn(v) }, { label: tt('날짜 알림') }) },
    on && !s.exact && { key: 'remind-exact', name: tt('제시간에 알리기'), kw: 'exact alarm reminder',
      desc: tt('지금은 배터리를 아끼려고 조금 늦게 울릴 수 있습니다. 시스템 설정에서 “알람 및 리마인더”를 허용하면 정해진 시각에 울립니다.'),
      ctl: stBtn(tt('허용…'), () => { void R.openSettings('exact') }) },
    { key: 'remind-system', name: tt('시스템 알림 설정'), desc: tt('소리 · 진동 · 잠금 화면 표시는 Android 설정에서 고릅니다.'), kw: 'notification sound vibration',
      ctl: stBtn(tt('열기'), () => { void R.openSettings() }) },
  ].filter(Boolean)
}
/** AI: 쓸 프로바이더를 고르고, 프로바이더마다 키 · 모델을 바로 넣는다. 칸은 창이 떠 있는 동안 그대로 두어(다시 그려도) 넣던 값 · 확인 결과가 남는다.
 *  고치면 곧바로 저장한다(aiSettingsPanel) */
function stAi(st, repaint) {
  const ai = st.ai || (st.ai = aiSettingsPanel(repaint))
  queueMicrotask(() => { if (ai.rows.some((r) => r.parts.cap.isConnected)) ai.wake() }) // 처음 보일 때 한 번: 받아 둔 모델 목록이 오래되었으면 다시 받는다
  const active = stSelect(ai.active(), ai.rows.map((r) => [r.id, r.title()]), (v) => ai.setActive(v), { label: tt('기본 프로바이더') })
  active.classList.add('ai-active')
  ai.bindSelect(active)
  return [
    { name: tt('프로바이더'), rows: [
      { key: 'ai', name: tt('AI 프로바이더'), desc: ai.status, kw: 'ai provider openai openrouter ollama lm studio opencode', ctl: active },
      { key: 'ai-add', name: tt('OpenAI 호환 서비스'), desc: tt('OpenAI 호환 API(Chat Completions)를 쓰는 다른 서비스를 주소와 키로 추가합니다. 대화와 페이지 내용이 그 주소로 전송되니 믿을 수 있는 곳만 추가하세요.'), kw: 'custom provider add openai compatible api router', ctl: ai.addBtn },
    ] },
    ...ai.rows.map((r) => {
      const x = r.parts
      if (aiIsCustom(r.id)) {
        const kw = 'ai custom provider openai compatible'
        return { name: r.title(), titleEl: x.titleEl, cls: 'ai-prov ai-custom', data: { provider: r.id }, end: [x.clear], rows: [
          { key: `ai-${r.id}-name`, name: tt('이름'), kw: kw + ' name', ctl: x.name },
          { key: `ai-${r.id}-base`, name: tt('서버 주소'), desc: x.info, kw: kw + ' url server', ctl: [x.base, x.verify] },
          { key: `ai-${r.id}-key`, name: tt('API 키'), kw: kw + ' api key', ctl: x.keyBox },
          { key: `ai-${r.id}-model`, name: tt('기본 모델'), desc: x.cap, kw: kw + ' model', ctl: x.model },
        ] }
      }
      const P = AI_PROVIDERS[r.id], kw = `ai ${r.id}` + (r.id === 'local' ? ' ollama lm studio' : '')
      return { name: P.name, cls: 'ai-prov', data: { provider: r.id }, end: [x.head, x.clear], rows: [
        P.local && { key: `ai-${r.id}-base`, name: tt('서버 주소'), desc: x.info, kw: kw + ' url server', ctl: [x.base, x.verify] },
        { key: `ai-${r.id}-key`, name: r.id === 'opencode' ? tt('암호') : P.local ? tt('API 키 (선택)') : tt('API 키'), desc: P.local ? null : x.info, kw: kw + ' api key', ctl: P.local ? x.keyBox : [x.keyBox, x.verify] },
        { key: `ai-${r.id}-model`, name: tt('기본 모델'), desc: x.cap, kw: kw + ' model', ctl: x.model },
      ].filter(Boolean) }
    }),
  ]
}
/** MCP: 서버마다 구획 하나(이름 · 주소 · 토큰 · 도구), 머리 오른쪽은 사용 스위치 · 삭제. 칸은 창 상태 st.mcp에 두어 다시 그려도 남고,
 *  고치면 곧바로 저장한다(aiMcpPanel). 구획 이름은 이름 칸을 따라 바로 바뀐다(titleEl) */
function stMcp(repaint, st) {
  const m = st.mcp || (st.mcp = aiMcpPanel(repaint))
  return [
    { name: tt('서버', null, 'mcp'), rows: [
      { key: 'mcp-add', name: tt('AI 채팅에 쓸 MCP 서버'), desc: m.status, kw: 'mcp server add', ctl: m.addBtn },
    ] },
    ...m.rows.map((r) => {
      const x = r.parts, kw = 'mcp server'
      return { name: r.title(), titleEl: x.title, cls: 'mcp-srv', data: { server: r.id }, end: [x.sw, x.del], rows: [
        { key: `mcp-${r.id}-name`, name: tt('이름'), kw: kw + ' name', ctl: x.name },
        { key: `mcp-${r.id}-url`, name: tt('서버 주소'), desc: x.info, kw: kw + ' url address', ctl: [x.url, x.verify] },
        { key: `mcp-${r.id}-token`, name: tt('토큰 (선택)'), kw: kw + ' token bearer', ctl: x.keyBox },
        { key: `mcp-${r.id}-tools`, name: tt('도구', null, 'mcp'), desc: x.tools, kw: kw + ' tools' },
      ] }
    }),
  ]
}
function stKeysNote() {
  const mobile = window.offidiaMobile || /Android|iPhone|iPad/i.test(navigator.userAgent)
  const windows = /Win/i.test(navigator.userAgentData?.platform || navigator.platform || '')
  return [tt('편집기와 앱의 단축키입니다.'),
    mobile && tt('사이드바의 검색과 상단 편집 버튼은 터치로 사용할 수 있습니다. 아래 조합 키는 외장 키보드용이며, / 명령과 @ 멘션은 화면 키보드에서도 입력할 수 있습니다.'),
    windows && tt('Windows 입력기가 Ctrl+Shift+0을, Edge가 Ctrl+Shift+L · Ctrl+Shift+S를 먼저 가져가면 함께 적힌 다른 키(Ctrl+Alt+0 · Ctrl+Alt+L · Ctrl+Shift+X)를 쓰세요.')].filter(Boolean).join(' ')
}
function stKeys() {
  const plg = plgShortcutRows() // 플러그인 명령의 단축키(plugins-ui.js)
  return [...SHORTCUTS, ...(plg.length ? [[tt('플러그인'), plg]] : [])].map(([name, rows], i) => ({ name, rows: rows.map(([what, keys], j) => ({ key: `k${i}-${j}`, name: what, kw: keys,
    ctl: h('kbd', { class: 'st-keys' }, shortcutLabel(keys)) })) }))
}
function stDoc(repaint) {
  const edit = S.mode === 'edit', off = !edit
  const name = h('input', { type: 'text', class: 'st-in', value: S.doc.title || '', placeholder: tt('제목 없음'), spellcheck: 'false', maxlength: 200, 'aria-label': tt('문서 이름'), disabled: off })
  name.addEventListener('input', () => {
    if (S.mode !== 'edit') return
    beginRun('ws'); S.doc.title = name.value.replace(/\n/g, ' '); noteInput('ws'); updateDocTitle()
    if (!ui.wsName.isContentEditable) ui.wsName.textContent = S.doc.title || tt('제목 없음')
  })
  name.addEventListener('blur', () => endRun())
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); name.blur() } })
  const icon = str(S.doc.icon)
  const iconBtn = h('button', { type: 'button', class: 'st-icon', disabled: off, title: edit ? (icon ? tt('문서 아이콘 바꾸기') : tt('문서 아이콘 추가')) : null, 'aria-label': tt('문서 아이콘') },
    icon ? iconNode(icon) : svgIcon('smile-plus'))
  iconBtn.addEventListener('click', () => pickDocIcon(iconBtn, repaint))
  const people = peopleOf().length
  const after = (n) => tt('{n}일 뒤 자동 정리', { n })
  const dayOpts = [[0, tt('자동 정리 안 함')], [7, after(7)], [30, after(30)], [90, after(90)], [365, tt('1년 뒤 자동 정리')]]
  if (!dayOpts.some(([v]) => v === trashDays())) dayOpts.push([trashDays(), after(trashDays())])
  return [
    off && { name: '', note: true, rows: [
      { key: 'view', name: tt('보기 모드입니다'), desc: tt('문서 설정은 편집 모드에서 바꿀 수 있습니다.'),
        ctl: stBtn(tt('편집 시작'), async () => { await enterEdit(); repaint() }, { primary: true }) },
    ] },
    { name: tt('문서'), rows: [
      { key: 'name', name: tt('이름'), desc: tt('사이드바 아래와 브라우저 탭 제목에 보이는 문서 이름입니다.'), kw: 'title', ctl: name },
      { key: 'icon', name: tt('아이콘', null, 'settings'), desc: tt('문서 이름 앞에 보이고, 아이콘 없는 페이지의 탭 아이콘이 됩니다.'), kw: 'icon emoji', ctl: iconBtn },
    ].filter(Boolean) },
    { name: tt('구성원'), rows: [
      stMeRow(repaint), // 나: 이 브라우저에서 지금 문서의 어느 구성원인지(people-me.js)
      people > 0 && { key: 'people', name: tt('구성원'), desc: tt('이 문서에 나오는 사람 {n}명. 이름을 고칠 수 있습니다.', { n: people }), kw: 'people members',
        ctl: stBtn(tt('관리…'), async () => { await openPeopleDialog(); repaint() }, { disabled: off }) },
    ].filter(Boolean) },
    { name: tt('글꼴'), rows: [
      { key: 'fonts-add', name: tt('문서에 담은 글꼴'), kw: 'font embed woff ttf otf',
        desc: tt('글꼴 파일(woff2 · woff · ttf · otf)을 이 HTML 파일에 담아 어느 컴퓨터에서 열어도 같은 글꼴로 보이게 합니다. 파일만큼 문서가 커집니다. 다른 사람과 나누려면 글꼴의 라이선스가 담아서 나누기를 허용하는지 확인하세요.'),
        ctl: stBtn(tt('글꼴 파일 추가…'), () => pickDocFonts(repaint), { disabled: off }) },
      ...docFontFamilies().map((fam) => stDocFontRow(fam, off, repaint)),
      docFontFamilies().length > 0 && { key: 'font-default', name: tt('문서 기본 글꼴'), desc: tt('모든 페이지의 글에 씁니다. 페이지마다 ••• › 스타일에서 다른 글꼴을 고를 수 있습니다.'), kw: 'font default',
        ctl: stSelect(S.doc.font || '', [['', tt('기본', null, 'font')], ...docFontFamilies().map((f) => [f, f])], (v) => { setDocDefaultFont(v); repaint() }, { label: tt('문서 기본 글꼴'), disabled: off }) },
    ].filter(Boolean) },
    { name: tt('휴지통'), rows: [
      { key: 'trash', name: tt('휴지통 자동 정리'), desc: tt('휴지통에 들어간 지 이만큼 지난 페이지는 영구 삭제합니다.'), kw: 'trash',
        ctl: stSelect(String(trashDays()), dayOpts.map(([v, l]) => [String(v), l]), (v) => {
          if (!needEdit()) { repaint(); return }
          setTrashDays(Number(v))
          if (autoPurgeTrash()) { quietTouch(); renderAll() }
        }, { label: tt('휴지통 자동 정리'), disabled: off }) },
    ] },
  ].filter(Boolean)
}
/** 문서에 담은 글꼴 하나의 줄: 이름(고칠 수 있다) · 파일 수와 크기 · 빼기 */
function stDocFontRow(fam, off, repaint) {
  const files = docFonts().filter((f) => f.family === fam)
  const size = files.reduce((n, f) => n + Math.floor(str(S.doc.assets[f.src.slice(6)]).length * 0.75), 0)
  const name = h('input', { type: 'text', class: 'st-in st-font', value: fam, spellcheck: 'false', maxlength: 80, disabled: off, 'aria-label': tt('글꼴 이름'), style: 'font-family:' + cssFamily(fam) + ',var(--font)' })
  name.addEventListener('change', () => { if (!renameDocFont(fam, name.value)) name.value = fam; else repaint() })
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); name.blur() } })
  const styles = files.map((f) => (f.weight === '100 900' ? tt('가변 굵기') : String(f.weight)) + (f.italic ? ' ' + tt('기울임') : '')).join(' · ')
  return { key: 'font:' + fam, name: fam, desc: tt('파일 {n}개 · {size} · {styles}', { n: files.length, size: fmtBytes(size), styles }), kw: 'font ' + fam,
    ctl: [name, stBtn(tt('빼기'), () => { removeDocFont(fam); repaint() }, { disabled: off })] }
}
function stAbout(repaint) {
  const i = updAvailable(), last = updPlay() ? UPD.play : UPD.info // Play 에서 설치한 Android 앱은 Play 확인이 기준(app-update.js)
  const verDesc = i ? tt('새 버전 {version}이 있습니다.', { version: i.version })
    : last && last.at ? (last.none ? tt('아직 올라온 릴리즈가 없습니다.') : tt('최신 버전을 쓰고 있습니다.')) + ' ' + tt('마지막 확인 {time}', { time: new Date(last.at).toLocaleString(UI_DATE_LOCALE) })
      : tt('아직 확인하지 않았습니다.')
  return [
    { name: tt('업데이트'), rows: [
      { key: 'version', name: tt('버전 {version}', { version: APP_VERSION }), desc: verDesc, kw: 'version update',
        ctl: i ? stBtn(tt('업데이트…'), async () => { await openUpdateDialog(); repaint() }, { primary: true })
          : stBtn(tt('업데이트 확인'), async () => { await updManualCheck(); repaint() }) },
      { key: 'auto', name: tt('시작할 때 새 버전 확인'), desc: updPlay() ? tt('Google Play와 GitHub에서 새 버전을 확인합니다. 문서 내용은 보내지 않습니다.')
        : tt('12시간에 한 번 GitHub에서 새 릴리즈를 확인합니다. 문서 내용은 보내지 않습니다.'), kw: 'update',
        ctl: stSwitch(updAutoOn(), (on) => { lsSet(UPDATE_AUTO_KEY, on); updSchedule() }, { label: tt('시작할 때 새 버전 확인') }) },
      { key: 'releases', name: tt('릴리즈 노트'), desc: tt('버전마다 바뀐 점'), kw: 'release notes changelog', ctl: stLink(tt('GitHub에서 보기'), UPDATE_PAGE) },
    ] },
    { name: tt('정보'), rows: [
      { key: 'source', name: tt('소스 코드'), desc: 'github.com/' + UPDATE_REPO, kw: 'github source', ctl: stLink(tt('GitHub에서 보기'), ST_SOURCE) },
      { key: 'privacy', name: tt('개인정보처리방침'), kw: 'privacy', ctl: stLink(tt('열기'), ST_PRIVACY) },
    ] },
  ]
}

// ---- 창 -------------------------------------------------------------------------------------------
/** 좁은 화면(휴대폰 너비)에서는 대화상자 대신 전체 화면 쪽지로 연다: 분류 목록 → 분류를 누르면 그 설정 쪽지 */
const stNarrow = () => innerWidth <= 760
/** 설정 창이 지금 가장 위에 떠 있는지(위에 띄운 대화상자가 없는지) */
const stOnTop = (c = ST.cur) => !!c && c.back.isConnected && $$('.modal-back').pop() === c.back
/** 설정 창을 연다. page: 처음 보일 분류(없으면 마지막으로 본 것). 이미 떠 있으면 그 분류로 옮긴다.
 *  창이 떠 있는 동안 창 너비가 좁은 화면과 넓은 화면 사이를 오가면 그 모드(전체 화면 쪽지 ↔ 대화상자)로 다시 그린다 */
function openSettings(page) {
  if (ST.cur && ST.cur.back.isConnected) {
    ST.cur.sync()
    if (page) ST.cur.show(page)
    return ST.cur
  }
  closeMenu(); closePop(); hideFmt()
  const opener = document.activeElement
  const narrow = stNarrow() // 좁은 화면: 전체 화면 쪽지(대화상자 대신)
  // focus: 마지막으로 초점이 있던 줄(다시 그린 뒤 그 조작으로 돌려준다). ai · mcp: AI · MCP 칸 묶음
  // full: 지금 전체 화면 쪽지인지, list 는 분류 목록을 보이는지(분류를 누르면 false), listTop 은 목록으로 돌아왔을 때의 스크롤
  const st = { page: page || (narrow ? null : ST.last), q: '', focus: null, ai: null, mcp: null, full: narrow, list: narrow && !page, listTop: 0 }
  const search = h('input', { type: 'search', class: 'st-search', placeholder: tt('설정 찾기'), spellcheck: 'false', 'aria-label': tt('설정 찾기') })
  const nav = h('nav', { class: 'st-nav', 'aria-label': tt('설정') })
  const main = h('div', { class: 'st-main' })
  const fullBody = h('div', { class: 'st-full-body' })
  let back = null
  const close = () => {
    if (!back || !back.isConnected) return
    endRun()
    back.remove(); document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', sync); document.body.classList.remove('st-open')
    if (st.ai) st.ai.dispose()
    if (st.mcp) st.mcp.dispose()
    ST.cur = null
    if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true })
  }
  const closeBtn = h('button', { type: 'button', class: 'st-x', title: tt('닫기 (Esc)'), 'aria-label': tt('닫기'), onclick: close }, svgIcon('x'))
  const backBtn = h('button', { type: 'button', class: 'st-backbtn', title: tt('뒤로'), 'aria-label': tt('뒤로'), hidden: true, onclick: () => showList() }, svgIcon('arrow-left'))
  const headTitle = h('div', { class: 'st-head-title' })
  const onBackFocus = (e) => { const r = main.contains(e.target) && e.target.closest('.st-row'); st.focus = r ? r.dataset.key : null }
  // full: 전체 화면 쪽지 껍데기(머리 줄 · 찾기 · 본문), 아니면 대화상자 껍데기(왼쪽 분류 · 오른쪽 줄)
  const build = (full) => {
    const find = h('label', { class: 'st-find' + (full ? ' st-find-full' : '') }, svgIcon('search'), search)
    const el = full
      ? h('div', { class: 'modal-back st-full', role: 'dialog', 'aria-modal': 'true', 'aria-label': tt('설정'), tabindex: '-1' }, // .modal-back: 전역 단축키가 쉬고 인쇄에서 빠진다
          h('header', { class: 'st-head' }, backBtn, headTitle, closeBtn),
          find, fullBody)
      : h('div', { class: 'modal-back st-back', onmousedown: (e) => { if (e.target === el) close() } },
          h('div', { class: 'modal st', role: 'dialog', 'aria-modal': 'true', 'aria-label': tt('설정') },
            h('div', { class: 'st-side' }, find, nav),
            main,
            closeBtn))
    if (full) fullBody.replaceChildren(nav, main)
    el.addEventListener('focusin', onBackFocus)
    return el
  }
  back = build(st.full)
  const terms = () => st.q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  // 찾기: 분류 · 구획 이름도 함께 본다("업데이트"면 정보 · 업데이트의 줄이 모두, "지역"이면 언어와 지역의 줄이 모두 걸린다)
  const text = (x) => (x instanceof Node ? x.textContent : x) // 설명은 스스로 바뀌는 요소일 수 있다(AI 상태 · 확인 결과)
  const hit = (r, ws, ...more) => { const t = [...more, r.name, text(r.desc), r.kw].filter(Boolean).join(' ').toLowerCase(); return ws.every((w) => t.includes(w)) }
  const rowEl = (r, ws) => h('div', { class: 'st-row', dataset: { key: r.key } },
    h('div', { class: 'st-text' }, r.name && h('div', { class: 'st-name' }, ...markTerms(r.name, ws)),
      r.desc && h('div', { class: 'st-desc' }, ...(r.desc instanceof Node ? [r.desc] : markTerms(r.desc, ws)))),
    r.ctl && h('div', { class: 'st-ctl' }, r.ctl))
  // title: 찾을 때는 분류 이름을 앞에 붙인다(같은 이름의 줄이 여러 구획에 있다: AI의 API 키 · 기본 모델)
  // titleEl: 스스로 바뀌는 구획 이름(MCP 서버 이름). 찾을 때는 "분류 › 이름" 글을 쓴다
  const secEl = (s, ws, title = s.name) => {
    const h3 = title && h('h3', null, s.titleEl && title === s.name ? s.titleEl : title)
    return h('section', { class: 'st-sec' + (s.note ? ' st-note' : '') + (s.cls ? ' ' + s.cls : ''), dataset: s.data || null },
      h3 && (s.end ? h('div', { class: 'st-sec-head' }, h3, h('div', { class: 'st-sec-end' }, s.end)) : h3),
      s.rows.map((r) => rowEl(r, ws)))
  }
  const navEls = (pages, ws, current) => pages.map((p) => p.group != null ? h('div', { class: 'st-group' }, p.group)
    : h('button', { type: 'button', class: 'st-item', dataset: { page: p.id }, 'aria-current': !ws.length && p.id === current ? 'page' : null,
      onclick: () => show(p.id) }, h('span', { class: 'si' }, svgIcon(p.icon)), p.name,
      p.id === 'about' && (() => { const i = updAvailable(), label = i ? tt('새 버전 {version}이 있습니다.', { version: i.version }) : null
        return h('span', { class: 'st-dot', hidden: !i, title: label, 'aria-label': label }) })(),
      h('span', { class: 'st-chev', 'aria-hidden': 'true' }, svgIcon('chevron-right'))))
  const foundEl = (pages, ws) => { // 찾기: 모든 분류에서 맞는 줄만, 구획마다 "분류 › 구획" 머리로
    const found = []
    for (const p of pages) {
      if (p.group != null) continue
      for (const s of p.secs) {
        const rows = s.note ? [] : s.rows.filter((r) => hit(r, ws, p.name, s.name))
        if (rows.length) found.push(secEl({ ...s, rows }, ws, s.name ? p.name + ' › ' + s.name : p.name))
      }
    }
    return h('div', { class: 'st-inner' }, h('h2', { class: 'st-title' }, tt('찾은 설정')),
      found.length ? found : h('p', { class: 'st-empty' }, tt('“{q}”에 맞는 설정이 없습니다', { q: st.q.trim() })))
  }
  const pageEl = (p, ws) => h('div', { class: 'st-inner', dataset: { page: p.id } }, h('h2', { class: 'st-title' }, p.name), p.sub && h('p', { class: 'st-sub' }, p.sub),
    p.secs.map((s) => secEl(s, ws)), p.foot && h('p', { class: 'st-foot' }, p.foot))
  const paint = () => {
    if (!back || !back.isConnected) return
    // 위에 띄운 대화상자가 닫히면 초점은 body 로 떨어진다: 그때도 누른 단추로 돌려준다(찾기 칸에서 치는 중이면 두고)
    const full = st.full
    const a = document.activeElement, keep = full ? fullBody.scrollTop : main.scrollTop
    const focusKey = st.focus && (!a || a === document.body || main.contains(a)) ? st.focus : null
    const pages = stPages(paint, st), ws = terms()
    if (full) {
      if (st.list) { // 분류 목록(또는 찾기 결과): 분류를 누르면 그 설정 쪽지로
        back.classList.toggle('st-find-on', !!ws.length)
        back.classList.remove('st-cat')
        backBtn.hidden = true
        headTitle.textContent = tt('설정')
        nav.replaceChildren(...navEls(pages, ws, null))
        main.replaceChildren(...(ws.length ? [foundEl(pages, ws)] : []))
      } else { // 분류 하나의 설정 쪽지: 머리에 뒤로 단추와 분류 이름
        if (!pages.some((p) => p.id === st.page)) st.page = 'general'
        const p = pages.find((x) => x.id === st.page)
        ST.last = st.page
        back.classList.add('st-cat')
        back.classList.remove('st-find-on')
        backBtn.hidden = false
        headTitle.textContent = p.name
        nav.replaceChildren()
        main.replaceChildren(pageEl(p, ws))
      }
      fullBody.scrollTop = keep
    } else {
      if (!pages.some((p) => p.id === st.page)) st.page = 'general'
      ST.last = st.page
      nav.replaceChildren(...navEls(pages, ws, st.page))
      const curItem = nav.querySelector('[aria-current]')
      if (curItem && nav.scrollWidth > nav.clientWidth) curItem.scrollIntoView({ block: 'nearest', inline: 'nearest' }) // 고른 분류가 보이게
      main.replaceChildren(ws.length ? foundEl(pages, ws) : pageEl(pages.find((x) => x.id === st.page), ws))
      main.scrollTop = keep
    }
    if (focusKey && stOnTop()) { const f = main.querySelector(`.st-row[data-key="${focusKey}"] .st-ctl :is(button, select, input, a)`); if (f) f.focus({ preventScroll: true }) }
  }
  search.addEventListener('input', () => { st.q = search.value; paint(); if (st.full) fullBody.scrollTop = 0; else main.scrollTop = 0 })
  const onKey = (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    if (!stOnTop()) return // 위에 뜬 대화상자가 먼저
    e.preventDefault(); e.stopPropagation()
    if (menu) { closeMenu(); return } // 이 창에서 연 메뉴 · 팝오버(아이콘 고르기)가 먼저
    if (pop) { closePop(); return }
    if (st.full && !st.list) { showList(); return } // 분류 쪽지에서는 분류 목록으로
    close()
  }
  const onScroll = () => { if (menu) closeMenu() } // 펼친 고르기 칸은 제자리에 떠 있으므로
  main.addEventListener('scroll', onScroll, { passive: true })
  fullBody.addEventListener('scroll', onScroll, { passive: true })
  const show = (id) => {
    st.page = id; st.q = ''; search.value = ''
    if (st.full) { if (st.list) st.listTop = fullBody.scrollTop; st.list = false }
    paint()
    if (st.full) { fullBody.scrollTop = 0; back.focus({ preventScroll: true }) } // 누른 분류 단추는 사라졌다: 초점이 뒤의 문서로 떨어지지 않게
    else main.scrollTop = 0
  }
  const showList = () => { // 좁은 화면: 분류 목록으로 돌아간다
    if (!st.full || st.list) return
    st.list = true; st.page = null; st.q = ''; search.value = ''
    paint()
    fullBody.scrollTop = st.listTop || 0
    back.focus({ preventScroll: true })
  }
  // 창 너비가 모바일(전체 화면 쪽지)과 데스크톱(대화상자) 사이를 오가면 지금 모드로 다시 그린다
  const sync = () => {
    if (!back || !back.isConnected) return
    const full = stNarrow()
    if (full === st.full) return
    const a = document.activeElement, hadFocus = !!a && back.contains(a), searchHadFocus = a === search
    st.full = full
    if (full) { st.list = true; st.listTop = 0 } // 좁은 화면으로 바뀌면 분류 목록부터
    else if (!st.page) st.page = ST.last || 'general'
    const el = build(full)
    back.replaceWith(el); back = el
    if (ST.cur) ST.cur.back = el
    if (full) fullBody.scrollTop = 0; else main.scrollTop = 0
    paint()
    if (searchHadFocus) search.focus({ preventScroll: true })
    else if (full && hadFocus && !back.contains(document.activeElement)) back.focus({ preventScroll: true })
    else if (!full && hadFocus && (!document.activeElement || !back.contains(document.activeElement))) search.focus({ preventScroll: true })
  }
  ST.cur = { back, st, show, close, paint, sync }
  document.body.append(back)
  document.body.classList.add('st-open')
  document.addEventListener('keydown', onKey, true)
  window.addEventListener('resize', sync)
  paint()
  if (st.full) back.focus({ preventScroll: true }) // 찾기 칸에 초점을 보내면 휴대폰 키보드가 저절로 올라온다
  else search.focus()
  return ST.cur
}
