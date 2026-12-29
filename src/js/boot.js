// ---- 부팅 --------------------------------------------------------------------
async function resumeConnection(wantEdit, drafted = false) {
  if (cloudLink()) {
    // 클라우드에 이어 둔 파일. 이으면 화면이 클라우드 내용으로 바뀌므로 띠에서 먼저 묻는다(자동 연결을 허락했으면
    // 묻지 않고 잇되, 진행 상황과 [중단]을 띠에 보인다). 이 브라우저에 올리지 못한 임시본이 남아 있으면
    // 임시본 띠에서 복구하거나 버린 뒤에 묻는다(cloudAfterDraft).
    if (!drafted) cloudStartup(wantEdit)
    return
  }
  // http(s)로 연 페이지를 내준 서버가 WebDAV 쓰기를 받으면 서버의 이 파일에 묻지 않고 잇는다(sync-dav.js): 화면이 곧 방금 받은
  // 그 파일이라 바뀌는 것이 없다. 보기 모드에서도 다른 곳의 저장이 몇 초 안에 반영된다. 연결을 끊어 두었으면 잇지 않는다.
  if (davEligible() && (await davDetect(false))) {
    if (!davOff() && (await davConnect(false))) { if (wantEdit) setMode('edit'); return }
    renderStatus() // 잇지 않았다: 상태 표시가 "서버에 연결 안 됨"을 보이게
  }
  // 권한이 이미 "항상 허용"이면 묻지 않고 다시 연결된다 → 보기 모드에서도 파일 변경이 실시간으로 반영된다.
  const re = await rememberedHandle()
  const ok = !!re && (await adopt(re, false, false, true))
  if (wantEdit) {
    if (ok || !hasFsa) setMode('edit')
    else toast(tt('편집을 이어가려면 ✏️ 편집을 누르세요'), 4000)
  }
}
function boot(mobile, opened = null) {
  // 암호로 잠근 문서(doc-crypt.js): 잠금 화면에서 암호를 받아 푼 뒤 그 문서로 다시 부른다
  if (!mobile && !opened && encBootGate((d) => boot(mobile, d))) return
  let doc = opened
  const broken = !mobile?.doc && !opened && !!BOOT_BLOCK && !(doc = bootDoc())
  S.doc = mobile?.doc || doc || starterDoc(broken ? uuid() : 'new-' + cyrb53(location.origin + location.pathname).toString(36))
  cloudHome = S.doc.docId // 이 HTML 파일이 이어 붙을 클라우드 파일을 찾는 열쇠
  mirrorBootMark() // 앱을 닫아 둔 동안 다른 프로그램이 이 파일을 고쳤는지(cloud-mirror.js)
  const p2pCode = mobile ? '' : (location.hash.match(/^#p2p=([0-9A-Za-z-]{12,20})$/) || [])[1] || '' // 기기 간 동기화 링크(sync-p2p.js)
  plgBoot(mobile) // 이 파일의(앱은 연 문서의) 플러그인 블록(plugins-core.js) — 실행은 화면을 만든 뒤
  S.expanded = new Set(lsGet(expandKey(), [S.doc.home]))
  applyTheme()
  buildShell()
  bindEvents()
  moInit() // 움직임: 사본으로 사라지기, 누른 것 앞뒤 리스너
  viewInit() // keep input dropdowns inside the visual viewport when the keyboard opens
  popInit() // 펼친 팝업의 여는 단추를 다시 누르면 닫기만
  selInit() // 고르기 칸을 앱 메뉴로 펼치기
  dtInit() // 날짜·시간 칸을 앱 달력·시간 목록으로 펼치기
  const hashPage = mobile ? null : pageFromHash()
  if (!mobile && !hashPage && location.hash.startsWith('#p/')) DRAFT.page = decodeURIComponent(location.hash.slice(3)) // 임시본에만 있는 페이지(browser-draft.js)
  S.pageId = (mobile ? pageById(mobile.page)?.id : hashPage) || S.doc.home
  expandAncestors(S.pageId)
  setHash(S.pageId, true)
  plgSync() // 허용한 플러그인을 격리된 틀로 띄운다(plugins-runtime.js)
  renderAll()
  flushBlockJump()
  changeHooks.push(onDocChanged)
  initInputExtras()
  if (mobile) { // Android 앱(mobile/viewer.js): 저장 · 연결은 앱이 맡는다. 업데이트는 새 앱 설치라 문서를 쓰지 않는다(app-update.js "Android 앱")
    plgNoticeUntrusted()
    updInit()
    return
  }
  if (broken) {
    showBanner('broken', [h('span', null, svgIcon('triangle-alert')), h('span', { class: 'grow' },
      tt('이 파일의 문서 블록(#{id})을 읽을 수 없어 시작 문서를 보여 줍니다. 텍스트 편집기로 JSON을 확인하세요. 이 상태에서는 파일에 연결해도 덮어쓰지 않습니다.', { id: DOC_BLOCK_ID }))])
    return
  }
  const drafted = checkDraft(), wantEdit = lsGet(modeKey(), null) === 'edit'
  if (drafted instanceof Promise) void drafted.then((d) => resumeConnection(wantEdit, d)) // 큰 임시본은 IndexedDB에서 읽는다
  else void resumeConnection(wantEdit, drafted)
  updInit() // 새 버전 확인과 배지(문서를 읽지 못한 상태에서는 하지 않는다: 업데이트가 시작 문서를 써 넣으면 안 된다)
  plgNoticeUntrusted() // 이 브라우저가 아직 허용하지 않은 플러그인이 든 파일이면 알린다(plugins-core.js)
  void plgOpenFromLink() // 주소의 ?plugin=<주소>(plugins-core.js)
  void p2pBoot(p2pCode, drafted) // 기기 간 동기화: 기억한 방에 다시 잇기 · #p2p=코드 링크(sync-p2p.js)
}

