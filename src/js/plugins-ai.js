// ---- AI로 커스텀 블록 만들기(노션의 "Notion AI로 만들기") ---------------------------------------------------
// AI 채팅의 에이전트가 플러그인을 쓰고 고친다. 코드가 문서에 들어오는 길은 셋(파일 · 주소 · 여기)뿐이고 모두 사용자의 검토를 거친다:
// install_custom_block은 편집을 자동 허용한 대화에서도 매번 묻고(plan.ask), 카드에 권한과 코드 전체를 보인다. 도는 곳은 다른 플러그인과 같은 격리된 틀이다.
// 흐름: custom_block_guide(API 요약) → install_custom_block → insert_blocks의 plugin 블록(또는 보기) → read_custom_block(상태 · 실행 오류) → 고쳐서 다시 설치
const PLG_AI_GUIDE = `offidia custom blocks are plugins: one manifest plus one main.js (plain browser JavaScript, no imports, no build step) that runs in a sandboxed iframe with a global "offidia" object. The same main.js runs in every frame, so register everything at the top level.

MANIFEST { "id": "lowercase-with-dashes", "name": "...", "version": "1.0.0", "api": 1, "description": "...", "permissions": [] }
Ask for the fewest permissions. "linked:read": read the databases/pages the user connected to the block, and the title and properties of the page the block is on. "linked:write": change those. "ai": offidia.ai.complete({prompt}) -> {text}. "net:https://api.example.com": fetch, images and fonts from that origin; everything else on the network is blocked (no CDN scripts). "doc:read"/"doc:write": the whole document; avoid unless needed. Raise "version" on every update.

BLOCK
offidia.blocks.define("habits", {
  name: "Habit tracker", icon: "calendar-check",        // Lucide icon name
  data: { goal: 5 },                                      // initial data of the block (JSON, max 256 KB)
  dataSources: { log: { name: "Habit log", properties: { habit: { name: "Habit", type: "title" }, day: { name: "Day", type: "date" }, done: { name: "Done", type: "checkbox" }, note: { name: "Note", type: "text", optional: true } } } },
  pages: { brief: { name: "Project brief", optional: true } },
  render(el, ctx) { ... },                                // draw into el; called once
  update(el, ctx) { ... },                                // called with a new ctx on every change; without it render runs again on an empty el
})
offidia.slash.add({ id: "habits", label: "Habit tracker", block: "habits", icon: "calendar-check" })  // so people can insert it with /
The block also works as a module in a database page layout (ctx.module is true, ctx.containingPage is the row).

ctx: data, edit (false = view mode: disable editing controls), update(data, { text }) saves the block's data (text = plain-text snapshot for search and export; one undo step; edit mode only), page, module, blockId, pageId, theme, connect() opens the Connect data dialog.
ctx.sources.<key>: { status: "ok" | "not_bound" | "unavailable" | "no_permission", id, title, properties: { <key>: { id, name, type, options? } | null }, missing: [keys], rows: [{ id, title, icon, values: { <key>: value | null } }], more, add(values), update(rowId, values), remove(rowId), openRow(rowId) }. Values are keyed by the declared keys, never by column names. Rows are live: update(el, ctx) runs again after any change, so do not keep your own copy.
ctx.pages.<key>: { status, id, title, icon, values?, update({ title, icon, values }), open() }. ctx.containingPage: the same shape, or null; its values are keyed by property name.
Property types: title, text, number, select, multi_select, status, date, checkbox, url, email, phone, person, relation, files, formula, rollup, unique_id, created_time, last_edited_time. A type may be a list: ["select", "status"].
Values: number; true/false; option name (list for multi_select); date "YYYY-MM-DD" (with THH:mm for a time, "start/end" for a range); relation: list of { id, title } when read, list of page ids when written; empty is null.

FULL PAGE offidia.pages.define(kind, same as a block): people add it from the sidebar + menu.
DATABASE VIEW offidia.views.define(kind, { name, icon, dataSources?, render, update }): ctx.rows / ctx.properties are the view's own rows by column name; a declared data source with no connection means the view's own database, so declare dataSources to let people map columns.
OTHER offidia.commands.add, offidia.panels.add, offidia.formulas.add, offidia.settings.define([{ key, type, label, default }]), offidia.storage.get/set, offidia.i18n({ en: {...}, ko: {...} }) -> t(key), offidia.lang, offidia.locale, offidia.ui.toast(text), offidia.ui.openPage(id), offidia.ui.openUrl(https url; needs that net: permission; asks the user).

RULES
- Handle every status: when not "ok" show a short hint (the app shows its own Connect button above the block in edit mode).
- Show text with textContent, never innerHTML with data from rows.
- Use the CSS variables --bg --fg --muted --faint --line --accent --hover --sel --callout --danger --ok --warn --font --mono so it fits light and dark. Put CSS in a <style> element inside el. The frame is transparent, has no margin, and its height follows the content; the width can be narrow.
- No localStorage, cookies, forms, popups or window.parent. Keep state that matters in ctx.data or in rows.
- Write the UI in the user's language. Make controls real <button>/<input> elements with labels.
- Every method above returns a promise; writes throw in view mode.

STEPS
1. install_custom_block (the user reviews permissions and code). 2. Place it: insert_blocks with {"type": "plugin", "plugin": "<id>", "kind": "<kind>", "bind": {"sources": {"log": {"database_id": "...", "properties": {"habit": "Name", "day": "Date"}}}, "pages": {"brief": "PAGE_ID"}}}; create the database first when none fits (create_database). For a view use update_database_views with type "plugin", plugin, kind and optionally bind. For a full page, create_page with that single plugin block plus "full": true. 3. Call read_custom_block with code: false to see its state and runtime errors, and fix them by installing a higher version.`

/** 에이전트가 준 연결 → 저장하는 모양. 데이터베이스 · 속성은 id나 이름으로 받는다. 틀리면 까닭을 알린다 */
function plgAiBind(v, decl, where) {
  if (v == null) return null
  if (!isObj(v)) throw aiErr(`${where}: bind must be {"sources": {...}, "pages": {...}}.`)
  const out = { sources: {}, pages: {} }
  for (const [k, s] of Object.entries(isObj(v.sources) ? v.sources : {})) {
    const d = decl && Object.hasOwn(decl.sources, k) ? decl.sources[k] : null
    if (!d) throw aiErr(`${where}: this block declares no data source "${k}"${decl ? ` (it has: ${Object.keys(decl.sources).join(', ') || 'none'})` : ''}.`)
    const dbp = aiDb(isObj(s) ? s.database_id || s.db : s), keep = {}
    for (const [pk, n] of Object.entries((isObj(s) && (s.properties || s.props)) || {})) {
      if (!Object.hasOwn(d.props, pk)) throw aiErr(`${where}: data source "${k}" has no property key "${pk}" (it has: ${Object.keys(d.props).join(', ')}).`)
      const p = aiProp(dbp, n)
      if (!plgPropFits(p, d.props[pk])) throw aiErr(`${where}: "${pk}" needs a ${d.props[pk].types.join(' or ')} property; "${p.name}" is ${p.type}.`)
      keep[pk] = p.id
    }
    out.sources[k] = { db: dbp.id, props: plgAutoMap(dbp, d, keep) }
  }
  for (const [k, id] of Object.entries(isObj(v.pages) ? v.pages : {})) {
    if (!decl || !Object.hasOwn(decl.pages, k)) throw aiErr(`${where}: this block declares no page "${k}".`)
    out.pages[k] = aiLivePage(id).id
  }
  return plgBindOf(out)
}
/** 에이전트가 넣는 플러그인 블록 · 보기: 설치되어 도는 것인지, 그 종류가 있는지 보고 연결을 맞춘다(raw.bind는 정규화 전 값) */
function plgAiNode(plugin, kind, bind, where, view = false) {
  const rec = plgById(str(plugin)), state = rec ? plgState(rec) : 'missing', host = rec && PLR.hosts.get(rec.id)
  if (state !== 'run') throw aiErr(`${where}: plugin ${JSON.stringify(str(plugin))} is ${state === 'missing' ? 'not installed' : 'not running (' + state + ')'}. Call custom_block_guide to see what is installed.`)
  if (!host || !host.ready) throw aiErr(`${where}: plugin "${rec.id}" is still starting. Call read_custom_block, then try again.`)
  const defs = view ? host.views : host.blocks
  if (!Object.hasOwn(defs, str(kind))) throw aiErr(`${where}: plugin "${rec.id}" defines no ${view ? 'view' : 'block'} ${JSON.stringify(str(kind))} (it has: ${Object.keys(defs).join(', ') || 'none'}).`)
  return { def: defs[kind], bind: plgAiBind(bind, defs[kind].decl, where) }
}
/** aiJsonBlocks에서(정규화 전): plugin 블록의 bind를 저장하는 모양으로, 빠진 data · snap은 정의에서 */
function plgAiBlock(raw, where) {
  const r = plgAiNode(raw.plugin, raw.kind, raw.bind, where)
  if (r.bind) raw.bind = r.bind; else delete raw.bind
  if (raw.data === undefined) raw.data = cloneJson(r.def.data != null ? r.def.data : {})
  if (!isObj(raw.snap)) raw.snap = { text: r.def.name }
  if (r.def.page) raw.full = true
}
/** 설치된 플러그인 하나의 모습(에이전트에게) */
function plgAiInfo(rec) {
  const host = PLR.hosts.get(rec.id), state = plgState(rec)
  const kinds = (o) => Object.entries(o).map(([kind, d]) => ({ kind, name: d.name, ...(d.page ? { full_page: true } : null), ...(d.decl ? { data_sources: Object.fromEntries(Object.entries(d.decl.sources).map(([k, s]) => [k, Object.fromEntries(Object.entries(s.props).map(([pk, p]) => [pk, p.types.join('|') || 'any']))])), pages: Object.keys(d.decl.pages) } : null) }))
  return { id: rec.id, name: rec.manifest.name, version: rec.manifest.version, state: state === 'run' && !(host && host.ready) ? 'starting' : state, permissions: rec.manifest.permissions || [],
    ...(host && host.ready ? { blocks: kinds(host.blocks), views: kinds(host.views) } : null) }
}
/** 돌기 시작한 플러그인이 등록을 알릴 때까지(최대 ms) */
async function plgAiReady(id, ms = 4000) {
  for (const end = Date.now() + ms; Date.now() < end;) { const h0 = PLR.hosts.get(id); if (!h0 || h0.ready) return; await new Promise((r) => setTimeout(r, 50)) }
}
/** 허용 카드에 보일 것: 할 수 있는 일(권한) · 코드 전체 */
function plgAiCard(rec, old) {
  const perms = rec.manifest.permissions || [], had = new Set((old && old.manifest.permissions) || []), net = perms.some((p) => p.startsWith('net:'))
  const li = (text) => ({ id: uid('b'), type: 'bullet', html: escapeHtml(text) }), code = (lang, text) => ({ id: uid('b'), type: 'code', lang, text })
  return [
    ...(rec.manifest.description ? [{ id: uid('b'), type: 'p', html: escapeHtml(rec.manifest.description) }] : []),
    { id: uid('b'), type: 'p', html: '<b>' + escapeHtml(tt('이 플러그인이 할 수 있는 일')) + '</b>' },
    ...(perms.length ? perms.map((p) => li(plgPermText(p) + (old && !had.has(p) ? ' (' + tt('새 권한') + ')' : ''))) : [li(tt('문서를 읽지 않습니다. 자기 블록의 데이터만 씁니다.'))]),
    ...(net && perms.includes('doc:read') ? [li(tt('문서를 읽고 바깥 주소에 요청을 보낼 수 있으므로 문서 내용을 그 주소로 보낼 수 있습니다.'))]
      : net && perms.includes('linked:read') ? [li(tt('연결한 데이터베이스와 페이지의 내용을 바깥 주소로 보낼 수 있습니다.'))] : []),
    code('js', rec.main), ...(rec.styles ? [code('css', rec.styles)] : []),
  ]
}
aiAddTools([
  {
    name: 'custom_block_guide', label: tt('커스텀 블록 안내 읽기'), icon: 'puzzle',
    description: 'How to build a custom block, database view, full page or layout module for offidia (the plugin API in short) and which plugins this document already has. Read it before install_custom_block or before placing a plugin block.',
    parameters: { type: 'object', properties: {} },
    run: () => ({ guide: PLG_AI_GUIDE, installed: PLG.list.map(plgAiInfo), ...(plgSafe() ? { note: 'Plugins are turned off in this browser (safe mode). The user can turn them on in Settings › Plugins.' } : null) }),
    done: () => tt('커스텀 블록 안내 읽음'),
  },
  {
    name: 'read_custom_block', label: tt('커스텀 블록 읽기'), icon: 'puzzle',
    description: 'State, declared kinds and recent runtime errors of an installed plugin, with its manifest and code. Use it after installing or placing one to check that it runs, and before changing one.',
    parameters: { type: 'object', required: ['plugin_id'], properties: { plugin_id: { type: 'string' }, code: { type: 'boolean', description: 'false: leave out the code (default true).' }, offset: { type: 'integer', description: 'Start of the code part to return when it is long (next_offset).' } } },
    async run(a) {
      const rec = plgById(str(a.plugin_id))
      if (!rec) throw aiErr(`No plugin ${JSON.stringify(str(a.plugin_id))} in this document. Installed: ${PLG.list.map((p) => p.id).join(', ') || 'none'}.`)
      await plgAiReady(rec.id)
      await new Promise((r) => setTimeout(r, 400)) // 방금 놓은 블록이 그려지며 내는 오류까지
      const out = { ...plgAiInfo(rec), errors: PLR.logs.get(rec.id) || [], ...(PLR.errors.has(rec.id) ? { stopped: PLR.errors.get(rec.id) } : null) }
      if (a.code === false || rec.broken) return out
      const from = Math.max(0, Math.floor(Number(a.offset)) || 0), end = from + 40000
      out.manifest = JSON.parse(rec.text).manifest
      out.main = rec.main.slice(from, end)
      if (rec.main.length > end) out.next_offset = end
      if (!from && rec.styles) out.styles = rec.styles.slice(0, 10000)
      return out
    },
    done: (r) => tt('{name} 읽음', { name: r.name }),
  },
  {
    name: 'install_custom_block', label: tt('커스텀 블록 설치'), icon: 'puzzle', write: true,
    description: 'Install a plugin you wrote (or update the one with the same id) into this document. The user always reviews its permissions and code first. Read custom_block_guide before writing one.',
    parameters: { type: 'object', required: ['manifest', 'main'], properties: {
      manifest: { type: 'object', description: '{ id, name, version, api: 1, description, permissions }' },
      main: { type: 'string', description: 'The complete main.js.' },
      styles: { type: 'string', description: 'Rarely needed: CSS for the offidia page itself (themes). CSS of the block goes in a <style> element that main.js adds.' } } },
    prep(a) {
      if (plgReadOnlyApp()) throw aiErr('Plugins cannot be installed in the Android app. The user can do it on the desktop.')
      let rec
      try { rec = plgRecord({ manifest: a.manifest, main: a.main, styles: a.styles }); new Function(rec.main) } catch (e) { throw aiErr((e instanceof SyntaxError ? 'main.js has a syntax error: ' : 'The plugin is not valid: ') + e.message) }
      if (plgAppTooOld(rec)) throw aiErr(`minAppVersion ${rec.manifest.minAppVersion} is newer than this offidia (${APP_VERSION}). Leave it out.`)
      if (rec.styles && plgSafeCss(rec.styles) == null) throw aiErr('styles may not load anything from outside (url, @import).')
      const old = plgById(rec.id)
      if (old && old.sha === rec.sha) throw aiErr('This exact version is already installed.')
      if (old && !old.broken && verCmp(rec.manifest.version, old.manifest.version) <= 0) throw aiErr(`Version ${old.manifest.version} is installed: use a higher version.`)
      return {
        ask: true, title: old ? tt('커스텀 블록 업데이트') : tt('커스텀 블록 설치'), target: rec.manifest.name + ' ' + (old ? old.manifest.version + ' → ' : '') + rec.manifest.version,
        note: tt('AI가 쓴 코드입니다. 격리된 틀 안에서만 실행되고, 설정 › 플러그인에서 끄거나 제거할 수 있습니다.'), blocks: plgAiCard(rec, old),
        apply() {
          PLR.logs.delete(rec.id)
          plgPut(rec)
          return { ok: true, plugin_id: rec.id, version: rec.manifest.version, next: plgSafe() ? 'Plugins are turned off in this browser (Settings › Plugins).' : 'Call read_custom_block with code: false to see its kinds, then place it.' }
        },
        done: () => tt('{name} 설치함', { name: rec.manifest.name }),
      }
    },
  },
])
/** 설정 · 슬래시의 "AI로 만들기": 새 대화를 열고 부탁할 말의 앞부분을 적어 둔다 */
function plgAiStart() {
  if (ST.cur) ST.cur.close()
  aiChatOpen(); aiStartChat()
  const q = tt('커스텀 블록을 만들어 줘: ')
  AC.p.input.value = q; aiAutosize(); aiPaintSend()
  AC.p.input.focus(); AC.p.input.setSelectionRange(q.length, q.length)
}
MORE_SLASH.push({ t: 'plg-ai', label: tt('AI로 커스텀 블록 만들기'), hint: tt('원하는 것을 설명하면 AI가 만듭니다'), icon: 'sparkles',
  kw: 'custom block plugin ai build 커스텀 블록 플러그인 만들기', // i18n-ignore
  run: (b, el) => { commit(() => syncEditable(el), { render: false }); plgAiStart() } })
