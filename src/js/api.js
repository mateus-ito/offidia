// ---- 스크립트 API: 에이전트와 도구용 ------------------------------------------------
// doc()이 돌려주는 문서: { format, version, docId, title, home, modified, pages, assets, trash?, trashDays?, templates?, history? }
//  - pages[]: { id, title, icon, parent, blocks, created?, updated?, cover?, coverPos?, font?, smallText?, fullWidth?, locked?, fav?, tags?, comments?, db?, props?, tpl?, tplEdit? }
//  - trash · templates · history는 살아 있는 pages와 따로 담긴다(휴지통·템플릿의 페이지는 pages에 없다). 모양은 "휴지통 · 페이지 템플릿 · 버전 기록: 공통"의 머리 주석 참고.
//  - 덧붙는 API(xApi): isTrashed(id) · livePages() · trash.{list, add, restore, purge, empty, days} ·
//    templates.{list, saveFrom, create, apply, rename, remove} · history.{list, save, restore, remove, clear, bytes}
window.offidia = Object.freeze({
  version: APP_VERSION,
  doc: () => JSON.parse(JSON.stringify(S.doc)),
  docText: () => docText(S.doc),
  // 저장하면 쓰일 HTML 전체를 글 하나로. 큰 문서(자산 블록)도 같은 모양이지만, 글 하나의 상한(약 5억 3천만 자)을 넘으면 RangeError
  serialize: () => docOutText(docOut(F.shell || pristineShell(), S.doc, PLG.list, null)), // 늘 평문(암호화는 파일에 쓸 때만 — doc-crypt.js)
  /** 문서 전체를 바꾼다(실행 취소 가능). docId가 없으면 지금 것을 유지한다. 실패하면 false. */
  loadDoc(json) {
    let raw = json
    if (typeof raw === 'string') { try { raw = JSON.parse(raw) } catch { return false } }
    const d = normalizeDoc(raw)
    if (!d) return false
    if (!(isObj(raw) && raw.docId)) d.docId = S.doc.docId
    endRun(); checkpoint()
    d.assets = { ...S.doc.assets, ...d.assets }
    S.doc = d
    if (!pageById(S.pageId)) S.pageId = d.home
    touched(); renderAll()
    return true
  },
  /** 이미 쓰기 권한이 있는 파일 핸들에 연결한다(묻지 않음). */
  attachHandle: (handle) => adopt(handle, false),
  flush: () => flush(),
  /** 내보낼 파일 목록 [{name, data}] — o: { format: 'offidia'|'md'|'html', scope: 'page'|'subtree'|'all', images, csv, page?: 기준 페이지 id(없으면 지금 페이지), linked? }
   *  (내려받지 않는다). 'offidia'는 고른 페이지만 담은 offidia HTML 파일 하나 */
  exportFiles: (o) => exportBuild(exportOpts(o)),
  /** 내보내기 실행(내려받기 · PDF는 인쇄 창) */
  export: (o) => runExport(o),
  /** File 배열을 가져온다(실행 취소 한 번) → { pages, databases, rows, images, skipped } */
  importFiles: (files, opt) => importFiles(files, opt),
  /** 노션 API로 가져온다(실행 취소 한 번) — opt: { token, parent?, bodies?, only?: [노션 id] } → { pages, databases, rows, files, skipped, requests } | null */
  importNotion: (opt) => notionImportApi(opt),
  /** 다른 offidia 문서에서 고른 페이지를 가져온다(실행 취소 한 번) — src: File | HTML · JSON 글 | 문서 객체,
   *  opt: { parent?, only?: [페이지 id — 그 하위까지], templates?, emojis? } → { pages, databases, rows, templates, emojis, skipped } | null */
  importOffidia: (src, opt) => offidiaImportApi(src, opt),
  zip: (files) => zipBuild(files),
  ...xApi(), // isTrashed · livePages · trash · templates · history
  setMode: (m) => (m === 'edit' ? enterEdit() : exitEdit()),
  status: () => ({ mode: S.mode, connected: !!F.handle, file: F.handle ? F.handle.name : null, cloud: F.handle && F.handle.cloud ? F.handle.cloud : null, dav: !!(F.handle && F.handle.dav), dirty: dirty(),
    conflict: F.conflict ? F.conflict.kind : null, error: F.error ? String(F.error) : null, rev: S.rev, savedRev: S.savedRev, detached: S.detached,
    // 클라우드와 함께 이 HTML 파일에도 저장(cloud-mirror.js): on 쓰는 중 · stop 켜 두었는데 멈춘 이유 · rev 이 파일에 마지막으로 쓴 화면의 rev
    mirror: { on: !!MIRROR.handle && !MIRROR.stop, stop: MIRROR.stop || null, rev: MIRROR.rev },
    // 지금 쓰는 저장의 진행(sync-progress.js): phase 'prepare' | 'send', sent · total 바이트(total 0이면 진행을 모른다)
    saving: F.prog ? { phase: F.prog.phase, sent: F.prog.sent, total: F.prog.total } : null,
    // 이은 곳에서 바뀐 내용을 내려받는 진행(같은 모양: sent는 받은 바이트)
    loading: F.load ? { phase: F.load.phase, sent: F.load.sent, total: F.load.total } : null }),
})

boot()
