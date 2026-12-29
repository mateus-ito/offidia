// ---- 설정 › 플러그인: 이 문서에 담긴 플러그인의 목록 · 설치 · 둘러보기 · 허용 · 설정 · 끄기 · 제거 ---------------------------------
// 목록은 문서(HTML 파일)의 것이라 설정 창의 "이 문서" 묶음에 둔다. 허용과 안전 모드는 이 브라우저의 것이라 따로 적는다.
const PLG_STATE_LABEL = () => ({ run: tt('실행 중'), off: tt('꺼짐'), untrusted: tt('허용 안 됨'), safe: tt('안전 모드'), old: tt('더 새 offidia 필요'),
  stopped: tt('멈춤'), broken: tt('읽을 수 없음') })
function stPlugins(repaint) {
  const edit = S.mode === 'edit', app = plgReadOnlyApp()
  const install = !app && stBtn(tt('설치…'), (e) => {
    if (!needEdit()) return
    openMenu(e.currentTarget.getBoundingClientRect(), [
      { label: tt('파일에서…'), icon: 'folder', hint: tt('꾸러미 .json · manifest.json + main.js'), action: () => plgInstallFromFiles() },
      { label: tt('주소로…'), icon: 'link', hint: 'https:// · GitHub', action: () => void plgInstallFromUrl().then(repaint) },
    ], { keyboard: true })
  }, { primary: true, disabled: !edit })
  const rows = PLG.list.map((rec) => stPluginRow(rec, repaint, edit && !app))
  const cat = h('input', { type: 'url', class: 'plg-url plg-cat-in', value: plgCatalogUrl(), spellcheck: 'false', 'aria-label': tt('플러그인 목록 주소') })
  cat.addEventListener('change', () => { const v = cat.value.trim(); lsSet(PLG_CATALOG_KEY, v && v !== PLG_CATALOG ? v : null); if (!v) cat.value = PLG_CATALOG })
  return [
    app ? { name: '', note: true, rows: [
      { key: 'plg-app', name: tt('Android 앱'), desc: tt('Android 앱은 문서에 든 플러그인을 돌리기만 합니다. 설치 · 제거 · 끄기는 데스크톱에서 한 뒤 동기화하세요. 허용은 여기서도 할 수 있습니다.') },
    ] } : !edit && { name: '', note: true, rows: [
      { key: 'plg-view', name: tt('보기 모드입니다'), desc: tt('플러그인을 설치 · 제거하거나 켜고 끄는 일은 편집 모드에서 합니다. 허용은 보기 모드에서도 할 수 있습니다.'),
        ctl: stBtn(tt('편집 시작'), async () => { await enterEdit(); repaint() }, { primary: true }) },
    ] },
    { name: tt('설치된 플러그인'), end: install || null, rows: rows.length ? rows : [
      { key: 'plg-none', name: tt('설치된 플러그인이 없습니다'), desc: tt('둘러보기에서 고르거나, 플러그인 꾸러미 파일 · 주소로 설치합니다. 설치한 플러그인은 이 HTML 파일에 담겨 문서와 함께 다닙니다.'), kw: 'plugin install' },
    ] },
    !app && { name: tt('둘러보기'), rows: [
      { key: 'plg-browse', name: tt('플러그인 목록'), desc: h('div', { class: 'plg-row-desc' }, tt('GitHub 저장소나 catalog.json 주소입니다. 열 때마다 새로 받습니다.'), cat), kw: 'browse catalog store github',
        ctl: stBtn(tt('둘러보기…'), async () => { if (!needEdit()) return; await plgOpenCatalog(cat.value.trim() || PLG_CATALOG); repaint() }, { disabled: !edit }) },
    ] },
    { name: tt('이 브라우저'), rows: [
      { key: 'plg-safe', name: tt('플러그인 실행'),
        desc: tt('끄면 이 브라우저에서 모든 문서의 플러그인을 멈춥니다(안전 모드). 문제가 생긴 플러그인을 고칠 때 씁니다. 주소 끝에 ?plugins=off를 붙여 열어도 됩니다.'),
        kw: 'safe mode plugins off', ctl: stSwitch(!plgSafe(), (on) => { plgSetSafe(!on); repaint() }, { label: tt('플러그인 실행'), disabled: plgSafeUrl }) },
    ] },
    { name: tt('만들기'), rows: [
      !app && { key: 'plg-ai', name: tt('AI로 만들기'), desc: tt('원하는 블록 · 보기 · 페이지를 AI 채팅에 설명하면 만들어 줍니다. 설치하기 전에 권한과 코드를 보여 줍니다.'), kw: 'ai custom block build',
        ctl: stBtn(tt('AI에게 설명하기'), () => plgAiStart()) },
      { key: 'plg-docs', name: tt('플러그인 만들기'), desc: tt('플러그인 API와 예제는 안내 문서에 있습니다. 코딩 에이전트에게 안내 문서를 주고 만들게 할 수도 있습니다.'),
        kw: 'develop api sdk', ctl: stLink(tt('안내 문서'), PLG_DOCS) },
    ].filter(Boolean) },
  ].filter(Boolean)
}
/** 돌고 있는 플러그인이 단 것: 명령 2 · 블록 1 … */
function plgProvides(host) {
  if (!host || !host.ready) return ''
  const kinds = Object.values(host.blocks)
  const n = [[host.cmds.length, tt('명령')], [kinds.filter((d) => !d.page).length, tt('블록')], [kinds.filter((d) => d.page).length, tt('페이지 종류')],
    [Object.keys(host.views).length, tt('데이터베이스 보기')], [host.panels.length, tt('패널')], [host.status.length, tt('상태 표시줄 항목')], [host.formulas.length, tt('수식 함수')], [host.tools.length, tt('AI 도구')]]
  return n.filter(([k]) => k).map(([k, what]) => what + ' ' + k).join(' · ')
}
function stPluginRow(rec, repaint, canChange) {
  const m = rec.manifest, state = plgState(rec), perms = m.permissions || [], host = PLR.hosts.get(rec.id)
  const err = rec.broken || (state === 'stopped' && PLR.errors.get(rec.id)) || PLR.cssBad.get(rec.id), gives = plgProvides(host)
  const desc = h('div', { class: 'plg-row-desc' },
    h('div', { class: 'plg-row-meta' }, h('span', { class: 'plg-state', dataset: { state } }, PLG_STATE_LABEL()[state]),
      m.author && h('span', null, m.url ? h('a', { href: m.url, target: '_blank', rel: 'noopener noreferrer' }, m.author) : m.author),
      h('span', { class: 'plg-sha', title: 'sha256 ' + rec.sha }, 'sha256 ' + rec.sha.slice(0, 12))),
    m.description && h('div', null, m.description),
    gives && h('div', { class: 'plg-gives' }, gives),
    err && h('div', { class: 'plg-err' }, err),
    perms.length > 0 && h('div', { class: 'plg-chips' }, perms.map((p) => h('span', { class: 'plg-chip', title: plgPermText(p) }, p))))
  const ctl = [
    state === 'untrusted' && stBtn(tt('검토 후 허용…'), async () => { await plgAllow(rec); repaint() }, { primary: true }),
    state === 'stopped' && stBtn(tt('다시 시작'), () => { PLR.errors.delete(rec.id); plgSync(); renderAll(); repaint() }),
    host && host.settings.length > 0 && stBtn(tt('설정…'), async () => { await plgOpenSettings(rec); repaint() }),
    !rec.broken && stSwitch(!rec.off, (on) => { plgSetOff(rec, !on); repaint() }, { label: tt('{name} 켜기', { name: m.name }), disabled: !canChange }),
    stBtn(tt('제거'), async () => { await plgRemove(rec); repaint() }, { disabled: !canChange }),
  ].filter(Boolean)
  return { key: 'plg-' + rec.id, name: rec.broken ? m.name : m.name + ' ' + m.version, desc, kw: [m.id, m.author, m.description, ...perms, 'plugin'].filter(Boolean).join(' '), ctl }
}
