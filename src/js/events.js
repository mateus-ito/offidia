// ---- 전역 이벤트 ---------------------------------------------------------------
function bindEvents() {
  bindDbEvents()
  bindBlockEvents()
  ui.page.addEventListener('input', onInput)
  ui.page.addEventListener('compositionstart', () => { composing = true })
  ui.page.addEventListener('compositionend', (e) => {
    composing = false
    const el = editableOf(e.target)
    setTimeout(() => { // 바로 다음 글자의 조합이 시작됐으면 건너뛴다(그 조합이 끝날 때 다시 온다)
      if (composing || !el || !document.contains(el) || S.mode !== 'edit') return
      const b = blockById(el.dataset.edit)
      if (b && b.type === 'code') { syncEditable(el); highlightLive(el, b) }
    }, 0)
  })
  ui.page.addEventListener('keydown', onKeydown)
  ui.page.addEventListener('paste', onPaste)
  ui.page.addEventListener('click', onPageClick)
  bindLinkPop()
  ui.page.addEventListener('dragstart', (e) => { if (S.mode === 'edit' && e.target.nodeType === 1 && e.target.closest('img')) e.preventDefault() }) // 블록은 손잡이로 옮긴다
  ui.page.addEventListener('beforeinput', (e) => {
    if (e.target.tagName === 'INPUT') return
    if (e.inputType === 'historyUndo') { e.preventDefault(); undo() }
    else if (e.inputType === 'historyRedo') { e.preventDefault(); redo() }
    else preInput = captureCaret()
  })
  ui.scroller.addEventListener('mousedown', onScrollerMouseDown)
  ui.scroller.addEventListener('mousemove', onScrollerMove)
  document.addEventListener('selectionchange', syncUiUpdate) // 캐럿이 든 동기화 블록에 테두리와 막대
  ui.scroller.addEventListener('mouseleave', () => hideGutter())
  ui.tree.addEventListener('pointerdown', onTreePointerDown)
  bindTreeSel() // 페이지 여러 개 고르기(tree-select.js)
  bindSideEvents()
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; showDropCover() } })
  window.addEventListener('drop', onWindowDrop)
  window.addEventListener('hashchange', onHashChange)
  window.addEventListener('popstate', onHashChange)
  window.addEventListener('resize', () => {
    hideGutter()
    if (onViewChange()) return
    closeMenu()
  })
  ui.scroller.addEventListener('scroll', () => {
    if (!document.activeElement?.matches('.viewer-zoom-control input')) {
      if (keepFloatOnScroll()) repositionOpenFloats()
      else closeMenu()
    }
    if (!BD) hideGutter()
    if (fmtEl && !fmtLink) updateFmt()
  }, { passive: true })
  let fmtFrame = 0
  document.addEventListener('selectionchange', () => { cancelAnimationFrame(fmtFrame); fmtFrame = requestAnimationFrame(updateFmt) })
  document.addEventListener('mousedown', (e) => {
    if (menu && !menu.el.contains(e.target) && e.target !== blockCmd?.input) closeMenu()
    if (fmtEl && fmtLink && !fmtEl.contains(e.target)) hideFmt()
  })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { pollDisk(); mirrorPoll() } })
  document.addEventListener('keydown', (e) => {
    if ($('.modal-back')) return
    if (e.target === blockCmd?.input && (e.isComposing || e.keyCode === 229)) return
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey, k = (e.key || '').toLowerCase()
    if (mod && k === 's' && !e.shiftKey) { e.preventDefault(); saveNow(); return } // Ctrl+Shift+S는 취소선
    if (mod && (k === 'p' || (k === 'k' && !e.defaultPrevented))) { e.preventDefault(); openSearch(); return }
    if (mod && e.key === '\\') { e.preventDefault(); toggleSidebar(); return }
    if (globalShortcut(e)) return
    if (S.mode === 'edit' && mod && (k === 'z' || k === 'y') && (e.target.tagName !== 'INPUT' || e.target.dataset.appUndo)) { // appUndo: 아직 아무것도 치지 않은 검색 칸(보기 설정)
      e.preventDefault()
      if (k === 'y' || e.shiftKey) redo(); else undo()
      return
    }
    if (e.defaultPrevented) return
    if (plgHotkey(e)) return // 남은 조합 키 중 플러그인 명령의 단축키(plugins-ui.js)
    if (menuKeydown(e)) return
    if (e.key === 'Escape' && pop) { e.preventDefault(); closePop(); return }
    if (e.key === 'Escape' && treeSelClear()) { e.preventDefault(); return }
    if (sink && e.target === sink && (blockSelKeydown(e) || tselKeydown(e))) return
    if (dbKeydown(e)) return
    if (e.key === 'Escape') hideFmt()
  })
  document.addEventListener('visibilitychange', () => { if (document.hidden) draftFlush() }, true) // 먼저(capture): 숨길 때 저절로 쌓이는 버전 기록(version-history.js)만으로 임시본을 남기지 않게
  window.addEventListener('beforeunload', (e) => {
    if (MIRROR.handle && mirrorPending()) mirrorFlush() // 이 HTML 파일에도 함께 저장 중: 남은 변경을 마저 쓴다(cloud-mirror.js)
    draftFlush()
    if (!dirty() || S.reloading) return // S.reloading: 언어 바꾸기가 변경을 남긴 뒤 다시 여는 중
    if (F.handle) flush()
    e.preventDefault()
    e.returnValue = ''
  })
}

