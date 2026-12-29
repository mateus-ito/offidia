// ---- 플러그인이 앱 화면에 다는 것: 단축키 · 상단 단추 · 상태 표시줄 항목 · 오른쪽 사이드바 패널 · 데이터베이스 보기 · 수식 함수 · AI 도구 · 설정 창 · 사건 -------------
// 모두 돌고 있는 플러그인의 주 틀이 등록한 것(plugins-runtime.js plgReg)을 따른다. 플러그인이 멈추면 함께 사라진다.
/** 등록이 바뀌거나 플러그인이 뜨고 멈출 때: 화면에 단 것들을 다시 맞춘다 */
function plgUiSync() {
  plgSlashSync()
  plgToolbarSync()
  plgStatusSync()
  rsSync() // 오른쪽 사이드바의 패널 탭(없어진 패널은 목차로) — plgSideSync도 부른다
  if (ST.cur && ST.cur.back.isConnected) ST.cur.paint() // 설정 창이 떠 있으면(플러그인 · 단축키 목록) 새로
}

// ---- 단축키 ----
/** 'Mod+Shift+K' → 화면에 보일 글('Ctrl+Shift+K' — 맥은 shortcutLabel이 ⌘로 바꾼다) */
const plgHotkeyLabel = (hk) => str(hk).replace(/\bMod\b/g, 'Ctrl').replace(/\bCmd\b/g, 'Meta')
function plgHotkeyHit(hk, e) {
  const parts = hk.split('+'), key = parts.pop(), m = new Set(parts)
  const mac = /Mac|iPhone|iPad/i.test(navigator.userAgentData?.platform || navigator.platform || '')
  const wantCtrl = m.has('Ctrl') || (m.has('Mod') && !mac), wantMeta = m.has('Meta') || m.has('Cmd') || (m.has('Mod') && mac)
  if (e.ctrlKey !== wantCtrl || e.metaKey !== wantMeta || e.altKey !== m.has('Alt') || e.shiftKey !== m.has('Shift')) return false
  if (/^[A-Z]$/.test(key)) return e.code === 'Key' + key
  if (/^[0-9]$/.test(key)) return e.code === 'Digit' + key
  return e.key === key || (e.key || '').toUpperCase() === key
}
/** 전역 keydown(events.js): 앱의 단축키를 먼저 보고, 남은 키 중 플러그인 명령의 단축키면 실행 */
function plgHotkey(e) {
  if (e.repeat || e.isComposing || e.keyCode === 229 || !PLR.hosts.size) return false
  for (const host of PLR.hosts.values()) for (const c of host.cmds) {
    if (!c.hotkey || !plgHotkeyHit(c.hotkey, e)) continue
    e.preventDefault()
    plgRunCommand(host.rec.id, c.id)
    return true
  }
  return false
}
/** 설정 › 단축키에 보일 줄: [[이름, 키]] */
function plgShortcutRows() {
  const rows = []
  for (const host of PLR.hosts.values()) for (const c of host.cmds) if (c.hotkey) rows.push([c.name + ' · ' + host.rec.manifest.name, plgHotkeyLabel(c.hotkey)])
  return rows
}

// ---- 상단 단추(commands.add의 toolbar) ----
function plgToolbarSync() {
  if (!ui.plgBar) return
  ui.plgBar.textContent = ''
  for (const host of PLR.hosts.values()) for (const c of host.cmds) {
    if (!c.toolbar) continue
    const title = (c.toolbar.title || c.name) + (c.hotkey ? ' · ' + shortcutLabel(plgHotkeyLabel(c.hotkey)) : '')
    ui.plgBar.append(h('button', { class: 'tb-btn plg-tb', type: 'button', title, 'aria-label': title, dataset: { plugin: host.rec.id, cmd: c.id }, onclick: () => plgRunCommand(host.rec.id, c.id) },
      uiIcon(plgIcon(c.toolbar.icon))))
  }
  ui.plgBar.hidden = !ui.plgBar.children.length
  for (const r of PLR.runs.values()) { // 다시 그려도 도는 단추는 계속 돈다
    if (!r.btn) continue
    const b = [...ui.plgBar.children].find((x) => x.dataset.plugin === r.id && x.dataset.cmd === r.cmd)
    if (b && b !== r.btn) { const was = r.btn.classList.contains('busy'); if (r.anchor === r.btn) r.anchor = b; r.btn = b; plgBusyBtn(b, was) }
  }
}

// ---- 상태 표시줄 항목(statusBar.add): 저장 상태 옆(상단 바 또는 하단 표시줄 — status-bar.js) ----
/** 있던 항목은 그 자리에서 글만 바꾼다(1초마다 바뀌는 항목이 초점 · 말풍선을 잃지 않게) */
function plgStatusSync() {
  if (!ui.plgStatus) return
  const old = new Map([...ui.plgStatus.children].map((el) => [el.dataset.key, el])), els = []
  for (const host of PLR.hosts.values()) for (const s of host.status) {
    const key = host.rec.id + ':' + s.id, cmd = host.cmds.some((c) => c.id === s.command) ? s.command : '', sig = JSON.stringify([s, cmd])
    let el = old.get(key)
    if (el && (el.tagName === 'BUTTON') !== !!cmd) el = null
    if (!el) el = h(cmd ? 'button' : 'span', { class: 'plg-st', type: cmd ? 'button' : null, dataset: { key }, onclick: cmd ? (e) => plgRunCommand(host.rec.id, el.dataset.cmd, e.currentTarget) : null })
    if (el.dataset.sig !== sig) {
      el.dataset.sig = sig; el.dataset.cmd = cmd
      el.title = s.title || host.rec.manifest.name
      if (s.text) el.removeAttribute('aria-label'); else el.setAttribute('aria-label', el.title)
      el.replaceChildren(...[s.icon && uiIcon(plgIcon(s.icon)), s.text && h('span', null, s.text)].filter(Boolean))
    }
    els.push(el)
  }
  if (els.length !== ui.plgStatus.children.length || els.some((el, i) => ui.plgStatus.children[i] !== el)) ui.plgStatus.replaceChildren(...els)
  ui.plgStatus.hidden = !els.length
}

// ---- 패널(panels.add): 오른쪽 사이드바의 탭(right-side.js). 왼쪽 사이드바의 단추로도 연다 ----
const plgPanelDef = (id, panelId) => { const host = PLR.hosts.get(id); return (host && host.panels.find((p) => p.id === panelId)) || null }
const plgPanelTab = (id, panelId) => 'plg:' + id + ':' + panelId
/** 오른쪽 사이드바에 더할 탭 */
function plgPanelTabs() {
  const out = []
  for (const host of PLR.hosts.values()) for (const p of host.panels) {
    out.push({ id: plgPanelTab(host.rec.id, p.id), icon: plgIcon(p.icon), name: p.name, by: p.name === host.rec.manifest.name ? '' : host.rec.manifest.name, plugin: host.rec.id, panel: p.id })
  }
  return out
}
function plgSideSync() {
  if (!ui.plgSide) return
  ui.plgSide.textContent = ''
  for (const host of PLR.hosts.values()) for (const p of host.panels) {
    const on = !!PLR.dock && PLR.dock.pluginId === host.rec.id && PLR.dock.panelId === p.id
    ui.plgSide.append(h('button', { class: 'side-btn plg-side-btn' + (on ? ' on' : ''), type: 'button', title: host.rec.manifest.name, 'aria-pressed': String(on),
      dataset: { plugin: host.rec.id, panel: p.id }, onclick: () => plgOpenPanel(host.rec.id, p.id, true) }, h('span', { class: 'si' }, uiIcon(plgIcon(p.icon))), p.name))
  }
  ui.plgSide.hidden = !ui.plgSide.children.length
}
/** 패널 열기. toggle: 같은 패널이 열려 있으면 닫는다 */
function plgOpenPanel(id, panelId, toggle = false) {
  if (!plgPanelDef(id, panelId)) return false
  if (toggle && PLR.dock && PLR.dock.pluginId === id && PLR.dock.panelId === panelId) { rsClose(); return true }
  rsOpen(plgPanelTab(id, panelId))
  return true
}
/** 그 플러그인의 패널이 보이면 오른쪽 사이드바를 닫는다(패널의 ctx.close) */
function plgClosePanel(id) { if (PLR.dock && PLR.dock.pluginId === id) rsClose() }
/** 그 탭의 틀을 만들어 el에 단다 */
function plgPanelMount(el, id, panelId) {
  plgPanelUnmount()
  const host = PLR.hosts.get(id), def = plgPanelDef(id, panelId)
  const v = { key: 'panel:' + id + ':' + panelId, type: 'panel', rec: host.rec, frame: null, port: null, sig: '', subs: new Set(), panelId }
  v.frame = plgFrame(host.rec, 'panel', (m, port) => plgOnView(v, m, port), (why) => plgStop(id, why))
  const box = h('div', { class: 'plg-dock', 'aria-label': def.name, dataset: { plugin: id, panel: panelId } }, v.frame)
  PLR.dock = { pluginId: id, panelId, el: box, v }
  PLR.views.add(v)
  el.append(box)
}
function plgPanelUnmount() {
  const d = PLR.dock
  if (!d) return
  plgDropView(d.v) // plgPanelGone을 부른다
}
/** 패널 틀이 거두어졌다(다른 탭 · 사이드바를 닫음 · 플러그인이 멈춤) */
function plgPanelGone(v) { if (PLR.dock && PLR.dock.v === v) { const d = PLR.dock; PLR.dock = null; d.el.remove() } }

// ---- 사건: page · mode(그릴 때마다 비교) · change(문서가 바뀜, 문서 읽기 권한) · selection(고른 것, 문서 읽기 권한) ----
const PLG_EV = { page: null, mode: null, changeTimer: 0, selTimer: 0, sel: '' }
/** renderAll 끝(view-shell.js)에서 부른다 */
function plgAfterRender() {
  if (!PLR.hosts.size && !PLR.views.size) return
  if (PLG_EV.page !== S.pageId) { PLG_EV.page = S.pageId; plgEmit('page', { pageId: S.pageId }) }
  if (PLG_EV.mode !== S.mode) { PLG_EV.mode = S.mode; plgEmit('mode', { mode: S.mode }) }
}
changeHooks.push(() => {
  if (!PLR.hosts.size) return
  clearTimeout(PLG_EV.changeTimer)
  PLG_EV.changeTimer = setTimeout(() => plgEmit('change', { pageId: S.pageId, rev: S.rev }, true), 250)
})
document.addEventListener('selectionchange', () => {
  if (!PLR.hosts.size) return
  clearTimeout(PLG_EV.selTimer)
  PLG_EV.selTimer = setTimeout(() => {
    if (![...plgFrames()].some((f) => f.subs.has('selection'))) return
    const sel = plgSelection(), key = JSON.stringify(sel)
    if (key === PLG_EV.sel) return
    PLG_EV.sel = key
    plgEmit('selection', sel, true)
  }, 200)
})

// ---- 데이터베이스 보기(views.define): 보기 레이아웃의 하나로 고른다 ----
// 'plugin'은 저장 형식의 종류일 뿐 고르는 항목이 아니다: 보기 추가 메뉴 · 레이아웃에는 플러그인이 정한 보기가 하나하나 이름으로 보인다
Object.assign(VIEW_TYPES, { plugin: { label: tt('플러그인'), icon: 'puzzle' } })
Object.assign(VIEW_RENDER, { plugin: plgDbView })
/** 플러그인 보기의 정의 { name, icon } — 그 플러그인이 돌고 있고 그 종류를 정했을 때만 */
const plgViewDef = (v) => {
  const host = v && v.type === 'plugin' ? PLR.hosts.get(str(v.plugin)) : null, d = host && host.ready ? host.views[str(v.kind)] : null
  return isObj(d) ? d : null
}
/** 보기 종류의 아이콘 · 이름(탭 · 보기 설정 · 사이드바): 플러그인 보기는 그 플러그인이 정한 것 */
function viewIcon(v) { const d = plgViewDef(v); return d ? plgIcon(d.icon) : ((v && VIEW_TYPES[v.type]) || VIEW_TYPES.table).icon }
function viewTypeLabel(v) { const d = plgViewDef(v); return d ? str(d.name).slice(0, 40) || str(v.kind) : ((v && VIEW_TYPES[v.type]) || VIEW_TYPES.table).label }
/** 보기 추가 메뉴(db-popovers.js)의 "플러그인" 묶음: 돌고 있는 플러그인의 보기마다 한 줄. add(플러그인 id, 종류, 이름) */
function plgAddViewItems(add) {
  const items = []
  for (const host of PLR.hosts.values()) {
    if (!host.ready) continue
    for (const [kind, d] of Object.entries(host.views)) {
      const name = str(d.name).slice(0, 40) || kind
      items.push({ label: name, icon: plgIcon(d.icon), hint: host.rec.manifest.name === name ? '' : host.rec.manifest.name, action: () => add(host.rec.id, kind, name) })
    }
  }
  return items.length ? [{ section: tt('플러그인') }, ...items] : []
}
function plgDbView(dbp, view, rows, edit) {
  const rec = plgById(str(view.plugin)), state = rec ? plgState(rec) : 'missing'
  const wrap = h('div', { class: 'db-plg', 'data-norubber': '' })
  // 종류를 아직 안 골랐거나(예전의 "플러그인" 항목) 그 플러그인에 이 종류가 없다: 레이아웃에서 고르게 한다
  if (!str(view.plugin) || (state === 'run' && PLR.hosts.get(rec.id)?.ready && !plgViewDef(view))) {
    wrap.classList.add('plg-fallback')
    wrap.append(h('div', { class: 'plg-fb-head' }, svgIcon('puzzle'), h('b', null, view.name || tt('플러그인')), h('span', null, tt('레이아웃에서 이 보기의 종류를 고르세요')),
      edit && h('button', { type: 'button', class: 'xb', onclick: (e) => openViewSettings(dbp.id, view.id, e.currentTarget, 'layout') }, tt('레이아웃'))))
    return wrap
  }
  if (state !== 'run') {
    wrap.classList.add('plg-fallback')
    wrap.append(plgFallbackHead(rec ? rec.manifest.name : str(view.plugin) || tt('플러그인'), state, rec))
    return wrap
  }
  const payload = { kind: str(view.kind), dbId: dbp.id, viewId: view.id, title: dbp.title || '', edit: !!edit, properties: plgPropsOut(dbp),
    rows: rows.slice(0, 2000).map((r) => plgRowOut(dbp, r)) }
  wrap.append(h('div', { class: 'plg-link-slot' }), plgKeep('plgv:' + dbp.id + ':' + view.id + ':' + rec.sha, rec, 'view', { payload, rows }))
  return wrap
}
/** 보기 설정 › 레이아웃(db-popovers.js)에 더할 플러그인 보기 단추. pick(플러그인 id, 종류, 이름) */
function plgViewLayouts(view, pick) {
  const out = []
  for (const host of PLR.hosts.values()) for (const [kind, d] of Object.entries(host.views)) {
    const on = view.type === 'plugin' && view.plugin === host.rec.id && view.kind === kind
    out.push(h('button', { class: 'lay plg-lay' + (on ? ' on' : ''), type: 'button', title: tt('{name} · 이 보기의 행을 이 플러그인이 읽습니다', { name: host.rec.manifest.name }),
      onmousedown: (e) => e.preventDefault(), onclick: () => pick(host.rec.id, kind, d.name) }, h('span', null, uiIcon(plgIcon(d.icon))), d.name))
  }
  return out
}

// ---- 수식 함수(formulas.add): 수식은 바로 값을 내야 하므로, 처음 부르면 빈 값을 주고 답이 오면 다시 그린다(같은 인자의 답은 기억) ----
const PLG_FX = { cache: new Map(), pending: new Set(), timer: 0, tries: 0 }
function plgFxEntry(low) {
  if (low in FX) return null // 기본 함수가 이긴다
  for (const host of PLR.hosts.values()) { const f = host.formulas.find((x) => x.name.toLowerCase() === low); if (f) return { host, f } }
  return null
}
const plgFxHas = (low) => !!plgFxEntry(low)
/** 수식 값 → 플러그인에 넘길 JSON */
function plgFxArg(v) {
  if (v == null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v == null ? null : v
  if (Array.isArray(v)) return v.map(plgFxArg)
  if (v instanceof Date) return v.hasTime ? v.toISOString() : ymd(v)
  if (v instanceof FxPage) return { id: v.row.id, title: v.row.title || '' }
  return fxStr(v)
}
/** 플러그인의 답 → 수식 값(숫자 · 글자 · 참/거짓 · 목록 · 빈 값) */
const plgFxVal = (v) => (v == null ? null : typeof v === 'number' ? (Number.isFinite(v) ? v : null) : typeof v === 'string' || typeof v === 'boolean' ? v : Array.isArray(v) ? v.map(plgFxVal) : String(JSON.stringify(v)).slice(0, 2000))
function plgFxCall(low, args) {
  const e = plgFxEntry(low)
  if (!e) fxFail(tt('함수 “{name}”을 알 수 없습니다', { name: low }))
  let a
  try { a = args.map(plgFxArg) } catch { a = [] }
  const key = e.host.rec.id + '\u0000' + low + '\u0000' + JSON.stringify(a)
  const c = PLG_FX.cache.get(key)
  if (c) { if (c.err) fxFail(c.err); return plgFxVal(c.v) }
  if (!PLG_FX.pending.has(key)) {
    PLG_FX.pending.add(key)
    plgAsk(e.host.rec.id, 'fx', low, a, 10000).then((v) => ({ v }), (err) => ({ err: str(err && err.message) || 'error' })).then((r) => {
      PLG_FX.pending.delete(key)
      if (!PLR.hosts.has(e.host.rec.id)) return
      if (PLG_FX.cache.size > 5000) PLG_FX.cache.clear()
      PLG_FX.cache.set(key, r)
      plgFxRefresh()
    })
  }
  return null
}
function plgFxForget(id) {
  const pre = id + '\u0000'
  for (const k of [...PLG_FX.cache.keys()]) if (k.startsWith(pre)) PLG_FX.cache.delete(k)
}
/** 수식 값이 들어왔다: 다시 그린다. 글을 쓰는 중이거나 창이 떠 있으면 기다린다 */
function plgFxRefresh() {
  clearTimeout(PLG_FX.timer)
  PLG_FX.timer = setTimeout(() => {
    const a = document.activeElement
    const busy = $('.modal-back') || (a && ui.main && ui.main.contains(a) && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)))
    if (busy && PLG_FX.tries++ < 40) { plgFxRefresh(); return }
    PLG_FX.tries = 0
    dbCacheClear()
    renderAll()
  }, PLG_FX.tries ? 700 : 60)
}
/** 수식 편집 창(db-formula-editor.js)의 함수 목록에 더할 설명 */
function plgFxDocs() {
  const out = []
  for (const host of PLR.hosts.values()) for (const f of host.formulas) {
    if (f.name.toLowerCase() in FX) continue
    out.push(fxDoc('plugin', f.name, f.name + '(' + f.args + ')', (f.description || '') + ' — ' + host.rec.manifest.name, ...(f.example ? [f.example] : [])))
  }
  return out
}

// ---- AI 도구(ai.tool): AI 채팅의 에이전트가 부른다(ai-agent.js). 부를 때마다 묻는다(MCP 도구와 같이, 대화에서 모두 허용했으면 묻지 않는다) ----
function plgAiToolName(id, name) {
  const n = 'plugin__' + id.replace(/-/g, '_') + '__' + name
  return n.length <= 64 ? n : 'plugin__' + sha256Hex(id).slice(0, 8) + '__' + name.slice(0, 40)
}
function plgAiTools() {
  const out = []
  for (const host of PLR.hosts.values()) for (const t of host.tools) out.push({ fn: plgAiToolName(host.rec.id, t.name), host, t })
  return out
}
function plgAiToolSpecs(perm) {
  if (perm === 'read') return []
  return plgAiTools().map((x) => ({ type: 'function', function: { name: x.fn, description: (x.t.description || x.t.name) + ' (offidia plugin: ' + x.host.rec.manifest.name + ')', parameters: x.t.parameters } }))
}
function plgAiToolDef(fn) {
  const x = plgAiTools().find((e) => e.fn === fn)
  return x ? { name: fn, plugin: true, pluginId: x.host.rec.id, toolName: x.t.name, pluginName: x.host.rec.manifest.name, label: x.host.rec.manifest.name + ' · ' + x.t.name, icon: 'puzzle', write: true } : null
}
/** 묻기 창에 보일 내용(ai-agent.js의 ask) */
function plgAiToolApproval(def, args) {
  let json = '{}'
  try { json = JSON.stringify(isObj(args) ? args : {}, null, 2) } catch { /* 그대로 */ }
  if (json.length > 4000) json = json.slice(0, 4000) + '\n…'
  return { name: def.name, mcp: true, plugin: true, icon: 'puzzle', title: tt('플러그인 도구 실행'), target: def.label, note: tt('격리된 틀 안의 플러그인이 실행합니다. 플러그인은 자기 권한만큼만 문서를 읽고 씁니다.'),
    blocks: [{ id: 'plg-args', type: 'code', lang: 'json', text: json }] }
}

// ---- 플러그인 설정 창(settings.define) ----
async function plgOpenSettings(rec) {
  const host = PLR.hosts.get(rec.id), fields = host ? host.settings : []
  if (!fields.length) return false
  const vals = plgSettingsValues(rec, fields), edit = S.mode === 'edit', inputs = {}
  const row = (f) => {
    let el
    const dis = f.type !== 'secret' && !edit
    if (f.type === 'toggle') el = h('input', { type: 'checkbox', checked: !!vals[f.key], disabled: dis })
    else if (f.type === 'select') el = h('select', { class: 'st-sel', disabled: dis }, f.options.map((o) => h('option', { value: o.value, selected: String(vals[f.key]) === o.value }, o.label)))
    else if (f.type === 'textarea') { el = h('textarea', { class: 'plg-url', rows: 4, placeholder: f.placeholder, disabled: dis }); el.value = str(vals[f.key]) }
    else el = h('input', { type: f.type === 'secret' ? 'password' : f.type === 'number' ? 'number' : 'text', class: 'plg-url', placeholder: f.placeholder, disabled: dis, autocomplete: 'off', spellcheck: 'false',
      value: vals[f.key] == null ? '' : String(vals[f.key]) })
    inputs[f.key] = el
    return h('label', { class: 'plg-set-row' + (f.type === 'toggle' ? ' plg-set-tg' : '') }, h('span', { class: 'plg-set-name' }, f.label, f.type === 'secret' && h('small', null, tt('이 브라우저에만 저장'))),
      f.description && h('span', { class: 'plg-set-desc' }, f.description), el)
  }
  const read = () => {
    const out = {}
    for (const f of fields) {
      const el = inputs[f.key]
      out[f.key] = f.type === 'toggle' ? el.checked : f.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value
    }
    return out
  }
  const got = await modal({ title: tt('{name} 설정', { name: rec.manifest.name }),
    body: h('div', { class: 'plg-settings' }, !edit && h('p', { class: 'x-note' }, tt('보기 모드라 문서에 저장되는 칸은 바꿀 수 없습니다. 이 브라우저에만 저장되는 칸은 바꿀 수 있습니다.')), fields.map(row)),
    actions: [{ label: tt('취소'), value: null }, { label: tt('저장'), primary: true, run: read }] })
  if (!got) return false
  const docVals = {}
  for (const f of fields) {
    if (f.type === 'secret') { plgSecretSet(rec.id, f.key, str(got[f.key]) || null); continue }
    docVals[f.key] = got[f.key]
  }
  if (S.mode === 'edit' && Object.keys(docVals).length && JSON.stringify(docVals) !== JSON.stringify((plgDataOf(rec.id) || {}).settings || {})) plgSetData(rec.id, 'settings', docVals)
  const now = plgSettingsValues(rec, fields)
  for (const f of plgFrames()) if (f.rec.id === rec.id) plgEmitTo(f, 'settings', now)
  toast(tt('{name} 설정을 저장했습니다', { name: rec.manifest.name }))
  return true
}

// ---- 페이지 종류(pages.define): 사이드바 + 메뉴의 항목 ----
function plgNewPageItems(create) {
  const out = []
  for (const host of PLR.hosts.values()) for (const [kind, d] of Object.entries(host.blocks)) {
    if (!d.page) continue
    out.push({ label: tt('새 {name} 페이지', { name: d.name }), icon: plgIcon(d.icon), hint: host.rec.manifest.name, action: () => create(() => plgNewPluginPage(host.rec.id, kind)) })
  }
  return out
}
