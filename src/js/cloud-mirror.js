// ===================================================================
// 클라우드(또는 주소로 이은 WebDAV)에 연결된 동안 이 HTML 파일에도 함께 저장(고를 수 있다)
// ===================================================================
// 아래에서 "클라우드"라고 한 것은 주소로 이은 WebDAV 서버(sync-dav.js의 davConnectAddress)도 같다(mirrorRemote).
//   설정(mirror · ahead)은 클라우드면 이어 둔 클라우드 파일(cloud-link), WebDAV면 이은 주소의 기록(dav-link)에 남긴다(mirrorLink).
// 저장 대상(F.handle)은 그대로 클라우드다: 충돌 판단 · 다른 기기의 변경 반영 · 저장 안 된 변경(dirty)은 클라우드를 기준으로 한다.
// 이 설정을 켜면 같은 내용을 지금 연 이 HTML 파일에도 쓴다. 클라우드에 올리지 못하는 동안(오프라인)에도 이 파일에는 쓴다.
// · 켜기: 클라우드 연결 대화상자의 체크, 또는 연결 메뉴(상태 표시)의 "이 HTML 파일에도 저장" 스위치. 이 파일을 한 번 골라 쓰기 권한을 준다.
//   File System Access API가 있어야 하므로 file:// 로 연 데스크톱 Chrome · Edge에서만 보인다(mirrorAvailable).
//   켠 것은 이어 둔 클라우드 파일(cloud-link)에 mirror로 남아, 다시 이을 때도 켠다(mirrorResume).
// · 핸들은 IndexedDB에 "부팅 때 문서의 docId + 파일 이름"으로 기억한다. sync-connect.js가 이 파일에 직접 연결할 때 쓰는 자리와 같다.
//   다시 열 때 권한이 남아 있으면 묻지 않는다. 아니면 알림의 [허용…]을 누를 때 묻는다(브라우저는 클릭 안에서만 권한을 묻게 한다).
// · 쓰기: 변경을 LOCAL_PACE로 모아 쓴다. 문서 블록(큰 문서는 자산 블록까지)만 바꾸고 이 파일의 앱 코드(셸)는 바이트 그대로 둔다.
// · 감시: 1초마다 이 파일의 스탬프를 확인한다(mirrorPoll). 다른 프로그램(편집기, AI 에이전트)이 문서를 고쳤으면(마지막으로 쓴 문서도, 클라우드의 문서도 아니다)
//   화면에 이 파일에 쓰지 않은 변경이 없을 때는 바로 불러오고, 그 내용을 클라우드에도 올린다(mirrorLoad — 실행 취소로 돌아갈 수 있다).
//   양쪽 다 바뀌었으면 덮어쓰지 않고 멈춘 채 어느 쪽을 남길지 띠에서 묻는다. 문서 블록이 깨져 있으면(누가 고치는 중) 바로잡힐 때까지 기다린다(mirrorHold).
// · 앱을 닫아 둔 동안 고친 것: 이 파일에 마지막으로 쓴 문서의 지문을 이어 둔 클라우드 파일에 fp로 남긴다. 열 때 이 파일의 문서가 그 지문과 다르면
//   다른 프로그램이 고친 것이다(mirrorFileEdited). 다시 이을 때 클라우드 내용으로 말없이 바꾸지 않는다: 클라우드가 그대로면 고친 내용을 올리고, 아니면 묻는다(adopt).
// · 이 파일이 클라우드보다 앞설 수 있다(오프라인이라 이 파일에만 썼다). 그때는 이어 둔 클라우드 파일에 ahead를 남긴다.
//   다시 열어 이을 때 클라우드 내용으로 말없이 바꾸지 않고, 저장 안 된 변경이 있을 때처럼 묻는다(sync-connect.js의 adopt).
// · 부팅 때 문서와 다른 문서(다른 기기에서 올린 클라우드 파일)를 이 파일에 쓰면, 다음에 열 때 이 파일의 docId가 바뀐다.
//   그래서 이어 둔 클라우드 파일과 핸들을 그 docId로도 남긴다(mirrorCarry). 그래야 다시 열어도 같은 클라우드 파일에 잇는다.
const MIRROR = {
  handle: null, // 지금 함께 쓰는 이 HTML 파일의 핸들
  known: null, // 이번에 쓴 적 있는 핸들(멈추거나 끊어도 남는다: 다시 켤 때 고르지 않게)
  shell: null, stamp: null, body: null, assets: null, // 이 파일의 셸 · 스탬프 · 마지막으로 쓴(읽은) 문서 블록과 자산 블록
  rev: -1, doc: null, // 이 파일에 마지막으로 쓴 화면의 상태(S.rev · S.doc)
  timer: 0, first: 0, chain: Promise.resolve(), queued: false, writing: false,
  error: null, stop: '', // stop: 켜 두었는데 쓰지 못하는 이유 — 'need' 권한 · 파일이 필요 · 'error' 쓰기 실패(둘 다 핸들을 놓는다)
  // · 'changed' 이 파일과 화면이 다 바뀜 · 'invalid' 이 파일의 문서를 읽을 수 없음 · 'locked' 이 파일이 모르는 암호로 잠김(셋 다 핸들을 쥔 채 감시를 이어 간다 — mirrorHold)
  poll: 0, polling: false, seen: null, heldDoc: null, // 감시 · 멈춘 까닭이 된 파일의 스탬프와 그때 화면의 문서
  carried: '', // 부팅 때와 다른 docId로 이어 둔 클라우드 파일(또는 WebDAV 주소의 기록)을 남긴 localStorage 열쇠
}
const MIRROR_PREF = 'offidia:cloud-mirror' // 연결 대화상자의 체크를 마지막으로 고른 값
let cloudMirrorAsk = null // 연결 대화상자에서 고른 값(이번 연결): true 켜기 · false 끄기 · null 묻지 않았다(이어 둔 파일의 설정대로)

/** 이 HTML 파일에 쓸 수 있는 환경인가: file:// 로 연 데스크톱 브라우저(File System Access API) · 새 문서가 아니다(그 문서의 파일은 이 파일이 아니다) */
const mirrorAvailable = () => hasFsa && location.protocol === 'file:' && !!FILE_NAME && !window.offidiaMobile && !S.detached
/** 함께 저장할 수 있는 저장 대상: 클라우드, 또는 주소로 이은 WebDAV(이 페이지를 내준 서버의 파일은 이 파일 그 자체라 뺀다) */
const mirrorRemote = (hd = F.handle) => !!hd && (!!hd.cloud || (!!hd.dav && !!hd.davTarget))
/** 함께 저장 설정을 남기는 자리: 클라우드는 이어 둔 클라우드 파일(cloud-link), WebDAV는 이은 주소의 기록(dav-link — sync-dav.js) */
const mirrorLinkPrefix = (hd = F.handle) => (hd && hd.dav ? 'offidia:dav-link:' : 'offidia:cloud-link:')
const mirrorLinkKey = (docId = cloudHome || S.doc.docId, hd = F.handle) => mirrorLinkPrefix(hd) + docId
const mirrorLink = (hd = F.handle) => (hd && hd.dav ? davLink(hd) : cloudLink())
/** 지금 저장 대상이 이 HTML 파일 자신이다(클라우드 · 서버가 아니라 파일에 직접 이었다) */
const mirrorOwnFile = (hd = F.handle) => !!hd && !hd.cloud && !hd.dav && F.own && hd.name === FILE_NAME
/** 이어 둔 클라우드 파일(WebDAV 주소)에 "이 HTML 파일에도 저장"이 켜져 있다 */
const mirrorLinked = (link = mirrorLink()) => !!(link && link.mirror) && mirrorAvailable()
/** 화면에 이 파일에 아직 쓰지 않은 변경이 있다 */
const mirrorPending = () => MIRROR.rev !== S.rev || MIRROR.doc !== S.doc
const mirrorKey = (docId) => docId + '\u001f' + FILE_NAME // sync-connect.js의 handleKey와 같은 모양

/** 이어 둔 클라우드 파일의 표시(mirror · ahead)를 켜고 끄고, 지문(fp)을 적는다. 부팅 때와 다른 문서를 이 파일에 쓰고 있으면 그 docId의 자리도 고친다 */
function mirrorLinkSet(patch) {
  const l = mirrorLink()
  if (!l) return
  const n = { ...l }
  for (const [k, v] of Object.entries(patch)) { if (v) n[k] = v; else delete n[k] }
  if (JSON.stringify(n) === JSON.stringify(l)) return
  linkWrite(mirrorLinkKey(), n)
  if (MIRROR.carried && MIRROR.carried.startsWith(mirrorLinkPrefix())) linkWrite(MIRROR.carried, n)
}
// ---- 이 파일의 지문(fp): 앱을 닫아 둔 동안 다른 프로그램이 고쳤는지 가린다 ----
const mirrorHash = (body) => cyrb53(normBlock(body)).toString(36)
const mirrorBoot = {} // 부팅 때 이 파일이 지문과 달랐던 기록(cloud-link · dav-link의 앞머리 → { fp 그때의 지문, borrowed 이 파일의 기록이 아니었다 })
/** 부팅: 이 파일의 문서가 마지막으로 쓴 것과 다른지 본다. 지금 해 두어야 한다: 나중에는 같은 파일을 연 다른 창이 fp를 바꿀 수 있다 */
function mirrorBootMark() {
  const own = mirrorHash(encBootPlain ?? BOOT_BLOCK)
  for (const pre of ['offidia:cloud-link:', 'offidia:dav-link:']) {
    const k = pre + cloudHome, l = linkRead(k)
    if (isObj(l) && Array.isArray(l.fp) && !l.fp.includes(own)) mirrorBoot[pre] = { fp: JSON.stringify(l.fp), borrowed: linkBorrowed(k) }
  }
}
/** 부팅 때 달랐던 것을 아직 맞추지 않았다. 이 파일의 기록이 없는 동안에는 같은 docId의 다른 파일이 마지막 기록의 fp를 바꿔도 이 파일과는 상관없다 */
const mirrorBootOpen = (pre, l) => !!mirrorBoot[pre] && (linkBorrowed(pre + cloudHome) || mirrorBoot[pre].fp === JSON.stringify(l.fp))
/** 앱을 닫아 둔 동안 다른 프로그램이 이 파일을 고쳤고 아직 클라우드와 맞추지 않았다(아직 잇기 전 — 임시본을 물을 때, browser-draft.js) */
const mirrorBootEdited = () => mirrorAvailable() && Object.keys(mirrorBoot).some((pre) => { const l = linkRead(pre + cloudHome); return !!(l && l.mirror) && mirrorBootOpen(pre, l) })
/** adopt: 앱을 닫아 둔 동안 다른 프로그램이 이 파일을 고쳤고 아직 맞추지 않았다. 그동안 fp가 바뀌었으면(이 창 · 다른 창이 맞췄다) 아니다 */
function mirrorFileEdited(hd) {
  if (!mirrorRemote(hd) || !mirrorAvailable()) return false
  const l = mirrorLink(hd)
  return !!(l && l.mirror && l.fp && (!hd.cloud || (l.p === hd.cloud && l.id === hd.ref.id)) && mirrorBootOpen(mirrorLinkPrefix(hd), l))
}
/** 이 문서 블록이 이 파일에 마지막으로 쓴 것과 같은가(클라우드가 그 뒤로 바뀌지 않았는지) */
const mirrorKnows = (hd, body) => !!mirrorLink(hd)?.fp?.includes(mirrorHash(body))
/** 지문이 다른 HTML 파일의 기록에서 온 것이었다(사본 · 이름을 바꾼 파일): 이 파일이 새 내용인지 옛 사본인지 알 수 없으니 묻지 않고 올리지는 않는다 */
const mirrorBootBorrowed = (hd) => !!mirrorBoot[mirrorLinkPrefix(hd)]?.borrowed
/** adopt가 고친 이 파일과 클라우드를 맞췄다: 지금 이 파일의 문서를 아는 것으로 적는다. up: 이 파일의 내용을 올리기로 했다(올릴 때까지 앞서 있다) */
function mirrorFileSettled(up) { mirrorLinkSet({ fp: [mirrorHash(encBootPlain ?? BOOT_BLOCK)], ...(up ? { ahead: true } : null) }) }

/** 이 파일이 클라우드보다 앞서 있나(ahead)를 고친다: 이 파일에 쓴 마지막 상태가 클라우드에 저장된 것보다 새로우면 앞서 있다 */
function mirrorAheadCheck() {
  const l = mirrorLink()
  if (l && !!l.ahead !== MIRROR.rev > S.savedRev) mirrorLinkSet({ ahead: MIRROR.rev > S.savedRev })
}
/** 클라우드에 저장했다(sync-file.js의 writeNow): 이 파일이 앞서 있던 것을 걷는다 */
function mirrorCloudSaved() { if (mirrorLink()?.ahead) mirrorAheadCheck() }
/** adopt: 클라우드에 (다시) 이을 때 이 파일이 클라우드보다 앞서 있으면 저장 안 된 변경처럼 다룬다(클라우드 내용으로 말없이 바꾸지 않게) */
function cloudLocalAhead(hd) {
  if (!mirrorRemote(hd) || !mirrorAvailable()) return false
  const l = mirrorLink(hd)
  return !!(l && l.ahead && (!hd.cloud || (l.p === hd.cloud && l.id === hd.ref.id)))
}

async function mirrorPersist(hd, docId) { if (isRealHandle(hd)) { try { await idb('put', mirrorKey(docId), hd) } catch { /* 다음에 다시 고르면 된다 */ } } }
async function mirrorRecall() {
  if (!FILE_NAME) return null
  try { const x = await idb('get', mirrorKey(cloudHome)); return isRealHandle(x) && x.name === FILE_NAME ? x : null } catch { return null }
}
async function mirrorCanWrite(hd) { try { return (await hd.queryPermission({ mode: 'readwrite' })) === 'granted' } catch { return false } }
/** 부팅 때와 다른 문서를 이 파일에 썼다: 다음에 열 때의 docId로도 이어 둔 클라우드 파일과 핸들을 남긴다 */
function mirrorCarry(doc) {
  if (doc.docId === cloudHome) return
  const l = mirrorLink()
  if (!l) return
  const k = mirrorLinkKey(doc.docId)
  if (JSON.stringify(linkRead(k)) !== JSON.stringify(l)) linkWrite(k, l)
  if (MIRROR.carried !== k) {
    if (MIRROR.carried) linkWrite(MIRROR.carried, null) // 그사이 또 다른 문서를 불러왔다: 앞서 남긴 자리는 걷는다
    MIRROR.carried = k
    void mirrorPersist(MIRROR.handle, doc.docId)
  }
}
/** 클라우드 연결을 잊는다(cloudForget): 다른 docId로 남겨 둔 자리도 걷는다 */
function mirrorForgetCarried() { if (MIRROR.carried) { linkWrite(MIRROR.carried, null); MIRROR.carried = '' } }

// ---- 켜기 · 다시 켜기 · 끄기 ----------------------------------------------------------
/**
 * hd를 함께 저장할 이 HTML 파일로 삼고 지금 화면을 쓴다.
 * how: 'auto' 기억한 핸들(이 파일이 아닌 듯하면 'other'를 돌려준다 — 부르는 쪽이 고르게 한다) · 'picked' 사용자가 고른 파일(다른 내용이면 덮어쓸지 묻는다)
 *      같은 문서인데 내용이 다르면(다른 프로그램이 고쳤다) 어느 쪽을 남길지 묻는다
 * 돌려주는 값: 'ok' 켜짐 · 'other' · false 취소 · 실패
 */
async function mirrorStart(hd, interactive, how = 'auto') {
  if (!(await ensureWrite(hd, interactive))) { if (interactive) toast(tt('쓰기 권한이 없어 이 HTML 파일에는 저장하지 않습니다'), 5000); return false }
  let file, r
  try { file = await hd.getFile(); r = await readDocFile(file, { adopt: true }) } catch (e) { // 잠긴 파일은 풀어서(doc-crypt.js)
    if (interactive) toast(tt('파일을 읽을 수 없습니다: {error}', { error: cloudErrMsg(e) }), 5000)
    return false
  }
  if (!mirrorRemote()) return false // 기다리는 동안 클라우드 연결이 끊겼다
  if (r.body === null) {
    if (interactive) await modal({ title: tt('offidia 문서가 아닙니다'), body: tt('{name}에는 문서 블록(#{id})이 없습니다. 지금 열려 있는 이 HTML 파일을 선택하세요.', { name: hd.name, id: DOC_BLOCK_ID }) })
    return false
  }
  if (r.needPass) { // 모르는 암호로 잠긴 파일을 덮어쓰지 않는다
    if (interactive) await modal({ title: tt('잠긴 문서'), body: tt('{name}은(는) 암호로 잠겨 있어 연결하지 않았습니다. 다시 연결하면서 암호를 넣으세요.', { name: hd.name }) })
    return false
  }
  // 이 파일인가: 연 때(또는 마지막으로 쓴) 문서 블록이거나, 이미 클라우드와 같은 내용이다
  const same = (b) => b != null && normBlock(r.body) === normBlock(b)
  let load = null // 이 파일의 내용을 남기기로 했다
  if (!(isOwnBlock(r.body) || same(MIRROR.body) || same(F.lastBody))) {
    if (how === 'auto' && hd !== MIRROR.known) return 'other'
    if (!interactive) return false
    const disk = r.body ? parseDocText(r.body, r.assets) : null
    if (disk && disk.docId === S.doc.docId && !docSame(disk, S.doc)) { // 같은 문서인데 그사이 다른 프로그램이 고쳤다: 어느 쪽을 남길지 고른다
      const pick = await askSync(hd, file, disk, { sameDoc: true, mine: true, changed: true })
      if (!pick || !mirrorRemote()) return false
      if (pick === 'load') load = disk
    } else if (!disk || disk.docId !== S.doc.docId) {
      const go = await modal({ title: tt('다른 내용이 든 파일입니다'),
        body: tt('{name}에는 지금 연 이 HTML 파일과 다른 문서가 들어 있습니다. 함께 저장하면 그 파일의 내용이 지금 화면으로 바뀌고, 되돌릴 수 없습니다.', { name: hd.name }),
        actions: [{ label: tt('취소'), value: false }, { label: tt('덮어쓰고 함께 저장'), value: true, danger: true }] })
      if (!go || !mirrorRemote()) return false
    }
  }
  clearTimeout(MIRROR.timer)
  Object.assign(MIRROR, { handle: hd, known: hd, shell: r.shell, stamp: stampOf(file), body: r.body, assets: r.assets, plugins: pluginKey(r.plugins), rev: -1, doc: null, first: 0, error: null, stop: '', seen: null, heldDoc: null })
  void mirrorPersist(hd, cloudHome)
  mirrorLinkSet({ mirror: true })
  if (load) mirrorLoad(load, r, file)
  clearInterval(MIRROR.poll)
  MIRROR.poll = setInterval(mirrorPoll, LOCAL_PACE.poll)
  renderStatus()
  await mirrorFlush() // 지금 화면을 바로 쓴다(이미 같으면 쓰지 않는다)
  return MIRROR.handle === hd ? 'ok' : false
}
/** 이 파일을 고르는 선택 창. 처음(기억한 핸들이 없을 때)에는 연결 안내처럼 이 파일의 경로를 클립보드에 넣는다 */
async function mirrorPick(startIn) {
  if (!startIn && IS_WINDOWS_PATH && (await copyQuiet(FILE_PATH))) toast(tt('이 파일의 경로를 복사했습니다. 선택 창의 파일 이름 칸에 Ctrl+V를 누르고 Enter를 누르세요.'), 8000)
  const opts = { id: PICKER_ID, multiple: false, types: [{ description: tt('offidia 문서 (HTML)'), accept: { 'text/html': ['.html', '.htm'] } }] }
  if (startIn) opts.startIn = startIn
  try { return (await window.showOpenFilePicker(opts))[0] || null } catch (e) {
    if (e.name === 'AbortError') return null
    if (startIn) { // 기억해 둔 파일이 옮겨졌거나 지워졌으면 시작 위치 없이 한 번 더
      try { return (await window.showOpenFilePicker({ ...opts, startIn: undefined }))[0] || null } catch (e2) { if (e2.name !== 'AbortError') toast(tt('파일을 열 수 없습니다: {error}', { error: e2.message })); return null }
    }
    toast(tt('파일을 열 수 없습니다: {error}', { error: e.message }))
    return null
  }
}
/** 켜기(사용자가 골랐다): 기억한 이 파일부터, 안 되면 이 파일을 고르게 한다. 켜졌으면 true */
async function mirrorEnable() {
  if (!mirrorRemote() || !mirrorAvailable()) return false
  if (MIRROR.handle) return true
  const known = MIRROR.known || (await mirrorRecall())
  if (known) {
    const r = await mirrorStart(known, true)
    if (r === 'ok') return true
    if (r !== 'other') return false
  }
  // 무엇을 고르는지 알리고, 단추를 누를 때(사용자 제스처 안에서) 선택 창을 연다: 연결하고 올리는 동안 제스처가 끝났을 수 있다
  const hd = await modal({ title: tt('이 HTML 파일에도 저장'),
    body: h('p', { class: 'sc-lead', html: byKind(F.handle, tt('지금 연 <b>{name}</b>을(를) 고르면 클라우드에 저장할 때 이 파일에도 함께 저장합니다.', { name: escapeHtml(FILE_NAME) }),
      tt('지금 연 <b>{name}</b>을(를) 고르면 서버에 저장할 때 이 파일에도 함께 저장합니다.', { name: escapeHtml(FILE_NAME) })) }),
    actions: [{ label: tt('취소'), value: null }, { label: tt('파일 선택…'), primary: true, run: () => mirrorPick(known) }] })
  if (!hd) return false
  return (await mirrorStart(hd, true, 'picked')) === 'ok'
}
/** 클라우드에 (다시) 이은 뒤: 이어 둔 파일에 켜 두었으면 다시 켠다. 권한이 남아 있으면 묻지 않는다.
 *  사용자가 고른 연결(interactive)이면 바로 묻고, 저절로 이은 것이면 알림의 [허용…]을 누를 때 묻는다 */
async function mirrorResume(interactive) {
  if (MIRROR.handle || !mirrorRemote() || !mirrorLinked()) return
  const known = MIRROR.known || (await mirrorRecall())
  if (known && (await mirrorCanWrite(known)) && (await mirrorStart(known, false)) === 'ok') return
  if (MIRROR.handle || !mirrorRemote()) return
  if (interactive) { if (!(await mirrorEnable()) && !MIRROR.handle) { MIRROR.stop = 'need'; renderStatus() } return }
  MIRROR.stop = 'need'
  renderStatus()
  toastAction(tt('이 HTML 파일에도 함께 저장하려면 쓰기 권한을 허용하세요'), tt('허용…'), () => void mirrorEnable(), 12000)
}
/** 쓰지 못해 멈춘다(켜 둔 것은 남는다): 알리고, 다시 시작할 길을 준다 */
function mirrorHalt() {
  mirrorRelease()
  MIRROR.stop = 'error'
  renderStatus()
  toastAction(tt('이 HTML 파일에 저장하지 못해 함께 저장을 멈췄습니다: {error}', { error: cloudErrMsg(MIRROR.error) }), tt('다시 시도'), () => void mirrorEnable(), 10000)
}
/** 연결 메뉴의 "다시 저장 시작"(멈춘 동안): 이 파일과 화면을 나란히 보이고 고르게 한다. 이 파일을 읽을 수 없으면 띠를 다시 띄운다 */
async function mirrorAsk() {
  const hd = MIRROR.handle
  let file, r
  try { file = await hd.getFile(); r = await readDocFile(file, { adopt: true }) } catch (e) { toast(tt('파일을 읽지 못했습니다: {error}', { error: cloudErrMsg(e) }), 5000); return }
  const disk = r.body ? parseDocText(r.body, r.assets) : null
  if (!disk) { mirrorBar(); return }
  const pick = await askSync(hd, file, disk, { sameDoc: disk.docId === S.doc.docId, mine: true, changed: true })
  if (pick) await mirrorResolve(pick === 'load' ? 'disk' : 'mine')
}
/** 핸들을 놓고 감시 · 쓰기를 그친다 */
function mirrorRelease() {
  clearTimeout(MIRROR.timer); clearInterval(MIRROR.poll)
  if (bannerKind() === 'mirror') hideBanner()
  Object.assign(MIRROR, { handle: null, stop: '', first: 0, seen: null, heldDoc: null })
}
/** 끄기(연결 메뉴): 이 파일에는 더 쓰지 않는다. 이 파일이 클라우드보다 앞서 있다는 표시(ahead)는 클라우드에 저장할 때 걷힌다 */
function mirrorDisable() {
  mirrorRelease()
  MIRROR.error = null
  mirrorLinkSet({ mirror: false, fp: null })
  renderStatus()
  toast(byKind(F.handle || {}, tt('이제 이 HTML 파일에는 저장하지 않습니다. 편집 내용은 클라우드에만 저장됩니다.'), tt('이제 이 HTML 파일에는 저장하지 않습니다. 편집 내용은 서버에만 저장됩니다.')), 4000)
}
/** 클라우드 연결이 끊겼다(disconnect): 이 파일에도 쓰지 않는다. 켜 둔 것은 이어 둔 파일에 남아, 다시 이으면 켠다 */
function mirrorStop() {
  mirrorRelease()
  MIRROR.error = null
}

// ---- 다른 프로그램이 이 파일을 고쳤을 때 --------------------------------------------------
/** 감시: 이 파일의 스탬프가 우리가 아는 것과 다르면 읽어서 맞춘다. 쓰기와 같은 줄(MIRROR.chain)에 세워 우리 쓰기를 외부 수정으로 착각하지 않는다 */
function mirrorPoll() {
  if (!MIRROR.handle || MIRROR.polling || MIRROR.queued || MIRROR.writing || document.hidden) return
  MIRROR.polling = true
  MIRROR.chain = MIRROR.chain.then(async () => {
    const hd = MIRROR.handle
    if (!hd) return
    const file = await hd.getFile(), held = MIRROR.stop
    if (MIRROR.handle !== hd) return
    // 멈춘 동안에는 파일이 또 바뀌었거나 화면이 다른 문서로 바뀌었을 때(클라우드에서 불러왔다)만 다시 견준다
    if (sameStamp(held ? MIRROR.seen : MIRROR.stamp, file) && (!held || MIRROR.heldDoc === S.doc)) { if (held) mirrorBar(); return }
    if ((await mirrorChanged(hd, file)) && mirrorPending()) mirrorSchedule()
    renderStatus()
  }).catch(() => { /* 파일이 잠깐 잡혀 있거나 옮겨졌다: 다음 차례에 · 쓰기가 알린다 */ }).then(() => { MIRROR.polling = false })
}
/** 읽은 파일(r)을 이 파일의 지금 상태로 삼는다: 다음 쓰기는 이 셸에 문서를 넣는다 */
function mirrorBase(r, file) {
  Object.assign(MIRROR, { shell: r.shell, body: r.body, assets: r.assets, plugins: pluginKey(r.plugins), stamp: stampOf(file), stop: '', seen: null, heldDoc: null })
  if (bannerKind() === 'mirror') hideBanner()
}
/** 스탬프가 달라진 이 파일을 읽어 맞춘다. 이어서 써도 되면 true, 멈췄으면(물어야 한다 · 읽을 수 없다) false. ask: 암호를 다시 묻는다(띠의 [암호 넣기]) */
async function mirrorChanged(hd, file, ask = false) {
  // 암호를 넣지 않아 멈춘 동안 화면만 바뀌었으면 다시 묻지 않는다(그사이 다른 곳에서 푼 키가 있으면 풀린다)
  const r = await readDocFile(file, { adopt: true, ask: ask || MIRROR.stop !== 'locked' || !sameStamp(MIRROR.seen, file) })
  if (MIRROR.handle !== hd) return false
  if (r.needPass) { mirrorHold('locked', file); return false }
  const pending = mirrorPending(), same = (b) => b != null && r.body != null && normBlock(r.body) === normBlock(b)
  // 이 문서는 잠갔는데 이 파일은 평문이다(doc-crypt.js): 같은 내용이어도 잠가서 다시 쓴다
  const reseal = () => { if (encOn() && !r.enc) Object.assign(MIRROR, { body: '', rev: -1 }); return encOn() && !r.enc }
  // 문서는 그대로다: 앱 코드(업데이트 적용)나 플러그인만 바뀌었다. 새 셸을 받아 잇는다
  if (same(MIRROR.body) && sameAssets(r.assets, MIRROR.assets)) {
    const code = r.shell !== MIRROR.shell, was = MIRROR.plugins
    mirrorBase(r, file)
    reseal()
    mirrorPlugins(r.plugins, was)
    if (code && !UPD.busy) toast(tt('파일의 앱 코드가 바뀌었습니다. 새로고침하면 새 코드가 적용됩니다.'), 5000)
    return true
  }
  // 클라우드에 있는 그 문서다 · 같은 파일을 연 다른 창이 함께 저장한 것이다(그 변경은 클라우드로 온다)
  if (pending ? same(F.lastBody) : r.body != null && mirrorKnows(F.handle, r.body)) { mirrorBase(r, file); return true }
  const incoming = r.body ? parseDocText(r.body, r.assets) : null
  if (!incoming) { mirrorHold('invalid', file); return false }
  if (docSame(incoming, S.doc)) { // 글자 모양만 다르다(JSON을 다시 정렬했다 …) · 화면이 이미 같은 내용이 됐다
    const was = MIRROR.plugins
    mirrorBase(r, file)
    if (!reseal()) mirrorSettled(r.body)
    mirrorPlugins(r.plugins, was)
    return true
  }
  if (pending || incoming.docId !== S.doc.docId) { mirrorHold('changed', file); return false }
  mirrorLoad(incoming, r, file)
  toast(tt('파일에서 바뀐 내용을 불러왔습니다'))
  return true
}
/** 이 파일이 지금 화면과 같은 내용이다(파일의 글은 body): 쓸 것이 없다고 적는다 */
function mirrorSettled(body) {
  Object.assign(MIRROR, { rev: S.rev, doc: S.doc, error: null, first: 0 })
  ownBody = body
  // 파일의 글과, 같은 내용을 앱이 쓸 때의 글(클라우드에는 이 모양으로 올라간다) 둘 다 아는 것으로
  mirrorLinkSet({ fp: [...new Set([mirrorHash(body), mirrorHash(docOut(MIRROR.shell, S.doc).body)])] })
  mirrorAheadCheck()
  mirrorCarry(S.doc)
}
/** 다른 프로그램이 고친 이 파일의 문서를 화면에 반영하고 클라우드에도 올린다. 고친 파일은 다시 쓰지 않는다(그 프로그램이 이어서 고칠 수 있게) */
function mirrorLoad(incoming, r, file) {
  const was = MIRROR.plugins, at = S.doc.modified || '', done = swapDoc(incoming)
  S.rev++
  // 고친 프로그램이 시각까지 적지는 않는다: 다른 기기 · 기기 간 동기화가 옛 문서로 보지 않게. 더 새 시각이 있으면(다른 기기의 앱이 썼다) 그대로 둔다: 클라우드에 온 같은 내용과 어긋나지 않게
  if (!((S.doc.modified || '') > at)) S.doc.modified = nowIso()
  mirrorBase(r, file)
  mirrorSettled(r.body)
  done()
  mirrorPlugins(r.plugins, was)
  scheduleWrite()
  scheduleDraft()
  p2pDocLoaded()
  renderStatus()
}
/** 이 파일의 플러그인 블록이 바뀌었으면 받아들이고 클라우드에도 올린다. was: 이 파일에 마지막으로 있던 것 — 화면에서 바꾸고 아직 쓰지 않은 것이 있으면 그것이 이긴다 */
function mirrorPlugins(blocks, was) {
  const mine = pluginKey(PLG.list)
  if (pluginKey(blocks) === mine || (was != null && was !== mine)) return
  plgSetList(plgListOf(blocks), true)
  plgNoticeUntrusted()
  toast(tt('파일의 플러그인이 바뀌었습니다'), 4000)
}
/** 이 파일에 쓰지 않고 멈춘다: 감시는 이어 간다. why — 'changed' 어느 쪽을 남길지 묻는다 · 'invalid' 바로잡힐 때까지 기다린다 · 'locked' 암호를 넣을 때까지 기다린다 */
function mirrorHold(why, file) {
  clearTimeout(MIRROR.timer)
  Object.assign(MIRROR, { stop: why, seen: stampOf(file), heldDoc: S.doc, first: 0 })
  if (bannerKind() === 'mirror') hideBanner()
  mirrorBar()
  renderStatus()
}
/** 멈춘 까닭과 고를 것을 보이는 띠. 다른 띠(클라우드 충돌 · 임시본 …)가 떠 있으면 그것이 걷힌 뒤 감시가 다시 부른다 */
function mirrorBar() {
  if (bannerKind()) return
  const both = MIRROR.stop === 'changed', name = FILE_NAME
  if (MIRROR.stop === 'locked') { // 깨진 파일이 아니다. 덮어쓰기는 권하지 않는다(sync-file.js의 showConflict와 같다)
    showBanner('mirror', [h('span', null, svgIcon('lock')),
      h('span', { class: 'grow' }, tt('{name}은(는) 암호로 잠겨 있어 바뀐 내용을 불러오지 못했습니다. 암호를 넣으면 이어서 동기화하며, 그동안 저장은 멈춥니다.', { name })),
      h('button', { class: 'primary', onclick: () => void mirrorUnlock() }, tt('암호 넣기'))])
    return
  }
  showBanner('mirror', [h('span', null, svgIcon('triangle-alert')), h('span', { class: 'grow' }, both
    ? tt('{name}이(가) 다른 곳에서 바뀌었는데, 여기에도 아직 저장되지 않은 변경이 있습니다.', { name })
    : tt('{name}의 문서 블록을 읽을 수 없습니다. 다른 프로그램이 고치는 중이거나 JSON이 깨졌습니다. 파일이 바로잡히면 자동으로 다시 불러오며, 그동안 저장은 멈춥니다.', { name })),
  both && h('button', { onclick: () => void mirrorResolve('disk') }, tt('파일 내용 불러오기')),
  h('button', { class: 'primary', onclick: () => void mirrorResolve('mine') }, tt('내 버전으로 덮어쓰기'))])
}
/** 잠긴 이 파일의 암호를 다시 묻는다: 풀면 외부 수정과 똑같이 처리한다 */
async function mirrorUnlock() {
  const t = MIRROR.chain.then(async () => {
    const hd = MIRROR.handle
    if (!hd || MIRROR.stop !== 'locked') return
    if ((await mirrorChanged(hd, await hd.getFile(), true)) && mirrorPending()) mirrorSchedule()
  })
  MIRROR.chain = t.catch(() => {})
  try { await t } catch (e) { toast(tt('파일을 읽지 못했습니다: {error}', { error: cloudErrMsg(e) }), 5000) }
  renderStatus()
}
/** 멈춘 것을 푼다: 'disk' 이 파일의 내용을 불러온다(클라우드에도 올린다) · 'mine' 지금 화면으로 덮어쓴다 */
async function mirrorResolve(which) {
  const t = MIRROR.chain.then(async () => {
    const hd = MIRROR.handle
    if (!hd || !MIRROR.stop) return
    const file = await hd.getFile(), r = await readDocFile(file, { adopt: true })
    if (MIRROR.handle !== hd) return
    if (r.needPass) { mirrorHold('locked', file); return } // 그사이 잠겼다: 덮어쓰지 않는다
    if (which === 'disk') {
      const incoming = r.body ? parseDocText(r.body, r.assets) : null
      if (!incoming) { toast(tt('파일의 문서를 읽을 수 없습니다')); return }
      mirrorLoad(incoming, r, file)
      toast(tt('파일 내용을 불러왔습니다. Ctrl+Z로 내 버전으로 돌아갈 수 있습니다.'), 4000)
      return
    }
    // 셸이 망가졌으면(문서 블록이 없다) 마지막으로 알던 셸로 파일 전체를 복구한다
    mirrorBase(r.body !== null ? r : { shell: MIRROR.shell, body: '', assets: {}, plugins: [] }, file)
    MIRROR.rev = -1
    toast(tt('이 HTML 파일을 지금 화면으로 덮어쓰고 다시 함께 저장합니다'), 4000)
  })
  MIRROR.chain = t.catch(() => {})
  try { await t } catch (e) { toast(tt('파일을 읽지 못했습니다: {error}', { error: cloudErrMsg(e) }), 5000) }
  renderStatus()
  if (mirrorPending()) await mirrorFlush()
}

// ---- 쓰기 ------------------------------------------------------------------
const mirrorPace = () => (F.size < BIG_PACE.at ? LOCAL_PACE : { ...LOCAL_PACE, write: BIG_PACE.write, max: BIG_PACE.max, again: BIG_PACE.again })
function mirrorSchedule(delay) {
  if (!MIRROR.handle || MIRROR.stop) return
  const p = mirrorPace()
  if (!MIRROR.first) MIRROR.first = Date.now()
  clearTimeout(MIRROR.timer)
  MIRROR.timer = setTimeout(mirrorFlush, Date.now() - MIRROR.first > p.max ? 0 : delay == null ? p.write : delay)
}
function mirrorFlush() {
  clearTimeout(MIRROR.timer)
  if (MIRROR.queued) return MIRROR.chain
  MIRROR.queued = true
  const t = MIRROR.chain.then(() => { MIRROR.queued = false; return mirrorWrite() })
  MIRROR.chain = t.catch(() => {})
  return t
}
async function mirrorWrite() {
  const hd = MIRROR.handle
  if (!hd || MIRROR.stop || !mirrorPending()) { MIRROR.first = 0; return }
  const live = () => MIRROR.handle === hd
  MIRROR.writing = true
  try {
    const file = await hd.getFile()
    if (!live()) return
    if (!sameStamp(MIRROR.stamp, file)) {
      // 마지막으로 쓴 뒤 이 파일이 바뀌었다. 문서가 그대로면 새 셸을 받아 잇고, 다른 프로그램이 문서를 고쳤으면 덮어쓰지 않고 멈춘다
      if (!(await mirrorChanged(hd, file)) || !live() || !mirrorPending()) return
    }
    const rev = S.rev, doc = S.doc, o = docOut(MIRROR.shell, doc), fp = mirrorHash(o.body)
    if (normBlock(o.body) !== normBlock(MIRROR.body) || !sameAssets(o.lastAssets, MIRROR.assets) || o.pluginKey !== MIRROR.plugins) { // 플러그인만 바뀌어도 쓴다
      // 클라우드에 아직 없는 내용을 쓴다: 쓰기 전에 남긴다(쓰는 중에 창이 닫혀도 다음에 열 때 말없이 클라우드 내용으로 바꾸지 않게)
      // 지문은 쓰는 동안 앞의 것과 뒤의 것을 함께 둔다: 어디서 끊겨도 다음에 열 때 다른 프로그램이 고친 것으로 보지 않게
      mirrorLinkSet({ fp: [mirrorHash(MIRROR.body), fp], ...(S.savedRev < rev ? { ahead: true } : null) })
      const data = await docOutData(o)
      if (!live()) return
      const w = await hd.createWritable()
      try { await writeChunked(w, data) } catch (err) { try { await w.abort() } catch { /* 무시 */ } throw err }
      await w.close()
      const after = await hd.getFile()
      if (!live()) return
      MIRROR.stamp = stampOf(after)
    }
    Object.assign(MIRROR, { shell: o.shell, body: o.body, assets: o.lastAssets, plugins: o.pluginKey, rev, doc, error: null })
    ownBody = o.body // 이 페이지 자신의 파일이 지금 담은 문서: 이 파일에 직접 다시 이을 때 알아본다(sync-connect.js의 isOwnBlock)
    mirrorLinkSet({ fp: [fp] })
    mirrorAheadCheck()
    mirrorCarry(doc)
  } catch (err) {
    if (!live()) return
    const first = !MIRROR.error
    MIRROR.error = err
    console.warn('[offidia] 이 HTML 파일에 저장 실패', err && err.message)
    if (err && /^(NotAllowedError|SecurityError|NotFoundError)$/.test(err.name)) mirrorHalt() // 다시 해도 같다: 사용자가 다시 시작한다
    // 그 밖(다른 프로그램이 파일을 잡고 있다 …)은 잠시 뒤 다시 쓴다. 조용히 넘기지 않고 처음 한 번 알린다(상태 표시에도 멈춤으로 보인다)
    else if (first) toast(tt('이 HTML 파일에 저장하지 못했습니다. 잠시 뒤 다시 시도합니다: {error}', { error: cloudErrMsg(err) }), 6000)
  } finally {
    MIRROR.writing = false
    if (live()) {
      if (mirrorPending()) mirrorSchedule(MIRROR.error ? LOCAL_PACE.retry : mirrorPace().again)
      else MIRROR.first = 0
    }
    renderStatus()
  }
}

// ---- 상태 표시 · 연결 메뉴 ------------------------------------------------------------
/** 켜 두었는데 쓰지 못하는 이유(메뉴의 덧글) */
const mirrorWhy = () => (MIRROR.stop === 'locked' ? tt('암호를 넣어야 동기화됩니다') : MIRROR.stop === 'invalid' ? tt('디스크 문서를 읽을 수 없음') : MIRROR.stop === 'changed' ? tt('다른 곳에서 바뀌어 멈춤') : MIRROR.stop === 'error' || MIRROR.error ? tt('저장하지 못해 멈춤') : tt('쓰기 권한이 필요합니다'))
/** 이 HTML 파일에 지금 잘 쓰고 있다(켜져 있고, 마지막 쓰기가 실패하지 않았다) */
const mirrorOk = () => !!MIRROR.handle && !MIRROR.error && !MIRROR.stop
/** 상태 표시의 저장 대상 뒤에 붙는 말: 함께 저장 중이면 "+ 이 파일", 켜 두었는데 멈췄거나 쓰지 못하고 있으면 "· 이 파일 저장 멈춤" */
function mirrorStatusTag() {
  if (!mirrorRemote()) return ''
  return mirrorOk() ? ' + ' + tt('이 파일') : mirrorLinked() ? ' · ' + tt('이 파일 저장 멈춤') : ''
}
/** 이 환경에서는 함께 저장할 수 없는 이유(꺼진 채 누를 수 없는 스위치의 덧글 — mirrorAvailable) */
const mirrorNoWhy = () => (!hasFsa ? tt('Chrome · Edge에서만 쓸 수 있습니다') : S.detached ? tt('새 문서는 이 HTML 파일과 따로입니다') : tt('로컬 파일로 열었을 때만 쓸 수 있습니다'))
/** 연결 메뉴의 "이 HTML 파일" 항목: 켜고 끄는 스위치(켜면 이 파일을 골라 함께 저장), 멈췄으면 다시 시작.
 *  쓸 수 없는 환경이면 꺼진 스위치를 누를 수 없게 두고 이유를 단다: 이 파일에는 저장되지 않는다는 것을 메뉴에서 알 수 있게 */
function mirrorMenuItems() {
  if (!mirrorRemote() || window.offidiaMobile) return []
  if (!mirrorAvailable()) return [{ label: tt('이 HTML 파일에도 저장'), icon: 'file-text', toggle: false, off: true, hint: mirrorNoWhy() }]
  const on = mirrorOk(), wanted = mirrorLinked()
  const enabled = (ok) => { if (ok) toast(mirrorOnText(), 4000) }
  return [
    { label: tt('이 HTML 파일에도 저장'), icon: 'file-text', toggle: wanted, hint: on ? FILE_NAME : wanted ? mirrorWhy() : byKind(F.handle, tt('클라우드와 함께 이 파일에도 저장'), tt('서버와 함께 이 파일에도 저장')),
      action: () => {
        if (wanted) { mirrorDisable(); return }
        void mirrorEnable().then(enabled)
      } },
    // 멈췄으면 다시 켜고, 켜져 있는데 쓰기가 실패하고 있으면 지금 다시 써 본다. 어느 쪽을 남길지 골라야 하면 나란히 보이고 묻는다
    wanted && !on && { label: tt('이 HTML 파일에 다시 저장 시작'), icon: 'refresh-cw',
      action: () => { if (MIRROR.stop === 'locked') void mirrorUnlock(); else if (MIRROR.stop && MIRROR.handle) void mirrorAsk(); else if (MIRROR.handle) void mirrorFlush(); else void mirrorEnable().then(enabled) } },
  ].filter(Boolean)
}
/** 함께 저장을 켰을 때 알리는 글 */
const mirrorOnText = () => byKind(F.handle || {}, tt('이제 편집 내용을 클라우드와 이 HTML 파일에 함께 저장합니다'), tt('이제 편집 내용을 서버와 이 HTML 파일에 함께 저장합니다'))
/** 클라우드 · WebDAV 주소에 이은 뒤: 연결 대화상자에서 고른 대로 켜거나 끈다. 대화상자를 거치지 않았으면 이어 둔 설정대로(cloudMirrorAsk) */
async function mirrorApplyAsk() {
  if (cloudMirrorAsk === true) await mirrorEnable()
  else if (cloudMirrorAsk === false) mirrorLinkSet({ mirror: false })
  else await mirrorResume(true)
}
/** 연결 대화상자의 체크 줄(맨 아래, 단추 바로 위): 켜면 위쪽의 경고(이 HTML 파일에는 저장되지 않는다 — cloudLocalNote)를 감춘다.
 *  처음에는 이어 둔 파일의 설정, 없으면 마지막으로 고른 값. 이 HTML 파일에 저장하던 중이면 켜 둔다(클라우드로 옮긴다고 이 파일 저장이 말없이 멈추지 않게) */
function cloudMirrorRow(note) {
  if (!mirrorAvailable()) return null
  const link = cloudLink()
  const box = h('input', { type: 'checkbox', class: 'cl-mirror-box' })
  box.checked = mirrorOwnFile() ? true : link ? !!link.mirror : !!lsGet(MIRROR_PREF, false)
  const sync = () => { if (note) note.hidden = box.checked }
  box.addEventListener('change', sync)
  sync()
  const el = h('label', { class: 'cl-mirror' }, box, h('span', null, h('b', null, tt('이 HTML 파일에도 함께 저장')),
    h('span', { class: 'x-note' }, tt('위에서 고른 곳과 함께 지금 연 {name}에도 편집 내용을 저장합니다. 연결한 뒤 이 파일을 한 번 골라 쓰기 권한을 줍니다.', { name: FILE_NAME }))))
  return { el, value: () => box.checked }
}
