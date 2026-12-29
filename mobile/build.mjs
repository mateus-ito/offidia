import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { assemble, appVersion, revisionCount } from '../tools/assemble.mjs'

const src = fileURLToPath(new URL('../src/', import.meta.url))
// node build.mjs [folder]: another folder than www/ (tests/mobile-reminders.test.js)
const output = process.argv[2] ? pathToFileURL(process.argv[2].replace(/[\\/]*$/, '/')) : new URL('./www/', import.meta.url)
const revision = revisionCount(src)
const version = appVersion(src, revision)
const { html } = assemble(src, undefined, { version })
const entry = /\nboot\(\)\s*(?=\}\)\(\);)/
if (!entry.test(html)) throw new Error('Could not find the Offidia boot entry')

mkdirSync(output, { recursive: true })
copyFileSync(new URL('viewer.js', import.meta.url), new URL('viewer.js', output))
// The Android build reads this for versionName and versionCode (android/app/build.gradle)
writeFileSync(new URL('version.json', output), JSON.stringify({ name: version, code: revision || 1 }) + '\n')
writeFileSync(new URL('desktop.html', output), html)
const viewer = html
  .replace('<div id="app"></div>', '<div id="app"></div>\n<script src="viewer.js"></script>')
  .replace("'use strict';\n(() => {", "'use strict';\nwindow.offidiaMobile.prepare.then(() => {")
  .replace(entry, `
void window.offidiaMobile.start({
  parse: offidiaParse, demo: bootDoc(), boot, h, modal, toast, tt, setMode,
  // Plugins (src/js/plugins-core.js): the app runs the plugins of the file it opened but does not install or remove them.
  // pluginsOf(html) reads a file's plugin blocks, plugins() gives the open document's, setPlugins(blocks) runs another set.
  // portable keeps the plugin blocks of the file it writes back to, or writes the given ones (a downloaded copy).
  portable: (shell, doc, blocks) => docOutText(docOut(shell, doc, plgListOf(blocks || splitDocHtml(shell).plugins))),
  pluginsOf: (html) => (/^\s*[{[]/.test(html) ? [] : splitDocHtml(html).plugins),
  plugins: () => PLG.list.map((p) => ({ off: p.off, text: p.text })),
  setPlugins(blocks) { if (pluginKey(blocks || []) !== pluginKey(PLG.list)) { PLG.list = plgListOf(blocks || []); plgSync(); renderAll() } },
  current: () => ({ body: docText(S.doc), docId: S.doc.docId, page: S.pageId, rev: S.rev, dirty: dirty() }),
  download: downloadHtml,
  // Date reminders (src/js/mention-date.js) for the notifications. reminders(doc): the list of any library document
  docId: () => S.doc.docId,
  lang: UI_LANG,
  reminders: (doc = S.doc) => remindList(doc),
  gotoReminder(r) { if (ST.cur) ST.cur.close(); gotoReminder(r) },
  repaintSettings() { if (ST.cur) ST.cur.paint() },
  connectCloud: async () => { if (await cloudConnectFlow(cloudLink())) setMode('edit') },
  refreshStatus: renderStatus,
  saved(docId, rev) {
    if (S.doc.docId === docId && S.rev === rev) S.savedRev = rev
    renderStatus()
  },
  restoreMode: () => setMode(lsGet(modeKey(), null) === 'edit' ? 'edit' : 'view'),
  blank() {
    const home = newPage('')
    return normalizeDoc({ format: FORMAT, version: 1, docId: uuid(), title: tt('새 문서'), home: home.id, pages: [home] })
  },
  open(doc, page, keepPosition = false, plugins = null) {
    const same = S.doc.docId === doc.docId
    if (plugins && pluginKey(plugins) !== pluginKey(PLG.list)) { // the opened document's plugins (renderAll below draws their blocks)
      PLG.list = plgListOf(plugins)
      plgSync()
      if (!same) setTimeout(plgNoticeUntrusted, 0)
    }
    if (keepPosition && same) page = S.pageId
    closePeek()
    S.doc = doc
    S.savedRev = ++S.rev
    S.expanded = new Set(lsGet(expandKey(), [doc.home]))
    if (!same) {
      endRun()
      if (F.handle) disconnect(false)
      S.undo = []
      S.redo = []
      cloudHome = doc.docId
      NAV.stack.length = 0
      NAV.idx = -1
      NAV.last = null
    }
    if (same && S.pageId === page && pageById(page)) renderAll()
    else go(page || doc.home, { replace: true })
    if (!same && !keepPosition) setMode(lsGet(modeKey(), null) === 'edit' ? 'edit' : 'view')
  }
})
`)
  .replace(/\}\)\(\);\s*<\/script>\s*<\/body>/, '});\n</script>\n</body>')
if (!viewer.includes('window.offidiaMobile.start({')) throw new Error('Mobile entry was not inserted')
writeFileSync(new URL('index.html', output), viewer)
